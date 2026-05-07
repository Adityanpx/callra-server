import telnyxClient from '../../config/telnyx';
import { Call, ICall, CallStatus } from './call.model';
import { Recording } from '../recording/recording.model';
import { VirtualNumber } from '../number/number.model';
import { User } from '../user/user.model';
import { Subscription } from '../subscription/subscription.model';
import { emitToUser, SocketEvents } from '../../socket/socket';
import { notifyIncomingCall, notifyMissedCall, notifyCallSummaryReady } from '../../utils/fcm';
import { incrementMinutesUsed } from '../subscription/subscription.service';
import { transcribeAudio, generateCallSummary } from '../../utils/ai';
import { getAudioSignedUrl, StorageKeys, downloadAndStore } from '../../utils/storage';
import { AppError, Errors } from '../../utils/AppError';
import { env } from '../../config/env';
import mongoose from 'mongoose';

// ─── INITIATE OUTBOUND CALL ───────────────────────────────────────────────
export const initiateOutboundCall = async (
  userId: string,
  virtualNumberId: string,
  to: string
): Promise<ICall> => {
  const virtualNumber = await VirtualNumber.findOne({
    _id: virtualNumberId,
    userId,
    isActive: true,
  });
  if (!virtualNumber) throw Errors.NOT_FOUND('Virtual number');

  if (!/^\+[1-9]\d{7,14}$/.test(to)) {
    throw new AppError('Destination number must be in E.164 format', 422, 'VALIDATION_ERROR');
  }

  // Initiate call via Telnyx Call Control API
  const telnyxCall = await (telnyxClient as unknown as {
    calls: { create: (body: Record<string, unknown>) => Promise<{ data: Record<string, unknown> }> }
  }).calls.create({
    connection_id: env.TELNYX_SIP_CONNECTION_ID,
    from: virtualNumber.phoneNumber,
    to,
    record: 'record-from-answer',
    record_format: 'mp3',
    record_channels: 'dual',
    answering_machine_detection: 'disabled',
    webhook_url: `${env.SERVER_URL}/api/v1/webhook/telnyx`,
    webhook_url_method: 'POST',
  });

  const callData = telnyxCall.data;

  const call = await Call.create({
    userId,
    virtualNumberId,
    telnyxCallControlId: callData['call_control_id'] as string,
    telnyxCallLegId: callData['call_leg_id'] as string,
    direction: 'outbound',
    from: virtualNumber.phoneNumber,
    to,
    status: 'initiated',
    startedAt: new Date(),
    recordingEnabled: true,
  });

  emitToUser(userId, SocketEvents.CALL_INITIATED, {
    callId: call._id.toString(),
    to,
    from: virtualNumber.phoneNumber,
    status: 'initiated',
  });

  return call;
};

// ─── HANDLE CALL ACCEPT (socket: call:accept) ────────────────────────────
export const handleCallAccept = async (callId: string, userId: string): Promise<void> => {
  const call = await Call.findOne({ _id: callId, userId, status: 'ringing' });
  if (!call || !call.telnyxCallControlId) {
    throw Errors.NOT_FOUND('Active incoming call');
  }

  await (telnyxClient as unknown as {
    calls: { answer: (id: string, body: Record<string, unknown>) => Promise<unknown> }
  }).calls.answer(call.telnyxCallControlId, {});
};

// ─── HANDLE CALL DECLINE (socket: call:decline) ──────────────────────────
export const handleCallDecline = async (callId: string, userId: string): Promise<void> => {
  const call = await Call.findOne({ _id: callId, userId });
  if (!call || !call.telnyxCallControlId) return;

  await (telnyxClient as unknown as {
    calls: { hangup: (id: string) => Promise<unknown> }
  }).calls.hangup(call.telnyxCallControlId);
};

// ─── HANGUP CALL ──────────────────────────────────────────────────────────
export const hangupCall = async (callId: string, userId: string): Promise<void> => {
  const call = await Call.findOne({
    _id: callId,
    userId,
    status: { $in: ['initiated', 'ringing', 'in_progress'] },
  });

  if (!call || !call.telnyxCallControlId) {
    throw Errors.NOT_FOUND('Active call');
  }

  await (telnyxClient as unknown as {
    calls: { hangup: (id: string) => Promise<unknown> }
  }).calls.hangup(call.telnyxCallControlId);
};

