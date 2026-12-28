import { ulid } from 'ulid';
import {
  buildTransactionHashPayload,
  type Budget,
  type Category,
  type CreateBudgetInput,
  type CreateCategoryInput,
  type CreateRecurringRuleInput,
  type CreateTransactionInput,
  type PaginatedTransactions,
  type RecurringRule,
  type Transaction,
  type TransactionListQuery,
  type UpdateBudgetInput,
  type UpdateCategoryInput,
  type UpdateRecurringRuleInput,
  type UpdateTransactionInput,
} from '@finmanager/shared';
import { db, type FinManagerDB, type LocalTransaction, type OutboxEntry } from '../db/database';
import type {
  BudgetRepository,
  CategoryRepository,
  RecurringRuleRepository,
  TransactionRepository,
} from './types';

function readCurrentUserId(): string {
  if (typeof window === 'undefined') {
    throw new Error('Cannot resolve authenticated user outside browser context');
  }
  const raw = window.localStorage.getItem('finmanager-last-user');
  if (!raw) {
    throw new Error('No authenticated user session found');
  }
  const parsed = JSON.parse(raw) as { id?: string };
  if (!parsed.id) {
    throw new Error('Invalid user session in localStorage');
  }
  return parsed.id;
}

async function computeLocalSha256(payload: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoded = new TextEncoder().encode(payload);
    const digest = await crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return `local-${payload.length}`;
}

let onWriteCallback: (() => void) | null = null;

export function registerOnLocalWrite(cb: () => void): void {
  onWriteCallback = cb;
}

function notifyLocalWrite(): void {
  if (onWriteCallback) onWriteCallback();
}

export function createDexieCategoryRepository(
  database: FinManagerDB = db,
  getUserId: () => string = readCurrentUserId,
): CategoryRepository {
  return {
    async list(): Promise<Category[]> {
      const userId = getUserId();
      const rows = await database.categories.where('userId').equals(userId).toArray();
      return rows
        .filter((c) => c.deletedAt === null)
        .sort((a, b) => {
          if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
          return a.name.localeCompare(b.name);
        });
    },

    async getById(id: string): Promise<Category> {
      const row = await database.categories.get(id);
      if (!row || row.deletedAt !== null || row.userId !== getUserId()) {
        throw new Error('Category not found');
      }
      return row;
    },

    async create(input: CreateCategoryInput): Promise<Category> {
      const userId = getUserId();
      const id = input.id ?? ulid();
      const now = new Date().toISOString();

      const record: Category = {
        id,
        userId,
        name: input.name,
        icon: input.icon ?? 'Tag',
        color: input.color ?? '#6366F1',
        type: input.type ?? 'expense',
        isDefault: false,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      };

      const op: OutboxEntry = {
        opId: ulid(),
        entity: 'category',
        entityId: id,
        operation: 'upsert',
        payload: {
          name: record.name,
          icon: record.icon,
          color: record.color,
          type: record.type,
        },
        clientUpdatedAt: now,
        createdAt: now,
        attempts: 0,
        lastError: null,
      };

      await database.transaction('rw', [database.categories, database.outbox], async () => {
        await database.categories.put(record);
        await database.outbox.add(op);
      });

      notifyLocalWrite();
      return record;
    },

    async update(id: string, input: UpdateCategoryInput): Promise<Category> {
      const userId = getUserId();
      const now = new Date().toISOString();
      let updated!: Category;

      await database.transaction('rw', [database.categories, database.outbox], async () => {
        const existing = await database.categories.get(id);
        if (!existing || existing.deletedAt !== null || existing.userId !== userId) {
          throw new Error('Category not found');
        }

        updated = {
          ...existing,
          name: input.name ?? existing.name,
          icon: input.icon ?? existing.icon,
          color: input.color ?? existing.color,
          type: input.type ?? existing.type,
          updatedAt: now,
        };

        const op: OutboxEntry = {
          opId: ulid(),
          entity: 'category',
          entityId: id,
          operation: 'upsert',
          payload: {
            name: updated.name,
            icon: updated.icon,
            color: updated.color,
            type: updated.type,
          },
          clientUpdatedAt: now,
          createdAt: now,
          attempts: 0,
          lastError: null,
        };

        await database.categories.put(updated);
        await database.outbox.add(op);
      });

      notifyLocalWrite();
      return updated;
    },

    async remove(id: string): Promise<void> {
      const userId = getUserId();
      const now = new Date().toISOString();

      await database.transaction('rw', [database.categories, database.outbox], async () => {
        const existing = await database.categories.get(id);
        if (!existing || existing.deletedAt !== null || existing.userId !== userId) {
          throw new Error('Category not found');
        }

        await database.categories.put({
          ...existing,
          deletedAt: now,
          updatedAt: now,
        });

        const op: OutboxEntry = {
          opId: ulid(),
          entity: 'category',
          entityId: id,
          operation: 'delete',
          payload: {},
          clientUpdatedAt: now,
          createdAt: now,
          attempts: 0,
          lastError: null,
        };

        await database.outbox.add(op);
      });

      notifyLocalWrite();
    },
  };
}

