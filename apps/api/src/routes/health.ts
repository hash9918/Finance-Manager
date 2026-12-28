import { Router } from 'express';
import type { HealthResponse } from '@finmanager/shared';
import { getDbStatus } from '../config/db.js';

export const healthRouter = Router();

healthRouter.get('/', (_req, res) => {
  const dbStatus = getDbStatus();
  const payload: HealthResponse = {
    status: dbStatus === 'connected' ? 'ok' : 'degraded',
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
    db: dbStatus,
  };

  res.status(200).json(payload);
});
