import mongoose, { Document, Schema, Model } from 'mongoose';

export type SmsStatus = 'queued' | 'sent' | 'delivered' | 'failed' | 'received';
export type SmsDirection = 'inbound' | 'outbound';

export interface ISmsTemplate {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  name: string;
  body: string;
  createdAt: Date;
}

export interface ISmsMessage extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  virtualNumberId: mongoose.Types.ObjectId;
  telnyxMessageId?: string;
  direction: SmsDirection;
  from: string;
  to: string;
  body: string;
  status: SmsStatus;
  segmentCount: number;
  cost: number;
  contactId?: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const SmsMessageSchema = new Schema<ISmsMessage>(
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
    telnyxMessageId: {
      type: String,
      default: null,
    },
    direction: {
      type: String,
      enum: ['inbound', 'outbound'],
      required: true,
    },
    from: { type: String, required: true },
    to: { type: String, required: true },
    body: { type: String, required: true, maxlength: 1600 },
    status: {
      type: String,
      enum: ['queued', 'sent', 'delivered', 'failed', 'received'],
      default: 'queued',
    },
    segmentCount: { type: Number, default: 1 },
    cost: { type: Number, default: 0 },
    contactId: {
      type: Schema.Types.ObjectId,
      ref: 'Contact',
      default: null,
    },
  },
  { timestamps: true }
);

// ─── SMS Template Schema ───────────────────────────────────────────────────
const SmsTemplateSchema = new Schema<ISmsTemplate>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    name: { type: String, required: true, maxlength: 100 },
    body: { type: String, required: true, maxlength: 1600 },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

// ─── Indexes ───────────────────────────────────────────────────────────────
SmsMessageSchema.index({ userId: 1, createdAt: -1 });
SmsMessageSchema.index({ telnyxMessageId: 1 }, { sparse: true });
SmsMessageSchema.index({ userId: 1, from: 1 });
SmsMessageSchema.index({ userId: 1, to: 1 });
SmsTemplateSchema.index({ userId: 1 });

export const SmsMessage: Model<ISmsMessage> = mongoose.model<ISmsMessage>(
  'SmsMessage',
  SmsMessageSchema
);

export const SmsTemplate: Model<ISmsTemplate> = mongoose.model<ISmsTemplate>(
  'SmsTemplate',
  SmsTemplateSchema
);
