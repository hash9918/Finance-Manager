import { ulid } from 'ulid';
import { DEFAULT_CATEGORIES } from '@finmanager/shared';
import { CategoryModel } from '../models/Category.js';
import { nextServerSeq } from '../models/SyncCounter.js';
import { TransactionModel } from '../models/Transaction.js';
import { UserModel } from '../models/User.js';

/**
 * Seed default categories for a user atomically (safe under concurrent requests).
 * Assigns monotonic serverSeq values so first-login sync/pull delivers them.
 */
export async function seedDefaultCategoriesForUser(userId: string): Promise<void> {
  const claimed = await UserModel.findOneAndUpdate(
    { _id: userId, categoriesSeeded: { $ne: true } },
    { $set: { categoriesSeeded: true } },
  );
  if (!claimed) return;

  try {
    const existingCount = await CategoryModel.countDocuments({ userId });
    if (existingCount > 0) return;

    const docs = [];
    for (const seed of DEFAULT_CATEGORIES) {
      const serverSeq = await nextServerSeq(userId);
      docs.push({
        _id: ulid(),
        userId,
        name: seed.name,
        icon: seed.icon,
        color: seed.color,
        type: seed.type,
        isDefault: true,
        serverSeq,
        deletedAt: null,
      });
    }

    await CategoryModel.insertMany(docs);
  } catch (err) {
    await UserModel.updateOne({ _id: userId }, { $set: { categoriesSeeded: false } });
    throw err;
  }
}

/**
 * Backfill monotonic serverSeq on any pre-Phase-4 records that have missing or zero serverSeq,
 * so GET /api/sync/pull?cursor=0 always delivers them to Dexie.
 */
export async function backfillMissingServerSeq(userId: string): Promise<void> {
  const legacyCategories = await CategoryModel.find({
    userId,
    $or: [{ serverSeq: { $exists: false } }, { serverSeq: null }, { serverSeq: { $lte: 0 } }],
  }).sort({ createdAt: 1 });

  for (const cat of legacyCategories) {
    cat.serverSeq = await nextServerSeq(userId);
    await cat.save({ timestamps: false });
  }

  const legacyTransactions = await TransactionModel.find({
    userId,
    $or: [{ serverSeq: { $exists: false } }, { serverSeq: null }, { serverSeq: { $lte: 0 } }],
  }).sort({ createdAt: 1 });

  for (const tx of legacyTransactions) {
    tx.serverSeq = await nextServerSeq(userId);
    await tx.save({ timestamps: false });
  }
}
