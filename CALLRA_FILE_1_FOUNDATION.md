# CALLRA BACKEND — FILE 1: Foundation & Project Setup

> **Stack:** Node.js + Express + TypeScript + MongoDB Atlas + Cloudflare R2 + Firebase Admin (FCM) + Telnyx + Stripe  
> **Format:** What → Why → Where → How (complete production code, zero stubs)  
> **Files in this document:** Project scaffold, environment, DB connection, middleware, utilities, storage, email, AI placeholder, server entry

---

## TABLE OF CONTENTS

1. Project Scaffold & package.json
2. TypeScript Configuration (tsconfig.json)
3. Environment Configuration (src/config/env.ts)
4. MongoDB Atlas Connection (src/config/db.ts)
5. Firebase Admin Setup (src/config/firebase.ts)
6. Telnyx SDK Config (src/config/telnyx.ts)
7. Stripe SDK Config (src/config/stripe.ts)
8. Standard Response Utility (src/utils/response.ts)
9. JWT Utility (src/utils/jwt.ts)
10. Async Handler Utility (src/utils/asyncHandler.ts)
11. App Error Class (src/utils/AppError.ts)
12. Email Service (src/utils/email.ts)
13. AI Service — Placeholder (src/utils/ai.ts)
14. FCM Push Notification Service (src/utils/fcm.ts)
15. Cloudflare R2 / S3 Storage Service (src/utils/storage.ts)
16. Base Middleware — Auth (src/middleware/auth.middleware.ts)
17. Base Middleware — Plan Check (src/middleware/plan.middleware.ts)
18. Base Middleware — Admin (src/middleware/admin.middleware.ts)
19. Base Middleware — Error Handler (src/middleware/error.middleware.ts)
20. Base Middleware — Rate Limiter (src/middleware/rateLimit.middleware.ts)
21. Express App Setup (src/app.ts)
22. Server Entry Point (server.ts)
23. Full Folder Structure Reference

---

## 1. Project Scaffold & package.json

### What
The root package.json defining all dependencies, dev dependencies, and npm scripts for the Callra backend.

### Why
TypeScript requires compilation. We use `tsx` for development (zero-config TS execution) and `tsc` for production build. All major dependencies are pinned so the build is reproducible.

### Where
`/package.json` — root of the project

### How

```bash
# Run this first to initialise the project
mkdir callra-backend && cd callra-backend
git init
npm init -y
```

```json
{
  "name": "callra-backend",
  "version": "1.0.0",
  "description": "Callra VoIP SaaS Backend API",
  "main": "dist/server.js",
  "scripts": {
    "dev": "tsx watch server.ts",
    "build": "tsc",
    "start": "node dist/server.js",
    "lint": "eslint src --ext .ts",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@aws-sdk/client-s3": "^3.600.0",
    "@aws-sdk/s3-request-presigner": "^3.600.0",
    "bcryptjs": "^2.4.3",
    "cors": "^2.8.5",
    "dotenv": "^16.4.5",
    "express": "^4.19.2",
    "express-mongo-sanitize": "^2.2.0",
    "express-rate-limit": "^7.3.1",
    "firebase-admin": "^12.2.0",
    "helmet": "^7.1.0",
    "jsonwebtoken": "^9.0.2",
    "mongoose": "^8.4.4",
    "morgan": "^1.10.0",
    "multer": "^1.4.5-lts.1",
    "node-cron": "^3.0.3",
    "nodemailer": "^6.9.14",
    "otplib": "^12.0.1",
    "qrcode": "^1.5.4",
    "resend": "^3.3.0",
    "socket.io": "^4.7.5",
    "speakeasy": "^2.0.0",
    "stripe": "^16.2.0",
    "telnyx": "^2.2.1",
    "uuid": "^10.0.0",
    "winston": "^3.13.0",
    "xss": "^1.0.15",
    "zod": "^3.23.8"
  },
  "devDependencies": {
    "@types/bcryptjs": "^2.4.6",
    "@types/cors": "^2.8.17",
    "@types/express": "^4.17.21",
    "@types/jsonwebtoken": "^9.0.6",
    "@types/morgan": "^1.9.9",
    "@types/multer": "^1.4.11",
    "@types/node": "^20.14.9",
    "@types/node-cron": "^3.0.11",
    "@types/nodemailer": "^6.4.15",
    "@types/qrcode": "^1.5.5",
    "@types/speakeasy": "^2.0.10",
    "@types/uuid": "^10.0.0",
    "tsx": "^4.16.2",
    "typescript": "^5.5.3"
  }
}
```

```bash
# Install all dependencies
npm install
```

---

## 2. TypeScript Configuration

### What
Strict TypeScript compiler config for the backend.

### Why
Strict mode catches bugs at compile time. `esModuleInterop` is needed for CommonJS packages like `telnyx`. `paths` aliases keep imports clean. `outDir: dist` separates compiled output from source.

### Where
`/tsconfig.json` — root of the project

### How

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "CommonJS",
    "lib": ["ES2022"],
    "outDir": "./dist",
    "rootDir": "./src",
    "strict": true,
    "esModuleInterop": true,
    "allowSyntheticDefaultImports": true,
    "resolveJsonModule": true,
    "declaration": true,
    "declarationMap": true,
    "sourceMap": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "noUnusedLocals": false,
    "noUnusedParameters": false,
    "noImplicitReturns": true,
    "noFallthroughCasesInSwitch": true,
    "paths": {
      "@/*": ["./src/*"]
    }
  },
  "include": ["src/**/*", "server.ts"],
  "exclude": ["node_modules", "dist"]
}
```

---

## 3. Environment Configuration

### What
A single typed environment module that reads from `.env` and exports all config values. Every other file imports from here — never from `process.env` directly.

### Why
Centralising env variables means one place to validate, one place to fix typos. TypeScript types ensure you never accidentally use `undefined`.

### Where
`src/config/env.ts`

### How

```typescript
import dotenv from 'dotenv';
dotenv.config();

function required(key: string): string {
  const value = process.env[key];
  if (!value) throw new Error(`Missing required environment variable: ${key}`);
  return value;
}

function optional(key: string, fallback: string = ''): string {
  return process.env[key] ?? fallback;
}

