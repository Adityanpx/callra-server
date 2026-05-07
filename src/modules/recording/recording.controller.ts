import { Request, Response } from 'express';
import { Recording } from './recording.model';
import { asyncHandler } from '../../utils/asyncHandler';
import { sendSuccess, sendPaginated } from '../../utils/response';
import { getAudioSignedUrl, deleteFile } from '../../utils/storage';
import { Call } from '../call/call.model';
import { Errors } from '../../utils/AppError';
import { z } from 'zod';

// ─── GET /recordings ──────────────────────────────────────────────────────
export const listRecordings = asyncHandler(async (req: Request, res: Response) => {
  const schema = z.object({
    page: z.coerce.number().min(1).default(1),
    limit: z.coerce.number().min(1).max(50).default(20),
  });
  const { page, limit } = schema.parse(req.query);
  const skip = (page - 1) * limit;

  const [recordings, total] = await Promise.all([
    Recording.find({ userId: req.user!.userId })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('callId', 'from to direction durationSeconds createdAt'),
    Recording.countDocuments({ userId: req.user!.userId }),
  ]);

  sendPaginated(res, recordings, { page, limit, total });
});

// ─── GET /recordings/:id ──────────────────────────────────────────────────
export const getRecording = asyncHandler(async (req: Request, res: Response) => {
  const recording = await Recording.findOne({
    _id: req.params.id,
    userId: req.user!.userId,
  }).populate('callId', 'from to direction durationSeconds answeredAt endedAt');

  if (!recording) throw Errors.NOT_FOUND('Recording');
  sendSuccess(res, { recording });
});

// ─── GET /recordings/:id/url ──────────────────────────────────────────────
export const getSignedUrl = asyncHandler(async (req: Request, res: Response) => {
  const recording = await Recording.findOne({
    _id: req.params.id,
    userId: req.user!.userId,
  });
  if (!recording) throw Errors.NOT_FOUND('Recording');

  const url = await getAudioSignedUrl(recording.s3Key);
  sendSuccess(res, { url, expiresInSeconds: 3600 });
});

// ─── DELETE /recordings/:id ───────────────────────────────────────────────
export const deleteRecording = asyncHandler(async (req: Request, res: Response) => {
  const recording = await Recording.findOne({
    _id: req.params.id,
    userId: req.user!.userId,
  });
  if (!recording) throw Errors.NOT_FOUND('Recording');

  await deleteFile(recording.s3Key).catch((err) =>
    console.error('[Storage] Failed to delete recording:', err)
  );

  await Call.findByIdAndUpdate(recording.callId, { recordingId: null });
  await recording.deleteOne();

  sendSuccess(res, { message: 'Recording deleted' });
});
