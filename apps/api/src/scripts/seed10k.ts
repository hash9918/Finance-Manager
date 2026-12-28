import { ulid } from 'ulid';
import type { PaymentMode, TransactionType } from '@finmanager/shared';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { loadEnv } from '../config/env.js';
import { CategoryModel } from '../models/Category.js';
import { nextServerSeq } from '../models/SyncCounter.js';
import { TransactionModel } from '../models/Transaction.js';
import { UserModel } from '../models/User.js';
import { seedDefaultCategoriesForUser } from '../services/categoryService.js';
import { computeTransactionHash } from '../services/hashService.js';

const PAYMENT_MODES: PaymentMode[] = ['UPI', 'Cash', 'Card', 'NetBanking'];
const SAMPLE_DESCRIPTIONS = [
  'Coffee at Third Wave',
  'Swiggy Dinner',
  'Uber Ride',
  'Grocery Run',
  'Amazon Order',
  'Electricity Bill',
  'Metro Recharge',
  'Movie Tickets',
  'Pharmacy',
  'Monthly Rent',
  'Freelance Retainer',
  'Salary Credit',
];
const SAMPLE_TAGS = ['work', 'weekend', 'essentials', 'recurring', 'treat', 'travel', 'family'];

function pick<T>(arr: T[], idx: number): T {
  const item = arr[idx % arr.length];
  if (item === undefined) {
    throw new Error('Cannot pick from empty array');
  }
  return item;
}

async function main(): Promise<void> {
  const countArg = Number(process.argv[3] ?? '10000');
  const count = Number.isFinite(countArg) && countArg > 0 ? Math.trunc(countArg) : 10000;
  const targetEmail = process.argv[2]?.toLowerCase();

  const env = loadEnv();
  await connectDatabase(env.MONGODB_URI);

  const user = targetEmail
    ? await UserModel.findOne({ email: targetEmail })
    : await UserModel.findOne().sort({ createdAt: 1 });

  if (!user) {
    console.error(
      targetEmail
        ? `User not found for email: ${targetEmail}`
        : 'No users found in database. Register a user first.',
    );
    await disconnectDatabase();
    process.exit(1);
  }

  await seedDefaultCategoriesForUser(user._id);
  const categories = await CategoryModel.find({ userId: user._id, deletedAt: null });
  const expenseCats = categories.filter((c) => c.type === 'expense' || c.type === 'both');
  const incomeCats = categories.filter((c) => c.type === 'income' || c.type === 'both');

  console.log(`Seeding ${count} transactions for ${user.email}...`);

  const nowMs = Date.now();
  const oneYearMs = 365 * 24 * 60 * 60 * 1000;
  const batchSize = 1000;

  for (let offset = 0; offset < count; offset += batchSize) {
    const size = Math.min(batchSize, count - offset);
    const docs = [];

    for (let i = 0; i < size; i++) {
      const idx = offset + i;
      const isIncome = idx % 15 === 0;
      const type: TransactionType = isIncome ? 'income' : 'expense';
      const cat = pick(isIncome ? incomeCats : expenseCats, idx);
      const amountMinor = isIncome
        ? (25000 + (idx % 50) * 5000) * 100
        : 5000 + (idx % 400) * 2500;
      const occurredAt = new Date(nowMs - ((idx * 31557600) % oneYearMs));
      const description = pick(SAMPLE_DESCRIPTIONS, idx);
      const paymentMode = pick(PAYMENT_MODES, idx);
      const tags = [pick(SAMPLE_TAGS, idx)];
      if (idx % 3 === 0) tags.push(pick(SAMPLE_TAGS, idx + 2));

      const hash = computeTransactionHash({
        userId: user._id,
        occurredAtIso: occurredAt.toISOString(),
        amountMinor,
        type,
        categoryId: cat._id,
        description,
      });

      const serverSeq = await nextServerSeq(user._id);

      docs.push({
        _id: ulid(),
        userId: user._id,
        type,
        amountMinor,
        currency: user.defaultCurrency,
        categoryId: cat._id,
        paymentMode,
        occurredAt,
        description,
        tags,
        hash,
        serverSeq,
        deletedAt: null,
        createdAt: occurredAt,
        updatedAt: occurredAt,
      });
    }

    await TransactionModel.insertMany(docs, { ordered: false });
    console.log(`Inserted ${Math.min(offset + size, count)} / ${count}`);
  }

  console.log('Done seeding.');
  await disconnectDatabase();
}

void main();
