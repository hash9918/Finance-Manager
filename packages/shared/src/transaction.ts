import { z } from 'zod';
import { CurrencyCodeSchema } from './currency.js';

export const TransactionTypeSchema = z.enum(['expense', 'income']);
export type TransactionType = z.infer<typeof TransactionTypeSchema>;

export const PaymentModeSchema = z.enum(['UPI', 'Cash', 'Card', 'NetBanking']);
export type PaymentMode = z.infer<typeof PaymentModeSchema>;

export const TransactionSchema = z.object({
  id: z.string(),
  userId: z.string(),
  type: TransactionTypeSchema,
  amountMinor: z.number().int().positive(),
  currency: CurrencyCodeSchema,
  categoryId: z.string(),
  paymentMode: PaymentModeSchema,
  occurredAt: z.string(),
  description: z.string(),
  tags: z.array(z.string()),
  hash: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  deletedAt: z.string().nullable(),
});
export type Transaction = z.infer<typeof TransactionSchema>;

export const CreateTransactionSchema = z.object({
  id: z.string().min(10).max(40).optional(),
  type: TransactionTypeSchema,
  amountMinor: z.number().int().positive('Amount must be greater than zero'),
  currency: CurrencyCodeSchema.default('INR'),
  categoryId: z.string().min(1, 'Category is required'),
  paymentMode: PaymentModeSchema.default('UPI'),
  occurredAt: z.string().datetime({ offset: true }).or(z.string().datetime()),
  description: z.string().trim().max(200, 'Max 200 characters').default(''),
  tags: z.array(z.string().trim().min(1).max(24)).max(10).default([]),
});
export type CreateTransactionInput = z.infer<typeof CreateTransactionSchema>;

export const UpdateTransactionSchema = z
  .object({
    type: TransactionTypeSchema.optional(),
    amountMinor: z.number().int().positive('Amount must be greater than zero').optional(),
    currency: CurrencyCodeSchema.optional(),
    categoryId: z.string().min(1).optional(),
    paymentMode: PaymentModeSchema.optional(),
    occurredAt: z.string().datetime({ offset: true }).or(z.string().datetime()).optional(),
    description: z.string().trim().max(200).optional(),
    tags: z.array(z.string().trim().min(1).max(24)).max(10).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided',
  });
export type UpdateTransactionInput = z.infer<typeof UpdateTransactionSchema>;

export const TransactionListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  from: z.string().optional(),
  to: z.string().optional(),
  type: TransactionTypeSchema.optional(),
  categoryId: z.string().optional(),
  paymentMode: PaymentModeSchema.optional(),
  search: z.string().trim().max(100).optional(),
});
export type TransactionListQuery = z.infer<typeof TransactionListQuerySchema>;

export const PaginatedTransactionsSchema = z.object({
  items: z.array(TransactionSchema),
  total: z.number().int().min(0),
  page: z.number().int().min(1),
  limit: z.number().int().min(1),
  totalPages: z.number().int().min(0),
});
export type PaginatedTransactions = z.infer<typeof PaginatedTransactionsSchema>;

export function normalizeDescription(description: string): string {
  return description.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function buildTransactionHashPayload(params: {
  userId: string;
  occurredAtIso: string;
  amountMinor: number;
  type: TransactionType;
  categoryId: string;
  description: string;
}): string {
  const datePart = params.occurredAtIso.slice(0, 10);
  return [
    params.userId,
    datePart,
    String(params.amountMinor),
    params.type,
    params.categoryId,
    normalizeDescription(params.description),
  ].join('|');
}