export const env = {
  // Server
  NODE_ENV: optional('NODE_ENV', 'development'),
  PORT: parseInt(optional('PORT', '5000'), 10),
  CLIENT_URL: optional('CLIENT_URL', 'http://localhost:3000'),
  API_VERSION: 'v1',

  // MongoDB
  MONGODB_URI: required('MONGODB_URI'),

  // JWT
  JWT_ACCESS_SECRET: required('JWT_ACCESS_SECRET'),
  JWT_REFRESH_SECRET: required('JWT_REFRESH_SECRET'),
  JWT_ACCESS_EXPIRY: optional('JWT_ACCESS_EXPIRY', '15m'),
  JWT_REFRESH_EXPIRY: optional('JWT_REFRESH_EXPIRY', '30d'),

  // Telnyx
  TELNYX_API_KEY: required('TELNYX_API_KEY'),
  TELNYX_WEBHOOK_SECRET: required('TELNYX_WEBHOOK_SECRET'),
  TELNYX_SIP_CONNECTION_ID: required('TELNYX_SIP_CONNECTION_ID'),
  TELNYX_APP_PORT_ID: optional('TELNYX_APP_PORT_ID'),

  // Stripe
  STRIPE_SECRET_KEY: required('STRIPE_SECRET_KEY'),
  STRIPE_WEBHOOK_SECRET: required('STRIPE_WEBHOOK_SECRET'),
  STRIPE_PRICE_ID: required('STRIPE_PRICE_ID'),
  STRIPE_TRIAL_DAYS: parseInt(optional('STRIPE_TRIAL_DAYS', '7'), 10),

  // Firebase
  FIREBASE_PROJECT_ID: required('FIREBASE_PROJECT_ID'),
  FIREBASE_PRIVATE_KEY: required('FIREBASE_PRIVATE_KEY'),
  FIREBASE_CLIENT_EMAIL: required('FIREBASE_CLIENT_EMAIL'),

  // Cloudflare R2 / AWS S3
  S3_BUCKET_NAME: required('S3_BUCKET_NAME'),
  S3_REGION: optional('S3_REGION', 'auto'),
  S3_ACCESS_KEY: required('S3_ACCESS_KEY'),
  S3_SECRET_KEY: required('S3_SECRET_KEY'),
  S3_ENDPOINT: optional('S3_ENDPOINT'), // Cloudflare R2 endpoint
  S3_PUBLIC_URL: optional('S3_PUBLIC_URL'), // Public bucket URL for avatars

  // Email
  RESEND_API_KEY: required('RESEND_API_KEY'),
  EMAIL_FROM: optional('EMAIL_FROM', 'noreply@callra.com'),
  EMAIL_FROM_NAME: optional('EMAIL_FROM_NAME', 'Callra'),

  // AI (decide later — optional at launch)
  OPENAI_API_KEY: optional('OPENAI_API_KEY'),

  // App
  BCRYPT_ROUNDS: parseInt(optional('BCRYPT_ROUNDS', '12'), 10),
} as const;
```

`.env` file template (create at root, never commit):

```env
# Server
PORT=5000
NODE_ENV=development
CLIENT_URL=http://localhost:3000

# MongoDB
MONGODB_URI=mongodb+srv://username:password@cluster.mongodb.net/callra?retryWrites=true&w=majority

# JWT
JWT_ACCESS_SECRET=your_super_long_random_secret_here_minimum_64_chars
JWT_REFRESH_SECRET=another_super_long_random_secret_here_minimum_64_chars
JWT_ACCESS_EXPIRY=15m
JWT_REFRESH_EXPIRY=30d

# Telnyx
TELNYX_API_KEY=KEY...
TELNYX_WEBHOOK_SECRET=...
TELNYX_SIP_CONNECTION_ID=...
TELNYX_APP_PORT_ID=...

# Stripe
STRIPE_SECRET_KEY=sk_live_...
STRIPE_WEBHOOK_SECRET=whsec_...
STRIPE_PRICE_ID=price_...
STRIPE_TRIAL_DAYS=7

# Firebase Admin
FIREBASE_PROJECT_ID=callra-xxxxx
FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
FIREBASE_CLIENT_EMAIL=firebase-adminsdk-xxxxx@callra-xxxxx.iam.gserviceaccount.com

# Cloudflare R2
S3_BUCKET_NAME=callra-storage
S3_REGION=auto
S3_ACCESS_KEY=...
S3_SECRET_KEY=...
S3_ENDPOINT=https://xxxxx.r2.cloudflarestorage.com
S3_PUBLIC_URL=https://pub-xxxxx.r2.dev

# Email
RESEND_API_KEY=re_...
EMAIL_FROM=noreply@callra.com
EMAIL_FROM_NAME=Callra

# AI (optional at launch)
OPENAI_API_KEY=sk-...

# Misc
BCRYPT_ROUNDS=12
```

---

## 4. MongoDB Atlas Connection

### What
Mongoose connection setup with connection event logging and graceful shutdown.

### Why
MongoDB Atlas requires a specific connection string format. We use Mongoose as ODM. Graceful shutdown ensures in-flight DB operations complete before process exits.

### Where
`src/config/db.ts`

### How

```typescript
import mongoose from 'mongoose';
import { env } from './env';

export const connectDB = async (): Promise<void> => {
  try {
    const conn = await mongoose.connect(env.MONGODB_URI, {
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 45000,
    });

    console.log(`✅ MongoDB connected: ${conn.connection.host}`);

    mongoose.connection.on('error', (err) => {
      console.error('MongoDB connection error:', err);
    });

    mongoose.connection.on('disconnected', () => {
      console.warn('MongoDB disconnected. Attempting reconnect...');
    });

    mongoose.connection.on('reconnected', () => {
      console.log('MongoDB reconnected');
    });
  } catch (error) {
    console.error('Failed to connect to MongoDB:', error);
    process.exit(1);
  }
};

export const disconnectDB = async (): Promise<void> => {
  await mongoose.connection.close();
  console.log('MongoDB connection closed');
};
```

---

## 5. Firebase Admin Setup

### What
Firebase Admin SDK initialised once. Used only for FCM push notifications.

### Why
Firebase Auth is NOT used in Callra (we use our own JWT). Firebase Admin is initialised purely to send push notifications via FCM. One initialisation, reused everywhere.

### Where
`src/config/firebase.ts`

### How

```typescript
import admin from 'firebase-admin';
import { env } from './env';

if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert({
      projectId: env.FIREBASE_PROJECT_ID,
      privateKey: env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
      clientEmail: env.FIREBASE_CLIENT_EMAIL,
    }),
  });
}

export const firebaseAdmin = admin;
export const fcmMessaging = admin.messaging();
```

---

## 6. Telnyx SDK Config

### What
Telnyx SDK initialised with the API key. Exported for use in number, call, and SMS services.

### Why
Telnyx Node.js SDK wraps all REST calls. Single initialisation keeps the API key in one place.

### Where
`src/config/telnyx.ts`

### How

```typescript
import Telnyx from 'telnyx';
import { env } from './env';

const telnyxClient = new Telnyx(env.TELNYX_API_KEY);

export default telnyxClient;
```

---

## 7. Stripe SDK Config

### What
Stripe SDK initialised with secret key and API version pinned.

### Why
Pinning the API version (`2024-06-20`) prevents Stripe's API changes from silently breaking webhook event shapes. Always pin.

### Where
`src/config/stripe.ts`

### How

```typescript
import Stripe from 'stripe';
import { env } from './env';

