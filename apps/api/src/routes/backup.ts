import ExcelJS from 'exceljs';
import { Router } from 'express';
import { ulid } from 'ulid';
import { z } from 'zod';
import {
  RestoreRequestSchema,
  rowsToBackupPayload,
  type RestoreReport,
  type TabularRow,
} from '@finmanager/shared';
import { requireCsrfHeader } from '../middleware/csrf.js';
import { AppError } from '../middleware/errorHandler.js';
import { createRequireAuth } from '../middleware/requireAuth.js';
import { BudgetModel, type BudgetDocument } from '../models/Budget.js';
import { CategoryModel, type CategoryDocument } from '../models/Category.js';
import { nextServerSeqRange } from '../models/SyncCounter.js';
import { TransactionModel, type TransactionDocument } from '../models/Transaction.js';
import { UserModel } from '../models/User.js';
import { computeTransactionHash } from '../services/hashService.js';

const ParseXlsxSchema = z.object({
  base64: z.string().min(1).max(14_000_000),
});

const XLSX_HEADER_MAP: Record<string, string> = {
  date: 'date',
  occurredat: 'date',
  'occurred at': 'date',
  'transaction date': 'date',
  type: 'type',
  category: 'category',
  amount: 'amount',
  currency: 'currency',
  'payment mode': 'paymentMode',
  paymentmode: 'paymentMode',
  mode: 'paymentMode',
  method: 'paymentMode',
  description: 'description',
  note: 'description',
  notes: 'description',
  merchant: 'description',
  narration: 'description',
  tags: 'tags',
  id: 'id',
};

function cellValueToString(val: ExcelJS.CellValue): string {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'object') {
    if ('text' in val && typeof val.text === 'string') return val.text;
    if ('result' in val && val.result !== undefined) return String(val.result);
    return '';
  }
  return String(val);
}

