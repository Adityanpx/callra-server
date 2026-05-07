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
