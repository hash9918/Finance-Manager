import { describe, expect, it } from 'vitest';
import {
  filterTransactions,
  groupTransactionsByDate,
  summarizeMonthByDay,
} from '../filters.js';
import type { Transaction } from '../transaction.js';

function makeTx(overrides: Partial<Transaction>): Transaction {
  return {
    id: '01ARZ3NDEKTSV4RRFFQ69G5FAV',
    userId: 'u1',
    type: 'expense',
    amountMinor: 10000,
    currency: 'INR',
    categoryId: 'food',
    paymentMode: 'UPI',
    occurredAt: '2026-12-10T12:00:00.000Z',
    description: 'Lunch',
    tags: [],
    hash: 'abc',
    createdAt: '2026-12-10T12:00:00.000Z',
    updatedAt: '2026-12-10T12:00:00.000Z',
    deletedAt: null,
    ...overrides,
  };
}

describe('filterTransactions', () => {
  const sample: Transaction[] = [
    makeTx({
      id: '1',
      categoryId: 'food',
      paymentMode: 'UPI',
      amountMinor: 50000,
      occurredAt: '2026-12-01T00:00:00.000Z',
      description: 'Masala Dosa',
      tags: ['breakfast', 'cafe'],
    }),
    makeTx({
      id: '2',
      categoryId: 'commute',
      paymentMode: 'Card',
      amountMinor: 100000,
      occurredAt: '2026-12-10T14:30:00.000Z',
      description: 'Metro Pass',
      tags: ['work'],
    }),
    makeTx({
      id: '3',
      type: 'income',
      categoryId: 'salary',
      paymentMode: 'NetBanking',
      amountMinor: 5000000,
      occurredAt: '2026-12-15T23:59:59.999Z',
      description: 'Monthly Salary',
      tags: ['payroll'],
    }),
    makeTx({
      id: '4',
      categoryId: 'food',
      paymentMode: 'Cash',
      amountMinor: 25000,
      occurredAt: '2026-12-10T09:00:00.000Z',
      description: 'Deleted coffee',
      deletedAt: '2026-12-11T00:00:00.000Z',
    }),
  ];

  it('searches across description and tags case-insensitively and ignores deleted records', () => {
    expect(filterTransactions(sample, { search: 'dosa' }).map((t) => t.id)).toEqual(['1']);
    expect(filterTransactions(sample, { search: 'WORK' }).map((t) => t.id)).toEqual(['2']);
    expect(filterTransactions(sample, { search: 'deleted' })).toEqual([]);
  });

  it('supports combinable multi-select category and payment mode filters', () => {
    const res = filterTransactions(sample, {
      categoryIds: ['food', 'commute'],
      paymentModes: ['Card', 'Cash'],
    });
    expect(res.map((t) => t.id)).toEqual(['2']);
  });

  it('handles boundary amounts inclusively', () => {
    const res = filterTransactions(sample, {
      minAmountMinor: 50000,
      maxAmountMinor: 100000,
    });
    expect(res.map((t) => t.id)).toEqual(['2', '1']);
  });

  it('handles inclusive date ends (start of fromDate and end of toDate)', () => {
    const res = filterTransactions(sample, {
      fromDate: '2026-12-01',
      toDate: '2026-12-15',
    });
    expect(res.map((t) => t.id)).toEqual(['3', '2', '1']);
  });

  it('returns empty array when no transactions match', () => {
    expect(
      filterTransactions(sample, {
        search: 'nonexistent',
        categoryIds: ['food'],
      }),
    ).toEqual([]);
  });

  it('groups by date and summarizes month by day', () => {
    const groups = groupTransactionsByDate(sample);
    expect(groups.map((g) => g.dateKey)).toEqual(['2026-12-15', '2026-12-10', '2026-12-01']);

    const monthSummary = summarizeMonthByDay(sample, '2026-12');
    expect(monthSummary['2026-12-01']).toEqual({
      incomeMinor: 0,
      expenseMinor: 50000,
      netMinor: -50000,
      count: 1,
      hasIncome: false,
      hasExpense: true,
    });
    expect(monthSummary['2026-12-15']?.hasIncome).toBe(true);
  });

  it('orders transactions within the same day by occurredAt time descending', () => {
    const sameDay = [
      {
        id: 'morning',
        type: 'expense' as const,
        amountMinor: 1000,
        occurredAt: '2026-12-20T08:15:00.000Z',
        deletedAt: null,
      },
      {
        id: 'evening',
        type: 'expense' as const,
        amountMinor: 2500,
        occurredAt: '2026-12-20T19:45:00.000Z',
        deletedAt: null,
      },
      {
        id: 'afternoon',
        type: 'income' as const,
        amountMinor: 5000,
        occurredAt: '2026-12-20T13:30:00.000Z',
        deletedAt: null,
      },
    ];

    const groups = groupTransactionsByDate(sameDay);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.items.map((t) => t.id)).toEqual(['evening', 'afternoon', 'morning']);
  });
});
