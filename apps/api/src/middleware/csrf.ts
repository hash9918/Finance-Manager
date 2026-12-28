import type { NextFunction, Request, Response } from 'express';
import { AppError } from './errorHandler.js';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const ALLOWED_HEADER_VALUES = new Set(['FinManager', 'XMLHttpRequest']);

/**
 * CSRF protection for cookie-authenticated mutating requests.
 * Paired with SameSite=Lax cookies and strict CORS_ORIGIN, requiring a custom
 * X-Requested-With header blocks cross-site form/fetch CSRF without extra round-trips.
 */
export function requireCsrfHeader(req: Request, _res: Response, next: NextFunction): void {
  if (!MUTATING_METHODS.has(req.method)) {
    next();
    return;
  }

  const headerValue = req.get('X-Requested-With');
  if (!headerValue || !ALLOWED_HEADER_VALUES.has(headerValue)) {
    next(new AppError(403, 'CSRF_VALIDATION_FAILED', 'Missing or invalid X-Requested-With header'));
    return;
  }

  next();
}
