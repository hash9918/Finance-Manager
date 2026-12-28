import Dexie, { type Table } from 'dexie';
import type {
  Category,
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

export interface BudgetRecord {
  id: string;
  userId: string;
  categoryId: string;
  month: string;
  limitMinor: number;
  deletedAt: string | null;
  updatedAt: string;
}

export interface RecurringRuleRecord {
  id: string;
  userId: string;
  nextRunAt: string;
  deletedAt: string | null;
  updatedAt: string;
}

export interface LocalTransaction extends Transaction {
  syncState?: 'pending' | 'synced';
}

export class FinManagerDB extends Dexie {
  categories!: Table<Category, string>;
  transactions!: Table<LocalTransaction, string>;
  budgets!: Table<BudgetRecord, string>;
  recurringRules!: Table<RecurringRuleRecord, string>;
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
