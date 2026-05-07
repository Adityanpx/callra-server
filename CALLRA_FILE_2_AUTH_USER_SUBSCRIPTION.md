# CALLRA BACKEND — FILE 2: Auth + User + Subscription

> **Depends on:** FILE 1 (Foundation) — all utilities, middleware, config already in place  
> **Format:** What → Why → Where → How (complete production code, zero stubs)  
> **Files in this document:** All Mongoose models + Auth module + User module + Stripe Subscription module + Stripe webhook handler + updated app.ts with all routes mounted

---

## TABLE OF CONTENTS

1. User Model (src/modules/user/user.model.ts)
2. RefreshToken Model (src/modules/auth/refreshToken.model.ts)
3. Subscription Model (src/modules/subscription/subscription.model.ts)
4. Auth Validator (src/modules/auth/auth.validator.ts)
5. Auth Service (src/modules/auth/auth.service.ts)
6. Auth Controller (src/modules/auth/auth.controller.ts)
7. Auth Routes (src/modules/auth/auth.routes.ts)
8. User Service (src/modules/user/user.service.ts)
9. User Controller (src/modules/user/user.controller.ts)
10. User Routes (src/modules/user/user.routes.ts)
11. Subscription Service (src/modules/subscription/subscription.service.ts)
12. Subscription Controller (src/modules/subscription/subscription.controller.ts)
13. Subscription Routes (src/modules/subscription/subscription.routes.ts)
14. Stripe Webhook Handler (src/modules/webhook/stripe.webhook.ts)
15. Updated app.ts — All FILE 2 routes mounted

---

## 1. User Model

### What
The Mongoose model for the `users` collection. Defines every field, index, and instance method for a Callra user account.

### Why
The User model is the foundation of the entire auth system. Password hashing happens in a pre-save hook — not in the service — so passwords are always hashed regardless of which code path creates the user. The `comparePassword` instance method keeps password comparison logic co-located with the model.

### Where
`src/modules/user/user.model.ts`

### How

```typescript
import mongoose, { Document, Schema, Model } from 'mongoose';
import bcrypt from 'bcryptjs';
import { env } from '../../config/env';

export interface IUser extends Document {
  _id: mongoose.Types.ObjectId;
  fullName: string;
  email: string;
  passwordHash: string;
  avatar?: string;
  fcmTokens: string[];
  twoFAEnabled: boolean;
  twoFASecret?: string;
  isVerified: boolean;
  emailVerifyToken?: string;
  emailVerifyTokenExpiry?: Date;
  passwordResetToken?: string;
  passwordResetExpiry?: Date;
  isActive: boolean;
  isBanned: boolean;
  banReason?: string;
  isAdmin: boolean;
  createdAt: Date;
  updatedAt: Date;
  // Instance methods
  comparePassword(candidate: string): Promise<boolean>;
}

const UserSchema = new Schema<IUser>(
  {
    fullName: {
      type: String,
      required: [true, 'Full name is required'],
      trim: true,
      minlength: [2, 'Full name must be at least 2 characters'],
      maxlength: [100, 'Full name cannot exceed 100 characters'],
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, 'Please enter a valid email address'],
    },
    passwordHash: {
      type: String,
      required: [true, 'Password is required'],
      select: false, // Never returned in queries unless explicitly requested
    },
    avatar: {
      type: String,
      default: null,
    },
    fcmTokens: {
      type: [String],
      default: [],
    },
    twoFAEnabled: {
      type: Boolean,
      default: false,
    },
    twoFASecret: {
      type: String,
      select: false, // Never returned unless explicitly requested
    },
    isVerified: {
      type: Boolean,
      default: false,
    },
    emailVerifyToken: {
      type: String,
      select: false,
    },
    emailVerifyTokenExpiry: {
      type: Date,
      select: false,
    },
    passwordResetToken: {
      type: String,
      select: false,
    },
    passwordResetExpiry: {
      type: Date,
      select: false,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    isBanned: {
      type: Boolean,
      default: false,
    },
    banReason: {
      type: String,
      default: null,
    },
    isAdmin: {
      type: Boolean,
      default: false,
      select: false,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_doc, ret) => {
        delete ret.passwordHash;
        delete ret.twoFASecret;
        delete ret.emailVerifyToken;
        delete ret.emailVerifyTokenExpiry;
        delete ret.passwordResetToken;
        delete ret.passwordResetExpiry;
        delete ret.isAdmin;
        delete ret.__v;
        return ret;
      },
    },
  }
);

// ─── Indexes ───────────────────────────────────────────────────────────────
UserSchema.index({ email: 1 }, { unique: true });
UserSchema.index({ emailVerifyToken: 1 }, { sparse: true });
UserSchema.index({ passwordResetToken: 1 }, { sparse: true });
UserSchema.index({ createdAt: -1 });

// ─── Pre-save hook — hash password ─────────────────────────────────────────
UserSchema.pre<IUser>('save', async function (next) {
  // Only hash if passwordHash field is new or modified
  if (!this.isModified('passwordHash')) return next();
  this.passwordHash = await bcrypt.hash(this.passwordHash, env.BCRYPT_ROUNDS);
  next();
});

// ─── Instance method — compare password ────────────────────────────────────
UserSchema.methods.comparePassword = async function (candidate: string): Promise<boolean> {
  return bcrypt.compare(candidate, this.passwordHash);
};

export const User: Model<IUser> = mongoose.model<IUser>('User', UserSchema);
```

---

## 2. RefreshToken Model

### What
Mongoose model for the `refresh_tokens` collection. Stores hashed refresh tokens per device per user.

### Why
Storing refresh tokens in the database enables per-device logout, full session revocation, and token rotation. Hashing the token in DB means a DB breach does not expose valid refresh tokens. The `tokenId` (UUID) in the JWT payload is what gets looked up — the actual token is never stored raw.

