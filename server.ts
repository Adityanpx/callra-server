import { createServer } from 'http';
import createApp from './src/app';
import { connectDB, disconnectDB } from './src/config/db';
import { env } from './src/config/env';
import { initSocket } from './src/socket/socket';
import { initCronJobs } from './src/cron/cron';

const bootstrap = async (): Promise<void> => {
  // 1. Connect to MongoDB Atlas
  await connectDB();

  // 2. Create Express app
  const app = createApp();

  // 3. Create HTTP server (Socket.io requires this)
  const httpServer = createServer(app);

  // 4. Initialise Socket.io
  initSocket(httpServer);

  // 5. Start HTTP server
  httpServer.listen(env.PORT, () => {
    console.log(`🚀 Callra API  →  http://localhost:${env.PORT} [${env.NODE_ENV}]`);
    console.log(`   Health      →  http://localhost:${env.PORT}/health`);
    console.log(`   WebSocket   →  ws://localhost:${env.PORT}`);
  });

  // 6. Start cron jobs (after server is up)
  initCronJobs();

  // ─── Graceful Shutdown ────────────────────────────────────────
  const gracefulShutdown = async (signal: string): Promise<void> => {
    console.log(`\n${signal} received — shutting down gracefully...`);
    httpServer.close(async () => {
      await disconnectDB();
      console.log('Server closed');
      process.exit(0);
    });
    setTimeout(() => {
      console.error('Forced shutdown — timeout exceeded');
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
