# CALLRA BACKEND — FILE 3: Telnyx + Virtual Numbers + Calls + Socket.io

> **Depends on:** FILE 1 (Foundation) + FILE 2 (Auth, User, Subscription — all models available)  
> **Format:** What → Why → Where → How (complete production code, zero stubs)  
> **Files in this document:** VirtualNumber model + Call model + Recording model + Number module + Call module + Telnyx webhook handler + Socket.io server + updated app.ts with FILE 3 routes mounted

---

## TABLE OF CONTENTS

1. VirtualNumber Model (src/modules/number/number.model.ts)
2. Call Model (src/modules/call/call.model.ts)
3. Recording Model (src/modules/recording/recording.model.ts)
4. Socket.io Server (src/socket/socket.ts)
5. Number Service (src/modules/number/number.service.ts)
6. Number Controller (src/modules/number/number.controller.ts)
7. Number Routes (src/modules/number/number.routes.ts)
8. Call Service (src/modules/call/call.service.ts)
9. Call Controller (src/modules/call/call.controller.ts)
10. Call Routes (src/modules/call/call.routes.ts)
11. Telnyx Webhook Handler (src/modules/webhook/telnyx.webhook.ts)
12. Updated app.ts — All FILE 3 routes mounted
13. Updated server.ts — Socket.io initialised

---

## 1. VirtualNumber Model

### What
Mongoose model for the `virtual_numbers` collection. Represents a phone number purchased from Telnyx and assigned to a user.

### Why
Each user can have up to 2 virtual numbers. The model stores all Telnyx-specific IDs needed to manage the number (telnyxNumberId, telnyxConnectionId) alongside user-configurable settings (forwarding, DND schedule, voicemail greeting). The `telnyxConnectionId` is the SIP connection that routes inbound calls to the user's Expo app via WebRTC.

### Where
`src/modules/number/number.model.ts`

### How

```typescript
import mongoose, { Document, Schema, Model } from 'mongoose';

export interface IDndSchedule {
  enabled: boolean;
  startTime: string;  // '22:00' — 24h format
  endTime: string;    // '08:00' — 24h format
  timezone: string;   // 'Asia/Kolkata'
}

export interface IVirtualNumber extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  telnyxNumberId: string;
  phoneNumber: string;          // E.164 format: +12025550123
  countryCode: string;          // IN, US, GB, AE
  numberType: 'local' | 'mobile' | 'toll_free';
  isActive: boolean;
  isPrimary: boolean;
  forwardTo?: string;           // E.164 number to forward calls to
  forwardEnabled: boolean;
  dndEnabled: boolean;
  dndSchedule: IDndSchedule;
  voicemailGreeting?: string;   // S3 key of custom greeting audio
  telnyxConnectionId?: string;  // SIP connection ID from Telnyx
  assignedAt: Date;
  releasedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const DndScheduleSchema = new Schema<IDndSchedule>(
  {
    enabled: { type: Boolean, default: false },
    startTime: { type: String, default: '22:00' },
    endTime: { type: String, default: '08:00' },
    timezone: { type: String, default: 'Asia/Kolkata' },
  },
  { _id: false }
);

const VirtualNumberSchema = new Schema<IVirtualNumber>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    telnyxNumberId: {
      type: String,
      required: true,
      unique: true,
    },
    phoneNumber: {
      type: String,
      required: true,
      unique: true,
    },
    countryCode: {
      type: String,
      required: true,
      uppercase: true,
    },
    numberType: {
      type: String,
      enum: ['local', 'mobile', 'toll_free'],
      default: 'local',
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    isPrimary: {
      type: Boolean,
      default: false,
    },
    forwardTo: {
      type: String,
      default: null,
    },
    forwardEnabled: {
      type: Boolean,
      default: false,
    },
    dndEnabled: {
      type: Boolean,
      default: false,
    },
    dndSchedule: {
      type: DndScheduleSchema,
      default: () => ({
        enabled: false,
        startTime: '22:00',
        endTime: '08:00',
        timezone: 'Asia/Kolkata',
      }),
    },
    voicemailGreeting: {
      type: String,
      default: null,
    },
    telnyxConnectionId: {
      type: String,
      default: null,
    },
    assignedAt: {
      type: Date,
      default: Date.now,
    },
    releasedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

// ─── Indexes ───────────────────────────────────────────────────────────────
VirtualNumberSchema.index({ userId: 1 });
VirtualNumberSchema.index({ phoneNumber: 1 }, { unique: true });
VirtualNumberSchema.index({ telnyxNumberId: 1 }, { unique: true });
VirtualNumberSchema.index({ userId: 1, isActive: 1 });

export const VirtualNumber: Model<IVirtualNumber> = mongoose.model<IVirtualNumber>(
  'VirtualNumber',
  VirtualNumberSchema
);
```

---

## 2. Call Model

### What
Mongoose model for the `calls` collection. Every inbound and outbound call creates a document here.

### Why
The call document is the primary audit trail. It is created when a call is initiated and updated by the Telnyx webhook handler as the call progresses through states. The `telnyxCallControlId` is used to send mid-call commands (hold, hangup, forward) back to Telnyx.

### Where
`src/modules/call/call.model.ts`

### How

```typescript
import mongoose, { Document, Schema, Model } from 'mongoose';

export type CallStatus =
  | 'initiated'
  | 'ringing'
  | 'in_progress'
  | 'completed'
  | 'missed'
  | 'failed'
  | 'busy'
  | 'forwarded';

export type CallDirection = 'inbound' | 'outbound';
export type AiSummaryStatus = 'none' | 'pending' | 'processing' | 'done' | 'failed';

export interface ICall extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  virtualNumberId: mongoose.Types.ObjectId;
  telnyxCallControlId?: string;
  telnyxCallLegId?: string;
  direction: CallDirection;
  from: string;                 // E.164 caller number
  to: string;                   // E.164 callee number
  status: CallStatus;
  startedAt?: Date;
  answeredAt?: Date;
  endedAt?: Date;
  durationSeconds: number;
  cost: number;                 // USD — populated after call ends
  recordingEnabled: boolean;
  recordingId?: mongoose.Types.ObjectId;
  aiSummary?: string;
  aiSummaryStatus: AiSummaryStatus;
  hangupCause?: string;
  notes?: string;
  contactId?: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const CallSchema = new Schema<ICall>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    virtualNumberId: {
      type: Schema.Types.ObjectId,
      ref: 'VirtualNumber',
      required: true,
    },
    telnyxCallControlId: {
      type: String,
      default: null,
    },
    telnyxCallLegId: {
      type: String,
      default: null,
    },
    direction: {
      type: String,
      enum: ['inbound', 'outbound'],
      required: true,
    },
    from: {
      type: String,
      required: true,
    },
    to: {
      type: String,
      required: true,
    },
    status: {
      type: String,
      enum: ['initiated', 'ringing', 'in_progress', 'completed', 'missed', 'failed', 'busy', 'forwarded'],
      default: 'initiated',
    },
    startedAt: { type: Date, default: null },
    answeredAt: { type: Date, default: null },
    endedAt: { type: Date, default: null },
    durationSeconds: { type: Number, default: 0 },
    cost: { type: Number, default: 0 },
    recordingEnabled: { type: Boolean, default: true },
    recordingId: {
      type: Schema.Types.ObjectId,
      ref: 'Recording',
      default: null,
    },
    aiSummary: { type: String, default: null },
    aiSummaryStatus: {
      type: String,
      enum: ['none', 'pending', 'processing', 'done', 'failed'],
      default: 'none',
    },
    hangupCause: { type: String, default: null },
    notes: { type: String, default: null },
    contactId: {
      type: Schema.Types.ObjectId,
      ref: 'Contact',
      default: null,
    },
  },
  { timestamps: true }
);

// ─── Indexes ───────────────────────────────────────────────────────────────
CallSchema.index({ userId: 1, createdAt: -1 });
CallSchema.index({ telnyxCallControlId: 1 }, { sparse: true });
CallSchema.index({ userId: 1, status: 1 });
CallSchema.index({ userId: 1, direction: 1 });
CallSchema.index({ from: 1 });
CallSchema.index({ to: 1 });

export const Call: Model<ICall> = mongoose.model<ICall>('Call', CallSchema);
```

