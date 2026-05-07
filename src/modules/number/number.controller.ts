import { Request, Response } from 'express';
import multer from 'multer';
import * as numberService from './number.service';
import { asyncHandler } from '../../utils/asyncHandler';
import { sendSuccess, sendCreated } from '../../utils/response';
import { AppError } from '../../utils/AppError';
import { z } from 'zod';

// Multer for greeting audio upload (memory storage)
export const greetingUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB max
  fileFilter: (_req, file, cb) => {
    const allowed = ['audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/ogg', 'audio/m4a'];
    if (!allowed.includes(file.mimetype)) {
      cb(new AppError('Only audio files (MP3, WAV, OGG, M4A) are allowed', 400, 'INVALID_FILE_TYPE'));
      return;
    }
    cb(null, true);
  },
});

// ─── GET /numbers ──────────────────────────────────────────────────────────
export const listNumbers = asyncHandler(async (req: Request, res: Response) => {
  const numbers = await numberService.listNumbers(req.user!.userId);
  sendSuccess(res, { numbers });
});

// ─── GET /numbers/search ──────────────────────────────────────────────────
export const searchNumbers = asyncHandler(async (req: Request, res: Response) => {
  const schema = z.object({
    countryCode: z.string().length(2).toUpperCase(),
    areaCode: z.string().optional(),
    contains: z.string().optional(),
    limit: z.coerce.number().min(1).max(50).default(20),
  });
  const params = schema.parse(req.query);
  const numbers = await numberService.searchAvailableNumbers(params);
  sendSuccess(res, { numbers, total: numbers.length });
});

// ─── POST /numbers ────────────────────────────────────────────────────────
export const purchaseNumber = asyncHandler(async (req: Request, res: Response) => {
  const { phoneNumber } = z
    .object({ phoneNumber: z.string().regex(/^\+[1-9]\d{7,14}$/, 'Must be E.164 format') })
    .parse(req.body);

  const number = await numberService.purchaseNumber(req.user!.userId, phoneNumber);
  sendCreated(res, { number }, 'Virtual number purchased successfully');
});

// ─── DELETE /numbers/:id ──────────────────────────────────────────────────
export const releaseNumber = asyncHandler(async (req: Request, res: Response) => {
  await numberService.releaseNumber(req.params.id, req.user!.userId);
  sendSuccess(res, { message: 'Number released successfully' });
});

// ─── PATCH /numbers/:id/forward ───────────────────────────────────────────
export const updateForwarding = asyncHandler(async (req: Request, res: Response) => {
  const schema = z.object({
    forwardTo: z.string().regex(/^\+[1-9]\d{7,14}$/).nullable().optional(),
    enabled: z.boolean(),
  });
  const { forwardTo, enabled } = schema.parse(req.body);
  const number = await numberService.updateForwarding(
    req.params.id,
    req.user!.userId,
    forwardTo ?? null,
    enabled
  );
  sendSuccess(res, { number }, 'Call forwarding updated');
});

// ─── PATCH /numbers/:id/dnd ───────────────────────────────────────────────
export const updateDnd = asyncHandler(async (req: Request, res: Response) => {
  const schema = z.object({
    enabled: z.boolean(),
    schedule: z
      .object({
        enabled: z.boolean().optional(),
        startTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
        endTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
        timezone: z.string().optional(),
      })
      .optional(),
  });
  const { enabled, schedule } = schema.parse(req.body);
  const number = await numberService.updateDnd(req.params.id, req.user!.userId, enabled, schedule);
  sendSuccess(res, { number }, 'Do Not Disturb settings updated');
});

// ─── PATCH /numbers/:id/primary ───────────────────────────────────────────
export const setPrimary = asyncHandler(async (req: Request, res: Response) => {
  const number = await numberService.setPrimaryNumber(req.params.id, req.user!.userId);
  sendSuccess(res, { number }, 'Primary number updated');
});

// ─── POST /numbers/:id/greeting ───────────────────────────────────────────
export const uploadGreeting = asyncHandler(async (req: Request, res: Response) => {
  if (!req.file) throw new AppError('No audio file uploaded', 400, 'NO_FILE');
  const number = await numberService.uploadGreeting(
    req.params.id,
    req.user!.userId,
    req.file.buffer
  );
  sendSuccess(res, { number }, 'Voicemail greeting updated');
});
