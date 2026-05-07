import { Request, Response } from 'express';
import * as smsService from './sms.service';
import { asyncHandler } from '../../utils/asyncHandler';
import { sendSuccess, sendCreated, sendPaginated } from '../../utils/response';
import { z } from 'zod';

// ─── POST /sms/send ───────────────────────────────────────────────────────
export const sendSms = asyncHandler(async (req: Request, res: Response) => {
  const schema = z.object({
    virtualNumberId: z.string().min(1),
    to: z.string().regex(/^\+[1-9]\d{7,14}$/, 'Must be E.164 format'),
    body: z.string().min(1).max(1600),
  });
  const { virtualNumberId, to, body } = schema.parse(req.body);
  const sms = await smsService.sendSms(req.user!.userId, virtualNumberId, to, body);
  sendCreated(res, { sms });
});

// ─── GET /sms ─────────────────────────────────────────────────────────────
export const getHistory = asyncHandler(async (req: Request, res: Response) => {
  const schema = z.object({
    page: z.coerce.number().min(1).default(1),
    limit: z.coerce.number().min(1).max(100).default(20),
  });
  const options = schema.parse(req.query);
  const { messages, total } = await smsService.getSmsHistory(req.user!.userId, options);
  sendPaginated(res, messages, { page: options.page, limit: options.limit, total });
});

// ─── GET /sms/thread/:number ──────────────────────────────────────────────
export const getThread = asyncHandler(async (req: Request, res: Response) => {
  const schema = z.object({
    page: z.coerce.number().min(1).default(1),
    limit: z.coerce.number().min(1).max(100).default(50),
  });
  const options = schema.parse(req.query);
  const withNumber = decodeURIComponent(req.params.number);
  const { messages, total } = await smsService.getThread(req.user!.userId, withNumber, options);
  sendPaginated(res, messages, { page: options.page, limit: options.limit, total });
});

// ─── DELETE /sms/:id ──────────────────────────────────────────────────────
export const deleteSms = asyncHandler(async (req: Request, res: Response) => {
  await smsService.deleteSms(req.params.id, req.user!.userId);
  sendSuccess(res, { message: 'Message deleted' });
});

// ─── GET /sms/templates ───────────────────────────────────────────────────
export const getTemplates = asyncHandler(async (req: Request, res: Response) => {
  const templates = await smsService.getTemplates(req.user!.userId);
  sendSuccess(res, { templates });
});

// ─── POST /sms/templates ──────────────────────────────────────────────────
export const createTemplate = asyncHandler(async (req: Request, res: Response) => {
  const schema = z.object({
    name: z.string().trim().min(1).max(100),
    body: z.string().min(1).max(1600),
  });
  const { name, body } = schema.parse(req.body);
  const template = await smsService.createTemplate(req.user!.userId, name, body);
  sendCreated(res, { template });
});

// ─── DELETE /sms/templates/:id ────────────────────────────────────────────
export const deleteTemplate = asyncHandler(async (req: Request, res: Response) => {
  await smsService.deleteTemplate(req.params.id, req.user!.userId);
  sendSuccess(res, { message: 'Template deleted' });
});
