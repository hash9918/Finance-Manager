import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AUTH_OWNER_META_KEY,
  clearLocalDatabase,
  db,
  deleteQuarantinedDataForUser,
  ensureLocalDatabaseOwner,
  resetLocalDatabaseCompletely,
  restoreQuarantinedDataForUser,
  type OutboxEntry,
} from '../db/database';
import {
  createDexieCategoryRepository,
  createDexieTransactionRepository,
} from '../repositories/dexieRepositories';
import { pushOutbox } from '../sync/syncEngine';

const USER_A = '01ARZ3NDEKTSV4RRFFQ69G5FAA';
const USER_B = '01ARZ3NDEKTSV4RRFFQ69G5FBB';
const USER_C = '01ARZ3NDEKTSV4RRFFQ69G5FCC';

async function seedUserTransaction(
  userId: string,
  id: string,
  deletedAt: string | null = null,
) {
  await db.transactions.put({
    id,
    userId,
    type: 'expense',
    amountMinor: 12500,
    currency: 'INR',
    categoryId: 'cat-food',
    paymentMode: 'UPI',
    occurredAt: '2026-01-15T10:00:00.000Z',
    description: 'Lunch',
    tags: [],
    hash: `hash-${id}`,
    createdAt: '2026-01-15T10:00:00.000Z',
    updatedAt: '2026-01-15T10:00:00.000Z',
    deletedAt,
    syncState: 'pending',
  });
}

function makeOutboxOp(
  opId: string,
  entity: OutboxEntry['entity'],
  entityId: string,
  operation: OutboxEntry['operation'] = 'upsert',
): OutboxEntry {
  return {
    opId,
    entity,
    entityId,
    operation,
    payload: operation === 'delete' ? {} : { description: 'Lunch' },
    clientUpdatedAt: '2026-01-15T10:00:00.000Z',
    createdAt: '2026-01-15T10:00:00.000Z',
    attempts: 0,
    lastError: null,
  };
}

