import { z } from 'zod';
import { CurrencyCodeSchema } from './currency.js';
import {
  PaymentModeSchema,
  TransactionTypeSchema,
  type CreateTransactionInput,
} from './transaction.js';

export const RecurringFrequencySchema = z.enum(['daily', 'weekly', 'monthly', 'yearly']);
export type RecurringFrequency = z.infer<typeof RecurringFrequencySchema>;

const DateOnlySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format');

export const RecurringRuleSchema = z.object({
  id: z.string(),
  userId: z.string(),
  type: TransactionTypeSchema,
  amountMinor: z.number().int().positive(),
  currency: CurrencyCodeSchema,
  categoryId: z.string(),
  paymentMode: PaymentModeSchema,
  description: z.string(),
  tags: z.array(z.string()),
  frequency: RecurringFrequencySchema,
  interval: z.number().int().min(1).max(365),
  startDate: DateOnlySchema,
  endDate: DateOnlySchema.nullable(),
  nextRunAt: DateOnlySchema,
  isPaused: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
  deletedAt: z.string().nullable(),
});
export type RecurringRule = z.infer<typeof RecurringRuleSchema>;

export const CreateRecurringRuleSchema = z.object({
  id: z.string().min(10).max(40).optional(),
  type: TransactionTypeSchema,
  amountMinor: z.number().int().positive('Amount must be greater than zero'),
  currency: CurrencyCodeSchema.default('INR'),
  categoryId: z.string().min(1, 'Category is required'),
  paymentMode: PaymentModeSchema.default('UPI'),
  description: z.string().trim().max(200).default(''),
  tags: z.array(z.string().trim().min(1).max(24)).max(10).default([]),
  frequency: RecurringFrequencySchema,
  interval: z.number().int().min(1).max(365).default(1),
  startDate: DateOnlySchema,
  endDate: DateOnlySchema.nullable().default(null),
  isPaused: z.boolean().default(false),
});
export type CreateRecurringRuleInput = z.infer<typeof CreateRecurringRuleSchema>;

export const UpdateRecurringRuleSchema = z
  .object({
    type: TransactionTypeSchema.optional(),
    amountMinor: z.number().int().positive().optional(),
    currency: CurrencyCodeSchema.optional(),
    categoryId: z.string().min(1).optional(),
    paymentMode: PaymentModeSchema.optional(),
    description: z.string().trim().max(200).optional(),
    tags: z.array(z.string().trim().min(1).max(24)).max(10).optional(),
    frequency: RecurringFrequencySchema.optional(),
    interval: z.number().int().min(1).max(365).optional(),
    startDate: DateOnlySchema.optional(),
    endDate: DateOnlySchema.nullable().optional(),
    nextRunAt: DateOnlySchema.optional(),
    isPaused: z.boolean().optional(),
  })
  .refine((d) => Object.keys(d).length > 0, {
    message: 'At least one field must be provided',
  });
export type UpdateRecurringRuleInput = z.infer<typeof UpdateRecurringRuleSchema>;

export interface RecurringTemplate {
  id: string;
  label: string;
  type: 'expense' | 'income';
  description: string;
  categoryHint: string;
  frequency: RecurringFrequency;
  interval: number;
  paymentMode: 'UPI' | 'Cash' | 'Card' | 'NetBanking';
}

export const RECURRING_TEMPLATES: RecurringTemplate[] = [
  {
    id: 'rent',
    label: 'Rent',
    type: 'expense',
    description: 'Monthly House Rent',
    categoryHint: 'Rent',
    frequency: 'monthly',
    interval: 1,
    paymentMode: 'NetBanking',
  },
  {
    id: 'subscription',
    label: 'Subscription',
    type: 'expense',
    description: 'Monthly Subscription',
    categoryHint: 'Entertainment',
    frequency: 'monthly',
    interval: 1,
    paymentMode: 'Card',
  },
  {
    id: 'sip',
    label: 'SIP',
    type: 'expense',
    description: 'Mutual Fund SIP',
    categoryHint: 'Investments',
    frequency: 'monthly',
    interval: 1,
    paymentMode: 'NetBanking',
  },
  {
    id: 'salary',
    label: 'Salary',
    type: 'income',
    description: 'Monthly Salary',
    categoryHint: 'Salary',
    frequency: 'monthly',
    interval: 1,
    paymentMode: 'NetBanking',
  },
];

