import { createApp } from './app.js';
import { connectDatabase, disconnectDatabase } from './config/db.js';
import { loadEnv } from './config/env.js';
import { logger } from './config/logger.js';

async function bootstrap(): Promise<void> {
  const env = loadEnv();

  try {
    await connectDatabase(env.MONGODB_URI);
  } catch (err) {
    if (env.NODE_ENV === 'production') {
      logger.fatal({ err }, 'Failed to connect to MongoDB in production; exiting');
      process.exit(1);
    }
    logger.warn(
      { err },
      'Could not connect to MongoDB on startup; API will run in degraded mode until MongoDB is available',
    );
  }

  const app = createApp({
    corsOrigin: env.CORS_ORIGIN,
    jwtAccessSecret: env.JWT_ACCESS_SECRET,
    nodeEnv: env.NODE_ENV,
    cookieSameSite: env.COOKIE_SAME_SITE,
    cookieSecure: env.COOKIE_SECURE,
    googleClientId: env.GOOGLE_CLIENT_ID,
    googleClientSecret: env.GOOGLE_CLIENT_SECRET,
    googleCallbackUrl: env.GOOGLE_CALLBACK_URL,
  });

  const server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV }, 'API server listening');
  });

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'Shutting down gracefully');
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
}

void bootstrap();
