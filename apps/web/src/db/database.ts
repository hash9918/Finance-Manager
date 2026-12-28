import Dexie, { type Table } from 'dexie';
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
}

export interface LocalTransaction extends Transaction {
  syncState?: 'pending' | 'synced';
  occurrenceKey?: string;
}

export class FinManagerDB extends Dexie {
  categories!: Table<Category, string>;
  transactions!: Table<LocalTransaction, string>;
  budgets!: Table<Budget, string>;
  recurringRules!: Table<RecurringRule, string>;
  outbox!: Table<OutboxEntry, string>;
  syncMeta!: Table<SyncMetaRecord, string>;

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
  }
}

export const db = new FinManagerDB();

export async function clearLocalDatabase(): Promise<void> {
  await db.transaction(
    'rw',
    [db.categories, db.transactions, db.budgets, db.recurringRules, db.outbox, db.syncMeta],
    async () => {
      await Promise.all([
        db.categories.clear(),
        db.transactions.clear(),
        db.budgets.clear(),
        db.recurringRules.clear(),
        db.outbox.clear(),
        db.syncMeta.clear(),
      ]);
    },
  );
}
