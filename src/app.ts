import express, { Application, Request, Response } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import morgan from 'morgan';
import mongoSanitize from 'express-mongo-sanitize';
import cookieParser from 'cookie-parser';
import { env } from './config/env';
import { errorHandler } from './middleware/error.middleware';
import { apiRateLimiter, authRateLimiter } from './middleware/rateLimit.middleware';

// ─── All route imports ────────────────────────────────────────────────────
// FILE 2
import { authRoutes } from './modules/auth/auth.routes';
import { userRoutes } from './modules/user/user.routes';
import { subscriptionRoutes } from './modules/subscription/subscription.routes';
import { stripeWebhookRouter } from './modules/webhook/stripe.webhook';
// FILE 3
import { telnyxWebhookRouter } from './modules/webhook/telnyx.webhook';
import { numberRoutes } from './modules/number/number.routes';
import { callRoutes } from './modules/call/call.routes';
// FILE 4
import { smsRoutes } from './modules/sms/sms.routes';
import { voicemailRoutes } from './modules/voicemail/voicemail.routes';
import { recordingRoutes } from './modules/recording/recording.routes';
import { contactRoutes } from './modules/contact/contact.routes';
import { analyticsRoutes } from './modules/analytics/analytics.routes';
import { adminRoutes } from './modules/admin/admin.routes';

const createApp = (): Application => {
  const app = express();

  // ─── Security ─────────────────────────────────────────────────
  app.use(helmet());

  // ─── CORS ─────────────────────────────────────────────────────
  app.use(
    cors({
      origin: (origin, callback) => {
        const allowed = [
          env.CLIENT_URL,
          'http://localhost:3000',
          'http://localhost:8081',
          'http://localhost:19006', // Expo web
        ];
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

  // ─── Cookie Parser ────────────────────────────────────────────
  app.use(cookieParser());

  // ─── Logging ─────────────────────────────────────────────────
  if (env.NODE_ENV !== 'test') {
    app.use(morgan(env.NODE_ENV === 'production' ? 'combined' : 'dev'));
  }

  // ─── Raw body — MUST be before json parser ────────────────────
  app.use('/api/v1/webhook/stripe', express.raw({ type: 'application/json' }));
  app.use('/api/v1/webhook/telnyx', express.raw({ type: 'application/json' }));

  // ─── Body Parsers ─────────────────────────────────────────────
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  // ─── Security ─────────────────────────────────────────────────
  app.use(mongoSanitize());
  app.use('/api/', apiRateLimiter);

  // ─── Health ───────────────────────────────────────────────────
  app.get('/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      timestamp: new Date().toISOString(),
      env: env.NODE_ENV,
      version: '1.0.0',
    });
  });

  // ─── Routes ───────────────────────────────────────────────────
  const API = `/api/${env.API_VERSION}`;

  // Webhooks — no auth, raw body, no rate limit
  app.use(`${API}/webhook/stripe`, stripeWebhookRouter);
  app.use(`${API}/webhook/telnyx`, telnyxWebhookRouter);

  // Auth — strict rate limit
  app.use(`${API}/auth`, authRateLimiter, authRoutes);

  // Protected — FILE 2
  app.use(`${API}/user`, userRoutes);
  app.use(`${API}/subscription`, subscriptionRoutes);

  // Protected — FILE 3
  app.use(`${API}/numbers`, numberRoutes);
  app.use(`${API}/calls`, callRoutes);

  // Protected — FILE 4
  app.use(`${API}/sms`, smsRoutes);
  app.use(`${API}/voicemail`, voicemailRoutes);
  app.use(`${API}/recordings`, recordingRoutes);
  app.use(`${API}/contacts`, contactRoutes);
  app.use(`${API}/analytics`, analyticsRoutes);
  app.use(`${API}/admin`, adminRoutes);

  // ─── 404 ──────────────────────────────────────────────────────
  app.use((_req: Request, res: Response) => {
    res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'Route not found' },
    });
  });

  // ─── Global Error Handler — must be last ──────────────────────
  app.use(errorHandler);

  return app;
};

export default createApp;
