import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import { Call } from '../call/call.model';
import { Recording } from '../recording/recording.model';
import { User } from '../user/user.model';
import { finaliseCall, runAiSummaryJob } from '../call/call.service';
import { getNumberByPhone, isDndActive } from '../number/number.service';
import { createVoicemail } from '../voicemail/voicemail.service';
import { emitToUser, SocketEvents } from '../../socket/socket';
import { notifyIncomingCall, notifyMissedCall, notifyNewSms } from '../../utils/fcm';
import { downloadAndStore, StorageKeys } from '../../utils/storage';
import { env } from '../../config/env';
import telnyxClient from '../../config/telnyx';

const router = Router();

// ─── POST /webhook/telnyx ──────────────────────────────────────────────────
router.post('/', async (req: Request, res: Response): Promise<void> => {
  const signature = req.headers['telnyx-signature-ed25519'] as string | undefined;
  const timestamp = req.headers['telnyx-timestamp'] as string | undefined;

  if (!signature || !timestamp) {
    res.status(400).json({ error: 'Missing Telnyx signature headers' });
    return;
  }

  const rawBody = req.body as Buffer;
  const isValid = verifyTelnyxSignature(rawBody, signature, timestamp);

  if (!isValid) {
    console.error('[Telnyx Webhook] Signature verification failed');
    res.status(400).json({ error: 'Invalid webhook signature' });
    return;
  }

  let event: TelnyxEvent;
  try {
    event = JSON.parse(rawBody.toString()) as TelnyxEvent;
  } catch {
    res.status(400).json({ error: 'Invalid JSON body' });
    return;
  }

  // Acknowledge immediately — Telnyx expects 200 within a few seconds
  res.status(200).json({ received: true });

  // Process asynchronously
  handleTelnyxEvent(event).catch((err) => {
    console.error(`[Telnyx Webhook] Error processing event ${event.data?.event_type}:`, err);
  });
});

// ─── SIGNATURE VERIFICATION ───────────────────────────────────────────────
const verifyTelnyxSignature = (
  rawBody: Buffer,
  signature: string,
  timestamp: string
): boolean => {
  try {
    const secret = env.TELNYX_WEBHOOK_SECRET;
    const message = `${timestamp}|${rawBody.toString()}`;
    const hmac = crypto.createHmac('sha256', secret);
    hmac.update(message);
    const expectedSignature = hmac.digest('base64');
    return crypto.timingSafeEqual(
      Buffer.from(signature),
      Buffer.from(expectedSignature)
    );
  } catch {
    return false;
  }
};

// ─── TYPES ────────────────────────────────────────────────────────────────
interface TelnyxEvent {
  data: {
    event_type: string;
    id: string;
    payload: Record<string, unknown>;
  };
  meta?: Record<string, unknown>;
}

// ─── EVENT DISPATCHER ─────────────────────────────────────────────────────
const handleTelnyxEvent = async (event: TelnyxEvent): Promise<void> => {
  const eventType = event.data?.event_type;
  const payload = event.data?.payload ?? {};

  console.log(`[Telnyx Webhook] Event: ${eventType}`);

  switch (eventType) {
    case 'call.initiated':
      await handleCallInitiated(payload);
      break;
    case 'call.answered':
      await handleCallAnswered(payload);
      break;
    case 'call.hangup':
      await handleCallHangup(payload);
      break;
    case 'call.recording.saved':
      await handleRecordingSaved(payload);
      break;
    case 'message.received':
      await handleMessageReceived(payload);
      break;
    case 'message.sent':
    case 'message.delivered':
    case 'message.failed':
      await handleMessageStatus(eventType, payload);
      break;
    default:
      console.log(`[Telnyx Webhook] Unhandled event: ${eventType}`);
  }
};

