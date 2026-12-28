import { Router } from 'express';
import { ulid } from 'ulid';
import { CreateBudgetSchema, UpdateBudgetSchema } from '@finmanager/shared';
import { requireCsrfHeader } from '../middleware/csrf.js';
import { AppError } from '../middleware/errorHandler.js';
import { createRequireAuth } from '../middleware/requireAuth.js';
import { BudgetModel, toBudgetDTO } from '../models/Budget.js';
import { CategoryModel } from '../models/Category.js';
import { nextServerSeq } from '../models/SyncCounter.js';

export function createBudgetsRouter(jwtAccessSecret: string): Router {
  const router = Router();
  const requireAuth = createRequireAuth(jwtAccessSecret);

  router.use(requireAuth);

  router.get('/', async (req, res, next) => {
    try {
      const userId = req.user?.id;
      if (!userId) throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');

      const docs = await BudgetModel.find({ userId, deletedAt: null }).sort({
        categoryId: 1,
        createdAt: -1,
      });

      res.status(200).json({ items: docs.map(toBudgetDTO) });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id', async (req, res, next) => {
    try {
      const userId = req.user?.id;
      if (!userId) throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');

      const doc = await BudgetModel.findOne({
        _id: req.params['id'],
        userId,
        deletedAt: null,
      });

      if (!doc) {
        throw new AppError(404, 'BUDGET_NOT_FOUND', 'Budget not found');
      }

      res.status(200).json({ item: toBudgetDTO(doc) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', requireCsrfHeader, async (req, res, next) => {
    try {
      const userId = req.user?.id;
      if (!userId) throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');

      const input = CreateBudgetSchema.parse(req.body);
      const id = input.id ?? ulid();

      if (input.categoryId !== null) {
        const category = await CategoryModel.findOne({
          _id: input.categoryId,
          userId,
          deletedAt: null,
        });
        if (!category) {
          throw new AppError(404, 'CATEGORY_NOT_FOUND', 'Category not found');
        }
      }

      const existing = await BudgetModel.findOne({ _id: id });
      if (existing) {
        throw new AppError(409, 'BUDGET_EXISTS', 'A budget with this ID already exists');
      }

      const serverSeq = await nextServerSeq(userId);
      const doc = await BudgetModel.create({
        _id: id,
        userId,
        categoryId: input.categoryId,
        month: input.month,
        isRecurringMonthly: input.isRecurringMonthly,
        limitMinor: input.limitMinor,
        currency: input.currency,
        serverSeq,
        deletedAt: null,
      });

      res.status(201).json({ item: toBudgetDTO(doc) });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:id', requireCsrfHeader, async (req, res, next) => {
    try {
      const userId = req.user?.id;
      if (!userId) throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');

      const input = UpdateBudgetSchema.parse(req.body);
      const doc = await BudgetModel.findOne({
        _id: req.params['id'],
        userId,
        deletedAt: null,
      });

      if (!doc) {
        throw new AppError(404, 'BUDGET_NOT_FOUND', 'Budget not found');
      }

      if (input.categoryId !== undefined && input.categoryId !== null) {
        const category = await CategoryModel.findOne({
          _id: input.categoryId,
          userId,
          deletedAt: null,
        });
        if (!category) {
          throw new AppError(404, 'CATEGORY_NOT_FOUND', 'Category not found');
        }
        doc.categoryId = input.categoryId;
      } else if (input.categoryId === null) {
        doc.categoryId = null;
      }

      if (input.month !== undefined) doc.month = input.month;
      if (input.isRecurringMonthly !== undefined) doc.isRecurringMonthly = input.isRecurringMonthly;
      if (input.limitMinor !== undefined) doc.limitMinor = input.limitMinor;
      if (input.currency !== undefined) doc.currency = input.currency;
      doc.serverSeq = await nextServerSeq(userId);

      await doc.save();
      res.status(200).json({ item: toBudgetDTO(doc) });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:id', requireCsrfHeader, async (req, res, next) => {
    try {
      const userId = req.user?.id;
      if (!userId) throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');

      const serverSeq = await nextServerSeq(userId);
      const doc = await BudgetModel.findOneAndUpdate(
        { _id: req.params['id'], userId, deletedAt: null },
        { $set: { deletedAt: new Date(), serverSeq } },
        { new: true },
      );

      if (!doc) {
        throw new AppError(404, 'BUDGET_NOT_FOUND', 'Budget not found');
      }

      res.status(200).json({ ok: true, id: doc._id });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