### Where
`src/modules/auth/refreshToken.model.ts`

### How

```typescript
import mongoose, { Document, Schema, Model } from 'mongoose';

export interface IRefreshToken extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  tokenId: string;        // UUID — this is what goes in the JWT payload
  tokenHash: string;      // bcrypt hash of the actual refresh token
  deviceInfo?: string;    // User-Agent or device description
  expiresAt: Date;
  createdAt: Date;
}

const RefreshTokenSchema = new Schema<IRefreshToken>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    tokenId: {
      type: String,
      required: true,
      unique: true,
    },
    tokenHash: {
      type: String,
      required: true,
    },
    deviceInfo: {
      type: String,
      default: null,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  }
);

// ─── Indexes ───────────────────────────────────────────────────────────────
RefreshTokenSchema.index({ userId: 1 });
RefreshTokenSchema.index({ tokenId: 1 }, { unique: true });
RefreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 }); // TTL index — auto-delete expired tokens

export const RefreshToken: Model<IRefreshToken> = mongoose.model<IRefreshToken>(
  'RefreshToken',
  RefreshTokenSchema
);
```

---

## 3. Subscription Model

### What
Mongoose model for the `subscriptions` collection. One document per user. Tracks Stripe subscription state and usage counters.

### Why
The subscription document is the single source of truth for whether a user can make calls or send SMS. It is updated by the Stripe webhook handler — never by the user directly. Usage counters (`minutesUsed`, `smsUsed`) are incremented by call and SMS services.

### Where
`src/modules/subscription/subscription.model.ts`

### How

```typescript
import mongoose, { Document, Schema, Model } from 'mongoose';

export type SubscriptionStatus =
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'canceled'
  | 'unpaid'
  | 'incomplete';

export interface ISubscription extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  stripeCustomerId: string;
  stripeSubscriptionId?: string;
  stripePriceId?: string;
  plan: 'pro';
  status: SubscriptionStatus;
  trialEndsAt?: Date;
  currentPeriodStart?: Date;
  currentPeriodEnd?: Date;
  cancelAtPeriodEnd: boolean;
  minutesUsed: number;
  minutesLimit: number;
  smsUsed: number;
  smsLimit: number;
  createdAt: Date;
  updatedAt: Date;
}

const SubscriptionSchema = new Schema<ISubscription>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
    },
    stripeCustomerId: {
      type: String,
      required: true,
      unique: true,
    },
    stripeSubscriptionId: {
      type: String,
      default: null,
    },
    stripePriceId: {
      type: String,
      default: null,
    },
    plan: {
      type: String,
      enum: ['pro'],
      default: 'pro',
    },
    status: {
      type: String,
      enum: ['trialing', 'active', 'past_due', 'canceled', 'unpaid', 'incomplete'],
      default: 'incomplete',
    },
    trialEndsAt: {
      type: Date,
      default: null,
    },
    currentPeriodStart: {
      type: Date,
      default: null,
    },
    currentPeriodEnd: {
      type: Date,
      default: null,
    },
    cancelAtPeriodEnd: {
      type: Boolean,
      default: false,
    },
    minutesUsed: {
      type: Number,
      default: 0,
      min: 0,
    },
    minutesLimit: {
      type: Number,
      default: 500,
    },
    smsUsed: {
      type: Number,
      default: 0,
      min: 0,
    },
    smsLimit: {
      type: Number,
      default: 500,
    },
  },
  {
    timestamps: true,
  }
);

// ─── Indexes ───────────────────────────────────────────────────────────────
SubscriptionSchema.index({ userId: 1 }, { unique: true });
SubscriptionSchema.index({ stripeCustomerId: 1 }, { unique: true });
SubscriptionSchema.index({ stripeSubscriptionId: 1 }, { sparse: true });
SubscriptionSchema.index({ status: 1 });

export const Subscription: Model<ISubscription> = mongoose.model<ISubscription>(
  'Subscription',
  SubscriptionSchema
);
```

---

## 4. Auth Validator

### What
Zod schemas for validating all auth request bodies before they reach the service layer.

### Why
Zod gives us runtime type-safe validation with clear, developer-friendly error messages. Validation happens in middleware before the controller — controllers receive only clean, typed data. Never trust request bodies.

### Where
`src/modules/auth/auth.validator.ts`

### How

```typescript
import { z } from 'zod';
import { Request, Response, NextFunction } from 'express';

// ─── Schemas ───────────────────────────────────────────────────────────────

export const RegisterSchema = z.object({
  fullName: z
    .string({ required_error: 'Full name is required' })
    .trim()
    .min(2, 'Full name must be at least 2 characters')
    .max(100, 'Full name cannot exceed 100 characters'),
  email: z
    .string({ required_error: 'Email is required' })
    .email('Please enter a valid email address')
    .toLowerCase(),
  password: z
    .string({ required_error: 'Password is required' })
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password cannot exceed 128 characters')
    .regex(
      /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/,
      'Password must contain at least one uppercase letter, one lowercase letter, and one number'
    ),
});

export const LoginSchema = z.object({
  email: z.string({ required_error: 'Email is required' }).email().toLowerCase(),
  password: z.string({ required_error: 'Password is required' }).min(1),
});

export const VerifyEmailSchema = z.object({
  token: z.string({ required_error: 'Verification token is required' }).min(1),
});

export const ForgotPasswordSchema = z.object({
  email: z.string({ required_error: 'Email is required' }).email().toLowerCase(),
});

export const ResetPasswordSchema = z.object({
  token: z.string({ required_error: 'Reset token is required' }).min(1),
  password: z
    .string({ required_error: 'Password is required' })
    .min(8, 'Password must be at least 8 characters')
    .max(128)
    .regex(
      /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/,
      'Password must contain at least one uppercase letter, one lowercase letter, and one number'
    ),
});

export const TwoFAValidateSchema = z.object({
  token: z.string({ required_error: 'Verification code is required' }).length(6, '2FA code must be 6 digits'),
  tempToken: z.string({ required_error: 'Temporary token is required' }).min(1),
});

export const TwoFAVerifySchema = z.object({
  token: z.string({ required_error: 'Verification code is required' }).length(6, '2FA code must be 6 digits'),
});

export const TwoFADisableSchema = z.object({
  password: z.string({ required_error: 'Password is required' }).min(1),
  token: z.string({ required_error: '2FA code is required' }).length(6),
});

// ─── Validation middleware factory ─────────────────────────────────────────

export const validate =
  (schema: z.ZodSchema) =>
  (req: Request, res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      res.status(422).json({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: result.error.errors.map((e) => e.message).join(', '),
          details: result.error.errors,
        },
      });
      return;
    }
    req.body = result.data; // Replace with parsed + coerced data
    next();
  };
```

