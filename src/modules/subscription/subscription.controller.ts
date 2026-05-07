import { Request, Response } from 'express';
import * as subscriptionService from './subscription.service';
import { asyncHandler } from '../../utils/asyncHandler';
import { sendSuccess } from '../../utils/response';

// ─── GET /subscription ────────────────────────────────────────────────────
export const getSubscription = asyncHandler(async (req: Request, res: Response) => {
  const subscription = await subscriptionService.getSubscription(req.user!.userId);
  sendSuccess(res, { subscription });
});

// ─── POST /subscription/checkout ──────────────────────────────────────────
export const createCheckout = asyncHandler(async (req: Request, res: Response) => {
  const result = await subscriptionService.createCheckoutSession(req.user!.userId);
  sendSuccess(res, result);
});

// ─── POST /subscription/portal ────────────────────────────────────────────
export const createPortal = asyncHandler(async (req: Request, res: Response) => {
  const result = await subscriptionService.createPortalSession(req.user!.userId);
  sendSuccess(res, result);
});

// ─── POST /subscription/cancel ────────────────────────────────────────────
export const cancelSubscription = asyncHandler(async (req: Request, res: Response) => {
  const subscription = await subscriptionService.cancelSubscription(req.user!.userId);
  sendSuccess(
    res,
    { subscription },
    'Subscription will be canceled at the end of the billing period'
  );
});

// ─── POST /subscription/reactivate ────────────────────────────────────────
export const reactivateSubscription = asyncHandler(async (req: Request, res: Response) => {
  const subscription = await subscriptionService.reactivateSubscription(req.user!.userId);
  sendSuccess(res, { subscription }, 'Subscription reactivated');
});

// ─── GET /subscription/invoices ───────────────────────────────────────────
export const listInvoices = asyncHandler(async (req: Request, res: Response) => {
  const invoices = await subscriptionService.listInvoices(req.user!.userId);
  sendSuccess(res, { invoices });
});

// ─── GET /subscription/usage ──────────────────────────────────────────────
export const getUsage = asyncHandler(async (req: Request, res: Response) => {
  const usage = await subscriptionService.getUsage(req.user!.userId);
  sendSuccess(res, { usage });
});
