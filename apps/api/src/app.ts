import compression from 'compression';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { logger } from './config/logger.js';
import {
  AppError,
  errorHandler,
  notFoundHandler,
  sanitizeUrlForLog,
} from './middleware/errorHandler.js';
import { sanitizeNoSqlOperators } from './middleware/sanitize.js';
import { createAccountRouter } from './routes/account.js';
import { createAuthRouter } from './routes/auth.js';
import { createBackupRouter } from './routes/backup.js';
import { createBudgetsRouter } from './routes/budgets.js';
import { createCategoriesRouter } from './routes/categories.js';
import { createExportRouter } from './routes/export.js';
import { healthRouter } from './routes/health.js';
import { createRecurringRouter } from './routes/recurring.js';
import { createSyncRouter } from './routes/sync.js';
import { createTransactionsRouter } from './routes/transactions.js';

export interface AppOptions {
  corsOrigin: string;
  jwtAccessSecret?: string;
  nodeEnv?: 'development' | 'test' | 'production';
  cookieSameSite?: 'lax' | 'none' | 'strict';
  cookieSecure?: boolean;
  googleClientId?: string;
  googleClientSecret?: string;
  googleCallbackUrl?: string;
}

export function createApp(options: AppOptions): Express {
  const app = express();
  const nodeEnv = options.nodeEnv ?? 'development';
  const isTest = nodeEnv === 'test';
  const jwtAccessSecret =
    options.jwtAccessSecret ?? 'dev-only-insecure-access-secret-change-me';

  const allowedOrigins = options.corsOrigin
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const primaryCorsOrigin = allowedOrigins[0] ?? 'http://localhost:5173';

  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(compression());
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(new AppError(403, 'CORS_ORIGIN_FORBIDDEN', 'Origin not allowed by CORS'));
      },
      credentials: true,
    }),
  );
  app.use(
    rateLimit({
      windowMs: 60 * 1000,
      max: isTest ? 1000 : 120,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
    }),
  );
  app.use(cookieParser());
  // Dedicated larger body limit only for authenticated backup restore; 512kb everywhere else
  app.use('/api/backup', express.json({ limit: '10mb' }));
  app.use(express.json({ limit: '512kb' }));
  app.use(sanitizeNoSqlOperators);

  const portabilityRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: isTest ? 1000 : 30,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
  });

  app.use((req, res, next) => {
    const start = Date.now();
    res.on('finish', () => {
      logger.info(
        {
          method: req.method,
          url: sanitizeUrlForLog(req.originalUrl),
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
      corsOrigin: primaryCorsOrigin,
      isProd: nodeEnv === 'production',
      isTest,
      cookieSameSite: options.cookieSameSite,
      cookieSecure: options.cookieSecure,
      googleClientId: options.googleClientId,
      googleClientSecret: options.googleClientSecret,
      googleCallbackUrl: options.googleCallbackUrl,
    }),
  );
  app.use('/api/categories', createCategoriesRouter(jwtAccessSecret));
  app.use('/api/transactions', createTransactionsRouter(jwtAccessSecret));
  app.use('/api/budgets', createBudgetsRouter(jwtAccessSecret));
  app.use('/api/recurring', createRecurringRouter(jwtAccessSecret));
  app.use('/api/sync', createSyncRouter(jwtAccessSecret));
  app.use('/api/export', portabilityRateLimiter, createExportRouter(jwtAccessSecret));
  app.use('/api/backup', portabilityRateLimiter, createBackupRouter(jwtAccessSecret));
  app.use(
    '/api/account',
    portabilityRateLimiter,
    createAccountRouter({
      jwtAccessSecret,
      isProd: nodeEnv === 'production',
      cookieSameSite: options.cookieSameSite,
      cookieSecure: options.cookieSecure,
    }),
  );

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
