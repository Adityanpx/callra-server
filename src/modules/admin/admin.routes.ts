import { Router } from 'express';
import * as adminController from './admin.controller';
import { authenticate } from '../../middleware/auth.middleware';
import { requireAdmin } from '../../middleware/admin.middleware';

const router = Router();

// All admin routes require auth AND admin flag
router.use(authenticate, requireAdmin);

router.get('/stats', adminController.getStats);
router.get('/users', adminController.listUsers);
router.get('/users/:id', adminController.getUserDetail);
router.patch('/users/:id/ban', adminController.banUser);
router.patch('/users/:id/credits', adminController.adjustCredits);
router.get('/subscriptions', adminController.listSubscriptions);
router.get('/telnyx/balance', adminController.getTelnyxBalance);
router.get('/calls/active', adminController.getActiveCalls);
router.get('/logs', adminController.getLogs);

export { router as adminRoutes };
