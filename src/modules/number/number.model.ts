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
