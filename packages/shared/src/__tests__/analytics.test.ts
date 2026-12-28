import { describe, expect, it } from 'vitest';
import {
  aggregateCategoryBreakdown,
  aggregateDailyVelocity,
  aggregateMonthlyCashflow,
  aggregateYearOverYear,
  getPeriodDateRange,
  toLocalDateKey,
} from '../analytics.js';

describe('analytics aggregations', () => {
  it('handles midnight timezone boundary in Asia/Kolkata (UTC+05:30)', () => {
    // 2026-12-31T18:29:59.999Z === 2026-12-31 23:59:59.999 IST
    expect(toLocalDateKey('2026-12-31T18:29:59.999Z', 'Asia/Kolkata')).toBe('2026-12-31');
    // 2026-12-31T18:30:00.000Z === 2027-01-01 00:00:00.000 IST
    expect(toLocalDateKey('2026-12-31T18:30:00.000Z', 'Asia/Kolkata')).toBe('2027-01-01');
  });

  it('computes Indian Financial Year (April to March) boundaries accurately', () => {
    // March 31, 2026 IST belongs to FY 2025-26
    expect(
      getPeriodDateRange('financial_year', new Date('2026-03-31T06:00:00.000Z'), 'Asia/Kolkata'),
    ).toEqual({
      fromDate: '2025-04-01',
      toDate: '2026-03-31',
    });

    // April 1, 2026 IST belongs to FY 2026-27
    expect(
      getPeriodDateRange('financial_year', new Date('2026-03-31T19:00:00.000Z'), 'Asia/Kolkata'),
    ).toEqual({
      fromDate: '2026-04-01',
      toDate: '2027-03-31',
    });
  });

  it('handles last_3_months rollover across year boundary', () => {
    expect(
      getPeriodDateRange('last_3_months', new Date('2026-01-15T10:00:00.000Z'), 'Asia/Kolkata'),
    ).toEqual({
      fromDate: '2025-11-01',
      toDate: '2026-01-31',
    });
  });

  it('handles empty data, single point, and top 3 peak spending days', () => {
    const bounds = { fromDate: '2026-12-01', toDate: '2026-12-31' };

    expect(aggregateDailyVelocity([], bounds)).toEqual({
      points: [],
      averageDailyMinor: 0,
      peakDay: null,
      topPeakDays: [],
    });

    const single = aggregateDailyVelocity(
      [
        {
          type: 'expense',
          amountMinor: 50000,
          occurredAt: '2026-12-10T10:00:00.000Z',
          deletedAt: null,
        },
      ],
      bounds,
    );
    expect(single.points).toHaveLength(1);
    expect(single.averageDailyMinor).toBe(50000);
    expect(single.peakDay).toEqual({ dateKey: '2026-12-10', expenseMinor: 50000 });

    const many = [
      { type: 'expense' as const, amountMinor: 10000, occurredAt: '2026-12-01T10:00:00.000Z', deletedAt: null },
      { type: 'expense' as const, amountMinor: 90000, occurredAt: '2026-12-02T10:00:00.000Z', deletedAt: null },
      { type: 'expense' as const, amountMinor: 40000, occurredAt: '2026-12-03T10:00:00.000Z', deletedAt: null },
      { type: 'expense' as const, amountMinor: 70000, occurredAt: '2026-12-04T10:00:00.000Z', deletedAt: null },
    ];
    const vel = aggregateDailyVelocity(many, bounds);
    expect(vel.topPeakDays.map((d) => d.dateKey)).toEqual([
      '2026-12-02',
      '2026-12-04',
      '2026-12-03',
    ]);
  });

  it('aggregates category breakdown, monthly cashflow, and YoY including very large numbers', () => {
    const txs = [
      {
        type: 'expense' as const,
        categoryId: 'housing',
        amountMinor: 100_00_00_000_00, // ₹100 Cr
        occurredAt: '2026-12-05T10:00:00.000Z',
        deletedAt: null,
      },
      {
        type: 'income' as const,
        categoryId: 'salary',
        amountMinor: 200_00_00_000_00,
        occurredAt: '2026-12-01T10:00:00.000Z',
        deletedAt: null,
      },
      {
        type: 'expense' as const,
        categoryId: 'food',
        amountMinor: 50000,
        occurredAt: '2025-12-05T10:00:00.000Z',
        deletedAt: null,
      },
    ];

    const breakdown = aggregateCategoryBreakdown(txs, {
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
    });
    expect(breakdown.items[0]).toEqual({
      categoryId: 'housing',
      amountMinor: 100_00_00_000_00,
      percentage: 100,
    });

    const cashflow = aggregateMonthlyCashflow(txs, {
      fromDate: '2026-11-01',
      toDate: '2026-12-31',
    });
    expect(cashflow).toHaveLength(2);
    expect(cashflow[1]?.netMinor).toBe(100_00_00_000_00);

    const yoy = aggregateYearOverYear(txs, 2026);
    expect(yoy).toHaveLength(12);
    expect(yoy[11]?.currentYearMinor).toBe(100_00_00_000_00);
    expect(yoy[11]?.previousYearMinor).toBe(50000);
  });
});
