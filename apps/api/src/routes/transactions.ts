import { Router } from 'express';
import type { FilterQuery } from 'mongoose';
import { ulid } from 'ulid';
import {
  CreateTransactionSchema,
  TransactionListQuerySchema,
  UpdateTransactionSchema,
} from '@finmanager/shared';
import { requireCsrfHeader } from '../middleware/csrf.js';
import { AppError } from '../middleware/errorHandler.js';
import { createRequireAuth } from '../middleware/requireAuth.js';
import { CategoryModel } from '../models/Category.js';
import { nextServerSeq } from '../models/SyncCounter.js';
import {
  toTransactionDTO,
  TransactionModel,
  type TransactionDocument,
} from '../models/Transaction.js';
import { computeTransactionHash } from '../services/hashService.js';

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function createTransactionsRouter(jwtAccessSecret: string): Router {
  const router = Router();
  const requireAuth = createRequireAuth(jwtAccessSecret);

  router.use(requireAuth);

  router.get('/', async (req, res, next) => {
    try {
      const userId = req.user?.id;
      if (!userId) throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');

      const query = TransactionListQuerySchema.parse(req.query);
      const filter: FilterQuery<TransactionDocument> = {
        userId,
        deletedAt: null,
      };

      if (query.type) filter.type = query.type;
      if (query.categoryId) filter.categoryId = query.categoryId;
      if (query.paymentMode) filter.paymentMode = query.paymentMode;

      if (query.from || query.to) {
        const occurredAtFilter: { $gte?: Date; $lte?: Date } = {};
        if (query.from) {
          const fromDate = new Date(query.from);
          if (Number.isNaN(fromDate.getTime())) {
            throw new AppError(400, 'INVALID_DATE', 'Invalid "from" date query parameter');
          }
          occurredAtFilter.$gte = fromDate;
        }
        if (query.to) {
          const toDate = new Date(query.to);
          if (Number.isNaN(toDate.getTime())) {
            throw new AppError(400, 'INVALID_DATE', 'Invalid "to" date query parameter');
          }
          occurredAtFilter.$lte = toDate;
        }
        filter.occurredAt = occurredAtFilter;
      }

      if (query.search) {
        filter.description = { $regex: escapeRegex(query.search), $options: 'i' };
      }

      const skip = (query.page - 1) * query.limit;
      const [docs, total] = await Promise.all([
        TransactionModel.find(filter)
          .sort({ occurredAt: -1, createdAt: -1 })
          .skip(skip)
          .limit(query.limit),
        TransactionModel.countDocuments(filter),
      ]);

      res.status(200).json({
        items: docs.map(toTransactionDTO),
        total,
        page: query.page,
        limit: query.limit,
        totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id', async (req, res, next) => {
    try {
      const userId = req.user?.id;
      if (!userId) throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');

      const doc = await TransactionModel.findOne({
        _id: req.params['id'],
        userId,
        deletedAt: null,
      });

      if (!doc) {
        throw new AppError(404, 'TRANSACTION_NOT_FOUND', 'Transaction not found');
      }

      res.status(200).json({ item: toTransactionDTO(doc) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', requireCsrfHeader, async (req, res, next) => {
    try {
      const userId = req.user?.id;
      if (!userId) throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');

      const input = CreateTransactionSchema.parse(req.body);
      const id = input.id ?? ulid();

      const category = await CategoryModel.findOne({
        _id: input.categoryId,
        userId,
        deletedAt: null,
      });
      if (!category) {
        throw new AppError(404, 'CATEGORY_NOT_FOUND', 'Category not found');
      }

      const existing = await TransactionModel.findOne({ _id: id });
      if (existing) {
        throw new AppError(409, 'TRANSACTION_EXISTS', 'A transaction with this ID already exists');
      }

      const occurredDate = new Date(input.occurredAt);
      const hash = computeTransactionHash({
        userId,
        occurredAtIso: occurredDate.toISOString(),
        amountMinor: input.amountMinor,
        type: input.type,
        categoryId: input.categoryId,
        description: input.description,
      });

      const serverSeq = await nextServerSeq(userId);
      const doc = await TransactionModel.create({
        _id: id,
        userId,
        type: input.type,
        amountMinor: input.amountMinor,
        currency: input.currency,
        categoryId: input.categoryId,
        paymentMode: input.paymentMode,
        occurredAt: occurredDate,
        description: input.description,
        tags: input.tags,
        hash,
        serverSeq,
        deletedAt: null,
      });

      res.status(201).json({ item: toTransactionDTO(doc) });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:id', requireCsrfHeader, async (req, res, next) => {
    try {
      const userId = req.user?.id;
      if (!userId) throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');

      const input = UpdateTransactionSchema.parse(req.body);
      const doc = await TransactionModel.findOne({
        _id: req.params['id'],
        userId,
        deletedAt: null,
      });

      if (!doc) {
        throw new AppError(404, 'TRANSACTION_NOT_FOUND', 'Transaction not found');
      }

      if (input.categoryId !== undefined) {
        const category = await CategoryModel.findOne({
          _id: input.categoryId,
          userId,
          deletedAt: null,
        });
        if (!category) {
          throw new AppError(404, 'CATEGORY_NOT_FOUND', 'Category not found');
        }
        doc.categoryId = input.categoryId;
      }

      if (input.type !== undefined) doc.type = input.type;
      if (input.amountMinor !== undefined) doc.amountMinor = input.amountMinor;
      if (input.currency !== undefined) doc.currency = input.currency;
      if (input.paymentMode !== undefined) doc.paymentMode = input.paymentMode;
      if (input.occurredAt !== undefined) doc.occurredAt = new Date(input.occurredAt);
      if (input.description !== undefined) doc.description = input.description;
      if (input.tags !== undefined) doc.tags = input.tags;

      doc.hash = computeTransactionHash({
        userId,
        occurredAtIso: doc.occurredAt.toISOString(),
        amountMinor: doc.amountMinor,
        type: doc.type,
        categoryId: doc.categoryId,
        description: doc.description,
      });
      doc.serverSeq = await nextServerSeq(userId);

      await doc.save();
      res.status(200).json({ item: toTransactionDTO(doc) });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:id', requireCsrfHeader, async (req, res, next) => {
    try {
      const userId = req.user?.id;
      if (!userId) throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');

      const serverSeq = await nextServerSeq(userId);
      const doc = await TransactionModel.findOneAndUpdate(
        { _id: req.params['id'], userId, deletedAt: null },
        { $set: { deletedAt: new Date(), serverSeq } },
        { new: true },
      );

      if (!doc) {
        throw new AppError(404, 'TRANSACTION_NOT_FOUND', 'Transaction not found');
      }

      res.status(200).json({ ok: true, id: doc._id });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
