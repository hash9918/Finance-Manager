import mongoose, { Schema, type Document } from 'mongoose';
import { ulid } from 'ulid';
import type { SyncEntity, SyncOpStatus } from '@finmanager/shared';

export interface SyncOpLogDocument extends Document<string> {
  _id: string;
  userId: string;
  opId: string;
  entity: SyncEntity;
  entityId: string;
  status: SyncOpStatus;
  serverSeq: number;
  createdAt: Date;
}

const syncOpLogSchema = new Schema<SyncOpLogDocument>(
  {
    _id: {
      type: String,
      default: () => ulid(),
    },
    userId: {
      type: String,
      required: true,
    },
    opId: {
      type: String,
      required: true,
    },
    entity: {
      type: String,
      enum: ['category', 'transaction', 'budget', 'recurringRule'],
      required: true,
    },
    entityId: {
      type: String,
      required: true,
    },
    status: {
      type: String,
      enum: ['applied', 'duplicate', 'conflict_ignored', 'error'],
      required: true,
    },
    serverSeq: {
      type: Number,
      required: true,
      default: 0,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  },
);

syncOpLogSchema.index({ userId: 1, opId: 1 }, { unique: true });
syncOpLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });

export const SyncOpLogModel = mongoose.model<SyncOpLogDocument>('SyncOpLog', syncOpLogSchema);