const stripe = new Stripe(env.STRIPE_SECRET_KEY, {
  apiVersion: '2024-06-20',
  typescript: true,
});

export default stripe;
```

---

## 8. Standard Response Utility

### What
Helper functions that produce consistent JSON responses across all controllers.

### Why
Every API response follows the same shape. Controllers call `sendSuccess()` or `sendError()` instead of manually building response objects. This means if you ever change the response shape, you change it in one place.

### Where
`src/utils/response.ts`

### How

```typescript
import { Response } from 'express';

export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  message?: string;
  error?: {
    code: string;
    message: string;
  };
  pagination?: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export const sendSuccess = <T>(
  res: Response,
  data: T,
  message?: string,
  statusCode: number = 200
): Response => {
  const response: ApiResponse<T> = {
    success: true,
    data,
    ...(message && { message }),
  };
  return res.status(statusCode).json(response);
};

export const sendCreated = <T>(res: Response, data: T, message?: string): Response => {
  return sendSuccess(res, data, message, 201);
};

export const sendPaginated = <T>(
  res: Response,
  data: T[],
  pagination: { page: number; limit: number; total: number },
  message?: string
): Response => {
  const response: ApiResponse<T[]> = {
    success: true,
    data,
    ...(message && { message }),
    pagination: {
      ...pagination,
      totalPages: Math.ceil(pagination.total / pagination.limit),
    },
  };
  return res.status(200).json(response);
};

export const sendError = (
  res: Response,
  code: string,
  message: string,
  statusCode: number = 400
): Response => {
  const response: ApiResponse = {
    success: false,
    error: { code, message },
  };
  return res.status(statusCode).json(response);
};
```

---

## 9. JWT Utility

### What
Functions to sign and verify both access tokens and refresh tokens.

### Why
Access tokens are short-lived (15 min) and carry user identity. Refresh tokens are long-lived (30 days), stored hashed in MongoDB, and used only to issue new access tokens. Separating the two secrets means a compromised access secret does not affect refresh tokens.

### Where
`src/utils/jwt.ts`

### How

```typescript
import jwt, { SignOptions } from 'jsonwebtoken';
import { env } from '../config/env';

export interface AccessTokenPayload {
  userId: string;
  email: string;
  isAdmin: boolean;
}

export interface RefreshTokenPayload {
  userId: string;
  tokenId: string; // UUID stored in DB to enable per-device revocation
}

export const signAccessToken = (payload: AccessTokenPayload): string => {
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, {
    expiresIn: env.JWT_ACCESS_EXPIRY,
  } as SignOptions);
};

export const signRefreshToken = (payload: RefreshTokenPayload): string => {
  return jwt.sign(payload, env.JWT_REFRESH_SECRET, {
    expiresIn: env.JWT_REFRESH_EXPIRY,
  } as SignOptions);
};

export const verifyAccessToken = (token: string): AccessTokenPayload => {
  return jwt.verify(token, env.JWT_ACCESS_SECRET) as AccessTokenPayload;
};

export const verifyRefreshToken = (token: string): RefreshTokenPayload => {
  return jwt.verify(token, env.JWT_REFRESH_SECRET) as RefreshTokenPayload;
};

// Extract token from Authorization header: "Bearer <token>"
export const extractBearerToken = (authHeader: string | undefined): string | null => {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  return authHeader.split(' ')[1];
};
```

---

## 10. Async Handler Utility

### What
A wrapper that catches errors in async route handlers and passes them to Express's `next()`.

### Why
Without this, an unhandled promise rejection in a controller crashes silently. With `asyncHandler`, every thrown error automatically flows to the global error middleware.

### Where
`src/utils/asyncHandler.ts`

### How

```typescript
import { Request, Response, NextFunction, RequestHandler } from 'express';

type AsyncFn = (req: Request, res: Response, next: NextFunction) => Promise<unknown>;

export const asyncHandler = (fn: AsyncFn): RequestHandler => {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
};
```

---

## 11. App Error Class

### What
A custom error class that carries an HTTP status code and an error code string alongside the message.

### Why
Throwing `new AppError('Not found', 404, 'NOT_FOUND')` anywhere in the codebase is caught by the global error middleware and returned as a proper JSON response. No more `res.status(404).json({...})` scattered everywhere in controllers.

### Where
`src/utils/AppError.ts`

### How

```typescript
export class AppError extends Error {
  public statusCode: number;
  public code: string;
  public isOperational: boolean;

