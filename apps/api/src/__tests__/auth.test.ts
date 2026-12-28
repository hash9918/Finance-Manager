import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AuthResponseSchema } from '@finmanager/shared';
import { createApp } from '../app.js';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { RefreshTokenModel } from '../models/RefreshToken.js';
import { UserModel } from '../models/User.js';
import { createTwoTestUsers } from './helpers/authHelper.js';

function extractCookie(setCookies: string[] | string | undefined, name: string): string | null {
  const list = Array.isArray(setCookies) ? setCookies : setCookies ? [setCookies] : [];
  const match = list.find((c) => c.startsWith(`${name}=`));
  if (!match) return null;
  return match.split(';')[0] ?? null;
}

describe('Auth endpoints & token rotation', () => {
  let mongoServer: MongoMemoryServer | undefined;
  const app = createApp({
    corsOrigin: 'http://localhost:5173',
    jwtAccessSecret: 'test-secret-key-at-least-16-chars',
    nodeEnv: 'test',
  });

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await connectDatabase(mongoServer.getUri());
  });

  beforeEach(async () => {
    await Promise.all([UserModel.deleteMany({}), RefreshTokenModel.deleteMany({})]);
  });

  afterAll(async () => {
    await disconnectDatabase();
    if (mongoServer) {
      await mongoServer.stop();
    }
  });

  it('registers a new user, sets HTTP-only cookies, and rejects duplicate emails', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .set('X-Requested-With', 'FinManager')
      .send({
        email: 'alice@example.com',
        password: 'Password123!',
        name: 'Alice',
        defaultCurrency: 'INR',
      });

    expect(res.status).toBe(201);
    const parsed = AuthResponseSchema.safeParse(res.body);
    expect(parsed.success).toBe(true);
    expect(extractCookie(res.headers['set-cookie'], 'access_token')).not.toBeNull();
    expect(extractCookie(res.headers['set-cookie'], 'refresh_token')).not.toBeNull();

    const dup = await request(app)
      .post('/api/auth/register')
      .set('X-Requested-With', 'FinManager')
      .send({
        email: 'alice@example.com',
        password: 'Password123!',
        name: 'Alice 2',
      });
    expect(dup.status).toBe(409);
  });

  it('logs in an existing user and rejects invalid credentials', async () => {
    await request(app)
      .post('/api/auth/register')
      .set('X-Requested-With', 'FinManager')
      .send({
        email: 'bob@example.com',
        password: 'Password123!',
        name: 'Bob',
      });

    const badLogin = await request(app)
      .post('/api/auth/login')
      .set('X-Requested-With', 'FinManager')
      .send({
        email: 'bob@example.com',
        password: 'WrongPassword!',
      });
    expect(badLogin.status).toBe(401);

    const goodLogin = await request(app)
      .post('/api/auth/login')
      .set('X-Requested-With', 'FinManager')
      .send({
        email: 'bob@example.com',
        password: 'Password123!',
      });
    expect(goodLogin.status).toBe(200);
    expect(extractCookie(goodLogin.headers['set-cookie'], 'access_token')).not.toBeNull();
    expect(extractCookie(goodLogin.headers['set-cookie'], 'refresh_token')).not.toBeNull();
  });

  it('protected route /api/auth/me returns 401 without a cookie and 200 with cookie', async () => {
    const unauth = await request(app).get('/api/auth/me');
    expect(unauth.status).toBe(401);

    const { userA } = await createTwoTestUsers(app);
    const meRes = await userA.agent.get('/api/auth/me');
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.id).toBe(userA.user.id);
  });

  it('rotates refresh tokens and revokes the entire family on reuse detection', async () => {
    const reg = await request(app)
      .post('/api/auth/register')
      .set('X-Requested-With', 'FinManager')
      .send({
        email: 'charlie@example.com',
        password: 'Password123!',
        name: 'Charlie',
      });

    const refreshCookie1 = extractCookie(reg.headers['set-cookie'], 'refresh_token');
    expect(refreshCookie1).not.toBeNull();

    // Legitimate refresh rotation -> issues refreshCookie2
    const refresh1 = await request(app)
      .post('/api/auth/refresh')
      .set('X-Requested-With', 'FinManager')
      .set('Cookie', [refreshCookie1 ?? '']);
    expect(refresh1.status).toBe(200);

    const refreshCookie2 = extractCookie(refresh1.headers['set-cookie'], 'refresh_token');
    expect(refreshCookie2).not.toBeNull();
    expect(refreshCookie2).not.toBe(refreshCookie1);

    // Replay of old refreshCookie1 -> reuse detected -> revokes entire family
    const replay = await request(app)
      .post('/api/auth/refresh')
      .set('X-Requested-With', 'FinManager')
      .set('Cookie', [refreshCookie1 ?? '']);
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe('TOKEN_REUSE_DETECTED');

    // Now even the newer refreshCookie2 in the same family is revoked!
    const afterRevoke = await request(app)
      .post('/api/auth/refresh')
      .set('X-Requested-With', 'FinManager')
      .set('Cookie', [refreshCookie2 ?? '']);
    expect(afterRevoke.status).toBe(401);
  });

  it('logs out, clears cookies, and revokes the refresh token family', async () => {
    const reg = await request(app)
      .post('/api/auth/register')
      .set('X-Requested-With', 'FinManager')
      .send({
        email: 'dana@example.com',
        password: 'Password123!',
        name: 'Dana',
      });

    const refreshCookie = extractCookie(reg.headers['set-cookie'], 'refresh_token');
    const accessCookie = extractCookie(reg.headers['set-cookie'], 'access_token');

    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('X-Requested-With', 'FinManager')
      .set('Cookie', [refreshCookie ?? '', accessCookie ?? '']);
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.body).toEqual({ ok: true });

    const refreshAfterLogout = await request(app)
      .post('/api/auth/refresh')
      .set('X-Requested-With', 'FinManager')
      .set('Cookie', [refreshCookie ?? '']);
    expect(refreshAfterLogout.status).toBe(401);
  });

  it('rejects mutating auth requests without X-Requested-With CSRF header', async () => {
    const res = await request(app).post('/api/auth/login').send({
      email: 'dana@example.com',
      password: 'Password123!',
    });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_VALIDATION_FAILED');
  });
});
