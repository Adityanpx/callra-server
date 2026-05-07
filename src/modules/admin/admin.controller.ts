import { Request, Response } from 'express';
import mongoose from 'mongoose';
import { User } from '../user/user.model';
import { Subscription } from '../subscription/subscription.model';
import { Call } from '../call/call.model';
import { asyncHandler } from '../../utils/asyncHandler';
import { sendSuccess, sendPaginated } from '../../utils/response';
import { AppError } from '../../utils/AppError';
import telnyxClient from '../../config/telnyx';
import { z } from 'zod';

// ─── Admin Log Model (inline — lightweight) ────────────────────────────────
const AdminLogSchema = new mongoose.Schema(
  {
    adminId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    action: { type: String, required: true },
    targetUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    meta: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

const AdminLog =
  mongoose.models['AdminLog'] ??
  mongoose.model('AdminLog', AdminLogSchema);

const logAction = async (
  adminId: string,
  action: string,
  targetUserId?: string,
  meta?: object
): Promise<void> => {
  await AdminLog.create({ adminId, action, targetUserId: targetUserId ?? null, meta: meta ?? {} });
};

// ─── GET /admin/stats ─────────────────────────────────────────────────────
export const getStats = asyncHandler(async (_req: Request, res: Response) => {
  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);

  const [
    totalUsers,
    newUsersToday,
    activeSubscriptions,
    trialingSubscriptions,
    canceledSubscriptions,
    pastDueSubscriptions,
    totalCallsToday,
    activeCallsNow,
  ] = await Promise.all([
    User.countDocuments({ isActive: true }),
    User.countDocuments({ createdAt: { $gte: yesterday } }),
    Subscription.countDocuments({ status: 'active' }),
    Subscription.countDocuments({ status: 'trialing' }),
    Subscription.countDocuments({ status: 'canceled' }),
    Subscription.countDocuments({ status: 'past_due' }),
    Call.countDocuments({ createdAt: { $gte: yesterday } }),
    Call.countDocuments({ status: 'in_progress' }),
  ]);

  const mrr = activeSubscriptions * 19; // $19/user

  sendSuccess(res, {
    users: { total: totalUsers, newToday: newUsersToday },
    subscriptions: {
      active: activeSubscriptions,
      trialing: trialingSubscriptions,
      canceled: canceledSubscriptions,
      pastDue: pastDueSubscriptions,
      mrrUsd: mrr,
    },
    calls: { today: totalCallsToday, activeNow: activeCallsNow },
  });
});

// ─── GET /admin/users ─────────────────────────────────────────────────────
export const listUsers = asyncHandler(async (req: Request, res: Response) => {
  const schema = z.object({
    page: z.coerce.number().min(1).default(1),
    limit: z.coerce.number().min(1).max(100).default(20),
    search: z.string().optional(),
    status: z.enum(['active', 'banned', 'unverified']).optional(),
  });
  const { page, limit, search, status } = schema.parse(req.query);
  const skip = (page - 1) * limit;

  const filter: Record<string, unknown> = {};
  if (search) {
    filter['$or'] = [
      { email: { $regex: search, $options: 'i' } },
      { fullName: { $regex: search, $options: 'i' } },
    ];
  }
  if (status === 'banned') filter['isBanned'] = true;
  else if (status === 'unverified') filter['isVerified'] = false;
  else if (status === 'active') { filter['isActive'] = true; filter['isBanned'] = false; }

  const [users, total] = await Promise.all([
    User.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).select('-__v'),
    User.countDocuments(filter),
  ]);

  sendPaginated(res, users, { page, limit, total });
});

// ─── GET /admin/users/:id ─────────────────────────────────────────────────
export const getUserDetail = asyncHandler(async (req: Request, res: Response) => {
  const user = await User.findById(req.params.id);
  if (!user) throw new AppError('User not found', 404, 'NOT_FOUND');

  const subscription = await Subscription.findOne({ userId: req.params.id });

  const [callCount, totalMinutes] = await Promise.all([
    Call.countDocuments({ userId: req.params.id }),
    Call.aggregate([
      { $match: { userId: new mongoose.Types.ObjectId(req.params.id), status: 'completed' } },
      { $group: { _id: null, total: { $sum: '$durationSeconds' } } },
    ]),
  ]);

  sendSuccess(res, {
    user,
    subscription,
    stats: {
      totalCalls: callCount,
      totalMinutes: Math.round((totalMinutes[0]?.total ?? 0) / 60),
    },
  });
});

