import { MongoMemoryServer } from 'mongodb-memory-server';
import { ulid } from 'ulid';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { CategoryModel } from '../models/Category.js';
import { RefreshTokenModel } from '../models/RefreshToken.js';
import { SyncCounterModel } from '../models/SyncCounter.js';
import { SyncOpLogModel } from '../models/SyncOpLog.js';
import { TransactionModel } from '../models/Transaction.js';
import { UserModel } from '../models/User.js';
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

  it('push is idempotent by opId and pull returns monotonic serverSeq cursor', async () => {
    const { userA } = await createTwoTestUsers(app);

    // Bootstrap pull returns seeded default categories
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
    expect(push1.body.cursor).toBeGreaterThan(cursor0);

    // Replaying same opId returns 'duplicate' without creating another record
    const push2 = await userA.agent
      .post('/api/sync/push')
      .set('X-Requested-With', 'FinManager')
      .send(payload);
    expect(push2.status).toBe(200);
    expect(push2.body.results[0].status).toBe('duplicate');

    const deltaPull = await userA.agent.get(`/api/sync/pull?cursor=${cursor0}`);
    expect(deltaPull.status).toBe(200);
    expect(deltaPull.body.changes.categories).toHaveLength(1);
    expect(deltaPull.body.changes.categories[0].id).toBe(catId);
    expect(deltaPull.body.changes.categories[0].name).toBe('Pets');
  });

  it('resolves conflicts with last-write-wins by updatedAt and propagates soft deletes', async () => {
    const { userA } = await createTwoTestUsers(app);
    const catId = ulid();
    const t1 = '2026-12-28T10:00:00.000Z';
    const t2 = '2026-12-28T11:00:00.000Z';
    const tOld = '2026-12-28T09:00:00.000Z';

    // Insert at t2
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

    // Older write at tOld is ignored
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

    const catAfterStale = await CategoryModel.findById(catId);
    expect(catAfterStale?.name).toBe('Newer Name');

    const beforeDeleteCursor = (await userA.agent.get('/api/sync/pull?cursor=0')).body.cursor;

    // Soft-delete at t3
    const t3 = '2026-12-28T12:00:00.000Z';
    const delPush = await userA.agent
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
    expect(delPush.status).toBe(200);
    expect(delPush.body.results[0].status).toBe('applied');

    // Pull returns soft-deleted record so other clients delete it locally
    const pullAfterDelete = await userA.agent.get(`/api/sync/pull?cursor=${beforeDeleteCursor}`);
    expect(pullAfterDelete.status).toBe(200);
    expect(pullAfterDelete.body.changes.categories).toHaveLength(1);
    expect(pullAfterDelete.body.changes.categories[0].id).toBe(catId);
    expect(pullAfterDelete.body.changes.categories[0].deletedAt).not.toBeNull();
  });

  it('enforces user isolation on sync push and pull', async () => {
    const { userA, userB } = await createTwoTestUsers(app);
    const catId = ulid();
    const t1 = '2026-12-28T10:00:00.000Z';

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
            payload: { name: 'Private A', icon: 'Tag', color: '#10B981', type: 'expense' },
            clientUpdatedAt: t1,
            createdAt: t1,
          },
        ],
      });

    // User B tries to overwrite User A's category via sync/push
    const attackPush = await userB.agent
      .post('/api/sync/push')
      .set('X-Requested-With', 'FinManager')
      .send({
        ops: [
          {
            opId: ulid(),
            entity: 'category',
            entityId: catId,
            operation: 'upsert',
            payload: { name: 'Hacked B', icon: 'Tag', color: '#EF4444', type: 'expense' },
            clientUpdatedAt: '2026-12-28T15:00:00.000Z',
            createdAt: t1,
          },
        ],
      });
    expect(attackPush.status).toBe(200);
    expect(attackPush.body.results[0].status).toBe('error');

    const catInDb = await CategoryModel.findById(catId);
    expect(catInDb?.name).toBe('Private A');

    // User B's pull never includes User A's category
    const pullB = await userB.agent.get('/api/sync/pull?cursor=0');
    expect(pullB.status).toBe(200);
    expect(pullB.body.changes.categories.some((c: { id: string }) => c.id === catId)).toBe(false);
  });
});
