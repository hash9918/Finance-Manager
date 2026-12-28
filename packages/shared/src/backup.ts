import { z } from 'zod';
import { toLocalDateKey } from './analytics.js';
import { MonthStringSchema } from './budget.js';
import { CategoryTypeSchema, type Category } from './category.js';
import { CurrencyCodeSchema } from './currency.js';
import { PaymentModeSchema, TransactionTypeSchema, type Transaction } from './transaction.js';

export const BACKUP_SCHEMA_VERSION = 1 as const;

export const BackupCategorySchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(40),
  icon: z.string().trim().min(1).max(40).default('Tag'),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .default('#6366F1'),
  type: CategoryTypeSchema.default('expense'),
  isDefault: z.boolean().default(false),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
  deletedAt: z.string().nullable().optional(),
});
export type BackupCategory = z.infer<typeof BackupCategorySchema>;

export const BackupTransactionSchema = z.object({
  id: z.string().min(1),
  type: TransactionTypeSchema,
  amountMinor: z.number().int().positive(),
  currency: CurrencyCodeSchema.default('INR'),
  categoryId: z.string().min(1),
  paymentMode: PaymentModeSchema.default('UPI'),
  occurredAt: z.string().datetime({ offset: true }).or(z.string().datetime()),
  description: z.string().trim().max(200).default(''),
  tags: z.array(z.string().trim().min(1).max(24)).max(10).default([]),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
  deletedAt: z.string().nullable().optional(),
});
export type BackupTransaction = z.infer<typeof BackupTransactionSchema>;

export const BackupBudgetSchema = z.object({
  id: z.string().min(1),
  categoryId: z.string().min(1).nullable().default(null),
  month: MonthStringSchema.nullable().default(null),
  isRecurringMonthly: z.boolean().default(true),
  limitMinor: z.number().int().positive(),
  currency: CurrencyCodeSchema.default('INR'),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
  deletedAt: z.string().nullable().optional(),
});
export type BackupBudget = z.infer<typeof BackupBudgetSchema>;

export const BackupPayloadSchema = z.object({
  schemaVersion: z.literal(BACKUP_SCHEMA_VERSION, {
    errorMap: () => ({ message: 'Unsupported or unknown backup schemaVersion' }),
  }),
  exportedAt: z.string(),
  user: z.object({
    name: z.string(),
    email: z.string().email().optional(),
    defaultCurrency: CurrencyCodeSchema.default('INR'),
  }),
  categories: z.array(BackupCategorySchema).max(500, 'Too many categories in backup'),
  transactions: z.array(BackupTransactionSchema).max(50_000, 'Too many transactions in backup'),
  budgets: z.array(BackupBudgetSchema).max(500, 'Too many budgets in backup').default([]),
  recurringRules: z
    .array(z.record(z.string(), z.unknown()))
    .max(500, 'Too many recurring rules in backup')
    .default([]),
});
export type BackupPayload = z.infer<typeof BackupPayloadSchema>;

export const EncryptedBackupEnvelopeSchema = z.object({
  encrypted: z.literal(true),
  schemaVersion: z.literal(BACKUP_SCHEMA_VERSION),
  algorithm: z.literal('AES-GCM'),
  kdf: z.literal('PBKDF2'),
  iterations: z.number().int().positive(),
  salt: z.string().min(1),
  iv: z.string().min(1),
  ciphertext: z.string().min(1),
});
export type EncryptedBackupEnvelope = z.infer<typeof EncryptedBackupEnvelopeSchema>;

export const RestoreModeSchema = z.enum(['merge', 'overwrite']);
export type RestoreMode = z.infer<typeof RestoreModeSchema>;

export const RestoreRequestSchema = z.object({
  mode: RestoreModeSchema.default('merge'),
  dryRun: z.boolean().default(false),
  backup: BackupPayloadSchema,
});
export type RestoreRequest = z.infer<typeof RestoreRequestSchema>;

export const RestoreCountsSchema = z.object({
  categories: z.number().int().min(0),
  transactions: z.number().int().min(0),
  budgets: z.number().int().min(0),
});

export const RestoreReportSchema = z.object({
  dryRun: z.boolean(),
  mode: RestoreModeSchema,
  added: RestoreCountsSchema,
  skippedDuplicates: RestoreCountsSchema,
  updated: RestoreCountsSchema,
  failed: z.array(
    z.object({
      entity: z.string(),
      id: z.string().optional(),
      reason: z.string(),
    }),
  ),
});
export type RestoreReport = z.infer<typeof RestoreReportSchema>;

function escapeCsvCell(raw: string): string {
  // Neutralize spreadsheet formula prefixes (=, +, -, @)
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function transactionsToCsv(
  transactions: Transaction[],
  categories: Category[],
): string {
  const catNames = new Map(categories.map((c) => [c.id, c.name]));
  const header = [
    'Date',
    'Type',
    'Category',
    'Amount',
    'Currency',
    'Payment Mode',
    'Description',
    'Tags',
    'ID',
  ].join(',');

  const lines = transactions
    .filter((tx) => tx.deletedAt === null)
    .map((tx) => {
      const major = (tx.amountMinor / 100).toFixed(2);
      return [
        escapeCsvCell(toLocalDateKey(tx.occurredAt, 'Asia/Kolkata')),
        escapeCsvCell(tx.type),
        escapeCsvCell(catNames.get(tx.categoryId) ?? 'Uncategorized'),
        major,
        escapeCsvCell(tx.currency),
        escapeCsvCell(tx.paymentMode),
        escapeCsvCell(tx.description),
        escapeCsvCell(tx.tags.join('; ')),
        escapeCsvCell(tx.id),
      ].join(',');
    });

  return '\uFEFF' + [header, ...lines].join('\n');
}
