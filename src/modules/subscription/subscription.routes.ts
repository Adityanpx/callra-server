import { Router } from 'express';
import * as subscriptionController from './subscription.controller';
import { authenticate } from '../../middleware/auth.middleware';

const router = Router();

router.use(authenticate);

router.get('/', subscriptionController.getSubscription);
router.post('/checkout', subscriptionController.createCheckout);
router.post('/portal', subscriptionController.createPortal);
router.post('/cancel', subscriptionController.cancelSubscription);
router.post('/reactivate', subscriptionController.reactivateSubscription);
router.get('/invoices', subscriptionController.listInvoices);
router.get('/usage', subscriptionController.getUsage);

export { router as subscriptionRoutes };
