import crypto from 'node:crypto';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { LoginSchema, RegisterSchema } from '@finmanager/shared';
import { requireCsrfHeader } from '../middleware/csrf.js';
import { AppError } from '../middleware/errorHandler.js';
import { createRequireAuth } from '../middleware/requireAuth.js';
import { toUserProfile, UserModel } from '../models/User.js';
import { seedDefaultCategoriesForUser } from '../services/categoryService.js';
import {
  clearAuthCookies,
  hashPassword,
  issueTokenPair,
  OAUTH_STATE_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  revokeRefreshTokenFamily,
  rotateRefreshToken,
  setAuthCookies,
  verifyPassword,
} from '../services/authService.js';

export interface AuthRouterConfig {
  jwtAccessSecret: string;
  corsOrigin: string;
  isProd: boolean;
  isTest: boolean;
  cookieSameSite?: 'lax' | 'none' | 'strict';
  googleClientId?: string;
  googleClientSecret?: string;
  googleCallbackUrl?: string;
}

interface GoogleTokenResponse {
  access_token: string;
  id_token?: string;
}

interface GoogleUserInfo {
  sub: string;
  email: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
}

export function createAuthRouter(config: AuthRouterConfig): Router {
  const router = Router();
  const requireAuth = createRequireAuth(config.jwtAccessSecret);

  const strictAuthRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: config.isTest ? 1000 : 15,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: {
      error: {
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'Too many authentication attempts. Please try again later.',
      },
    },
  });

  router.use('/login', strictAuthRateLimiter);
  router.use('/register', strictAuthRateLimiter);

  router.post('/register', requireCsrfHeader, async (req, res, next) => {
    try {
      const input = RegisterSchema.parse(req.body);

      const existing = await UserModel.findOne({ email: input.email });
      if (existing) {
        throw new AppError(409, 'EMAIL_IN_USE', 'An account with this email already exists');
      }

      const passwordHash = await hashPassword(input.password);
      const user = await UserModel.create({
        email: input.email,
        passwordHash,
        name: input.name,
        defaultCurrency: input.defaultCurrency,
      });

      await seedDefaultCategoriesForUser(user._id);

      const { accessToken, refreshToken } = await issueTokenPair(
        user._id,
        config.jwtAccessSecret,
      );
      setAuthCookies(res, accessToken, refreshToken, config.isProd, config.cookieSameSite);

      res.status(201).json({ user: toUserProfile(user) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/login', requireCsrfHeader, async (req, res, next) => {
    try {
      const input = LoginSchema.parse(req.body);

      const user = await UserModel.findOne({ email: input.email });
      if (!user || !user.passwordHash) {
        throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
      }

      const valid = await verifyPassword(input.password, user.passwordHash);
      if (!valid) {
        throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
      }

      const { accessToken, refreshToken } = await issueTokenPair(
        user._id,
        config.jwtAccessSecret,
      );
      setAuthCookies(res, accessToken, refreshToken, config.isProd, config.cookieSameSite);

      res.status(200).json({ user: toUserProfile(user) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/refresh', requireCsrfHeader, async (req, res, next) => {
    try {
      const rawRefreshToken = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
      if (!rawRefreshToken) {
        throw new AppError(401, 'MISSING_REFRESH_TOKEN', 'Refresh token missing');
      }

      const result = await rotateRefreshToken(rawRefreshToken, config.jwtAccessSecret);
      setAuthCookies(
        res,
        result.accessToken,
        result.refreshToken,
        config.isProd,
        config.cookieSameSite,
      );

      res.status(200).json({ user: toUserProfile(result.user) });
    } catch (err) {
      if (err instanceof AppError && err.statusCode === 401) {
        clearAuthCookies(res, config.isProd, config.cookieSameSite);
      }
      next(err);
    }
  });

  router.post('/logout', requireCsrfHeader, async (req, res, next) => {
    try {
      const rawRefreshToken = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
      if (rawRefreshToken) {
        await revokeRefreshTokenFamily(rawRefreshToken);
      }
      clearAuthCookies(res, config.isProd, config.cookieSameSite);
      res.status(200).json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.get('/me', requireAuth, async (req, res, next) => {
    try {
      const userId = req.user?.id;
      if (!userId) {
        throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
      }

      const user = await UserModel.findById(userId);
      if (!user) {
        throw new AppError(401, 'UNAUTHORIZED', 'User not found');
      }

      res.status(200).json({ user: toUserProfile(user) });
    } catch (err) {
      next(err);
    }
  });

  router.get('/google', (_req, res, next) => {
    if (!config.googleClientId || !config.googleClientSecret || !config.googleCallbackUrl) {
      next(new AppError(503, 'OAUTH_NOT_CONFIGURED', 'Google OAuth is not configured'));
      return;
    }

    const state = crypto.randomBytes(24).toString('base64url');
    const cookieSameSite = config.cookieSameSite ?? 'lax';
    res.cookie(OAUTH_STATE_COOKIE_NAME, state, {
      httpOnly: true,
      secure: config.isProd || cookieSameSite === 'none',
      sameSite: cookieSameSite,
      path: '/api/auth/google',
      maxAge: 10 * 60 * 1000,
    });

    const params = new URLSearchParams({
      client_id: config.googleClientId,
      redirect_uri: config.googleCallbackUrl,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      access_type: 'offline',
      prompt: 'select_account',
    });

    res.redirect(302, `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
  });

  router.get('/google/callback', async (req, res, next) => {
    try {
      if (!config.googleClientId || !config.googleClientSecret || !config.googleCallbackUrl) {
        throw new AppError(503, 'OAUTH_NOT_CONFIGURED', 'Google OAuth is not configured');
      }

      const code = typeof req.query['code'] === 'string' ? req.query['code'] : '';
      const state = typeof req.query['state'] === 'string' ? req.query['state'] : '';
      const cookieState = req.cookies?.[OAUTH_STATE_COOKIE_NAME] as string | undefined;

      const cookieSameSite = config.cookieSameSite ?? 'lax';
      res.clearCookie(OAUTH_STATE_COOKIE_NAME, {
        httpOnly: true,
        secure: config.isProd || cookieSameSite === 'none',
        sameSite: cookieSameSite,
        path: '/api/auth/google',
      });

      if (!code || !state || !cookieState || state !== cookieState) {
        throw new AppError(400, 'INVALID_OAUTH_STATE', 'Invalid Google OAuth state');
      }

      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: config.googleClientId,
          client_secret: config.googleClientSecret,
          redirect_uri: config.googleCallbackUrl,
          grant_type: 'authorization_code',
        }),
      });

      if (!tokenRes.ok) {
        throw new AppError(502, 'OAUTH_EXCHANGE_FAILED', 'Failed to exchange Google OAuth code');
      }

      const tokenJson = (await tokenRes.json()) as GoogleTokenResponse;
      const userInfoRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      });

      if (!userInfoRes.ok) {
        throw new AppError(502, 'OAUTH_USERINFO_FAILED', 'Failed to fetch Google user profile');
      }

      const profile = (await userInfoRes.json()) as GoogleUserInfo;
      if (!profile.email) {
        throw new AppError(400, 'OAUTH_NO_EMAIL', 'Google account did not provide an email');
      }

      const normalizedEmail = profile.email.toLowerCase();
      let user = await UserModel.findOne({
        $or: [{ googleId: profile.sub }, { email: normalizedEmail }],
      });

      if (!user) {
        user = await UserModel.create({
          email: normalizedEmail,
          name: profile.name ?? normalizedEmail.split('@')[0] ?? 'User',
          avatarUrl: profile.picture ?? null,
          googleId: profile.sub,
          defaultCurrency: 'INR',
        });
        await seedDefaultCategoriesForUser(user._id);
      } else {
        user.googleId = profile.sub;
        if (profile.picture && !user.avatarUrl) {
          user.avatarUrl = profile.picture;
        }
        await user.save();
      }

      const { accessToken, refreshToken } = await issueTokenPair(
        user._id,
        config.jwtAccessSecret,
      );
      setAuthCookies(res, accessToken, refreshToken, config.isProd, config.cookieSameSite);

      res.redirect(302, `${config.corsOrigin}/`);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
