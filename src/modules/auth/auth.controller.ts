import { Request, Response } from 'express';
import * as authService from './auth.service';
import { asyncHandler } from '../../utils/asyncHandler';
import { sendSuccess, sendCreated } from '../../utils/response';

// Refresh token cookie config
const COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'strict' as const,
  maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days in ms
  path: '/api/v1/auth/refresh',      // Cookie only sent to refresh endpoint
};

// ─── POST /auth/register ───────────────────────────────────────────────────
export const register = asyncHandler(async (req: Request, res: Response) => {
  const { fullName, email, password } = req.body;
  const result = await authService.register(fullName, email, password);
  sendCreated(res, result);
});

// ─── POST /auth/verify-email ───────────────────────────────────────────────
export const verifyEmail = asyncHandler(async (req: Request, res: Response) => {
  const { token } = req.body;
  const result = await authService.verifyEmail(token);
  sendSuccess(res, result);
});

// ─── POST /auth/resend-verification ───────────────────────────────────────
export const resendVerification = asyncHandler(async (req: Request, res: Response) => {
  const { email } = req.body;
  const result = await authService.resendVerificationEmail(email);
  sendSuccess(res, result);
});

// ─── POST /auth/login ─────────────────────────────────────────────────────
export const login = asyncHandler(async (req: Request, res: Response) => {
  const { email, password } = req.body;
  const deviceInfo = req.headers['user-agent'];
  const result = await authService.login(email, password, deviceInfo);

  if (result.requires2FA) {
    // Don't set cookie — user must complete 2FA first
    return sendSuccess(res, { requires2FA: true, tempToken: result.tempToken });
  }

  // Set refresh token in httpOnly cookie
  res.cookie('refreshToken', result.refreshToken!, COOKIE_OPTIONS);

  return sendSuccess(res, {
    accessToken: result.accessToken,
    user: result.user,
  });
});

// ─── POST /auth/2fa/validate ───────────────────────────────────────────────
export const validate2FA = asyncHandler(async (req: Request, res: Response) => {
  const { token: totpToken } = req.body;
  const userId = req.user!.userId; // tempToken was verified by auth middleware
  const deviceInfo = req.headers['user-agent'];

  const result = await authService.validate2FA(userId, totpToken, deviceInfo);

  res.cookie('refreshToken', result.refreshToken!, COOKIE_OPTIONS);

  return sendSuccess(res, {
    accessToken: result.accessToken,
    user: result.user,
  });
});

// ─── POST /auth/refresh ───────────────────────────────────────────────────
export const refreshToken = asyncHandler(async (req: Request, res: Response) => {
  const token = req.cookies?.refreshToken as string | undefined;

  if (!token) {
    res.status(401).json({
      success: false,
      error: { code: 'NO_REFRESH_TOKEN', message: 'No refresh token provided' },
    });
    return;
  }

  const deviceInfo = req.headers['user-agent'];
  const { accessToken, refreshToken: newRefreshToken } = await authService.refreshTokens(
    token,
    deviceInfo
  );

  // Rotate: set new refresh token cookie
  res.cookie('refreshToken', newRefreshToken, COOKIE_OPTIONS);

  sendSuccess(res, { accessToken });
});

// ─── POST /auth/logout ────────────────────────────────────────────────────
export const logout = asyncHandler(async (req: Request, res: Response) => {
  const userId = req.user!.userId;
  const token = req.cookies?.refreshToken as string | undefined;

  // Decode tokenId from refresh token to do single-device logout
  let tokenId: string | undefined;
  if (token) {
    try {
      const { verifyRefreshToken } = await import('../../utils/jwt');
      const payload = verifyRefreshToken(token);
      tokenId = payload.tokenId;
    } catch {
      // Token invalid — still proceed with logout
    }
  }

  await authService.logout(userId, tokenId);

  res.clearCookie('refreshToken', { path: '/api/v1/auth/refresh' });

  sendSuccess(res, { message: 'Logged out successfully' });
});

// ─── POST /auth/logout-all ────────────────────────────────────────────────
export const logoutAll = asyncHandler(async (req: Request, res: Response) => {
  const userId = req.user!.userId;
  await authService.logout(userId); // No tokenId = logout all devices

  res.clearCookie('refreshToken', { path: '/api/v1/auth/refresh' });

  sendSuccess(res, { message: 'Logged out from all devices successfully' });
});

// ─── POST /auth/forgot-password ───────────────────────────────────────────
export const forgotPassword = asyncHandler(async (req: Request, res: Response) => {
  const { email } = req.body;
  await authService.forgotPassword(email);
  sendSuccess(res, {
    message: 'If an account exists with this email, a password reset link has been sent.',
  });
});

// ─── POST /auth/reset-password ────────────────────────────────────────────
export const resetPassword = asyncHandler(async (req: Request, res: Response) => {
  const { token, password } = req.body;
  const result = await authService.resetPassword(token, password);
  sendSuccess(res, result);
});

// ─── POST /auth/2fa/setup ─────────────────────────────────────────────────
export const setup2FA = asyncHandler(async (req: Request, res: Response) => {
  const userId = req.user!.userId;
  const result = await authService.setup2FA(userId);
  sendSuccess(res, result);
});

// ─── POST /auth/2fa/verify ────────────────────────────────────────────────
export const verify2FA = asyncHandler(async (req: Request, res: Response) => {
  const userId = req.user!.userId;
  const { token } = req.body;
  await authService.enable2FA(userId, token);
  sendSuccess(res, { message: '2FA enabled successfully' });
});

// ─── POST /auth/2fa/disable ───────────────────────────────────────────────
export const disable2FA = asyncHandler(async (req: Request, res: Response) => {
  const userId = req.user!.userId;
  const { password, token } = req.body;
  await authService.disable2FA(userId, password, token);
  sendSuccess(res, { message: '2FA disabled successfully' });
});
