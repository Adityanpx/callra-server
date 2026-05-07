import { Router, Request, Response } from 'express';
import Stripe from 'stripe';
import stripe from '../../config/stripe';
import { Subscription, SubscriptionStatus } from '../subscription/subscription.model';
import { User } from '../user/user.model';
import { env } from '../../config/env';
import {
  sendWelcomeEmail,
  sendTrialEndingEmail,
  sendPaymentFailedEmail,
} from '../../utils/email';
import { notifyPaymentFailed, notifyTrialEnding } from '../../utils/fcm';


const router = Router();

// ─── POST /webhook/stripe ─────────────────────────────────────────────────
router.post('/', async (req: Request, res: Response): Promise<void> => {
  const signature = req.headers['stripe-signature'];

  if (!signature) {
    res.status(400).json({ error: 'Missing stripe-signature header' });
    return;
  }

  let event: Stripe.Event;

  try {
    // req.body is raw Buffer (because of express.raw() in app.ts)
    event = stripe.webhooks.constructEvent(
      req.body as Buffer,
      signature,
      env.STRIPE_WEBHOOK_SECRET
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    console.error(`[Stripe Webhook] Signature verification failed: ${message}`);
    res.status(400).json({ error: `Webhook signature invalid: ${message}` });
    return;
  }

  // Acknowledge receipt immediately — Stripe expects 200 within 30s
  res.status(200).json({ received: true });

  // Process event asynchronously
  try {
    await handleStripeEvent(event);
  } catch (err) {
    console.error(`[Stripe Webhook] Error processing event ${event.type}:`, err);
    // Don't throw — we already sent 200 to Stripe
  }
});

// ─── EVENT DISPATCHER ─────────────────────────────────────────────────────

const handleStripeEvent = async (event: Stripe.Event): Promise<void> => {
  switch (event.type) {
    case 'checkout.session.completed':
      await handleCheckoutComplete(event.data.object as Stripe.Checkout.Session);
      break;

    case 'customer.subscription.updated':
      await handleSubscriptionUpdated(event.data.object as Stripe.Subscription);
      break;

    case 'customer.subscription.deleted':
      await handleSubscriptionDeleted(event.data.object as Stripe.Subscription);
      break;

    case 'invoice.payment_succeeded':
      await handlePaymentSucceeded(event.data.object as Stripe.Invoice);
      break;

    case 'invoice.payment_failed':
      await handlePaymentFailed(event.data.object as Stripe.Invoice);
      break;

    case 'customer.subscription.trial_will_end':
      await handleTrialWillEnd(event.data.object as Stripe.Subscription);
      break;

    default:
      console.log(`[Stripe Webhook] Unhandled event type: ${event.type}`);
  }
};

// ─── HANDLERS ─────────────────────────────────────────────────────────────

const handleCheckoutComplete = async (session: Stripe.Checkout.Session): Promise<void> => {
  const userId = session.metadata?.userId;
  if (!userId) {
    console.error('[Stripe] checkout.session.completed missing userId in metadata');
    return;
  }

  const stripeSubId = session.subscription as string;
  if (!stripeSubId) return;

  const stripeSub = await stripe.subscriptions.retrieve(stripeSubId);

  await Subscription.findOneAndUpdate(
    { userId },
    {
      stripeSubscriptionId: stripeSub.id,
      stripePriceId: stripeSub.items.data[0]?.price.id,
      status: stripeSub.status as SubscriptionStatus,
      trialEndsAt: stripeSub.trial_end ? new Date(stripeSub.trial_end * 1000) : null,
      currentPeriodStart: new Date(stripeSub.current_period_start * 1000),
      currentPeriodEnd: new Date(stripeSub.current_period_end * 1000),
      cancelAtPeriodEnd: stripeSub.cancel_at_period_end,
    }
  );

  const user = await User.findById(userId);
  if (user) {
    sendWelcomeEmail(user.email, user.fullName).catch(console.error);
  }

  console.log(`[Stripe] Checkout complete for user ${userId}, sub ${stripeSub.id}`);
};

const handleSubscriptionUpdated = async (stripeSub: Stripe.Subscription): Promise<void> => {
  const updateData = {
    status: stripeSub.status as SubscriptionStatus,
    stripePriceId: stripeSub.items.data[0]?.price.id,
    trialEndsAt: stripeSub.trial_end ? new Date(stripeSub.trial_end * 1000) : null,
    currentPeriodStart: new Date(stripeSub.current_period_start * 1000),
    currentPeriodEnd: new Date(stripeSub.current_period_end * 1000),
    cancelAtPeriodEnd: stripeSub.cancel_at_period_end,
  };

  // Update by stripeSubscriptionId (more reliable than userId from metadata)
  await Subscription.findOneAndUpdate(
    { stripeSubscriptionId: stripeSub.id },
    updateData
  );

  console.log(`[Stripe] Subscription updated: ${stripeSub.id} → ${stripeSub.status}`);
};

const handleSubscriptionDeleted = async (stripeSub: Stripe.Subscription): Promise<void> => {
  await Subscription.findOneAndUpdate(
    { stripeSubscriptionId: stripeSub.id },
    {
      status: 'canceled',
      cancelAtPeriodEnd: false,
      stripeSubscriptionId: null,
    }
  );

  console.log(`[Stripe] Subscription canceled: ${stripeSub.id}`);
};

const handlePaymentSucceeded = async (invoice: Stripe.Invoice): Promise<void> => {
  if (invoice.billing_reason !== 'subscription_cycle') {
    // Only reset usage on renewal invoices, not the initial checkout invoice
    return;
  }

  const stripeSubId = invoice.subscription as string;
  if (!stripeSubId) return;

  // Reset usage counters for the new billing period
  await Subscription.findOneAndUpdate(
    { stripeSubscriptionId: stripeSubId },
    {
      minutesUsed: 0,
      smsUsed: 0,
      status: 'active',
    }
  );

  console.log(`[Stripe] Payment succeeded, usage reset for sub: ${stripeSubId}`);
};

const handlePaymentFailed = async (invoice: Stripe.Invoice): Promise<void> => {
  const stripeSubId = invoice.subscription as string;
  if (!stripeSubId) return;

  const subscription = await Subscription.findOneAndUpdate(
    { stripeSubscriptionId: stripeSubId },
    { status: 'past_due' },
    { new: true }
  );

  if (!subscription) return;

  const user = await User.findById(subscription.userId);
  if (user) {
    sendPaymentFailedEmail(user.email, user.fullName).catch(console.error);
    notifyPaymentFailed(user.fcmTokens).catch(console.error);
  }

  console.log(`[Stripe] Payment failed for sub: ${stripeSubId}`);
};

const handleTrialWillEnd = async (stripeSub: Stripe.Subscription): Promise<void> => {
  // Stripe sends this event 3 days before trial ends
  const subscription = await Subscription.findOne({
    stripeSubscriptionId: stripeSub.id,
  });

  if (!subscription) return;

  const user = await User.findById(subscription.userId);
  if (!user) return;

  const daysLeft = 3;

  sendTrialEndingEmail(user.email, user.fullName, daysLeft).catch(console.error);
  notifyTrialEnding(user.fcmTokens, daysLeft).catch(console.error);

  console.log(`[Stripe] Trial ending in ${daysLeft} days for sub: ${stripeSub.id}`);
};

export { router as stripeWebhookRouter };
