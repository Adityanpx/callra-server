import mongoose from 'mongoose';
import { Call } from '../call/call.model';
import { SmsMessage } from '../sms/sms.model';
import { Subscription } from '../subscription/subscription.model';

// ─── SUMMARY ──────────────────────────────────────────────────────────────
export const getSummary = async (userId: string) => {
  const uid = new mongoose.Types.ObjectId(userId);

  const subscription = await Subscription.findOne({ userId });

  const [callStats, smsStats] = await Promise.all([
    Call.aggregate([
      {
        $match: {
          userId: uid,
          status: 'completed',
          createdAt: {
            $gte: subscription?.currentPeriodStart ?? new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
          },
        },
      },
      {
        $group: {
          _id: null,
          totalCalls: { $sum: 1 },
          totalDuration: { $sum: '$durationSeconds' },
          totalCost: { $sum: '$cost' },
          inboundCount: { $sum: { $cond: [{ $eq: ['$direction', 'inbound'] }, 1, 0] } },
          outboundCount: { $sum: { $cond: [{ $eq: ['$direction', 'outbound'] }, 1, 0] } },
          missedCount: { $sum: { $cond: [{ $eq: ['$status', 'missed'] }, 1, 0] } },
        },
      },
    ]),
    SmsMessage.aggregate([
      {
        $match: {
          userId: uid,
          createdAt: {
            $gte: subscription?.currentPeriodStart ?? new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
          },
        },
      },
      {
        $group: {
          _id: null,
          totalSent: { $sum: { $cond: [{ $eq: ['$direction', 'outbound'] }, 1, 0] } },
          totalReceived: { $sum: { $cond: [{ $eq: ['$direction', 'inbound'] }, 1, 0] } },
        },
      },
    ]),
  ]);

  const cs = callStats[0] ?? {
    totalCalls: 0,
    totalDuration: 0,
    totalCost: 0,
    inboundCount: 0,
    outboundCount: 0,
    missedCount: 0,
  };
  const ss = smsStats[0] ?? { totalSent: 0, totalReceived: 0 };

  return {
    calls: {
      total: cs.totalCalls,
      totalDurationSeconds: cs.totalDuration,
      totalDurationMinutes: Math.round(cs.totalDuration / 60),
      totalCostUsd: parseFloat(cs.totalCost.toFixed(4)),
      inbound: cs.inboundCount,
      outbound: cs.outboundCount,
      missed: cs.missedCount,
    },
    sms: {
      sent: ss.totalSent,
      received: ss.totalReceived,
      total: ss.totalSent + ss.totalReceived,
    },
    usage: {
      minutesUsed: subscription?.minutesUsed ?? 0,
      minutesLimit: subscription?.minutesLimit ?? 500,
      minutesRemaining: Math.max(0, (subscription?.minutesLimit ?? 500) - (subscription?.minutesUsed ?? 0)),
      smsUsed: subscription?.smsUsed ?? 0,
      smsLimit: subscription?.smsLimit ?? 500,
    },
    periodEnd: subscription?.currentPeriodEnd,
  };
};

// ─── DAILY CALL TREND ─────────────────────────────────────────────────────
export const getDailyCallTrend = async (userId: string) => {
  const uid = new mongoose.Types.ObjectId(userId);
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  return Call.aggregate([
    {
      $match: {
        userId: uid,
        status: { $in: ['completed', 'missed'] },
        createdAt: { $gte: thirtyDaysAgo },
      },
    },
    {
      $group: {
        _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
        count: { $sum: 1 },
        totalDuration: { $sum: '$durationSeconds' },
        completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
        missed: { $sum: { $cond: [{ $eq: ['$status', 'missed'] }, 1, 0] } },
      },
    },
    { $sort: { _id: 1 } },
    {
      $project: {
        _id: 0,
        date: '$_id',
        count: 1,
        totalDuration: 1,
        completed: 1,
        missed: 1,
      },
    },
  ]);
};

// ─── TOP CALLED NUMBERS ───────────────────────────────────────────────────
export const getTopNumbers = async (userId: string, limit = 10) => {
  const uid = new mongoose.Types.ObjectId(userId);

  return Call.aggregate([
    { $match: { userId: uid, direction: 'outbound', status: 'completed' } },
    {
      $group: {
        _id: '$to',
        callCount: { $sum: 1 },
        totalDuration: { $sum: '$durationSeconds' },
        totalCost: { $sum: '$cost' },
        lastCalled: { $max: '$createdAt' },
      },
    },
    { $sort: { callCount: -1 } },
    { $limit: limit },
    {
      $project: {
        _id: 0,
        number: '$_id',
        callCount: 1,
        totalDurationSeconds: '$totalDuration',
        totalCostUsd: { $round: ['$totalCost', 4] },
        lastCalled: 1,
      },
    },
  ]);
};

// ─── PEAK HOURS ───────────────────────────────────────────────────────────
export const getPeakHours = async (userId: string) => {
  const uid = new mongoose.Types.ObjectId(userId);

  return Call.aggregate([
    { $match: { userId: uid, status: { $in: ['completed', 'missed'] } } },
    {
      $group: {
        _id: { $hour: '$createdAt' },
        count: { $sum: 1 },
      },
    },
    { $sort: { _id: 1 } },
    {
      $project: {
        _id: 0,
        hour: '$_id',
        count: 1,
      },
    },
  ]);
};

// ─── COST BREAKDOWN ───────────────────────────────────────────────────────
export const getCostBreakdown = async (userId: string) => {
  const uid = new mongoose.Types.ObjectId(userId);
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  return Call.aggregate([
    {
      $match: {
        userId: uid,
        status: 'completed',
        createdAt: { $gte: thirtyDaysAgo },
      },
    },
    {
      $group: {
        _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
        totalCost: { $sum: '$cost' },
        callCount: { $sum: 1 },
      },
    },
    { $sort: { _id: 1 } },
    {
      $project: {
        _id: 0,
        date: '$_id',
        totalCostUsd: { $round: ['$totalCost', 4] },
        callCount: 1,
      },
    },
  ]);
};

// ─── DAILY SMS TREND ──────────────────────────────────────────────────────
export const getDailySMSTrend = async (userId: string) => {
  const uid = new mongoose.Types.ObjectId(userId);
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  return SmsMessage.aggregate([
    {
      $match: {
        userId: uid,
        createdAt: { $gte: thirtyDaysAgo },
      },
    },
    {
      $group: {
        _id: {
          date: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
        },
        sent: { $sum: { $cond: [{ $eq: ['$direction', 'outbound'] }, 1, 0] } },
        received: { $sum: { $cond: [{ $eq: ['$direction', 'inbound'] }, 1, 0] } },
      },
    },
    { $sort: { '_id.date': 1 } },
    {
      $project: {
        _id: 0,
        date: '$_id.date',
        sent: 1,
        received: 1,
      },
    },
  ]);
};