// ─── CALL INITIATED ───────────────────────────────────────────────────────
const handleCallInitiated = async (payload: Record<string, unknown>): Promise<void> => {
  const callControlId = payload['call_control_id'] as string;
  const callLegId = payload['call_leg_id'] as string;
  const direction = payload['direction'] as 'incoming' | 'outgoing';
  const from = payload['from'] as string;
  const to = payload['to'] as string;

  if (direction === 'outgoing') {
    await Call.findOneAndUpdate(
      { telnyxCallControlId: callControlId },
      { status: 'ringing', telnyxCallLegId: callLegId }
    );

    const call = await Call.findOne({ telnyxCallControlId: callControlId });
    if (call) {
      emitToUser(call.userId.toString(), SocketEvents.CALL_RINGING, {
        callId: call._id.toString(),
      });
    }
    return;
  }

  // ── INBOUND CALL ────────────────────────────────────────────────────────
  const virtualNumber = await getNumberByPhone(to);
  if (!virtualNumber) {
    console.warn(`[Telnyx] Inbound call to unknown number: ${to}`);
    await (telnyxClient as unknown as {
      calls: { hangup: (id: string) => Promise<unknown> }
    }).calls.hangup(callControlId);
    return;
  }

  const userId = virtualNumber.userId.toString();

  // Check DND — create a call doc first so recording.saved can find it
  if (isDndActive(virtualNumber)) {
    await Call.create({
      userId,
      virtualNumberId: virtualNumber._id,
      telnyxCallControlId: callControlId,
      telnyxCallLegId: callLegId,
      direction: 'inbound',
      from,
      to,
      status: 'ringing',
      startedAt: new Date(),
      recordingEnabled: false, // Voicemail, not a call recording
    });
    await routeToVoicemail(callControlId, virtualNumber._id.toString(), userId, from);
    return;
  }

  // Check call forwarding
  if (virtualNumber.forwardEnabled && virtualNumber.forwardTo) {
    await (telnyxClient as unknown as {
      calls: {
        transfer: (id: string, body: Record<string, unknown>) => Promise<unknown>
      }
    }).calls.transfer(callControlId, { to: virtualNumber.forwardTo });

    await Call.create({
      userId,
      virtualNumberId: virtualNumber._id,
      telnyxCallControlId: callControlId,
      telnyxCallLegId: callLegId,
      direction: 'inbound',
      from,
      to,
      status: 'forwarded',
      startedAt: new Date(),
      recordingEnabled: false,
    });
    return;
  }

  // Create inbound call record
  const call = await Call.create({
    userId,
    virtualNumberId: virtualNumber._id,
    telnyxCallControlId: callControlId,
    telnyxCallLegId: callLegId,
    direction: 'inbound',
    from,
    to,
    status: 'ringing',
    startedAt: new Date(),
    recordingEnabled: true,
  });

  const user = await User.findById(userId);
  if (!user) return;

  // Emit via Socket.io (primary — if app is open)
  emitToUser(userId, SocketEvents.CALL_INCOMING, {
    callId: call._id.toString(),
    from,
    callControlId,
  });

  // FCM push (fallback — if app is backgrounded)
  notifyIncomingCall(user.fcmTokens, from, call._id.toString()).catch(console.error);
};

// ─── CALL ANSWERED ────────────────────────────────────────────────────────
const handleCallAnswered = async (payload: Record<string, unknown>): Promise<void> => {
  const callControlId = payload['call_control_id'] as string;
  const now = new Date();

  const call = await Call.findOneAndUpdate(
    { telnyxCallControlId: callControlId },
    { status: 'in_progress', answeredAt: now },
    { new: true }
  );

  if (!call) return;

  // Start recording
  await (telnyxClient as unknown as {
    calls: {
      record_start: (id: string, body: Record<string, unknown>) => Promise<unknown>
    }
  }).calls.record_start(callControlId, {
    format: 'mp3',
    channels: 'dual',
    play_beep: false,
  }).catch(console.error);

  emitToUser(call.userId.toString(), SocketEvents.CALL_ANSWERED, {
    callId: call._id.toString(),
    answeredAt: now.toISOString(),
  });
};

// ─── CALL HANGUP ──────────────────────────────────────────────────────────
const handleCallHangup = async (payload: Record<string, unknown>): Promise<void> => {
  const callControlId = payload['call_control_id'] as string;
  const hangupCause = (payload['hangup_cause'] as string) ?? 'normal_clearing';
  const startTime = payload['start_time'] as string | undefined;
  const endTime = payload['end_time'] as string | undefined;

  let durationSeconds = 0;
  if (startTime && endTime) {
    durationSeconds = Math.floor(
      (new Date(endTime).getTime() - new Date(startTime).getTime()) / 1000
    );
  }

  const existingCall = await Call.findOne({ telnyxCallControlId: callControlId });
  if (!existingCall) return;

  let finalStatus: 'completed' | 'missed' | 'failed' | 'busy';

  if (existingCall.direction === 'inbound' && existingCall.status === 'ringing') {
    finalStatus = 'missed';
  } else if (hangupCause === 'user_busy') {
    finalStatus = 'busy';
  } else if (hangupCause === 'normal_clearing' || hangupCause === 'originator_cancel') {
    finalStatus = durationSeconds > 0 ? 'completed' : 'missed';
  } else {
    finalStatus = 'failed';
  }

  // Estimate cost (placeholder — real cost from Telnyx CDR or billing webhook)
  const estimatedCostPerMinute = 0.004;
  const cost = parseFloat(((durationSeconds / 60) * estimatedCostPerMinute).toFixed(4));

  const call = await finaliseCall({
    telnyxCallControlId: callControlId,
    endedAt: endTime ? new Date(endTime) : new Date(),
    durationSeconds,
    cost,
    hangupCause,
    status: finalStatus,
  });

  if (!call) return;

  if (finalStatus === 'missed' && call.direction === 'inbound') {
    const user = await User.findById(call.userId);
    if (user) {
      emitToUser(call.userId.toString(), SocketEvents.CALL_MISSED, {
        callId: call._id.toString(),
        from: call.from,
      });
      notifyMissedCall(user.fcmTokens, call.from, call._id.toString()).catch(console.error);
    }
  }
};

