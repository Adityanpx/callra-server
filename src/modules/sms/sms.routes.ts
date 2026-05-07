import { Router } from 'express';
import * as smsController from './sms.controller';
import { authenticate } from '../../middleware/auth.middleware';
import { requireActiveSubscription, requireSms } from '../../middleware/plan.middleware';

const router = Router();

router.use(authenticate, requireActiveSubscription);

// Templates (no SMS usage check — just managing templates)
router.get('/templates', smsController.getTemplates);
router.post('/templates', smsController.createTemplate);
router.delete('/templates/:id', smsController.deleteTemplate);

// SMS history
router.get('/', smsController.getHistory);
router.get('/thread/:number', smsController.getThread);
router.delete('/:id', smsController.deleteSms);

// Send SMS — requires SMS limit check
router.post('/send', requireSms, smsController.sendSms);

export { router as smsRoutes };
