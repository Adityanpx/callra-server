import mongoose from 'mongoose';
import { Voicemail, IVoicemail } from './voicemail.model';
import { User } from '../user/user.model';
import { emitToUser, SocketEvents } from '../../socket/socket';
import { notifyNewVoicemail } from '../../utils/fcm';
import { transcribeAudio } from '../../utils/ai';
import { getAudioSignedUrl, deleteFile, StorageKeys, downloadAndStore } from '../../utils/storage';
import { Errors } from '../../utils/AppError';

// ─── LIST VOICEMAILS ──────────────────────────────────────────────────────
export const listVoicemails = async (
  userId: string,
  options: { page: number; limit: number; unreadOnly?: boolean }
): Promise<{ voicemails: IVoicemail[]; total: number }> => {
  const { page, limit, unreadOnly } = options;
  const skip = (page - 1) * limit;

  const filter: Record<string, unknown> = { userId };
  if (unreadOnly) filter['isRead'] = false;

  const [voicemails, total] = await Promise.all([
    Voicemail.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('virtualNumberId', 'phoneNumber'),
    Voicemail.countDocuments(filter),
  ]);

  return { voicemails, total };
};

// ─── GET SINGLE VOICEMAIL ─────────────────────────────────────────────────
export const getVoicemail = async (voicemailId: string, userId: string): Promise<IVoicemail> => {
  const voicemail = await Voicemail.findOne({ _id: voicemailId, userId }).populate(
    'virtualNumberId',
    'phoneNumber'
  );
  if (!voicemail) throw Errors.NOT_FOUND('Voicemail');
  return voicemail;
};

// ─── GET SIGNED AUDIO URL ─────────────────────────────────────────────────
export const getAudioUrl = async (voicemailId: string, userId: string): Promise<string> => {
  const voicemail = await Voicemail.findOne({ _id: voicemailId, userId });
  if (!voicemail) throw Errors.NOT_FOUND('Voicemail');
  return getAudioSignedUrl(voicemail.s3Key);
};

// ─── MARK AS READ ─────────────────────────────────────────────────────────
export const markAsRead = async (voicemailId: string, userId: string): Promise<IVoicemail> => {
  const voicemail = await Voicemail.findOneAndUpdate(
    { _id: voicemailId, userId },
    { isRead: true },
    { new: true }
  );
  if (!voicemail) throw Errors.NOT_FOUND('Voicemail');
  return voicemail;
};

// ─── MARK ALL AS READ ─────────────────────────────────────────────────────
export const markAllAsRead = async (userId: string): Promise<void> => {
  await Voicemail.updateMany({ userId, isRead: false }, { isRead: true });
};

// ─── DELETE VOICEMAIL ─────────────────────────────────────────────────────
export const deleteVoicemail = async (voicemailId: string, userId: string): Promise<void> => {
  const voicemail = await Voicemail.findOne({ _id: voicemailId, userId });
  if (!voicemail) throw Errors.NOT_FOUND('Voicemail');

  await deleteFile(voicemail.s3Key).catch((err) =>
    console.error('[Storage] Failed to delete voicemail audio:', err)
  );

  await voicemail.deleteOne();
};

// ─── GET UNREAD COUNT ─────────────────────────────────────────────────────
export const getUnreadCount = async (userId: string): Promise<number> => {
  return Voicemail.countDocuments({ userId, isRead: false });
};

// ─── CREATE VOICEMAIL ─────────────────────────────────────────────────────
// Called by Telnyx webhook handler when a voicemail recording is completed
export const createVoicemail = async (params: {
  userId: string;
  virtualNumberId: string;
  callId?: string;
  from: string;
  recordingUrl: string;       // Telnyx temporary URL
  durationSeconds: number;
}): Promise<IVoicemail> => {
  const { userId, virtualNumberId, callId, from, recordingUrl, durationSeconds } = params;

  const voicemailId = new mongoose.Types.ObjectId().toString();
  const s3Key = StorageKeys.voicemail(userId, voicemailId);

  await downloadAndStore({
    sourceUrl: recordingUrl,
    destKey: s3Key,
    contentType: 'audio/mpeg',
  });

  const voicemail = await Voicemail.create({
    _id: voicemailId,
    userId,
    virtualNumberId,
    callId: callId ?? null,
    from,
    s3Key,
    durationSeconds,
    transcriptionStatus: 'pending',
    isRead: false,
  });

  const user = await User.findById(userId);
  if (user) {
    emitToUser(userId, SocketEvents.VOICEMAIL_NEW, {
      voicemailId: voicemail._id.toString(),
      from,
      duration: durationSeconds,
    });
    notifyNewVoicemail(user.fcmTokens, from, durationSeconds, voicemail._id.toString()).catch(
      console.error
    );
  }

  // Transcribe asynchronously
  transcribeVoicemail(voicemail._id.toString(), s3Key).catch(console.error);

  return voicemail;
};

// ─── TRANSCRIBE VOICEMAIL (background job) ────────────────────────────────
const transcribeVoicemail = async (voicemailId: string, s3Key: string): Promise<void> => {
  try {
    const signedUrl = await getAudioSignedUrl(s3Key);
    const transcription = await transcribeAudio(signedUrl);

    await Voicemail.findByIdAndUpdate(voicemailId, {
      transcription: transcription || null,
      transcriptionStatus: transcription ? 'done' : 'failed',
    });
  } catch (err) {
    console.error('[AI] Voicemail transcription failed:', err);
    await Voicemail.findByIdAndUpdate(voicemailId, { transcriptionStatus: 'failed' });
  }
};
