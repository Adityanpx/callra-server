import { Request, Response } from 'express';
import multer from 'multer';
import * as userService from './user.service';
import { asyncHandler } from '../../utils/asyncHandler';
import { sendSuccess } from '../../utils/response';
import { AppError } from '../../utils/AppError';
import { z } from 'zod';

// ─── Multer config (memory storage — buffer goes to R2) ───────────────────
export const avatarUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB max
  fileFilter: (_req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.mimetype)) {
      cb(new AppError('Only JPEG, PNG, and WebP images are allowed', 400, 'INVALID_FILE_TYPE'));
      return;
    }
    cb(null, true);
  },
});

// ─── GET /user/me ─────────────────────────────────────────────────────────
export const getMe = asyncHandler(async (req: Request, res: Response) => {
  const user = await userService.getProfile(req.user!.userId);
  sendSuccess(res, { user });
});

// ─── PATCH /user/me ───────────────────────────────────────────────────────
export const updateMe = asyncHandler(async (req: Request, res: Response) => {
  const schema = z.object({
    fullName: z.string().trim().min(2).max(100).optional(),
  });
  const { fullName } = schema.parse(req.body);
  const user = await userService.updateProfile(req.user!.userId, { fullName });
  sendSuccess(res, { user }, 'Profile updated');
});

// ─── PATCH /user/me/password ──────────────────────────────────────────────
export const changePassword = asyncHandler(async (req: Request, res: Response) => {
  const schema = z.object({
    currentPassword: z.string().min(1, 'Current password is required'),
    newPassword: z
      .string()
      .min(8)
      .max(128)
      .regex(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/),
  });
  const { currentPassword, newPassword } = schema.parse(req.body);
  await userService.changePassword(req.user!.userId, currentPassword, newPassword);
  sendSuccess(res, { message: 'Password changed successfully. Please log in again.' });
});

// ─── POST /user/me/avatar ─────────────────────────────────────────────────
export const uploadAvatar = asyncHandler(async (req: Request, res: Response) => {
  if (!req.file) {
    throw new AppError('No file uploaded', 400, 'NO_FILE');
  }
  const avatarUrl = await userService.uploadUserAvatar(req.user!.userId, req.file.buffer);
  sendSuccess(res, { avatarUrl }, 'Avatar updated');
});

// ─── DELETE /user/me/avatar ───────────────────────────────────────────────
export const deleteAvatar = asyncHandler(async (req: Request, res: Response) => {
  await userService.deleteUserAvatar(req.user!.userId);
  sendSuccess(res, { message: 'Avatar removed' });
});

// ─── POST /user/me/fcm-token ──────────────────────────────────────────────
export const addFcmToken = asyncHandler(async (req: Request, res: Response) => {
  const { token } = z.object({ token: z.string().min(1) }).parse(req.body);
  await userService.registerFcmToken(req.user!.userId, token);
  sendSuccess(res, { message: 'FCM token registered' });
});

// ─── DELETE /user/me/fcm-token ────────────────────────────────────────────
export const removeFcmToken = asyncHandler(async (req: Request, res: Response) => {
  const { token } = z.object({ token: z.string().min(1) }).parse(req.body);
  await userService.removeFcmToken(req.user!.userId, token);
  sendSuccess(res, { message: 'FCM token removed' });
});

// ─── DELETE /user/me ──────────────────────────────────────────────────────
export const deleteAccount = asyncHandler(async (req: Request, res: Response) => {
  const { password } = z.object({ password: z.string().min(1) }).parse(req.body);
  await userService.requestAccountDeletion(req.user!.userId, password);
  sendSuccess(res, { message: 'Account deleted successfully' });
});