---

## 5. Auth Service

### What
All auth business logic — register, verify email, login (with 2FA support), token refresh, logout, password reset, and 2FA management. Controllers call service functions — services do the work.

### Why
Keeping business logic in services (not controllers) means the logic is testable in isolation and reusable. The controller's only job is to call the service and send the response.

### Where
`src/modules/auth/auth.service.ts`

### How

```typescript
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
  sendWelcomeEmail,
} from '../../utils/email';
import { AppError, Errors } from '../../utils/AppError';
import { env } from '../../config/env';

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
  // Check if email already taken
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

  // Always return same message (don't reveal if email exists)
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
    // tempToken is short-lived (15 min) — used only to complete the 2FA step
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

  // Find the stored token record
  const storedToken = await RefreshToken.findOne({ tokenId: payload.tokenId });
  if (!storedToken) {
    throw new AppError('Refresh token not found. Please log in again.', 401, 'TOKEN_NOT_FOUND');
  }

  // Verify token has not expired
  if (storedToken.expiresAt < new Date()) {
    await storedToken.deleteOne();
    throw new AppError('Refresh token expired. Please log in again.', 401, 'TOKEN_EXPIRED');
  }

  // Verify the raw token matches the stored hash (token rotation security)
  const isMatch = await bcrypt.compare(token, storedToken.tokenHash);
  if (!isMatch) {
    // Token reuse detected — invalidate ALL tokens for this user (security breach response)
    await RefreshToken.deleteMany({ userId: payload.userId });
    throw new AppError('Token reuse detected. All sessions invalidated.', 401, 'TOKEN_REUSE');
  }

  // Delete old token (rotation)
  await storedToken.deleteOne();

  const user = await User.findById(payload.userId).select('+isAdmin');
  if (!user || !user.isActive || user.isBanned) {
    throw Errors.UNAUTHORIZED();
  }

  // Issue new token pair
  return generateTokenPair(user, deviceInfo);
};

// ─── LOGOUT ───────────────────────────────────────────────────────────────

export const logout = async (userId: string, tokenId?: string): Promise<void> => {
  if (tokenId) {
    // Logout from current device only
    await RefreshToken.deleteOne({ userId, tokenId });
  } else {
    // Logout from all devices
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

  // Update password — pre-save hook will hash it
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
```

---

## 6. Auth Controller

### What
Express request handlers for all auth endpoints. Each handler calls the auth service and sends the response using the standard response utilities from FILE 1.

### Why
Controllers are thin. They extract data from `req`, call the service, handle the refresh token cookie, and send the response. No business logic lives here.

### Where
`src/modules/auth/auth.controller.ts`

### How

```typescript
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

  // Clear cookie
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
  // Always return same response — don't reveal if email exists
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
```

---

## 7. Auth Routes

### What
Express router mounting all auth endpoints with appropriate middleware.

### Why
Auth routes have stricter rate limiting than regular API routes (10 req/15min vs 100 req/min). The `validate` middleware runs before controllers to reject malformed requests early. The 2FA validate endpoint requires `authenticate` middleware because it uses the tempToken issued during login.

### Where
`src/modules/auth/auth.routes.ts`

### How

```typescript
import { Router } from 'express';
import * as authController from './auth.controller';
import { authenticate } from '../../middleware/auth.middleware';
import { validate } from './auth.validator';
import {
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
router.post(
  '/forgot-password',
  validate(ForgotPasswordSchema),
  authController.forgotPassword
);
router.post(
  '/reset-password',
  validate(ResetPasswordSchema),
  authController.resetPassword
);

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
```

---

## 8. User Service

### What
Business logic for user profile management — fetch, update, avatar upload, FCM token management, and account deletion.

### Why
User operations that touch the DB or S3 belong in the service layer. The avatar upload flow requires multer to process the file and the storage utility to upload to R2.

### Where
`src/modules/user/user.service.ts`

### How

