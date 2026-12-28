import { beforeEach, describe, expect, it } from 'vitest';
import { FinManagerDB } from '../db/database';
import {
  createDexieCategoryRepository,
  createDexieTransactionRepository,
} from '../repositories/dexieRepositories';

describe('Dexie repository + atomic outbox', () => {
  const userId = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
  let testDb: FinManagerDB;

  beforeEach(async () => {
    testDb = new FinManagerDB(`finmanager-test-${Math.random().toString(36).slice(2)}`);
    await testDb.open();
  });

  it('writes category and outbox entry atomically, updates, and soft-deletes', async () => {
    const catRepo = createDexieCategoryRepository(testDb, () => userId);

    const created = await catRepo.create({
      name: 'Travel',
      icon: 'Plane',
      color: '#0EA5E9',
      type: 'expense',
    });

    const listAfterCreate = await catRepo.list();
    expect(listAfterCreate).toHaveLength(1);
    expect(listAfterCreate[0]?.name).toBe('Travel');

    let outbox = await testDb.outbox.orderBy('createdAt').toArray();
    expect(outbox).toHaveLength(1);
    expect(outbox[0]).toMatchObject({
      entity: 'category',
      entityId: created.id,
      operation: 'upsert',
      attempts: 0,
    });

    // Update enqueues second outbox entry
    await catRepo.update(created.id, { name: 'Flights' });
    expect((await catRepo.list())[0]?.name).toBe('Flights');
    outbox = await testDb.outbox.toArray();
    expect(outbox).toHaveLength(2);

    // Soft-delete hides from list() and enqueues delete op
    await catRepo.remove(created.id);
    expect(await catRepo.list()).toHaveLength(0);
    const stored = await testDb.categories.get(created.id);
    expect(stored?.deletedAt).not.toBeNull();

    outbox = await testDb.outbox.toArray();
    expect(outbox).toHaveLength(3);
    expect(outbox.some((o) => o.operation === 'delete' && o.entityId === created.id)).toBe(true);
  });

  it('writes transactions and outbox entry atomically and filters locally', async () => {
    const catRepo = createDexieCategoryRepository(testDb, () => userId);
    const txRepo = createDexieTransactionRepository(testDb, () => userId);

    const food = await catRepo.create({
      name: 'Food',
      icon: 'Utensils',
      color: '#F97316',
      type: 'expense',
    });

    await txRepo.create({
      type: 'expense',
      amountMinor: 25000,
      currency: 'INR',
      categoryId: food.id,
      paymentMode: 'UPI',
      occurredAt: '2026-12-28T12:00:00.000Z',
      description: 'Masala Dosa',
      tags: ['breakfast'],
    });

    const page = await txRepo.list({ search: 'dosa' });
    expect(page.total).toBe(1);
    expect(page.items[0]?.amountMinor).toBe(25000);

    const outbox = await testDb.outbox.toArray();
    expect(outbox.some((o) => o.entity === 'transaction' && o.operation === 'upsert')).toBe(true);
  });
});
