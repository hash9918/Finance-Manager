import mongoose, { Schema, type Document } from 'mongoose';
import { ulid } from 'ulid';
import type {
  CurrencyCode,
  PaymentMode,
  RecurringFrequency,
  RecurringRule,
  TransactionType,
} from '@finmanager/shared';

export interface RecurringRuleDocument extends Document<string> {
  _id: string;
  userId: string;
  type: TransactionType;
  amountMinor: number;
  currency: CurrencyCode;
  categoryId: string;
  paymentMode: PaymentMode;
  description: string;
  tags: string[];
  frequency: RecurringFrequency;
  interval: number;
  startDate: string;
  endDate: string | null;
  nextRunAt: string;
  isPaused: boolean;
  serverSeq: number;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const recurringRuleSchema = new Schema<RecurringRuleDocument>(
  {
    _id: {
      type: String,
      default: () => ulid(),
    },
    userId: {
      type: String,
      required: true,
      index: true,
      ref: 'User',
    },
    type: {
      type: String,
      enum: ['expense', 'income'],
      required: true,
    },
    amountMinor: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isInteger,
        message: 'amountMinor must be an integer',
      },
    },
    currency: {
      type: String,
      enum: ['INR', 'USD', 'EUR', 'GBP'],
      required: true,
      default: 'INR',
    },
    categoryId: {
      type: String,
      required: true,
      ref: 'Category',
    },
    paymentMode: {
      type: String,
      enum: ['UPI', 'Cash', 'Card', 'NetBanking'],
      required: true,
      default: 'UPI',
    },
    description: {
      type: String,
      default: '',
      trim: true,
    },
    tags: {
      type: [String],
      default: [],
    },
    frequency: {
      type: String,
      enum: ['daily', 'weekly', 'monthly', 'yearly'],
      required: true,
    },
    interval: {
      type: Number,
      required: true,
      min: 1,
      default: 1,
    },
    startDate: {
      type: String,
      required: true,
    },
    endDate: {
      type: String,
      default: null,
    },
    nextRunAt: {
      type: String,
      required: true,
    },
    isPaused: {
      type: Boolean,
      required: true,
      default: false,
    },
    serverSeq: {
      type: Number,
      required: true,
      default: 0,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

recurringRuleSchema.index({ userId: 1, deletedAt: 1, nextRunAt: 1 });
recurringRuleSchema.index({ userId: 1, serverSeq: 1 });

export const RecurringRuleModel = mongoose.model<RecurringRuleDocument>(
  'RecurringRule',
  recurringRuleSchema,
);

export function toRecurringRuleDTO(doc: RecurringRuleDocument): RecurringRule {
  return {
    id: doc._id,
    userId: doc.userId,
    type: doc.type,
    amountMinor: doc.amountMinor,
    currency: doc.currency,
    categoryId: doc.categoryId,
    paymentMode: doc.paymentMode,
    description: doc.description,
    tags: doc.tags,
    frequency: doc.frequency,
    interval: doc.interval,
    startDate: doc.startDate,
    endDate: doc.endDate ?? null,
    nextRunAt: doc.nextRunAt,
    isPaused: doc.isPaused,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
    deletedAt: doc.deletedAt ? doc.deletedAt.toISOString() : null,
  };
}
