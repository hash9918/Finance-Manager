import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthResponseSchema } from '@finmanager/shared';
import { createApp } from '../app.js';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { RefreshTokenModel } from '../models/RefreshToken.js';
import { UserModel } from '../models/User.js';
import { hashToken } from '../services/authService.js';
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

  afterEach(() => {
    vi.restoreAllMocks();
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

  it('supports sequential rotation and stores only SHA-256 token hashes', async () => {
    const reg = await request(app)
      .post('/api/auth/register')
      .set('X-Requested-With', 'FinManager')
      .send({
        email: 'seq@example.com',
        password: 'Password123!',
        name: 'Seq',
      });
    expect(reg.status).toBe(201);

    const cookie1 = extractCookie(reg.headers['set-cookie'], 'refresh_token') ?? '';
    const raw1 = cookie1.split('=')[1] ?? '';
    expect(raw1.length).toBeGreaterThan(20);

    // Raw token is never stored in DB; only its SHA-256 hash is stored
    const doc1 = await RefreshTokenModel.findOne({ tokenHash: hashToken(raw1) });
    expect(doc1).not.toBeNull();
    expect(await RefreshTokenModel.findOne({ tokenHash: raw1 })).toBeNull();

    const r1 = await request(app)
      .post('/api/auth/refresh')
      .set('X-Requested-With', 'FinManager')
      .set('Cookie', [cookie1]);
    expect(r1.status).toBe(200);
    const cookie2 = extractCookie(r1.headers['set-cookie'], 'refresh_token') ?? '';
    const raw2 = cookie2.split('=')[1] ?? '';

    const r2 = await request(app)
      .post('/api/auth/refresh')
      .set('X-Requested-With', 'FinManager')
      .set('Cookie', [cookie2]);
    expect(r2.status).toBe(200);
    const cookie3 = extractCookie(r2.headers['set-cookie'], 'refresh_token') ?? '';
    const raw3 = cookie3.split('=')[1] ?? '';

    const updatedDoc1 = await RefreshTokenModel.findOne({ tokenHash: hashToken(raw1) });
    const updatedDoc2 = await RefreshTokenModel.findOne({ tokenHash: hashToken(raw2) });
    const activeDoc3 = await RefreshTokenModel.findOne({ tokenHash: hashToken(raw3) });

    expect(updatedDoc1?.revokedAt).not.toBeNull();
    expect(updatedDoc1?.replacedByHash).toBe(hashToken(raw2));
    expect(updatedDoc2?.revokedAt).not.toBeNull();
    expect(updatedDoc2?.replacedByHash).toBe(hashToken(raw3));
    expect(activeDoc3?.revokedAt).toBeNull();
    expect(activeDoc3?.familyId).toBe(doc1?.familyId);
  });

  it('allows only one request to consume a refresh token under concurrent rotation and deterministically revokes the family', async () => {
    const reg = await request(app)
      .post('/api/auth/register')
      .set('X-Requested-With', 'FinManager')
      .send({
        email: 'race@example.com',
        password: 'Password123!',
        name: 'Race',
      });
    const refreshCookie = extractCookie(reg.headers['set-cookie'], 'refresh_token') ?? '';
    const raw1 = refreshCookie.split('=')[1] ?? '';

    const [resA, resB] = await Promise.all([
      request(app)
        .post('/api/auth/refresh')
        .set('X-Requested-With', 'FinManager')
        .set('Cookie', [refreshCookie]),
      request(app)
        .post('/api/auth/refresh')
        .set('X-Requested-With', 'FinManager')
        .set('Cookie', [refreshCookie]),
    ]);

    const statuses = [resA.status, resB.status].sort();
    expect(statuses).toEqual([200, 401]);

    const winner = resA.status === 200 ? resA : resB;
    const loser = resA.status === 401 ? resA : resB;
    expect(loser.body.error.code).toBe('TOKEN_REUSE_DETECTED');

    const winnerRefreshCookie = extractCookie(winner.headers['set-cookie'], 'refresh_token') ?? '';
    const rawWinner = winnerRefreshCookie.split('=')[1] ?? '';
    expect(rawWinner.length).toBeGreaterThan(20);

    // Unused replacement from loser was deleted; only initial + winner replacement exist
    const user = await UserModel.findOne({ email: 'race@example.com' });
    const tokens = await RefreshTokenModel.find({ userId: user?._id });
    expect(tokens).toHaveLength(2);

    const initialDoc = tokens.find((t) => t.tokenHash === hashToken(raw1));
    const winnerDoc = tokens.find((t) => t.tokenHash === hashToken(rawWinner));
    expect(initialDoc).toBeDefined();
    expect(winnerDoc).toBeDefined();
    expect(initialDoc?.replacedByHash).toBe(hashToken(rawWinner));

    // Entire family (including winner's replacement) is deterministically revoked
    expect(initialDoc?.revokedAt).not.toBeNull();
    expect(winnerDoc?.revokedAt).not.toBeNull();

    // Subsequent attempt to continue session with winner's token is rejected
    const followUp = await request(app)
      .post('/api/auth/refresh')
      .set('X-Requested-With', 'FinManager')
      .set('Cookie', [winnerRefreshCookie]);
    expect(followUp.status).toBe(401);
    expect(followUp.body.error.code).toBe('TOKEN_REUSE_DETECTED');
  });

  it('keeps the previous refresh token usable if replacement insertion fails before claiming', async () => {
    const reg = await request(app)
      .post('/api/auth/register')
      .set('X-Requested-With', 'FinManager')
      .send({
        email: 'crash@example.com',
        password: 'Password123!',
        name: 'Crash',
      });
    const refreshCookie = extractCookie(reg.headers['set-cookie'], 'refresh_token') ?? '';
    const raw = refreshCookie.split('=')[1] ?? '';

    const createSpy = vi
      .spyOn(RefreshTokenModel, 'create')
      .mockRejectedValueOnce(new Error('Simulated DB failure before claim'));

    const failedRes = await request(app)
      .post('/api/auth/refresh')
      .set('X-Requested-With', 'FinManager')
      .set('Cookie', [refreshCookie]);
    expect(failedRes.status).toBe(500);
    expect(createSpy).toHaveBeenCalledTimes(1);

    // Original token is still unrevoked and usable
    const tokenDoc = await RefreshTokenModel.findOne({ tokenHash: hashToken(raw) });
    expect(tokenDoc?.revokedAt).toBeNull();
    expect(tokenDoc?.replacedByHash).toBeNull();

    const recoveryRes = await request(app)
      .post('/api/auth/refresh')
      .set('X-Requested-With', 'FinManager')
      .set('Cookie', [refreshCookie]);
    expect(recoveryRes.status).toBe(200);
  });

  it('rejects expired refresh tokens with REFRESH_TOKEN_EXPIRED and invalid tokens with INVALID_REFRESH_TOKEN', async () => {
    const reg = await request(app)
      .post('/api/auth/register')
      .set('X-Requested-With', 'FinManager')
      .send({
        email: 'expired@example.com',
        password: 'Password123!',
        name: 'Expired',
      });
    const refreshCookie = extractCookie(reg.headers['set-cookie'], 'refresh_token') ?? '';
    const raw = refreshCookie.split('=')[1] ?? '';

    await RefreshTokenModel.updateOne(
      { tokenHash: hashToken(raw) },
      { $set: { expiresAt: new Date(Date.now() - 60_000) } },
    );

    const expiredRes = await request(app)
      .post('/api/auth/refresh')
      .set('X-Requested-With', 'FinManager')
      .set('Cookie', [refreshCookie]);
    expect(expiredRes.status).toBe(401);
    expect(expiredRes.body.error.code).toBe('REFRESH_TOKEN_EXPIRED');

    const invalidRes = await request(app)
      .post('/api/auth/refresh')
      .set('X-Requested-With', 'FinManager')
      .set('Cookie', ['refresh_token=non-existent-token']);
    expect(invalidRes.status).toBe(401);
    expect(invalidRes.body.error.code).toBe('INVALID_REFRESH_TOKEN');
  });

  it('rejects manually revoked refresh tokens', async () => {
    const reg = await request(app)
      .post('/api/auth/register')
      .set('X-Requested-With', 'FinManager')
      .send({
        email: 'revoked@example.com',
        password: 'Password123!',
        name: 'Revoked',
      });
    const refreshCookie = extractCookie(reg.headers['set-cookie'], 'refresh_token') ?? '';
    const raw = refreshCookie.split('=')[1] ?? '';

    await RefreshTokenModel.updateOne(
      { tokenHash: hashToken(raw) },
      { $set: { revokedAt: new Date() } },
    );

    const res = await request(app)
      .post('/api/auth/refresh')
      .set('X-Requested-With', 'FinManager')
      .set('Cookie', [refreshCookie]);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('TOKEN_REUSE_DETECTED');
  });

  it('maintains separate independent sessions across multiple devices', async () => {
    await request(app)
      .post('/api/auth/register')
      .set('X-Requested-With', 'FinManager')
      .send({
        email: 'multi@example.com',
        password: 'Password123!',
        name: 'Multi',
      });

    // Device 1 logs in
    const login1 = await request(app)
      .post('/api/auth/login')
      .set('X-Requested-With', 'FinManager')
      .send({ email: 'multi@example.com', password: 'Password123!' });
    const device1Refresh = extractCookie(login1.headers['set-cookie'], 'refresh_token') ?? '';

    // Device 2 logs in
    const login2 = await request(app)
      .post('/api/auth/login')
      .set('X-Requested-With', 'FinManager')
      .send({ email: 'multi@example.com', password: 'Password123!' });
    const device2Refresh = extractCookie(login2.headers['set-cookie'], 'refresh_token') ?? '';

    // Device 1 logs out -> only Device 1's family is revoked
    const logout1 = await request(app)
      .post('/api/auth/logout')
      .set('X-Requested-With', 'FinManager')
      .set('Cookie', [device1Refresh]);
    expect(logout1.status).toBe(200);

    const device1AfterLogout = await request(app)
      .post('/api/auth/refresh')
      .set('X-Requested-With', 'FinManager')
      .set('Cookie', [device1Refresh]);
    expect(device1AfterLogout.status).toBe(401);

    // Device 2 continues refreshing and accessing /api/auth/me unaffected
    const device2Rotated = await request(app)
      .post('/api/auth/refresh')
      .set('X-Requested-With', 'FinManager')
      .set('Cookie', [device2Refresh]);
    expect(device2Rotated.status).toBe(200);
    const device2Access = extractCookie(device2Rotated.headers['set-cookie'], 'access_token') ?? '';

    const me2 = await request(app)
      .get('/api/auth/me')
      .set('Cookie', [device2Access]);
    expect(me2.status).toBe(200);
    expect(me2.body.user.email).toBe('multi@example.com');
  });

  it('allows email/password accounts to update password and rejects Google-only accounts', async () => {
    const reg = await request(app)
      .post('/api/auth/register')
      .set('X-Requested-With', 'FinManager')
      .send({
        email: 'pwchange@example.com',
        password: 'OldPassword123!',
        name: 'PW User',
      });
    expect(reg.status).toBe(201);
    expect(reg.body.user.hasPassword).toBe(true);
    const accessCookie = extractCookie(reg.headers['set-cookie'], 'access_token') ?? '';

    const wrongCurrent = await request(app)
      .post('/api/auth/change-password')
      .set('X-Requested-With', 'FinManager')
      .set('Cookie', [accessCookie])
      .send({ currentPassword: 'WrongPassword!', newPassword: 'NewPassword123!' });
    expect(wrongCurrent.status).toBe(401);

    const updated = await request(app)
      .post('/api/auth/change-password')
      .set('X-Requested-With', 'FinManager')
      .set('Cookie', [accessCookie])
      .send({ currentPassword: 'OldPassword123!', newPassword: 'NewPassword123!' });
    expect(updated.status).toBe(200);
    expect(updated.body).toEqual({ ok: true, loggedOut: false });

    const loginNew = await request(app)
      .post('/api/auth/login')
      .set('X-Requested-With', 'FinManager')
      .send({ email: 'pwchange@example.com', password: 'NewPassword123!' });
    expect(loginNew.status).toBe(200);
    const secondRefreshCookie = extractCookie(loginNew.headers['set-cookie'], 'refresh_token') ?? '';
    const secondAccessCookie = extractCookie(loginNew.headers['set-cookie'], 'access_token') ?? '';

    // Changing password with logoutAllDevices: true revokes all refresh tokens & clears cookies
    const logoutAllRes = await request(app)
      .post('/api/auth/change-password')
      .set('X-Requested-With', 'FinManager')
      .set('Cookie', [secondAccessCookie])
      .send({
        currentPassword: 'NewPassword123!',
        newPassword: 'FinalPassword123!',
        logoutAllDevices: true,
      });
    expect(logoutAllRes.status).toBe(200);
    expect(logoutAllRes.body).toEqual({ ok: true, loggedOut: true });

    const refreshAfterLogoutAll = await request(app)
      .post('/api/auth/refresh')
      .set('X-Requested-With', 'FinManager')
      .set('Cookie', [secondRefreshCookie]);
    expect(refreshAfterLogoutAll.status).toBe(401);

    // Google-only user (passwordHash: null) cannot update password
    const googleUser = await UserModel.create({
      email: 'googleonly@example.com',
      passwordHash: null,
      name: 'Google User',
      googleId: 'google-sub-only',
      defaultCurrency: 'INR',
    });
    const { signAccessToken } = await import('../services/authService.js');
    const googleAccess = signAccessToken(
      googleUser._id,
      'test-secret-key-at-least-16-chars',
    );
    const googleAttempt = await request(app)
      .post('/api/auth/change-password')
      .set('X-Requested-With', 'FinManager')
      .set('Cookie', [`access_token=${googleAccess}`])
      .send({ currentPassword: 'OldPassword123!', newPassword: 'NewPassword123!' });
    expect(googleAttempt.status).toBe(400);
    expect(googleAttempt.body.error.code).toBe('OAUTH_ACCOUNT_NO_PASSWORD');
  });
});
