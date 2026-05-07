import crypto from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import bcrypt from 'bcryptjs';
import speakeasy from 'speakeasy';
import QRCode from 'qrcode';
import { User, IUser } from '../user/user.model';
import { RefreshToken } from './refreshToken.model';
import { Subscription } from '../subscription/subscription.model';
import stripe from '../../config/stripe';
import {
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from '../../utils/jwt';
import {
  sendVerificationEmail,
  sendPasswordResetEmail,
} from '../../utils/email';
import { AppError, Errors } from '../../utils/AppError';

// ─── TYPES ────────────────────────────────────────────────────────────────

interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

interface RegisterResult {
  message: string;
}

interface LoginResult {
  requires2FA: boolean;
  tempToken?: string;
  accessToken?: string;
  refreshToken?: string;
  user?: Partial<IUser>;
}

// ─── HELPERS ──────────────────────────────────────────────────────────────

const generateTokenPair = async (
  user: IUser,
  deviceInfo?: string
): Promise<TokenPair> => {
  const tokenId = uuidv4();

  const accessToken = signAccessToken({
    userId: user._id.toString(),
    email: user.email,
    isAdmin: (user as IUser & { isAdmin: boolean }).isAdmin ?? false,
  });

  const refreshToken = signRefreshToken({
    userId: user._id.toString(),
    tokenId,
  });

  // Store hashed refresh token
  const tokenHash = await bcrypt.hash(refreshToken, 10);
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + 30);

  await RefreshToken.create({
    userId: user._id,
    tokenId,
    tokenHash,
    deviceInfo: deviceInfo ?? 'unknown',
    expiresAt,
  });

  return { accessToken, refreshToken };
};

const safeUser = (user: IUser) => ({
  _id: user._id,
  fullName: user.fullName,
  email: user.email,
  avatar: user.avatar,
  twoFAEnabled: user.twoFAEnabled,
  isVerified: user.isVerified,
  createdAt: user.createdAt,
});

// ─── REGISTER ─────────────────────────────────────────────────────────────

export const register = async (
  fullName: string,
  email: string,
  password: string
): Promise<RegisterResult> => {
  const existing = await User.findOne({ email });
  if (existing) {
    throw Errors.CONFLICT('An account with this email already exists');
  }

  // Generate email verification token (expires in 24h)
  const emailVerifyToken = crypto.randomBytes(32).toString('hex');
  const emailVerifyTokenExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000);

  // Create user — passwordHash pre-save hook will bcrypt it
  const user = await User.create({
    fullName,
    email,
    passwordHash: password,
    emailVerifyToken,
    emailVerifyTokenExpiry,
    isVerified: false,
  });

  // Create Stripe customer immediately so we have a customerId ready
  const stripeCustomer = await stripe.customers.create({
    email: user.email,
    name: user.fullName,
    metadata: { userId: user._id.toString() },
  });

  // Create subscription doc (incomplete until checkout completes)
  await Subscription.create({
    userId: user._id,
    stripeCustomerId: stripeCustomer.id,
    plan: 'pro',
    status: 'incomplete',
  });

  // Send verification email (non-blocking)
  sendVerificationEmail(email, emailVerifyToken).catch((err) =>
    console.error('Failed to send verification email:', err)
  );

  return {
    message: 'Account created. Please check your email to verify your account.',
  };
};

// ─── VERIFY EMAIL ─────────────────────────────────────────────────────────

export const verifyEmail = async (token: string): Promise<{ message: string }> => {
  const user = await User.findOne({
    emailVerifyToken: token,
    emailVerifyTokenExpiry: { $gt: new Date() },
  }).select('+emailVerifyToken +emailVerifyTokenExpiry');

  if (!user) {
    throw new AppError(
      'Invalid or expired verification token. Please request a new one.',
      400,
      'INVALID_TOKEN'
    );
  }

  user.isVerified = true;
  user.emailVerifyToken = undefined;
  user.emailVerifyTokenExpiry = undefined;
  await user.save();

  return { message: 'Email verified successfully. You can now log in.' };
};

// ─── RESEND VERIFICATION EMAIL ─────────────────────────────────────────────