  constructor(message: string, statusCode: number = 500, code: string = 'INTERNAL_ERROR') {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

// Common pre-built errors
export const Errors = {
  UNAUTHORIZED: () => new AppError('Unauthorized', 401, 'UNAUTHORIZED'),
  FORBIDDEN: () => new AppError('Forbidden', 403, 'FORBIDDEN'),
  NOT_FOUND: (resource: string = 'Resource') =>
    new AppError(`${resource} not found`, 404, 'NOT_FOUND'),
  CONFLICT: (message: string) => new AppError(message, 409, 'CONFLICT'),
  VALIDATION: (message: string) => new AppError(message, 422, 'VALIDATION_ERROR'),
  LIMIT_EXCEEDED: (type: string) =>
    new AppError(`${type} limit exceeded for current billing period`, 403, 'LIMIT_EXCEEDED'),
  SUBSCRIPTION_REQUIRED: () =>
    new AppError('Active subscription required', 403, 'SUBSCRIPTION_REQUIRED'),
};
```

---

## 12. Email Service

### What
Transactional email sender using Resend. Covers all email types Callra sends.

### Why
Resend has a clean API and excellent deliverability. All email templates live here so changing a subject line or adding a footer is one file change.

### Where
`src/utils/email.ts`

### How

```typescript
import { Resend } from 'resend';
import { env } from '../config/env';

const resend = new Resend(env.RESEND_API_KEY);

const FROM = `${env.EMAIL_FROM_NAME} <${env.EMAIL_FROM}>`;

interface SendEmailOptions {
  to: string;
  subject: string;
  html: string;
}

const send = async (options: SendEmailOptions): Promise<void> => {
  try {
    await resend.emails.send({
      from: FROM,
      to: options.to,
      subject: options.subject,
      html: options.html,
    });
  } catch (error) {
    // Log but don't throw — email failure should not crash request
    console.error('Email send failed:', error);
  }
};

// ─── EMAIL TEMPLATES ────────────────────────────────────────

export const sendVerificationEmail = async (to: string, token: string): Promise<void> => {
  const verifyUrl = `${env.CLIENT_URL}/verify-email?token=${token}`;
  await send({
    to,
    subject: 'Verify your Callra account',
    html: `
      <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">
        <h2 style="color:#1B3A6B;">Welcome to Callra</h2>
        <p>Please verify your email address to activate your account.</p>
        <a href="${verifyUrl}" style="display:inline-block;background:#3A86FF;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:bold;">
          Verify Email
        </a>
        <p style="color:#6B7280;font-size:14px;margin-top:24px;">
          Link expires in 24 hours. If you didn't create an account, ignore this email.
        </p>
      </div>
    `,
  });
};

export const sendPasswordResetEmail = async (to: string, token: string): Promise<void> => {
  const resetUrl = `${env.CLIENT_URL}/reset-password?token=${token}`;
  await send({
    to,
    subject: 'Reset your Callra password',
    html: `
      <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">
        <h2 style="color:#1B3A6B;">Reset Your Password</h2>
        <p>Click the button below to reset your password. This link expires in 1 hour.</p>
        <a href="${resetUrl}" style="display:inline-block;background:#3A86FF;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:bold;">
          Reset Password
        </a>
        <p style="color:#6B7280;font-size:14px;margin-top:24px;">
          If you didn't request this, ignore this email — your password won't change.
        </p>
      </div>
    `,
  });
};

export const sendWelcomeEmail = async (to: string, name: string): Promise<void> => {
  await send({
    to,
    subject: 'Welcome to Callra — Your 7-day trial has started',
    html: `
      <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">
        <h2 style="color:#1B3A6B;">Welcome, ${name}!</h2>
        <p>Your 7-day free trial is now active. You have full access to all Callra features.</p>
        <ul style="color:#374151;">
          <li>500 outgoing minutes per month</li>
          <li>2 virtual phone numbers</li>
          <li>Call recording & AI summaries</li>
          <li>500 SMS per month</li>
        </ul>
        <p>After your trial, you'll be charged $19/month. Cancel anytime from Settings.</p>
        <a href="${env.CLIENT_URL}/dashboard" style="display:inline-block;background:#3A86FF;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:bold;">
          Go to Dashboard
        </a>
      </div>
    `,
  });
};

export const sendTrialEndingEmail = async (to: string, name: string, daysLeft: number): Promise<void> => {
  await send({
    to,
    subject: `Your Callra trial ends in ${daysLeft} day${daysLeft > 1 ? 's' : ''}`,
    html: `
      <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">
        <h2 style="color:#1B3A6B;">Trial Ending Soon</h2>
        <p>Hi ${name}, your free trial ends in <strong>${daysLeft} day${daysLeft > 1 ? 's' : ''}</strong>.</p>
        <p>After that, you'll be automatically charged $19/month to continue using Callra.</p>
        <a href="${env.CLIENT_URL}/settings/billing" style="display:inline-block;background:#3A86FF;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:bold;">
          Manage Subscription
        </a>
      </div>
    `,
  });
};

export const sendPaymentFailedEmail = async (to: string, name: string): Promise<void> => {
  await send({
    to,
    subject: 'Payment failed — Update your payment method',
    html: `
      <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">
        <h2 style="color:#DC2626;">Payment Failed</h2>
        <p>Hi ${name}, we couldn't process your payment for Callra.</p>
        <p>Please update your payment method to continue using Callra without interruption.</p>
        <a href="${env.CLIENT_URL}/settings/billing" style="display:inline-block;background:#DC2626;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:bold;">
          Update Payment Method
        </a>
      </div>
    `,
  });
};

export const sendUsageLimitEmail = async (
  to: string,
  name: string,
  type: 'minutes' | 'sms',
  used: number,
  limit: number
): Promise<void> => {
  const percentage = Math.round((used / limit) * 100);
  await send({
    to,
    subject: `Callra ${type === 'minutes' ? 'Minutes' : 'SMS'} usage at ${percentage}%`,
    html: `
      <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">
        <h2 style="color:#D97706;">Usage Alert</h2>
        <p>Hi ${name}, you've used ${used} of your ${limit} monthly ${type === 'minutes' ? 'calling minutes' : 'SMS messages'} (${percentage}%).</p>
        <p>Your usage resets on your next billing date.</p>
        <a href="${env.CLIENT_URL}/analytics" style="display:inline-block;background:#3A86FF;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:bold;">
          View Usage
        </a>
      </div>
    `,
  });
};
```

---

## 13. AI Service — Placeholder

### What
AI service module for call summary generation and voicemail transcription. Implemented as a placeholder at launch — OpenAI or Deepgram will be wired in when decided.

### Why
The call and voicemail modules call this service. Having a typed interface now means switching from one AI provider to another is a single-file change, with zero changes to callers.

### Where
`src/utils/ai.ts`

### How

```typescript
import { env } from '../config/env';

// ─── TRANSCRIPTION ─────────────────────────────────────────────────────────
// Transcribes an audio file from a given URL or S3 key
// Currently returns empty string — wire in OpenAI Whisper or Deepgram when ready

export const transcribeAudio = async (audioUrl: string): Promise<string> => {
  if (!env.OPENAI_API_KEY) {
    console.warn('[AI] OPENAI_API_KEY not set — skipping transcription');
    return '';
  }

  try {
    // TODO: Wire in OpenAI Whisper or Deepgram
    // Example with OpenAI:
    // const openai = new OpenAI({ apiKey: env.OPENAI_API_KEY });
    // const response = await openai.audio.transcriptions.create({
    //   file: await fetch(audioUrl),
    //   model: 'whisper-1',
    // });
    // return response.text;

    console.log('[AI] transcribeAudio called with:', audioUrl);
    return '';
  } catch (error) {
    console.error('[AI] Transcription failed:', error);
    return '';
  }
};

// ─── CALL SUMMARY ──────────────────────────────────────────────────────────
// Generates a structured summary from a call transcription

export const generateCallSummary = async (transcription: string): Promise<string> => {
  if (!transcription || !env.OPENAI_API_KEY) return '';

  try {
    // TODO: Wire in OpenAI GPT-4o
    // Example:
    // const openai = new OpenAI({ apiKey: env.OPENAI_API_KEY });
    // const response = await openai.chat.completions.create({
    //   model: 'gpt-4o',
    //   messages: [
    //     {
    //       role: 'system',
    //       content: `You are a helpful assistant that summarises phone call transcriptions.
    //         Return a concise 3-5 bullet point summary of what was discussed.
    //         Focus on key decisions, action items, and important information.
    //         Do not include filler words or pleasantries.`
    //     },
    //     { role: 'user', content: transcription }
    //   ],
    //   max_tokens: 300,
    // });
    // return response.choices[0]?.message?.content ?? '';

    console.log('[AI] generateCallSummary called');
    return '';
  } catch (error) {
    console.error('[AI] Summary generation failed:', error);
    return '';
  }
};
```

---

## 14. FCM Push Notification Service

### What
Complete FCM notification service covering all notification types Callra sends to users.

### Why
Centralising all push notifications here means consistent payload shape, proper chunking for multi-device sends, and a single place to add new notification types.

### Where
`src/utils/fcm.ts`

### How

```typescript
import { fcmMessaging } from '../config/firebase';
import { Message, MulticastMessage } from 'firebase-admin/messaging';

// ─── CORE SENDER ───────────────────────────────────────────────────────────

const sendToTokens = async (
  tokens: string[],
  notification: { title: string; body: string },
  data?: Record<string, string>
): Promise<void> => {
  if (!tokens || tokens.length === 0) return;

  const uniqueTokens = [...new Set(tokens)];

  // FCM multicast supports max 500 tokens per call — chunk if needed
  const chunks: string[][] = [];
  for (let i = 0; i < uniqueTokens.length; i += 500) {
    chunks.push(uniqueTokens.slice(i, i + 500));
  }

  for (const chunk of chunks) {
    const message: MulticastMessage = {
      tokens: chunk,
      notification,
      data: data ?? {},
      android: {
        priority: 'high',
        notification: {
          channelId: 'callra_default',
          priority: 'high',
        },
      },
      apns: {
        payload: {
          aps: {
            alert: { title: notification.title, body: notification.body },
            sound: 'default',
            badge: 1,
          },
        },
      },
    };

    try {
      const response = await fcmMessaging.sendEachForMulticast(message);
      if (response.failureCount > 0) {
        console.warn(`[FCM] ${response.failureCount} notifications failed`);
      }
    } catch (error) {
      console.error('[FCM] Send failed:', error);
    }
  }
};

// High priority — wakes device screen (incoming call)
const sendHighPriorityToTokens = async (
  tokens: string[],
  notification: { title: string; body: string },
  data?: Record<string, string>
): Promise<void> => {
  if (!tokens || tokens.length === 0) return;

  const uniqueTokens = [...new Set(tokens)];

  for (const token of uniqueTokens) {
    const message: Message = {
      token,
      notification,
      data: data ?? {},
      android: {
        priority: 'high',
        notification: {
          channelId: 'callra_incoming_call',
          priority: 'max',
          defaultVibrateTimings: true,
          defaultSound: true,
        },
      },
      apns: {
        headers: { 'apns-priority': '10', 'apns-push-type': 'voip' },
        payload: {
          aps: {
            alert: { title: notification.title, body: notification.body },
            sound: 'default',
            'content-available': 1,
          },
        },
      },
    };

    try {
      await fcmMessaging.send(message);
    } catch (error) {
      console.error('[FCM] High priority send failed:', error);
    }
  }
};

// ─── NOTIFICATION TYPES ────────────────────────────────────────────────────

export const notifyIncomingCall = async (
  tokens: string[],
  from: string,
  callId: string
): Promise<void> => {
  await sendHighPriorityToTokens(
    tokens,
    { title: 'Incoming Call', body: `Call from ${from}` },
    { type: 'INCOMING_CALL', callId, from }
  );
};

export const notifyMissedCall = async (tokens: string[], from: string, callId: string): Promise<void> => {
  await sendToTokens(
    tokens,
    { title: 'Missed Call', body: `You missed a call from ${from}` },
    { type: 'MISSED_CALL', callId, from }
  );
};

export const notifyNewSms = async (
  tokens: string[],
  from: string,
  preview: string,
  smsId: string
): Promise<void> => {
  const truncated = preview.length > 60 ? preview.substring(0, 60) + '...' : preview;
  await sendToTokens(
    tokens,
    { title: 'New Message', body: `${from}: ${truncated}` },
    { type: 'NEW_SMS', smsId, from }
  );
};

export const notifyNewVoicemail = async (
  tokens: string[],
  from: string,
  duration: number,
  voicemailId: string
): Promise<void> => {
  await sendToTokens(
    tokens,
    { title: 'New Voicemail', body: `Voicemail from ${from} (${duration}s)` },
    { type: 'NEW_VOICEMAIL', voicemailId, from }
  );
};

export const notifyCallSummaryReady = async (tokens: string[], callId: string): Promise<void> => {
  await sendToTokens(
    tokens,
    { title: 'Call Summary Ready', body: 'Your call summary is available' },
    { type: 'CALL_SUMMARY_READY', callId }
  );
};

export const notifyUsageAlert = async (
  tokens: string[],
  type: 'minutes' | 'sms',
  used: number,
  limit: number
): Promise<void> => {
  const percentage = Math.round((used / limit) * 100);
  const label = type === 'minutes' ? 'calling minutes' : 'SMS messages';
  await sendToTokens(
    tokens,
    {
      title: 'Usage Alert',
      body: `You've used ${percentage}% of your monthly ${label}`,
    },
    { type: 'USAGE_ALERT', usageType: type, used: String(used), limit: String(limit) }
  );
};

export const notifyPaymentFailed = async (tokens: string[]): Promise<void> => {
  await sendToTokens(
    tokens,
    {
      title: 'Payment Failed',
      body: 'Update your payment method to continue using Callra',
    },
    { type: 'PAYMENT_FAILED' }
  );
};

export const notifyTrialEnding = async (tokens: string[], daysLeft: number): Promise<void> => {
  await sendToTokens(
    tokens,
    {
      title: 'Trial Ending Soon',
      body: `Your free trial ends in ${daysLeft} day${daysLeft > 1 ? 's' : ''}`,
    },
    { type: 'TRIAL_ENDING', daysLeft: String(daysLeft) }
  );
};
```

---

## 15. Cloudflare R2 / S3 Storage Service

### What
Complete storage service using the AWS SDK v3 (compatible with Cloudflare R2). Handles upload, delete, and signed URL generation for all file types Callra stores.

### Why
R2 has zero egress fees — critical for audio file downloads. The AWS SDK v3 is compatible with R2's S3-compatible API, so we get a battle-tested client for free. Never expose S3/R2 URLs directly — always generate signed URLs so files remain private.

### Where
`src/utils/storage.ts`

### How

```typescript
import {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { env } from '../config/env';

const s3Client = new S3Client({
  region: env.S3_REGION,
  endpoint: env.S3_ENDPOINT || undefined,
  credentials: {
    accessKeyId: env.S3_ACCESS_KEY,
    secretAccessKey: env.S3_SECRET_KEY,
  },
  forcePathStyle: !!env.S3_ENDPOINT, // Required for R2
});

// ─── CORE OPERATIONS ───────────────────────────────────────────────────────

export const uploadFile = async ({
  key,
  body,
  contentType,
  isPublic = false,
}: {
  key: string;
  body: Buffer | Uint8Array | string;
  contentType: string;
  isPublic?: boolean;
}): Promise<string> => {
  const command = new PutObjectCommand({
    Bucket: env.S3_BUCKET_NAME,
    Key: key,
    Body: body,
    ContentType: contentType,
    ...(isPublic && { ACL: 'public-read' }),
  });

  await s3Client.send(command);

  // Return public URL for public files, key for private files
  if (isPublic && env.S3_PUBLIC_URL) {
    return `${env.S3_PUBLIC_URL}/${key}`;
  }
  return key;
};

export const deleteFile = async (key: string): Promise<void> => {
  const command = new DeleteObjectCommand({
    Bucket: env.S3_BUCKET_NAME,
    Key: key,
  });
  await s3Client.send(command);
};

export const getSignedDownloadUrl = async (
  key: string,
  expiresInSeconds: number = 3600
): Promise<string> => {
  const command = new GetObjectCommand({
    Bucket: env.S3_BUCKET_NAME,
    Key: key,
  });
  return getSignedUrl(s3Client, command, { expiresIn: expiresInSeconds });
};

export const fileExists = async (key: string): Promise<boolean> => {
  try {
    await s3Client.send(new HeadObjectCommand({ Bucket: env.S3_BUCKET_NAME, Key: key }));
    return true;
  } catch {
    return false;
  }
};

// Download a file from an external URL and upload to R2
export const downloadAndStore = async ({
  sourceUrl,
  destKey,
  contentType,
}: {
  sourceUrl: string;
  destKey: string;
  contentType: string;
}): Promise<string> => {
  const response = await fetch(sourceUrl);
  if (!response.ok) throw new Error(`Failed to download from ${sourceUrl}: ${response.status}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  return uploadFile({ key: destKey, body: buffer, contentType });
};

// ─── TYPED KEY BUILDERS ────────────────────────────────────────────────────
// These ensure consistent, predictable key paths across all services

export const StorageKeys = {
  avatar: (userId: string) => `avatars/${userId}.jpg`,
  recording: (userId: string, callId: string) => `recordings/${userId}/${callId}.mp3`,
  voicemail: (userId: string, voicemailId: string) => `voicemails/${userId}/${voicemailId}.mp3`,
  greeting: (userId: string, numberId: string) => `greetings/${userId}/${numberId}.mp3`,
};

// ─── CONVENIENCE HELPERS ───────────────────────────────────────────────────

export const uploadAvatar = async (userId: string, buffer: Buffer): Promise<string> => {
  const key = StorageKeys.avatar(userId);
  return uploadFile({ key, body: buffer, contentType: 'image/jpeg', isPublic: true });
};

export const uploadAudioFile = async (key: string, buffer: Buffer): Promise<void> => {
  await uploadFile({ key, body: buffer, contentType: 'audio/mpeg' });
};

export const getAudioSignedUrl = async (key: string): Promise<string> => {
  return getSignedDownloadUrl(key, 3600); // 1 hour
};

export const deleteUserFiles = async (userId: string): Promise<void> => {
  // Called on account deletion — delete avatar (other files cleaned by cron)
  await deleteFile(StorageKeys.avatar(userId)).catch(() => {});
};
```

---

## 16. Auth Middleware

### What
Express middleware that verifies the JWT access token on every protected route.

### Why
Every private API route calls this middleware first. It attaches the decoded user payload to `req.user` so controllers can access `userId`, `email`, and `isAdmin` without hitting the database on every request.

### Where
`src/middleware/auth.middleware.ts`

### How

```typescript
import { Request, Response, NextFunction } from 'express';
import { verifyAccessToken, extractBearerToken, AccessTokenPayload } from '../utils/jwt';
import { AppError } from '../utils/AppError';

// Extend Express Request type to include user
declare global {
  namespace Express {
    interface Request {
      user?: AccessTokenPayload;
    }
  }
}

export const authenticate = (req: Request, _res: Response, next: NextFunction): void => {
  const token = extractBearerToken(req.headers.authorization);

  if (!token) {
    return next(new AppError('No token provided', 401, 'UNAUTHORIZED'));
  }

  try {
    const decoded = verifyAccessToken(token);
    req.user = decoded;
    next();
  } catch (error: unknown) {
    if (error instanceof Error && error.name === 'TokenExpiredError') {
      return next(new AppError('Token expired', 401, 'TOKEN_EXPIRED'));
    }
    return next(new AppError('Invalid token', 401, 'INVALID_TOKEN'));
  }
};
```

---

## 17. Plan Middleware

### What
Middleware that checks whether a user has an active subscription and sufficient usage allowance before allowing calling or SMS operations.

### Why
This is the business logic gate. Without it, a canceled or trial-expired user could still make calls. It checks the subscription collection in MongoDB on every relevant request.

### Where
`src/middleware/plan.middleware.ts`

### How

```typescript
import { Request, Response, NextFunction } from 'express';
import { Subscription } from '../modules/subscription/subscription.model';
import { AppError, Errors } from '../utils/AppError';
import { asyncHandler } from '../utils/asyncHandler';

const ACTIVE_STATUSES = ['active', 'trialing'];

export const requireActiveSubscription = asyncHandler(
  async (req: Request, _res: Response, next: NextFunction) => {
    const userId = req.user!.userId;

    const subscription = await Subscription.findOne({ userId });

    if (!subscription || !ACTIVE_STATUSES.includes(subscription.status)) {
      throw Errors.SUBSCRIPTION_REQUIRED();
    }

    // Attach subscription to request for downstream use
    (req as Request & { subscription: typeof subscription }).subscription = subscription;
    next();
  }
);

export const requireMinutes = asyncHandler(
  async (req: Request, _res: Response, next: NextFunction) => {
    const userId = req.user!.userId;
    const subscription = await Subscription.findOne({ userId });

    if (!subscription || !ACTIVE_STATUSES.includes(subscription.status)) {
      throw Errors.SUBSCRIPTION_REQUIRED();
    }

    if (subscription.minutesUsed >= subscription.minutesLimit) {
      throw Errors.LIMIT_EXCEEDED('Calling minutes');
    }

    (req as Request & { subscription: typeof subscription }).subscription = subscription;
    next();
  }
);

export const requireSms = asyncHandler(
  async (req: Request, _res: Response, next: NextFunction) => {
    const userId = req.user!.userId;
    const subscription = await Subscription.findOne({ userId });

    if (!subscription || !ACTIVE_STATUSES.includes(subscription.status)) {
      throw Errors.SUBSCRIPTION_REQUIRED();
    }

    if (subscription.smsUsed >= subscription.smsLimit) {
      throw Errors.LIMIT_EXCEEDED('SMS');
    }

    (req as Request & { subscription: typeof subscription }).subscription = subscription;
    next();
  }
);
```

---

## 18. Admin Middleware

### What
Middleware that restricts access to admin-only routes.

### Why
Admin routes expose user data, ban controls, and Telnyx balance. Only accounts with `isAdmin: true` in the JWT payload can access these routes.

### Where
`src/middleware/admin.middleware.ts`

### How

```typescript
import { Request, Response, NextFunction } from 'express';
import { AppError } from '../utils/AppError';

export const requireAdmin = (req: Request, _res: Response, next: NextFunction): void => {
  if (!req.user?.isAdmin) {
    return next(new AppError('Admin access required', 403, 'FORBIDDEN'));
  }
  next();
};
```

---

## 19. Error Handler Middleware

### What
Global Express error handler. Catches all errors thrown anywhere in the application and returns a consistent JSON error response.

### Why
Without a global handler, Express returns HTML error pages. With it, every error — validation errors, DB errors, Telnyx errors — flows here and becomes a proper `{ success: false, error: { code, message } }` response.

### Where
`src/middleware/error.middleware.ts`

### How

```typescript
import { Request, Response, NextFunction } from 'express';
import { AppError } from '../utils/AppError';
import { env } from '../config/env';

interface MongooseError extends Error {
  code?: number;
  keyValue?: Record<string, unknown>;
  errors?: Record<string, { message: string }>;
}

export const errorHandler = (
  err: Error | AppError,
  _req: Request,
  res: Response,
  _next: NextFunction
): void => {
  let statusCode = 500;
  let code = 'INTERNAL_ERROR';
  let message = 'Something went wrong';

  // Our own AppError
  if (err instanceof AppError) {
    statusCode = err.statusCode;
    code = err.code;
    message = err.message;
  }
  // Mongoose duplicate key
  else if ((err as MongooseError).code === 11000) {
    statusCode = 409;
    code = 'DUPLICATE_KEY';
    const keyValue = (err as MongooseError).keyValue;
    const field = keyValue ? Object.keys(keyValue)[0] : 'field';
    message = `${field} already exists`;
  }
  // Mongoose validation error
  else if (err.name === 'ValidationError') {
    statusCode = 422;
    code = 'VALIDATION_ERROR';
    const errors = (err as MongooseError).errors;
    message = errors
      ? Object.values(errors).map((e) => e.message).join(', ')
      : 'Validation failed';
  }
  // JWT errors
  else if (err.name === 'JsonWebTokenError') {
    statusCode = 401;
    code = 'INVALID_TOKEN';
    message = 'Invalid token';
  } else if (err.name === 'TokenExpiredError') {
    statusCode = 401;
    code = 'TOKEN_EXPIRED';
    message = 'Token expired';
  }
  // Zod validation errors
  else if (err.name === 'ZodError') {
    statusCode = 422;
    code = 'VALIDATION_ERROR';
    message = err.message;
  }

  // Log server errors
  if (statusCode >= 500) {
    console.error('[ERROR]', err);
  }

  res.status(statusCode).json({
    success: false,
    error: {
      code,
      message,
      ...(env.NODE_ENV === 'development' && statusCode >= 500 && { stack: err.stack }),
    },
  });
};
```

---

## 20. Rate Limiter Middleware

### What
Express rate limiting for auth routes (strict) and all other API routes (loose).

### Why
Auth routes (login, register, forgot-password) are the primary attack surface for brute force. Webhook routes must NOT be rate limited — Telnyx and Stripe send many events rapidly.

### Where
`src/middleware/rateLimit.middleware.ts`

### How

```typescript
import rateLimit from 'express-rate-limit';

// Strict — for auth routes: 10 requests per 15 min per IP
export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: {
    success: false,
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many requests. Please try again in 15 minutes.',
    },
  },
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: false,
});

// Standard — for all other API routes: 100 requests per minute per IP
export const apiRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 100,
  message: {
    success: false,
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many requests. Please slow down.',
    },
  },
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
});

// Lenient — for analytics / dashboard polling: 200 per minute
export const analyticsRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
});
```

---

## 21. Express App Setup

### What
The main Express application setup. All middleware, routes, and the global error handler are registered here.

### Why
Keeping app.ts separate from server.ts means the app can be imported in tests without starting the HTTP server. All middleware is mounted in the correct order — body parsers before routes, error handler last.

### Where
`src/app.ts`

### How

```typescript
import express, { Application, Request, Response } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import morgan from 'morgan';
import mongoSanitize from 'express-mongo-sanitize';
import { env } from './config/env';
import { errorHandler } from './middleware/error.middleware';
import { apiRateLimiter } from './middleware/rateLimit.middleware';

// ─── Route imports (added as modules are built) ───────────────────────────
// import { authRoutes } from './modules/auth/auth.routes';
// import { userRoutes } from './modules/user/user.routes';
// import { subscriptionRoutes } from './modules/subscription/subscription.routes';
// import { numberRoutes } from './modules/number/number.routes';
// import { callRoutes } from './modules/call/call.routes';
// import { smsRoutes } from './modules/sms/sms.routes';
// import { voicemailRoutes } from './modules/voicemail/voicemail.routes';
// import { recordingRoutes } from './modules/recording/recording.routes';
// import { contactRoutes } from './modules/contact/contact.routes';
// import { analyticsRoutes } from './modules/analytics/analytics.routes';
// import { adminRoutes } from './modules/admin/admin.routes';
// import { telnyxWebhookRouter } from './modules/webhook/telnyx.webhook';
// import { stripeWebhookRouter } from './modules/webhook/stripe.webhook';

const createApp = (): Application => {
  const app = express();

  // ─── Security Headers ────────────────────────────────────────
  app.use(helmet());

  // ─── CORS ────────────────────────────────────────────────────
  app.use(cors({
    origin: (origin, callback) => {
      // Allow Expo app (no origin), specified CLIENT_URL, and localhost in dev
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
  }));

  // ─── Logging ─────────────────────────────────────────────────
  if (env.NODE_ENV !== 'test') {
    app.use(morgan(env.NODE_ENV === 'production' ? 'combined' : 'dev'));
  }

  // ─── Raw body for webhooks (MUST come before json parser) ────
  // Stripe and Telnyx require raw body for signature verification
  app.use('/api/v1/webhook/stripe', express.raw({ type: 'application/json' }));
  app.use('/api/v1/webhook/telnyx', express.raw({ type: 'application/json' }));

  // ─── Body Parsers ────────────────────────────────────────────
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  // ─── Sanitize MongoDB queries ────────────────────────────────
  app.use(mongoSanitize());

  // ─── API Rate Limiting ───────────────────────────────────────
  app.use('/api/', apiRateLimiter);

  // ─── Health Check ────────────────────────────────────────────
  app.get('/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      timestamp: new Date().toISOString(),
      env: env.NODE_ENV,
    });
  });

  // ─── Routes ──────────────────────────────────────────────────
  const API = `/api/${env.API_VERSION}`;

  // Webhook routes (no auth, raw body)
  // app.use(`${API}/webhook/telnyx`, telnyxWebhookRouter);
  // app.use(`${API}/webhook/stripe`, stripeWebhookRouter);

  // Auth routes (rate limited)
  // app.use(`${API}/auth`, authRateLimiter, authRoutes);

  // Protected routes
  // app.use(`${API}/user`, userRoutes);
  // app.use(`${API}/subscription`, subscriptionRoutes);
  // app.use(`${API}/numbers`, numberRoutes);
  // app.use(`${API}/calls`, callRoutes);
  // app.use(`${API}/sms`, smsRoutes);
  // app.use(`${API}/voicemail`, voicemailRoutes);
  // app.use(`${API}/recordings`, recordingRoutes);
  // app.use(`${API}/contacts`, contactRoutes);
  // app.use(`${API}/analytics`, analyticsRoutes);
  // app.use(`${API}/admin`, adminRoutes);

  // ─── 404 Handler ─────────────────────────────────────────────
  app.use((_req: Request, res: Response) => {
    res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'Route not found' },
    });
  });

  // ─── Global Error Handler ────────────────────────────────────
  app.use(errorHandler);

  return app;
};

export default createApp;
```

---

## 22. Server Entry Point

### What
The main server entry point. Creates the Express app, connects to MongoDB, starts the HTTP server, and sets up Socket.io.

### Why
Separating server.ts from app.ts means the server only starts when this file is executed directly. `gracefulShutdown` ensures active requests complete before the process exits — critical in production.

### Where
`server.ts` — at project root

### How

```typescript
import { createServer } from 'http';
import createApp from './src/app';
import { connectDB, disconnectDB } from './src/config/db';
import { env } from './src/config/env';
// import { initSocket } from './src/socket/socket'; // uncomment in FILE 3

const bootstrap = async (): Promise<void> => {
  // Connect to MongoDB
  await connectDB();

  // Create Express app
  const app = createApp();

  // Create HTTP server (required for Socket.io)
  const httpServer = createServer(app);

  // Initialise Socket.io (uncomment when socket.ts is created in FILE 3)
  // initSocket(httpServer);

  // Start listening
  httpServer.listen(env.PORT, () => {
    console.log(`🚀 Callra API running on port ${env.PORT} [${env.NODE_ENV}]`);
    console.log(`   Health: http://localhost:${env.PORT}/health`);
  });

  // ─── Graceful Shutdown ──────────────────────────────────────
  const gracefulShutdown = async (signal: string): Promise<void> => {
    console.log(`\n${signal} received. Shutting down gracefully...`);
    httpServer.close(async () => {
      await disconnectDB();
      console.log('Server closed');
      process.exit(0);
    });

    // Force exit after 10 seconds
    setTimeout(() => {
      console.error('Forced shutdown after timeout');
      process.exit(1);
    }, 10_000);
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));

  process.on('unhandledRejection', (reason: unknown) => {
    console.error('Unhandled Promise Rejection:', reason);
    gracefulShutdown('UNHANDLED_REJECTION');
  });

  process.on('uncaughtException', (error: Error) => {
    console.error('Uncaught Exception:', error);
    gracefulShutdown('UNCAUGHT_EXCEPTION');
  });
};

bootstrap();
```

---

## 23. Full Folder Structure Reference

```
callra-backend/
├── src/
│   ├── config/
│   │   ├── db.ts
│   │   ├── env.ts
│   │   ├── firebase.ts
│   │   ├── stripe.ts
│   │   └── telnyx.ts
│   │
│   ├── middleware/
│   │   ├── admin.middleware.ts
│   │   ├── auth.middleware.ts
│   │   ├── error.middleware.ts
│   │   ├── plan.middleware.ts
│   │   └── rateLimit.middleware.ts
│   │
│   ├── modules/
│   │   ├── auth/
│   │   │   ├── auth.controller.ts
│   │   │   ├── auth.routes.ts
│   │   │   ├── auth.service.ts
│   │   │   └── auth.validator.ts
│   │   ├── user/
│   │   │   ├── user.controller.ts
│   │   │   ├── user.model.ts
│   │   │   ├── user.routes.ts
│   │   │   └── user.service.ts
│   │   ├── subscription/
│   │   │   ├── subscription.controller.ts
│   │   │   ├── subscription.model.ts
│   │   │   ├── subscription.routes.ts
│   │   │   └── subscription.service.ts
│   │   ├── number/
│   │   │   ├── number.controller.ts
│   │   │   ├── number.model.ts
│   │   │   ├── number.routes.ts
│   │   │   └── number.service.ts
│   │   ├── call/
│   │   │   ├── call.controller.ts
│   │   │   ├── call.model.ts
│   │   │   ├── call.routes.ts
│   │   │   └── call.service.ts
│   │   ├── sms/
│   │   │   ├── sms.controller.ts
│   │   │   ├── sms.model.ts
│   │   │   ├── sms.routes.ts
│   │   │   └── sms.service.ts
│   │   ├── voicemail/
│   │   │   ├── voicemail.controller.ts
│   │   │   ├── voicemail.model.ts
│   │   │   ├── voicemail.routes.ts
│   │   │   └── voicemail.service.ts
│   │   ├── recording/
│   │   │   ├── recording.controller.ts
│   │   │   ├── recording.model.ts
│   │   │   └── recording.routes.ts
│   │   ├── contact/
│   │   │   ├── contact.controller.ts
│   │   │   ├── contact.model.ts
│   │   │   └── contact.routes.ts
│   │   ├── analytics/
│   │   │   ├── analytics.controller.ts
│   │   │   ├── analytics.routes.ts
│   │   │   └── analytics.service.ts
│   │   ├── admin/
│   │   │   ├── admin.controller.ts
│   │   │   ├── admin.middleware.ts
│   │   │   └── admin.routes.ts
│   │   └── webhook/
│   │       ├── stripe.webhook.ts
│   │       └── telnyx.webhook.ts
│   │
│   ├── socket/
│   │   └── socket.ts
│   │
│   ├── utils/
│   │   ├── ai.ts
│   │   ├── AppError.ts
│   │   ├── asyncHandler.ts
│   │   ├── email.ts
│   │   ├── fcm.ts
│   │   ├── jwt.ts
│   │   ├── response.ts
│   │   └── storage.ts
│   │
│   └── app.ts
│
├── server.ts
├── .env
├── .env.example
├── .gitignore
├── package.json
└── tsconfig.json
```

`.gitignore`:
```
node_modules/
dist/
.env
*.log
.DS_Store
```

---

## Quick Start — Run Locally

```bash
# 1. Clone and install
git clone <your-repo>
cd callra-backend
npm install

# 2. Copy env template
cp .env.example .env
# Fill in all values in .env

# 3. Start development server
npm run dev

# 4. Verify
curl http://localhost:5000/health
# Expected: { "status": "ok", "timestamp": "...", "env": "development" }
```

---

> **FILE 1 COMPLETE.**  
> Foundation is done. Everything in this file is self-contained and can be run immediately.  
> **FILE 2** covers: All Mongoose models (User, Subscription, RefreshToken) + Auth module (register, verify email, login, 2FA, refresh, logout, forgot/reset password) + User module + Stripe Subscription module + Stripe webhook handler + Plan middleware fully wired.