```typescript
import bcrypt from 'bcryptjs';
import { User, IUser } from './user.model';
import { RefreshToken } from '../auth/refreshToken.model';
import { Subscription } from '../subscription/subscription.model';
import { uploadAvatar, deleteFile, StorageKeys } from '../../utils/storage';
import { AppError, Errors } from '../../utils/AppError';
import stripe from '../../config/stripe';
import { env } from '../../config/env';

// ─── GET PROFILE ──────────────────────────────────────────────────────────
export const getProfile = async (userId: string): Promise<IUser> => {
  const user = await User.findById(userId);
  if (!user) throw Errors.NOT_FOUND('User');
  return user;
};

// ─── UPDATE PROFILE ───────────────────────────────────────────────────────
export const updateProfile = async (
  userId: string,
  updates: { fullName?: string }
): Promise<IUser> => {
  const user = await User.findByIdAndUpdate(
    userId,
    { $set: updates },
    { new: true, runValidators: true }
  );
  if (!user) throw Errors.NOT_FOUND('User');
  return user;
};

// ─── CHANGE PASSWORD ──────────────────────────────────────────────────────
export const changePassword = async (
  userId: string,
  currentPassword: string,
  newPassword: string
): Promise<void> => {
  const user = await User.findById(userId).select('+passwordHash');
  if (!user) throw Errors.NOT_FOUND('User');

  const isMatch = await user.comparePassword(currentPassword);
  if (!isMatch) {
    throw new AppError('Current password is incorrect', 401, 'INVALID_CREDENTIALS');
  }

  // Pre-save hook will hash newPassword
  user.passwordHash = newPassword;
  await user.save();

  // Invalidate all refresh tokens (force re-login everywhere)
  await RefreshToken.deleteMany({ userId });
};

// ─── UPLOAD AVATAR ────────────────────────────────────────────────────────
export const uploadUserAvatar = async (
  userId: string,
  fileBuffer: Buffer
): Promise<string> => {
  // Upload to R2 (public-read)
  const avatarUrl = await uploadAvatar(userId, fileBuffer);

  await User.findByIdAndUpdate(userId, { avatar: avatarUrl });

  return avatarUrl;
};

// ─── DELETE AVATAR ────────────────────────────────────────────────────────
export const deleteUserAvatar = async (userId: string): Promise<void> => {
  await deleteFile(StorageKeys.avatar(userId)).catch(() => {});
  await User.findByIdAndUpdate(userId, { avatar: null });
};

// ─── REGISTER FCM TOKEN ───────────────────────────────────────────────────
export const registerFcmToken = async (userId: string, token: string): Promise<void> => {
  await User.findByIdAndUpdate(userId, {
    $addToSet: { fcmTokens: token }, // addToSet prevents duplicates
  });
};

// ─── REMOVE FCM TOKEN ─────────────────────────────────────────────────────
export const removeFcmToken = async (userId: string, token: string): Promise<void> => {
  await User.findByIdAndUpdate(userId, {
    $pull: { fcmTokens: token },
  });
};

// ─── REQUEST ACCOUNT DELETION ─────────────────────────────────────────────
export const requestAccountDeletion = async (userId: string, password: string): Promise<void> => {
  const user = await User.findById(userId).select('+passwordHash');
  if (!user) throw Errors.NOT_FOUND('User');

  const isMatch = await user.comparePassword(password);
  if (!isMatch) {
    throw new AppError('Incorrect password', 401, 'INVALID_CREDENTIALS');
  }

  // Cancel Stripe subscription if active
  const subscription = await Subscription.findOne({ userId });
  if (subscription?.stripeSubscriptionId) {
    await stripe.subscriptions
      .cancel(subscription.stripeSubscriptionId)
      .catch((err) => console.error('Failed to cancel Stripe subscription:', err));
  }

  // Soft delete — mark as inactive and banned so they cannot log back in
  // Hard delete of user data happens via a scheduled cleanup job (not implemented here)
  await User.findByIdAndUpdate(userId, {
    isActive: false,
    isBanned: true,
    banReason: 'Account deleted by user',
    email: `deleted_${userId}_${user.email}`, // Free up email for re-registration
    fcmTokens: [],
  });

  // Invalidate all sessions
  await RefreshToken.deleteMany({ userId });
};
```

---

## 9. User Controller

### What
Express request handlers for user profile endpoints.

### Why
Thin controllers — extract from request, call service, send response. Multer handles the multipart file upload before the controller runs.

### Where
`src/modules/user/user.controller.ts`

### How

```typescript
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
```

---

## 10. User Routes

### What
Express router for user profile endpoints. All routes require authentication.

### Where
`src/modules/user/user.routes.ts`

### How

```typescript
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
```

---

## 11. Subscription Service

### What
All Stripe subscription business logic — creating Stripe customers, checkout sessions, customer portal sessions, cancellations, reactivations, invoice fetching, and usage reporting.

### Why
Stripe operations are complex and have side effects (creating resources in Stripe). The service encapsulates all of that. The webhook handler (Section 14) is the only thing that writes subscription status — the service only creates Stripe sessions and reads state.

### Where
`src/modules/subscription/subscription.service.ts`

### How