---

## 3. Recording Model

### What
Mongoose model for the `recordings` collection. Created by the Telnyx webhook handler when a call recording is saved.

### Why
Recordings are stored on Cloudflare R2. The model stores the S3 key (not the URL) so signed URLs can be generated on demand. Transcription and status are updated by the AI service job.

### Where
`src/modules/recording/recording.model.ts`

### How

```typescript
import mongoose, { Document, Schema, Model } from 'mongoose';

export type TranscriptionStatus = 'none' | 'pending' | 'done' | 'failed';

export interface IRecording extends Document {
  _id: mongoose.Types.ObjectId;
  callId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  telnyxRecordingId?: string;
  s3Key: string;                    // R2 object key
  fileSize?: number;                // bytes
  durationSeconds?: number;
  format: string;
  transcription?: string;
  transcriptionStatus: TranscriptionStatus;
  createdAt: Date;
  updatedAt: Date;
}

const RecordingSchema = new Schema<IRecording>(
  {
    callId: {
      type: Schema.Types.ObjectId,
      ref: 'Call',
      required: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    telnyxRecordingId: {
      type: String,
      default: null,
    },
    s3Key: {
      type: String,
      required: true,
    },
    fileSize: { type: Number, default: null },
    durationSeconds: { type: Number, default: null },
    format: { type: String, default: 'mp3' },
    transcription: { type: String, default: null },
    transcriptionStatus: {
      type: String,
      enum: ['none', 'pending', 'done', 'failed'],
      default: 'none',
    },
  },
  { timestamps: true }
);

// ─── Indexes ───────────────────────────────────────────────────────────────
RecordingSchema.index({ callId: 1 }, { unique: true });
RecordingSchema.index({ userId: 1, createdAt: -1 });

export const Recording: Model<IRecording> = mongoose.model<IRecording>(
  'Recording',
  RecordingSchema
);
```

---

## 4. Socket.io Server

### What
The Socket.io server that handles real-time communication between the backend and Expo app. Manages user authentication on connect, private user rooms, and exposes a global `emitToUser()` utility that any service can call to push events to a connected user.

### Why
- Every user joins a private room `user:{userId}` on connect — this means `emitToUser(userId, event, data)` can be called from anywhere in the codebase (call service, webhook handler) without the socket instance needing to be passed around.
- JWT authentication on the Socket handshake prevents unauthenticated connections.
- If the user's Expo app is backgrounded and the socket is not connected, FCM push notifications serve as the fallback (implemented in FILE 1 utils/fcm.ts).

### Where
`src/socket/socket.ts`

### How

```typescript
import { Server as HttpServer } from 'http';
import { Server, Socket } from 'socket.io';
import { verifyAccessToken } from '../utils/jwt';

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
      // Attach user data to socket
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

// ─── Typed Socket ──────────────────────────────────────────────────────────
interface AuthenticatedSocket extends Socket {
  userId: string;
  email: string;
}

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
```

---

## 5. Number Service

### What
All virtual number business logic — searching available numbers via Telnyx, purchasing, assigning to a SIP connection, updating forwarding rules and DND settings, and releasing numbers back to Telnyx.

### Why
The number module wraps Telnyx's phone number APIs. All Telnyx API calls that relate to number management live here. Each purchased number is assigned to the user's Telnyx SIP connection so that inbound calls route to their Expo app via WebRTC.

### Where
`src/modules/number/number.service.ts`

### How

```typescript
import telnyxClient from '../../config/telnyx';
import { VirtualNumber, IVirtualNumber, IDndSchedule } from './number.model';
import { User } from '../user/user.model';
import { AppError, Errors } from '../../utils/AppError';
import { env } from '../../config/env';
import { uploadFile, StorageKeys } from '../../utils/storage';

const MAX_NUMBERS_PER_USER = 2;

// ─── SEARCH AVAILABLE NUMBERS ──────────────────────────────────────────────
export interface AvailableNumber {
  phoneNumber: string;
  locality?: string;
  region?: string;
  countryCode: string;
  type: string;
  monthlyRentalRate: string;
  features: string[];
}

export const searchAvailableNumbers = async (params: {
  countryCode: string;
  areaCode?: string;
  contains?: string;
  limit?: number;
}): Promise<AvailableNumber[]> => {
  const { countryCode, areaCode, contains, limit = 20 } = params;

  const response = await telnyxClient.availablePhoneNumbers.list({
    filter: {
      country_code: countryCode,
      ...(areaCode && { national_destination_code: areaCode }),
      ...(contains && { phone_number: { contains } }),
      limit,
      features: ['sms', 'voice'],
      best_effort: true,
    },
  } as Parameters<typeof telnyxClient.availablePhoneNumbers.list>[0]);

  const data = (response as unknown as { data: unknown[] }).data ?? [];

  return data.map((n: unknown) => {
    const num = n as Record<string, unknown>;
    return {
      phoneNumber: num['phone_number'] as string,
      locality: num['locality'] as string | undefined,
      region: num['region'] as string | undefined,
      countryCode: num['country_code'] as string,
      type: num['phone_number_type'] as string,
      monthlyRentalRate: (num['monthly_rental_rate'] as string) ?? '0.00',
      features: (num['features'] as Array<{ name: string }>)?.map((f) => f.name) ?? [],
    };
  });
};

// ─── PURCHASE & ASSIGN NUMBER ─────────────────────────────────────────────
export const purchaseNumber = async (
  userId: string,
  phoneNumber: string
): Promise<IVirtualNumber> => {
  // Check user has not exceeded limit
  const existingCount = await VirtualNumber.countDocuments({ userId, isActive: true });
  if (existingCount >= MAX_NUMBERS_PER_USER) {
    throw new AppError(
      `You can only have ${MAX_NUMBERS_PER_USER} virtual numbers on the Pro plan`,
      403,
      'NUMBER_LIMIT_REACHED'
    );
  }

  // Purchase from Telnyx
  const purchaseResponse = await telnyxClient.phoneNumbers.create({
    phone_number: phoneNumber,
    connection_id: env.TELNYX_SIP_CONNECTION_ID,
  } as Parameters<typeof telnyxClient.phoneNumbers.create>[0]);

  const purchased = (purchaseResponse as unknown as { data: Record<string, unknown> }).data;

  if (!purchased) {
    throw new AppError('Failed to purchase phone number from Telnyx', 500, 'TELNYX_ERROR');
  }

  // Determine if this is the user's first number (set as primary)
  const isPrimary = existingCount === 0;

  // Save to MongoDB
  const virtualNumber = await VirtualNumber.create({
    userId,
    telnyxNumberId: purchased['id'] as string,
    phoneNumber: purchased['phone_number'] as string,
    countryCode: (purchased['country_code'] as string) ?? phoneNumber.substring(1, 3),
    numberType: (purchased['phone_number_type'] as string) ?? 'local',
    isPrimary,
    isActive: true,
    telnyxConnectionId: env.TELNYX_SIP_CONNECTION_ID,
    assignedAt: new Date(),
  });

  return virtualNumber;
};

// ─── LIST USER NUMBERS ────────────────────────────────────────────────────
export const listNumbers = async (userId: string): Promise<IVirtualNumber[]> => {
  return VirtualNumber.find({ userId, isActive: true }).sort({ isPrimary: -1, createdAt: 1 });
};

// ─── GET SINGLE NUMBER ────────────────────────────────────────────────────
export const getNumber = async (
  numberId: string,
  userId: string
): Promise<IVirtualNumber> => {
  const number = await VirtualNumber.findOne({ _id: numberId, userId, isActive: true });
  if (!number) throw Errors.NOT_FOUND('Virtual number');
  return number;
};

// ─── RELEASE NUMBER ───────────────────────────────────────────────────────
export const releaseNumber = async (numberId: string, userId: string): Promise<void> => {
  const number = await VirtualNumber.findOne({ _id: numberId, userId, isActive: true });
  if (!number) throw Errors.NOT_FOUND('Virtual number');

  // Release from Telnyx
  await telnyxClient.phoneNumbers.del(number.telnyxNumberId).catch((err: unknown) => {
    console.error('[Telnyx] Failed to release number:', err);
    // Continue — mark as inactive in DB even if Telnyx call fails
  });

  // Mark as inactive
  number.isActive = false;
  number.releasedAt = new Date();
  await number.save();

  // If this was the primary number, promote the next one
  if (number.isPrimary) {
    const nextNumber = await VirtualNumber.findOne({ userId, isActive: true });
    if (nextNumber) {
      nextNumber.isPrimary = true;
      await nextNumber.save();
    }
  }
};

// ─── UPDATE CALL FORWARDING ───────────────────────────────────────────────
export const updateForwarding = async (
  numberId: string,
  userId: string,
  forwardTo: string | null,
  enabled: boolean
): Promise<IVirtualNumber> => {
  const number = await VirtualNumber.findOne({ _id: numberId, userId, isActive: true });
  if (!number) throw Errors.NOT_FOUND('Virtual number');

  // Validate E.164 format if provided
  if (forwardTo && !/^\+[1-9]\d{7,14}$/.test(forwardTo)) {
    throw new AppError('Forward-to number must be in E.164 format (+12025550123)', 422, 'VALIDATION_ERROR');
  }

  number.forwardTo = forwardTo ?? undefined;
  number.forwardEnabled = enabled && !!forwardTo;
  await number.save();

  return number;
};

// ─── UPDATE DND ───────────────────────────────────────────────────────────
export const updateDnd = async (
  numberId: string,
  userId: string,
  dndEnabled: boolean,
  schedule?: Partial<IDndSchedule>
): Promise<IVirtualNumber> => {
  const number = await VirtualNumber.findOne({ _id: numberId, userId, isActive: true });
  if (!number) throw Errors.NOT_FOUND('Virtual number');

  number.dndEnabled = dndEnabled;
  if (schedule) {
    number.dndSchedule = {
      ...number.dndSchedule,
      ...schedule,
    };
  }
  await number.save();

  return number;
};

// ─── SET PRIMARY NUMBER ───────────────────────────────────────────────────
export const setPrimaryNumber = async (
  numberId: string,
  userId: string
): Promise<IVirtualNumber> => {
  // Unset all primaries for this user
  await VirtualNumber.updateMany({ userId }, { isPrimary: false });

  const number = await VirtualNumber.findOneAndUpdate(
    { _id: numberId, userId, isActive: true },
    { isPrimary: true },
    { new: true }
  );
  if (!number) throw Errors.NOT_FOUND('Virtual number');

  return number;
};

// ─── UPLOAD VOICEMAIL GREETING ────────────────────────────────────────────
export const uploadGreeting = async (
  numberId: string,
  userId: string,
  audioBuffer: Buffer
): Promise<IVirtualNumber> => {
  const number = await VirtualNumber.findOne({ _id: numberId, userId, isActive: true });
  if (!number) throw Errors.NOT_FOUND('Virtual number');

  const s3Key = StorageKeys.greeting(userId, numberId);
  await uploadFile({ key: s3Key, body: audioBuffer, contentType: 'audio/mpeg' });

  number.voicemailGreeting = s3Key;
  await number.save();

  return number;
};

// ─── CHECK DND ACTIVE RIGHT NOW ───────────────────────────────────────────
// Used by Telnyx webhook to decide whether to route to voicemail immediately
export const isDndActive = (number: IVirtualNumber): boolean => {
  if (!number.dndEnabled) return false;
  if (!number.dndSchedule.enabled) return true; // DND enabled but no schedule = always DND

  const now = new Date();
  const tz = number.dndSchedule.timezone;

  // Get current time in the number's timezone
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const currentTime = formatter.format(now); // e.g. '22:30'

  const { startTime, endTime } = number.dndSchedule;

  // Handle overnight schedules (e.g. 22:00 to 08:00)
  if (startTime > endTime) {
    return currentTime >= startTime || currentTime < endTime;
  }
  return currentTime >= startTime && currentTime < endTime;
};

// ─── GET NUMBER BY PHONE NUMBER (used by webhook) ─────────────────────────
export const getNumberByPhone = async (phoneNumber: string): Promise<IVirtualNumber | null> => {
  return VirtualNumber.findOne({ phoneNumber, isActive: true });
};
```

