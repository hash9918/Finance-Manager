import { ulid } from 'ulid';
import { DEFAULT_CATEGORIES } from '@finmanager/shared';
import { CategoryModel } from '../models/Category.js';
import { nextServerSeq } from '../models/SyncCounter.js';

/**
 * Seed default categories for a user if they currently have none (idempotent).
 * Assigns monotonic serverSeq values so first-login sync/pull delivers them.
 */
export async function seedDefaultCategoriesForUser(userId: string): Promise<void> {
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
}
