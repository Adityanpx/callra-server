import { Router } from 'express';
import * as callController from './call.controller';
import { authenticate } from '../../middleware/auth.middleware';
import { requireActiveSubscription, requireMinutes } from '../../middleware/plan.middleware';

const router = Router();

router.use(authenticate, requireActiveSubscription);

// Export must come before /:callId to avoid route conflict
router.get('/export', callController.exportCsv);
router.get('/', callController.getHistory);
router.get('/:callId', callController.getCall);
router.patch('/:callId/notes', callController.updateNotes);

// Outbound call — requires available minutes
router.post('/outbound', requireMinutes, callController.initiateCall);

// Mid-call controls — no minutes check needed (call already in progress)
router.post('/:callId/hangup', callController.hangup);
router.post('/:callId/hold', callController.hold);
router.post('/:callId/unhold', callController.unhold);
router.post('/:callId/forward', callController.forward);

export { router as callRoutes };
