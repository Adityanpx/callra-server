import { Router } from 'express';
import * as analyticsController from './analytics.controller';
import { authenticate } from '../../middleware/auth.middleware';
import { analyticsRateLimiter } from '../../middleware/rateLimit.middleware';

const router = Router();

router.use(authenticate, analyticsRateLimiter);

router.get('/summary', analyticsController.getSummary);
router.get('/calls/daily', analyticsController.getDailyCallTrend);
router.get('/calls/top-numbers', analyticsController.getTopNumbers);
router.get('/calls/peak-hours', analyticsController.getPeakHours);
router.get('/cost/breakdown', analyticsController.getCostBreakdown);
router.get('/sms/daily', analyticsController.getDailySMSTrend);

export { router as analyticsRoutes };
