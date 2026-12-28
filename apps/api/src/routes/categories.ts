import { Router } from 'express';
import { ulid } from 'ulid';
import { CreateCategorySchema, UpdateCategorySchema } from '@finmanager/shared';
import { requireCsrfHeader } from '../middleware/csrf.js';
import { AppError } from '../middleware/errorHandler.js';
import { createRequireAuth } from '../middleware/requireAuth.js';
import { CategoryModel, toCategoryDTO } from '../models/Category.js';
import { nextServerSeq } from '../models/SyncCounter.js';
import { seedDefaultCategoriesForUser } from '../services/categoryService.js';

export function createCategoriesRouter(jwtAccessSecret: string): Router {
  const router = Router();
  const requireAuth = createRequireAuth(jwtAccessSecret);

  router.use(requireAuth);

  router.get('/', async (req, res, next) => {
    try {
      const userId = req.user?.id;
      if (!userId) throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');

      await seedDefaultCategoriesForUser(userId);

      const docs = await CategoryModel.find({ userId, deletedAt: null }).sort({
        isDefault: -1,
        name: 1,
      });

      res.status(200).json({ items: docs.map(toCategoryDTO) });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id', async (req, res, next) => {
    try {
      const userId = req.user?.id;
      if (!userId) throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');

      const doc = await CategoryModel.findOne({
        _id: req.params['id'],
        userId,
        deletedAt: null,
      });

      if (!doc) {
        throw new AppError(404, 'CATEGORY_NOT_FOUND', 'Category not found');
      }

      res.status(200).json({ item: toCategoryDTO(doc) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', requireCsrfHeader, async (req, res, next) => {
    try {
      const userId = req.user?.id;
      if (!userId) throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');

      const input = CreateCategorySchema.parse(req.body);
      const id = input.id ?? ulid();

      const existing = await CategoryModel.findOne({ _id: id });
      if (existing) {
        throw new AppError(409, 'CATEGORY_EXISTS', 'A category with this ID already exists');
      }

      const serverSeq = await nextServerSeq(userId);
      const doc = await CategoryModel.create({
        _id: id,
        userId,
        name: input.name,
        icon: input.icon,
        color: input.color,
        type: input.type,
        isDefault: false,
        serverSeq,
        deletedAt: null,
      });

      res.status(201).json({ item: toCategoryDTO(doc) });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:id', requireCsrfHeader, async (req, res, next) => {
    try {
      const userId = req.user?.id;
      if (!userId) throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');

      const input = UpdateCategorySchema.parse(req.body);
      const doc = await CategoryModel.findOne({
        _id: req.params['id'],
        userId,
        deletedAt: null,
      });

      if (!doc) {
        throw new AppError(404, 'CATEGORY_NOT_FOUND', 'Category not found');
      }

      if (input.name !== undefined) doc.name = input.name;
      if (input.icon !== undefined) doc.icon = input.icon;
      if (input.color !== undefined) doc.color = input.color;
      if (input.type !== undefined) doc.type = input.type;
      doc.serverSeq = await nextServerSeq(userId);

      await doc.save();
      res.status(200).json({ item: toCategoryDTO(doc) });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:id', requireCsrfHeader, async (req, res, next) => {
    try {
      const userId = req.user?.id;
      if (!userId) throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');

      const serverSeq = await nextServerSeq(userId);
      const doc = await CategoryModel.findOneAndUpdate(
        { _id: req.params['id'], userId, deletedAt: null },
        { $set: { deletedAt: new Date(), serverSeq } },
        { new: true },
      );

      if (!doc) {
        throw new AppError(404, 'CATEGORY_NOT_FOUND', 'Category not found');
      }

      res.status(200).json({ ok: true, id: doc._id });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
