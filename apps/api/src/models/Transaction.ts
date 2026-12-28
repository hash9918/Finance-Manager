import mongoose, { Schema, type Document } from 'mongoose';
import { ulid } from 'ulid';
import type {
  CurrencyCode,
  PaymentMode,
  Transaction,
  TransactionType,
} from '@finmanager/shared';

export interface TransactionDocument extends Document<string> {
  _id: string;
  userId: string;
  type: TransactionType;
  amountMinor: number;
  currency: CurrencyCode;
  categoryId: string;
  paymentMode: PaymentMode;
  occurredAt: Date;
  description: string;
  tags: string[];
  hash: string;
  serverSeq: number;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const transactionSchema = new Schema<TransactionDocument>(
  {
    _id: {
      type: String,
      default: () => ulid(),
    },
    userId: {
      type: String,
      required: true,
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
    occurredAt: {
      type: Date,
      required: true,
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
    hash: {
      type: String,
      required: true,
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

transactionSchema.index({ userId: 1, occurredAt: -1 });
transactionSchema.index({ userId: 1, hash: 1 });
transactionSchema.index({ userId: 1, serverSeq: 1 });

export const TransactionModel = mongoose.model<TransactionDocument>(
  'Transaction',
  transactionSchema,
);

export function toTransactionDTO(doc: TransactionDocument): Transaction {
  return {
    id: doc._id,
    userId: doc.userId,
    type: doc.type,
    amountMinor: doc.amountMinor,
    currency: doc.currency,
    categoryId: doc.categoryId,
    paymentMode: doc.paymentMode,
    occurredAt: doc.occurredAt.toISOString(),
    description: doc.description,
    tags: doc.tags,
    hash: doc.hash,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
    deletedAt: doc.deletedAt ? doc.deletedAt.toISOString() : null,
  };
}