export const resendVerificationEmail = async (email: string): Promise<{ message: string }> => {
  const user = await User.findOne({ email }).select(
    '+emailVerifyToken +emailVerifyTokenExpiry'
  );

  // Always return same message — don't reveal if email exists
  const genericResponse = {
    message: 'If this email is registered and unverified, a new verification link has been sent.',
  };

  if (!user || user.isVerified) return genericResponse;

  const emailVerifyToken = crypto.randomBytes(32).toString('hex');
  user.emailVerifyToken = emailVerifyToken;
  user.emailVerifyTokenExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000);
  await user.save();

  sendVerificationEmail(email, emailVerifyToken).catch(console.error);

  return genericResponse;
};

// ─── LOGIN ────────────────────────────────────────────────────────────────

export const login = async (
  email: string,
  password: string,
  deviceInfo?: string
): Promise<LoginResult> => {
  // Fetch user with passwordHash and twoFASecret (both select: false)
  const user = await User.findOne({ email }).select(
    '+passwordHash +twoFASecret +isAdmin'
  );

  if (!user) {
    // Same error for wrong email or wrong password (security)
    throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
  }

  if (user.isBanned) {
    throw new AppError(
      `Account suspended: ${user.banReason ?? 'Contact support'}`,
      403,
      'ACCOUNT_BANNED'
    );
  }

  if (!user.isVerified) {
    throw new AppError(
      'Please verify your email before logging in',
      403,
      'EMAIL_NOT_VERIFIED'
    );
  }

  const isMatch = await user.comparePassword(password);
  if (!isMatch) {
    throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
  }

  // If 2FA enabled — issue temp token, prompt for TOTP
  if (user.twoFAEnabled) {
    const tempToken = signAccessToken({
      userId: user._id.toString(),
      email: user.email,
      isAdmin: user.isAdmin,
    });
    return {
      requires2FA: true,
      tempToken,
    };
  }

  // Normal login — issue full token pair
  const { accessToken, refreshToken } = await generateTokenPair(user, deviceInfo);

  return {
    requires2FA: false,
    accessToken,
    refreshToken,
    user: safeUser(user),
  };
};

// ─── VALIDATE 2FA (complete login after TOTP) ──────────────────────────────

export const validate2FA = async (
  userId: string,
  totpToken: string,
  deviceInfo?: string
): Promise<LoginResult> => {
  const user = await User.findById(userId).select('+twoFASecret +isAdmin');

  if (!user || !user.twoFAEnabled || !user.twoFASecret) {
    throw Errors.UNAUTHORIZED();
  }

  const isValid = speakeasy.totp.verify({
    secret: user.twoFASecret,
    encoding: 'base32',
    token: totpToken,
    window: 1, // Allow 1 step clock drift
  });

  if (!isValid) {
    throw new AppError('Invalid 2FA code', 401, 'INVALID_2FA_CODE');
  }

  const { accessToken, refreshToken } = await generateTokenPair(user, deviceInfo);

  return {
    requires2FA: false,
    accessToken,
    refreshToken,
    user: safeUser(user),
  };
};

// ─── REFRESH TOKEN ────────────────────────────────────────────────────────

export const refreshTokens = async (
  token: string,
  deviceInfo?: string
): Promise<TokenPair> => {
  let payload;
  try {
    payload = verifyRefreshToken(token);
  } catch {
    throw new AppError('Invalid or expired refresh token', 401, 'INVALID_TOKEN');
  }

  const storedToken = await RefreshToken.findOne({ tokenId: payload.tokenId });
  if (!storedToken) {
    throw new AppError('Refresh token not found. Please log in again.', 401, 'TOKEN_NOT_FOUND');
  }

  if (storedToken.expiresAt < new Date()) {
    await storedToken.deleteOne();
    throw new AppError('Refresh token expired. Please log in again.', 401, 'TOKEN_EXPIRED');
  }

  // Verify the raw token matches the stored hash (token rotation security)
  const isMatch = await bcrypt.compare(token, storedToken.tokenHash);
  if (!isMatch) {
    // Token reuse detected — invalidate ALL tokens for this user
    await RefreshToken.deleteMany({ userId: payload.userId });
    throw new AppError('Token reuse detected. All sessions invalidated.', 401, 'TOKEN_REUSE');
  }

  // Delete old token (rotation)
  await storedToken.deleteOne();

  const user = await User.findById(payload.userId).select('+isAdmin');
  if (!user || !user.isActive || user.isBanned) {
    throw Errors.UNAUTHORIZED();
  }

  return generateTokenPair(user, deviceInfo);
};

// ─── LOGOUT ───────────────────────────────────────────────────────────────

