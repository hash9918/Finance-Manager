import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { CookieOptions, Response } from 'express';
import jwt from 'jsonwebtoken';
import { ulid } from 'ulid';
import { AppError } from '../middleware/errorHandler.js';
import { RefreshTokenModel } from '../models/RefreshToken.js';
import { UserModel, type UserDocument } from '../models/User.js';

const BCRYPT_ROUNDS = 12;
const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export const ACCESS_COOKIE_NAME = 'access_token';
export const REFRESH_COOKIE_NAME = 'refresh_token';
export const OAUTH_STATE_COOKIE_NAME = 'oauth_state';

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

export function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function signAccessToken(userId: string, secret: string): string {
  return jwt.sign({ sub: userId }, secret, {
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
  });
}

export async function issueTokenPair(
  userId: string,
  jwtAccessSecret: string,
  familyId: string = ulid(),
): Promise<{ accessToken: string; refreshToken: string; refreshTokenHash: string; familyId: string }> {
  const accessToken = signAccessToken(userId, jwtAccessSecret);
  const refreshToken = crypto.randomBytes(48).toString('base64url');
  const refreshTokenHash = hashToken(refreshToken);

  await RefreshTokenModel.create({
    tokenHash: refreshTokenHash,
    userId,
    familyId,
    expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
    revokedAt: null,
    replacedByHash: null,
  });

  return { accessToken, refreshToken, refreshTokenHash, familyId };
}

export async function rotateRefreshToken(
  rawRefreshToken: string,
  jwtAccessSecret: string,
): Promise<{ user: UserDocument; accessToken: string; refreshToken: string }> {
  const incomingHash = hashToken(rawRefreshToken);
  const now = new Date();

  const existing = await RefreshTokenModel.findOne({ tokenHash: incomingHash });
  if (!existing) {
    throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Invalid refresh token');
  }

  // Reuse detection: if token was already revoked or replaced, revoke the entire family
  if (existing.revokedAt !== null || existing.replacedByHash !== null) {
    await RefreshTokenModel.updateMany(
      { familyId: existing.familyId, revokedAt: null },
      { $set: { revokedAt: now } },
    );
    throw new AppError(
      401,
      'TOKEN_REUSE_DETECTED',
      'Refresh token reuse detected; session revoked',
    );
  }

  if (existing.expiresAt.getTime() <= now.getTime()) {
    throw new AppError(401, 'REFRESH_TOKEN_EXPIRED', 'Refresh token expired');
  }

  const user = await UserModel.findById(existing.userId);
  if (!user) {
    await RefreshTokenModel.updateMany(
      { familyId: existing.familyId, revokedAt: null },
      { $set: { revokedAt: now } },
    );
    throw new AppError(401, 'UNAUTHORIZED', 'User not found');
  }

  // Step 1: Insert replacement token first so a crash before the atomic claim leaves
  // the previous token usable, and a concurrent loser's family revocation cannot miss it.
  const nextRefreshToken = crypto.randomBytes(48).toString('base64url');
  const nextRefreshTokenHash = hashToken(nextRefreshToken);

  await RefreshTokenModel.create({
    tokenHash: nextRefreshTokenHash,
    userId: user._id,
    familyId: existing.familyId,
    expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
    revokedAt: null,
    replacedByHash: null,
  });

  // Step 2: Atomically claim the previous token in a single operation.
  const claimedDoc = await RefreshTokenModel.findOneAndUpdate(
    {
      _id: existing._id,
      revokedAt: null,
      replacedByHash: null,
      expiresAt: { $gt: now },
    },
    {
      $set: {
        revokedAt: now,
        replacedByHash: nextRefreshTokenHash,
      },
    },
    { new: false },
  );

  // Step 3: If the claim failed (concurrent race or expiry), delete the unused replacement.
  if (!claimedDoc) {
    await RefreshTokenModel.deleteOne({ tokenHash: nextRefreshTokenHash });

    const latest = await RefreshTokenModel.findById(existing._id);
    if (!latest) {
      throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Invalid refresh token');
    }

    if (latest.revokedAt !== null || latest.replacedByHash !== null) {
      await RefreshTokenModel.updateMany(
        { familyId: latest.familyId, revokedAt: null },
        { $set: { revokedAt: new Date() } },
      );
      throw new AppError(
        401,
        'TOKEN_REUSE_DETECTED',
        'Refresh token reuse detected; session revoked',
      );
    }

    if (latest.expiresAt.getTime() <= Date.now()) {
      throw new AppError(401, 'REFRESH_TOKEN_EXPIRED', 'Refresh token expired');
    }

    throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Invalid refresh token');
  }

  const accessToken = signAccessToken(user._id, jwtAccessSecret);

  return {
    user,
    accessToken,
    refreshToken: nextRefreshToken,
  };
}

export async function revokeRefreshTokenFamily(rawRefreshToken: string): Promise<void> {
  const tokenHash = hashToken(rawRefreshToken);
  const tokenDoc = await RefreshTokenModel.findOne({ tokenHash });
  if (!tokenDoc) return;

  await RefreshTokenModel.updateMany(
    { familyId: tokenDoc.familyId, revokedAt: null },
    { $set: { revokedAt: new Date() } },
  );
}

export function resolveCookieSecure(
  isProd: boolean,
  sameSite: 'lax' | 'none' | 'strict' = 'lax',
  cookieSecure?: boolean,
): boolean {
  if (cookieSecure !== undefined) {
    return cookieSecure || sameSite === 'none';
  }
  return isProd || sameSite === 'none';
}

function baseCookieOptions(
  isProd: boolean,
  sameSite: 'lax' | 'none' | 'strict' = 'lax',
  cookieSecure?: boolean,
): CookieOptions {
  return {
    httpOnly: true,
    secure: resolveCookieSecure(isProd, sameSite, cookieSecure),
    sameSite,
  };
}

export function setAuthCookies(
  res: Response,
  accessToken: string,
  refreshToken: string,
  isProd: boolean,
  sameSite: 'lax' | 'none' | 'strict' = 'lax',
  cookieSecure?: boolean,
): void {
  const base = baseCookieOptions(isProd, sameSite, cookieSecure);

  res.cookie(ACCESS_COOKIE_NAME, accessToken, {
    ...base,
    path: '/',
    maxAge: ACCESS_TOKEN_TTL_SECONDS * 1000,
  });

  res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    ...base,
    path: '/api/auth',
    maxAge: REFRESH_TOKEN_TTL_MS,
  });
}

export function clearAuthCookies(
  res: Response,
  isProd: boolean,
  sameSite: 'lax' | 'none' | 'strict' = 'lax',
  cookieSecure?: boolean,
): void {
  const base = baseCookieOptions(isProd, sameSite, cookieSecure);

  res.clearCookie(ACCESS_COOKIE_NAME, { ...base, path: '/' });
  res.clearCookie(REFRESH_COOKIE_NAME, { ...base, path: '/api/auth' });
}