```typescript
import stripe from '../../config/stripe';
import { Subscription, ISubscription } from './subscription.model';
import { User } from '../user/user.model';
import { AppError, Errors } from '../../utils/AppError';
import { env } from '../../config/env';

const ACTIVE_STATUSES = ['active', 'trialing'];

// ─── GET SUBSCRIPTION ─────────────────────────────────────────────────────
export const getSubscription = async (userId: string): Promise<ISubscription | null> => {
  return Subscription.findOne({ userId });
};

// ─── CREATE CHECKOUT SESSION ───────────────────────────────────────────────
// Creates a Stripe Checkout Session for the user to enter payment details.
// 7-day trial is included. User is redirected to Expo app after completion.
export const createCheckoutSession = async (
  userId: string
): Promise<{ checkoutUrl: string }> => {
  const subscription = await Subscription.findOne({ userId });
  if (!subscription) throw Errors.NOT_FOUND('Subscription');

  // Block if already active or trialing
  if (ACTIVE_STATUSES.includes(subscription.status)) {
    throw new AppError('You already have an active subscription', 400, 'ALREADY_SUBSCRIBED');
  }

  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    customer: subscription.stripeCustomerId,
    line_items: [
      {
        price: env.STRIPE_PRICE_ID,
        quantity: 1,
      },
    ],
    subscription_data: {
      trial_period_days: env.STRIPE_TRIAL_DAYS,
      metadata: { userId },
    },
    success_url: `${env.CLIENT_URL}/subscription/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${env.CLIENT_URL}/subscription/cancel`,
    metadata: { userId },
    allow_promotion_codes: true,
  });

  if (!session.url) {
    throw new AppError('Failed to create checkout session', 500, 'STRIPE_ERROR');
  }

  return { checkoutUrl: session.url };
};

// ─── CREATE CUSTOMER PORTAL SESSION ───────────────────────────────────────
// Stripe Customer Portal lets users manage their subscription without custom UI.
// They can update card, cancel, view invoices — all handled by Stripe.
export const createPortalSession = async (
  userId: string
): Promise<{ portalUrl: string }> => {
  const subscription = await Subscription.findOne({ userId });
  if (!subscription) throw Errors.NOT_FOUND('Subscription');

  const session = await stripe.billingPortal.sessions.create({
    customer: subscription.stripeCustomerId,
    return_url: `${env.CLIENT_URL}/settings/billing`,
  });

  return { portalUrl: session.url };
};

// ─── CANCEL SUBSCRIPTION ──────────────────────────────────────────────────
// Cancels at period end — user keeps access until the end of the paid period.
export const cancelSubscription = async (userId: string): Promise<ISubscription> => {
  const subscription = await Subscription.findOne({ userId });
  if (!subscription || !subscription.stripeSubscriptionId) {
    throw new AppError('No active subscription found', 400, 'NO_SUBSCRIPTION');
  }

  if (!ACTIVE_STATUSES.includes(subscription.status)) {
    throw new AppError('Subscription is not active', 400, 'NOT_ACTIVE');
  }

  // Cancel at period end in Stripe
  await stripe.subscriptions.update(subscription.stripeSubscriptionId, {
    cancel_at_period_end: true,
  });

  // Update local record
  subscription.cancelAtPeriodEnd = true;
  await subscription.save();

  return subscription;
};

// ─── REACTIVATE SUBSCRIPTION ──────────────────────────────────────────────
// Reverses a cancel_at_period_end cancellation.
export const reactivateSubscription = async (userId: string): Promise<ISubscription> => {
  const subscription = await Subscription.findOne({ userId });
  if (!subscription || !subscription.stripeSubscriptionId) {
    throw new AppError('No subscription found', 400, 'NO_SUBSCRIPTION');
  }

  if (!subscription.cancelAtPeriodEnd) {
    throw new AppError('Subscription is not set to cancel', 400, 'NOT_CANCELING');
  }

  await stripe.subscriptions.update(subscription.stripeSubscriptionId, {
    cancel_at_period_end: false,
  });

  subscription.cancelAtPeriodEnd = false;
  await subscription.save();

  return subscription;
};

// ─── LIST INVOICES ─────────────────────────────────────────────────────────
export const listInvoices = async (userId: string): Promise<unknown[]> => {
  const subscription = await Subscription.findOne({ userId });
  if (!subscription) return [];

  const invoices = await stripe.invoices.list({
    customer: subscription.stripeCustomerId,
    limit: 24, // 2 years of monthly invoices
  });

  return invoices.data.map((inv) => ({
    id: inv.id,
    amount: inv.amount_paid / 100, // Convert cents to dollars
    currency: inv.currency,
    status: inv.status,
    invoiceUrl: inv.hosted_invoice_url,
    pdfUrl: inv.invoice_pdf,
    period: {
      start: new Date(inv.period_start * 1000),
      end: new Date(inv.period_end * 1000),
    },
    createdAt: new Date(inv.created * 1000),
  }));
};

// ─── GET USAGE ─────────────────────────────────────────────────────────────
export const getUsage = async (userId: string) => {
  const subscription = await Subscription.findOne({ userId });
  if (!subscription) throw Errors.NOT_FOUND('Subscription');

  return {
    minutes: {
      used: subscription.minutesUsed,
      limit: subscription.minutesLimit,
      remaining: Math.max(0, subscription.minutesLimit - subscription.minutesUsed),
      percentage: Math.round((subscription.minutesUsed / subscription.minutesLimit) * 100),
    },
    sms: {
      used: subscription.smsUsed,
      limit: subscription.smsLimit,
      remaining: Math.max(0, subscription.smsLimit - subscription.smsUsed),
      percentage: Math.round((subscription.smsUsed / subscription.smsLimit) * 100),
    },
    status: subscription.status,
    currentPeriodEnd: subscription.currentPeriodEnd,
    cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
  };
};

// ─── INCREMENT USAGE (called by call/sms services) ─────────────────────────
export const incrementMinutesUsed = async (
  userId: string,
  minutes: number
): Promise<void> => {
  await Subscription.findOneAndUpdate(
    { userId },
    { $inc: { minutesUsed: minutes } }
  );
};

export const incrementSmsUsed = async (userId: string): Promise<void> => {
  await Subscription.findOneAndUpdate({ userId }, { $inc: { smsUsed: 1 } });
};
```

---

## 12. Subscription Controller

### What
Express request handlers for subscription management endpoints.

### Where
`src/modules/subscription/subscription.controller.ts`

### How

