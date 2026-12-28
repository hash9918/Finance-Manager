import { z } from 'zod';

export const DbStatusSchema = z.enum([
  'connected',
  'disconnected',
  'connecting',
  'disconnecting',
]);
export type DbStatus = z.infer<typeof DbStatusSchema>;

export const HealthResponseSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  timestamp: z.string(),
  uptimeSeconds: z.number(),
  db: DbStatusSchema,
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const SyncStatusSchema = z.enum(['offline', 'syncing', 'synced']);
export type SyncStatus = z.infer<typeof SyncStatusSchema>;
