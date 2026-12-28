import { describe, expect, it } from 'vitest';
import {
  computeBudgetProgress,
  computeMonthlySpendingByCategory,
  getBudgetThreshold,
  resolveEffectiveBudgetsForMonth,
  type Budget,
} from '../budget.js';

describe('budget utilities & thresholds', () => {
  it('computes spent, limit, remaining, and percentage accurately', () => {
    const progress = computeBudgetProgress({
      spentMinor: 1640000,
      limitMinor: 2000000,
    });
    expect(progress).toEqual({
      spentMinor: 1640000,
      limitMinor: 2000000,
      remainingMinor: 360000,
      percentage: 82,
      threshold: 'warning',
    });
  });

  it('handles exact 80% and exact 100% threshold boundaries', () => {
    expect(getBudgetThreshold(0)).toBe('ok');
    expect(getBudgetThreshold(79.9)).toBe('ok');
    expect(getBudgetThreshold(80)).toBe('warning');
    expect(getBudgetThreshold(99.9)).toBe('warning');
    expect(getBudgetThreshold(100)).toBe('exceeded');
    expect(getBudgetThreshold(125)).toBe('exceeded');

    expect(
      computeBudgetProgress({ spentMinor: 8000, limitMinor: 10000 }).threshold,
    ).toBe('warning');
    expect(
      computeBudgetProgress({ spentMinor: 10000, limitMinor: 10000 }).threshold,
    ).toBe('exceeded');
  });

  it('aggregates monthly spending per category and ignores income and deleted records', () => {
    const summary = computeMonthlySpendingByCategory(
      [
        {
          type: 'expense',
          amountMinor: 50000,
          categoryId: 'food',
          occurredAt: '2026-12-05T10:00:00.000Z',
          deletedAt: null,
        },
        {
          type: 'expense',
          amountMinor: 30000,
          categoryId: 'food',
          occurredAt: '2026-12-12T12:00:00.000Z',
          deletedAt: null,
        },
        {
          type: 'expense',
          amountMinor: 20000,
          categoryId: 'commute',
          occurredAt: '2026-12-15T08:00:00.000Z',
          deletedAt: null,
        },
        {
          type: 'expense',
          amountMinor: 99999,
          categoryId: 'food',
          occurredAt: '2026-12-20T08:00:00.000Z',
          deletedAt: '2026-12-21T00:00:00.000Z',
        },
        {
          type: 'expense',
          amountMinor: 40000,
          categoryId: 'food',
          occurredAt: '2026-11-25T10:00:00.000Z',
          deletedAt: null,
        },
        {
          type: 'income',
          amountMinor: 250000,
          categoryId: 'salary',
          occurredAt: '2026-12-01T09:00:00.000Z',
          deletedAt: null,
        },
      ],
      '2026-12',
    );

    expect(summary.totalExpenseMinor).toBe(100000);
    expect(summary.totalIncomeMinor).toBe(250000);
    expect(summary.netMinor).toBe(150000);
    expect(summary.byCategory).toEqual({
      food: 80000,
      commute: 20000,
    });
  });

  it('prefers month-specific budgets over recurring-monthly defaults', () => {
    const base = {
      userId: 'u1',
      currency: 'INR' as const,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      deletedAt: null,
    };

    const budgets: Budget[] = [
      { ...base, id: 'b1', categoryId: null, month: null, isRecurringMonthly: true, limitMinor: 5000000 },
      { ...base, id: 'b2', categoryId: 'food', month: null, isRecurringMonthly: true, limitMinor: 1000000 },
      { ...base, id: 'b3', categoryId: 'food', month: '2026-12', isRecurringMonthly: false, limitMinor: 1500000 },
    ];

    const resolved = resolveEffectiveBudgetsForMonth(budgets, '2026-12');
    expect(resolved.overall?.id).toBe('b1');
    expect(resolved.byCategory.get('food')?.id).toBe('b3');
  });
});