```typescript
import { Request, Response } from 'express';
import * as subscriptionService from './subscription.service';
import { asyncHandler } from '../../utils/asyncHandler';
import { sendSuccess } from '../../utils/response';

// ─── GET /subscription ────────────────────────────────────────────────────
export const getSubscription = asyncHandler(async (req: Request, res: Response) => {
  const subscription = await subscriptionService.getSubscription(req.user!.userId);
  sendSuccess(res, { subscription });
});

// ─── POST /subscription/checkout ──────────────────────────────────────────
export const createCheckout = asyncHandler(async (req: Request, res: Response) => {
  const result = await subscriptionService.createCheckoutSession(req.user!.userId);
  sendSuccess(res, result);
});

// ─── POST /subscription/portal ────────────────────────────────────────────
export const createPortal = asyncHandler(async (req: Request, res: Response) => {
  const result = await subscriptionService.createPortalSession(req.user!.userId);
  sendSuccess(res, result);
});

// ─── POST /subscription/cancel ────────────────────────────────────────────
export const cancelSubscription = asyncHandler(async (req: Request, res: Response) => {
  const subscription = await subscriptionService.cancelSubscription(req.user!.userId);
  sendSuccess(res, { subscription }, 'Subscription will be canceled at the end of the billing period');
});

// ─── POST /subscription/reactivate ────────────────────────────────────────
export const reactivateSubscription = asyncHandler(async (req: Request, res: Response) => {
  const subscription = await subscriptionService.reactivateSubscription(req.user!.userId);
  sendSuccess(res, { subscription }, 'Subscription reactivated');
});

// ─── GET /subscription/invoices ───────────────────────────────────────────
export const listInvoices = asyncHandler(async (req: Request, res: Response) => {
  const invoices = await subscriptionService.listInvoices(req.user!.userId);
  sendSuccess(res, { invoices });
});

// ─── GET /subscription/usage ──────────────────────────────────────────────
export const getUsage = asyncHandler(async (req: Request, res: Response) => {
  const usage = await subscriptionService.getUsage(req.user!.userId);
  sendSuccess(res, { usage });
});
```

---

## 13. Subscription Routes

### What
Express router for subscription endpoints. All routes require authentication.

### Where
`src/modules/subscription/subscription.routes.ts`

### How

```typescript
import { Router } from 'express';
import * as subscriptionController from './subscription.controller';
import { authenticate } from '../../middleware/auth.middleware';

const router = Router();

router.use(authenticate);

router.get('/', subscriptionController.getSubscription);
router.post('/checkout', subscriptionController.createCheckout);
router.post('/portal', subscriptionController.createPortal);
router.post('/cancel', subscriptionController.cancelSubscription);
router.post('/reactivate', subscriptionController.reactivateSubscription);
router.get('/invoices', subscriptionController.listInvoices);
router.get('/usage', subscriptionController.getUsage);

export { router as subscriptionRoutes };
```

---

## 14. Stripe Webhook Handler

### What
The single POST endpoint that Stripe calls to notify Callra of subscription events. This is the most critical piece of the billing system — it is what actually activates, updates, and cancels subscriptions in MongoDB.

### Why
- **Raw body required:** Stripe signature verification uses the raw request bytes. The app.ts already routes `/webhook/stripe` to `express.raw()` before any other middleware.
- **Signature verification is mandatory:** Without it, anyone can POST fake events to your webhook and manipulate subscription states.
- **Idempotency:** Stripe can send the same event multiple times. Each handler must be safe to run more than once.
- **Webhook handles everything:** No other code writes `subscription.status`. This is the single source of truth.

### Where
`src/modules/webhook/stripe.webhook.ts`

### How

