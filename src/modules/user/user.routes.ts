import { Router } from 'express';
import * as userController from './user.controller';
import { authenticate } from '../../middleware/auth.middleware';

const router = Router();

// All user routes require authentication
router.use(authenticate);

router.get('/me', userController.getMe);
router.patch('/me', userController.updateMe);
router.patch('/me/password', userController.changePassword);
router.post(
  '/me/avatar',
  userController.avatarUpload.single('avatar'),
  userController.uploadAvatar
);
router.delete('/me/avatar', userController.deleteAvatar);
router.post('/me/fcm-token', userController.addFcmToken);
router.delete('/me/fcm-token', userController.removeFcmToken);
router.delete('/me', userController.deleteAccount);

export { router as userRoutes };
