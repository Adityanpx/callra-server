import { Request, Response } from 'express';
import * as voicemailService from './voicemail.service';
import { asyncHandler } from '../../utils/asyncHandler';
import { sendSuccess, sendPaginated } from '../../utils/response';
import { z } from 'zod';

// ─── GET /voicemail ───────────────────────────────────────────────────────
export const listVoicemails = asyncHandler(async (req: Request, res: Response) => {
  const schema = z.object({
    page: z.coerce.number().min(1).default(1),
    limit: z.coerce.number().min(1).max(50).default(20),
    unreadOnly: z.coerce.boolean().default(false),
  });
  const options = schema.parse(req.query);
  const { voicemails, total } = await voicemailService.listVoicemails(req.user!.userId, options);
  sendPaginated(res, voicemails, { page: options.page, limit: options.limit, total });
});

// ─── GET /voicemail/unread-count ──────────────────────────────────────────
export const getUnreadCount = asyncHandler(async (req: Request, res: Response) => {
  const count = await voicemailService.getUnreadCount(req.user!.userId);
  sendSuccess(res, { count });
});

// ─── GET /voicemail/:id ───────────────────────────────────────────────────
export const getVoicemail = asyncHandler(async (req: Request, res: Response) => {
  const voicemail = await voicemailService.getVoicemail(req.params.id, req.user!.userId);
  sendSuccess(res, { voicemail });
});

// ─── GET /voicemail/:id/audio ─────────────────────────────────────────────
export const getAudioUrl = asyncHandler(async (req: Request, res: Response) => {
  const url = await voicemailService.getAudioUrl(req.params.id, req.user!.userId);
  sendSuccess(res, { url, expiresInSeconds: 3600 });
});

// ─── PATCH /voicemail/:id/read ────────────────────────────────────────────
export const markAsRead = asyncHandler(async (req: Request, res: Response) => {
  const voicemail = await voicemailService.markAsRead(req.params.id, req.user!.userId);
  sendSuccess(res, { voicemail });
});

// ─── PATCH /voicemail/read-all ────────────────────────────────────────────
export const markAllAsRead = asyncHandler(async (req: Request, res: Response) => {
  await voicemailService.markAllAsRead(req.user!.userId);
  sendSuccess(res, { message: 'All voicemails marked as read' });
});

// ─── DELETE /voicemail/:id ────────────────────────────────────────────────
export const deleteVoicemail = asyncHandler(async (req: Request, res: Response) => {
  await voicemailService.deleteVoicemail(req.params.id, req.user!.userId);
  sendSuccess(res, { message: 'Voicemail deleted' });
});
