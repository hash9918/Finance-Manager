import { MongoMemoryServer } from 'mongodb-memory-server';
import { ulid } from 'ulid';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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

describe('Full multi-user isolation across every API route & NoSQL sanitization', () => {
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

  it('prevents User B from reading, updating, deleting, exporting, or syncing User A data across all routes', async () => {
    const { userA, userB } = await createTwoTestUsers(app);

    // 1. User A creates a category, transaction, budget, and recurring rule
    const catId = ulid();
    await userA.agent
      .post('/api/categories')
      .set('X-Requested-With', 'FinManager')
      .send({ id: catId, name: 'A Secret Cat', icon: 'Tag', color: '#6366F1', type: 'expense' });

    const txId = ulid();
    await userA.agent
      .post('/api/transactions')
      .set('X-Requested-With', 'FinManager')
      .send({
        id: txId,
        type: 'expense',
        amountMinor: 77700,
        currency: 'INR',
        categoryId: catId,
        paymentMode: 'UPI',
        occurredAt: '2026-12-28T10:00:00.000Z',
        description: 'A Secret Transaction',
      });

    const budgetId = ulid();
    await userA.agent
      .post('/api/budgets')
      .set('X-Requested-With', 'FinManager')
      .send({
        id: budgetId,
        categoryId: catId,
        month: null,
        isRecurringMonthly: true,
        limitMinor: 500000,
        currency: 'INR',
      });

    const ruleId = ulid();
    await userA.agent
      .post('/api/recurring')
      .set('X-Requested-With', 'FinManager')
      .send({
        id: ruleId,
        type: 'expense',
        amountMinor: 120000,
        currency: 'INR',
        categoryId: catId,
        paymentMode: 'NetBanking',
        description: 'A Secret Rule',
        frequency: 'monthly',
        interval: 1,
        startDate: '2026-12-01',
      });

    // 2. Budgets isolation
    expect((await userB.agent.get(`/api/budgets/${budgetId}`)).status).toBe(404);
    expect(
      (
        await userB.agent
          .patch(`/api/budgets/${budgetId}`)
          .set('X-Requested-With', 'FinManager')
          .send({ limitMinor: 1 })
      ).status,
    ).toBe(404);
    expect(
      (
        await userB.agent
          .delete(`/api/budgets/${budgetId}`)
          .set('X-Requested-With', 'FinManager')
      ).status,
    ).toBe(404);

    // 3. Recurring rules isolation
    const listRulesB = await userB.agent.get('/api/recurring');
    expect(listRulesB.body.items).toHaveLength(0);
    expect(
      (
        await userB.agent
          .patch(`/api/recurring/${ruleId}`)
          .set('X-Requested-With', 'FinManager')
          .send({ isPaused: true })
      ).status,
    ).toBe(404);
    expect(
      (
        await userB.agent
          .delete(`/api/recurring/${ruleId}`)
          .set('X-Requested-With', 'FinManager')
      ).status,
    ).toBe(404);

    // 4. Sync pull & push isolation
    const pullB = await userB.agent.get('/api/sync/pull?cursor=0');
    expect(pullB.body.changes.transactions).toHaveLength(0);
    expect(pullB.body.changes.budgets).toHaveLength(0);
    expect(pullB.body.changes.recurringRules).toHaveLength(0);

    const pushAttack = await userB.agent
      .post('/api/sync/push')
      .set('X-Requested-With', 'FinManager')
      .send({
        ops: [
          {
            opId: ulid(),
            entity: 'recurringRule',
            entityId: ruleId,
            operation: 'delete',
            payload: {},
            clientUpdatedAt: '2026-12-28T15:00:00.000Z',
            createdAt: '2026-12-28T15:00:00.000Z',
          },
        ],
      });
    expect(pushAttack.body.results[0].status).toBe('error');

    // 5. Export isolation
    const csvB = await userB.agent.get('/api/export/csv');
    expect(csvB.text).not.toContain('A Secret Transaction');
    const jsonB = await userB.agent.get('/api/export/json');
    const parsedJsonB = JSON.parse(jsonB.text) as { transactions: unknown[] };
    expect(parsedJsonB.transactions).toHaveLength(0);
  });

  it('strips NoSQL $ operators from request body and query', async () => {
    const { userA } = await createTwoTestUsers(app);
    const res = await userA.agent
      .post('/api/auth/login')
      .set('X-Requested-With', 'FinManager')
      .send({
        email: { $ne: '' },
        password: { $gt: '' },
      });
    // Sanitized to {} -> fails Zod validation with 400 rather than querying Mongo with $ne
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});
