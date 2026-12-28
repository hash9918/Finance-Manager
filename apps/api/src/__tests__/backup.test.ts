import ExcelJS from 'exceljs';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { ulid } from 'ulid';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { BudgetModel } from '../models/Budget.js';
import { CategoryModel } from '../models/Category.js';
import { RefreshTokenModel } from '../models/RefreshToken.js';
import { SyncCounterModel } from '../models/SyncCounter.js';
import { TransactionModel } from '../models/Transaction.js';
import { UserModel } from '../models/User.js';
import { createTwoTestUsers } from './helpers/authHelper.js';

describe('Data Portability: Export & Backup Restore', () => {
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
    ]);
  });

  afterAll(async () => {
    await disconnectDatabase();
    if (mongoServer) {
      await mongoServer.stop();
    }
  });

  it('restoring the same file twice in merge mode adds nothing the second time', async () => {
    const { userA } = await createTwoTestUsers(app);
    const catId = ulid();
    const txId = ulid();
    const budgetId = ulid();

    const backup = {
      schemaVersion: 1,
      exportedAt: '2026-12-28T10:00:00.000Z',
      user: { name: 'Alice', defaultCurrency: 'INR' },
      categories: [
        {
          id: catId,
          name: 'Custom Travel',
          icon: 'Plane',
          color: '#0EA5E9',
          type: 'expense',
          isDefault: false,
          updatedAt: '2026-12-28T10:00:00.000Z',
        },
      ],
      transactions: [
        {
          id: txId,
          type: 'expense',
          amountMinor: 250000,
          currency: 'INR',
          categoryId: catId,
          paymentMode: 'Card',
          occurredAt: '2026-12-20T12:00:00.000Z',
          description: 'Flight ticket',
          tags: ['trip'],
          updatedAt: '2026-12-28T10:00:00.000Z',
        },
      ],
      budgets: [
        {
          id: budgetId,
          categoryId: catId,
          month: null,
          isRecurringMonthly: true,
          limitMinor: 1000000,
          currency: 'INR',
          updatedAt: '2026-12-28T10:00:00.000Z',
        },
      ],
      recurringRules: [],
    };

    const first = await userA.agent
      .post('/api/backup/restore')
      .set('X-Requested-With', 'FinManager')
      .send({ mode: 'merge', dryRun: false, backup });
    expect(first.status).toBe(200);
    expect(first.body.added).toEqual({ categories: 1, transactions: 1, budgets: 1 });

    const second = await userA.agent
      .post('/api/backup/restore')
      .set('X-Requested-With', 'FinManager')
      .send({ mode: 'merge', dryRun: false, backup });
    expect(second.status).toBe(200);
    expect(second.body.added).toEqual({ categories: 0, transactions: 0, budgets: 0 });
    expect(second.body.skippedDuplicates).toEqual({ categories: 1, transactions: 1, budgets: 1 });
  });

  it('ignores foreign userId and foreign record IDs without touching User B data', async () => {
    const { userA, userB } = await createTwoTestUsers(app);

    const catBId = ulid();
    const txBId = ulid();
    await userB.agent
      .post('/api/categories')
      .set('X-Requested-With', 'FinManager')
      .send({ id: catBId, name: 'Secret B', icon: 'Tag', color: '#EF4444', type: 'expense' });
    await userB.agent
      .post('/api/transactions')
      .set('X-Requested-With', 'FinManager')
      .send({
        id: txBId,
        type: 'expense',
        amountMinor: 99900,
        currency: 'INR',
        categoryId: catBId,
        paymentMode: 'UPI',
        occurredAt: '2026-12-25T10:00:00.000Z',
        description: 'B Private Tx',
      });

    // User A restores a file containing User B's userId and User B's record IDs
    const backup = {
      schemaVersion: 1,
      exportedAt: '2026-12-28T10:00:00.000Z',
      user: { id: userB.user.id, name: 'Spoofed', defaultCurrency: 'INR' },
      categories: [
        {
          id: catBId,
          userId: userB.user.id,
          name: 'Imported Copy',
          icon: 'Tag',
          color: '#10B981',
          type: 'expense',
        },
      ],
      transactions: [
        {
          id: txBId,
          userId: userB.user.id,
          type: 'expense',
          amountMinor: 12300,
          currency: 'INR',
          categoryId: catBId,
          paymentMode: 'Cash',
          occurredAt: '2026-12-26T10:00:00.000Z',
          description: 'Copied into A',
        },
      ],
      budgets: [],
      recurringRules: [],
    };

    const res = await userA.agent
      .post('/api/backup/restore')
      .set('X-Requested-With', 'FinManager')
      .send({ mode: 'merge', dryRun: false, backup });
    expect(res.status).toBe(200);
    expect(res.body.added.categories).toBe(1);
    expect(res.body.added.transactions).toBe(1);

    // User B's records remain completely untouched
    const catB = await CategoryModel.findById(catBId);
    const txB = await TransactionModel.findById(txBId);
    expect(catB?.userId).toBe(userB.user.id);
    expect(catB?.name).toBe('Secret B');
    expect(txB?.userId).toBe(userB.user.id);
    expect(txB?.amountMinor).toBe(99900);
  });

  it('rejects malformed backup or unknown schemaVersion without partial writes', async () => {
    const { userA } = await createTwoTestUsers(app);
    const beforeCats = await CategoryModel.countDocuments({ userId: userA.user.id });

    const badVersion = await userA.agent
      .post('/api/backup/restore')
      .set('X-Requested-With', 'FinManager')
      .send({
        mode: 'merge',
        dryRun: false,
        backup: {
          schemaVersion: 99,
          exportedAt: '2026-12-28T10:00:00.000Z',
          user: { name: 'A', defaultCurrency: 'INR' },
          categories: [{ id: ulid(), name: 'Should Not Write', icon: 'Tag', color: '#6366F1', type: 'expense' }],
          transactions: [],
        },
      });
    expect(badVersion.status).toBe(400);

    const badTx = await userA.agent
      .post('/api/backup/restore')
      .set('X-Requested-With', 'FinManager')
      .send({
        mode: 'merge',
        dryRun: false,
        backup: {
          schemaVersion: 1,
          exportedAt: '2026-12-28T10:00:00.000Z',
          user: { name: 'A', defaultCurrency: 'INR' },
          categories: [{ id: ulid(), name: 'Should Not Write', icon: 'Tag', color: '#6366F1', type: 'expense' }],
          transactions: [
            {
              id: ulid(),
              type: 'expense',
              amountMinor: -500, // invalid!
              currency: 'INR',
              categoryId: 'c1',
              paymentMode: 'UPI',
              occurredAt: '2026-12-28T10:00:00.000Z',
            },
          ],
        },
      });
    expect(badTx.status).toBe(400);

    const afterCats = await CategoryModel.countDocuments({ userId: userA.user.id });
    expect(afterCats).toBe(beforeCats);
  });

  it('exports csv, json, xlsx, and pdf for the authenticated user', async () => {
    const { userA } = await createTwoTestUsers(app);

    const csv = await userA.agent.get('/api/export/csv');
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toContain('text/csv');

    const json = await userA.agent.get('/api/export/json');
    expect(json.status).toBe(200);
    expect(json.headers['content-type']).toContain('application/json');

    const xlsx = await userA.agent.get('/api/export/xlsx');
    expect(xlsx.status).toBe(200);
    expect(xlsx.headers['content-type']).toContain('spreadsheetml.sheet');

    const pdf = await userA.agent.get('/api/export/pdf');
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');
  });

  it('parses an Excel (.xlsx) file and restores its transactions idempotently', async () => {
    const { userA } = await createTwoTestUsers(app);

    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet('Transactions');
    sheet.addRow(['Date', 'Type', 'Category', 'Amount', 'Payment Mode', 'Description']);
    sheet.addRow(['2026-12-22', 'expense', 'Food', 350.5, 'UPI', 'Masala Chai']);
    const buf = Buffer.from(await wb.xlsx.writeBuffer());

    const parseRes = await userA.agent
      .post('/api/backup/parse-xlsx')
      .set('X-Requested-With', 'FinManager')
      .send({ base64: buf.toString('base64') });
    expect(parseRes.status).toBe(200);
    expect(parseRes.body.backup.transactions).toHaveLength(1);
    expect(parseRes.body.backup.transactions[0].amountMinor).toBe(35050);

    const restore1 = await userA.agent
      .post('/api/backup/restore')
      .set('X-Requested-With', 'FinManager')
      .send({ mode: 'merge', dryRun: false, backup: parseRes.body.backup });
    expect(restore1.status).toBe(200);
    expect(restore1.body.added.transactions).toBe(1);

    const restore2 = await userA.agent
      .post('/api/backup/restore')
      .set('X-Requested-With', 'FinManager')
      .send({ mode: 'merge', dryRun: false, backup: parseRes.body.backup });
    expect(restore2.status).toBe(200);
    expect(restore2.body.added.transactions).toBe(0);
    expect(restore2.body.skippedDuplicates.transactions).toBe(1);

    const badXlsx = await userA.agent
      .post('/api/backup/parse-xlsx')
      .set('X-Requested-With', 'FinManager')
      .send({ base64: Buffer.from('not-an-excel-file').toString('base64') });
    expect(badXlsx.status).toBe(400);
  });
});
