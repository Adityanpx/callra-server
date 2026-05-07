import { Request, Response, NextFunction } from 'express';
import { Subscription } from '../modules/subscription/subscription.model';
import { Errors } from '../utils/AppError';
import { asyncHandler } from '../utils/asyncHandler';

const ACTIVE_STATUSES = ['active', 'trialing'];

export const requireActiveSubscription = asyncHandler(
  async (req: Request, _res: Response, next: NextFunction) => {
    const userId = req.user!.userId;

    const subscription = await Subscription.findOne({ userId });

    if (!subscription || !ACTIVE_STATUSES.includes(subscription.status)) {
      throw Errors.SUBSCRIPTION_REQUIRED();
    }

    // Attach subscription to request for downstream use
    (req as Request & { subscription: typeof subscription }).subscription = subscription;
    next();
  }
);

export const requireMinutes = asyncHandler(
  async (req: Request, _res: Response, next: NextFunction) => {
    const userId = req.user!.userId;
    const subscription = await Subscription.findOne({ userId });

    if (!subscription || !ACTIVE_STATUSES.includes(subscription.status)) {
      throw Errors.SUBSCRIPTION_REQUIRED();
    }

    if (subscription.minutesUsed >= subscription.minutesLimit) {
      throw Errors.LIMIT_EXCEEDED('Calling minutes');
    }

    (req as Request & { subscription: typeof subscription }).subscription = subscription;
    next();
  }
);

export const requireSms = asyncHandler(
  async (req: Request, _res: Response, next: NextFunction) => {
    const userId = req.user!.userId;
    const subscription = await Subscription.findOne({ userId });

    if (!subscription || !ACTIVE_STATUSES.includes(subscription.status)) {
      throw Errors.SUBSCRIPTION_REQUIRED();
    }

    if (subscription.smsUsed >= subscription.smsLimit) {
      throw Errors.LIMIT_EXCEEDED('SMS');
    }

    (req as Request & { subscription: typeof subscription }).subscription = subscription;
    next();
  }
);
