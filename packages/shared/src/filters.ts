import { z } from 'zod';
import {
  PaymentModeSchema,
  TransactionTypeSchema,
  type PaymentMode,
  type Transaction,
  type TransactionType,
} from './transaction.js';

export const TransactionFilterSchema = z.object({
  search: z.string().optional(),
  categoryIds: z.array(z.string()).optional(),
  paymentModes: z.array(PaymentModeSchema).optional(),
  type: TransactionTypeSchema.optional(),
  minAmountMinor: z.number().int().min(0).optional(),
  maxAmountMinor: z.number().int().min(0).optional(),
  fromDate: z.string().optional(),
  toDate: z.string().optional(),
});

export interface TransactionFilter {
  search?: string;
  categoryIds?: string[];
  paymentModes?: PaymentMode[];
  type?: TransactionType;
  minAmountMinor?: number;
  maxAmountMinor?: number;
  /** Inclusive start date (YYYY-MM-DD or ISO timestamp) */
  fromDate?: string;
  /** Inclusive end date (YYYY-MM-DD or ISO timestamp) */
  toDate?: string;
}

function toInclusiveStartMs(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const ms = new Date(`${trimmed}T00:00:00.000Z`).getTime();
    return Number.isNaN(ms) ? null : ms;
  }
  const ms = new Date(trimmed).getTime();
  return Number.isNaN(ms) ? null : ms;
}

function toInclusiveEndMs(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const ms = new Date(`${trimmed}T23:59:59.999Z`).getTime();
    return Number.isNaN(ms) ? null : ms;
  }
  const ms = new Date(trimmed).getTime();
  return Number.isNaN(ms) ? null : ms;
}

/**
 * Pure filtering function for offline transaction search and combinable filters.
 * Searches case-insensitively across description and tags.
 * Bounds on amounts and dates are inclusive.
 */
export function filterTransactions<
  T extends Pick<
    Transaction,
    | 'type'
    | 'amountMinor'
    | 'categoryId'
    | 'paymentMode'
    | 'occurredAt'
    | 'description'
    | 'tags'
    | 'deletedAt'
    | 'createdAt'
  >,
>(transactions: T[], filter: TransactionFilter = {}): T[] {
  const searchLower = filter.search?.trim().toLowerCase() ?? '';
  const categorySet =
    filter.categoryIds && filter.categoryIds.length > 0 ? new Set(filter.categoryIds) : null;
  const modeSet =
    filter.paymentModes && filter.paymentModes.length > 0 ? new Set(filter.paymentModes) : null;
  const fromMs = filter.fromDate ? toInclusiveStartMs(filter.fromDate) : null;
  const toMs = filter.toDate ? toInclusiveEndMs(filter.toDate) : null;
  const minAmt = filter.minAmountMinor;
  const maxAmt = filter.maxAmountMinor;

  return transactions
    .filter((tx) => {
      if (tx.deletedAt !== null) return false;
      if (filter.type && tx.type !== filter.type) return false;
      if (categorySet && !categorySet.has(tx.categoryId)) return false;
      if (modeSet && !modeSet.has(tx.paymentMode)) return false;
      if (minAmt !== undefined && tx.amountMinor < minAmt) return false;
      if (maxAmt !== undefined && tx.amountMinor > maxAmt) return false;

      if (fromMs !== null || toMs !== null) {
        const txMs = new Date(tx.occurredAt).getTime();
        if (fromMs !== null && txMs < fromMs) return false;
        if (toMs !== null && txMs > toMs) return false;
      }

      if (searchLower) {
        const inDesc = tx.description.toLowerCase().includes(searchLower);
        const inTags = tx.tags.some((t) => t.toLowerCase().includes(searchLower));
        if (!inDesc && !inTags) return false;
      }

      return true;
    })
    .sort((a, b) => {
      const diff = new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime();
      if (diff !== 0) return diff;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
}

export interface DailyTransactionGroup<T> {
  dateKey: string;
  incomeMinor: number;
  expenseMinor: number;
  netMinor: number;
  items: T[];
}

export function groupTransactionsByDate<
  T extends Pick<Transaction, 'type' | 'amountMinor' | 'occurredAt' | 'deletedAt'>,
>(transactions: T[]): Array<DailyTransactionGroup<T>> {
  const map = new Map<string, DailyTransactionGroup<T>>();

  for (const tx of transactions) {
    if (tx.deletedAt !== null) continue;
    const dateKey = tx.occurredAt.slice(0, 10);
    let group = map.get(dateKey);
    if (!group) {
      group = {
        dateKey,
        incomeMinor: 0,
        expenseMinor: 0,
        netMinor: 0,
        items: [],
      };
      map.set(dateKey, group);
    }

    group.items.push(tx);
    if (tx.type === 'income') {
      group.incomeMinor += tx.amountMinor;
    } else {
      group.expenseMinor += tx.amountMinor;
    }
    group.netMinor = group.incomeMinor - group.expenseMinor;
  }

  for (const group of map.values()) {
    group.items.sort((a, b) => {
      const diff = new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime();
      if (diff !== 0) return diff;
      return b.occurredAt.localeCompare(a.occurredAt);
    });
  }

  return Array.from(map.values()).sort((a, b) => b.dateKey.localeCompare(a.dateKey));
}

export interface DaySummary {
  incomeMinor: number;
  expenseMinor: number;
  netMinor: number;
  count: number;
  hasIncome: boolean;
  hasExpense: boolean;
}

export function summarizeMonthByDay(
  transactions: Array<Pick<Transaction, 'type' | 'amountMinor' | 'occurredAt' | 'deletedAt'>>,
  monthYYYYMM: string,
): Record<string, DaySummary> {
  const summary: Record<string, DaySummary> = {};

  for (const tx of transactions) {
    if (tx.deletedAt !== null) continue;
    if (!tx.occurredAt.startsWith(monthYYYYMM)) continue;
    const dateKey = tx.occurredAt.slice(0, 10);

    const existing = summary[dateKey] ?? {
      incomeMinor: 0,
      expenseMinor: 0,
      netMinor: 0,
      count: 0,
      hasIncome: false,
      hasExpense: false,
    };

    existing.count += 1;
    if (tx.type === 'income') {
      existing.incomeMinor += tx.amountMinor;
      existing.hasIncome = true;
    } else {
      existing.expenseMinor += tx.amountMinor;
      existing.hasExpense = true;
    }
    existing.netMinor = existing.incomeMinor - existing.expenseMinor;
    summary[dateKey] = existing;
  }

  return summary;
}
