import { MongoMemoryServer } from 'mongodb-memory-server';
import { ulid } from 'ulid';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_CATEGORIES } from '@finmanager/shared';
import { createApp } from '../app.js';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { BudgetModel } from '../models/Budget.js';
import { CategoryModel } from '../models/Category.js';
import { RecurringRuleModel } from '../models/RecurringRule.js';
import { RefreshTokenModel } from '../models/RefreshToken.js';
import { SyncCounterModel } from '../models/SyncCounter.js';
import { SyncOpLogModel } from '../models/SyncOpLog.js';
import { TransactionModel } from '../models/Transaction.js';
import { UserModel } from '../models/User.js';
import { createTwoTestUsers } from './helpers/authHelper.js';

describe('Account purge data & delete account', () => {
  let mongoServer: MongoMemoryServer | undefined;
  const app = createApp({
    corsOrigin: 'http://localhost:5173',
    jwtAccessSecret: 'test-secret-key-at-least-16-chars',
    nodeEnv: 'test',
  });

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await connectDatabase(mongoServer.getUri());
  });

  beforeEach(async () => {
    await Promise.all([
      UserModel.deleteMany({}),
      RefreshTokenModel.deleteMany({}),
      CategoryModel.deleteMany({}),
      TransactionModel.deleteMany({}),
      BudgetModel.deleteMany({}),
      RecurringRuleModel.deleteMany({}),
      SyncCounterModel.deleteMany({}),
      SyncOpLogModel.deleteMany({}),
    ]);
  });

  afterAll(async () => {
    await disconnectDatabase();
    if (mongoServer) {
      await mongoServer.stop();
    }
  });

  it('purges all data for User A and re-seeds defaults without affecting User B', async () => {
    const { userA, userB } = await createTwoTestUsers(app);

    const catA = ulid();
    const catB = ulid();
    await userA.agent
      .post('/api/categories')
      .set('X-Requested-With', 'FinManager')
      .send({ id: catA, name: 'Custom A', icon: 'Tag', color: '#6366F1', type: 'expense' });
    await userB.agent
      .post('/api/categories')
      .set('X-Requested-With', 'FinManager')
      .send({ id: catB, name: 'Custom B', icon: 'Tag', color: '#10B981', type: 'expense' });

    await userA.agent
      .post('/api/transactions')
      .set('X-Requested-With', 'FinManager')
      .send({
        type: 'expense',
        amountMinor: 50000,
        currency: 'INR',
        categoryId: catA,
        paymentMode: 'UPI',
        occurredAt: '2026-12-28T10:00:00.000Z',
        description: 'Tx A',
      });
    await userB.agent
      .post('/api/transactions')
      .set('X-Requested-With', 'FinManager')
      .send({
        type: 'expense',
        amountMinor: 60000,
        currency: 'INR',
        categoryId: catB,
        paymentMode: 'UPI',
        occurredAt: '2026-12-28T10:00:00.000Z',
        description: 'Tx B',
      });

    const purgeRes = await userA.agent
      .post('/api/account/purge-data')
      .set('X-Requested-With', 'FinManager');
    expect(purgeRes.status).toBe(200);
    expect(purgeRes.body).toEqual({ ok: true });

    // User A is reset cleanly with default categories only
    expect(await TransactionModel.countDocuments({ userId: userA.user.id })).toBe(0);
    expect(await CategoryModel.countDocuments({ userId: userA.user.id })).toBe(
      DEFAULT_CATEGORIES.length,
    );
    expect((await userA.agent.get('/api/auth/me')).status).toBe(200);

    // User B is completely untouched
    expect(await TransactionModel.countDocuments({ userId: userB.user.id })).toBe(1);
    expect(await CategoryModel.findById(catB)).not.toBeNull();
  });

  it('deletes User A account and all data without affecting User B', async () => {
    const { userA, userB } = await createTwoTestUsers(app);

    const delRes = await userA.agent
      .delete('/api/account')
      .set('X-Requested-With', 'FinManager');
    expect(delRes.status).toBe(200);
    expect(delRes.body).toEqual({ ok: true });

    expect(await UserModel.findById(userA.user.id)).toBeNull();
    expect(await CategoryModel.countDocuments({ userId: userA.user.id })).toBe(0);
    expect(await RefreshTokenModel.countDocuments({ userId: userA.user.id })).toBe(0);
    expect((await userA.agent.get('/api/auth/me')).status).toBe(401);

    // User B still exists and can access their account
    expect(await UserModel.findById(userB.user.id)).not.toBeNull();
    expect((await userB.agent.get('/api/auth/me')).status).toBe(200);
  });
});
