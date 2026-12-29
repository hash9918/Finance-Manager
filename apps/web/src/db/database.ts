import Dexie, { type Table } from 'dexie';
import { ulid } from 'ulid';
import type {
  Budget,
  Category,
  RecurringRule,
  SyncEntity,
  SyncOperation,
  Transaction,
} from '@finmanager/shared';

export interface OutboxEntry {
  opId: string;
  entity: SyncEntity;
  entityId: string;
  operation: SyncOperation;
  payload: Record<string, unknown>;
  clientUpdatedAt: string;
  createdAt: string;
  attempts: number;
  lastError: string | null;
}

export interface SyncMetaRecord {
  key: string;
  cursor: number;
  lastSyncAt: string | null;
  ownerUserId?: string | null;
}

export interface LocalTransaction extends Transaction {
  syncState?: 'pending' | 'synced';
  occurrenceKey?: string;
}

export type QuarantineReason =
  | 'different_owner'
  | 'mixed_ownership'
  | 'unknown_ownership';

export type QuarantineMigrationContext = 'legacy_migration' | 'account_switch';

export interface QuarantineRecord {
  id: string;
  /** Original owner of the quarantined record, or 'unknown' if unattributable. */
  ownerUserId: string | 'unknown';
  /** Authenticated account ID that triggered the quarantine. */
  triggeredByUserId: string;
  /** Whether quarantine occurred during legacy upgrade or account switch. */
  migrationContext: QuarantineMigrationContext;
  sourceTable: 'categories' | 'transactions' | 'budgets' | 'recurringRules' | 'outbox';
  recordId: string;
  data: Record<string, unknown>;
  quarantinedAt: string;
  reason: QuarantineReason;
}

export const AUTH_OWNER_META_KEY = '__auth_owner__';
const DB_OWNERSHIP_LOCK_NAME = 'finmanager-db-ownership';

export class FinManagerDB extends Dexie {
  categories!: Table<Category, string>;
  transactions!: Table<LocalTransaction, string>;
  budgets!: Table<Budget, string>;
  recurringRules!: Table<RecurringRule, string>;
  outbox!: Table<OutboxEntry, string>;
  syncMeta!: Table<SyncMetaRecord, string>;
  quarantine!: Table<QuarantineRecord, string>;

