import mongoose, { Schema, type Document } from 'mongoose';
import { ulid } from 'ulid';
import type { CurrencyCode, UserProfile } from '@finmanager/shared';

export interface UserDocument extends Document<string> {
  _id: string;
  email: string;
  passwordHash: string | null;
  name: string;
  avatarUrl: string | null;
  googleId: string | null;
  defaultCurrency: CurrencyCode;
  categoriesSeeded: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<UserDocument>(
  {
    _id: {
      type: String,
      default: () => ulid(),
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    passwordHash: {
      type: String,
      default: null,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    avatarUrl: {
      type: String,
      default: null,
    },
    googleId: {
      type: String,
    },
    defaultCurrency: {
      type: String,
      enum: ['INR', 'USD', 'EUR', 'GBP'],
      default: 'INR',
      required: true,
    },
    categoriesSeeded: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  },
);

userSchema.index(
  { googleId: 1 },
  {
    unique: true,
    partialFilterExpression: { googleId: { $type: 'string' } },
  },
);

export const UserModel = mongoose.model<UserDocument>('User', userSchema);

export function toUserProfile(user: UserDocument): UserProfile {
  return {
    id: user._id,
    email: user.email,
    name: user.name,
    avatarUrl: user.avatarUrl ?? null,
    defaultCurrency: user.defaultCurrency,
    hasPassword: Boolean(user.passwordHash),
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}
