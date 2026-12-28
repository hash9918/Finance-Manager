import { z } from 'zod';
import { BudgetSchema } from './budget.js';
import { CategorySchema } from './category.js';
import { RecurringRuleSchema } from './recurring.js';
import { TransactionSchema } from './transaction.js';

export const SyncEntitySchema = z.enum([
  'category',
  'transaction',
  'budget',
  'recurringRule',
]);
export type SyncEntity = z.infer<typeof SyncEntitySchema>;

export const SyncOperationSchema = z.enum(['upsert', 'delete']);
export type SyncOperation = z.infer<typeof SyncOperationSchema>;

export const SyncOutboxOpSchema = z.object({
  opId: z.string().min(10).max(60),
  entity: SyncEntitySchema,
  entityId: z.string().min(10).max(60),
  operation: SyncOperationSchema,
  payload: z.record(z.string(), z.unknown()),
  clientUpdatedAt: z.string().datetime({ offset: true }).or(z.string().datetime()),
  createdAt: z.string().datetime({ offset: true }).or(z.string().datetime()),
});
export type SyncOutboxOp = z.infer<typeof SyncOutboxOpSchema>;

export const SyncPushRequestSchema = z.object({
  ops: z.array(SyncOutboxOpSchema).min(1).max(200),
});
export type SyncPushRequest = z.infer<typeof SyncPushRequestSchema>;

export const SyncOpStatusSchema = z.enum([
  'applied',
  'duplicate',
  'conflict_ignored',
  'error',
]);
export type SyncOpStatus = z.infer<typeof SyncOpStatusSchema>;

export const SyncOpResultSchema = z.object({
  opId: z.string(),
  entity: SyncEntitySchema,
  entityId: z.string(),
  status: SyncOpStatusSchema,
  serverSeq: z.number().int().min(0).optional(),
  error: z.string().optional(),
});
export type SyncOpResult = z.infer<typeof SyncOpResultSchema>;

export const SyncPushResponseSchema = z.object({
  results: z.array(SyncOpResultSchema),
  cursor: z.number().int().min(0),
});
export type SyncPushResponse = z.infer<typeof SyncPushResponseSchema>;

export const SyncPullQuerySchema = z.object({
  cursor: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(500).default(200),
});
export type SyncPullQuery = z.infer<typeof SyncPullQuerySchema>;

export const SyncPullResponseSchema = z.object({
  cursor: z.number().int().min(0),
  changes: z.object({
    categories: z.array(CategorySchema),
    transactions: z.array(TransactionSchema),
    budgets: z.array(BudgetSchema),
    recurringRules: z.array(RecurringRuleSchema).default([]),
  }),
  hasMore: z.boolean(),
});
export type SyncPullResponse = z.infer<typeof SyncPullResponseSchema>;
