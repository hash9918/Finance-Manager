import { Router } from 'express';
import {
  CreateBudgetSchema,
  CreateCategorySchema,
  CreateRecurringRuleSchema,
  CreateTransactionSchema,
  SyncPullQuerySchema,
  SyncPushRequestSchema,
  type SyncEntity,
  type SyncOpResult,
} from '@finmanager/shared';
import { requireCsrfHeader } from '../middleware/csrf.js';
import { AppError } from '../middleware/errorHandler.js';
import { createRequireAuth } from '../middleware/requireAuth.js';
import { BudgetModel, toBudgetDTO, type BudgetDocument } from '../models/Budget.js';
import { CategoryModel, toCategoryDTO, type CategoryDocument } from '../models/Category.js';
import {
  RecurringRuleModel,
  toRecurringRuleDTO,
  type RecurringRuleDocument,
} from '../models/RecurringRule.js';
import { getCurrentServerSeq, nextServerSeqRange } from '../models/SyncCounter.js';
import { SyncOpLogModel } from '../models/SyncOpLog.js';
import {
  toTransactionDTO,
  TransactionModel,
  type TransactionDocument,
} from '../models/Transaction.js';
import {
  backfillMissingServerSeq,
  seedDefaultCategoriesForUser,
} from '../services/categoryService.js';
import { computeTransactionHash } from '../services/hashService.js';

