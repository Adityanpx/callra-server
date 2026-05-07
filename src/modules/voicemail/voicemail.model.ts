import mongoose, { Document, Schema, Model } from 'mongoose';

export type VoicemailTranscriptionStatus = 'pending' | 'done' | 'failed';

export interface IVoicemail extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  virtualNumberId: mongoose.Types.ObjectId;
  callId?: mongoose.Types.ObjectId;
  from: string;
  s3Key: string;
  durationSeconds: number;
  transcription?: string;
  transcriptionStatus: VoicemailTranscriptionStatus;
  isRead: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const VoicemailSchema = new Schema<IVoicemail>(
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
    callId: {
      type: Schema.Types.ObjectId,
      ref: 'Call',
      default: null,
    },
    from: { type: String, required: true },
    s3Key: { type: String, required: true },
    durationSeconds: { type: Number, default: 0 },
    transcription: { type: String, default: null },
    transcriptionStatus: {
      type: String,
      enum: ['pending', 'done', 'failed'],
      default: 'pending',
    },
    isRead: { type: Boolean, default: false },
  },
  { timestamps: true }
);

// ─── Indexes ───────────────────────────────────────────────────────────────
VoicemailSchema.index({ userId: 1, createdAt: -1 });
VoicemailSchema.index({ userId: 1, isRead: 1 });
VoicemailSchema.index({ callId: 1 }, { sparse: true });

export const Voicemail: Model<IVoicemail> = mongoose.model<IVoicemail>(
  'Voicemail',
  VoicemailSchema
);
