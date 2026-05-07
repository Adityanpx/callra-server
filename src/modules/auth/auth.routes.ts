import { Router } from 'express';
import * as authController from './auth.controller';
import { authenticate } from '../../middleware/auth.middleware';
import {
  validate,
  RegisterSchema,
  LoginSchema,
  VerifyEmailSchema,
  ForgotPasswordSchema,
  ResetPasswordSchema,
  TwoFAValidateSchema,
  TwoFAVerifySchema,
  TwoFADisableSchema,
} from './auth.validator';
import { z } from 'zod';

const router = Router();

// Public routes
router.post('/register', validate(RegisterSchema), authController.register);
router.post('/verify-email', validate(VerifyEmailSchema), authController.verifyEmail);
router.post(
  '/resend-verification',
  validate(z.object({ email: z.string().email() })),
  authController.resendVerification
);
router.post('/login', validate(LoginSchema), authController.login);
router.post('/refresh', authController.refreshToken);
router.post('/forgot-password', validate(ForgotPasswordSchema), authController.forgotPassword);
router.post('/reset-password', validate(ResetPasswordSchema), authController.resetPassword);

// Requires tempToken (issued during login when 2FA is enabled)
router.post(
  '/2fa/validate',
  authenticate,
  validate(TwoFAValidateSchema),
  authController.validate2FA
);

// Requires full auth (user already logged in)
router.post('/logout', authenticate, authController.logout);
router.post('/logout-all', authenticate, authController.logoutAll);
router.post('/2fa/setup', authenticate, authController.setup2FA);
router.post('/2fa/verify', authenticate, validate(TwoFAVerifySchema), authController.verify2FA);
router.post('/2fa/disable', authenticate, validate(TwoFADisableSchema), authController.disable2FA);

export { router as authRoutes };
