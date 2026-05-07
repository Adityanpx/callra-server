import { Router } from 'express';
import * as voicemailController from './voicemail.controller';
import { authenticate } from '../../middleware/auth.middleware';
import { requireActiveSubscription } from '../../middleware/plan.middleware';

const router = Router();

router.use(authenticate, requireActiveSubscription);

// Unread count and read-all before /:id to avoid route conflict
router.get('/unread-count', voicemailController.getUnreadCount);
router.patch('/read-all', voicemailController.markAllAsRead);

router.get('/', voicemailController.listVoicemails);
router.get('/:id', voicemailController.getVoicemail);
router.get('/:id/audio', voicemailController.getAudioUrl);
router.patch('/:id/read', voicemailController.markAsRead);
router.delete('/:id', voicemailController.deleteVoicemail);

export { router as voicemailRoutes };
