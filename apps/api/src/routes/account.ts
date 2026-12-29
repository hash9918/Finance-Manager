import { Router } from 'express';
import { requireCsrfHeader } from '../middleware/csrf.js';
import { AppError } from '../middleware/errorHandler.js';
import { createRequireAuth } from '../middleware/requireAuth.js';
import { BudgetModel } from '../models/Budget.js';
import { CategoryModel } from '../models/Category.js';
import { RecurringRuleModel } from '../models/RecurringRule.js';
import { RefreshTokenModel } from '../models/RefreshToken.js';
import { SyncCounterModel } from '../models/SyncCounter.js';
import { SyncOpLogModel } from '../models/SyncOpLog.js';
import { TransactionModel } from '../models/Transaction.js';
import { UserModel } from '../models/User.js';
import { clearAuthCookies } from '../services/authService.js';
import { seedDefaultCategoriesForUser } from '../services/categoryService.js';

export interface AccountRouterConfig {
  jwtAccessSecret: string;
  isProd: boolean;
  cookieSameSite?: 'lax' | 'none' | 'strict';
  cookieSecure?: boolean;
}

export function createAccountRouter(config: AccountRouterConfig): Router {
  const router = Router();
  const requireAuth = createRequireAuth(config.jwtAccessSecret);

  router.use(requireAuth);

  /**
   * Purge all financial data for the authenticated user and start fresh with default categories.
   * Keeps the user account and active session intact.
   */
  router.post('/purge-data', requireCsrfHeader, async (req, res, next) => {
    try {
      const userId = req.user?.id;
      if (!userId) throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');

      await Promise.all([
        TransactionModel.deleteMany({ userId }),
        BudgetModel.deleteMany({ userId }),
        RecurringRuleModel.deleteMany({ userId }),
        CategoryModel.deleteMany({ userId }),
        SyncOpLogModel.deleteMany({ userId }),
        SyncCounterModel.deleteMany({ _id: userId }),
      ]);

      await UserModel.updateOne({ _id: userId }, { $set: { categoriesSeeded: false } });
      await seedDefaultCategoriesForUser(userId);

      res.status(200).json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  /**
   * Permanently delete the authenticated user's account, tokens, and all associated data.
   */
  router.delete('/', requireCsrfHeader, async (req, res, next) => {
    try {
      const userId = req.user?.id;
      if (!userId) throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');

      await Promise.all([
        TransactionModel.deleteMany({ userId }),
        BudgetModel.deleteMany({ userId }),
        RecurringRuleModel.deleteMany({ userId }),
        CategoryModel.deleteMany({ userId }),
        SyncOpLogModel.deleteMany({ userId }),
        SyncCounterModel.deleteMany({ _id: userId }),
        RefreshTokenModel.deleteMany({ userId }),
        UserModel.deleteOne({ _id: userId }),
      ]);

      clearAuthCookies(res, config.isProd, config.cookieSameSite, config.cookieSecure);
      res.status(200).json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