  constructor(name = 'finmanager-db') {
    super(name);

    // Schema v1: Initial offline-first tables
    this.version(1).stores({
      categories: 'id, userId, type, deletedAt, updatedAt',
      transactions: 'id, userId, categoryId, type, paymentMode, occurredAt, deletedAt, updatedAt',
      budgets: 'id, userId, categoryId, month, deletedAt, updatedAt',
      recurringRules: 'id, userId, nextRunAt, deletedAt, updatedAt',
      outbox: 'opId, entity, entityId, operation, createdAt, attempts',
      syncMeta: 'key',
    });

    // Schema v2: Migration example adding compound indexes and backfilling defaults
    this.version(2)
      .stores({
        categories: 'id, userId, type, deletedAt, updatedAt, [userId+deletedAt], [userId+updatedAt]',
        transactions:
          'id, userId, categoryId, type, paymentMode, occurredAt, deletedAt, updatedAt, [userId+occurredAt], [userId+deletedAt], [userId+updatedAt]',
        budgets: 'id, userId, categoryId, month, deletedAt, updatedAt',
        recurringRules: 'id, userId, nextRunAt, deletedAt, updatedAt',
        outbox: 'opId, entity, entityId, operation, createdAt, attempts',
        syncMeta: 'key',
      })
      .upgrade(async (tx) => {
        await tx
          .table<LocalTransaction>('transactions')
          .toCollection()
          .modify((record) => {
            if (!Array.isArray(record.tags)) {
              record.tags = [];
            }
            if (!record.syncState) {
              record.syncState = 'synced';
            }
          });
      });

    // Schema v3: Align budgets table indexes with full Budget model (overall & recurring-monthly)
    this.version(3).stores({
      categories: 'id, userId, type, deletedAt, updatedAt, [userId+deletedAt], [userId+updatedAt]',
      transactions:
        'id, userId, categoryId, type, paymentMode, occurredAt, deletedAt, updatedAt, [userId+occurredAt], [userId+deletedAt], [userId+updatedAt]',
      budgets:
        'id, userId, categoryId, month, isRecurringMonthly, deletedAt, updatedAt, [userId+deletedAt], [userId+updatedAt]',
      recurringRules: 'id, userId, nextRunAt, deletedAt, updatedAt',
      outbox: 'opId, entity, entityId, operation, createdAt, attempts',
      syncMeta: 'key',
    });

    // Schema v4: Full recurringRules indexes and transaction occurrenceKey for idempotency
    this.version(4).stores({
      categories: 'id, userId, type, deletedAt, updatedAt, [userId+deletedAt], [userId+updatedAt]',
      transactions:
        'id, userId, categoryId, type, paymentMode, occurredAt, occurrenceKey, deletedAt, updatedAt, [userId+occurredAt], [userId+deletedAt], [userId+updatedAt]',
      budgets:
        'id, userId, categoryId, month, isRecurringMonthly, deletedAt, updatedAt, [userId+deletedAt], [userId+updatedAt]',
      recurringRules:
        'id, userId, nextRunAt, isPaused, deletedAt, updatedAt, [userId+deletedAt], [userId+updatedAt]',
      outbox: 'opId, entity, entityId, operation, createdAt, attempts',
      syncMeta: 'key',
    });

    // Schema v5: Add isolated quarantine store for legacy/cross-account records
    this.version(5).stores({
      categories: 'id, userId, type, deletedAt, updatedAt, [userId+deletedAt], [userId+updatedAt]',
      transactions:
        'id, userId, categoryId, type, paymentMode, occurredAt, occurrenceKey, deletedAt, updatedAt, [userId+occurredAt], [userId+deletedAt], [userId+updatedAt]',
      budgets:
        'id, userId, categoryId, month, isRecurringMonthly, deletedAt, updatedAt, [userId+deletedAt], [userId+updatedAt]',
      recurringRules:
        'id, userId, nextRunAt, isPaused, deletedAt, updatedAt, [userId+deletedAt], [userId+updatedAt]',
      outbox: 'opId, entity, entityId, operation, createdAt, attempts',
      syncMeta: 'key',
      quarantine: 'id, ownerUserId, sourceTable, recordId, quarantinedAt',
    });
  }
}

export const db = new FinManagerDB();

/**
 * Ordinary session cleanup (e.g. logout, data purge).
 * Clears only the six active tables and preserves `quarantine` so another
 * account's quarantined records are never destroyed on logout.
 */
export async function clearLocalDatabase(database: FinManagerDB = db): Promise<void> {
  await database.transaction(
    'rw',
    [
      database.categories,
      database.transactions,
      database.budgets,
      database.recurringRules,
      database.outbox,
      database.syncMeta,
    ],
    async () => {
      await Promise.all([
        database.categories.clear(),
        database.transactions.clear(),
        database.budgets.clear(),
        database.recurringRules.clear(),
        database.outbox.clear(),
        database.syncMeta.clear(),
      ]);
    },
  );
}

/**
 * Explicit destructive reset of all seven tables, including `quarantine`.
 * Use only for full local storage resets or test cleanup — never for ordinary logout.
 */
export async function resetLocalDatabaseCompletely(
  database: FinManagerDB = db,
): Promise<void> {
  await database.transaction(
    'rw',
    [
      database.categories,
      database.transactions,
      database.budgets,
      database.recurringRules,
      database.outbox,
      database.syncMeta,
      database.quarantine,
    ],
    async () => {
      await Promise.all([
        database.categories.clear(),
        database.transactions.clear(),
        database.budgets.clear(),
        database.recurringRules.clear(),
        database.outbox.clear(),
        database.syncMeta.clear(),
        database.quarantine.clear(),
      ]);
    },
  );
}

