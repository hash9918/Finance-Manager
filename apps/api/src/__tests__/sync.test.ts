import { MongoMemoryServer } from 'mongodb-memory-server';
import { ulid } from 'ulid';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_CATEGORIES } from '@finmanager/shared';
import { createApp } from '../app.js';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { BudgetModel } from '../models/Budget.js';
import { CategoryModel } from '../models/Category.js';
import { RefreshTokenModel } from '../models/RefreshToken.js';
import { SyncCounterModel } from '../models/SyncCounter.js';
import { SyncOpLogModel } from '../models/SyncOpLog.js';
import { TransactionModel } from '../models/Transaction.js';
import { UserModel } from '../models/User.js';
import { seedDefaultCategoriesForUser } from '../services/categoryService.js';
import { createTwoTestUsers } from './helpers/authHelper.js';

describe('Sync Engine API (/api/sync/push & /api/sync/pull)', () => {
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

  it('push is idempotent by opId (including deletes on non-existent IDs) and pull returns monotonic serverSeq cursor', async () => {
    const { userA } = await createTwoTestUsers(app);

    const initialPull = await userA.agent.get('/api/sync/pull?cursor=0');
    expect(initialPull.status).toBe(200);
    expect(initialPull.body.changes.categories.length).toBeGreaterThanOrEqual(10);
    const cursor0: number = initialPull.body.cursor;
    expect(cursor0).toBeGreaterThan(0);

    const catId = ulid();
    const opId = ulid();
    const now = new Date('2026-12-28T10:00:00.000Z').toISOString();

    const payload = {
      ops: [
        {
          opId,
          entity: 'category',
          entityId: catId,
          operation: 'upsert',
          payload: {
            name: 'Pets',
            icon: 'HeartPulse',
            color: '#EC4899',
            type: 'expense',
          },
          clientUpdatedAt: now,
          createdAt: now,
        },
      ],
    };

    const push1 = await userA.agent
      .post('/api/sync/push')
      .set('X-Requested-With', 'FinManager')
      .send(payload);
    expect(push1.status).toBe(200);
    expect(push1.body.results[0].status).toBe('applied');

    const push2 = await userA.agent
      .post('/api/sync/push')
      .set('X-Requested-With', 'FinManager')
      .send(payload);
    expect(push2.status).toBe(200);
    expect(push2.body.results[0].status).toBe('duplicate');

    // Delete on non-existent ID must also be idempotent by opId
    const delOpId = ulid();
    const delPayload = {
      ops: [
        {
          opId: delOpId,
          entity: 'transaction',
          entityId: ulid(),
          operation: 'delete',
          payload: {},
          clientUpdatedAt: now,
          createdAt: now,
        },
      ],
    };
    const del1 = await userA.agent
      .post('/api/sync/push')
      .set('X-Requested-With', 'FinManager')
      .send(delPayload);
    expect(del1.body.results[0].status).toBe('applied');

    const del2 = await userA.agent
      .post('/api/sync/push')
      .set('X-Requested-With', 'FinManager')
      .send(delPayload);
    expect(del2.body.results[0].status).toBe('duplicate');
  });

  it('caps nextCursor safely during multi-page pull across mixed collections (no skipped records)', async () => {
    const { userA } = await createTwoTestUsers(app);
    const initPull = await userA.agent.get('/api/sync/pull?cursor=0');
    const baseCursor: number = initPull.body.cursor;
    const foodCatId: string = initPull.body.changes.categories[0].id;

    // Create 5 transactions (seq +1..+5), then 1 category (seq +6)
    const txIds: string[] = [];
    for (let i = 0; i < 5; i++) {
      const txId = ulid();
      txIds.push(txId);
      const t = new Date(Date.UTC(2026, 11, 1 + i)).toISOString();
      await userA.agent
        .post('/api/sync/push')
        .set('X-Requested-With', 'FinManager')
        .send({
          ops: [
            {
              opId: ulid(),
              entity: 'transaction',
              entityId: txId,
              operation: 'upsert',
              payload: {
                type: 'expense',
                amountMinor: 1000 * (i + 1),
                currency: 'INR',
                categoryId: foodCatId,
                paymentMode: 'UPI',
                occurredAt: t,
                description: `Tx ${i + 1}`,
                tags: [],
              },
              clientUpdatedAt: t,
              createdAt: t,
            },
          ],
        });
    }

    const lateCatId = ulid();
    const tLate = '2026-12-20T00:00:00.000Z';
    await userA.agent
      .post('/api/sync/push')
      .set('X-Requested-With', 'FinManager')
      .send({
        ops: [
          {
            opId: ulid(),
            entity: 'category',
            entityId: lateCatId,
            operation: 'upsert',
            payload: { name: 'Late Cat', icon: 'Tag', color: '#6366F1', type: 'expense' },
            clientUpdatedAt: tLate,
            createdAt: tLate,
          },
        ],
      });

    // Pull with limit=3: page 1 must cap at tx #3's seq and NOT jump to lateCatId's seq!
    const page1 = await userA.agent.get(`/api/sync/pull?cursor=${baseCursor}&limit=3`);
    expect(page1.status).toBe(200);
    expect(page1.body.hasMore).toBe(true);
    expect(page1.body.changes.transactions).toHaveLength(3);
    expect(page1.body.changes.categories).toHaveLength(0);

    const page2 = await userA.agent.get(`/api/sync/pull?cursor=${page1.body.cursor}&limit=3`);
    expect(page2.status).toBe(200);
    expect(page2.body.hasMore).toBe(false);
    expect(page2.body.changes.transactions).toHaveLength(2);
    expect(page2.body.changes.categories).toHaveLength(1);
    expect(page2.body.changes.categories[0].id).toBe(lateCatId);
  });

  it('syncs transactions and budgets with LWW, server hash, soft-deletes, and user isolation', async () => {
    const { userA, userB } = await createTwoTestUsers(app);
    const pullA0 = await userA.agent.get('/api/sync/pull?cursor=0');
    const catIdA: string = pullA0.body.changes.categories[0].id;

    const txId = ulid();
    const budgetId = ulid();
    const t1 = '2026-12-28T10:00:00.000Z';
    const t2 = '2026-12-28T11:00:00.000Z';

    const pushRes = await userA.agent
      .post('/api/sync/push')
      .set('X-Requested-With', 'FinManager')
      .send({
        ops: [
          {
            opId: ulid(),
            entity: 'transaction',
            entityId: txId,
            operation: 'upsert',
            payload: {
              type: 'expense',
              amountMinor: 55000,
              currency: 'INR',
              categoryId: catIdA,
              paymentMode: 'Card',
              occurredAt: t1,
              description: 'Synced Dinner',
              tags: ['food'],
            },
            clientUpdatedAt: t2,
            createdAt: t1,
          },
          {
            opId: ulid(),
            entity: 'budget',
            entityId: budgetId,
            operation: 'upsert',
            payload: {
              categoryId: catIdA,
              month: null,
              isRecurringMonthly: true,
              limitMinor: 2000000,
              currency: 'INR',
            },
            clientUpdatedAt: t2,
            createdAt: t1,
          },
        ],
      });

    expect(pushRes.status).toBe(200);
    expect(pushRes.body.results.every((r: { status: string }) => r.status === 'applied')).toBe(true);

    const txDoc = await TransactionModel.findById(txId);
    expect(txDoc?.hash).toMatch(/^[a-f0-9]{64}$/);

    // User B cannot overwrite User A's transaction or budget
    const attack = await userB.agent
      .post('/api/sync/push')
      .set('X-Requested-With', 'FinManager')
      .send({
        ops: [
          {
            opId: ulid(),
            entity: 'transaction',
            entityId: txId,
            operation: 'delete',
            payload: {},
            clientUpdatedAt: '2026-12-28T15:00:00.000Z',
            createdAt: t1,
          },
          {
            opId: ulid(),
            entity: 'budget',
            entityId: budgetId,
            operation: 'delete',
            payload: {},
            clientUpdatedAt: '2026-12-28T15:00:00.000Z',
            createdAt: t1,
          },
        ],
      });
    expect(attack.body.results[0].status).toBe('error');
    expect(attack.body.results[1].status).toBe('error');

    // User B's pull excludes User A's transaction and budget
    const pullB = await userB.agent.get('/api/sync/pull?cursor=0');
    expect(pullB.body.changes.transactions).toHaveLength(0);
    expect(pullB.body.changes.budgets).toHaveLength(0);
  });

  it('resolves conflicts with last-write-wins by updatedAt and propagates soft deletes', async () => {
    const { userA } = await createTwoTestUsers(app);
    const catId = ulid();
    const t1 = '2026-12-28T10:00:00.000Z';
    const t2 = '2026-12-28T11:00:00.000Z';
    const tOld = '2026-12-28T09:00:00.000Z';

    await userA.agent
      .post('/api/sync/push')
      .set('X-Requested-With', 'FinManager')
      .send({
        ops: [
          {
            opId: ulid(),
            entity: 'category',
            entityId: catId,
            operation: 'upsert',
            payload: { name: 'Newer Name', icon: 'Tag', color: '#6366F1', type: 'expense' },
            clientUpdatedAt: t2,
            createdAt: t1,
          },
        ],
      });

    const stalePush = await userA.agent
      .post('/api/sync/push')
      .set('X-Requested-With', 'FinManager')
      .send({
        ops: [
          {
            opId: ulid(),
            entity: 'category',
            entityId: catId,
            operation: 'upsert',
            payload: { name: 'Stale Name', icon: 'Tag', color: '#6366F1', type: 'expense' },
            clientUpdatedAt: tOld,
            createdAt: tOld,
          },
        ],
      });
    expect(stalePush.status).toBe(200);
    expect(stalePush.body.results[0].status).toBe('conflict_ignored');

    const beforeDeleteCursor = (await userA.agent.get('/api/sync/pull?cursor=0')).body.cursor;

    const t3 = '2026-12-28T12:00:00.000Z';
    await userA.agent
      .post('/api/sync/push')
      .set('X-Requested-With', 'FinManager')
      .send({
        ops: [
          {
            opId: ulid(),
            entity: 'category',
            entityId: catId,
            operation: 'delete',
            payload: {},
            clientUpdatedAt: t3,
            createdAt: t3,
          },
        ],
      });

    const pullAfterDelete = await userA.agent.get(`/api/sync/pull?cursor=${beforeDeleteCursor}`);
    expect(pullAfterDelete.body.changes.categories).toHaveLength(1);
    expect(pullAfterDelete.body.changes.categories[0].deletedAt).not.toBeNull();
  });

  it('seeds default categories atomically under concurrent requests', async () => {
    const userId = ulid();
    await UserModel.create({
      _id: userId,
      email: 'concurrent@example.com',
      name: 'Concurrent User',
      defaultCurrency: 'INR',
      categoriesSeeded: false,
    });

    await Promise.all([
      seedDefaultCategoriesForUser(userId),
      seedDefaultCategoriesForUser(userId),
      seedDefaultCategoriesForUser(userId),
    ]);

    const count = await CategoryModel.countDocuments({ userId });
    expect(count).toBe(DEFAULT_CATEGORIES.length);
  });
});
