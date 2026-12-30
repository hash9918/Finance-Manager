import crypto from 'node:crypto';
import { Router, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { ChangePasswordSchema, LoginSchema, RegisterSchema } from '@finmanager/shared';
import { logger } from '../config/logger.js';
import { requireCsrfHeader } from '../middleware/csrf.js';
import { AppError } from '../middleware/errorHandler.js';
import { createRequireAuth } from '../middleware/requireAuth.js';
import { toUserProfile, UserModel } from '../models/User.js';
import { RefreshTokenModel } from '../models/RefreshToken.js';
import { seedDefaultCategoriesForUser } from '../services/categoryService.js';
import {
  clearAuthCookies,
  hashPassword,
  issueTokenPair,
  OAUTH_STATE_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  resolveCookieSecure,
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
  cookieSecure?: boolean;
  googleClientId?: string;
  googleClientSecret?: string;
  googleCallbackUrl?: string;
}

interface GoogleTokenResponse {
  access_token?: string;
  id_token?: string;
}

interface GoogleUserInfo {
  sub?: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
}

function timingSafeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function redirectWithOAuthError(res: Response, frontendOrigin: string, code: string): void {
  res.redirect(302, `${frontendOrigin}/login?oauth_error=${encodeURIComponent(code)}`);
}

export function createAuthRouter(config: AuthRouterConfig): Router {
  const router = Router();
  const requireAuth = createRequireAuth(config.jwtAccessSecret);
  const frontendOrigin = config.corsOrigin.replace(/\/+$/, '');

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
      setAuthCookies(
        res,
        accessToken,
        refreshToken,
        config.isProd,
        config.cookieSameSite,
        config.cookieSecure,
      );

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
      setAuthCookies(
        res,
        accessToken,
        refreshToken,
        config.isProd,
        config.cookieSameSite,
        config.cookieSecure,
      );

      res.status(200).json({ user: toUserProfile(user) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/change-password', requireAuth, requireCsrfHeader, async (req, res, next) => {
    try {
      const userId = req.user?.id;
      if (!userId) {
        throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
      }

      const input = ChangePasswordSchema.parse(req.body);
      const user = await UserModel.findById(userId);
      if (!user) {
        throw new AppError(401, 'UNAUTHORIZED', 'User not found');
      }

      if (!user.passwordHash) {
        throw new AppError(
          400,
          'OAUTH_ACCOUNT_NO_PASSWORD',
          'Password update is not available for Google sign-in accounts',
        );
      }

      const validCurrent = await verifyPassword(input.currentPassword, user.passwordHash);
      if (!validCurrent) {
        throw new AppError(401, 'INVALID_CREDENTIALS', 'Current password is incorrect');
      }

      if (input.currentPassword === input.newPassword) {
        throw new AppError(
          400,
          'SAME_PASSWORD',
          'New password must be different from your current password',
        );
      }

      user.passwordHash = await hashPassword(input.newPassword);
      await user.save();

      if (input.logoutAllDevices) {
        await RefreshTokenModel.updateMany(
          { userId: user._id, revokedAt: null },
          { $set: { revokedAt: new Date() } },
        );
        clearAuthCookies(res, config.isProd, config.cookieSameSite, config.cookieSecure);
      }

      res.status(200).json({ ok: true, loggedOut: input.logoutAllDevices });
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
        config.cookieSecure,
      );

      res.status(200).json({ user: toUserProfile(result.user) });
    } catch (err) {
      if (err instanceof AppError && err.statusCode === 401) {
        clearAuthCookies(res, config.isProd, config.cookieSameSite, config.cookieSecure);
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
      clearAuthCookies(res, config.isProd, config.cookieSameSite, config.cookieSecure);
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

  router.post('/change-password', requireAuth, requireCsrfHeader, async (req, res, next) => {
    try {
      const userId = req.user?.id;
      if (!userId) {
        throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
      }

      const input = ChangePasswordSchema.parse(req.body);
      const user = await UserModel.findById(userId);
      if (!user) {
        throw new AppError(401, 'UNAUTHORIZED', 'User not found');
      }

      if (!user.passwordHash) {
        throw new AppError(
          400,
          'OAUTH_ACCOUNT_NO_PASSWORD',
          'Password update is not available for Google sign-in accounts',
        );
      }

      const validCurrent = await verifyPassword(input.currentPassword, user.passwordHash);
      if (!validCurrent) {
        throw new AppError(401, 'INVALID_CREDENTIALS', 'Current password is incorrect');
      }

      if (input.currentPassword === input.newPassword) {
        throw new AppError(
          400,
          'SAME_PASSWORD',
          'New password must be different from your current password',
        );
      }

      user.passwordHash = await hashPassword(input.newPassword);
      await user.save();

      if (input.logoutAllDevices) {
        await RefreshTokenModel.updateMany(
          { userId: user._id, revokedAt: null },
          { $set: { revokedAt: new Date() } },
        );
        clearAuthCookies(res, config.isProd, config.cookieSameSite, config.cookieSecure);
      }

      res.status(200).json({ ok: true, loggedOut: input.logoutAllDevices });
    } catch (err) {
      next(err);
    }
  });

  router.get('/google', (_req, res) => {
    if (!config.googleClientId || !config.googleClientSecret || !config.googleCallbackUrl) {
      logger.warn({ reason: 'oauth_not_configured' }, 'Google OAuth initiated while not configured');
      redirectWithOAuthError(res, frontendOrigin, 'oauth_not_configured');
      return;
    }

    const state = crypto.randomBytes(24).toString('base64url');
    const cookieSameSite = config.cookieSameSite ?? 'lax';
    res.cookie(OAUTH_STATE_COOKIE_NAME, state, {
      httpOnly: true,
      secure: resolveCookieSecure(config.isProd, cookieSameSite, config.cookieSecure),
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

  router.get('/google/callback', async (req, res) => {
    const cookieSameSite = config.cookieSameSite ?? 'lax';
    const cookieSecure = resolveCookieSecure(config.isProd, cookieSameSite, config.cookieSecure);

    res.clearCookie(OAUTH_STATE_COOKIE_NAME, {
      httpOnly: true,
      secure: cookieSecure,
      sameSite: cookieSameSite,
      path: '/api/auth/google',
    });

    try {
      if (!config.googleClientId || !config.googleClientSecret || !config.googleCallbackUrl) {
        logger.warn({ reason: 'oauth_not_configured' }, 'Google OAuth callback while not configured');
        redirectWithOAuthError(res, frontendOrigin, 'oauth_not_configured');
        return;
      }

      const providerError =
        typeof req.query['error'] === 'string' ? req.query['error'].trim() : '';
      if (providerError) {
        const mapped = providerError === 'access_denied' ? 'access_denied' : 'oauth_failed';
        logger.warn(
          { reason: 'provider_error', providerError },
          'Google OAuth callback received provider error',
        );
        redirectWithOAuthError(res, frontendOrigin, mapped);
        return;
      }

      const code = typeof req.query['code'] === 'string' ? req.query['code'] : '';
      const state = typeof req.query['state'] === 'string' ? req.query['state'] : '';
      const cookieState = req.cookies?.[OAUTH_STATE_COOKIE_NAME] as string | undefined;

      if (!cookieState) {
        logger.warn({ reason: 'missing_state' }, 'Google OAuth callback missing state cookie');
        redirectWithOAuthError(res, frontendOrigin, 'missing_state');
        return;
      }

      if (!code || !state || !timingSafeEqualString(state, cookieState)) {
        logger.warn({ reason: 'invalid_state' }, 'Google OAuth callback invalid state or missing code');
        redirectWithOAuthError(res, frontendOrigin, 'invalid_state');
        return;
      }

      let tokenRes: globalThis.Response;
      try {
        tokenRes = await fetch('https://oauth2.googleapis.com/token', {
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
      } catch (err) {
        logger.error({ err, reason: 'exchange_network_error' }, 'Google OAuth token exchange request failed');
        redirectWithOAuthError(res, frontendOrigin, 'exchange_failed');
        return;
      }

      if (!tokenRes.ok) {
        logger.warn(
          { reason: 'exchange_failed', status: tokenRes.status },
          'Google OAuth token exchange returned non-OK status',
        );
        redirectWithOAuthError(res, frontendOrigin, 'exchange_failed');
        return;
      }

      const tokenJson = (await tokenRes.json()) as GoogleTokenResponse;
      if (!tokenJson.access_token) {
        logger.warn({ reason: 'exchange_missing_access_token' }, 'Google OAuth token response missing access_token');
        redirectWithOAuthError(res, frontendOrigin, 'exchange_failed');
        return;
      }

      let userInfoRes: globalThis.Response;
      try {
        userInfoRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
          headers: { Authorization: `Bearer ${tokenJson.access_token}` },
        });
      } catch (err) {
        logger.error({ err, reason: 'userinfo_network_error' }, 'Google OAuth userinfo request failed');
        redirectWithOAuthError(res, frontendOrigin, 'userinfo_failed');
        return;
      }

      if (!userInfoRes.ok) {
        logger.warn(
          { reason: 'userinfo_failed', status: userInfoRes.status },
          'Google OAuth userinfo returned non-OK status',
        );
        redirectWithOAuthError(res, frontendOrigin, 'userinfo_failed');
        return;
      }

      const profile = (await userInfoRes.json()) as GoogleUserInfo;
      if (!profile.sub || !profile.email) {
        logger.warn({ reason: 'no_email' }, 'Google OAuth profile missing sub or email');
        redirectWithOAuthError(res, frontendOrigin, 'no_email');
        return;
      }

      if (profile.email_verified !== true) {
        logger.warn({ reason: 'unverified_email' }, 'Google OAuth rejected unverified email');
        redirectWithOAuthError(res, frontendOrigin, 'unverified_email');
        return;
      }

      const normalizedEmail = profile.email.trim().toLowerCase();
      let user = await UserModel.findOne({ googleId: profile.sub });

      if (!user) {
        user = await UserModel.findOne({ email: normalizedEmail });
        if (user) {
          if (user.googleId && user.googleId !== profile.sub) {
            logger.warn(
              { reason: 'account_conflict', userId: user._id },
              'Google OAuth account link rejected due to conflicting googleId',
            );
            redirectWithOAuthError(res, frontendOrigin, 'account_conflict');
            return;
          }
          user.googleId = profile.sub;
          if (profile.picture && !user.avatarUrl) {
            user.avatarUrl = profile.picture;
          }
          await user.save();
        } else {
          user = await UserModel.create({
            email: normalizedEmail,
            name: profile.name?.trim() || normalizedEmail.split('@')[0] || 'User',
            avatarUrl: profile.picture ?? null,
            googleId: profile.sub,
            defaultCurrency: 'INR',
          });
          await seedDefaultCategoriesForUser(user._id);
        }
      } else if (profile.picture && !user.avatarUrl) {
        user.avatarUrl = profile.picture;
        await user.save();
      }

      const { accessToken, refreshToken } = await issueTokenPair(
        user._id,
        config.jwtAccessSecret,
      );
      setAuthCookies(
        res,
        accessToken,
        refreshToken,
        config.isProd,
        config.cookieSameSite,
        config.cookieSecure,
      );

      res.redirect(302, `${frontendOrigin}/`);
    } catch (err) {
      logger.error({ err, reason: 'oauth_unexpected_error' }, 'Unexpected Google OAuth callback error');
      redirectWithOAuthError(res, frontendOrigin, 'oauth_failed');
    }
  });

  return router;
}
