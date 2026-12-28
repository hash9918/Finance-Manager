import Dexie from 'dexie';
import { describe, expect, it } from 'vitest';
import { FinManagerDB } from '../db/database';

describe('Dexie schema migration (v1 -> v2 -> v3)', () => {
  it('upgrades v1 database records and backfills tags and syncState', async () => {
    const dbName = `finmanager-mig-${Math.random().toString(36).slice(2)}`;

    // Create a v1 database and insert a legacy transaction without tags or syncState
    const v1 = new Dexie(dbName);
    v1.version(1).stores({
      categories: 'id, userId, type, deletedAt, updatedAt',
      transactions: 'id, userId, categoryId, type, paymentMode, occurredAt, deletedAt, updatedAt',
      budgets: 'id, userId, categoryId, month, deletedAt, updatedAt',
      recurringRules: 'id, userId, nextRunAt, deletedAt, updatedAt',
      outbox: 'opId, entity, entityId, operation, createdAt, attempts',
      syncMeta: 'key',
    });
    await v1.open();
    await v1.table('transactions').put({
      id: '01ARZ3NDEKTSV4RRFFQ69G5FAV',
      userId: 'u1',
      type: 'expense',
      amountMinor: 15000,
      currency: 'INR',
      categoryId: 'c1',
      paymentMode: 'UPI',
      occurredAt: '2026-12-01T10:00:00.000Z',
      description: 'Legacy coffee',
      hash: 'abc',
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
      deletedAt: null,
    });
    v1.close();

    // Open with FinManagerDB (v3) -> runs v2 upgrade + v3 schema
    const upgraded = new FinManagerDB(dbName);
    await upgraded.open();

    const tx = await upgraded.transactions.get('01ARZ3NDEKTSV4RRFFQ69G5FAV');
    expect(tx).toBeDefined();
    expect(tx?.tags).toEqual([]);
    expect(tx?.syncState).toBe('synced');

    upgraded.close();
  });
});
