import crypto from 'crypto';
import { config } from '../config/env.js';

export const PLAYBACK_TOKEN_TTL_SECONDS = 60;

export interface PlaybackAuthorizationClaims {
  sub: string;
  cid: string;
  s: number;
  e: number;
  p: string;
  iat: number;
  exp: number;
  jti: string;
}

function toBase64Url(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function fromBase64Url(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  return Buffer.from(padded, 'base64').toString('utf8');
}

function signSegment(encodedPayload: string): string {
  return crypto
    .createHmac('sha256', config.playbackSigningSecret)
    .update(encodedPayload)
    .digest('base64url');
}

export function issuePlaybackToken(params: {
  userId: string;
  contentId: string;
  season?: number;
  episode?: number;
  providerId?: string;
  ttlSeconds?: number;
}): { token: string; expiresAt: string; expiresInSeconds: number } {
  const nowSec = Math.floor(Date.now() / 1000);
  const ttl = Math.max(10, Math.min(300, params.ttlSeconds ?? PLAYBACK_TOKEN_TTL_SECONDS));
  const expSec = nowSec + ttl;

  const claims: PlaybackAuthorizationClaims = {
    sub: params.userId,
    cid: params.contentId,
    s: Math.max(1, Math.trunc(params.season || 1)),
    e: Math.max(1, Math.trunc(params.episode || 1)),
    p: (params.providerId || 'auto').slice(0, 40),
    iat: nowSec,
    exp: expSec,
    jti: crypto.randomBytes(8).toString('hex'),
  };

  const payloadB64 = toBase64Url(JSON.stringify(claims));
  const signature = signSegment(payloadB64);

  return {
    token: `${payloadB64}.${signature}`,
    expiresAt: new Date(expSec * 1000).toISOString(),
    expiresInSeconds: ttl,
  };
}

export function verifyPlaybackToken(
  token: string,
  expected?: { userId?: string; contentId?: string; season?: number; episode?: number }
): PlaybackAuthorizationClaims {
  const parts = String(token || '').trim().split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    const err = new Error('Invalid playback authorization token.') as Error & { statusCode?: number };
    err.statusCode = 401;
    throw err;
  }

  const [payloadB64, providedSig] = parts;
  const expectedSig = signSegment(payloadB64);
  const providedBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (providedBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(providedBuf, expectedBuf)) {
    const err = new Error('Playback authorization signature mismatch.') as Error & { statusCode?: number };
    err.statusCode = 403;
    throw err;
  }

  const claims = JSON.parse(fromBase64Url(payloadB64)) as PlaybackAuthorizationClaims;
  const nowSec = Math.floor(Date.now() / 1000);
  if (!claims || typeof claims.exp !== 'number' || claims.exp < nowSec) {
    const err = new Error('Playback authorization token has expired.') as Error & { statusCode?: number };
    err.statusCode = 401;
    throw err;
  }

  if (expected?.userId && claims.sub !== expected.userId) {
    const err = new Error('Playback token does not belong to this user.') as Error & { statusCode?: number };
    err.statusCode = 403;
    throw err;
  }
  if (expected?.contentId && claims.cid !== expected.contentId) {
    const err = new Error('Playback token is bound to a different title.') as Error & { statusCode?: number };
    err.statusCode = 403;
    throw err;
  }
  if (expected?.season && claims.s !== Math.max(1, Math.trunc(expected.season))) {
    const err = new Error('Playback token season mismatch.') as Error & { statusCode?: number };
    err.statusCode = 403;
    throw err;
  }
  if (expected?.episode && claims.e !== Math.max(1, Math.trunc(expected.episode))) {
    const err = new Error('Playback token episode mismatch.') as Error & { statusCode?: number };
    err.statusCode = 403;
    throw err;
  }

  return claims;
}
