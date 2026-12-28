import { Router } from 'express';
import { ulid } from 'ulid';
import { CreateRecurringRuleSchema, UpdateRecurringRuleSchema } from '@finmanager/shared';
import { requireCsrfHeader } from '../middleware/csrf.js';
import { AppError } from '../middleware/errorHandler.js';
import { createRequireAuth } from '../middleware/requireAuth.js';
import { CategoryModel } from '../models/Category.js';
import { RecurringRuleModel, toRecurringRuleDTO } from '../models/RecurringRule.js';
import { nextServerSeq } from '../models/SyncCounter.js';

export function createRecurringRouter(jwtAccessSecret: string): Router {
  const router = Router();
  const requireAuth = createRequireAuth(jwtAccessSecret);

  router.use(requireAuth);

  router.get('/', async (req, res, next) => {
    try {
      const userId = req.user?.id;
      if (!userId) throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');

      const docs = await RecurringRuleModel.find({ userId, deletedAt: null }).sort({
        nextRunAt: 1,
        createdAt: -1,
      });

      res.status(200).json({ items: docs.map(toRecurringRuleDTO) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', requireCsrfHeader, async (req, res, next) => {
    try {
      const userId = req.user?.id;
      if (!userId) throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');

      const input = CreateRecurringRuleSchema.parse(req.body);
      const id = input.id ?? ulid();

      const cat = await CategoryModel.findOne({ _id: input.categoryId, userId, deletedAt: null });
      if (!cat) throw new AppError(404, 'CATEGORY_NOT_FOUND', 'Category not found');

      const serverSeq = await nextServerSeq(userId);
      const doc = await RecurringRuleModel.create({
        _id: id,
        userId,
        type: input.type,
        amountMinor: input.amountMinor,
        currency: input.currency,
        categoryId: input.categoryId,
        paymentMode: input.paymentMode,
        description: input.description,
        tags: input.tags,
        frequency: input.frequency,
        interval: input.interval,
        startDate: input.startDate,
        endDate: input.endDate,
        nextRunAt: input.startDate,
        isPaused: input.isPaused,
        serverSeq,
        deletedAt: null,
      });

      res.status(201).json({ item: toRecurringRuleDTO(doc) });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:id', requireCsrfHeader, async (req, res, next) => {
    try {
      const userId = req.user?.id;
      if (!userId) throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');

      const input = UpdateRecurringRuleSchema.parse(req.body);
      const doc = await RecurringRuleModel.findOne({
        _id: req.params['id'],
        userId,
        deletedAt: null,
      });
      if (!doc) throw new AppError(404, 'RULE_NOT_FOUND', 'Recurring rule not found');

      if (input.type !== undefined) doc.type = input.type;
      if (input.amountMinor !== undefined) doc.amountMinor = input.amountMinor;
      if (input.currency !== undefined) doc.currency = input.currency;
      if (input.categoryId !== undefined) doc.categoryId = input.categoryId;
      if (input.paymentMode !== undefined) doc.paymentMode = input.paymentMode;
      if (input.description !== undefined) doc.description = input.description;
      if (input.tags !== undefined) doc.tags = input.tags;
      if (input.frequency !== undefined) doc.frequency = input.frequency;
      if (input.interval !== undefined) doc.interval = input.interval;
      if (input.startDate !== undefined) doc.startDate = input.startDate;
      if (input.endDate !== undefined) doc.endDate = input.endDate;
      if (input.nextRunAt !== undefined) doc.nextRunAt = input.nextRunAt;
      if (input.isPaused !== undefined) doc.isPaused = input.isPaused;
      doc.serverSeq = await nextServerSeq(userId);

      await doc.save();
      res.status(200).json({ item: toRecurringRuleDTO(doc) });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:id', requireCsrfHeader, async (req, res, next) => {
    try {
      const userId = req.user?.id;
      if (!userId) throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');

      const serverSeq = await nextServerSeq(userId);
      const doc = await RecurringRuleModel.findOneAndUpdate(
        { _id: req.params['id'], userId, deletedAt: null },
        { $set: { deletedAt: new Date(), serverSeq } },
        { new: true },
      );

      if (!doc) throw new AppError(404, 'RULE_NOT_FOUND', 'Recurring rule not found');
      res.status(200).json({ ok: true, id: doc._id });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
