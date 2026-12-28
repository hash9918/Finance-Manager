import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HealthResponseSchema } from '@finmanager/shared';
import { createApp } from '../app.js';
import { connectDatabase, disconnectDatabase } from '../config/db.js';

describe('API health and error handling', () => {
  let mongoServer: MongoMemoryServer | undefined;
  const app = createApp({ corsOrigin: 'http://localhost:5173' });

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await connectDatabase(mongoServer.getUri());
  });

  afterAll(async () => {
    await disconnectDatabase();
    if (mongoServer) {
      await mongoServer.stop();
    }
  });

  it('GET /api/health returns ok and connected db status', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    const parsed = HealthResponseSchema.safeParse(res.body);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.status).toBe('ok');
      expect(parsed.data.db).toBe('connected');
    }
  });

  it('returns structured 404 for unknown routes', async () => {
    const res = await request(app).get('/api/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({
      error: {
        code: 'NOT_FOUND',
      },
    });
  });
});
