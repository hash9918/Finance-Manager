import { describe, expect, it } from 'vitest';
import { formatMinorAmountOnly, parseMajorToMinor } from '../currency.js';
import { buildTransactionHashPayload, normalizeDescription } from '../transaction.js';

describe('money utilities', () => {
  it('parses valid major-unit strings to integer minor units without float error', () => {
    expect(parseMajorToMinor('124500.00', 'INR')).toBe(12450000);
    expect(parseMajorToMinor('1,24,500.5', 'INR')).toBe(12450050);
    expect(parseMajorToMinor('19.99', 'INR')).toBe(1999);
    expect(parseMajorToMinor('₹42', 'INR')).toBe(4200);
    expect(parseMajorToMinor('0.05', 'INR')).toBe(5);
  });

  it('rejects invalid or negative strings', () => {
    expect(parseMajorToMinor('', 'INR')).toBeNull();
    expect(parseMajorToMinor('-10', 'INR')).toBeNull();
    expect(parseMajorToMinor('10.123', 'INR')).toBeNull();
    expect(parseMajorToMinor('abc', 'INR')).toBeNull();
  });

  it('formats amount only with en-IN grouping', () => {
    expect(formatMinorAmountOnly(12450000, 'INR')).toBe('1,24,500.00');
  });

  it('normalizes descriptions and builds deterministic hash payload', () => {
    expect(normalizeDescription('  Coffee   at  Starbucks ')).toBe('coffee at starbucks');
    expect(
      buildTransactionHashPayload({
        userId: 'u1',
        occurredAtIso: '2026-12-28T10:15:00.000Z',
        amountMinor: 25000,
        type: 'expense',
        categoryId: 'cat1',
        description: '  Coffee   Shop ',
      }),
    ).toBe('u1|2026-12-28|25000|expense|cat1|coffee shop');
  });
});
