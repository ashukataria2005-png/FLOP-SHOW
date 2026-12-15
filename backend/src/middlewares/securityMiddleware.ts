import { Request, Response, NextFunction } from 'express';
import { config } from '../config/env.js';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function sanitizeValueInPlace(value: unknown, depth = 0): void {
  if (depth > 12 || value === null || typeof value !== 'object') {
    return;
  }

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      sanitizeValueInPlace(value[i], depth + 1);
    }
    return;
  }

  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (FORBIDDEN_KEYS.has(key)) {
      delete record[key];
      continue;
    }
    sanitizeValueInPlace(record[key], depth + 1);
  }
}

/**
 * Sets Helmet-equivalent strict HTTP security headers on all backend responses.
 */
export function securityHeadersMiddleware(req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('X-XSS-Protection', '0');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(self)');

  if (!req.path.startsWith('/uploads') && !req.path.startsWith('/api/uploads')) {
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  }

  const isHttps =
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    config.isProd;
  if (isHttps) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  next();
}

/**
 * Strips prototype-pollution keys (__proto__, constructor, prototype) from request payloads.
 */
export function sanitizeRequestMiddleware(req: Request, _res: Response, next: NextFunction): void {
  if (req.body && typeof req.body === 'object') {
    sanitizeValueInPlace(req.body);
  }
  if (req.query && typeof req.query === 'object') {
    sanitizeValueInPlace(req.query);
  }
  if (req.params && typeof req.params === 'object') {
    sanitizeValueInPlace(req.params);
  }
  next();
}

/**
 * Handles malformed JSON and oversized request bodies cleanly before falling through.
 */
export function malformedPayloadErrorHandler(
  err: any,
  _req: Request,
  res: Response,
  next: NextFunction
): void {
  if (!err) {
    next();
    return;
  }
  if (err.type === 'entity.too.large') {
    res.status(413).json({
      error: {
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Request payload exceeds the maximum allowed size.',
      },
    });
    return;
  }
  if (err instanceof SyntaxError || err.type === 'entity.parse.failed') {
    res.status(400).json({
      error: {
        code: 'MALFORMED_JSON',
        message: 'Malformed JSON payload.',
      },
    });
    return;
  }
  next(err);
}