// ─── RECORDING SAVED ──────────────────────────────────────────────────────
const handleRecordingSaved = async (payload: Record<string, unknown>): Promise<void> => {
  const callControlId = payload['call_control_id'] as string;
  const recordingId = payload['recording_id'] as string;
  const recordingUrl = payload['recording_urls'] as Record<string, string> | undefined;
  const mp3Url = recordingUrl?.['mp3'];
  const durationSecs = (payload['recording_duration_millis'] as number | undefined ?? 0) / 1000;

  if (!mp3Url) {
    console.warn('[Telnyx] Recording saved event missing mp3 URL');
    return;
  }

  const call = await Call.findOne({ telnyxCallControlId: callControlId });
  if (!call) return;

  // DND voicemail — call was never answered, recordingEnabled is false
  if (!call.recordingEnabled) {
    await createVoicemail({
      userId: call.userId.toString(),
      virtualNumberId: call.virtualNumberId.toString(),
      callId: call._id.toString(),
      from: call.from,
      recordingUrl: mp3Url,
      durationSeconds: Math.round(durationSecs) || call.durationSeconds,
    });
    // Mark the placeholder call as missed
    await Call.findByIdAndUpdate(call._id, { status: 'missed', endedAt: new Date() });
    return;
  }

  const s3Key = StorageKeys.recording(call.userId.toString(), call._id.toString());

  await downloadAndStore({
    sourceUrl: mp3Url,
    destKey: s3Key,
    contentType: 'audio/mpeg',
  });

  const recording = await Recording.create({
    callId: call._id,
    userId: call.userId,
    telnyxRecordingId: recordingId,
    s3Key,
    format: 'mp3',
    durationSeconds: call.durationSeconds,
    transcriptionStatus: 'none',
  });

  await Call.findByIdAndUpdate(call._id, { recordingId: recording._id });

  // Trigger AI summary job (non-blocking)
  runAiSummaryJob(call._id.toString()).catch((err) => {
    console.error('[AI] Summary job error:', err);
  });
};

// ─── MESSAGE RECEIVED (inbound SMS) ──────────────────────────────────────
const handleMessageReceived = async (payload: Record<string, unknown>): Promise<void> => {
  const from = payload['from'] as Record<string, string> | undefined;
  const to = payload['to'] as Array<Record<string, string>> | undefined;
  const text = payload['text'] as string | undefined;
  const messageId = payload['id'] as string;

  const fromNumber = from?.['phone_number'];
  const toNumber = to?.[0]?.['phone_number'];

  if (!fromNumber || !toNumber || !text) return;

  const virtualNumber = await getNumberByPhone(toNumber);
  if (!virtualNumber) return;

  const userId = virtualNumber.userId.toString();

  try {
    const { SmsMessage } = await import('../sms/sms.model');
    const { Subscription } = await import('../subscription/subscription.model');

    const sms = await SmsMessage.create({
      userId,
      virtualNumberId: virtualNumber._id,
      telnyxMessageId: messageId,
      direction: 'inbound',
      from: fromNumber,
      to: toNumber,
      body: text,
      status: 'received',
    });

    await Subscription.findOneAndUpdate({ userId }, { $inc: { smsUsed: 1 } });

    const preview = text.length > 60 ? text.substring(0, 60) + '...' : text;
    emitToUser(userId, SocketEvents.SMS_RECEIVED, {
      smsId: sms._id.toString(),
      from: fromNumber,
      body: text,
      preview,
    });

    const user = await User.findById(userId);
    if (user) {
      notifyNewSms(user.fcmTokens, fromNumber, preview, sms._id.toString()).catch(console.error);
    }
  } catch (err) {
    console.error('[Telnyx] Failed to handle inbound SMS:', err);
  }
};

// ─── MESSAGE STATUS UPDATE ────────────────────────────────────────────────
const handleMessageStatus = async (
  eventType: string,
  payload: Record<string, unknown>
): Promise<void> => {
  const messageId = payload['id'] as string;
  if (!messageId) return;

  const statusMap: Record<string, string> = {
    'message.sent': 'sent',
    'message.delivered': 'delivered',
    'message.failed': 'failed',
  };

  const newStatus = statusMap[eventType];
  if (!newStatus) return;

  try {
    const { SmsMessage } = await import('../sms/sms.model');
    await SmsMessage.findOneAndUpdate({ telnyxMessageId: messageId }, { status: newStatus });
  } catch (err) {
    console.error('[Telnyx] Failed to update SMS status:', err);
  }
};

// ─── ROUTE TO VOICEMAIL ───────────────────────────────────────────────────
const routeToVoicemail = async (
  callControlId: string,
  _virtualNumberId: string,
  _userId: string,
  _from?: string
): Promise<void> => {
  await (telnyxClient as unknown as {
    calls: {
      speak: (id: string, body: Record<string, unknown>) => Promise<unknown>
    }
  }).calls.speak(callControlId, {
    payload: 'Please leave your message after the tone.',
    voice: 'female',
    language: 'en-US',
  }).catch(console.error);

  await (telnyxClient as unknown as {
    calls: {
      record_start: (id: string, body: Record<string, unknown>) => Promise<unknown>
    }
  }).calls.record_start(callControlId, {
    format: 'mp3',
    channels: 'single',
    play_beep: true,
    max_length: 120,
    time_limit_secs: 120,
  }).catch(console.error);
};

export { router as telnyxWebhookRouter };
