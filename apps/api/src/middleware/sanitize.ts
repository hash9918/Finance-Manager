import type { NextFunction, Request, Response } from 'express';

function sanitizeValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sanitizeValue);
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k.startsWith('$') || k.includes('.')) {
        continue;
      }
      out[k] = sanitizeValue(v);
    }
    return out;
  }
  return value;
}

/**
 * Strips MongoDB query operator keys ($-prefixed or dot-containing) from
 * req.body, req.query, and req.params to prevent NoSQL operator injection.
 */
export function sanitizeNoSqlOperators(req: Request, _res: Response, next: NextFunction): void {
  if (req.body && typeof req.body === 'object') {
    req.body = sanitizeValue(req.body);
  }
  if (req.query && typeof req.query === 'object') {
    const cleanQuery = sanitizeValue(req.query) as Record<string, unknown>;
    for (const key of Object.keys(req.query)) {
      if (key.startsWith('$') || key.includes('.')) {
        Reflect.deleteProperty(req.query, key);
      } else if (key in cleanQuery) {
        req.query[key] = cleanQuery[key] as string;
      }
    }
  }
  if (req.params && typeof req.params === 'object') {
    for (const key of Object.keys(req.params)) {
      if (key.startsWith('$') || key.includes('.')) {
        Reflect.deleteProperty(req.params, key);
      }
    }
  }
  next();
}
