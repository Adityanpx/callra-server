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
