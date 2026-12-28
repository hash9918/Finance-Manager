import mongoose, { Schema, type Document } from 'mongoose';
import { ulid } from 'ulid';
import type { Budget, CurrencyCode } from '@finmanager/shared';

export interface BudgetDocument extends Document<string> {
  _id: string;
  userId: string;
  categoryId: string | null;
  month: string | null;
  isRecurringMonthly: boolean;
  limitMinor: number;
  currency: CurrencyCode;
  serverSeq: number;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const budgetSchema = new Schema<BudgetDocument>(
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
    categoryId: {
      type: String,
      default: null,
      ref: 'Category',
    },
    month: {
      type: String,
      default: null,
    },
    isRecurringMonthly: {
      type: Boolean,
      required: true,
      default: true,
    },
    limitMinor: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isInteger,
        message: 'limitMinor must be an integer',
      },
    },
    currency: {
      type: String,
      enum: ['INR', 'USD', 'EUR', 'GBP'],
      required: true,
      default: 'INR',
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

budgetSchema.index({ userId: 1, deletedAt: 1, categoryId: 1 });
budgetSchema.index({ userId: 1, serverSeq: 1 });

export const BudgetModel = mongoose.model<BudgetDocument>('Budget', budgetSchema);

export function toBudgetDTO(doc: BudgetDocument): Budget {
  return {
    id: doc._id,
    userId: doc.userId,
    categoryId: doc.categoryId ?? null,
    month: doc.month ?? null,
    isRecurringMonthly: doc.isRecurringMonthly,
    limitMinor: doc.limitMinor,
    currency: doc.currency,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
    deletedAt: doc.deletedAt ? doc.deletedAt.toISOString() : null,
  };
}