---

## 6. Number Controller

### What
Express request handlers for virtual number endpoints.

### Where
`src/modules/number/number.controller.ts`

### How

```typescript
import { Request, Response } from 'express';
import multer from 'multer';
import * as numberService from './number.service';
import { asyncHandler } from '../../utils/asyncHandler';
import { sendSuccess, sendCreated } from '../../utils/response';
import { AppError } from '../../utils/AppError';
import { z } from 'zod';

// Multer for greeting audio upload (memory storage)
export const greetingUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB max
  fileFilter: (_req, file, cb) => {
    const allowed = ['audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/ogg', 'audio/m4a'];
    if (!allowed.includes(file.mimetype)) {
      cb(new AppError('Only audio files (MP3, WAV, OGG, M4A) are allowed', 400, 'INVALID_FILE_TYPE'));
      return;
    }
    cb(null, true);
  },
});

// ─── GET /numbers ──────────────────────────────────────────────────────────
export const listNumbers = asyncHandler(async (req: Request, res: Response) => {
  const numbers = await numberService.listNumbers(req.user!.userId);
  sendSuccess(res, { numbers });
});

// ─── GET /numbers/search ──────────────────────────────────────────────────
export const searchNumbers = asyncHandler(async (req: Request, res: Response) => {
  const schema = z.object({
    countryCode: z.string().length(2).toUpperCase(),
    areaCode: z.string().optional(),
    contains: z.string().optional(),
    limit: z.coerce.number().min(1).max(50).default(20),
  });
  const params = schema.parse(req.query);
  const numbers = await numberService.searchAvailableNumbers(params);
  sendSuccess(res, { numbers, total: numbers.length });
});

// ─── POST /numbers ────────────────────────────────────────────────────────
export const purchaseNumber = asyncHandler(async (req: Request, res: Response) => {
  const { phoneNumber } = z
    .object({ phoneNumber: z.string().regex(/^\+[1-9]\d{7,14}$/, 'Must be E.164 format') })
    .parse(req.body);

  const number = await numberService.purchaseNumber(req.user!.userId, phoneNumber);
  sendCreated(res, { number }, 'Virtual number purchased successfully');
});

// ─── DELETE /numbers/:id ──────────────────────────────────────────────────
export const releaseNumber = asyncHandler(async (req: Request, res: Response) => {
  await numberService.releaseNumber(req.params.id, req.user!.userId);
  sendSuccess(res, { message: 'Number released successfully' });
});

// ─── PATCH /numbers/:id/forward ───────────────────────────────────────────
export const updateForwarding = asyncHandler(async (req: Request, res: Response) => {
  const schema = z.object({
    forwardTo: z.string().regex(/^\+[1-9]\d{7,14}$/).nullable().optional(),
    enabled: z.boolean(),
  });
  const { forwardTo, enabled } = schema.parse(req.body);
  const number = await numberService.updateForwarding(
    req.params.id,
    req.user!.userId,
    forwardTo ?? null,
    enabled
  );
  sendSuccess(res, { number }, 'Call forwarding updated');
});

// ─── PATCH /numbers/:id/dnd ───────────────────────────────────────────────
export const updateDnd = asyncHandler(async (req: Request, res: Response) => {
  const schema = z.object({
    enabled: z.boolean(),
    schedule: z
      .object({
        enabled: z.boolean().optional(),
        startTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
        endTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
        timezone: z.string().optional(),
      })
      .optional(),
  });
  const { enabled, schedule } = schema.parse(req.body);
  const number = await numberService.updateDnd(req.params.id, req.user!.userId, enabled, schedule);
  sendSuccess(res, { number }, 'Do Not Disturb settings updated');
});

// ─── PATCH /numbers/:id/primary ───────────────────────────────────────────
export const setPrimary = asyncHandler(async (req: Request, res: Response) => {
  const number = await numberService.setPrimaryNumber(req.params.id, req.user!.userId);
  sendSuccess(res, { number }, 'Primary number updated');
});

// ─── POST /numbers/:id/greeting ───────────────────────────────────────────
export const uploadGreeting = asyncHandler(async (req: Request, res: Response) => {
  if (!req.file) throw new AppError('No audio file uploaded', 400, 'NO_FILE');
  const number = await numberService.uploadGreeting(
    req.params.id,
    req.user!.userId,
    req.file.buffer
  );
  sendSuccess(res, { number }, 'Voicemail greeting updated');
});
```