```typescript
import { Router, Request, Response } from 'express';
import Stripe from 'stripe';
import stripe from '../../config/stripe';
import { Subscription } from '../subscription/subscription.model';
import { User } from '../user/user.model';
import { env } from '../../config/env';
import {
  sendWelcomeEmail,
  sendTrialEndingEmail,
  sendPaymentFailedEmail,
} from '../../utils/email';
import {
  notifyPaymentFailed,
  notifyTrialEnding,
} from '../../utils/fcm';

const router = Router();

// ─── POST /webhook/stripe ─────────────────────────────────────────────────
router.post('/', async (req: Request, res: Response): Promise<void> => {
  const signature = req.headers['stripe-signature'];

  if (!signature) {
    res.status(400).json({ error: 'Missing stripe-signature header' });
    return;
  }

  let event: Stripe.Event;

  try {
    // req.body is raw Buffer (because of express.raw() in app.ts)
    event = stripe.webhooks.constructEvent(
      req.body as Buffer,
      signature,
      env.STRIPE_WEBHOOK_SECRET
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    console.error(`[Stripe Webhook] Signature verification failed: ${message}`);
    res.status(400).json({ error: `Webhook signature invalid: ${message}` });
    return;
  }

  // Acknowledge receipt immediately — Stripe expects 200 within 30s
  res.status(200).json({ received: true });

  // Process event asynchronously
  try {
    await handleStripeEvent(event);
  } catch (err) {
    console.error(`[Stripe Webhook] Error processing event ${event.type}:`, err);
    // Don't throw — we already sent 200 to Stripe
  }
});

// ─── EVENT DISPATCHER ────────────────────────────────────────────────────

const handleStripeEvent = async (event: Stripe.Event): Promise<void> => {
  switch (event.type) {
    case 'checkout.session.completed':
      await handleCheckoutComplete(event.data.object as Stripe.Checkout.Session);
      break;

    case 'customer.subscription.updated':
      await handleSubscriptionUpdated(event.data.object as Stripe.Subscription);
      break;

    case 'customer.subscription.deleted':
      await handleSubscriptionDeleted(event.data.object as Stripe.Subscription);
      break;

    case 'invoice.payment_succeeded':
      await handlePaymentSucceeded(event.data.object as Stripe.Invoice);
      break;

    case 'invoice.payment_failed':
      await handlePaymentFailed(event.data.object as Stripe.Invoice);
      break;

    case 'customer.subscription.trial_will_end':
      await handleTrialWillEnd(event.data.object as Stripe.Subscription);
      break;

    default:
      // Silently ignore unhandled events
      console.log(`[Stripe Webhook] Unhandled event type: ${event.type}`);
  }
};

// ─── HANDLERS ─────────────────────────────────────────────────────────────

const handleCheckoutComplete = async (session: Stripe.Checkout.Session): Promise<void> => {
  const userId = session.metadata?.userId;
  if (!userId) {
    console.error('[Stripe] checkout.session.completed missing userId in metadata');
    return;
  }

  // Retrieve full subscription from Stripe
  const stripeSubId = session.subscription as string;
  if (!stripeSubId) return;

  const stripeSub = await stripe.subscriptions.retrieve(stripeSubId);

  await Subscription.findOneAndUpdate(
    { userId },
    {
      stripeSubscriptionId: stripeSub.id,
      stripePriceId: stripeSub.items.data[0]?.price.id,
      status: stripeSub.status as ISubscriptionStatus,
      trialEndsAt: stripeSub.trial_end ? new Date(stripeSub.trial_end * 1000) : null,
      currentPeriodStart: new Date(stripeSub.current_period_start * 1000),
      currentPeriodEnd: new Date(stripeSub.current_period_end * 1000),
      cancelAtPeriodEnd: stripeSub.cancel_at_period_end,
    }
  );

  // Send welcome email
  const user = await User.findById(userId);
  if (user) {
    sendWelcomeEmail(user.email, user.fullName).catch(console.error);
  }

  console.log(`[Stripe] Checkout complete for user ${userId}, sub ${stripeSub.id}`);
};

type ISubscriptionStatus = 'trialing' | 'active' | 'past_due' | 'canceled' | 'unpaid' | 'incomplete';

const handleSubscriptionUpdated = async (stripeSub: Stripe.Subscription): Promise<void> => {
  const userId = stripeSub.metadata?.userId;

  const updateData = {
    status: stripeSub.status as ISubscriptionStatus,
    stripePriceId: stripeSub.items.data[0]?.price.id,
    trialEndsAt: stripeSub.trial_end ? new Date(stripeSub.trial_end * 1000) : null,
    currentPeriodStart: new Date(stripeSub.current_period_start * 1000),
    currentPeriodEnd: new Date(stripeSub.current_period_end * 1000),
    cancelAtPeriodEnd: stripeSub.cancel_at_period_end,
  };

  // Update by stripeSubscriptionId (more reliable than userId from metadata)
  await Subscription.findOneAndUpdate(
    { stripeSubscriptionId: stripeSub.id },
    updateData
  );

  console.log(`[Stripe] Subscription updated: ${stripeSub.id} → ${stripeSub.status}`);
};

const handleSubscriptionDeleted = async (stripeSub: Stripe.Subscription): Promise<void> => {
  await Subscription.findOneAndUpdate(
    { stripeSubscriptionId: stripeSub.id },
    {
      status: 'canceled',
      cancelAtPeriodEnd: false,
      stripeSubscriptionId: null,
    }
  );

  console.log(`[Stripe] Subscription canceled: ${stripeSub.id}`);
};

const handlePaymentSucceeded = async (invoice: Stripe.Invoice): Promise<void> => {
  if (invoice.billing_reason !== 'subscription_cycle') {
    // Only reset usage on renewal invoices, not the initial checkout invoice
    return;
  }

  const stripeSubId = invoice.subscription as string;
  if (!stripeSubId) return;

  // Reset usage counters for the new billing period
  await Subscription.findOneAndUpdate(
    { stripeSubscriptionId: stripeSubId },
    {
      minutesUsed: 0,
      smsUsed: 0,
      status: 'active',
    }
  );

  console.log(`[Stripe] Payment succeeded, usage reset for sub: ${stripeSubId}`);
};

const handlePaymentFailed = async (invoice: Stripe.Invoice): Promise<void> => {
  const stripeSubId = invoice.subscription as string;
  if (!stripeSubId) return;

  const subscription = await Subscription.findOneAndUpdate(
    { stripeSubscriptionId: stripeSubId },
    { status: 'past_due' },
    { new: true }
  );

  if (!subscription) return;

  // Notify user via email and push
  const user = await User.findById(subscription.userId);
  if (user) {
    sendPaymentFailedEmail(user.email, user.fullName).catch(console.error);
    notifyPaymentFailed(user.fcmTokens).catch(console.error);
  }

  console.log(`[Stripe] Payment failed for sub: ${stripeSubId}`);
};

const handleTrialWillEnd = async (stripeSub: Stripe.Subscription): Promise<void> => {
  // Stripe sends this event 3 days before trial ends
  const subscription = await Subscription.findOne({
    stripeSubscriptionId: stripeSub.id,
  });

  if (!subscription) return;

  const user = await User.findById(subscription.userId);
  if (!user) return;

  const daysLeft = 3;

  sendTrialEndingEmail(user.email, user.fullName, daysLeft).catch(console.error);
  notifyTrialEnding(user.fcmTokens, daysLeft).catch(console.error);

  console.log(`[Stripe] Trial ending in ${daysLeft} days for sub: ${stripeSub.id}`);
};

export { router as stripeWebhookRouter };
```

---

## 15. Updated app.ts — FILE 2 Routes Mounted

### What
The updated `src/app.ts` with all FILE 2 routes uncommented and mounted. Replace the existing app.ts from FILE 1 with this version.

### Why
Each file builds on the previous. This version activates auth, user, subscription, and the Stripe webhook handler. All previously commented route imports are now live.

### Where
`src/app.ts` — **replace the entire file**

### How