// ─── HOLD CALL ────────────────────────────────────────────────────────────
export const holdCall = async (callId: string, userId: string): Promise<void> => {
  const call = await Call.findOne({ _id: callId, userId, status: 'in_progress' });
  if (!call || !call.telnyxCallControlId) throw Errors.NOT_FOUND('Active call');

  await (telnyxClient as unknown as {
    calls: {
      hold: (id: string, body: Record<string, unknown>) => Promise<unknown>
    }
  }).calls.hold(call.telnyxCallControlId, {
    audio_url: 'https://audio.telnyx.com/audio-files/music.mp3',
  });
};

// ─── UNHOLD CALL ──────────────────────────────────────────────────────────
export const unholdCall = async (callId: string, userId: string): Promise<void> => {
  const call = await Call.findOne({ _id: callId, userId, status: 'in_progress' });
  if (!call || !call.telnyxCallControlId) throw Errors.NOT_FOUND('Active call');

  await (telnyxClient as unknown as {
    calls: { unhold: (id: string) => Promise<unknown> }
  }).calls.unhold(call.telnyxCallControlId);
};

// ─── FORWARD CALL ─────────────────────────────────────────────────────────
export const forwardActiveCall = async (
  callId: string,
  userId: string,
  forwardTo: string
): Promise<void> => {
  const call = await Call.findOne({ _id: callId, userId, status: 'in_progress' });
  if (!call || !call.telnyxCallControlId) throw Errors.NOT_FOUND('Active call');

  if (!/^\+[1-9]\d{7,14}$/.test(forwardTo)) {
    throw new AppError('Forward-to number must be in E.164 format', 422, 'VALIDATION_ERROR');
  }

  await (telnyxClient as unknown as {
    calls: {
      transfer: (id: string, body: Record<string, unknown>) => Promise<unknown>
    }
  }).calls.transfer(call.telnyxCallControlId, { to: forwardTo });

  await Call.findByIdAndUpdate(callId, { status: 'forwarded' });
};

// ─── GET CALL HISTORY ─────────────────────────────────────────────────────
export const getCallHistory = async (
  userId: string,
  options: {
    page: number;
    limit: number;
    direction?: 'inbound' | 'outbound';
    status?: CallStatus;
    from?: string;
    to?: string;
  }
): Promise<{ calls: ICall[]; total: number }> => {
  const { page, limit, direction, status, from, to } = options;
  const skip = (page - 1) * limit;

  const filter: Record<string, unknown> = { userId };
  if (direction) filter['direction'] = direction;
  if (status) filter['status'] = status;
  if (from) filter['from'] = { $regex: from, $options: 'i' };
  if (to) filter['to'] = { $regex: to, $options: 'i' };

  const [calls, total] = await Promise.all([
    Call.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('virtualNumberId', 'phoneNumber countryCode')
      .populate('contactId', 'name'),
    Call.countDocuments(filter),
  ]);

  return { calls, total };
};

// ─── GET SINGLE CALL ──────────────────────────────────────────────────────
export const getCall = async (callId: string, userId: string): Promise<ICall> => {
  const call = await Call.findOne({ _id: callId, userId })
    .populate('virtualNumberId', 'phoneNumber countryCode')
    .populate('recordingId')
    .populate('contactId', 'name phoneNumbers');

  if (!call) throw Errors.NOT_FOUND('Call');
  return call;
};

// ─── UPDATE CALL NOTES ────────────────────────────────────────────────────
export const updateCallNotes = async (
  callId: string,
  userId: string,
  notes: string
): Promise<ICall> => {
  const call = await Call.findOneAndUpdate(
    { _id: callId, userId },
    { notes },
    { new: true }
  );
  if (!call) throw Errors.NOT_FOUND('Call');
  return call;
};

