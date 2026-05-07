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
  // Backend public URL — used for Telnyx webhook_url in outbound calls
  SERVER_URL: optional('SERVER_URL', 'http://localhost:5000'),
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
  S3_ENDPOINT: optional('S3_ENDPOINT'),
  S3_PUBLIC_URL: optional('S3_PUBLIC_URL'),

  // Email
  RESEND_API_KEY: required('RESEND_API_KEY'),
  EMAIL_FROM: optional('EMAIL_FROM', 'noreply@callra.com'),
  EMAIL_FROM_NAME: optional('EMAIL_FROM_NAME', 'Callra'),

  // AI (optional at launch)
  OPENAI_API_KEY: optional('OPENAI_API_KEY'),

  // App
  BCRYPT_ROUNDS: parseInt(optional('BCRYPT_ROUNDS', '12'), 10),
} as const;
