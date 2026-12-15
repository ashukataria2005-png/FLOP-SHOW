import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { config } from '../config/env.js';
import { AuthenticatedRequest } from './authMiddleware.js';

interface RateBucket {
  count: number;
  resetAt: number;
}

const MAX_MAP_KEYS = 5000;

function pruneExpired(map: Map<string, RateBucket>, now: number): void {
  if (map.size < MAX_MAP_KEYS) return;
  for (const [key, bucket] of map.entries()) {
    if (bucket.resetAt <= now) {
      map.delete(key);
    }
  }
  if (map.size >= MAX_MAP_KEYS) {
    const oldest = Array.from(map.keys()).slice(0, Math.floor(MAX_MAP_KEYS / 2));
    for (const k of oldest) map.delete(k);
  }
}

export function getClientIp(req: Request): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  if (Array.isArray(xff) && xff[0]) {
    return String(xff[0]).split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

export function hashIpAddress(ip: string): string {
  return crypto
    .createHmac('sha256', config.jwtSecret)
    .update(ip || 'unknown')
    .digest('hex')
    .slice(0, 32);
}

const AUTH_WINDOW_MS = 15 * 60 * 1000;
const AUTH_MAX_FAILED_PER_ACCOUNT = 5;
const AUTH_MAX_TOTAL_PER_IP = 30;
const authFailedBuckets = new Map<string, RateBucket>();
const authIpBuckets = new Map<string, RateBucket>();

function extractAuthIdentifier(req: Request): string {
  const body = (req.body || {}) as Record<string, unknown>;
  const raw =
    body.identifier ||
    body.username ||
    body.email ||
    body.phone ||
    body.adminId ||
    body.id ||
    '';
  return String(raw).trim().toLowerCase().slice(0, 120) || '_anon_';
}

/**
 * Brute-force and credential-stuffing limiter for auth endpoints:
 * - Blocks > 5 failed attempts per IP+identifier within 15 minutes (HTTP 429 + Retry-After)
 * - Blocks > 30 auth attempts per IP within 15 minutes
 * - Clears failed bucket on successful authentication
 */
export function authRateLimiter(req: Request, res: Response, next: NextFunction): void {
  const now = Date.now();
  pruneExpired(authFailedBuckets, now);
  pruneExpired(authIpBuckets, now);

  const ip = getClientIp(req);
  const ipHash = hashIpAddress(ip);
  const identifier = extractAuthIdentifier(req);
  const accountKey = `${ipHash}:${identifier}`;

  const ipEntry = authIpBuckets.get(ipHash);
  if (ipEntry && ipEntry.resetAt > now && ipEntry.count >= AUTH_MAX_TOTAL_PER_IP) {
    const retryAfterSec = Math.max(1, Math.ceil((ipEntry.resetAt - now) / 1000));
    res.setHeader('Retry-After', String(retryAfterSec));
    res.status(429).json({
      error: {
        code: 'RATE_LIMITED',
        message: `Too many authentication attempts. Please try again in ${Math.ceil(retryAfterSec / 60)} minutes.`,
      },
    });
    return;
  }

  const failedEntry = authFailedBuckets.get(accountKey);
  if (failedEntry && failedEntry.resetAt > now && failedEntry.count >= AUTH_MAX_FAILED_PER_ACCOUNT) {
    const retryAfterSec = Math.max(1, Math.ceil((failedEntry.resetAt - now) / 1000));
    res.setHeader('Retry-After', String(retryAfterSec));
    res.status(429).json({
      error: {
        code: 'RATE_LIMITED',
        message: `Too many failed attempts. Please try again in ${Math.ceil(retryAfterSec / 60)} minutes.`,
      },
    });
    return;
  }

  if (!ipEntry || ipEntry.resetAt <= now) {
    authIpBuckets.set(ipHash, { count: 1, resetAt: now + AUTH_WINDOW_MS });
  } else {
    ipEntry.count += 1;
  }

  res.on('finish', () => {
    const finishedAt = Date.now();
    if (res.statusCode >= 400 && res.statusCode < 500 && res.statusCode !== 429) {
      const existing = authFailedBuckets.get(accountKey);
      if (!existing || existing.resetAt <= finishedAt) {
        authFailedBuckets.set(accountKey, { count: 1, resetAt: finishedAt + AUTH_WINDOW_MS });
      } else {
        existing.count += 1;
      }
    } else if (res.statusCode >= 200 && res.statusCode < 300) {
      authFailedBuckets.delete(accountKey);
    }
  });

  next();
}

const STREAM_AUTH_WINDOW_MS = 10 * 60 * 1000;
const STREAM_AUTH_MAX_REQUESTS = 20;
const streamAuthBuckets = new Map<string, RateBucket>();

/**
 * Per-user stream authorization rate limiter (max 20 authorizations per 10 minutes per user)
 * to block automated catalog link scraping.
 */
export function streamAuthorizeRateLimiter(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const now = Date.now();
  pruneExpired(streamAuthBuckets, now);

  const key = req.user?.id ? `u:${req.user.id}` : `ip:${hashIpAddress(getClientIp(req))}`;
  const entry = streamAuthBuckets.get(key);

  if (entry && entry.resetAt > now && entry.count >= STREAM_AUTH_MAX_REQUESTS) {
    const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
    res.setHeader('Retry-After', String(retryAfterSec));
    res.status(429).json({
      error: {
        code: 'STREAM_RATE_LIMITED',
        message: 'Too many playback authorization requests. Please wait a moment before trying again.',
      },
    });
    return;
  }

  if (!entry || entry.resetAt <= now) {
    streamAuthBuckets.set(key, { count: 1, resetAt: now + STREAM_AUTH_WINDOW_MS });
  } else {
    entry.count += 1;
  }

  next();
}
