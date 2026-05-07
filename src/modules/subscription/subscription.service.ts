import stripe from '../../config/stripe';
import { Subscription, ISubscription } from './subscription.model';
import { AppError, Errors } from '../../utils/AppError';
import { env } from '../../config/env';

const ACTIVE_STATUSES = ['active', 'trialing'];

// ─── GET SUBSCRIPTION ─────────────────────────────────────────────────────
export const getSubscription = async (userId: string): Promise<ISubscription | null> => {
  return Subscription.findOne({ userId });
};

// ─── CREATE CHECKOUT SESSION ───────────────────────────────────────────────
// Creates a Stripe Checkout Session for the user to enter payment details.
// 7-day trial is included. User is redirected to CLIENT_URL after completion.
export const createCheckoutSession = async (
  userId: string
): Promise<{ checkoutUrl: string }> => {
  const subscription = await Subscription.findOne({ userId });
  if (!subscription) throw Errors.NOT_FOUND('Subscription');

  if (ACTIVE_STATUSES.includes(subscription.status)) {
    throw new AppError('You already have an active subscription', 400, 'ALREADY_SUBSCRIBED');
  }

  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    customer: subscription.stripeCustomerId,
    line_items: [
      {
        price: env.STRIPE_PRICE_ID,
        quantity: 1,
      },
    ],
    subscription_data: {
      trial_period_days: env.STRIPE_TRIAL_DAYS,
      metadata: { userId },
    },
    success_url: `${env.CLIENT_URL}/subscription/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${env.CLIENT_URL}/subscription/cancel`,
    metadata: { userId },
    allow_promotion_codes: true,
  });

  if (!session.url) {
    throw new AppError('Failed to create checkout session', 500, 'STRIPE_ERROR');
  }

  return { checkoutUrl: session.url };
};

// ─── CREATE CUSTOMER PORTAL SESSION ───────────────────────────────────────
// Stripe Customer Portal lets users manage subscription without custom UI.
export const createPortalSession = async (
  userId: string
): Promise<{ portalUrl: string }> => {
  const subscription = await Subscription.findOne({ userId });
  if (!subscription) throw Errors.NOT_FOUND('Subscription');

  const session = await stripe.billingPortal.sessions.create({
    customer: subscription.stripeCustomerId,
    return_url: `${env.CLIENT_URL}/settings/billing`,
  });

  return { portalUrl: session.url };
};

// ─── CANCEL SUBSCRIPTION ──────────────────────────────────────────────────
// Cancels at period end — user keeps access until the end of the paid period.
export const cancelSubscription = async (userId: string): Promise<ISubscription> => {
  const subscription = await Subscription.findOne({ userId });
  if (!subscription || !subscription.stripeSubscriptionId) {
    throw new AppError('No active subscription found', 400, 'NO_SUBSCRIPTION');
  }

  if (!ACTIVE_STATUSES.includes(subscription.status)) {
    throw new AppError('Subscription is not active', 400, 'NOT_ACTIVE');
  }

  await stripe.subscriptions.update(subscription.stripeSubscriptionId, {
    cancel_at_period_end: true,
  });

  subscription.cancelAtPeriodEnd = true;
  await subscription.save();

  return subscription;
};

// ─── REACTIVATE SUBSCRIPTION ──────────────────────────────────────────────
// Reverses a cancel_at_period_end cancellation.
export const reactivateSubscription = async (userId: string): Promise<ISubscription> => {
  const subscription = await Subscription.findOne({ userId });
  if (!subscription || !subscription.stripeSubscriptionId) {
    throw new AppError('No subscription found', 400, 'NO_SUBSCRIPTION');
  }

  if (!subscription.cancelAtPeriodEnd) {
    throw new AppError('Subscription is not set to cancel', 400, 'NOT_CANCELING');
  }

  await stripe.subscriptions.update(subscription.stripeSubscriptionId, {
    cancel_at_period_end: false,
  });

  subscription.cancelAtPeriodEnd = false;
  await subscription.save();

  return subscription;
};

// ─── LIST INVOICES ─────────────────────────────────────────────────────────
export const listInvoices = async (userId: string): Promise<unknown[]> => {
  const subscription = await Subscription.findOne({ userId });
  if (!subscription) return [];

  const invoices = await stripe.invoices.list({
    customer: subscription.stripeCustomerId,
    limit: 24, // 2 years of monthly invoices
  });

  return invoices.data.map((inv) => ({
    id: inv.id,
    amount: inv.amount_paid / 100, // Convert cents to dollars
    currency: inv.currency,
    status: inv.status,
    invoiceUrl: inv.hosted_invoice_url,
    pdfUrl: inv.invoice_pdf,
    period: {
      start: new Date(inv.period_start * 1000),
      end: new Date(inv.period_end * 1000),
    },
    createdAt: new Date(inv.created * 1000),
  }));
};

// ─── GET USAGE ─────────────────────────────────────────────────────────────
export const getUsage = async (userId: string) => {
  const subscription = await Subscription.findOne({ userId });
  if (!subscription) throw Errors.NOT_FOUND('Subscription');

  return {
    minutes: {
      used: subscription.minutesUsed,
      limit: subscription.minutesLimit,
      remaining: Math.max(0, subscription.minutesLimit - subscription.minutesUsed),
      percentage: Math.round((subscription.minutesUsed / subscription.minutesLimit) * 100),
    },
    sms: {
      used: subscription.smsUsed,
      limit: subscription.smsLimit,
      remaining: Math.max(0, subscription.smsLimit - subscription.smsUsed),
      percentage: Math.round((subscription.smsUsed / subscription.smsLimit) * 100),
    },
    status: subscription.status,
    currentPeriodEnd: subscription.currentPeriodEnd,
    cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
  };
};

// ─── INCREMENT USAGE (called by call/sms services) ─────────────────────────
export const incrementMinutesUsed = async (
  userId: string,
  minutes: number
): Promise<void> => {
  await Subscription.findOneAndUpdate(
    { userId },
    { $inc: { minutesUsed: minutes } }
  );
};

export const incrementSmsUsed = async (userId: string): Promise<void> => {
  await Subscription.findOneAndUpdate({ userId }, { $inc: { smsUsed: 1 } });
};