// ─── EXPORT CALL HISTORY AS CSV ───────────────────────────────────────────
export const exportCallHistory = async (userId: string): Promise<string> => {
  const calls = await Call.find({ userId })
    .sort({ createdAt: -1 })
    .limit(10000)
    .populate('virtualNumberId', 'phoneNumber')
    .lean();

  const headers = ['Date', 'Direction', 'From', 'To', 'Duration (s)', 'Status', 'Cost (USD)', 'Notes'];
  const rows = calls.map((c) => [
    new Date(c.createdAt).toISOString(),
    c.direction,
    c.from,
    c.to,
    c.durationSeconds,
    c.status,
    c.cost.toFixed(4),
    (c.notes ?? '').replace(/,/g, ';'),
  ]);

  const csv = [headers, ...rows].map((row) => row.join(',')).join('\n');
  return csv;
};

// ─── AI SUMMARY JOB ───────────────────────────────────────────────────────
export const runAiSummaryJob = async (callId: string): Promise<void> => {
  const call = await Call.findById(callId).populate('recordingId');
  if (!call) return;

  const recording = call.recordingId
    ? await Recording.findById(call.recordingId as unknown as mongoose.Types.ObjectId)
    : null;

  if (!recording || !recording.s3Key) return;
  if (call.durationSeconds < 30) return; // Skip very short calls

  try {
    await Call.findByIdAndUpdate(callId, { aiSummaryStatus: 'processing' });

    const audioUrl = await getAudioSignedUrl(recording.s3Key);
    const transcription = await transcribeAudio(audioUrl);

    if (transcription) {
      await Recording.findByIdAndUpdate(recording._id, {
        transcription,
        transcriptionStatus: 'done',
      });
    }

    const summary = await generateCallSummary(transcription);

    await Call.findByIdAndUpdate(callId, {
      aiSummary: summary || null,
      aiSummaryStatus: summary ? 'done' : 'failed',
    });

    if (summary) {
      const user = await User.findById(call.userId);
      if (user) {
        notifyCallSummaryReady(user.fcmTokens, callId).catch(console.error);
        emitToUser(call.userId.toString(), SocketEvents.CALL_SUMMARY_READY, {
          callId,
          summary,
        });
      }
    }
  } catch (err) {
    console.error('[AI] Summary job failed for call:', callId, err);
    await Call.findByIdAndUpdate(callId, { aiSummaryStatus: 'failed' });
  }
};

// ─── FINALISE CALL AFTER HANGUP ───────────────────────────────────────────
// Called by Telnyx webhook on call.hangup event
export const finaliseCall = async (params: {
  telnyxCallControlId: string;
  endedAt: Date;
  durationSeconds: number;
  cost: number;
  hangupCause: string;
  status: CallStatus;
}): Promise<ICall | null> => {
  const { telnyxCallControlId, endedAt, durationSeconds, cost, hangupCause, status } = params;

  const call = await Call.findOneAndUpdate(
    { telnyxCallControlId },
    { status, endedAt, durationSeconds, cost, hangupCause },
    { new: true }
  );

  if (!call) return null;

  // Increment usage counter (convert seconds to minutes, round up)
  const minutesUsed = Math.ceil(durationSeconds / 60);
  if (minutesUsed > 0 && status === 'completed') {
    await incrementMinutesUsed(call.userId.toString(), minutesUsed);

    const subscription = await Subscription.findOne({ userId: call.userId });
    if (subscription) {
      const percentage = (subscription.minutesUsed / subscription.minutesLimit) * 100;
      if (percentage >= 80) {
        const user = await User.findById(call.userId);
        if (user) {
          const { notifyUsageAlert } = await import('../../utils/fcm');
          notifyUsageAlert(
            user.fcmTokens,
            'minutes',
            subscription.minutesUsed,
            subscription.minutesLimit
          ).catch(console.error);
        }
      }
    }
  }

  emitToUser(call.userId.toString(), SocketEvents.CALL_ENDED, {
    callId: call._id.toString(),
    duration: durationSeconds,
    cost,
    status,
  });

  return call;
};
