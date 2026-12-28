import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { logger } from './config/logger.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createAuthRouter } from './routes/auth.js';
import { createBackupRouter } from './routes/backup.js';
import { createBudgetsRouter } from './routes/budgets.js';
import { createCategoriesRouter } from './routes/categories.js';
import { createExportRouter } from './routes/export.js';
import { healthRouter } from './routes/health.js';
import { createSyncRouter } from './routes/sync.js';
import { createTransactionsRouter } from './routes/transactions.js';

export interface AppOptions {
  corsOrigin: string;
  jwtAccessSecret?: string;
  nodeEnv?: 'development' | 'test' | 'production';
  googleClientId?: string;
  googleClientSecret?: string;
  googleCallbackUrl?: string;
}

export function createApp(options: AppOptions): Express {
  const app = express();
  const nodeEnv = options.nodeEnv ?? 'development';
  const jwtAccessSecret =
    options.jwtAccessSecret ?? 'dev-only-insecure-access-secret-change-me';

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(
    cors({
      origin: options.corsOrigin,
      credentials: true,
    }),
  );
  app.use(
    rateLimit({
      windowMs: 60 * 1000,
      max: nodeEnv === 'test' ? 1000 : 120,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
    }),
  );
  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));

  app.use((req, res, next) => {
    const start = Date.now();
    res.on('finish', () => {
      logger.info(
        {
          method: req.method,
          url: req.originalUrl,
          statusCode: res.statusCode,
          durationMs: Date.now() - start,
        },
        'http_request',
      );
    });
    next();
  });

  app.use('/api/health', healthRouter);
  app.use(
    '/api/auth',
    createAuthRouter({
      jwtAccessSecret,
      corsOrigin: options.corsOrigin,
      isProd: nodeEnv === 'production',
      isTest: nodeEnv === 'test',
      googleClientId: options.googleClientId,
      googleClientSecret: options.googleClientSecret,
      googleCallbackUrl: options.googleCallbackUrl,
    }),
  );

  app.use('/api/categories', createCategoriesRouter(jwtAccessSecret));
  app.use('/api/transactions', createTransactionsRouter(jwtAccessSecret));
  app.use('/api/budgets', createBudgetsRouter(jwtAccessSecret));
  app.use('/api/sync', createSyncRouter(jwtAccessSecret));
  app.use('/api/export', createExportRouter(jwtAccessSecret));
  app.use('/api/backup', createBackupRouter(jwtAccessSecret));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
