import { Router } from 'express';
import * as recordingController from './recording.controller';
import { authenticate } from '../../middleware/auth.middleware';
import { requireActiveSubscription } from '../../middleware/plan.middleware';

const router = Router();

router.use(authenticate, requireActiveSubscription);

router.get('/', recordingController.listRecordings);
router.get('/:id', recordingController.getRecording);
router.get('/:id/url', recordingController.getSignedUrl);
router.delete('/:id', recordingController.deleteRecording);

export { router as recordingRoutes };
