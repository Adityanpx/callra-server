import { Request, Response } from 'express';
import * as callService from './call.service';
import { asyncHandler } from '../../utils/asyncHandler';
import { sendSuccess, sendCreated, sendPaginated } from '../../utils/response';
import { z } from 'zod';

// ─── POST /calls/outbound ──────────────────────────────────────────────────
export const initiateCall = asyncHandler(async (req: Request, res: Response) => {
  const schema = z.object({
    virtualNumberId: z.string().min(1, 'Virtual number ID is required'),
    to: z.string().regex(/^\+[1-9]\d{7,14}$/, 'Must be E.164 format (+12025550123)'),
  });
  const { virtualNumberId, to } = schema.parse(req.body);
  const call = await callService.initiateOutboundCall(req.user!.userId, virtualNumberId, to);
  sendCreated(res, { call });
});

// ─── POST /calls/:callId/hangup ───────────────────────────────────────────
export const hangup = asyncHandler(async (req: Request, res: Response) => {
  await callService.hangupCall(req.params.callId, req.user!.userId);
  sendSuccess(res, { message: 'Call ended' });
});

// ─── POST /calls/:callId/hold ─────────────────────────────────────────────
export const hold = asyncHandler(async (req: Request, res: Response) => {
  await callService.holdCall(req.params.callId, req.user!.userId);
  sendSuccess(res, { message: 'Call placed on hold' });
});

// ─── POST /calls/:callId/unhold ───────────────────────────────────────────
export const unhold = asyncHandler(async (req: Request, res: Response) => {
  await callService.unholdCall(req.params.callId, req.user!.userId);
  sendSuccess(res, { message: 'Call resumed' });
});

// ─── POST /calls/:callId/forward ──────────────────────────────────────────
export const forward = asyncHandler(async (req: Request, res: Response) => {
  const { forwardTo } = z
    .object({ forwardTo: z.string().regex(/^\+[1-9]\d{7,14}$/) })
    .parse(req.body);
  await callService.forwardActiveCall(req.params.callId, req.user!.userId, forwardTo);
  sendSuccess(res, { message: 'Call forwarded' });
});

// ─── GET /calls ───────────────────────────────────────────────────────────
export const getHistory = asyncHandler(async (req: Request, res: Response) => {
  const schema = z.object({
    page: z.coerce.number().min(1).default(1),
    limit: z.coerce.number().min(1).max(100).default(20),
    direction: z.enum(['inbound', 'outbound']).optional(),
    status: z.enum(['initiated', 'ringing', 'in_progress', 'completed', 'missed', 'failed', 'busy', 'forwarded']).optional(),
    from: z.string().optional(),
    to: z.string().optional(),
  });
  const options = schema.parse(req.query);
  const { calls, total } = await callService.getCallHistory(req.user!.userId, options);
  sendPaginated(res, calls, { page: options.page, limit: options.limit, total });
});

// ─── GET /calls/export ────────────────────────────────────────────────────
export const exportCsv = asyncHandler(async (req: Request, res: Response) => {
  const csv = await callService.exportCallHistory(req.user!.userId);
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="callra_call_history.csv"');
  res.send(csv);
});

// ─── GET /calls/:callId ───────────────────────────────────────────────────
export const getCall = asyncHandler(async (req: Request, res: Response) => {
  const call = await callService.getCall(req.params.callId, req.user!.userId);
  sendSuccess(res, { call });
});

// ─── PATCH /calls/:callId/notes ───────────────────────────────────────────
export const updateNotes = asyncHandler(async (req: Request, res: Response) => {
  const { notes } = z.object({ notes: z.string().max(2000) }).parse(req.body);
  const call = await callService.updateCallNotes(req.params.callId, req.user!.userId, notes);
  sendSuccess(res, { call }, 'Notes updated');
});
