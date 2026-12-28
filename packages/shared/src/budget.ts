import { z } from 'zod';
import { toLocalDateKey } from './analytics.js';
import { CurrencyCodeSchema } from './currency.js';
import type { Transaction } from './transaction.js';

export const MonthStringSchema = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Month must be in YYYY-MM format');

export const BudgetSchema = z.object({
  id: z.string(),
  userId: z.string(),
  categoryId: z.string().nullable(),
  month: MonthStringSchema.nullable(),
  isRecurringMonthly: z.boolean(),
  limitMinor: z.number().int().positive(),
  currency: CurrencyCodeSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
  deletedAt: z.string().nullable(),
});
export type Budget = z.infer<typeof BudgetSchema>;

export const CreateBudgetSchema = z
  .object({
    id: z.string().min(10).max(40).optional(),
    categoryId: z.string().min(1).nullable().default(null),
    month: MonthStringSchema.nullable().default(null),
    isRecurringMonthly: z.boolean().default(true),
    limitMinor: z.number().int().positive('Budget limit must be greater than zero'),
    currency: CurrencyCodeSchema.default('INR'),
  })
  .refine((d) => d.isRecurringMonthly || d.month !== null, {
    message: 'Month is required when budget is not recurring monthly',
  });
export type CreateBudgetInput = z.infer<typeof CreateBudgetSchema>;

export const UpdateBudgetSchema = z
  .object({
    categoryId: z.string().min(1).nullable().optional(),
    month: MonthStringSchema.nullable().optional(),
    isRecurringMonthly: z.boolean().optional(),
    limitMinor: z.number().int().positive('Budget limit must be greater than zero').optional(),
    currency: CurrencyCodeSchema.optional(),
  })
  .refine((d) => Object.keys(d).length > 0, {
    message: 'At least one field must be provided',
  });
export type UpdateBudgetInput = z.infer<typeof UpdateBudgetSchema>;

export type BudgetThreshold = 'ok' | 'warning' | 'exceeded';

export interface BudgetProgress {
  spentMinor: number;
  limitMinor: number;
  remainingMinor: number;
  percentage: number;
  threshold: BudgetThreshold;
}

/**
 * Determine budget alert threshold from spent percentage:
 * - below 80%: 'ok' (emerald)
 * - 80% to <100%: 'warning' (amber)
 * - 100% and above: 'exceeded' (pulsing rose)
 */
export function getBudgetThreshold(percentage: number): BudgetThreshold {
  if (percentage >= 100) return 'exceeded';
  if (percentage >= 80) return 'warning';
  return 'ok';
}

export function computeBudgetProgress(params: {
  spentMinor: number;
  limitMinor: number;
}): BudgetProgress {
  const spentMinor = Math.max(0, Math.trunc(params.spentMinor));
  const limitMinor = Math.max(0, Math.trunc(params.limitMinor));
  const remainingMinor = limitMinor - spentMinor;
  const percentage =
    limitMinor > 0 ? Math.round((spentMinor / limitMinor) * 1000) / 10 : 0;

  return {
    spentMinor,
    limitMinor,
    remainingMinor,
    percentage,
    threshold: getBudgetThreshold(percentage),
  };
}

export interface MonthlySpendingSummary {
  month: string;
  totalExpenseMinor: number;
  totalIncomeMinor: number;
  netMinor: number;
  byCategory: Record<string, number>;
}

/**
 * Pure aggregation of monthly spending per category from a list of transactions.
 * Ignores soft-deleted records and only counts 'expense' transactions toward category spend.
 * Uses the given IANA timezone (default Asia/Kolkata) so month totals match Analytics.
 */
export function computeMonthlySpendingByCategory(
  transactions: Array<Pick<Transaction, 'type' | 'amountMinor' | 'categoryId' | 'occurredAt' | 'deletedAt'>>,
  monthYYYYMM: string,
  timeZone = 'Asia/Kolkata',
): MonthlySpendingSummary {
  let totalExpenseMinor = 0;
  let totalIncomeMinor = 0;
  const byCategory: Record<string, number> = {};

  for (const tx of transactions) {
    if (tx.deletedAt !== null) continue;
    const localDateKey = toLocalDateKey(tx.occurredAt, timeZone);
    if (!localDateKey.startsWith(monthYYYYMM)) continue;

    if (tx.type === 'income') {
      totalIncomeMinor += tx.amountMinor;
    } else {
      totalExpenseMinor += tx.amountMinor;
      byCategory[tx.categoryId] = (byCategory[tx.categoryId] ?? 0) + tx.amountMinor;
    }
  }

  return {
    month: monthYYYYMM,
    totalExpenseMinor,
    totalIncomeMinor,
    netMinor: totalIncomeMinor - totalExpenseMinor,
    byCategory,
  };
}

/**
 * Resolve active budgets for a given YYYY-MM month.
 * If both a month-specific budget and a recurring-monthly budget exist for the same
 * categoryId (or overall null), the month-specific budget takes precedence.
 */
export function resolveEffectiveBudgetsForMonth(
  budgets: Budget[],
  monthYYYYMM: string,
): {
  overall: Budget | null;
  byCategory: Map<string, Budget>;
} {
  let overall: Budget | null = null;
  const byCategory = new Map<string, Budget>();

  const active = budgets.filter((b) => b.deletedAt === null);

  // First pass: apply recurring-monthly defaults
  for (const b of active) {
    if (!b.isRecurringMonthly) continue;
    if (b.categoryId === null) {
      overall = b;
    } else {
      byCategory.set(b.categoryId, b);
    }
  }

  // Second pass: override with explicit month-specific budgets
  for (const b of active) {
    if (b.month !== monthYYYYMM) continue;
    if (b.categoryId === null) {
      overall = b;
    } else {
      byCategory.set(b.categoryId, b);
    }
  }

  return { overall, byCategory };
}