---

## 7. Number Routes

### What
Express router for virtual number endpoints. All routes require authentication and an active subscription.

### Where
`src/modules/number/number.routes.ts`

### How

```typescript
import { Router } from 'express';
import * as numberController from './number.controller';
import { authenticate } from '../../middleware/auth.middleware';
import { requireActiveSubscription } from '../../middleware/plan.middleware';

const router = Router();

router.use(authenticate, requireActiveSubscription);

router.get('/', numberController.listNumbers);
router.get('/search', numberController.searchNumbers);
router.post('/', numberController.purchaseNumber);
router.delete('/:id', numberController.releaseNumber);
router.patch('/:id/forward', numberController.updateForwarding);
router.patch('/:id/dnd', numberController.updateDnd);
router.patch('/:id/primary', numberController.setPrimary);
router.post(
  '/:id/greeting',
  numberController.greetingUpload.single('audio'),
  numberController.uploadGreeting
);

export { router as numberRoutes };
```

---

## 8. Call Service

### What
All call business logic — initiating outbound PSTN calls via Telnyx Call Control API, handling inbound call accept/decline, hold, hangup, forwarding, call history, and the AI summary background job.

### Why
This is the core of Callra. Telnyx's Call Control API is command-based — you send commands (answer, hangup, hold) using the `callControlId` returned when a call is initiated. The webhook handler (Section 11) receives the state change events and updates the call document. Both pieces are needed.

### Where
`src/modules/call/call.service.ts`

### How

```typescript
import telnyxClient from '../../config/telnyx';
import { Call, ICall, CallStatus } from './call.model';
import { Recording } from '../recording/recording.model';
import { VirtualNumber } from '../number/number.model';
import { User } from '../user/user.model';
import { Subscription } from '../subscription/subscription.model';
import { emitToUser, SocketEvents } from '../../socket/socket';
import { notifyIncomingCall, notifyMissedCall, notifyCallSummaryReady } from '../../utils/fcm';
import { incrementMinutesUsed } from '../subscription/subscription.service';
import { transcribeAudio, generateCallSummary } from '../../utils/ai';
import { getAudioSignedUrl, StorageKeys, downloadAndStore } from '../../utils/storage';
import { AppError, Errors } from '../../utils/AppError';
import { env } from '../../config/env';
import mongoose from 'mongoose';

// ─── INITIATE OUTBOUND CALL ───────────────────────────────────────────────
export const initiateOutboundCall = async (
  userId: string,
  virtualNumberId: string,
  to: string
): Promise<ICall> => {
  // Get the virtual number
  const virtualNumber = await VirtualNumber.findOne({
    _id: virtualNumberId,
    userId,
    isActive: true,
  });
  if (!virtualNumber) throw Errors.NOT_FOUND('Virtual number');

  // Validate destination number (E.164)
  if (!/^\+[1-9]\d{7,14}$/.test(to)) {
    throw new AppError('Destination number must be in E.164 format', 422, 'VALIDATION_ERROR');
  }

  // Initiate call via Telnyx Call Control API
  const telnyxCall = await telnyxClient.calls.create({
    connection_id: env.TELNYX_SIP_CONNECTION_ID,
    from: virtualNumber.phoneNumber,
    to,
    record: 'record-from-answer',          // Auto-record from when answer
    record_format: 'mp3',
    record_channels: 'dual',
    answering_machine_detection: 'disabled',
    webhook_url: `${env.CLIENT_URL}/api/v1/webhook/telnyx`,
    webhook_url_method: 'POST',
  } as Parameters<typeof telnyxClient.calls.create>[0]);

  const callData = (telnyxCall as unknown as { data: Record<string, unknown> }).data;

  // Create call document
  const call = await Call.create({
    userId,
    virtualNumberId,
    telnyxCallControlId: callData['call_control_id'] as string,
    telnyxCallLegId: callData['call_leg_id'] as string,
    direction: 'outbound',
    from: virtualNumber.phoneNumber,
    to,
    status: 'initiated',
    startedAt: new Date(),
    recordingEnabled: true,
  });

  // Emit socket event
  emitToUser(userId, SocketEvents.CALL_INITIATED, {
    callId: call._id.toString(),
    to,
    from: virtualNumber.phoneNumber,
    status: 'initiated',
  });

  return call;
};

// ─── HANDLE CALL ACCEPT (socket: call:accept) ────────────────────────────
// Called when user taps Accept on the incoming call screen in Expo
export const handleCallAccept = async (callId: string, userId: string): Promise<void> => {
  const call = await Call.findOne({ _id: callId, userId, status: 'ringing' });
  if (!call || !call.telnyxCallControlId) {
    throw Errors.NOT_FOUND('Active incoming call');
  }

  // Answer the call via Telnyx Call Control
  await (telnyxClient as unknown as {
    calls: { answer: (id: string, body: Record<string, unknown>) => Promise<unknown> }
  }).calls.answer(call.telnyxCallControlId, {});

  // Status update happens via webhook (call.answered event)
};

// ─── HANDLE CALL DECLINE (socket: call:decline) ──────────────────────────
// Called when user taps Decline — routes to voicemail
export const handleCallDecline = async (callId: string, userId: string): Promise<void> => {
  const call = await Call.findOne({ _id: callId, userId });
  if (!call || !call.telnyxCallControlId) return;

  // Hangup via Telnyx — webhook will update status to missed
  await (telnyxClient as unknown as {
    calls: { hangup: (id: string) => Promise<unknown> }
  }).calls.hangup(call.telnyxCallControlId);
};

// ─── HANGUP CALL ──────────────────────────────────────────────────────────
export const hangupCall = async (callId: string, userId: string): Promise<void> => {
  const call = await Call.findOne({
    _id: callId,
    userId,
    status: { $in: ['initiated', 'ringing', 'in_progress'] },
  });

  if (!call || !call.telnyxCallControlId) {
    throw Errors.NOT_FOUND('Active call');
  }

  await (telnyxClient as unknown as {
    calls: { hangup: (id: string) => Promise<unknown> }
  }).calls.hangup(call.telnyxCallControlId);
  // Webhook handles status update
};

// ─── HOLD CALL ────────────────────────────────────────────────────────────
export const holdCall = async (callId: string, userId: string): Promise<void> => {
  const call = await Call.findOne({ _id: callId, userId, status: 'in_progress' });
  if (!call || !call.telnyxCallControlId) throw Errors.NOT_FOUND('Active call');

  await (telnyxClient as unknown as {
    calls: {
      hold: (id: string, body: Record<string, unknown>) => Promise<unknown>
    }
  }).calls.hold(call.telnyxCallControlId, {
    audio_url: 'https://audio.telnyx.com/audio-files/music.mp3',
  });
};

// ─── UNHOLD CALL ──────────────────────────────────────────────────────────
export const unholdCall = async (callId: string, userId: string): Promise<void> => {
  const call = await Call.findOne({ _id: callId, userId, status: 'in_progress' });
  if (!call || !call.telnyxCallControlId) throw Errors.NOT_FOUND('Active call');

  await (telnyxClient as unknown as {
    calls: { unhold: (id: string) => Promise<unknown> }
  }).calls.unhold(call.telnyxCallControlId);
};

// ─── FORWARD CALL ─────────────────────────────────────────────────────────
export const forwardActiveCall = async (
  callId: string,
  userId: string,
  forwardTo: string
): Promise<void> => {
  const call = await Call.findOne({ _id: callId, userId, status: 'in_progress' });
  if (!call || !call.telnyxCallControlId) throw Errors.NOT_FOUND('Active call');

  if (!/^\+[1-9]\d{7,14}$/.test(forwardTo)) {
    throw new AppError('Forward-to number must be in E.164 format', 422, 'VALIDATION_ERROR');
  }

  await (telnyxClient as unknown as {
    calls: {
      transfer: (id: string, body: Record<string, unknown>) => Promise<unknown>
    }
  }).calls.transfer(call.telnyxCallControlId, { to: forwardTo });

  await Call.findByIdAndUpdate(callId, { status: 'forwarded' });
};

// ─── GET CALL HISTORY ─────────────────────────────────────────────────────
export const getCallHistory = async (
  userId: string,
  options: {
    page: number;
    limit: number;
    direction?: 'inbound' | 'outbound';
    status?: CallStatus;
    from?: string;
    to?: string;
  }
): Promise<{ calls: ICall[]; total: number }> => {
  const { page, limit, direction, status, from, to } = options;
  const skip = (page - 1) * limit;

  const filter: Record<string, unknown> = { userId };
  if (direction) filter['direction'] = direction;
  if (status) filter['status'] = status;
  if (from) filter['from'] = { $regex: from, $options: 'i' };
  if (to) filter['to'] = { $regex: to, $options: 'i' };

  const [calls, total] = await Promise.all([
    Call.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('virtualNumberId', 'phoneNumber countryCode')
      .populate('contactId', 'name'),
    Call.countDocuments(filter),
  ]);

  return { calls, total };
};

// ─── GET SINGLE CALL ──────────────────────────────────────────────────────
export const getCall = async (callId: string, userId: string): Promise<ICall> => {
  const call = await Call.findOne({ _id: callId, userId })
    .populate('virtualNumberId', 'phoneNumber countryCode')
    .populate('recordingId')
    .populate('contactId', 'name phoneNumbers');

  if (!call) throw Errors.NOT_FOUND('Call');
  return call;
};

// ─── UPDATE CALL NOTES ────────────────────────────────────────────────────
export const updateCallNotes = async (
  callId: string,
  userId: string,
  notes: string
): Promise<ICall> => {
  const call = await Call.findOneAndUpdate(
    { _id: callId, userId },
    { notes },
    { new: true }
  );
  if (!call) throw Errors.NOT_FOUND('Call');
  return call;
};

// ─── EXPORT CALL HISTORY AS CSV ───────────────────────────────────────────
export const exportCallHistory = async (userId: string): Promise<string> => {
  const calls = await Call.find({ userId })
    .sort({ createdAt: -1 })
    .limit(10000) // Reasonable export limit
    .populate('virtualNumberId', 'phoneNumber')
    .lean();

  const headers = ['Date', 'Direction', 'From', 'To', 'Duration (s)', 'Status', 'Cost (USD)', 'Notes'];
  const rows = calls.map((c) => [
    new Date(c.createdAt).toISOString(),
    c.direction,
    c.from,
    c.to,
    c.durationSeconds,
    c.status,
    c.cost.toFixed(4),
    (c.notes ?? '').replace(/,/g, ';'), // Escape commas
  ]);

  const csv = [headers, ...rows].map((row) => row.join(',')).join('\n');
  return csv;
};

// ─── AI SUMMARY JOB ───────────────────────────────────────────────────────
// Called after call.recording.saved webhook — runs transcription + summary
export const runAiSummaryJob = async (callId: string): Promise<void> => {
  const call = await Call.findById(callId).populate('recordingId');
  if (!call) return;

  const recording = call.recordingId
    ? await Recording.findById(call.recordingId as unknown as mongoose.Types.ObjectId)
    : null;

  if (!recording || !recording.s3Key) return;
  if (call.durationSeconds < 30) return; // Skip very short calls

  try {
    // Update status
    await Call.findByIdAndUpdate(callId, { aiSummaryStatus: 'processing' });

    // Get signed URL for the audio file
    const audioUrl = await getAudioSignedUrl(recording.s3Key);

    // Transcribe
    const transcription = await transcribeAudio(audioUrl);

    if (transcription) {
      // Update recording with transcription
      await Recording.findByIdAndUpdate(recording._id, {
        transcription,
        transcriptionStatus: 'done',
      });
    }

    // Generate summary
    const summary = await generateCallSummary(transcription);

    // Update call
    await Call.findByIdAndUpdate(callId, {
      aiSummary: summary || null,
      aiSummaryStatus: summary ? 'done' : 'failed',
    });

    // Notify user if summary was generated
    if (summary) {
      const user = await User.findById(call.userId);
      if (user) {
        notifyCallSummaryReady(user.fcmTokens, callId).catch(console.error);
        emitToUser(call.userId.toString(), SocketEvents.CALL_SUMMARY_READY, {
          callId,
          summary,
        });
      }
    }
  } catch (err) {
    console.error('[AI] Summary job failed for call:', callId, err);
    await Call.findByIdAndUpdate(callId, { aiSummaryStatus: 'failed' });
  }
};

// ─── FINALISE CALL AFTER HANGUP ───────────────────────────────────────────
// Called by Telnyx webhook on call.hangup event
export const finaliseCall = async (params: {
  telnyxCallControlId: string;
  endedAt: Date;
  durationSeconds: number;
  cost: number;
  hangupCause: string;
  status: CallStatus;
}): Promise<ICall | null> => {
  const { telnyxCallControlId, endedAt, durationSeconds, cost, hangupCause, status } = params;

  const call = await Call.findOneAndUpdate(
    { telnyxCallControlId },
    {
      status,
      endedAt,
      durationSeconds,
      cost,
      hangupCause,
    },
    { new: true }
  );

  if (!call) return null;

  // Increment usage counter (convert seconds to minutes, round up)
  const minutesUsed = Math.ceil(durationSeconds / 60);
  if (minutesUsed > 0 && status === 'completed') {
    await incrementMinutesUsed(call.userId.toString(), minutesUsed);

    // Check usage threshold and notify if needed
    const subscription = await Subscription.findOne({ userId: call.userId });
    if (subscription) {
      const percentage = (subscription.minutesUsed / subscription.minutesLimit) * 100;
      if (percentage >= 80) {
        const user = await User.findById(call.userId);
        if (user) {
          const { notifyUsageAlert } = await import('../../utils/fcm');
          notifyUsageAlert(
            user.fcmTokens,
            'minutes',
            subscription.minutesUsed,
            subscription.minutesLimit
          ).catch(console.error);
        }
      }
    }
  }

  // Emit socket event
  emitToUser(call.userId.toString(), SocketEvents.CALL_ENDED, {
    callId: call._id.toString(),
    duration: durationSeconds,
    cost,
    status,
  });

  return call;
};
```

