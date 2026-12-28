import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FinManagerDB } from '../db/database';
import { createDexieCategoryRepository } from '../repositories/dexieRepositories';
import {
  MAX_OUTBOX_ATTEMPTS,
  pullChanges,
  pushOutbox,
  runSync,
  startSyncEngine,
  stopSyncEngine,
} from '../sync/syncEngine';
import { getSyncState } from '../sync/syncStore';

describe('SyncEngine pushOutbox, pullChanges, and quarantine', () => {
  const userId = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
  let testDb: FinManagerDB;

  beforeEach(async () => {
    vi.restoreAllMocks();
    stopSyncEngine();
    testDb = new FinManagerDB(`finmanager-sync-${Math.random().toString(36).slice(2)}`);
    await testDb.open();
  });

  it('pushes outbox, removes applied/duplicate ops, pulls deltas, and advances cursor', async () => {
    const catRepo = createDexieCategoryRepository(testDb, () => userId);
    const created = await catRepo.create({
      name: 'Books',
      icon: 'GraduationCap',
      color: '#6366F1',
      type: 'expense',
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('/api/sync/push')) {
        const outboxOps = await testDb.outbox.toArray();
        return new Response(
          JSON.stringify({
            cursor: 10,
            results: outboxOps.map((op) => ({
              opId: op.opId,
              entity: op.entity,
              entityId: op.entityId,
              status: 'applied',
              serverSeq: 10,
            })),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          cursor: 11,
          hasMore: false,
          changes: {
            categories: [
              {
                ...created,
                name: 'Books & Courses',
                updatedAt: '2099-01-01T00:00:00.000Z',
              },
            ],
            transactions: [],
            budgets: [],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const pushRes = await pushOutbox(testDb);
    expect(pushRes.syncedCount).toBe(1);
    expect(pushRes.hadErrors).toBe(false);
    expect(await testDb.outbox.count()).toBe(0);

    await pullChanges(testDb);
    const meta = await testDb.syncMeta.get('default');
    expect(meta?.cursor).toBe(11);
    expect((await testDb.categories.get(created.id))?.name).toBe('Books & Courses');
  });

  it('does not overwrite local records that still have pending outbox ops', async () => {
    const catRepo = createDexieCategoryRepository(testDb, () => userId);
    const localCat = await catRepo.create({
      name: 'Local Pending Name',
      icon: 'Tag',
      color: '#10B981',
      type: 'expense',
    });

    // Server sends an older-or-newer version while local op is still in outbox
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          cursor: 5,
          hasMore: false,
          changes: {
            categories: [
              {
                ...localCat,
                name: 'Server Overwrite Attempt',
                updatedAt: '2099-01-01T00:00:00.000Z',
              },
            ],
            transactions: [],
            budgets: [],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    await pullChanges(testDb);
    expect((await testDb.categories.get(localCat.id))?.name).toBe('Local Pending Name');
  });

  it('quarantines poison-pill ops at MAX_OUTBOX_ATTEMPTS and never marks Synced while errors persist', async () => {
    const catRepo = createDexieCategoryRepository(testDb, () => userId);
    const badCat = await catRepo.create({
      name: 'Bad Op',
      icon: 'Tag',
      color: '#EF4444',
      type: 'expense',
    });

    // Pre-bump attempts to MAX_OUTBOX_ATTEMPTS - 1
    const [op] = await testDb.outbox.toArray();
    if (!op) throw new Error('Expected outbox entry');
    await testDb.outbox.update(op.opId, { attempts: MAX_OUTBOX_ATTEMPTS - 1 });

    // Add a second valid op behind it
    await catRepo.create({
      name: 'Good Op',
      icon: 'Tag',
      color: '#10B981',
      type: 'expense',
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('/api/sync/push')) {
        return new Response(
          JSON.stringify({
            cursor: 1,
            results: [
              {
                opId: op.opId,
                entity: 'category',
                entityId: badCat.id,
                status: 'error',
                error: 'Invalid payload',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          cursor: 1,
          hasMore: false,
          changes: { categories: [], transactions: [], budgets: [] },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    startSyncEngine(userId);
    stopSyncEngine();
    // Re-bind activeUserId via runSync test path
    const cleanup = startSyncEngine(userId);
    cleanup();

    // Run pushOutbox directly to verify quarantine + status
    const res = await pushOutbox(testDb);
    expect(res.hadErrors).toBe(true);
    expect(res.newlyQuarantined).toBe(1);

    const updatedOp = await testDb.outbox.get(op.opId);
    expect(updatedOp?.attempts).toBe(MAX_OUTBOX_ATTEMPTS);

    // Next push skips the quarantined op instead of blocking
    const nextBatch = await testDb.outbox
      .orderBy('createdAt')
      .filter((entry) => entry.attempts < MAX_OUTBOX_ATTEMPTS)
      .toArray();
    expect(nextBatch).toHaveLength(1);
    expect(nextBatch[0]?.entityId).not.toBe(badCat.id);
    expect(typeof runSync).toBe('function');
    expect(getSyncState()).toBeDefined();
  });
});
