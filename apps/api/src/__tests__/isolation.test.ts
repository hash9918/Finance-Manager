import { MongoMemoryServer } from 'mongodb-memory-server';
import { ulid } from 'ulid';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { CategoryModel } from '../models/Category.js';
import { RefreshTokenModel } from '../models/RefreshToken.js';
import { TransactionModel } from '../models/Transaction.js';
import { UserModel } from '../models/User.js';
import { createTwoTestUsers } from './helpers/authHelper.js';

describe('Categories & Transactions CRUD + Data Isolation', () => {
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
    ]);
  });

  afterAll(async () => {
    await disconnectDatabase();
    if (mongoServer) {
      await mongoServer.stop();
    }
  });

  it('seeds default categories per user and isolates category CRUD between users', async () => {
    const { userA, userB } = await createTwoTestUsers(app);

    const listA = await userA.agent.get('/api/categories');
    expect(listA.status).toBe(200);
    expect(listA.body.items.length).toBeGreaterThanOrEqual(10);

    // User A creates a custom category
    const catId = ulid();
    const createRes = await userA.agent
      .post('/api/categories')
      .set('X-Requested-With', 'FinManager')
      .send({
        id: catId,
        name: 'Coffee Runs',
        icon: 'Coffee',
        color: '#F97316',
        type: 'expense',
      });
    expect(createRes.status).toBe(201);
    expect(createRes.body.item.id).toBe(catId);

    // User B cannot see A's category in list
    const listB = await userB.agent.get('/api/categories');
    expect(listB.status).toBe(200);
    expect(listB.body.items.some((c: { id: string }) => c.id === catId)).toBe(false);

    // User B cannot read, update, or delete User A's category (all 404)
    const getB = await userB.agent.get(`/api/categories/${catId}`);
    expect(getB.status).toBe(404);

    const patchB = await userB.agent
      .patch(`/api/categories/${catId}`)
      .set('X-Requested-With', 'FinManager')
      .send({ name: 'Hacked' });
    expect(patchB.status).toBe(404);

    const deleteB = await userB.agent
      .delete(`/api/categories/${catId}`)
      .set('X-Requested-With', 'FinManager');
    expect(deleteB.status).toBe(404);

    // User A can still read, update, and soft-delete it
    const patchA = await userA.agent
      .patch(`/api/categories/${catId}`)
      .set('X-Requested-With', 'FinManager')
      .send({ name: 'Specialty Coffee' });
    expect(patchA.status).toBe(200);
    expect(patchA.body.item.name).toBe('Specialty Coffee');

    const deleteA = await userA.agent
      .delete(`/api/categories/${catId}`)
      .set('X-Requested-With', 'FinManager');
    expect(deleteA.status).toBe(200);

    const getAfterDelete = await userA.agent.get(`/api/categories/${catId}`);
    expect(getAfterDelete.status).toBe(404);
  });

  it('isolates transactions between users and supports pagination & date range filtering', async () => {
    const { userA, userB } = await createTwoTestUsers(app);

    const catsA = await userA.agent.get('/api/categories');
    const foodCatA = catsA.body.items.find((c: { name: string }) => c.name === 'Food') as {
      id: string;
    };

    const txId1 = ulid();
    const createTx1 = await userA.agent
      .post('/api/transactions')
      .set('X-Requested-With', 'FinManager')
      .send({
        id: txId1,
        type: 'expense',
        amountMinor: 45050,
        currency: 'INR',
        categoryId: foodCatA.id,
        paymentMode: 'UPI',
        occurredAt: '2026-12-10T12:00:00.000Z',
        description: 'Lunch at cafe',
        tags: ['work', 'lunch'],
      });
    expect(createTx1.status).toBe(201);
    expect(createTx1.body.item.hash).toMatch(/^[a-f0-9]{64}$/);

    const txId2 = ulid();
    await userA.agent
      .post('/api/transactions')
      .set('X-Requested-With', 'FinManager')
      .send({
        id: txId2,
        type: 'expense',
        amountMinor: 120000,
        currency: 'INR',
        categoryId: foodCatA.id,
        paymentMode: 'Card',
        occurredAt: '2026-12-20T19:00:00.000Z',
        description: 'Dinner with friends',
        tags: ['weekend'],
      });

    // User B cannot create a transaction using User A's category
    const crossCat = await userB.agent
      .post('/api/transactions')
      .set('X-Requested-With', 'FinManager')
      .send({
        type: 'expense',
        amountMinor: 5000,
        currency: 'INR',
        categoryId: foodCatA.id,
        paymentMode: 'UPI',
        occurredAt: '2026-12-21T10:00:00.000Z',
        description: 'Attempted cross-user category',
      });
    expect(crossCat.status).toBe(404);

    // User B cannot list, read, update, or delete User A's transaction
    const listB = await userB.agent.get('/api/transactions');
    expect(listB.status).toBe(200);
    expect(listB.body.items).toHaveLength(0);

    expect((await userB.agent.get(`/api/transactions/${txId1}`)).status).toBe(404);
    expect(
      (
        await userB.agent
          .patch(`/api/transactions/${txId1}`)
          .set('X-Requested-With', 'FinManager')
          .send({ amountMinor: 1 })
      ).status,
    ).toBe(404);
    expect(
      (
        await userB.agent
          .delete(`/api/transactions/${txId1}`)
          .set('X-Requested-With', 'FinManager')
      ).status,
    ).toBe(404);

    // Date range filter for User A
    const filtered = await userA.agent.get(
      '/api/transactions?from=2026-12-15T00:00:00.000Z&to=2026-12-31T23:59:59.999Z',
    );
    expect(filtered.status).toBe(200);
    expect(filtered.body.total).toBe(1);
    expect(filtered.body.items[0].id).toBe(txId2);

    // Pagination for User A
    const page1 = await userA.agent.get('/api/transactions?page=1&limit=1');
    expect(page1.status).toBe(200);
    expect(page1.body.total).toBe(2);
    expect(page1.body.totalPages).toBe(2);
    expect(page1.body.items).toHaveLength(1);
    expect(page1.body.items[0].id).toBe(txId2);

    const page2 = await userA.agent.get('/api/transactions?page=2&limit=1');
    expect(page2.body.items[0].id).toBe(txId1);
  });
});