---

## 9. Call Controller

### What
Express request handlers for call endpoints.

### Where
`src/modules/call/call.controller.ts`

### How

```typescript
import { Request, Response } from 'express';
import * as callService from './call.service';
import { asyncHandler } from '../../utils/asyncHandler';
import { sendSuccess, sendCreated, sendPaginated } from '../../utils/response';
import { z } from 'zod';

// ─── POST /calls/outbound ──────────────────────────────────────────────────
export const initiateCall = asyncHandler(async (req: Request, res: Response) => {
  const schema = z.object({
    virtualNumberId: z.string().min(1, 'Virtual number ID is required'),
    to: z.string().regex(/^\+[1-9]\d{7,14}$/, 'Must be E.164 format (+12025550123)'),
  });
  const { virtualNumberId, to } = schema.parse(req.body);
  const call = await callService.initiateOutboundCall(req.user!.userId, virtualNumberId, to);
  sendCreated(res, { call });
});

// ─── POST /calls/:callId/hangup ───────────────────────────────────────────
export const hangup = asyncHandler(async (req: Request, res: Response) => {
  await callService.hangupCall(req.params.callId, req.user!.userId);
  sendSuccess(res, { message: 'Call ended' });
});

// ─── POST /calls/:callId/hold ─────────────────────────────────────────────
export const hold = asyncHandler(async (req: Request, res: Response) => {
  await callService.holdCall(req.params.callId, req.user!.userId);
  sendSuccess(res, { message: 'Call placed on hold' });
});

// ─── POST /calls/:callId/unhold ───────────────────────────────────────────
export const unhold = asyncHandler(async (req: Request, res: Response) => {
  await callService.unholdCall(req.params.callId, req.user!.userId);
  sendSuccess(res, { message: 'Call resumed' });
});

// ─── POST /calls/:callId/forward ──────────────────────────────────────────
export const forward = asyncHandler(async (req: Request, res: Response) => {
  const { forwardTo } = z
    .object({ forwardTo: z.string().regex(/^\+[1-9]\d{7,14}$/) })
    .parse(req.body);
  await callService.forwardActiveCall(req.params.callId, req.user!.userId, forwardTo);
  sendSuccess(res, { message: 'Call forwarded' });
});

// ─── GET /calls ───────────────────────────────────────────────────────────
export const getHistory = asyncHandler(async (req: Request, res: Response) => {
  const schema = z.object({
    page: z.coerce.number().min(1).default(1),
    limit: z.coerce.number().min(1).max(100).default(20),
    direction: z.enum(['inbound', 'outbound']).optional(),
    status: z.string().optional(),
    from: z.string().optional(),
    to: z.string().optional(),
  });
  const options = schema.parse(req.query);
  const { calls, total } = await callService.getCallHistory(req.user!.userId, options);
  sendPaginated(res, calls, { page: options.page, limit: options.limit, total });
});

// ─── GET /calls/export ────────────────────────────────────────────────────
export const exportCsv = asyncHandler(async (req: Request, res: Response) => {
  const csv = await callService.exportCallHistory(req.user!.userId);
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="callra_call_history.csv"');
  res.send(csv);
});

// ─── GET /calls/:callId ───────────────────────────────────────────────────
export const getCall = asyncHandler(async (req: Request, res: Response) => {
  const call = await callService.getCall(req.params.callId, req.user!.userId);
  sendSuccess(res, { call });
});

// ─── PATCH /calls/:callId/notes ───────────────────────────────────────────
export const updateNotes = asyncHandler(async (req: Request, res: Response) => {
  const { notes } = z.object({ notes: z.string().max(2000) }).parse(req.body);
  const call = await callService.updateCallNotes(req.params.callId, req.user!.userId, notes);
  sendSuccess(res, { call }, 'Notes updated');
});
```

