import { Server as HttpServer } from 'http';
import { Server, Socket } from 'socket.io';
import { verifyAccessToken } from '../utils/jwt';

// ─── Typed Socket ──────────────────────────────────────────────────────────
interface AuthenticatedSocket extends Socket {
  userId: string;
  email: string;
}

// ─── Module-level io instance — accessible via getIO() ────────────────────
let io: Server;

export const initSocket = (httpServer: HttpServer): Server => {
  io = new Server(httpServer, {
    cors: {
      origin: '*', // Expo app — no fixed origin
      methods: ['GET', 'POST'],
      credentials: true,
    },
    pingTimeout: 60000,
    pingInterval: 25000,
    transports: ['websocket', 'polling'],
  });

  // ─── Auth Middleware ─────────────────────────────────────────────────────
  io.use((socket: Socket, next) => {
    const token = socket.handshake.auth?.token as string | undefined;

    if (!token) {
      return next(new Error('Authentication token required'));
    }

    try {
      const decoded = verifyAccessToken(token);
      (socket as AuthenticatedSocket).userId = decoded.userId;
      (socket as AuthenticatedSocket).email = decoded.email;
      next();
    } catch {
      return next(new Error('Invalid or expired token'));
    }
  });

  // ─── Connection Handler ──────────────────────────────────────────────────
  io.on('connection', (socket: Socket) => {
    const authSocket = socket as AuthenticatedSocket;
    const userId = authSocket.userId;
    const roomName = `user:${userId}`;

    // Join private user room
    socket.join(roomName);
    console.log(`[Socket] User ${userId} connected — socket ${socket.id}`);

    // ─── Client → Server Events ─────────────────────────────────────────

    // User accepts an incoming call
    socket.on('call:accept', async (data: { callId: string }) => {
      try {
        const { handleCallAccept } = await import('../modules/call/call.service');
        await handleCallAccept(data.callId, userId);
      } catch (err) {
        console.error('[Socket] call:accept error:', err);
        socket.emit('call:error', { callId: data.callId, message: 'Failed to accept call' });
      }
    });

    // User declines an incoming call
    socket.on('call:decline', async (data: { callId: string }) => {
      try {
        const { handleCallDecline } = await import('../modules/call/call.service');
        await handleCallDecline(data.callId, userId);
      } catch (err) {
        console.error('[Socket] call:decline error:', err);
        socket.emit('call:error', { callId: data.callId, message: 'Failed to decline call' });
      }
    });

    // User hangs up an active call
    socket.on('call:hangup', async (data: { callId: string }) => {
      try {
        const { hangupCall } = await import('../modules/call/call.service');
        await hangupCall(data.callId, userId);
      } catch (err) {
        console.error('[Socket] call:hangup error:', err);
        socket.emit('call:error', { callId: data.callId, message: 'Failed to hang up call' });
      }
    });

    // ─── Disconnect ─────────────────────────────────────────────────────
    socket.on('disconnect', (reason) => {
      console.log(`[Socket] User ${userId} disconnected — reason: ${reason}`);
      socket.leave(roomName);
    });

    socket.on('error', (err) => {
      console.error(`[Socket] Error for user ${userId}:`, err);
    });
  });

  console.log('✅ Socket.io initialised');
  return io;
};

// ─── Global getter — used by services to emit events ──────────────────────
export const getIO = (): Server => {
  if (!io) throw new Error('Socket.io not initialised. Call initSocket() first.');
  return io;
};

// ─── Utility — emit to a specific user's room ─────────────────────────────
// Called from call.service.ts, telnyx.webhook.ts, sms.service.ts, etc.
export const emitToUser = (userId: string, event: string, data: unknown): void => {
  try {
    const ioInstance = getIO();
    ioInstance.to(`user:${userId}`).emit(event, data);
  } catch {
    // Socket not initialised or user not connected — FCM handles fallback
  }
};

// ─── Socket Event Name Constants ──────────────────────────────────────────
// Import these in services to avoid string typos
export const SocketEvents = {
  // Call events — server → client
  CALL_INCOMING: 'call:incoming',
  CALL_INITIATED: 'call:initiated',
  CALL_RINGING: 'call:ringing',
  CALL_ANSWERED: 'call:answered',
  CALL_ENDED: 'call:ended',
  CALL_MISSED: 'call:missed',
  CALL_FAILED: 'call:failed',
  CALL_SUMMARY_READY: 'call:summary_ready',
  CALL_ERROR: 'call:error',

  // SMS events — server → client
  SMS_RECEIVED: 'sms:received',

  // Voicemail events — server → client
  VOICEMAIL_NEW: 'voicemail:new',

  // Subscription events — server → client
  SUBSCRIPTION_UPDATED: 'subscription:updated',
  USAGE_ALERT: 'usage:alert',

  // Client → server
  CLIENT_CALL_ACCEPT: 'call:accept',
  CLIENT_CALL_DECLINE: 'call:decline',
  CLIENT_CALL_HANGUP: 'call:hangup',
} as const;
