import mongoose, { Schema, type Document } from 'mongoose';

export interface SyncCounterDocument extends Document<string> {
  _id: string;
  seq: number;
}

const syncCounterSchema = new Schema<SyncCounterDocument>({
  _id: {
    type: String,
    required: true,
  },
  seq: {
    type: Number,
    required: true,
    default: 0,
  },
});

export const SyncCounterModel = mongoose.model<SyncCounterDocument>(
  'SyncCounter',
  syncCounterSchema,
);

/**
 * Atomically allocate the next monotonic serverSeq for a user.
 */
export async function nextServerSeq(userId: string): Promise<number> {
  const doc = await SyncCounterModel.findOneAndUpdate(
    { _id: userId },
    { $inc: { seq: 1 } },
    { upsert: true, new: true },
  );
  return doc.seq;
}

/**
 * Read the current highest serverSeq for a user without incrementing it.
 */
export async function getCurrentServerSeq(userId: string): Promise<number> {
  const doc = await SyncCounterModel.findById(userId);
  return doc?.seq ?? 0;
}