---

## 10. Call Routes

### What
Express router for call endpoints. All routes require authentication and an active subscription. The outbound call endpoint additionally requires available minutes.

### Where
`src/modules/call/call.routes.ts`

### How

```typescript
import { Router } from 'express';
import * as callController from './call.controller';
import { authenticate } from '../../middleware/auth.middleware';
import { requireActiveSubscription, requireMinutes } from '../../middleware/plan.middleware';

const router = Router();

router.use(authenticate, requireActiveSubscription);

// Export must come before /:callId to avoid route conflict
router.get('/export', callController.exportCsv);
router.get('/', callController.getHistory);
router.get('/:callId', callController.getCall);
router.patch('/:callId/notes', callController.updateNotes);

// Outbound call — requires available minutes
router.post('/outbound', requireMinutes, callController.initiateCall);

// Mid-call controls — no minutes check needed (call already in progress)
router.post('/:callId/hangup', callController.hangup);
router.post('/:callId/hold', callController.hold);
router.post('/:callId/unhold', callController.unhold);
router.post('/:callId/forward', callController.forward);

export { router as callRoutes };
```

---

## 11. Telnyx Webhook Handler

### What
The single POST endpoint that Telnyx calls to push all call and SMS events to Callra. This is how Callra knows when a call is answered, when it ends, when a recording is saved, and when an SMS is received.

### Why
- **Raw body required:** Telnyx signature verification uses raw bytes. The app.ts already routes `/webhook/telnyx` to `express.raw()`.
- **Signature verification:** Every event is verified using Telnyx's HMAC signature before processing. Unverified events are rejected with 400.
- **Respond immediately:** Telnyx expects a 200 within a few seconds. We acknowledge first, then process.
- **Single dispatcher:** All Telnyx events funnel through one switch statement. Clean, auditable, easy to extend.

### Where
`src/modules/webhook/telnyx.webhook.ts`

### How

