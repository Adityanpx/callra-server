import mongoose, { Document, Schema, Model } from 'mongoose';

export interface IPhoneEntry {
  number: string;   // E.164
  label: string;    // 'mobile', 'work', 'home'
}

export interface IContact extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  name: string;
  phoneNumbers: IPhoneEntry[];
  email?: string;
  notes?: string;
  isFavorite: boolean;
  tags: string[];
  createdAt: Date;
  updatedAt: Date;
}

const PhoneEntrySchema = new Schema<IPhoneEntry>(
  {
    number: { type: String, required: true },
    label: { type: String, default: 'mobile' },
  },
  { _id: false }
);

const ContactSchema = new Schema<IContact>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    name: {
      type: String,
      required: [true, 'Contact name is required'],
      trim: true,
      maxlength: 100,
    },
    phoneNumbers: {
      type: [PhoneEntrySchema],
      default: [],
      validate: {
        validator: (v: IPhoneEntry[]) => v.length <= 5,
        message: 'Maximum 5 phone numbers per contact',
      },
    },
    email: { type: String, default: null, lowercase: true },
    notes: { type: String, default: null, maxlength: 500 },
    isFavorite: { type: Boolean, default: false },
    tags: { type: [String], default: [] },
  },
  { timestamps: true }
);

// ─── Indexes ───────────────────────────────────────────────────────────────
ContactSchema.index({ userId: 1, name: 1 });
ContactSchema.index({ userId: 1, isFavorite: 1 });
ContactSchema.index({ userId: 1, 'phoneNumbers.number': 1 });

export const Contact: Model<IContact> = mongoose.model<IContact>('Contact', ContactSchema);