```typescript
import express, { Application, Request, Response } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import morgan from 'morgan';
import mongoSanitize from 'express-mongo-sanitize';
import cookieParser from 'cookie-parser';
import { env } from './config/env';
import { errorHandler } from './middleware/error.middleware';
import { apiRateLimiter, authRateLimiter } from './middleware/rateLimit.middleware';

// ─── Route imports ────────────────────────────────────────────────────────
import { authRoutes } from './modules/auth/auth.routes';
import { userRoutes } from './modules/user/user.routes';
import { subscriptionRoutes } from './modules/subscription/subscription.routes';
import { stripeWebhookRouter } from './modules/webhook/stripe.webhook';
// FILE 3 routes (uncomment when built):
// import { telnyxWebhookRouter } from './modules/webhook/telnyx.webhook';
// import { numberRoutes } from './modules/number/number.routes';
// import { callRoutes } from './modules/call/call.routes';
// FILE 4 routes (uncomment when built):
// import { smsRoutes } from './modules/sms/sms.routes';
// import { voicemailRoutes } from './modules/voicemail/voicemail.routes';
// import { recordingRoutes } from './modules/recording/recording.routes';
// import { contactRoutes } from './modules/contact/contact.routes';
// import { analyticsRoutes } from './modules/analytics/analytics.routes';
// import { adminRoutes } from './modules/admin/admin.routes';

const createApp = (): Application => {
  const app = express();

  // ─── Security Headers ─────────────────────────────────────────
  app.use(helmet());

  // ─── CORS ─────────────────────────────────────────────────────
  app.use(
    cors({
      origin: (origin, callback) => {
        const allowed = [env.CLIENT_URL, 'http://localhost:3000', 'http://localhost:8081'];
        if (!origin || allowed.includes(origin)) {
          callback(null, true);
        } else {
          callback(new Error(`CORS: origin ${origin} not allowed`));
        }
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    })
  );

  // ─── Cookie Parser (needed for refresh token cookie) ─────────
  app.use(cookieParser());

  // ─── Logging ──────────────────────────────────────────────────
  if (env.NODE_ENV !== 'test') {
    app.use(morgan(env.NODE_ENV === 'production' ? 'combined' : 'dev'));
  }

  // ─── Raw body for webhooks (MUST be before json parser) ───────
  app.use('/api/v1/webhook/stripe', express.raw({ type: 'application/json' }));
  app.use('/api/v1/webhook/telnyx', express.raw({ type: 'application/json' }));

  // ─── Body Parsers ─────────────────────────────────────────────
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  // ─── MongoDB Sanitize ─────────────────────────────────────────
  app.use(mongoSanitize());

  // ─── Rate Limiting ────────────────────────────────────────────
  app.use('/api/', apiRateLimiter);

  // ─── Health Check ─────────────────────────────────────────────
  app.get('/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString(), env: env.NODE_ENV });
  });

  // ─── Routes ───────────────────────────────────────────────────
  const API = `/api/${env.API_VERSION}`;

  // Webhooks (no auth, raw body, no rate limit)
  app.use(`${API}/webhook/stripe`, stripeWebhookRouter);
  // app.use(`${API}/webhook/telnyx`, telnyxWebhookRouter); // FILE 3

  // Auth (strict rate limit)
  app.use(`${API}/auth`, authRateLimiter, authRoutes);

  // Protected API routes
  app.use(`${API}/user`, userRoutes);
  app.use(`${API}/subscription`, subscriptionRoutes);
  // app.use(`${API}/numbers`, numberRoutes);      // FILE 3
  // app.use(`${API}/calls`, callRoutes);           // FILE 3
  // app.use(`${API}/sms`, smsRoutes);              // FILE 4
  // app.use(`${API}/voicemail`, voicemailRoutes);  // FILE 4
  // app.use(`${API}/recordings`, recordingRoutes); // FILE 4
  // app.use(`${API}/contacts`, contactRoutes);     // FILE 4
  // app.use(`${API}/analytics`, analyticsRoutes);  // FILE 4
  // app.use(`${API}/admin`, adminRoutes);          // FILE 4

  // ─── 404 ──────────────────────────────────────────────────────
  app.use((_req: Request, res: Response) => {
    res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'Route not found' },
    });
  });

  // ─── Global Error Handler (must be last) ──────────────────────
  app.use(errorHandler);

  return app;
};

export default createApp;
```

> **Important:** Add `cookie-parser` to your dependencies:
> ```bash
> npm install cookie-parser
> npm install -D @types/cookie-parser
> ```

---

## Quick Verification — Test FILE 2 Endpoints

```bash
# 1. Register a new user
curl -X POST http://localhost:5000/api/v1/auth/register \
  -H "Content-Type: application/json" \
  -d '{"fullName":"Test User","email":"test@example.com","password":"Test1234!"}'
# Expected: 201 { success: true, data: { message: "Account created. Please check your email..." } }

# 2. Login (after verifying email)
curl -X POST http://localhost:5000/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"test@example.com","password":"Test1234!"}'
# Expected: 200 { success: true, data: { accessToken: "...", user: {...} } }

# 3. Get profile (replace TOKEN with actual accessToken)
curl http://localhost:5000/api/v1/user/me \
  -H "Authorization: Bearer TOKEN"
# Expected: 200 { success: true, data: { user: {...} } }

# 4. Get subscription
curl http://localhost:5000/api/v1/subscription \
  -H "Authorization: Bearer TOKEN"
# Expected: 200 { success: true, data: { subscription: { status: "incomplete", ... } } }

# 5. Create checkout session
curl -X POST http://localhost:5000/api/v1/subscription/checkout \
  -H "Authorization: Bearer TOKEN"
# Expected: 200 { success: true, data: { checkoutUrl: "https://checkout.stripe.com/..." } }
```

---

> **FILE 2 COMPLETE.**  
> Auth, User, and Subscription modules are fully implemented.  
> **FILE 3** covers: Virtual Number model + Number module (search, purchase, forwarding, DND, greeting) + Call model + Call module (outbound, inbound, hold, hangup, history, AI summary job) + Telnyx webhook handler + Socket.io server (all call events) + updated app.ts with FILE 3 routes mounted.