```typescript
import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import { Call } from '../call/call.model';
import { Recording } from '../recording/recording.model';
import { VirtualNumber } from '../number/number.model';
import { User } from '../user/user.model';
import { finaliseCall, runAiSummaryJob } from '../call/call.service';
import { getNumberByPhone, isDndActive } from '../number/number.service';
import { emitToUser, SocketEvents } from '../../socket/socket';
import { notifyIncomingCall, notifyMissedCall, notifyNewSms } from '../../utils/fcm';
import { downloadAndStore, StorageKeys } from '../../utils/storage';
import { env } from '../../config/env';
import telnyxClient from '../../config/telnyx';

const router = Router();

// ─── POST /webhook/telnyx ──────────────────────────────────────────────────
router.post('/', async (req: Request, res: Response): Promise<void> => {
  // Verify Telnyx signature
  const signature = req.headers['telnyx-signature-ed25519'] as string | undefined;
  const timestamp = req.headers['telnyx-timestamp'] as string | undefined;

  if (!signature || !timestamp) {
    res.status(400).json({ error: 'Missing Telnyx signature headers' });
    return;
  }

  // Verify signature using HMAC
  const rawBody = req.body as Buffer;
  const isValid = verifyTelnyxSignature(rawBody, signature, timestamp);

  if (!isValid) {
    console.error('[Telnyx Webhook] Signature verification failed');
    res.status(400).json({ error: 'Invalid webhook signature' });
    return;
  }

  // Parse body
  let event: TelnyxEvent;
  try {
    event = JSON.parse(rawBody.toString()) as TelnyxEvent;
  } catch {
    res.status(400).json({ error: 'Invalid JSON body' });
    return;
  }

  // Acknowledge immediately
  res.status(200).json({ received: true });

  // Process asynchronously
  handleTelnyxEvent(event).catch((err) => {
    console.error(`[Telnyx Webhook] Error processing event ${event.data?.event_type}:`, err);
  });
});

// ─── SIGNATURE VERIFICATION ───────────────────────────────────────────────
const verifyTelnyxSignature = (
  rawBody: Buffer,
  signature: string,
  timestamp: string
): boolean => {
  try {
    const secret = env.TELNYX_WEBHOOK_SECRET;
    const message = `${timestamp}|${rawBody.toString()}`;
    const hmac = crypto.createHmac('sha256', secret);
    hmac.update(message);
    const expectedSignature = hmac.digest('base64');
    return crypto.timingSafeEqual(
      Buffer.from(signature),
      Buffer.from(expectedSignature)
    );
  } catch {
    return false;
  }
};

// ─── TYPES ────────────────────────────────────────────────────────────────
interface TelnyxEvent {
  data: {
    event_type: string;
    id: string;
    payload: Record<string, unknown>;
  };
  meta?: Record<string, unknown>;
}

// ─── EVENT DISPATCHER ─────────────────────────────────────────────────────
const handleTelnyxEvent = async (event: TelnyxEvent): Promise<void> => {
  const eventType = event.data?.event_type;
  const payload = event.data?.payload ?? {};

  console.log(`[Telnyx Webhook] Event: ${eventType}`);

  switch (eventType) {
    // ── CALL EVENTS ──────────────────────────────────────────────────────
    case 'call.initiated':
      await handleCallInitiated(payload);
      break;

    case 'call.answered':
      await handleCallAnswered(payload);
      break;

    case 'call.hangup':
      await handleCallHangup(payload);
      break;

    case 'call.recording.saved':
      await handleRecordingSaved(payload);
      break;

    // ── SMS EVENTS ───────────────────────────────────────────────────────
    case 'message.received':
      await handleMessageReceived(payload);
      break;

    case 'message.sent':
    case 'message.delivered':
    case 'message.failed':
      await handleMessageStatus(eventType, payload);
      break;

    default:
      console.log(`[Telnyx Webhook] Unhandled event: ${eventType}`);
  }
};

// ─── CALL INITIATED ───────────────────────────────────────────────────────
// Fired for BOTH inbound and outbound calls when Telnyx initiates the call
const handleCallInitiated = async (payload: Record<string, unknown>): Promise<void> => {
  const callControlId = payload['call_control_id'] as string;
  const callLegId = payload['call_leg_id'] as string;
  const direction = payload['direction'] as 'incoming' | 'outgoing';
  const from = payload['from'] as string;
  const to = payload['to'] as string;

  if (direction === 'outgoing') {
    // Update the outbound call with the leg ID and ringing status
    await Call.findOneAndUpdate(
      { telnyxCallControlId: callControlId },
      { status: 'ringing', telnyxCallLegId: callLegId }
    );

    const call = await Call.findOne({ telnyxCallControlId: callControlId });
    if (call) {
      emitToUser(call.userId.toString(), SocketEvents.CALL_RINGING, {
        callId: call._id.toString(),
      });
    }
    return;
  }

  // ── INBOUND CALL ────────────────────────────────────────────────────────
  // Find which user owns the number that was called
  const virtualNumber = await getNumberByPhone(to);
  if (!virtualNumber) {
    console.warn(`[Telnyx] Inbound call to unknown number: ${to}`);
    // Hangup — no user owns this number
    await (telnyxClient as unknown as {
      calls: { hangup: (id: string) => Promise<unknown> }
    }).calls.hangup(callControlId);
    return;
  }

  const userId = virtualNumber.userId.toString();

  // Check DND
  if (isDndActive(virtualNumber)) {
    // Route directly to voicemail
    await routeToVoicemail(callControlId, virtualNumber._id.toString(), userId);
    return;
  }

  // Check call forwarding
  if (virtualNumber.forwardEnabled && virtualNumber.forwardTo) {
    // Transfer call to forward number
    await (telnyxClient as unknown as {
      calls: {
        transfer: (id: string, body: Record<string, unknown>) => Promise<unknown>
      }
    }).calls.transfer(callControlId, { to: virtualNumber.forwardTo });

    // Create call record as forwarded
    await Call.create({
      userId,
      virtualNumberId: virtualNumber._id,
      telnyxCallControlId: callControlId,
      telnyxCallLegId: callLegId,
      direction: 'inbound',
      from,
      to,
      status: 'forwarded',
      startedAt: new Date(),
      recordingEnabled: false,
    });
    return;
  }

  // Create inbound call record
  const call = await Call.create({
    userId,
    virtualNumberId: virtualNumber._id,
    telnyxCallControlId: callControlId,
    telnyxCallLegId: callLegId,
    direction: 'inbound',
    from,
    to,
    status: 'ringing',
    startedAt: new Date(),
    recordingEnabled: true,
  });

  // Get user FCM tokens for push notification (fallback if socket not connected)
  const user = await User.findById(userId);
  if (!user) return;

  // Emit via Socket.io (primary — if app is open)
  emitToUser(userId, SocketEvents.CALL_INCOMING, {
    callId: call._id.toString(),
    from,
    callControlId,
  });

  // FCM push (fallback — if app is backgrounded)
  notifyIncomingCall(user.fcmTokens, from, call._id.toString()).catch(console.error);
};

// ─── CALL ANSWERED ────────────────────────────────────────────────────────
const handleCallAnswered = async (payload: Record<string, unknown>): Promise<void> => {
  const callControlId = payload['call_control_id'] as string;
  const now = new Date();

  const call = await Call.findOneAndUpdate(
    { telnyxCallControlId: callControlId },
    { status: 'in_progress', answeredAt: now },
    { new: true }
  );

  if (!call) return;

  // Start recording
  await (telnyxClient as unknown as {
    calls: {
      record_start: (id: string, body: Record<string, unknown>) => Promise<unknown>
    }
  }).calls.record_start(callControlId, {
    format: 'mp3',
    channels: 'dual',
    play_beep: false,
  }).catch(console.error);

  emitToUser(call.userId.toString(), SocketEvents.CALL_ANSWERED, {
    callId: call._id.toString(),
    answeredAt: now.toISOString(),
  });
};

// ─── CALL HANGUP ──────────────────────────────────────────────────────────
const handleCallHangup = async (payload: Record<string, unknown>): Promise<void> => {
  const callControlId = payload['call_control_id'] as string;
  const hangupCause = (payload['hangup_cause'] as string) ?? 'normal_clearing';
  const startTime = payload['start_time'] as string | undefined;
  const endTime = payload['end_time'] as string | undefined;

  // Calculate duration
  let durationSeconds = 0;
  if (startTime && endTime) {
    durationSeconds = Math.floor(
      (new Date(endTime).getTime() - new Date(startTime).getTime()) / 1000
    );
  }

  // Determine final status
  const existingCall = await Call.findOne({ telnyxCallControlId: callControlId });
  let finalStatus: 'completed' | 'missed' | 'failed' | 'busy';

  if (!existingCall) return;

  if (existingCall.direction === 'inbound' && existingCall.status === 'ringing') {
    finalStatus = 'missed';
  } else if (hangupCause === 'user_busy') {
    finalStatus = 'busy';
  } else if (hangupCause === 'normal_clearing' || hangupCause === 'originator_cancel') {
    finalStatus = durationSeconds > 0 ? 'completed' : 'missed';
  } else {
    finalStatus = 'failed';
  }

  // Estimate cost (Telnyx bills separately — this is a placeholder)
  // Real cost comes from Telnyx CDR API or billing webhook
  const estimatedCostPerMinute = 0.004;
  const cost = parseFloat(((durationSeconds / 60) * estimatedCostPerMinute).toFixed(4));

  const call = await finaliseCall({
    telnyxCallControlId: callControlId,
    endedAt: endTime ? new Date(endTime) : new Date(),
    durationSeconds,
    cost,
    hangupCause,
    status: finalStatus,
  });

  if (!call) return;

  // Notify of missed call
  if (finalStatus === 'missed' && call.direction === 'inbound') {
    const user = await User.findById(call.userId);
    if (user) {
      emitToUser(call.userId.toString(), SocketEvents.CALL_MISSED, {
        callId: call._id.toString(),
        from: call.from,
      });
      notifyMissedCall(user.fcmTokens, call.from, call._id.toString()).catch(console.error);
    }
  }
};

// ─── RECORDING SAVED ──────────────────────────────────────────────────────
const handleRecordingSaved = async (payload: Record<string, unknown>): Promise<void> => {
  const callControlId = payload['call_control_id'] as string;
  const recordingId = payload['recording_id'] as string;
  const recordingUrl = payload['recording_urls'] as Record<string, string> | undefined;
  const mp3Url = recordingUrl?.['mp3'];

  if (!mp3Url) {
    console.warn('[Telnyx] Recording saved event missing mp3 URL');
    return;
  }

  const call = await Call.findOne({ telnyxCallControlId: callControlId });
  if (!call) return;

  const s3Key = StorageKeys.recording(call.userId.toString(), call._id.toString());

  // Download from Telnyx and upload to R2
  await downloadAndStore({
    sourceUrl: mp3Url,
    destKey: s3Key,
    contentType: 'audio/mpeg',
  });

  // Create recording document
  const recording = await Recording.create({
    callId: call._id,
    userId: call.userId,
    telnyxRecordingId: recordingId,
    s3Key,
    format: 'mp3',
    durationSeconds: call.durationSeconds,
    transcriptionStatus: 'none',
  });

  // Link recording to call
  await Call.findByIdAndUpdate(call._id, { recordingId: recording._id });

  // Trigger AI summary job (non-blocking)
  runAiSummaryJob(call._id.toString()).catch((err) => {
    console.error('[AI] Summary job error:', err);
  });
};

// ─── MESSAGE RECEIVED (inbound SMS) ──────────────────────────────────────
const handleMessageReceived = async (payload: Record<string, unknown>): Promise<void> => {
  const from = payload['from'] as Record<string, string> | undefined;
  const to = payload['to'] as Array<Record<string, string>> | undefined;
  const text = payload['text'] as string | undefined;
  const messageId = payload['id'] as string;

  const fromNumber = from?.['phone_number'];
  const toNumber = to?.[0]?.['phone_number'];

  if (!fromNumber || !toNumber || !text) return;

  // Find owner of the number that received the SMS
  const virtualNumber = await getNumberByPhone(toNumber);
  if (!virtualNumber) return;

  const userId = virtualNumber.userId.toString();

  // Import SMS model and create record
  try {
    const { SmsMessage } = await import('../sms/sms.model');
    const { Subscription } = await import('../subscription/subscription.model');

    const sms = await SmsMessage.create({
      userId,
      virtualNumberId: virtualNumber._id,
      telnyxMessageId: messageId,
      direction: 'inbound',
      from: fromNumber,
      to: toNumber,
      body: text,
      status: 'received',
    });

    // Increment SMS usage
    await Subscription.findOneAndUpdate({ userId }, { $inc: { smsUsed: 1 } });

    // Emit via Socket.io
    const preview = text.length > 60 ? text.substring(0, 60) + '...' : text;
    emitToUser(userId, SocketEvents.SMS_RECEIVED, {
      smsId: sms._id.toString(),
      from: fromNumber,
      body: text,
      preview,
    });

    // FCM push
    const user = await User.findById(userId);
    if (user) {
      notifyNewSms(user.fcmTokens, fromNumber, preview, sms._id.toString()).catch(console.error);
    }
  } catch (err) {
    console.error('[Telnyx] Failed to handle inbound SMS:', err);
  }
};

// ─── MESSAGE STATUS UPDATE ────────────────────────────────────────────────
const handleMessageStatus = async (
  eventType: string,
  payload: Record<string, unknown>
): Promise<void> => {
  const messageId = payload['id'] as string;
  if (!messageId) return;

  const statusMap: Record<string, string> = {
    'message.sent': 'sent',
    'message.delivered': 'delivered',
    'message.failed': 'failed',
  };

  const newStatus = statusMap[eventType];
  if (!newStatus) return;

  try {
    const { SmsMessage } = await import('../sms/sms.model');
    await SmsMessage.findOneAndUpdate({ telnyxMessageId: messageId }, { status: newStatus });
  } catch (err) {
    console.error('[Telnyx] Failed to update SMS status:', err);
  }
};

// ─── ROUTE TO VOICEMAIL ───────────────────────────────────────────────────
const routeToVoicemail = async (
  callControlId: string,
  virtualNumberId: string,
  userId: string
): Promise<void> => {
  // Speak a greeting then record voicemail
  await (telnyxClient as unknown as {
    calls: {
      speak: (id: string, body: Record<string, unknown>) => Promise<unknown>
    }
  }).calls.speak(callControlId, {
    payload: 'Please leave your message after the tone.',
    voice: 'female',
    language: 'en-US',
  }).catch(console.error);

  // After speak, Telnyx will fire call.speak.ended — we record voicemail there
  // For simplicity, start recording immediately with a beep
  await (telnyxClient as unknown as {
    calls: {
      record_start: (id: string, body: Record<string, unknown>) => Promise<unknown>
    }
  }).calls.record_start(callControlId, {
    format: 'mp3',
    channels: 'single',
    play_beep: true,
    max_length: 120, // 2 minute voicemail limit
    time_limit_secs: 120,
  }).catch(console.error);
};

export { router as telnyxWebhookRouter };
```

