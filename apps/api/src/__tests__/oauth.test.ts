import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { sanitizeUrlForLog } from '../middleware/errorHandler.js';
import { RefreshTokenModel } from '../models/RefreshToken.js';
import { UserModel } from '../models/User.js';

const FRONTEND_ORIGIN = 'https://finance-manager-six-phi.vercel.app';
const CALLBACK_URL = `${FRONTEND_ORIGIN}/api/auth/google/callback`;

function getSetCookieHeaders(headers: Record<string, unknown>): string[] {
  const raw = headers['set-cookie'];
  if (Array.isArray(raw)) return raw.filter((v): v is string => typeof v === 'string');
  if (typeof raw === 'string') return [raw];
  return [];
}

function findCookieHeader(cookies: string[], name: string): string | undefined {
  return cookies.find((c) => c.startsWith(`${name}=`));
}

function extractCookiePair(cookies: string[], name: string): string | null {
  const header = findCookieHeader(cookies, name);
  if (!header) return null;
  return header.split(';')[0] ?? null;
}

describe('Google OAuth flow', () => {
  let mongoServer: MongoMemoryServer | undefined;

  const app = createApp({
    corsOrigin: FRONTEND_ORIGIN,
    jwtAccessSecret: 'test-secret-key-at-least-16-chars',
    nodeEnv: 'test',
    cookieSameSite: 'lax',
    cookieSecure: true,
    googleClientId: 'test-google-client-id',
    googleClientSecret: 'test-google-client-secret',
    googleCallbackUrl: CALLBACK_URL,
  });

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await connectDatabase(mongoServer.getUri());
  });

  beforeEach(async () => {
    await Promise.all([UserModel.deleteMany({}), RefreshTokenModel.deleteMany({})]);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await disconnectDatabase();
    if (mongoServer) {
      await mongoServer.stop();
    }
  });

  it('initiates OAuth using Vercel callback URL and sets Secure HttpOnly SameSite=Lax state cookie', async () => {
    const res = await request(app).get('/api/auth/google');

    expect(res.status).toBe(302);
    const location = res.headers['location'] as string;
    const authUrl = new URL(location);
    expect(authUrl.origin).toBe('https://accounts.google.com');
    expect(authUrl.searchParams.get('redirect_uri')).toBe(CALLBACK_URL);
    expect(authUrl.searchParams.get('client_id')).toBe('test-google-client-id');

    const stateParam = authUrl.searchParams.get('state');
    expect(stateParam).toBeTruthy();

    const cookies = getSetCookieHeaders(res.headers);
    const stateCookie = findCookieHeader(cookies, 'oauth_state');
    expect(stateCookie).toBeDefined();
    expect(stateCookie).toContain(`oauth_state=${stateParam}`);
    expect(stateCookie).toContain('Path=/api/auth/google');
    expect(stateCookie).toContain('HttpOnly');
    expect(stateCookie).toContain('Secure');
    expect(stateCookie).toContain('SameSite=Lax');
    expect(stateCookie).not.toContain('Domain=');
  });

  it('completes OAuth successfully, issues auth cookies, clears state cookie, and authenticates /me', async () => {
    const initRes = await request(app).get('/api/auth/google');
    const authUrl = new URL(initRes.headers['location'] as string);
    const state = authUrl.searchParams.get('state') ?? '';
    const stateCookiePair = extractCookiePair(getSetCookieHeaders(initRes.headers), 'oauth_state');
    expect(stateCookiePair).not.toBeNull();

    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === 'https://oauth2.googleapis.com/token') {
        return new Response(JSON.stringify({ access_token: 'google-access-token' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === 'https://openidconnect.googleapis.com/v1/userinfo') {
        return new Response(
          JSON.stringify({
            sub: 'google-sub-123',
            email: 'Alice@Example.com',
            email_verified: true,
            name: 'Alice',
            picture: 'https://example.com/avatar.png',
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        );
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const cbRes = await request(app)
      .get('/api/auth/google/callback')
      .query({ code: 'auth-code-123', state })
      .set('Cookie', [stateCookiePair ?? '']);

    expect(cbRes.status).toBe(302);
    expect(cbRes.headers['location']).toBe(`${FRONTEND_ORIGIN}/`);

    const cookies = getSetCookieHeaders(cbRes.headers);
    const clearedState = findCookieHeader(cookies, 'oauth_state');
    expect(clearedState).toBeDefined();
    expect(clearedState).toContain('oauth_state=;');
    expect(clearedState).toContain('Path=/api/auth/google');

    const accessCookie = findCookieHeader(cookies, 'access_token');
    const refreshCookie = findCookieHeader(cookies, 'refresh_token');
    expect(accessCookie).toBeDefined();
    expect(accessCookie).toContain('Path=/');
    expect(accessCookie).toContain('HttpOnly');
    expect(accessCookie).toContain('Secure');
    expect(accessCookie).toContain('SameSite=Lax');
    expect(accessCookie).not.toContain('Domain=');

    expect(refreshCookie).toBeDefined();
    expect(refreshCookie).toContain('Path=/api/auth');
    expect(refreshCookie).toContain('HttpOnly');
    expect(refreshCookie).toContain('Secure');
    expect(refreshCookie).toContain('SameSite=Lax');

    const accessPair = extractCookiePair(cookies, 'access_token');
    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Cookie', [accessPair ?? '']);
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.email).toBe('alice@example.com');
  });

  it('rejects invalid state, clears state cookie, and redirects with invalid_state', async () => {
    const initRes = await request(app).get('/api/auth/google');
    const stateCookiePair = extractCookiePair(getSetCookieHeaders(initRes.headers), 'oauth_state');

    const cbRes = await request(app)
      .get('/api/auth/google/callback')
      .query({ code: 'auth-code-123', state: 'wrong-state' })
      .set('Cookie', [stateCookiePair ?? '']);

    expect(cbRes.status).toBe(302);
    expect(cbRes.headers['location']).toBe(`${FRONTEND_ORIGIN}/login?oauth_error=invalid_state`);

    const cookies = getSetCookieHeaders(cbRes.headers);
    expect(findCookieHeader(cookies, 'oauth_state')).toContain('oauth_state=;');
    expect(findCookieHeader(cookies, 'access_token')).toBeUndefined();
    expect(findCookieHeader(cookies, 'refresh_token')).toBeUndefined();
  });

  it('rejects missing state cookie and redirects with missing_state', async () => {
    const cbRes = await request(app)
      .get('/api/auth/google/callback')
      .query({ code: 'auth-code-123', state: 'some-state' });

    expect(cbRes.status).toBe(302);
    expect(cbRes.headers['location']).toBe(`${FRONTEND_ORIGIN}/login?oauth_error=missing_state`);

    const cookies = getSetCookieHeaders(cbRes.headers);
    expect(findCookieHeader(cookies, 'access_token')).toBeUndefined();
    expect(findCookieHeader(cookies, 'refresh_token')).toBeUndefined();
  });

  it('rejects unverified email without creating or linking an account', async () => {
    const initRes = await request(app).get('/api/auth/google');
    const state = new URL(initRes.headers['location'] as string).searchParams.get('state') ?? '';
    const stateCookiePair = extractCookiePair(getSetCookieHeaders(initRes.headers), 'oauth_state');

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url === 'https://oauth2.googleapis.com/token') {
          return new Response(JSON.stringify({ access_token: 'google-access-token' }), {
            status: 200,
          });
        }
        return new Response(
          JSON.stringify({
            sub: 'google-sub-unverified',
            email: 'unverified@example.com',
            email_verified: false,
          }),
          { status: 200 },
        );
      }),
    );

    const cbRes = await request(app)
      .get('/api/auth/google/callback')
      .query({ code: 'auth-code-123', state })
      .set('Cookie', [stateCookiePair ?? '']);

    expect(cbRes.status).toBe(302);
    expect(cbRes.headers['location']).toBe(
      `${FRONTEND_ORIGIN}/login?oauth_error=unverified_email`,
    );
    expect(await UserModel.findOne({ email: 'unverified@example.com' })).toBeNull();
    expect(findCookieHeader(getSetCookieHeaders(cbRes.headers), 'access_token')).toBeUndefined();
  });

  it('handles token exchange failure and redirects with exchange_failed', async () => {
    const initRes = await request(app).get('/api/auth/google');
    const state = new URL(initRes.headers['location'] as string).searchParams.get('state') ?? '';
    const stateCookiePair = extractCookiePair(getSetCookieHeaders(initRes.headers), 'oauth_state');

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{"error":"invalid_grant"}', { status: 400 })),
    );

    const cbRes = await request(app)
      .get('/api/auth/google/callback')
      .query({ code: 'bad-code', state })
      .set('Cookie', [stateCookiePair ?? '']);

    expect(cbRes.status).toBe(302);
    expect(cbRes.headers['location']).toBe(`${FRONTEND_ORIGIN}/login?oauth_error=exchange_failed`);
    expect(findCookieHeader(getSetCookieHeaders(cbRes.headers), 'access_token')).toBeUndefined();
  });

  it('links an existing verified email account safely and blocks conflicting googleId', async () => {
    const existing = await UserModel.create({
      email: 'linked@example.com',
      passwordHash: 'hashed-password',
      name: 'Linked User',
      googleId: null,
      defaultCurrency: 'INR',
    });

    const initRes = await request(app).get('/api/auth/google');
    const state = new URL(initRes.headers['location'] as string).searchParams.get('state') ?? '';
    const stateCookiePair = extractCookiePair(getSetCookieHeaders(initRes.headers), 'oauth_state');

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url === 'https://oauth2.googleapis.com/token') {
          return new Response(JSON.stringify({ access_token: 'google-access-token' }), {
            status: 200,
          });
        }
        return new Response(
          JSON.stringify({
            sub: 'google-sub-linked',
            email: 'linked@example.com',
            email_verified: true,
          }),
          { status: 200 },
        );
      }),
    );

    const cbRes = await request(app)
      .get('/api/auth/google/callback')
      .query({ code: 'code-1', state })
      .set('Cookie', [stateCookiePair ?? '']);

    expect(cbRes.status).toBe(302);
    expect(cbRes.headers['location']).toBe(`${FRONTEND_ORIGIN}/`);

    const updated = await UserModel.findById(existing._id);
    expect(updated?.googleId).toBe('google-sub-linked');

    // Now attempt to sign in with the same email but a DIFFERENT google sub
    const initRes2 = await request(app).get('/api/auth/google');
    const state2 = new URL(initRes2.headers['location'] as string).searchParams.get('state') ?? '';
    const stateCookiePair2 = extractCookiePair(
      getSetCookieHeaders(initRes2.headers),
      'oauth_state',
    );

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url === 'https://oauth2.googleapis.com/token') {
          return new Response(JSON.stringify({ access_token: 'google-access-token-2' }), {
            status: 200,
          });
        }
        return new Response(
          JSON.stringify({
            sub: 'google-sub-other',
            email: 'linked@example.com',
            email_verified: true,
          }),
          { status: 200 },
        );
      }),
    );

    const conflictRes = await request(app)
      .get('/api/auth/google/callback')
      .query({ code: 'code-2', state: state2 })
      .set('Cookie', [stateCookiePair2 ?? '']);

    expect(conflictRes.status).toBe(302);
    expect(conflictRes.headers['location']).toBe(
      `${FRONTEND_ORIGIN}/login?oauth_error=account_conflict`,
    );
    const unchanged = await UserModel.findById(existing._id);
    expect(unchanged?.googleId).toBe('google-sub-linked');
  });

  it('redacts sensitive OAuth query parameters from logged URLs', () => {
    const sanitized = sanitizeUrlForLog(
      '/api/auth/google/callback?code=4/secret-code&state=secret-state&error=access_denied',
    );
    expect(sanitized).not.toContain('secret-code');
    expect(sanitized).not.toContain('secret-state');
    expect(sanitized).toContain('code=%5BREDACTED%5D');
    expect(sanitized).toContain('state=%5BREDACTED%5D');
    expect(sanitized).toContain('error=access_denied');
  });
});
