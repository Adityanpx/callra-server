import cron from 'node-cron';
import { Subscription } from '../modules/subscription/subscription.model';
import { User } from '../modules/user/user.model';
import { Call } from '../modules/call/call.model';
import { notifyUsageAlert, notifyTrialEnding } from '../utils/fcm';
import { sendUsageLimitEmail, sendTrialEndingEmail } from '../utils/email';
import telnyxClient from '../config/telnyx';

export const initCronJobs = (): void => {
  console.log('⏰ Cron jobs initialised');

  // ─── 1. USAGE ALERT CHECK — every 30 minutes ─────────────────────────────
  cron.schedule('*/30 * * * *', async () => {
    try {
      const subscriptions = await Subscription.find({
        status: { $in: ['active', 'trialing'] },
        $or: [
          {
            $expr: {
              $gte: [{ $divide: ['$minutesUsed', '$minutesLimit'] }, 0.8],
            },
          },
          {
            $expr: {
              $gte: [{ $divide: ['$smsUsed', '$smsLimit'] }, 0.8],
            },
          },
        ],
      });

      for (const sub of subscriptions) {
        const user = await User.findById(sub.userId);
        if (!user) continue;

        const minutesPct = sub.minutesUsed / sub.minutesLimit;
        const smsPct = sub.smsUsed / sub.smsLimit;

        if (minutesPct >= 0.8 && minutesPct < 1.0) {
          notifyUsageAlert(user.fcmTokens, 'minutes', sub.minutesUsed, sub.minutesLimit).catch(
            console.error
          );
          if (minutesPct < 0.85) {
            sendUsageLimitEmail(
              user.email,
              user.fullName,
              'minutes',
              sub.minutesUsed,
              sub.minutesLimit
            ).catch(console.error);
          }
        }

        if (smsPct >= 0.8 && smsPct < 1.0) {
          notifyUsageAlert(user.fcmTokens, 'sms', sub.smsUsed, sub.smsLimit).catch(console.error);
          if (smsPct < 0.85) {
            sendUsageLimitEmail(
              user.email,
              user.fullName,
              'sms',
              sub.smsUsed,
              sub.smsLimit
            ).catch(console.error);
          }
        }
      }
    } catch (err) {
      console.error('[Cron] Usage alert check failed:', err);
    }
  });

  // ─── 2. TRIAL EXPIRY REMINDER — daily at 9:00 AM UTC ────────────────────
  cron.schedule('0 9 * * *', async () => {
    try {
      const oneDayFromNow = new Date(Date.now() + 24 * 60 * 60 * 1000);
      const twoDaysFromNow = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);

      const subscriptions = await Subscription.find({
        status: 'trialing',
        trialEndsAt: { $gte: oneDayFromNow, $lte: twoDaysFromNow },
      });

      for (const sub of subscriptions) {
        const user = await User.findById(sub.userId);
        if (!user) continue;

        const daysLeft = 1;
        sendTrialEndingEmail(user.email, user.fullName, daysLeft).catch(console.error);
        notifyTrialEnding(user.fcmTokens, daysLeft).catch(console.error);

        console.log(`[Cron] Trial ending reminder sent to ${user.email}`);
      }
    } catch (err) {
      console.error('[Cron] Trial reminder failed:', err);
    }
  });

  // ─── 3. TELNYX BALANCE CHECK — daily at 7:00 AM UTC ─────────────────────
  cron.schedule('0 7 * * *', async () => {
    try {
      const response = await (telnyxClient as unknown as {
        balance: { retrieve: () => Promise<unknown> }
      }).balance.retrieve();

      const data = (response as { data: Record<string, unknown> }).data;
      const available = parseFloat((data['available_credit'] as string) ?? '0');

      if (available < 20) {
        console.error(
          `[Cron] ⚠️  TELNYX BALANCE CRITICAL: $${available} remaining — top up immediately`
        );
      } else {
        console.log(`[Cron] Telnyx balance OK: $${available}`);
      }
    } catch (err) {
      console.error('[Cron] Telnyx balance check failed:', err);
    }
  });

  // ─── 4. STALE CALL CLEANUP — every hour ──────────────────────────────────
  // Calls stuck in active states for more than 4 hours are orphaned
  cron.schedule('0 * * * *', async () => {
    try {
      const fourHoursAgo = new Date(Date.now() - 4 * 60 * 60 * 1000);

      const result = await Call.updateMany(
        {
          status: { $in: ['initiated', 'ringing', 'in_progress'] },
          startedAt: { $lt: fourHoursAgo },
        },
        {
          $set: {
            status: 'failed',
            endedAt: new Date(),
            hangupCause: 'cleanup_stale_call',
          },
        }
      );

      if (result.modifiedCount > 0) {
        console.log(`[Cron] Cleaned up ${result.modifiedCount} stale calls`);
      }
    } catch (err) {
      console.error('[Cron] Stale call cleanup failed:', err);
    }
  });
};