export function filterTransactionsLocally(
  rows: LocalTransaction[],
  query: Partial<TransactionListQuery> = {},
): PaginatedTransactions {
  const page = query.page ?? 1;
  const limit = query.limit ?? 20;
  const searchLower = query.search?.trim().toLowerCase();
  const fromMs = query.from ? new Date(query.from).getTime() : null;
  const toMs = query.to ? new Date(query.to).getTime() : null;

  const filtered = rows
    .filter((tx) => {
      if (tx.deletedAt !== null) return false;
      if (query.type && tx.type !== query.type) return false;
      if (query.categoryId && tx.categoryId !== query.categoryId) return false;
      if (query.paymentMode && tx.paymentMode !== query.paymentMode) return false;
      if (fromMs !== null && new Date(tx.occurredAt).getTime() < fromMs) return false;
      if (toMs !== null && new Date(tx.occurredAt).getTime() > toMs) return false;
      if (searchLower && !tx.description.toLowerCase().includes(searchLower)) return false;
      return true;
    })
    .sort((a, b) => {
      const diff = new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime();
      if (diff !== 0) return diff;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

  const total = filtered.length;
  const start = (page - 1) * limit;
  const items = filtered.slice(start, start + limit);

  return {
    items,
    total,
    page,
    limit,
    totalPages: total === 0 ? 0 : Math.ceil(total / limit),
  };
}

export function createDexieTransactionRepository(
  database: FinManagerDB = db,
  getUserId: () => string = readCurrentUserId,
): TransactionRepository {
  return {
    async list(query?: Partial<TransactionListQuery>): Promise<PaginatedTransactions> {
      const userId = getUserId();
      const rows = await database.transactions.where('userId').equals(userId).toArray();
      return filterTransactionsLocally(rows, query);
    },

    async getById(id: string): Promise<Transaction> {
      const row = await database.transactions.get(id);
      if (!row || row.deletedAt !== null || row.userId !== getUserId()) {
        throw new Error('Transaction not found');
      }
      return row;
    },

    async create(input: CreateTransactionInput): Promise<Transaction> {
      const userId = getUserId();
      const id = input.id ?? ulid();
      const now = new Date().toISOString();
      const hash = await computeLocalSha256(
        buildTransactionHashPayload({
          userId,
          occurredAtIso: input.occurredAt,
          amountMinor: input.amountMinor,
          type: input.type,
          categoryId: input.categoryId,
          description: input.description ?? '',
        }),
      );

      const record: LocalTransaction = {
        id,
        userId,
        type: input.type,
        amountMinor: input.amountMinor,
        currency: input.currency ?? 'INR',
        categoryId: input.categoryId,
        paymentMode: input.paymentMode ?? 'UPI',
        occurredAt: input.occurredAt,
        description: input.description ?? '',
        tags: input.tags ?? [],
        hash,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        syncState: 'pending',
      };

      const op: OutboxEntry = {
        opId: ulid(),
        entity: 'transaction',
        entityId: id,
        operation: 'upsert',
        payload: {
          type: record.type,
          amountMinor: record.amountMinor,
          currency: record.currency,
          categoryId: record.categoryId,
          paymentMode: record.paymentMode,
          occurredAt: record.occurredAt,
          description: record.description,
          tags: record.tags,
        },
        clientUpdatedAt: now,
        createdAt: now,
        attempts: 0,
        lastError: null,
      };

      await database.transaction('rw', [database.transactions, database.outbox], async () => {
        await database.transactions.put(record);
        await database.outbox.add(op);
      });

      notifyLocalWrite();
      return record;
    },

    async update(id: string, input: UpdateTransactionInput): Promise<Transaction> {
      const userId = getUserId();
      const now = new Date().toISOString();
      let updated!: LocalTransaction;

      await database.transaction('rw', [database.transactions, database.outbox], async () => {
        const existing = await database.transactions.get(id);
        if (!existing || existing.deletedAt !== null || existing.userId !== userId) {
          throw new Error('Transaction not found');
        }

        updated = {
          ...existing,
          type: input.type ?? existing.type,
          amountMinor: input.amountMinor ?? existing.amountMinor,
          currency: input.currency ?? existing.currency,
          categoryId: input.categoryId ?? existing.categoryId,
          paymentMode: input.paymentMode ?? existing.paymentMode,
          occurredAt: input.occurredAt ?? existing.occurredAt,
          description: input.description ?? existing.description,
          tags: input.tags ?? existing.tags,
          updatedAt: now,
          syncState: 'pending',
        };

        const op: OutboxEntry = {
          opId: ulid(),
          entity: 'transaction',
          entityId: id,
          operation: 'upsert',
          payload: {
            type: updated.type,
            amountMinor: updated.amountMinor,
            currency: updated.currency,
            categoryId: updated.categoryId,
            paymentMode: updated.paymentMode,
            occurredAt: updated.occurredAt,
            description: updated.description,
            tags: updated.tags,
          },
          clientUpdatedAt: now,
          createdAt: now,
          attempts: 0,
          lastError: null,
        };

        await database.transactions.put(updated);
        await database.outbox.add(op);
      });

      notifyLocalWrite();
      return updated;
    },

    async remove(id: string): Promise<void> {
      const userId = getUserId();
      const now = new Date().toISOString();

      await database.transaction('rw', [database.transactions, database.outbox], async () => {
        const existing = await database.transactions.get(id);
        if (!existing || existing.deletedAt !== null || existing.userId !== userId) {
          throw new Error('Transaction not found');
        }

        await database.transactions.put({
          ...existing,
          deletedAt: now,
          updatedAt: now,
          syncState: 'pending',
        });

        const op: OutboxEntry = {
          opId: ulid(),
          entity: 'transaction',
          entityId: id,
          operation: 'delete',
          payload: {},
          clientUpdatedAt: now,
          createdAt: now,
          attempts: 0,
          lastError: null,
        };

        await database.outbox.add(op);
      });

      notifyLocalWrite();
    },
  };
}

export function createDexieBudgetRepository(
  database: FinManagerDB = db,
  getUserId: () => string = readCurrentUserId,
): BudgetRepository {
  return {
    async list(): Promise<Budget[]> {
      const userId = getUserId();
      const rows = await database.budgets.where('userId').equals(userId).toArray();
      return rows.filter((b) => b.deletedAt === null);
    },

    async getById(id: string): Promise<Budget> {
      const row = await database.budgets.get(id);
      if (!row || row.deletedAt !== null || row.userId !== getUserId()) {
        throw new Error('Budget not found');
      }
      return row;
    },

    async create(input: CreateBudgetInput): Promise<Budget> {
      const userId = getUserId();
      const id = input.id ?? ulid();
      const now = new Date().toISOString();

      const record: Budget = {
        id,
        userId,
        categoryId: input.categoryId ?? null,
        month: input.month ?? null,
        isRecurringMonthly: input.isRecurringMonthly ?? true,
        limitMinor: input.limitMinor,
        currency: input.currency ?? 'INR',
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      };

      const op: OutboxEntry = {
        opId: ulid(),
        entity: 'budget',
        entityId: id,
        operation: 'upsert',
        payload: {
          categoryId: record.categoryId,
          month: record.month,
          isRecurringMonthly: record.isRecurringMonthly,
          limitMinor: record.limitMinor,
          currency: record.currency,
        },
        clientUpdatedAt: now,
        createdAt: now,
        attempts: 0,
        lastError: null,
      };

      await database.transaction('rw', [database.budgets, database.outbox], async () => {
        await database.budgets.put(record);
        await database.outbox.add(op);
      });

      notifyLocalWrite();
      return record;
    },

    async update(id: string, input: UpdateBudgetInput): Promise<Budget> {
      const userId = getUserId();
      const now = new Date().toISOString();
      let updated!: Budget;

      await database.transaction('rw', [database.budgets, database.outbox], async () => {
        const existing = await database.budgets.get(id);
        if (!existing || existing.deletedAt !== null || existing.userId !== userId) {
          throw new Error('Budget not found');
        }

        updated = {
          ...existing,
          categoryId: input.categoryId !== undefined ? input.categoryId : existing.categoryId,
          month: input.month !== undefined ? input.month : existing.month,
          isRecurringMonthly: input.isRecurringMonthly ?? existing.isRecurringMonthly,
          limitMinor: input.limitMinor ?? existing.limitMinor,
          currency: input.currency ?? existing.currency,
          updatedAt: now,
        };

        const op: OutboxEntry = {
          opId: ulid(),
          entity: 'budget',
          entityId: id,
          operation: 'upsert',
          payload: {
            categoryId: updated.categoryId,
            month: updated.month,
            isRecurringMonthly: updated.isRecurringMonthly,
            limitMinor: updated.limitMinor,
            currency: updated.currency,
          },
          clientUpdatedAt: now,
          createdAt: now,
          attempts: 0,
          lastError: null,
        };

        await database.budgets.put(updated);
        await database.outbox.add(op);
      });

      notifyLocalWrite();
      return updated;
    },

    async remove(id: string): Promise<void> {
      const userId = getUserId();
      const now = new Date().toISOString();

      await database.transaction('rw', [database.budgets, database.outbox], async () => {
        const existing = await database.budgets.get(id);
        if (!existing || existing.deletedAt !== null || existing.userId !== userId) {
          throw new Error('Budget not found');
        }

        await database.budgets.put({
          ...existing,
          deletedAt: now,
          updatedAt: now,
        });

        const op: OutboxEntry = {
          opId: ulid(),
          entity: 'budget',
          entityId: id,
          operation: 'delete',
          payload: {},
          clientUpdatedAt: now,
          createdAt: now,
          attempts: 0,
          lastError: null,
        };

        await database.outbox.add(op);
      });

      notifyLocalWrite();
    },
  };
}

export function createDexieRecurringRuleRepository(
  database: FinManagerDB = db,
  getUserId: () => string = readCurrentUserId,
): RecurringRuleRepository {
  return {
    async list(): Promise<RecurringRule[]> {
      const userId = getUserId();
      const rows = await database.recurringRules.where('userId').equals(userId).toArray();
      return rows.filter((r) => r.deletedAt === null);
    },

    async create(input: CreateRecurringRuleInput): Promise<RecurringRule> {
      const userId = getUserId();
      const id = input.id ?? ulid();
      const now = new Date().toISOString();

      const record: RecurringRule = {
        id,
        userId,
        type: input.type,
        amountMinor: input.amountMinor,
        currency: input.currency ?? 'INR',
        categoryId: input.categoryId,
        paymentMode: input.paymentMode ?? 'UPI',
        description: input.description ?? '',
        tags: input.tags ?? [],
        frequency: input.frequency,
        interval: input.interval ?? 1,
        startDate: input.startDate,
        endDate: input.endDate ?? null,
        nextRunAt: input.startDate,
        isPaused: input.isPaused ?? false,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      };

      const op: OutboxEntry = {
        opId: ulid(),
        entity: 'recurringRule',
        entityId: id,
        operation: 'upsert',
        payload: {
          type: record.type,
          amountMinor: record.amountMinor,
          currency: record.currency,
          categoryId: record.categoryId,
          paymentMode: record.paymentMode,
          description: record.description,
          tags: record.tags,
          frequency: record.frequency,
          interval: record.interval,
          startDate: record.startDate,
          endDate: record.endDate,
          nextRunAt: record.nextRunAt,
          isPaused: record.isPaused,
        },
        clientUpdatedAt: now,
        createdAt: now,
        attempts: 0,
        lastError: null,
      };

      await database.transaction('rw', [database.recurringRules, database.outbox], async () => {
        await database.recurringRules.put(record);
        await database.outbox.add(op);
      });

      notifyLocalWrite();
      return record;
    },

    async update(id: string, input: UpdateRecurringRuleInput): Promise<RecurringRule> {
      const userId = getUserId();
      const now = new Date().toISOString();
      let updated!: RecurringRule;

      await database.transaction('rw', [database.recurringRules, database.outbox], async () => {
        const existing = await database.recurringRules.get(id);
        if (!existing || existing.deletedAt !== null || existing.userId !== userId) {
          throw new Error('Recurring rule not found');
        }

        updated = {
          ...existing,
          type: input.type ?? existing.type,
          amountMinor: input.amountMinor ?? existing.amountMinor,
          currency: input.currency ?? existing.currency,
          categoryId: input.categoryId ?? existing.categoryId,
          paymentMode: input.paymentMode ?? existing.paymentMode,
          description: input.description ?? existing.description,
          tags: input.tags ?? existing.tags,
          frequency: input.frequency ?? existing.frequency,
          interval: input.interval ?? existing.interval,
          startDate: input.startDate ?? existing.startDate,
          endDate: input.endDate !== undefined ? input.endDate : existing.endDate,
          nextRunAt: input.nextRunAt ?? existing.nextRunAt,
          isPaused: input.isPaused ?? existing.isPaused,
          updatedAt: now,
        };

        const op: OutboxEntry = {
          opId: ulid(),
          entity: 'recurringRule',
          entityId: id,
          operation: 'upsert',
          payload: {
            type: updated.type,
            amountMinor: updated.amountMinor,
            currency: updated.currency,
            categoryId: updated.categoryId,
            paymentMode: updated.paymentMode,
            description: updated.description,
            tags: updated.tags,
            frequency: updated.frequency,
            interval: updated.interval,
            startDate: updated.startDate,
            endDate: updated.endDate,
            nextRunAt: updated.nextRunAt,
            isPaused: updated.isPaused,
          },
          clientUpdatedAt: now,
          createdAt: now,
          attempts: 0,
          lastError: null,
        };

        await database.recurringRules.put(updated);
        await database.outbox.add(op);
      });

      notifyLocalWrite();
      return updated;
    },

    async remove(id: string): Promise<void> {
      const userId = getUserId();
      const now = new Date().toISOString();

      await database.transaction('rw', [database.recurringRules, database.outbox], async () => {
        const existing = await database.recurringRules.get(id);
        if (!existing || existing.deletedAt !== null || existing.userId !== userId) {
          throw new Error('Recurring rule not found');
        }

        await database.recurringRules.put({
          ...existing,
          deletedAt: now,
          updatedAt: now,
        });

        const op: OutboxEntry = {
          opId: ulid(),
          entity: 'recurringRule',
          entityId: id,
          operation: 'delete',
          payload: {},
          clientUpdatedAt: now,
          createdAt: now,
          attempts: 0,
          lastError: null,
        };

        await database.outbox.add(op);
      });

      notifyLocalWrite();
    },
  };
}
