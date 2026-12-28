import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { AppError } from './errorHandler.js';

export interface AuthenticatedUser {
  id: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

interface AccessTokenPayload {
  sub: string;
}

export function createRequireAuth(jwtAccessSecret: string) {
  return function requireAuth(req: Request, _res: Response, next: NextFunction): void {
    const token = req.cookies?.['access_token'] as string | undefined;
    if (!token) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
      return;
    }

    try {
      const decoded = jwt.verify(token, jwtAccessSecret) as AccessTokenPayload;
      if (!decoded.sub) {
        next(new AppError(401, 'UNAUTHORIZED', 'Invalid access token'));
        return;
      }
      req.user = { id: decoded.sub };
      next();
    } catch {
      next(new AppError(401, 'UNAUTHORIZED', 'Access token invalid or expired'));
    }
  };
}