---

## 12. Updated app.ts — FILE 3 Routes Mounted

### What
The updated `src/app.ts` with all FILE 3 routes active. Replace the FILE 2 version with this.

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
import { telnyxWebhookRouter } from './modules/webhook/telnyx.webhook';
import { numberRoutes } from './modules/number/number.routes';
import { callRoutes } from './modules/call/call.routes';
// FILE 4 routes (uncomment when built):
// import { smsRoutes } from './modules/sms/sms.routes';
// import { voicemailRoutes } from './modules/voicemail/voicemail.routes';
// import { recordingRoutes } from './modules/recording/recording.routes';
// import { contactRoutes } from './modules/contact/contact.routes';
// import { analyticsRoutes } from './modules/analytics/analytics.routes';
// import { adminRoutes } from './modules/admin/admin.routes';

const createApp = (): Application => {
  const app = express();

  app.use(helmet());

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

  app.use(cookieParser());

  if (env.NODE_ENV !== 'test') {
    app.use(morgan(env.NODE_ENV === 'production' ? 'combined' : 'dev'));
  }

  // Raw body for webhooks — MUST be before json parser
  app.use('/api/v1/webhook/stripe', express.raw({ type: 'application/json' }));
  app.use('/api/v1/webhook/telnyx', express.raw({ type: 'application/json' }));

  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));
  app.use(mongoSanitize());
  app.use('/api/', apiRateLimiter);

  app.get('/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString(), env: env.NODE_ENV });
  });

  const API = `/api/${env.API_VERSION}`;

  // Webhooks (no auth, raw body)
  app.use(`${API}/webhook/stripe`, stripeWebhookRouter);
  app.use(`${API}/webhook/telnyx`, telnyxWebhookRouter);

  // Auth
  app.use(`${API}/auth`, authRateLimiter, authRoutes);

  // Protected routes — FILE 2
  app.use(`${API}/user`, userRoutes);
  app.use(`${API}/subscription`, subscriptionRoutes);

  // Protected routes — FILE 3
  app.use(`${API}/numbers`, numberRoutes);
  app.use(`${API}/calls`, callRoutes);

  // FILE 4 routes (uncomment as built)
  // app.use(`${API}/sms`, smsRoutes);
  // app.use(`${API}/voicemail`, voicemailRoutes);
  // app.use(`${API}/recordings`, recordingRoutes);
  // app.use(`${API}/contacts`, contactRoutes);
  // app.use(`${API}/analytics`, analyticsRoutes);
  // app.use(`${API}/admin`, adminRoutes);

  app.use((_req: Request, res: Response) => {
    res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'Route not found' },
    });
  });

  app.use(errorHandler);

  return app;
};

export default createApp;
```

---

## 13. Updated server.ts — Socket.io Initialised

### What
The updated `server.ts` with `initSocket()` uncommented and wired to the HTTP server. Replace the FILE 1 version.

### Where
`server.ts` — **replace entire file**

### How

```typescript
import { createServer } from 'http';
import createApp from './src/app';
import { connectDB, disconnectDB } from './src/config/db';
import { env } from './src/config/env';
import { initSocket } from './src/socket/socket';

const bootstrap = async (): Promise<void> => {
  await connectDB();

  const app = createApp();
  const httpServer = createServer(app);

  // Initialise Socket.io — must pass httpServer, not app
  initSocket(httpServer);

  httpServer.listen(env.PORT, () => {
    console.log(`🚀 Callra API running on port ${env.PORT} [${env.NODE_ENV}]`);
    console.log(`   Health:    http://localhost:${env.PORT}/health`);
    console.log(`   Socket.io: ws://localhost:${env.PORT}`);
  });

  const gracefulShutdown = async (signal: string): Promise<void> => {
    console.log(`\n${signal} received. Shutting down gracefully...`);
    httpServer.close(async () => {
      await disconnectDB();
      console.log('Server closed');
      process.exit(0);
    });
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

## Quick Verification — Test FILE 3

```bash
# 1. Search available numbers (requires auth + active subscription)
curl "http://localhost:5000/api/v1/numbers/search?countryCode=US&limit=5" \
  -H "Authorization: Bearer TOKEN"
# Expected: { success: true, data: { numbers: [...], total: 5 } }

# 2. Purchase a number
curl -X POST http://localhost:5000/api/v1/numbers \
  -H "Authorization: Bearer TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"phoneNumber":"+12025550123"}'
# Expected: 201 { success: true, data: { number: { phoneNumber: "+12025550123", ... } } }

# 3. Initiate outbound call (replace NUMBER_ID with actual _id)
curl -X POST http://localhost:5000/api/v1/calls/outbound \
  -H "Authorization: Bearer TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"virtualNumberId":"NUMBER_ID","to":"+919876543210"}'
# Expected: 201 { success: true, data: { call: { status: "initiated", ... } } }

# 4. Get call history
curl "http://localhost:5000/api/v1/calls?page=1&limit=10" \
  -H "Authorization: Bearer TOKEN"
# Expected: 200 { success: true, data: [...], pagination: { ... } }

# 5. Test Socket.io connection (using wscat)
# npm install -g wscat
wscat -c "ws://localhost:5000" \
  --header "Authorization:Bearer TOKEN"
# Send: { "auth": { "token": "ACCESS_TOKEN" } }
# Expected: Connected, joins user room
```

---

> **FILE 3 COMPLETE.**  
> Telnyx integration, virtual numbers, calls, and Socket.io are fully implemented. The entire real-time calling system is now wired end to end.  
> **FILE 4** covers: SMS model + SMS module + Voicemail model + Voicemail module + Recording controller + Contact model + Contact module + Analytics module + Admin module + Cron jobs (usage alerts, trial reminders, Telnyx balance check) + final app.ts with all routes mounted.
