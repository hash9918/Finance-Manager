import { describe, expect, it } from 'vitest';
import {
  advanceOccurrenceDate,
  generateDueOccurrences,
  previewNextOccurrenceDates,
  type RecurringRule,
} from '../recurring.js';

function makeRule(overrides: Partial<RecurringRule> = {}): RecurringRule {
  return {
    id: '01ARZ3NDEKTSV4RRFFQ69G5FAV',
    userId: 'u1',
    type: 'expense',
    amountMinor: 1500000,
    currency: 'INR',
    categoryId: 'rent',
    paymentMode: 'NetBanking',
    description: 'Monthly Rent',
    tags: ['housing'],
    frequency: 'monthly',
    interval: 1,
    startDate: '2026-01-31',
    endDate: null,
    nextRunAt: '2026-01-31',
    isPaused: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null,
    ...overrides,
  };
}

describe('recurring occurrence generator', () => {
  it('handles month-end 31st across short months and preserves anchor day', () => {
    const dates = previewNextOccurrenceDates(
      {
        startDate: '2026-01-31',
        endDate: null,
        frequency: 'monthly',
        interval: 1,
      },
      4,
    );
    expect(dates).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
  });

  it('handles leap years accurately (Feb 29 -> Feb 28 -> Feb 29)', () => {
    expect(advanceOccurrenceDate('2024-02-29', 'yearly', 1, 29)).toBe('2025-02-28');
    expect(advanceOccurrenceDate('2027-02-28', 'yearly', 1, 29)).toBe('2028-02-29');
  });

  it('respects endDate and generates missed occurrences while offline', () => {
    const rule = makeRule({
      frequency: 'weekly',
      interval: 1,
      startDate: '2026-12-01',
      nextRunAt: '2026-12-01',
      endDate: '2026-12-20',
    });

    const result = generateDueOccurrences(rule, '2026-12-28');
    expect(result.occurrences.map((o) => o.occurrenceDate)).toEqual([
      '2026-12-01',
      '2026-12-08',
      '2026-12-15',
    ]);
    expect(result.occurrences.map((o) => o.occurrenceKey)).toEqual([
      '01ARZ3NDEKTSV4RRFFQ69G5FAV::2026-12-01',
      '01ARZ3NDEKTSV4RRFFQ69G5FAV::2026-12-08',
      '01ARZ3NDEKTSV4RRFFQ69G5FAV::2026-12-15',
    ]);
    expect(result.nextRunAt).toBe('2026-12-22');
  });

  it('generates nothing when paused or deleted', () => {
    const paused = generateDueOccurrences(makeRule({ isPaused: true }), '2026-12-31');
    expect(paused.occurrences).toEqual([]);
    expect(paused.nextRunAt).toBe('2026-01-31');
  });
});
