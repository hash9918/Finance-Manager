import { describe, expect, it } from 'vitest';
import {
  evaluateAmountExpression,
  hasMathOperator,
} from '../lib/amountExpression';

describe('evaluateAmountExpression', () => {
  it('adds, subtracts, multiplies, and divides items cleanly', () => {
    expect(evaluateAmountExpression('450+120+80')).toBe(650);
    expect(evaluateAmountExpression('1200÷3')).toBe(400);
    expect(evaluateAmountExpression('1200/3')).toBe(400);
    expect(evaluateAmountExpression('250×2')).toBe(500);
    expect(evaluateAmountExpression('1000-275.50')).toBe(724.5);
  });

  it('respects operator precedence (* and / before + and -)', () => {
    expect(evaluateAmountExpression('100+50×2')).toBe(200);
    expect(evaluateAmountExpression('500-100/2')).toBe(450);
  });

  it('handles trailing operators gracefully during live preview and rejects divide-by-zero', () => {
    expect(evaluateAmountExpression('450+')).toBe(450);
    expect(evaluateAmountExpression('1000/0')).toBeNull();
    expect(evaluateAmountExpression('')).toBeNull();
    expect(hasMathOperator('450')).toBe(false);
    expect(hasMathOperator('450+120')).toBe(true);
    expect(hasMathOperator('1200÷3')).toBe(true);
  });
});