export function createBackupRouter(jwtAccessSecret: string): Router {
  const router = Router();
  const requireAuth = createRequireAuth(jwtAccessSecret);

  router.use(requireAuth);

  router.post('/parse-xlsx', requireCsrfHeader, async (req, res, next) => {
    try {
      const userId = req.user?.id;
      if (!userId) throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');

      const { base64 } = ParseXlsxSchema.parse(req.body);
      const buffer = Buffer.from(base64, 'base64');

      const workbook = new ExcelJS.Workbook();
      try {
        await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
      } catch {
        throw new AppError(400, 'INVALID_XLSX', 'Invalid or corrupted Excel (.xlsx) file');
      }

      const sheet = workbook.getWorksheet('Transactions') ?? workbook.worksheets[0];
      if (!sheet || sheet.rowCount < 2) {
        throw new AppError(400, 'EMPTY_XLSX', 'Excel sheet contains no data rows');
      }

      const headerRow = sheet.getRow(1);
      const headers: string[] = [];
      headerRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        const raw = cellValueToString(cell.value).trim().toLowerCase().replace(/\s+/g, ' ');
        headers[colNumber] = XLSX_HEADER_MAP[raw] ?? raw;
      });

      const rows: TabularRow[] = [];
      for (let r = 2; r <= sheet.rowCount; r++) {
        const row = sheet.getRow(r);
        const obj: TabularRow = {};
        let hasValue = false;
        row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
          const h = headers[colNumber];
          if (!h) return;
          const str = cellValueToString(cell.value).trim();
          if (str) hasValue = true;
          obj[h] = str;
        });
        if (hasValue) rows.push(obj);
      }

      const user = await UserModel.findById(userId);
      const backup = rowsToBackupPayload(rows, {
        userName: user?.name ?? 'User',
        defaultCurrency: user?.defaultCurrency ?? 'INR',
      });

      if (backup.transactions.length === 0) {
        throw new AppError(
          400,
          'NO_VALID_ROWS',
          'No valid transactions found. Ensure Date and Amount columns are present.',
        );
      }

      res.status(200).json({ backup });
    } catch (err) {
      next(err);
    }
  });

  router.post('/restore', requireCsrfHeader, async (req, res, next) => {
    try {
      const userId = req.user?.id;
      if (!userId) throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');

      const { mode, dryRun, backup } = RestoreRequestSchema.parse(req.body);

      const report: RestoreReport = {
        dryRun,
        mode,
        added: { categories: 0, transactions: 0, budgets: 0 },
        skippedDuplicates: { categories: 0, transactions: 0, budgets: 0 },
        updated: { categories: 0, transactions: 0, budgets: 0 },
        failed: [],
      };

      // Load current user's existing records (strictly scoped to req.user.id)
      const [existingCats, existingTxs, existingBudgets] = await Promise.all([
        CategoryModel.find({ userId }),
        TransactionModel.find({ userId }),
        BudgetModel.find({ userId }),
      ]);

      const activeCats = mode === 'overwrite' ? [] : existingCats.filter((c) => c.deletedAt === null);
      const activeTxs = mode === 'overwrite' ? [] : existingTxs.filter((t) => t.deletedAt === null);
      const activeBudgets =
        mode === 'overwrite' ? [] : existingBudgets.filter((b) => b.deletedAt === null);

      const existingCatById = new Map<string, CategoryDocument>(
        activeCats.map((c) => [c._id, c]),
      );
      const existingCatByKey = new Map<string, CategoryDocument>(
        activeCats.map((c) => [`${c.name.trim().toLowerCase()}::${c.type}`, c]),
      );

      const existingTxById = new Map<string, TransactionDocument>(
        activeTxs.map((t) => [t._id, t]),
      );
      const existingTxByHash = new Map<string, TransactionDocument>(
        activeTxs.map((t) => [t.hash, t]),
      );

      const existingBudgetById = new Map<string, BudgetDocument>(
        activeBudgets.map((b) => [b._id, b]),
      );

      // Check IDs belonging to OTHER users so we never collide on _id
      const candidateIds = [
        ...backup.categories.map((c) => c.id),
        ...backup.transactions.map((t) => t.id),
        ...backup.budgets.map((b) => b.id),
      ];
      const [takenCats, takenTxs, takenBudgets] = await Promise.all([
        CategoryModel.find({ _id: { $in: candidateIds }, userId: { $ne: userId } }, { _id: 1 }),
        TransactionModel.find({ _id: { $in: candidateIds }, userId: { $ne: userId } }, { _id: 1 }),
        BudgetModel.find({ _id: { $in: candidateIds }, userId: { $ne: userId } }, { _id: 1 }),
      ]);
      const foreignIdSet = new Set<string>([
        ...takenCats.map((d) => d._id),
        ...takenTxs.map((d) => d._id),
        ...takenBudgets.map((d) => d._id),
      ]);

      // Stage 1: Resolve & stage categories
      const categoryIdMap = new Map<string, string>();
      const stagedCategoriesToCreate: Array<{
        _id: string;
        name: string;
        icon: string;
        color: string;
        type: 'expense' | 'income' | 'both';
        isDefault: boolean;
        createdAt: Date;
        updatedAt: Date;
      }> = [];
      const stagedCategoriesToUpdate: Array<{
        doc: CategoryDocument;
        name: string;
        icon: string;
        color: string;
        type: 'expense' | 'income' | 'both';
        updatedAt: Date;
      }> = [];

      for (const cat of backup.categories) {
        if (cat.deletedAt) continue;
        const matchById = existingCatById.get(cat.id);
        const matchByKey = existingCatByKey.get(`${cat.name.trim().toLowerCase()}::${cat.type}`);
        const match = matchById ?? matchByKey;

        const incomingUpdatedAt = cat.updatedAt ? new Date(cat.updatedAt) : new Date();
        const incomingCreatedAt = cat.createdAt ? new Date(cat.createdAt) : incomingUpdatedAt;

        if (match) {
          categoryIdMap.set(cat.id, match._id);
          if (incomingUpdatedAt.getTime() > match.updatedAt.getTime()) {
            report.updated.categories += 1;
            stagedCategoriesToUpdate.push({
              doc: match,
              name: cat.name,
              icon: cat.icon,
              color: cat.color,
              type: cat.type,
              updatedAt: incomingUpdatedAt,
            });
          } else {
            report.skippedDuplicates.categories += 1;
          }
        } else {
          // Mint a fresh ULID if cat.id is owned by another user or already exists soft-deleted
          const resolvedId =
            foreignIdSet.has(cat.id) || existingCats.some((c) => c._id === cat.id)
              ? ulid()
              : cat.id;
          categoryIdMap.set(cat.id, resolvedId);
          report.added.categories += 1;
          stagedCategoriesToCreate.push({
            _id: resolvedId,
            name: cat.name,
            icon: cat.icon,
            color: cat.color,
            type: cat.type,
            isDefault: cat.isDefault,
            createdAt: incomingCreatedAt,
            updatedAt: incomingUpdatedAt,
          });
        }
      }

      // Stage 2: Resolve & stage transactions
      const stagedTransactionsToCreate: Array<{
        _id: string;
        type: 'expense' | 'income';
        amountMinor: number;
        currency: 'INR' | 'USD' | 'EUR' | 'GBP';
        categoryId: string;
        paymentMode: 'UPI' | 'Cash' | 'Card' | 'NetBanking';
        occurredAt: Date;
        description: string;
        tags: string[];
        hash: string;
        createdAt: Date;
        updatedAt: Date;
      }> = [];
      const stagedTransactionsToUpdate: Array<{
        doc: TransactionDocument;
        type: 'expense' | 'income';
        amountMinor: number;
        currency: 'INR' | 'USD' | 'EUR' | 'GBP';
        categoryId: string;
        paymentMode: 'UPI' | 'Cash' | 'Card' | 'NetBanking';
        occurredAt: Date;
        description: string;
        tags: string[];
        hash: string;
        updatedAt: Date;
      }> = [];
      const seenHashesInBatch = new Set<string>();

      for (const tx of backup.transactions) {
        if (tx.deletedAt) continue;

        let resolvedCategoryId = categoryIdMap.get(tx.categoryId);
        if (!resolvedCategoryId && existingCatById.has(tx.categoryId)) {
          resolvedCategoryId = tx.categoryId;
        }
        if (!resolvedCategoryId) {
          // Auto-create a fallback category if transaction references an unknown categoryId
          const fallbackId = ulid();
          resolvedCategoryId = fallbackId;
          categoryIdMap.set(tx.categoryId, fallbackId);
          report.added.categories += 1;
          stagedCategoriesToCreate.push({
            _id: fallbackId,
            name: 'Imported',
            icon: 'Tag',
            color: '#64748B',
            type: 'both',
            isDefault: false,
            createdAt: new Date(),
            updatedAt: new Date(),
          });
        }

        const occurredAt = new Date(tx.occurredAt);
        const hash = computeTransactionHash({
          userId,
          occurredAtIso: occurredAt.toISOString(),
          amountMinor: tx.amountMinor,
          type: tx.type,
          categoryId: resolvedCategoryId,
          description: tx.description,
        });

        const incomingUpdatedAt = tx.updatedAt ? new Date(tx.updatedAt) : new Date();
        const incomingCreatedAt = tx.createdAt ? new Date(tx.createdAt) : incomingUpdatedAt;

        const match = existingTxById.get(tx.id) ?? existingTxByHash.get(hash);
        if (match) {
          if (incomingUpdatedAt.getTime() > match.updatedAt.getTime()) {
            report.updated.transactions += 1;
            stagedTransactionsToUpdate.push({
              doc: match,
              type: tx.type,
              amountMinor: tx.amountMinor,
              currency: tx.currency,
              categoryId: resolvedCategoryId,
              paymentMode: tx.paymentMode,
              occurredAt,
              description: tx.description,
              tags: tx.tags,
              hash,
              updatedAt: incomingUpdatedAt,
            });
          } else {
            report.skippedDuplicates.transactions += 1;
          }
          continue;
        }

        if (seenHashesInBatch.has(hash)) {
          report.skippedDuplicates.transactions += 1;
          continue;
        }
        seenHashesInBatch.add(hash);

        const resolvedId =
          foreignIdSet.has(tx.id) || existingTxs.some((t) => t._id === tx.id)
            ? ulid()
            : tx.id;
        report.added.transactions += 1;
        stagedTransactionsToCreate.push({
          _id: resolvedId,
          type: tx.type,
          amountMinor: tx.amountMinor,
          currency: tx.currency,
          categoryId: resolvedCategoryId,
          paymentMode: tx.paymentMode,
          occurredAt,
          description: tx.description,
          tags: tx.tags,
          hash,
          createdAt: incomingCreatedAt,
          updatedAt: incomingUpdatedAt,
        });
      }

      // Stage 3: Resolve & stage budgets
      const stagedBudgetsToCreate: Array<{
        _id: string;
        categoryId: string | null;
        month: string | null;
        isRecurringMonthly: boolean;
        limitMinor: number;
        currency: 'INR' | 'USD' | 'EUR' | 'GBP';
        createdAt: Date;
        updatedAt: Date;
      }> = [];
      const stagedBudgetsToUpdate: Array<{
        doc: BudgetDocument;
        categoryId: string | null;
        month: string | null;
        isRecurringMonthly: boolean;
        limitMinor: number;
        currency: 'INR' | 'USD' | 'EUR' | 'GBP';
        updatedAt: Date;
      }> = [];

      for (const b of backup.budgets) {
        if (b.deletedAt) continue;
        const resolvedCatId =
          b.categoryId === null
            ? null
            : (categoryIdMap.get(b.categoryId) ??
              (existingCatById.has(b.categoryId) ? b.categoryId : null));

        const incomingUpdatedAt = b.updatedAt ? new Date(b.updatedAt) : new Date();
        const incomingCreatedAt = b.createdAt ? new Date(b.createdAt) : incomingUpdatedAt;
        const match = existingBudgetById.get(b.id);

        if (match) {
          if (incomingUpdatedAt.getTime() > match.updatedAt.getTime()) {
            report.updated.budgets += 1;
            stagedBudgetsToUpdate.push({
              doc: match,
              categoryId: resolvedCatId,
              month: b.month,
              isRecurringMonthly: b.isRecurringMonthly,
              limitMinor: b.limitMinor,
              currency: b.currency,
              updatedAt: incomingUpdatedAt,
            });
          } else {
            report.skippedDuplicates.budgets += 1;
          }
        } else {
          const resolvedId =
            foreignIdSet.has(b.id) || existingBudgets.some((eb) => eb._id === b.id)
              ? ulid()
              : b.id;
          report.added.budgets += 1;
          stagedBudgetsToCreate.push({
            _id: resolvedId,
            categoryId: resolvedCatId,
            month: b.month,
            isRecurringMonthly: b.isRecurringMonthly,
            limitMinor: b.limitMinor,
            currency: b.currency,
            createdAt: incomingCreatedAt,
            updatedAt: incomingUpdatedAt,
          });
        }
      }

      if (dryRun) {
        res.status(200).json(report);
        return;
      }

      // Commit phase: only runs after full validation & staging succeeded
      const overwriteCats =
        mode === 'overwrite' ? existingCats.filter((c) => c.deletedAt === null) : [];
      const overwriteTxs =
        mode === 'overwrite' ? existingTxs.filter((t) => t.deletedAt === null) : [];
      const overwriteBudgets =
        mode === 'overwrite' ? existingBudgets.filter((b) => b.deletedAt === null) : [];

      const totalOps =
        overwriteCats.length +
        overwriteTxs.length +
        overwriteBudgets.length +
        stagedCategoriesToCreate.length +
        stagedCategoriesToUpdate.length +
        stagedTransactionsToCreate.length +
        stagedTransactionsToUpdate.length +
        stagedBudgetsToCreate.length +
        stagedBudgetsToUpdate.length;

      let seq = await nextServerSeqRange(userId, totalOps);
      const now = new Date();
      const CHUNK_SIZE = 500;

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const runBulkInChunks = async (model: { bulkWrite: (ops: any[], opts?: any) => Promise<unknown> }, ops: any[]) => {
        for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
          await model.bulkWrite(ops.slice(i, i + CHUNK_SIZE), { ordered: false });
        }
      };

      const catOps = [
        ...overwriteCats.map((c) => ({
          updateOne: {
            filter: { _id: c._id, userId },
            update: { $set: { deletedAt: now, serverSeq: seq++ } },
          },
        })),
        ...stagedCategoriesToCreate.map((c) => ({
          insertOne: {
            document: {
              ...c,
              userId,
              serverSeq: seq++,
              deletedAt: null,
            },
          },
        })),
        ...stagedCategoriesToUpdate.map((u) => ({
          updateOne: {
            filter: { _id: u.doc._id, userId },
            update: {
              $set: {
                name: u.name,
                icon: u.icon,
                color: u.color,
                type: u.type,
                updatedAt: u.updatedAt,
                serverSeq: seq++,
              },
            },
          },
        })),
      ];
      await runBulkInChunks(CategoryModel, catOps);

      const txOps = [
        ...overwriteTxs.map((t) => ({
          updateOne: {
            filter: { _id: t._id, userId },
            update: { $set: { deletedAt: now, serverSeq: seq++ } },
          },
        })),
        ...stagedTransactionsToCreate.map((t) => ({
          insertOne: {
            document: {
              ...t,
              userId,
              serverSeq: seq++,
              deletedAt: null,
            },
          },
        })),
        ...stagedTransactionsToUpdate.map((u) => ({
          updateOne: {
            filter: { _id: u.doc._id, userId },
            update: {
              $set: {
                type: u.type,
                amountMinor: u.amountMinor,
                currency: u.currency,
                categoryId: u.categoryId,
                paymentMode: u.paymentMode,
                occurredAt: u.occurredAt,
                description: u.description,
                tags: u.tags,
                hash: u.hash,
                updatedAt: u.updatedAt,
                serverSeq: seq++,
              },
            },
          },
        })),
      ];
      await runBulkInChunks(TransactionModel, txOps);

      const budgetOps = [
        ...overwriteBudgets.map((b) => ({
          updateOne: {
            filter: { _id: b._id, userId },
            update: { $set: { deletedAt: now, serverSeq: seq++ } },
          },
        })),
        ...stagedBudgetsToCreate.map((b) => ({
          insertOne: {
            document: {
              ...b,
              userId,
              serverSeq: seq++,
              deletedAt: null,
            },
          },
        })),
        ...stagedBudgetsToUpdate.map((u) => ({
          updateOne: {
            filter: { _id: u.doc._id, userId },
            update: {
              $set: {
                categoryId: u.categoryId,
                month: u.month,
                isRecurringMonthly: u.isRecurringMonthly,
                limitMinor: u.limitMinor,
                currency: u.currency,
                updatedAt: u.updatedAt,
                serverSeq: seq++,
              },
            },
          },
        })),
      ];
      await runBulkInChunks(BudgetModel, budgetOps);

      res.status(200).json(report);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
