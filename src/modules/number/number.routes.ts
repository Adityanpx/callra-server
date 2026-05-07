import { Router } from 'express';
import * as numberController from './number.controller';
import { authenticate } from '../../middleware/auth.middleware';
import { requireActiveSubscription } from '../../middleware/plan.middleware';

const router = Router();

router.use(authenticate, requireActiveSubscription);

router.get('/', numberController.listNumbers);
router.get('/search', numberController.searchNumbers);
router.post('/', numberController.purchaseNumber);
router.delete('/:id', numberController.releaseNumber);
router.patch('/:id/forward', numberController.updateForwarding);
router.patch('/:id/dnd', numberController.updateDnd);
router.patch('/:id/primary', numberController.setPrimary);
router.post(
  '/:id/greeting',
  numberController.greetingUpload.single('audio'),
  numberController.uploadGreeting
);

export { router as numberRoutes };
