import { Router } from 'express';
import {
  CreateBudgetSchema,
  CreateCategorySchema,
  CreateRecurringRuleSchema,
  CreateTransactionSchema,
  SyncPullQuerySchema,
  SyncPushRequestSchema,
  type SyncOpResult,
} from '@finmanager/shared';
import { requireCsrfHeader } from '../middleware/csrf.js';
import { AppError } from '../middleware/errorHandler.js';
import { createRequireAuth } from '../middleware/requireAuth.js';
import { BudgetModel, toBudgetDTO } from '../models/Budget.js';
import { CategoryModel, toCategoryDTO } from '../models/Category.js';
import { RecurringRuleModel, toRecurringRuleDTO } from '../models/RecurringRule.js';
import { getCurrentServerSeq, nextServerSeq } from '../models/SyncCounter.js';
import { SyncOpLogModel } from '../models/SyncOpLog.js';
import { toTransactionDTO, TransactionModel } from '../models/Transaction.js';
import {
  backfillMissingServerSeq,
  seedDefaultCategoriesForUser,
} from '../services/categoryService.js';
import { computeTransactionHash } from '../services/hashService.js';

export function createSyncRouter(jwtAccessSecret: string): Router {
  const router = Router();
  const requireAuth = createRequireAuth(jwtAccessSecret);

  router.use(requireAuth);

  router.post('/push', requireCsrfHeader, async (req, res, next) => {
    try {
      const userId = req.user?.id;
      if (!userId) throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');

      const { ops } = SyncPushRequestSchema.parse(req.body);
      const results: SyncOpResult[] = [];

      for (const op of ops) {
        // 1. Idempotency check by (userId, opId)
        const existingLog = await SyncOpLogModel.findOne({ userId, opId: op.opId });
        if (existingLog) {
          results.push({
            opId: op.opId,
            entity: op.entity,
            entityId: op.entityId,
            status: 'duplicate',
            serverSeq: existingLog.serverSeq,
          });
          continue;
        }

        const clientUpdatedAt = new Date(op.clientUpdatedAt);
        if (Number.isNaN(clientUpdatedAt.getTime())) {
          results.push({
            opId: op.opId,
            entity: op.entity,
            entityId: op.entityId,
            status: 'error',
            error: 'Invalid clientUpdatedAt timestamp',
          });
          continue;
        }

        try {
          if (op.entity === 'category') {
            const existing = await CategoryModel.findById(op.entityId);
            if (existing && existing.userId !== userId) {
              results.push({
                opId: op.opId,
                entity: op.entity,
                entityId: op.entityId,
                status: 'error',
                error: 'Category not found',
              });
              continue;
            }

            if (existing && existing.updatedAt.getTime() > clientUpdatedAt.getTime()) {
              await SyncOpLogModel.create({
                userId,
                opId: op.opId,
                entity: op.entity,
                entityId: op.entityId,
                status: 'conflict_ignored',
                serverSeq: existing.serverSeq,
              });
              results.push({
                opId: op.opId,
                entity: op.entity,
                entityId: op.entityId,
                status: 'conflict_ignored',
                serverSeq: existing.serverSeq,
              });
              continue;
            }

            if (op.operation === 'delete') {
              if (!existing) {
                const seq = await getCurrentServerSeq(userId);
                await SyncOpLogModel.create({
                  userId,
                  opId: op.opId,
                  entity: op.entity,
                  entityId: op.entityId,
                  status: 'applied',
                  serverSeq: seq,
                });
                results.push({
                  opId: op.opId,
                  entity: op.entity,
                  entityId: op.entityId,
                  status: 'applied',
                  serverSeq: seq,
                });
                continue;
              }
              const seq = await nextServerSeq(userId);
              existing.deletedAt = clientUpdatedAt;
              existing.serverSeq = seq;
              existing.updatedAt = clientUpdatedAt;
              await existing.save({ timestamps: false });

              await SyncOpLogModel.create({
                userId,
                opId: op.opId,
                entity: op.entity,
                entityId: op.entityId,
                status: 'applied',
                serverSeq: seq,
              });
              results.push({
                opId: op.opId,
                entity: op.entity,
                entityId: op.entityId,
                status: 'applied',
                serverSeq: seq,
              });
              continue;
            }

            const parsed = CreateCategorySchema.safeParse({
              ...op.payload,
              id: op.entityId,
            });
            if (!parsed.success) {
              results.push({
                opId: op.opId,
                entity: op.entity,
                entityId: op.entityId,
                status: 'error',
                error: 'Invalid category payload',
              });
              continue;
            }

            const seq = await nextServerSeq(userId);
            if (existing) {
              existing.name = parsed.data.name;
              existing.icon = parsed.data.icon;
              existing.color = parsed.data.color;
              existing.type = parsed.data.type;
              existing.deletedAt = null;
              existing.serverSeq = seq;
              existing.updatedAt = clientUpdatedAt;
              await existing.save({ timestamps: false });
            } else {
              await new CategoryModel({
                _id: op.entityId,
                userId,
                name: parsed.data.name,
                icon: parsed.data.icon,
                color: parsed.data.color,
                type: parsed.data.type,
                isDefault: false,
                serverSeq: seq,
                deletedAt: null,
                createdAt: new Date(op.createdAt),
                updatedAt: clientUpdatedAt,
              }).save({ timestamps: false });
            }

            await SyncOpLogModel.create({
              userId,
              opId: op.opId,
              entity: op.entity,
              entityId: op.entityId,
              status: 'applied',
              serverSeq: seq,
            });
            results.push({
              opId: op.opId,
              entity: op.entity,
              entityId: op.entityId,
              status: 'applied',
              serverSeq: seq,
            });
          } else if (op.entity === 'budget') {
            const existing = await BudgetModel.findById(op.entityId);
            if (existing && existing.userId !== userId) {
              results.push({
                opId: op.opId,
                entity: op.entity,
                entityId: op.entityId,
                status: 'error',
                error: 'Budget not found',
              });
              continue;
            }

            if (existing && existing.updatedAt.getTime() > clientUpdatedAt.getTime()) {
              await SyncOpLogModel.create({
                userId,
                opId: op.opId,
                entity: op.entity,
                entityId: op.entityId,
                status: 'conflict_ignored',
                serverSeq: existing.serverSeq,
              });
              results.push({
                opId: op.opId,
                entity: op.entity,
                entityId: op.entityId,
                status: 'conflict_ignored',
                serverSeq: existing.serverSeq,
              });
              continue;
            }

            if (op.operation === 'delete') {
              if (!existing) {
                const seq = await getCurrentServerSeq(userId);
                await SyncOpLogModel.create({
                  userId,
                  opId: op.opId,
                  entity: op.entity,
                  entityId: op.entityId,
                  status: 'applied',
                  serverSeq: seq,
                });
                results.push({
                  opId: op.opId,
                  entity: op.entity,
                  entityId: op.entityId,
                  status: 'applied',
                  serverSeq: seq,
                });
                continue;
              }
              const seq = await nextServerSeq(userId);
              existing.deletedAt = clientUpdatedAt;
              existing.serverSeq = seq;
              existing.updatedAt = clientUpdatedAt;
              await existing.save({ timestamps: false });

              await SyncOpLogModel.create({
                userId,
                opId: op.opId,
                entity: op.entity,
                entityId: op.entityId,
                status: 'applied',
                serverSeq: seq,
              });
              results.push({
                opId: op.opId,
                entity: op.entity,
                entityId: op.entityId,
                status: 'applied',
                serverSeq: seq,
              });
              continue;
            }

            const parsed = CreateBudgetSchema.safeParse({
              ...op.payload,
              id: op.entityId,
            });
            if (!parsed.success) {
              results.push({
                opId: op.opId,
                entity: op.entity,
                entityId: op.entityId,
                status: 'error',
                error: 'Invalid budget payload',
              });
              continue;
            }

            if (parsed.data.categoryId !== null) {
              const cat = await CategoryModel.findOne({ _id: parsed.data.categoryId, userId });
              if (!cat) {
                results.push({
                  opId: op.opId,
                  entity: op.entity,
                  entityId: op.entityId,
                  status: 'error',
                  error: 'Category not found',
                });
                continue;
              }
            }

            const seq = await nextServerSeq(userId);
            if (existing) {
              existing.categoryId = parsed.data.categoryId;
              existing.month = parsed.data.month;
              existing.isRecurringMonthly = parsed.data.isRecurringMonthly;
              existing.limitMinor = parsed.data.limitMinor;
              existing.currency = parsed.data.currency;
              existing.deletedAt = null;
              existing.serverSeq = seq;
              existing.updatedAt = clientUpdatedAt;
              await existing.save({ timestamps: false });
            } else {
              await new BudgetModel({
                _id: op.entityId,
                userId,
                categoryId: parsed.data.categoryId,
                month: parsed.data.month,
                isRecurringMonthly: parsed.data.isRecurringMonthly,
                limitMinor: parsed.data.limitMinor,
                currency: parsed.data.currency,
                serverSeq: seq,
                deletedAt: null,
                createdAt: new Date(op.createdAt),
                updatedAt: clientUpdatedAt,
              }).save({ timestamps: false });
            }

            await SyncOpLogModel.create({
              userId,
              opId: op.opId,
              entity: op.entity,
              entityId: op.entityId,
              status: 'applied',
              serverSeq: seq,
            });
            results.push({
              opId: op.opId,
              entity: op.entity,
              entityId: op.entityId,
              status: 'applied',
              serverSeq: seq,
            });
          } else if (op.entity === 'recurringRule') {
            const existing = await RecurringRuleModel.findById(op.entityId);
            if (existing && existing.userId !== userId) {
              results.push({
                opId: op.opId,
                entity: op.entity,
                entityId: op.entityId,
                status: 'error',
                error: 'Recurring rule not found',
              });
              continue;
            }

            if (existing && existing.updatedAt.getTime() > clientUpdatedAt.getTime()) {
              await SyncOpLogModel.create({
                userId,
                opId: op.opId,
                entity: op.entity,
                entityId: op.entityId,
                status: 'conflict_ignored',
                serverSeq: existing.serverSeq,
              });
              results.push({
                opId: op.opId,
                entity: op.entity,
                entityId: op.entityId,
                status: 'conflict_ignored',
                serverSeq: existing.serverSeq,
              });
              continue;
            }

            if (op.operation === 'delete') {
              if (!existing) {
                const seq = await getCurrentServerSeq(userId);
                await SyncOpLogModel.create({
                  userId,
                  opId: op.opId,
                  entity: op.entity,
                  entityId: op.entityId,
                  status: 'applied',
                  serverSeq: seq,
                });
                results.push({
                  opId: op.opId,
                  entity: op.entity,
                  entityId: op.entityId,
                  status: 'applied',
                  serverSeq: seq,
                });
                continue;
              }
              const seq = await nextServerSeq(userId);
              existing.deletedAt = clientUpdatedAt;
              existing.serverSeq = seq;
              existing.updatedAt = clientUpdatedAt;
              await existing.save({ timestamps: false });

              await SyncOpLogModel.create({
                userId,
                opId: op.opId,
                entity: op.entity,
                entityId: op.entityId,
                status: 'applied',
                serverSeq: seq,
              });
              results.push({
                opId: op.opId,
                entity: op.entity,
                entityId: op.entityId,
                status: 'applied',
                serverSeq: seq,
              });
              continue;
            }

            const parsed = CreateRecurringRuleSchema.safeParse({
              ...op.payload,
              id: op.entityId,
            });
            if (!parsed.success) {
              results.push({
                opId: op.opId,
                entity: op.entity,
                entityId: op.entityId,
                status: 'error',
                error: 'Invalid recurring rule payload',
              });
              continue;
            }

            const nextRunAt =
              typeof op.payload['nextRunAt'] === 'string'
                ? op.payload['nextRunAt']
                : parsed.data.startDate;

            const seq = await nextServerSeq(userId);
            if (existing) {
              existing.type = parsed.data.type;
              existing.amountMinor = parsed.data.amountMinor;
              existing.currency = parsed.data.currency;
              existing.categoryId = parsed.data.categoryId;
              existing.paymentMode = parsed.data.paymentMode;
              existing.description = parsed.data.description;
              existing.tags = parsed.data.tags;
              existing.frequency = parsed.data.frequency;
              existing.interval = parsed.data.interval;
              existing.startDate = parsed.data.startDate;
              existing.endDate = parsed.data.endDate;
              existing.nextRunAt = nextRunAt;
              existing.isPaused = parsed.data.isPaused;
              existing.deletedAt = null;
              existing.serverSeq = seq;
              existing.updatedAt = clientUpdatedAt;
              await existing.save({ timestamps: false });
            } else {
              await new RecurringRuleModel({
                _id: op.entityId,
                userId,
                type: parsed.data.type,
                amountMinor: parsed.data.amountMinor,
                currency: parsed.data.currency,
                categoryId: parsed.data.categoryId,
                paymentMode: parsed.data.paymentMode,
                description: parsed.data.description,
                tags: parsed.data.tags,
                frequency: parsed.data.frequency,
                interval: parsed.data.interval,
                startDate: parsed.data.startDate,
                endDate: parsed.data.endDate,
                nextRunAt,
                isPaused: parsed.data.isPaused,
                serverSeq: seq,
                deletedAt: null,
                createdAt: new Date(op.createdAt),
                updatedAt: clientUpdatedAt,
              }).save({ timestamps: false });
            }

            await SyncOpLogModel.create({
              userId,
              opId: op.opId,
              entity: op.entity,
              entityId: op.entityId,
              status: 'applied',
              serverSeq: seq,
            });
            results.push({
              opId: op.opId,
              entity: op.entity,
              entityId: op.entityId,
              status: 'applied',
              serverSeq: seq,
            });
          } else {
            // Transaction op
            const existing = await TransactionModel.findById(op.entityId);
            if (existing && existing.userId !== userId) {
              results.push({
                opId: op.opId,
                entity: op.entity,
                entityId: op.entityId,
                status: 'error',
                error: 'Transaction not found',
              });
              continue;
            }

            if (existing && existing.updatedAt.getTime() > clientUpdatedAt.getTime()) {
              await SyncOpLogModel.create({
                userId,
                opId: op.opId,
                entity: op.entity,
                entityId: op.entityId,
                status: 'conflict_ignored',
                serverSeq: existing.serverSeq,
              });
              results.push({
                opId: op.opId,
                entity: op.entity,
                entityId: op.entityId,
                status: 'conflict_ignored',
                serverSeq: existing.serverSeq,
              });
              continue;
            }

            if (op.operation === 'delete') {
              if (!existing) {
                const seq = await getCurrentServerSeq(userId);
                await SyncOpLogModel.create({
                  userId,
                  opId: op.opId,
                  entity: op.entity,
                  entityId: op.entityId,
                  status: 'applied',
                  serverSeq: seq,
                });
                results.push({
                  opId: op.opId,
                  entity: op.entity,
                  entityId: op.entityId,
                  status: 'applied',
                  serverSeq: seq,
                });
                continue;
              }
              const seq = await nextServerSeq(userId);
              existing.deletedAt = clientUpdatedAt;
              existing.serverSeq = seq;
              existing.updatedAt = clientUpdatedAt;
              await existing.save({ timestamps: false });

              await SyncOpLogModel.create({
                userId,
                opId: op.opId,
                entity: op.entity,
                entityId: op.entityId,
                status: 'applied',
                serverSeq: seq,
              });
              results.push({
                opId: op.opId,
                entity: op.entity,
                entityId: op.entityId,
                status: 'applied',
                serverSeq: seq,
              });
              continue;
            }

            const parsed = CreateTransactionSchema.safeParse({
              ...op.payload,
              id: op.entityId,
            });
            if (!parsed.success) {
              results.push({
                opId: op.opId,
                entity: op.entity,
                entityId: op.entityId,
                status: 'error',
                error: 'Invalid transaction payload',
              });
              continue;
            }

            const cat = await CategoryModel.findOne({ _id: parsed.data.categoryId, userId });
            if (!cat) {
              results.push({
                opId: op.opId,
                entity: op.entity,
                entityId: op.entityId,
                status: 'error',
                error: 'Category not found',
              });
              continue;
            }

            const occurredDate = new Date(parsed.data.occurredAt);
            const hash = computeTransactionHash({
              userId,
              occurredAtIso: occurredDate.toISOString(),
              amountMinor: parsed.data.amountMinor,
              type: parsed.data.type,
              categoryId: parsed.data.categoryId,
              description: parsed.data.description,
            });

            const seq = await nextServerSeq(userId);
            if (existing) {
              existing.type = parsed.data.type;
              existing.amountMinor = parsed.data.amountMinor;
              existing.currency = parsed.data.currency;
              existing.categoryId = parsed.data.categoryId;
              existing.paymentMode = parsed.data.paymentMode;
              existing.occurredAt = occurredDate;
              existing.description = parsed.data.description;
              existing.tags = parsed.data.tags;
              existing.hash = hash;
              existing.deletedAt = null;
              existing.serverSeq = seq;
              existing.updatedAt = clientUpdatedAt;
              await existing.save({ timestamps: false });
            } else {
              await new TransactionModel({
                _id: op.entityId,
                userId,
                type: parsed.data.type,
                amountMinor: parsed.data.amountMinor,
                currency: parsed.data.currency,
                categoryId: parsed.data.categoryId,
                paymentMode: parsed.data.paymentMode,
                occurredAt: occurredDate,
                description: parsed.data.description,
                tags: parsed.data.tags,
                hash,
                serverSeq: seq,
                deletedAt: null,
                createdAt: new Date(op.createdAt),
                updatedAt: clientUpdatedAt,
              }).save({ timestamps: false });
            }

            await SyncOpLogModel.create({
              userId,
              opId: op.opId,
              entity: op.entity,
              entityId: op.entityId,
              status: 'applied',
              serverSeq: seq,
            });
            results.push({
              opId: op.opId,
              entity: op.entity,
              entityId: op.entityId,
              status: 'applied',
              serverSeq: seq,
            });
          }
        } catch (err) {
          results.push({
            opId: op.opId,
            entity: op.entity,
            entityId: op.entityId,
            status: 'error',
            error: err instanceof Error ? err.message : 'Failed to apply sync operation',
          });
        }
      }

      const cursor = await getCurrentServerSeq(userId);
      res.status(200).json({ results, cursor });
    } catch (err) {
      next(err);
    }
  });

  router.get('/pull', async (req, res, next) => {
    try {
      const userId = req.user?.id;
      if (!userId) throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');

      const { cursor, limit } = SyncPullQuerySchema.parse(req.query);

      if (cursor === 0) {
        await seedDefaultCategoriesForUser(userId);
        await backfillMissingServerSeq(userId);
      }

      const [categories, transactions, budgets, recurringRules] = await Promise.all([
        CategoryModel.find({ userId, serverSeq: { $gt: cursor } })
          .sort({ serverSeq: 1 })
          .limit(limit),
        TransactionModel.find({ userId, serverSeq: { $gt: cursor } })
          .sort({ serverSeq: 1 })
          .limit(limit),
        BudgetModel.find({ userId, serverSeq: { $gt: cursor } })
          .sort({ serverSeq: 1 })
          .limit(limit),
        RecurringRuleModel.find({ userId, serverSeq: { $gt: cursor } })
          .sort({ serverSeq: 1 })
          .limit(limit),
      ]);

      // Cap nextCursor at the minimum lastSeq of any truncated collection so higher-seq
      // items from smaller collections never jump the cursor past unpulled items.
      const catLast = categories.length === limit ? (categories[categories.length - 1]?.serverSeq ?? Infinity) : Infinity;
      const txLast = transactions.length === limit ? (transactions[transactions.length - 1]?.serverSeq ?? Infinity) : Infinity;
      const budgetLast = budgets.length === limit ? (budgets[budgets.length - 1]?.serverSeq ?? Infinity) : Infinity;
      const ruleLast =
        recurringRules.length === limit
          ? (recurringRules[recurringRules.length - 1]?.serverSeq ?? Infinity)
          : Infinity;
      const safeCap = Math.min(catLast, txLast, budgetLast, ruleLast);
      const hasMore = Number.isFinite(safeCap);

      const boundedCategories = hasMore
        ? categories.filter((c) => c.serverSeq <= safeCap)
        : categories;
      const boundedTransactions = hasMore
        ? transactions.filter((t) => t.serverSeq <= safeCap)
        : transactions;
      const boundedBudgets = hasMore
        ? budgets.filter((b) => b.serverSeq <= safeCap)
        : budgets;
      const boundedRules = hasMore
        ? recurringRules.filter((r) => r.serverSeq <= safeCap)
        : recurringRules;

      let nextCursor = cursor;
      for (const c of boundedCategories) {
        if (c.serverSeq > nextCursor) nextCursor = c.serverSeq;
      }
      for (const t of boundedTransactions) {
        if (t.serverSeq > nextCursor) nextCursor = t.serverSeq;
      }
      for (const b of boundedBudgets) {
        if (b.serverSeq > nextCursor) nextCursor = b.serverSeq;
      }
      for (const r of boundedRules) {
        if (r.serverSeq > nextCursor) nextCursor = r.serverSeq;
      }

      res.status(200).json({
        cursor: nextCursor,
        changes: {
          categories: boundedCategories.map(toCategoryDTO),
          transactions: boundedTransactions.map(toTransactionDTO),
          budgets: boundedBudgets.map(toBudgetDTO),
          recurringRules: boundedRules.map(toRecurringRuleDTO),
        },
        hasMore,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