// ─── PATCH /admin/users/:id/ban ───────────────────────────────────────────
export const banUser = asyncHandler(async (req: Request, res: Response) => {
  const schema = z.object({
    ban: z.boolean(),
    reason: z.string().max(500).optional(),
  });
  const { ban, reason } = schema.parse(req.body);

  const user = await User.findByIdAndUpdate(
    req.params.id,
    { isBanned: ban, banReason: ban ? (reason ?? 'Banned by admin') : null },
    { new: true }
  );
  if (!user) throw new AppError('User not found', 404, 'NOT_FOUND');

  await logAction(req.user!.userId, ban ? 'BAN_USER' : 'UNBAN_USER', req.params.id, { reason });

  sendSuccess(res, { user, message: ban ? 'User banned' : 'User unbanned' });
});

// ─── PATCH /admin/users/:id/credits ──────────────────────────────────────
export const adjustCredits = asyncHandler(async (req: Request, res: Response) => {
  const schema = z.object({
    minutesUsed: z.number().min(0).optional(),
    smsUsed: z.number().min(0).optional(),
  });
  const updates = schema.parse(req.body);

  const subscription = await Subscription.findOneAndUpdate(
    { userId: req.params.id },
    { $set: updates },
    { new: true }
  );
  if (!subscription) throw new AppError('Subscription not found', 404, 'NOT_FOUND');

  await logAction(req.user!.userId, 'ADJUST_CREDITS', req.params.id, updates);

  sendSuccess(res, { subscription }, 'Credits adjusted');
});

// ─── GET /admin/subscriptions ─────────────────────────────────────────────
export const listSubscriptions = asyncHandler(async (req: Request, res: Response) => {
  const schema = z.object({
    page: z.coerce.number().min(1).default(1),
    limit: z.coerce.number().min(1).max(100).default(20),
    status: z.string().optional(),
  });
  const { page, limit, status } = schema.parse(req.query);
  const skip = (page - 1) * limit;

  const filter = status ? { status } : {};

  const [subscriptions, total] = await Promise.all([
    Subscription.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('userId', 'fullName email'),
    Subscription.countDocuments(filter),
  ]);

  sendPaginated(res, subscriptions, { page, limit, total });
});

// ─── GET /admin/telnyx/balance ────────────────────────────────────────────
export const getTelnyxBalance = asyncHandler(async (_req: Request, res: Response) => {
  const response = await (telnyxClient as unknown as {
    balance: { retrieve: () => Promise<unknown> }
  }).balance.retrieve();

  const data = (response as { data: Record<string, unknown> }).data;

  sendSuccess(res, {
    balance: {
      availableCredit: data['available_credit'],
      pendingBalance: data['pending_balance'],
      creditLimit: data['credit_limit'],
      currency: data['currency_code'],
    },
  });
});

// ─── GET /admin/calls/active ──────────────────────────────────────────────
export const getActiveCalls = asyncHandler(async (_req: Request, res: Response) => {
  const calls = await Call.find({ status: 'in_progress' })
    .populate('userId', 'fullName email')
    .populate('virtualNumberId', 'phoneNumber')
    .select('from to direction startedAt answeredAt userId virtualNumberId');

  sendSuccess(res, { activeCalls: calls, count: calls.length });
});

// ─── GET /admin/logs ──────────────────────────────────────────────────────
export const getLogs = asyncHandler(async (req: Request, res: Response) => {
  const schema = z.object({
    page: z.coerce.number().min(1).default(1),
    limit: z.coerce.number().min(1).max(100).default(20),
  });
  const { page, limit } = schema.parse(req.query);
  const skip = (page - 1) * limit;

  const [logs, total] = await Promise.all([
    AdminLog.find()
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('adminId', 'fullName email')
      .populate('targetUserId', 'fullName email'),
    AdminLog.countDocuments(),
  ]);

  sendPaginated(res, logs, { page, limit, total });
});
