import { Router } from 'express';
import {
  CreateCategorySchema,
  CreateTransactionSchema,
  SyncPullQuerySchema,
  SyncPushRequestSchema,
  type SyncOpResult,
} from '@finmanager/shared';
import { requireCsrfHeader } from '../middleware/csrf.js';
import { AppError } from '../middleware/errorHandler.js';
import { createRequireAuth } from '../middleware/requireAuth.js';
import { CategoryModel, toCategoryDTO } from '../models/Category.js';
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
                results.push({
                  opId: op.opId,
                  entity: op.entity,
                  entityId: op.entityId,
                  status: 'applied',
                  serverSeq: await getCurrentServerSeq(userId),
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
                results.push({
                  opId: op.opId,
                  entity: op.entity,
                  entityId: op.entityId,
                  status: 'applied',
                  serverSeq: await getCurrentServerSeq(userId),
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

      const [categories, transactions] = await Promise.all([
        CategoryModel.find({ userId, serverSeq: { $gt: cursor } })
          .sort({ serverSeq: 1 })
          .limit(limit),
        TransactionModel.find({ userId, serverSeq: { $gt: cursor } })
          .sort({ serverSeq: 1 })
          .limit(limit),
      ]);

      let nextCursor = cursor;
      for (const c of categories) {
        if (c.serverSeq > nextCursor) nextCursor = c.serverSeq;
      }
      for (const t of transactions) {
        if (t.serverSeq > nextCursor) nextCursor = t.serverSeq;
      }

      const hasMore = categories.length === limit || transactions.length === limit;

      res.status(200).json({
        cursor: nextCursor,
        changes: {
          categories: categories.map(toCategoryDTO),
          transactions: transactions.map(toTransactionDTO),
        },
        hasMore,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