function daysInMonthUtc(year: number, month1Based: number): number {
  return new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Advance a YYYY-MM-DD date by one recurring interval, preserving anchorDayOfMonth
 * (e.g. Jan 31 -> Feb 28/29 -> Mar 31) and leap-year Feb 29 -> Feb 28 -> Feb 29.
 */
export function advanceOccurrenceDate(
  currentYYYYMMDD: string,
  frequency: RecurringFrequency,
  interval: number,
  anchorDayOfMonth: number,
): string {
  const [yRaw, mRaw, dRaw] = currentYYYYMMDD.split('-').map(Number);
  const year = yRaw ?? 2026;
  const month = mRaw ?? 1;
  const day = dRaw ?? 1;

  if (frequency === 'daily') {
    const dt = new Date(Date.UTC(year, month - 1, day + interval));
    return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
  }

  if (frequency === 'weekly') {
    const dt = new Date(Date.UTC(year, month - 1, day + interval * 7));
    return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
  }

  if (frequency === 'monthly') {
    const totalMonths = year * 12 + (month - 1) + interval;
    const targetYear = Math.floor(totalMonths / 12);
    const targetMonth = (totalMonths % 12) + 1;
    const targetDay = Math.min(anchorDayOfMonth, daysInMonthUtc(targetYear, targetMonth));
    return `${targetYear}-${pad2(targetMonth)}-${pad2(targetDay)}`;
  }

  // yearly
  const targetYear = year + interval;
  const targetDay = Math.min(anchorDayOfMonth, daysInMonthUtc(targetYear, month));
  return `${targetYear}-${pad2(month)}-${pad2(targetDay)}`;
}

export function previewNextOccurrenceDates(
  params: {
    startDate: string;
    endDate: string | null;
    frequency: RecurringFrequency;
    interval: number;
  },
  count = 3,
): string[] {
  const anchorDay = Number(params.startDate.slice(8, 10)) || 1;
  const dates: string[] = [];
  let cursor = params.startDate;

  for (let i = 0; i < count; i++) {
    if (params.endDate && cursor > params.endDate) break;
    dates.push(cursor);
    cursor = advanceOccurrenceDate(cursor, params.frequency, params.interval, anchorDay);
  }

  return dates;
}

export interface GeneratedOccurrence {
  occurrenceKey: string;
  occurrenceDate: string;
  transactionInput: CreateTransactionInput;
}

/**
 * Pure, idempotent occurrence generator for a recurring rule up to `upToDateYYYYMMDD`.
 * Uses `ruleId::YYYY-MM-DD` as the deterministic occurrenceKey so missed offline days
 * are backfilled cleanly without ever creating duplicates.
 */
export function generateDueOccurrences(
  rule: RecurringRule,
  upToDateYYYYMMDD: string,
): { occurrences: GeneratedOccurrence[]; nextRunAt: string } {
  if (rule.deletedAt !== null || rule.isPaused) {
    return { occurrences: [], nextRunAt: rule.nextRunAt };
  }

  const anchorDay = Number(rule.startDate.slice(8, 10)) || 1;
  const occurrences: GeneratedOccurrence[] = [];
  let cursor = rule.nextRunAt;
  let guard = 0;

  while (cursor <= upToDateYYYYMMDD && guard < 400) {
    if (rule.endDate && cursor > rule.endDate) break;

    occurrences.push({
      occurrenceKey: `${rule.id}::${cursor}`,
      occurrenceDate: cursor,
      transactionInput: {
        type: rule.type,
        amountMinor: rule.amountMinor,
        currency: rule.currency,
        categoryId: rule.categoryId,
        paymentMode: rule.paymentMode,
        occurredAt: `${cursor}T09:00:00.000Z`,
        description: rule.description,
        tags: rule.tags,
      },
    });

    cursor = advanceOccurrenceDate(cursor, rule.frequency, rule.interval, anchorDay);
    guard += 1;
  }

  return { occurrences, nextRunAt: cursor };
}