export const logout = async (userId: string, tokenId?: string): Promise<void> => {
  if (tokenId) {
    await RefreshToken.deleteOne({ userId, tokenId });
  } else {
    await RefreshToken.deleteMany({ userId });
  }
};

// ─── FORGOT PASSWORD ──────────────────────────────────────────────────────

export const forgotPassword = async (email: string): Promise<void> => {
  const user = await User.findOne({ email });

  // Always silently succeed — never reveal if email exists
  if (!user || !user.isVerified) return;

  const resetToken = crypto.randomBytes(32).toString('hex');
  user.passwordResetToken = resetToken;
  user.passwordResetExpiry = new Date(Date.now() + 60 * 60 * 1000); // 1 hour
  await user.save();

  sendPasswordResetEmail(email, resetToken).catch(console.error);
};

// ─── RESET PASSWORD ───────────────────────────────────────────────────────

export const resetPassword = async (
  token: string,
  newPassword: string
): Promise<{ message: string }> => {
  const user = await User.findOne({
    passwordResetToken: token,
    passwordResetExpiry: { $gt: new Date() },
  }).select('+passwordResetToken +passwordResetExpiry');

  if (!user) {
    throw new AppError(
      'Invalid or expired reset token. Please request a new password reset.',
      400,
      'INVALID_TOKEN'
    );
  }

  // Pre-save hook will hash it
  user.passwordHash = newPassword;
  user.passwordResetToken = undefined;
  user.passwordResetExpiry = undefined;
  await user.save();

  // Invalidate all refresh tokens (force re-login everywhere)
  await RefreshToken.deleteMany({ userId: user._id });

  return { message: 'Password reset successfully. Please log in with your new password.' };
};

// ─── 2FA SETUP ────────────────────────────────────────────────────────────

export const setup2FA = async (
  userId: string
): Promise<{ secret: string; qrCodeDataUrl: string }> => {
  const user = await User.findById(userId);
  if (!user) throw Errors.NOT_FOUND('User');

  if (user.twoFAEnabled) {
    throw new AppError('2FA is already enabled', 400, 'ALREADY_ENABLED');
  }

  const secret = speakeasy.generateSecret({
    name: `Callra (${user.email})`,
    issuer: 'Callra',
    length: 32,
  });

  // Store secret temporarily — user must verify before it's activated
  await User.findByIdAndUpdate(userId, { twoFASecret: secret.base32 });

  const qrCodeDataUrl = await QRCode.toDataURL(secret.otpauth_url ?? '');

  return {
    secret: secret.base32,
    qrCodeDataUrl,
  };
};

// ─── 2FA ENABLE (verify TOTP then activate) ───────────────────────────────

export const enable2FA = async (userId: string, totpToken: string): Promise<void> => {
  const user = await User.findById(userId).select('+twoFASecret');
  if (!user || !user.twoFASecret) {
    throw new AppError('2FA setup not initiated. Call /2fa/setup first.', 400, 'SETUP_REQUIRED');
  }

  const isValid = speakeasy.totp.verify({
    secret: user.twoFASecret,
    encoding: 'base32',
    token: totpToken,
    window: 1,
  });

  if (!isValid) {
    throw new AppError('Invalid verification code', 400, 'INVALID_2FA_CODE');
  }

  await User.findByIdAndUpdate(userId, { twoFAEnabled: true });
};

// ─── 2FA DISABLE ──────────────────────────────────────────────────────────

export const disable2FA = async (
  userId: string,
  password: string,
  totpToken: string
): Promise<void> => {
  const user = await User.findById(userId).select('+passwordHash +twoFASecret');
  if (!user) throw Errors.NOT_FOUND('User');

  if (!user.twoFAEnabled) {
    throw new AppError('2FA is not enabled', 400, 'NOT_ENABLED');
  }

  const isPasswordMatch = await user.comparePassword(password);
  if (!isPasswordMatch) {
    throw new AppError('Incorrect password', 401, 'INVALID_CREDENTIALS');
  }

  const isValid = speakeasy.totp.verify({
    secret: user.twoFASecret!,
    encoding: 'base32',
    token: totpToken,
    window: 1,
  });

  if (!isValid) {
    throw new AppError('Invalid 2FA code', 400, 'INVALID_2FA_CODE');
  }

  await User.findByIdAndUpdate(userId, {
    twoFAEnabled: false,
    twoFASecret: null,
  });
};
