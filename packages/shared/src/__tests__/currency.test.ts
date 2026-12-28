import { describe, expect, it } from 'vitest';
import { formatMinorUnits } from '../currency.js';

describe('formatMinorUnits', () => {
  it('formats INR paise using Indian numbering system', () => {
    expect(formatMinorUnits(12450000, 'INR')).toBe('₹1,24,500.00');
  });

  it('formats zero and negative minor units', () => {
    expect(formatMinorUnits(0, 'INR')).toBe('₹0.00');
    expect(formatMinorUnits(-5025, 'INR')).toBe('-₹50.25');
  });

  it('formats USD cents', () => {
    expect(formatMinorUnits(123456, 'USD')).toBe('$1,234.56');
  });
});