describe('IndexedDB legacy migration & account isolation', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    await resetLocalDatabaseCompletely();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('1. preserves legacy same-user records and pending outbox when AUTH_OWNER_META_KEY is missing', async () => {
    await seedUserTransaction(USER_A, 'tx-legacy-a');
    await db.outbox.put(makeOutboxOp('op-legacy-a', 'transaction', 'tx-legacy-a'));
    await db.syncMeta.put({ key: 'default', cursor: 17, lastSyncAt: '2026-01-15T10:00:00.000Z' });

    await ensureLocalDatabaseOwner(USER_A);

    expect(await db.transactions.get('tx-legacy-a')).toBeDefined();
    expect(await db.outbox.get('op-legacy-a')).toBeDefined();
    expect((await db.syncMeta.get('default'))?.cursor).toBe(17);
    expect(await db.quarantine.count()).toBe(0);
    expect((await db.syncMeta.get(AUTH_OWNER_META_KEY))?.ownerUserId).toBe(USER_A);
  });

  it('2. isolates different-user records into quarantine without silently destroying them', async () => {
    await ensureLocalDatabaseOwner(USER_A);
    await seedUserTransaction(USER_A, 'tx-a-1');
    await db.outbox.put(makeOutboxOp('op-a-1', 'transaction', 'tx-a-1'));

    await ensureLocalDatabaseOwner(USER_B);

    expect(await db.transactions.count()).toBe(0);
    expect(await db.outbox.count()).toBe(0);
    expect((await db.syncMeta.get(AUTH_OWNER_META_KEY))?.ownerUserId).toBe(USER_B);

    const quarantined = await db.quarantine.toArray();
    expect(quarantined).toHaveLength(2);
    expect(quarantined.every((q) => q.ownerUserId === USER_A)).toBe(true);
    expect(quarantined.every((q) => q.triggeredByUserId === USER_B)).toBe(true);
    expect(quarantined.every((q) => q.migrationContext === 'account_switch')).toBe(true);
    expect(quarantined.every((q) => q.reason === 'different_owner')).toBe(true);
  });

  it('3. isolates mixed-ownership legacy records into quarantine', async () => {
    await seedUserTransaction(USER_A, 'tx-a-mix');
    await seedUserTransaction(USER_B, 'tx-b-mix');
    await db.outbox.put(makeOutboxOp('op-a-mix', 'transaction', 'tx-a-mix'));

    await ensureLocalDatabaseOwner(USER_A);

    expect(await db.transactions.count()).toBe(0);
    expect(await db.outbox.count()).toBe(0);
    const quarantined = await db.quarantine.toArray();
    expect(quarantined).toHaveLength(3);
    expect(quarantined.every((q) => q.reason === 'mixed_ownership')).toBe(true);
  });

  it('4. isolates unknown outbox ownership instead of inferring from current user', async () => {
    await seedUserTransaction(USER_A, 'tx-a-known');
    // Outbox entry whose entityId does not exist in any local entity table
    await db.outbox.put(makeOutboxOp('op-orphan', 'transaction', 'tx-missing-entity'));

    await ensureLocalDatabaseOwner(USER_A);

    expect(await db.transactions.count()).toBe(0);
    expect(await db.outbox.count()).toBe(0);
    const quarantined = await db.quarantine.toArray();
    expect(quarantined.some((q) => q.recordId === 'op-orphan' && q.ownerUserId === 'unknown')).toBe(
      true,
    );
    expect(quarantined.every((q) => q.reason === 'unknown_ownership')).toBe(true);
  });

  it('5. attributes delete outbox operations via soft-deleted entity userId', async () => {
    await seedUserTransaction(USER_A, 'tx-deleted-a', '2026-01-16T00:00:00.000Z');
    await db.outbox.put(makeOutboxOp('op-del-a', 'transaction', 'tx-deleted-a', 'delete'));

    await ensureLocalDatabaseOwner(USER_A);

    expect(await db.outbox.get('op-del-a')).toBeDefined();
    expect(await db.quarantine.count()).toBe(0);
    expect((await db.syncMeta.get(AUTH_OWNER_META_KEY))?.ownerUserId).toBe(USER_A);
  });

  it('6 & 7. rolls back transaction on interruption/failure and recovers cleanly on retry', async () => {
    await seedUserTransaction(USER_A, 'tx-a-rollback');
    await db.outbox.put(makeOutboxOp('op-a-rollback', 'transaction', 'tx-a-rollback'));

    const putSpy = vi
      .spyOn(db.syncMeta, 'put')
      .mockRejectedValueOnce(new Error('Simulated storage failure'));

    await expect(ensureLocalDatabaseOwner(USER_B)).rejects.toThrow('Simulated storage failure');
    expect(putSpy).toHaveBeenCalledTimes(1);

    // Transaction rolled back: original records remain intact, no quarantine partial state, no owner written
    expect(await db.transactions.count()).toBe(1);
    expect(await db.outbox.count()).toBe(1);
    expect(await db.quarantine.count()).toBe(0);
    expect(await db.syncMeta.get(AUTH_OWNER_META_KEY)).toBeUndefined();

    // Recovery succeeds on next attempt
    putSpy.mockRestore();
    await ensureLocalDatabaseOwner(USER_B);
    expect(await db.transactions.count()).toBe(0);
    expect(await db.outbox.count()).toBe(0);
    expect(await db.quarantine.count()).toBe(2);
    expect((await db.syncMeta.get(AUTH_OWNER_META_KEY))?.ownerUserId).toBe(USER_B);
  });

  it('8. serializes concurrent ownership checks via Web Locks / mutex', async () => {
    const lockCalls: string[] = [];
    let queue = Promise.resolve();
    vi.stubGlobal('navigator', {
      locks: {
        request: (name: string, _opts: LockOptions, cb: () => Promise<void>) => {
          lockCalls.push(name);
          const next = queue.then(cb, cb);
          queue = next.then(
            () => undefined,
            () => undefined,
          );
          return next;
        },
      },
    });

    await seedUserTransaction(USER_A, 'tx-concurrent');

    await Promise.all([
      ensureLocalDatabaseOwner(USER_A),
      ensureLocalDatabaseOwner(USER_B),
    ]);

    expect(lockCalls).toEqual(['finmanager-db-ownership', 'finmanager-db-ownership']);
    expect((await db.syncMeta.get(AUTH_OWNER_META_KEY))?.ownerUserId).toBe(USER_B);
    expect(await db.quarantine.count()).toBe(1);
  });

  it('9. quarantined records never reach sync push', async () => {
    await ensureLocalDatabaseOwner(USER_A);
    await seedUserTransaction(USER_A, 'tx-a-push');
    await db.outbox.put(makeOutboxOp('op-a-push', 'transaction', 'tx-a-push'));

    await ensureLocalDatabaseOwner(USER_B);

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ results: [], cursor: 0 }), { status: 200 }),
    );

    const pushResult = await pushOutbox(db);
    expect(pushResult.syncedCount).toBe(0);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(await db.quarantine.count()).toBe(2);
  });

  it('10. new account cannot read another account quarantined data via repositories', async () => {
    await ensureLocalDatabaseOwner(USER_A);
    await seedUserTransaction(USER_A, 'tx-a-secret');
    await db.categories.put({
      id: 'cat-a-secret',
      userId: USER_A,
      name: 'Secret Category',
      icon: 'Tag',
      color: '#6366F1',
      type: 'expense',
      isDefault: false,
      createdAt: '2026-01-15T10:00:00.000Z',
      updatedAt: '2026-01-15T10:00:00.000Z',
      deletedAt: null,
    });

    await ensureLocalDatabaseOwner(USER_B);

    const txRepo = createDexieTransactionRepository(db, () => USER_B);
    const catRepo = createDexieCategoryRepository(db, () => USER_B);

    const txList = await txRepo.list({});
    const catList = await catRepo.list();
    expect(txList.items).toHaveLength(0);
    expect(catList).toHaveLength(0);
    expect(await db.quarantine.count()).toBe(2);
  });

  it('11. existing known owner remains completely unaffected', async () => {
    await ensureLocalDatabaseOwner(USER_A);
    await seedUserTransaction(USER_A, 'tx-a-stay');
    await db.outbox.put(makeOutboxOp('op-a-stay', 'transaction', 'tx-a-stay'));
    await db.syncMeta.put({ key: 'default', cursor: 99, lastSyncAt: '2026-01-15T10:00:00.000Z' });

    await ensureLocalDatabaseOwner(USER_A);

    expect(await db.transactions.get('tx-a-stay')).toBeDefined();
    expect(await db.outbox.get('op-a-stay')).toBeDefined();
    expect((await db.syncMeta.get('default'))?.cursor).toBe(99);
    expect(await db.quarantine.count()).toBe(0);
  });

  it('12. ordinary logout preserves other accounts quarantine while explicit destructive reset clears it', async () => {
    await ensureLocalDatabaseOwner(USER_A);
    await seedUserTransaction(USER_A, 'tx-a-quarantine');
    await db.outbox.put(makeOutboxOp('op-a-quarantine', 'transaction', 'tx-a-quarantine'));

    // Account B signs in -> Account A's records are quarantined
    await ensureLocalDatabaseOwner(USER_B);
    expect(await db.quarantine.count()).toBe(2);

    // Account B logs out (ordinary clearLocalDatabase) -> active tables cleared, Account A's quarantine preserved
    await clearLocalDatabase();
    expect(await db.transactions.count()).toBe(0);
    expect(await db.outbox.count()).toBe(0);
    expect(await db.syncMeta.get(AUTH_OWNER_META_KEY)).toBeUndefined();
    expect(await db.quarantine.count()).toBe(2);

    // Account C signs in -> cannot access Account A's quarantined data
    await ensureLocalDatabaseOwner(USER_C);
    const txRepoC = createDexieTransactionRepository(db, () => USER_C);
    expect((await txRepoC.list({})).items).toHaveLength(0);
    expect(await db.quarantine.count()).toBe(2);

    // Explicit destructive reset clears all 7 tables including quarantine
    await resetLocalDatabaseCompletely();
    expect(await db.quarantine.count()).toBe(0);
  });

  it('13. Account A can recover its own quarantined data safely while unknown records stay quarantined', async () => {
    await ensureLocalDatabaseOwner(USER_A);
    await seedUserTransaction(USER_A, 'tx-a-recover');
    await db.outbox.put(makeOutboxOp('op-a-recover', 'transaction', 'tx-a-recover'));
    await db.quarantine.put({
      id: 'q-unknown-1',
      ownerUserId: 'unknown',
      triggeredByUserId: USER_B,
      migrationContext: 'legacy_migration',
      sourceTable: 'outbox',
      recordId: 'op-unknown-1',
      data: makeOutboxOp('op-unknown-1', 'transaction', 'tx-missing') as unknown as Record<
        string,
        unknown
      >,
      quarantinedAt: '2026-01-15T10:00:00.000Z',
      reason: 'unknown_ownership',
    });

    // Switch to Account B -> quarantines Account A's data
    await ensureLocalDatabaseOwner(USER_B);
    expect(await db.quarantine.count()).toBe(3);

    // Account B cannot restore Account A's quarantine (owner check passes only for Account B's own)
    const resB = await restoreQuarantinedDataForUser(USER_B);
    expect(resB).toEqual({ restoredCount: 0, skippedConflictCount: 0 });
    expect(await db.quarantine.count()).toBe(3);

    // Account A authenticates -> ensures ownership, then restores only Account A's records
    await ensureLocalDatabaseOwner(USER_A);
    const resA = await restoreQuarantinedDataForUser(USER_A);
    expect(resA).toEqual({ restoredCount: 2, skippedConflictCount: 0 });
    expect(await db.transactions.get('tx-a-recover')).toBeDefined();
    expect(await db.outbox.get('op-a-recover')).toBeDefined();

    // Unknown record remains quarantined and never enters outbox
    expect(await db.quarantine.count()).toBe(1);
    expect(await db.outbox.get('op-unknown-1')).toBeUndefined();
  });

  it('14. restoration preserves newer active records, skips duplicate outbox ops, and rolls back on failure', async () => {
    await ensureLocalDatabaseOwner(USER_A);
    await seedUserTransaction(USER_A, 'tx-conflict');
    await seedUserTransaction(USER_A, 'tx-restorable');
    await db.outbox.put(makeOutboxOp('op-dup', 'transaction', 'tx-conflict'));

    // Account B signs in -> quarantines Account A's records (3 entries)
    await ensureLocalDatabaseOwner(USER_B);

    // Account A signs back in and already has a NEWER active transaction and duplicate outbox op
    await ensureLocalDatabaseOwner(USER_A);
    await db.transactions.put({
      id: 'tx-conflict',
      userId: USER_A,
      type: 'expense',
      amountMinor: 99900,
      currency: 'INR',
      categoryId: 'cat-food',
      paymentMode: 'UPI',
      occurredAt: '2026-01-15T10:00:00.000Z',
      description: 'Newer active lunch',
      tags: [],
      hash: 'hash-newer',
      createdAt: '2026-01-15T10:00:00.000Z',
      updatedAt: '2026-01-20T10:00:00.000Z',
      deletedAt: null,
      syncState: 'synced',
    });
    await db.outbox.put(makeOutboxOp('op-dup', 'transaction', 'tx-conflict'));

    // Failed restore rolls back without restoring partial records or losing quarantined records
    const bulkDeleteSpy = vi
      .spyOn(db.quarantine, 'bulkDelete')
      .mockRejectedValueOnce(new Error('Restore failed'));
    await expect(restoreQuarantinedDataForUser(USER_A)).rejects.toThrow('Restore failed');
    bulkDeleteSpy.mockRestore();
    expect(await db.transactions.get('tx-restorable')).toBeUndefined();
    expect(await db.quarantine.count()).toBe(3);

    // Successful restore restores tx-restorable and leaves newer transaction & duplicate outbox op untouched & quarantined
    const result = await restoreQuarantinedDataForUser(USER_A);
    expect(result).toEqual({ restoredCount: 1, skippedConflictCount: 2 });
    expect(await db.transactions.get('tx-restorable')).toBeDefined();
    expect((await db.transactions.get('tx-conflict'))?.description).toBe('Newer active lunch');
    expect(await db.outbox.count()).toBe(1);
    expect(await db.quarantine.count()).toBe(2);
  });

  it('15. deleting Account B removes Account B quarantine without erasing Account A quarantine', async () => {
    await ensureLocalDatabaseOwner(USER_A);
    await seedUserTransaction(USER_A, 'tx-a-keep');
    await ensureLocalDatabaseOwner(USER_B);
    await seedUserTransaction(USER_B, 'tx-b-del');
    await ensureLocalDatabaseOwner(USER_C);

    // Both A and B have quarantined records
    expect(await db.quarantine.where('ownerUserId').equals(USER_A).count()).toBe(1);
    expect(await db.quarantine.where('ownerUserId').equals(USER_B).count()).toBe(1);

    // Deleting Account B removes only Account B's quarantine
    await clearLocalDatabase();
    await deleteQuarantinedDataForUser(USER_B);

    expect(await db.quarantine.where('ownerUserId').equals(USER_B).count()).toBe(0);
    expect(await db.quarantine.where('ownerUserId').equals(USER_A).count()).toBe(1);
  });
});