/**
 * Deletes only the quarantined records belonging to `userId` (used when `userId`
 * explicitly deletes their account), leaving other accounts' quarantine intact.
 */
export async function deleteQuarantinedDataForUser(
  userId: string,
  database: FinManagerDB = db,
): Promise<number> {
  if (!userId || userId === 'unknown') return 0;
  return database.quarantine.where('ownerUserId').equals(userId).delete();
}

let inTabOwnershipQueue: Promise<unknown> = Promise.resolve();

function runInTabSerialized<T>(task: () => Promise<T>): Promise<T> {
  const next = inTabOwnershipQueue.then(task, task);
  inTabOwnershipQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

function runWithOwnershipLock<T>(task: () => Promise<T>): Promise<T> {
  return runInTabSerialized(async () => {
    const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
    if (locks && typeof locks.request === 'function') {
      return (await locks.request(
        DB_OWNERSHIP_LOCK_NAME,
        { mode: 'exclusive' },
        async () => await task(),
      )) as T;
    }
    // Fallback without Web Locks: serializes within the current JS context only.
    // Browser IndexedDB 'rw' transactions still serialize overlapping writes across tabs.
    return task();
  });
}

function resolveOutboxEntryOwner(
  op: OutboxEntry,
  ownerMaps: Record<SyncEntity, Map<string, string>>,
): string | null {
  const mappedOwner = ownerMaps[op.entity]?.get(op.entityId);
  if (mappedOwner) {
    return mappedOwner;
  }
  const payloadUserId = op.payload?.['userId'];
  if (typeof payloadUserId === 'string' && payloadUserId.length > 0) {
    return payloadUserId;
  }
  return null;
}

/**
 * Ensures the local IndexedDB database is exclusively owned by `userId`.
 * Runs under an exclusive Web Lock (when available) + in-tab mutex and a single
 * atomic Dexie transaction:
 * - Same owner: preserves all existing local data and pending outbox entries.
 * - Legacy DB without owner metadata: preserves data if all records and outbox
 *   operations unambiguously belong to `userId`; otherwise quarantines records
 *   into `db.quarantine` before clearing active tables.
 * - Different owner: quarantines the previous account's records before clearing.
 */
export async function ensureLocalDatabaseOwner(
  userId: string,
  database: FinManagerDB = db,
): Promise<void> {
  await runWithOwnershipLock(async () => {
    await database.transaction(
      'rw',
      [
        database.categories,
        database.transactions,
        database.budgets,
        database.recurringRules,
        database.outbox,
        database.syncMeta,
        database.quarantine,
      ],
      async () => {
        const ownerRecord = await database.syncMeta.get(AUTH_OWNER_META_KEY);
        if (ownerRecord?.ownerUserId === userId) {
          return;
        }

        const [categories, transactions, budgets, recurringRules, outbox] = await Promise.all([
          database.categories.toArray(),
          database.transactions.toArray(),
          database.budgets.toArray(),
          database.recurringRules.toArray(),
          database.outbox.toArray(),
        ]);

        const hasRecords =
          categories.length > 0 ||
          transactions.length > 0 ||
          budgets.length > 0 ||
          recurringRules.length > 0 ||
          outbox.length > 0;

        if (!hasRecords) {
          await database.syncMeta.clear();
          await database.syncMeta.put({
            key: AUTH_OWNER_META_KEY,
            cursor: 0,
            lastSyncAt: null,
            ownerUserId: userId,
          });
          return;
        }

        const ownerMaps: Record<SyncEntity, Map<string, string>> = {
          category: new Map(categories.map((c) => [c.id, c.userId])),
          transaction: new Map(transactions.map((t) => [t.id, t.userId])),
          budget: new Map(budgets.map((b) => [b.id, b.userId])),
          recurringRule: new Map(recurringRules.map((r) => [r.id, r.userId])),
        };

        const entityOwners = new Set<string>();
        for (const c of categories) entityOwners.add(c.userId);
        for (const t of transactions) entityOwners.add(t.userId);
        for (const b of budgets) entityOwners.add(b.userId);
        for (const r of recurringRules) entityOwners.add(r.userId);

        const outboxOwners = new Set<string>();
        let hasUnknownOutbox = false;
        const resolvedOutboxOwners = new Map<string, string | null>();
        for (const op of outbox) {
          const opOwner = resolveOutboxEntryOwner(op, ownerMaps);
          resolvedOutboxOwners.set(op.opId, opOwner);
          if (opOwner) {
            outboxOwners.add(opOwner);
          } else {
            hasUnknownOutbox = true;
          }
        }

        const knownOwners = new Set<string>([...entityOwners, ...outboxOwners]);
        const isLegacySameUser =
          !ownerRecord?.ownerUserId &&
          !hasUnknownOutbox &&
          knownOwners.size === 1 &&
          knownOwners.has(userId);

        if (isLegacySameUser) {
          await database.syncMeta.put({
            key: AUTH_OWNER_META_KEY,
            cursor: 0,
            lastSyncAt: null,
            ownerUserId: userId,
          });
          return;
        }

        const migrationContext: QuarantineMigrationContext = ownerRecord?.ownerUserId
          ? 'account_switch'
          : 'legacy_migration';

        let reason: QuarantineReason = 'different_owner';
        if (hasUnknownOutbox) {
          reason = 'unknown_ownership';
        } else if (knownOwners.size > 1) {
          reason = 'mixed_ownership';
        }

        const quarantinedAt = new Date().toISOString();
        const quarantineEntries: QuarantineRecord[] = [];

        for (const c of categories) {
          quarantineEntries.push({
            id: ulid(),
            ownerUserId: c.userId,
            triggeredByUserId: userId,
            migrationContext,
            sourceTable: 'categories',
            recordId: c.id,
            data: c as unknown as Record<string, unknown>,
            quarantinedAt,
            reason,
          });
        }
        for (const t of transactions) {
          quarantineEntries.push({
            id: ulid(),
            ownerUserId: t.userId,
            triggeredByUserId: userId,
            migrationContext,
            sourceTable: 'transactions',
            recordId: t.id,
            data: t as unknown as Record<string, unknown>,
            quarantinedAt,
            reason,
          });
        }
        for (const b of budgets) {
          quarantineEntries.push({
            id: ulid(),
            ownerUserId: b.userId,
            triggeredByUserId: userId,
            migrationContext,
            sourceTable: 'budgets',
            recordId: b.id,
            data: b as unknown as Record<string, unknown>,
            quarantinedAt,
            reason,
          });
        }
        for (const r of recurringRules) {
          quarantineEntries.push({
            id: ulid(),
            ownerUserId: r.userId,
            triggeredByUserId: userId,
            migrationContext,
            sourceTable: 'recurringRules',
            recordId: r.id,
            data: r as unknown as Record<string, unknown>,
            quarantinedAt,
            reason,
          });
        }
        for (const op of outbox) {
          quarantineEntries.push({
            id: ulid(),
            ownerUserId: resolvedOutboxOwners.get(op.opId) ?? 'unknown',
            triggeredByUserId: userId,
            migrationContext,
            sourceTable: 'outbox',
            recordId: op.opId,
            data: op as unknown as Record<string, unknown>,
            quarantinedAt,
            reason,
          });
        }

        if (quarantineEntries.length > 0) {
          await database.quarantine.bulkAdd(quarantineEntries);
        }

        await Promise.all([
          database.categories.clear(),
          database.transactions.clear(),
          database.budgets.clear(),
          database.recurringRules.clear(),
          database.outbox.clear(),
          database.syncMeta.clear(),
        ]);

        await database.syncMeta.put({
          key: AUTH_OWNER_META_KEY,
          cursor: 0,
          lastSyncAt: null,
          ownerUserId: userId,
        });
      },
    );
  });
}

export interface RestoreQuarantineResult {
  restoredCount: number;
  skippedConflictCount: number;
}

/**
 * Safely restores quarantined records belonging to `userId` back into the active
 * database tables inside a single atomic Dexie transaction.
 * - Requires `AUTH_OWNER_META_KEY.ownerUserId === userId`.
 * - Never restores `'unknown'` or another user's records.
 * - Preserves existing newer/equal active records (leaves conflicts quarantined).
 * - Prevents duplicate outbox entries (leaves duplicates quarantined).
 */
export async function restoreQuarantinedDataForUser(
  userId: string,
  database: FinManagerDB = db,
): Promise<RestoreQuarantineResult> {
  if (!userId || userId === 'unknown') {
    throw new Error('Invalid userId for quarantine restoration');
  }

  return runWithOwnershipLock(async () => {
    return database.transaction(
      'rw',
      [
        database.categories,
        database.transactions,
        database.budgets,
        database.recurringRules,
        database.outbox,
        database.syncMeta,
        database.quarantine,
      ],
      async () => {
        const ownerRecord = await database.syncMeta.get(AUTH_OWNER_META_KEY);
        if (ownerRecord?.ownerUserId !== userId) {
          throw new Error(
            'Cannot restore quarantined data: active database ownership is not verified for this user',
          );
        }

        const entries = await database.quarantine
          .where('ownerUserId')
          .equals(userId)
          .toArray();

        const restoredIds: string[] = [];
        let skippedConflictCount = 0;

        // Restore entity tables first so outbox ownership checks see restored entities
        for (const entry of entries) {
          if (entry.sourceTable === 'outbox') continue;

          const candidateUpdatedAt =
            typeof entry.data['updatedAt'] === 'string' ? entry.data['updatedAt'] : '';

          if (entry.sourceTable === 'categories') {
            const existing = await database.categories.get(entry.recordId);
            if (!existing || existing.updatedAt < candidateUpdatedAt) {
              await database.categories.put(entry.data as unknown as Category);
              restoredIds.push(entry.id);
            } else {
              skippedConflictCount += 1;
            }
          } else if (entry.sourceTable === 'transactions') {
            const existing = await database.transactions.get(entry.recordId);
            if (!existing || existing.updatedAt < candidateUpdatedAt) {
              await database.transactions.put(entry.data as unknown as LocalTransaction);
              restoredIds.push(entry.id);
            } else {
              skippedConflictCount += 1;
            }
          } else if (entry.sourceTable === 'budgets') {
            const existing = await database.budgets.get(entry.recordId);
            if (!existing || existing.updatedAt < candidateUpdatedAt) {
              await database.budgets.put(entry.data as unknown as Budget);
              restoredIds.push(entry.id);
            } else {
              skippedConflictCount += 1;
            }
          } else if (entry.sourceTable === 'recurringRules') {
            const existing = await database.recurringRules.get(entry.recordId);
            if (!existing || existing.updatedAt < candidateUpdatedAt) {
              await database.recurringRules.put(entry.data as unknown as RecurringRule);
              restoredIds.push(entry.id);
            } else {
              skippedConflictCount += 1;
            }
          }
        }

        for (const entry of entries) {
          if (entry.sourceTable !== 'outbox') continue;

          const existingOp = await database.outbox.get(entry.recordId);
          if (existingOp) {
            skippedConflictCount += 1;
            continue;
          }

          const op = entry.data as unknown as OutboxEntry;
          await database.outbox.add(op);
          restoredIds.push(entry.id);
        }

        if (restoredIds.length > 0) {
          await database.quarantine.bulkDelete(restoredIds);
        }

        return {
          restoredCount: restoredIds.length,
          skippedConflictCount,
        };
      },
    );
  });
}