interface LeanBase {
  _id: string;
  userId: string;
  serverSeq: number;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

type LeanCategory = LeanBase &
  Pick<CategoryDocument, 'name' | 'icon' | 'color' | 'type' | 'isDefault'>;
type LeanBudget = LeanBase &
  Pick<BudgetDocument, 'categoryId' | 'month' | 'isRecurringMonthly' | 'limitMinor' | 'currency'>;
type LeanRecurringRule = LeanBase &
  Pick<
    RecurringRuleDocument,
    | 'type'
    | 'amountMinor'
    | 'currency'
    | 'categoryId'
    | 'paymentMode'
    | 'description'
    | 'tags'
    | 'frequency'
    | 'interval'
    | 'startDate'
    | 'endDate'
    | 'nextRunAt'
    | 'isPaused'
  >;
type LeanTransaction = LeanBase &
  Pick<
    TransactionDocument,
    | 'type'
    | 'amountMinor'
    | 'currency'
    | 'categoryId'
    | 'paymentMode'
    | 'occurredAt'
    | 'description'
    | 'tags'
    | 'hash'
  >;

interface StagedWrite {
  entity: SyncEntity;
  isUpdate: boolean;
  filterId: string;
  doc: object;
  resultIndex: number;
  logIndex: number;
}

interface StagedOpLog {
  userId: string;
  opId: string;
  entity: SyncEntity;
  entityId: string;
  status: 'applied' | 'conflict_ignored';
  serverSeq: number;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function runBulkWrite(model: { bulkWrite: (ops: any[], opts?: any) => Promise<unknown> }, ops: any[]) {
  if (ops.length === 0) return;
  await model.bulkWrite(ops, { ordered: false });
}

export function createSyncRouter(jwtAccessSecret: string): Router {
  const router = Router();
  const requireAuth = createRequireAuth(jwtAccessSecret);

  router.use(requireAuth);

  router.post('/push', requireCsrfHeader, async (req, res, next) => {
    try {
      const userId = req.user?.id;
      if (!userId) throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');

      const { ops } = SyncPushRequestSchema.parse(req.body);
      if (ops.length === 0) {
        const cursor = await getCurrentServerSeq(userId);
        res.status(200).json({ results: [], cursor });
        return;
      }

      // Collect IDs for a single batched prefetch across collections
      const opIds = ops.map((o) => o.opId);
      const catIds = new Set<string>();
      const budgetIds = new Set<string>();
      const ruleIds = new Set<string>();
      const txIds = new Set<string>();

      for (const op of ops) {
        if (op.entity === 'category') {
          catIds.add(op.entityId);
        } else if (op.entity === 'budget') {
          budgetIds.add(op.entityId);
          if (typeof op.payload['categoryId'] === 'string') {
            catIds.add(op.payload['categoryId']);
          }
        } else if (op.entity === 'recurringRule') {
          ruleIds.add(op.entityId);
        } else {
          txIds.add(op.entityId);
          if (typeof op.payload['categoryId'] === 'string') {
            catIds.add(op.payload['categoryId']);
          }
        }
      }

      const [existingLogs, existingCats, existingBudgets, existingRules, existingTxs, currentSeq] =
        await Promise.all([
          SyncOpLogModel.find({ userId, opId: { $in: opIds } }).lean(),
          catIds.size > 0
            ? CategoryModel.find({ _id: { $in: Array.from(catIds) } }).lean()
            : Promise.resolve([]),
          budgetIds.size > 0
            ? BudgetModel.find({ _id: { $in: Array.from(budgetIds) } }).lean()
            : Promise.resolve([]),
          ruleIds.size > 0
            ? RecurringRuleModel.find({ _id: { $in: Array.from(ruleIds) } }).lean()
            : Promise.resolve([]),
          txIds.size > 0
            ? TransactionModel.find({ _id: { $in: Array.from(txIds) } }).lean()
            : Promise.resolve([]),
          getCurrentServerSeq(userId),
        ]);

      const logMap = new Map<string, { serverSeq: number }>(
        existingLogs.map((l) => [l.opId, { serverSeq: l.serverSeq }]),
      );
      const catMap = new Map<string, LeanCategory>(
        (existingCats as unknown as LeanCategory[]).map((c) => [c._id, c]),
      );
      const budgetMap = new Map<string, LeanBudget>(
        (existingBudgets as unknown as LeanBudget[]).map((b) => [b._id, b]),
      );
      const ruleMap = new Map<string, LeanRecurringRule>(
        (existingRules as unknown as LeanRecurringRule[]).map((r) => [r._id, r]),
      );
      const txMap = new Map<string, LeanTransaction>(
        (existingTxs as unknown as LeanTransaction[]).map((t) => [t._id, t]),
      );

      const results: SyncOpResult[] = [];
      const stagedWrites: StagedWrite[] = [];
      const stagedLogs: StagedOpLog[] = [];

      const pushResultAndLog = (
        op: (typeof ops)[number],
        status: 'applied' | 'conflict_ignored',
        serverSeq: number,
      ): { resultIndex: number; logIndex: number } => {
        const resultIndex =
          results.push({
            opId: op.opId,
            entity: op.entity,
            entityId: op.entityId,
            status,
            serverSeq,
          }) - 1;
        const logIndex =
          stagedLogs.push({
            userId,
            opId: op.opId,
            entity: op.entity,
            entityId: op.entityId,
            status,
            serverSeq,
          }) - 1;
        return { resultIndex, logIndex };
      };

      for (const op of ops) {
        const existingLog = logMap.get(op.opId);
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

        if (op.entity === 'category') {
          const existing = catMap.get(op.entityId);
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
            pushResultAndLog(op, 'conflict_ignored', existing.serverSeq);
            logMap.set(op.opId, { serverSeq: existing.serverSeq });
            continue;
          }

          if (op.operation === 'delete') {
            if (!existing) {
              pushResultAndLog(op, 'applied', currentSeq);
              logMap.set(op.opId, { serverSeq: currentSeq });
              continue;
            }
            const { resultIndex, logIndex } = pushResultAndLog(op, 'applied', 0);
            const patch = {
              deletedAt: clientUpdatedAt,
              updatedAt: clientUpdatedAt,
            };
            stagedWrites.push({
              entity: 'category',
              isUpdate: true,
              filterId: op.entityId,
              doc: patch,
              resultIndex,
              logIndex,
            });
            catMap.set(op.entityId, { ...existing, ...patch });
            logMap.set(op.opId, { serverSeq: 0 });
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

          const { resultIndex, logIndex } = pushResultAndLog(op, 'applied', 0);
          const docFields: LeanCategory = {
            _id: op.entityId,
            userId,
            name: parsed.data.name,
            icon: parsed.data.icon,
            color: parsed.data.color,
            type: parsed.data.type,
            isDefault: existing ? existing.isDefault : false,
            serverSeq: 0,
            deletedAt: null,
            createdAt: existing ? existing.createdAt : new Date(op.createdAt),
            updatedAt: clientUpdatedAt,
          };
          stagedWrites.push({
            entity: 'category',
            isUpdate: Boolean(existing),
            filterId: op.entityId,
            doc: existing
              ? {
                  name: docFields.name,
                  icon: docFields.icon,
                  color: docFields.color,
                  type: docFields.type,
                  deletedAt: null,
                  updatedAt: clientUpdatedAt,
                }
              : docFields,
            resultIndex,
            logIndex,
          });
          catMap.set(op.entityId, docFields);
          logMap.set(op.opId, { serverSeq: 0 });
        } else if (op.entity === 'budget') {
          const existing = budgetMap.get(op.entityId);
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
            pushResultAndLog(op, 'conflict_ignored', existing.serverSeq);
            logMap.set(op.opId, { serverSeq: existing.serverSeq });
            continue;
          }

          if (op.operation === 'delete') {
            if (!existing) {
              pushResultAndLog(op, 'applied', currentSeq);
              logMap.set(op.opId, { serverSeq: currentSeq });
              continue;
            }
            const { resultIndex, logIndex } = pushResultAndLog(op, 'applied', 0);
            const patch = {
              deletedAt: clientUpdatedAt,
              updatedAt: clientUpdatedAt,
            };
            stagedWrites.push({
              entity: 'budget',
              isUpdate: true,
              filterId: op.entityId,
              doc: patch,
              resultIndex,
              logIndex,
            });
            budgetMap.set(op.entityId, { ...existing, ...patch });
            logMap.set(op.opId, { serverSeq: 0 });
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
            const cat = catMap.get(parsed.data.categoryId);
            if (!cat || cat.userId !== userId) {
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

          const { resultIndex, logIndex } = pushResultAndLog(op, 'applied', 0);
          const docFields: LeanBudget = {
            _id: op.entityId,
            userId,
            categoryId: parsed.data.categoryId,
            month: parsed.data.month,
            isRecurringMonthly: parsed.data.isRecurringMonthly,
            limitMinor: parsed.data.limitMinor,
            currency: parsed.data.currency,
            serverSeq: 0,
            deletedAt: null,
            createdAt: existing ? existing.createdAt : new Date(op.createdAt),
            updatedAt: clientUpdatedAt,
          };
          stagedWrites.push({
            entity: 'budget',
            isUpdate: Boolean(existing),
            filterId: op.entityId,
            doc: existing
              ? {
                  categoryId: docFields.categoryId,
                  month: docFields.month,
                  isRecurringMonthly: docFields.isRecurringMonthly,
                  limitMinor: docFields.limitMinor,
                  currency: docFields.currency,
                  deletedAt: null,
                  updatedAt: clientUpdatedAt,
                }
              : docFields,
            resultIndex,
            logIndex,
          });
          budgetMap.set(op.entityId, docFields);
          logMap.set(op.opId, { serverSeq: 0 });
        } else if (op.entity === 'recurringRule') {
          const existing = ruleMap.get(op.entityId);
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
            pushResultAndLog(op, 'conflict_ignored', existing.serverSeq);
            logMap.set(op.opId, { serverSeq: existing.serverSeq });
            continue;
          }

          if (op.operation === 'delete') {
            if (!existing) {
              pushResultAndLog(op, 'applied', currentSeq);
              logMap.set(op.opId, { serverSeq: currentSeq });
              continue;
            }
            const { resultIndex, logIndex } = pushResultAndLog(op, 'applied', 0);
            const patch = {
              deletedAt: clientUpdatedAt,
              updatedAt: clientUpdatedAt,
            };
            stagedWrites.push({
              entity: 'recurringRule',
              isUpdate: true,
              filterId: op.entityId,
              doc: patch,
              resultIndex,
              logIndex,
            });
            ruleMap.set(op.entityId, { ...existing, ...patch });
            logMap.set(op.opId, { serverSeq: 0 });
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

          const { resultIndex, logIndex } = pushResultAndLog(op, 'applied', 0);
          const docFields: LeanRecurringRule = {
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
            serverSeq: 0,
            deletedAt: null,
            createdAt: existing ? existing.createdAt : new Date(op.createdAt),
            updatedAt: clientUpdatedAt,
          };
          stagedWrites.push({
            entity: 'recurringRule',
            isUpdate: Boolean(existing),
            filterId: op.entityId,
            doc: existing
              ? {
                  type: docFields.type,
                  amountMinor: docFields.amountMinor,
                  currency: docFields.currency,
                  categoryId: docFields.categoryId,
                  paymentMode: docFields.paymentMode,
                  description: docFields.description,
                  tags: docFields.tags,
                  frequency: docFields.frequency,
                  interval: docFields.interval,
                  startDate: docFields.startDate,
                  endDate: docFields.endDate,
                  nextRunAt: docFields.nextRunAt,
                  isPaused: docFields.isPaused,
                  deletedAt: null,
                  updatedAt: clientUpdatedAt,
                }
              : docFields,
            resultIndex,
            logIndex,
          });
          ruleMap.set(op.entityId, docFields);
          logMap.set(op.opId, { serverSeq: 0 });
        } else {
          // Transaction op
          const existing = txMap.get(op.entityId);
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
            pushResultAndLog(op, 'conflict_ignored', existing.serverSeq);
            logMap.set(op.opId, { serverSeq: existing.serverSeq });
            continue;
          }

          if (op.operation === 'delete') {
            if (!existing) {
              pushResultAndLog(op, 'applied', currentSeq);
              logMap.set(op.opId, { serverSeq: currentSeq });
              continue;
            }
            const { resultIndex, logIndex } = pushResultAndLog(op, 'applied', 0);
            const patch = {
              deletedAt: clientUpdatedAt,
              updatedAt: clientUpdatedAt,
            };
            stagedWrites.push({
              entity: 'transaction',
              isUpdate: true,
              filterId: op.entityId,
              doc: patch,
              resultIndex,
              logIndex,
            });
            txMap.set(op.entityId, { ...existing, ...patch });
            logMap.set(op.opId, { serverSeq: 0 });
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

          const cat = catMap.get(parsed.data.categoryId);
          if (!cat || cat.userId !== userId) {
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

          const { resultIndex, logIndex } = pushResultAndLog(op, 'applied', 0);
          const docFields: LeanTransaction = {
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
            serverSeq: 0,
            deletedAt: null,
            createdAt: existing ? existing.createdAt : new Date(op.createdAt),
            updatedAt: clientUpdatedAt,
          };
          stagedWrites.push({
            entity: 'transaction',
            isUpdate: Boolean(existing),
            filterId: op.entityId,
            doc: existing
              ? {
                  type: docFields.type,
                  amountMinor: docFields.amountMinor,
                  currency: docFields.currency,
                  categoryId: docFields.categoryId,
                  paymentMode: docFields.paymentMode,
                  occurredAt: docFields.occurredAt,
                  description: docFields.description,
                  tags: docFields.tags,
                  hash: docFields.hash,
                  deletedAt: null,
                  updatedAt: clientUpdatedAt,
                }
              : docFields,
            resultIndex,
            logIndex,
          });
          txMap.set(op.entityId, docFields);
          logMap.set(op.opId, { serverSeq: 0 });
        }
      }

      // Allocate all serverSeq values in one atomic round-trip
      let nextSeq = await nextServerSeqRange(userId, stagedWrites.length);
      const catBulkOps: unknown[] = [];
      const budgetBulkOps: unknown[] = [];
      const ruleBulkOps: unknown[] = [];
      const txBulkOps: unknown[] = [];

      for (const write of stagedWrites) {
        const seq = nextSeq++;
        (write.doc as { serverSeq: number }).serverSeq = seq;

        const resItem = results[write.resultIndex];
        if (resItem) resItem.serverSeq = seq;
        const logItem = stagedLogs[write.logIndex];
        if (logItem) logItem.serverSeq = seq;

        const bulkOp = write.isUpdate
          ? { updateOne: { filter: { _id: write.filterId, userId }, update: { $set: write.doc } } }
          : { insertOne: { document: write.doc } };

        if (write.entity === 'category') catBulkOps.push(bulkOp);
        else if (write.entity === 'budget') budgetBulkOps.push(bulkOp);
        else if (write.entity === 'recurringRule') ruleBulkOps.push(bulkOp);
        else txBulkOps.push(bulkOp);
      }

      await Promise.all([
        runBulkWrite(CategoryModel, catBulkOps),
        runBulkWrite(BudgetModel, budgetBulkOps),
        runBulkWrite(RecurringRuleModel, ruleBulkOps),
        runBulkWrite(TransactionModel, txBulkOps),
        stagedLogs.length > 0
          ? SyncOpLogModel.insertMany(stagedLogs, { ordered: false })
          : Promise.resolve(),
      ]);

      const cursor = stagedWrites.length > 0 ? nextSeq - 1 : currentSeq;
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
          .limit(limit)
          .lean(),
        TransactionModel.find({ userId, serverSeq: { $gt: cursor } })
          .sort({ serverSeq: 1 })
          .limit(limit)
          .lean(),
        BudgetModel.find({ userId, serverSeq: { $gt: cursor } })
          .sort({ serverSeq: 1 })
          .limit(limit)
          .lean(),
        RecurringRuleModel.find({ userId, serverSeq: { $gt: cursor } })
          .sort({ serverSeq: 1 })
          .limit(limit)
          .lean(),
      ]);

      // Cap nextCursor at the minimum lastSeq of any truncated collection so higher-seq
      // items from smaller collections never jump the cursor past unpulled items.
      const catLast =
        categories.length === limit
          ? (categories[categories.length - 1]?.serverSeq ?? Infinity)
          : Infinity;
      const txLast =
        transactions.length === limit
          ? (transactions[transactions.length - 1]?.serverSeq ?? Infinity)
          : Infinity;
      const budgetLast =
        budgets.length === limit
          ? (budgets[budgets.length - 1]?.serverSeq ?? Infinity)
          : Infinity;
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
          categories: boundedCategories.map((d) =>
            toCategoryDTO(d as unknown as CategoryDocument),
          ),
          transactions: boundedTransactions.map((d) =>
            toTransactionDTO(d as unknown as TransactionDocument),
          ),
          budgets: boundedBudgets.map((d) => toBudgetDTO(d as unknown as BudgetDocument)),
          recurringRules: boundedRules.map((d) =>
            toRecurringRuleDTO(d as unknown as RecurringRuleDocument),
          ),
        },
        hasMore,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
