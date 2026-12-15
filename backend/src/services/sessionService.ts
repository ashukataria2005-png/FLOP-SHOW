import crypto from 'crypto';
import { Request } from 'express';
import { getAdapter } from '../db/adapter.js';
import { config } from '../config/env.js';
import { getClientIp, hashIpAddress } from '../middlewares/rateLimitMiddleware.js';
import { writeInternalErrorLog } from './errorLogService.js';

export interface SessionCreationResult {
  sessionId: string;
  refreshToken: string;
  sessionVersion: number;
  expiresAt: string;
}

export interface SessionRotationResult extends SessionCreationResult {
  userId: string;
}

function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function getDeviceInfoFromReq(req?: Request): string {
  if (!req) return 'unknown';
  const ua = String(req.headers['user-agent'] || '').slice(0, 180);
  const platform = String(req.headers['x-client-platform'] || '').slice(0, 32);
  return platform ? `[${platform}] ${ua}`.slice(0, 220) : ua || 'unknown';
}

export const sessionService = {
  async getUserSessionVersion(userId: string): Promise<{ sessionVersion: number; status: string } | null> {
    const db = getAdapter();
    try {
      const { rows } = await db.query(
        `SELECT COALESCE(session_version, 1) AS session_version, status FROM users WHERE id = ? LIMIT 1;`,
        [userId]
      );
      if (!rows[0]) return null;
      const row = rows[0] as { session_version?: number; status?: string };
      return {
        sessionVersion: Number(row.session_version) || 1,
        status: String(row.status || 'ACTIVE'),
      };
    } catch {
      const { rows } = await db.query(`SELECT status FROM users WHERE id = ? LIMIT 1;`, [userId]);
      if (!rows[0]) return null;
      return { sessionVersion: 1, status: String((rows[0] as { status?: string }).status || 'ACTIVE') };
    }
  },

  async createSession(
    userId: string,
    req?: Request
  ): Promise<SessionCreationResult> {
    const db = getAdapter();
    const sessionId = `sess-${crypto.randomUUID()}`;
    const rawRefreshToken = crypto.randomBytes(48).toString('hex');
    const tokenHash = hashToken(rawRefreshToken);
    const now = new Date();
    const expiresAt = new Date(
      now.getTime() + config.refreshTokenTtlDays * 24 * 60 * 60 * 1000
    ).toISOString();
    const nowIso = now.toISOString();
    const ipHash = req ? hashIpAddress(getClientIp(req)) : null;
    const deviceInfo = getDeviceInfoFromReq(req);

    const versionInfo = await this.getUserSessionVersion(userId);
    const sessionVersion = versionInfo?.sessionVersion ?? 1;

    try {
      await db.run(
        `INSERT INTO user_sessions (id, user_id, token_hash, device_info, ip_hash, last_active_at, expires_at, revoked_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?);`,
        [sessionId, userId, tokenHash, deviceInfo, ipHash, nowIso, expiresAt, nowIso]
      );
    } catch (err) {
      console.warn('[sessionService] Could not persist user_sessions row:', (err as Error)?.message || err);
    }

    return {
      sessionId,
      refreshToken: rawRefreshToken,
      sessionVersion,
      expiresAt,
    };
  },

  async rotateSession(
    rawRefreshToken: string,
    req?: Request
  ): Promise<SessionRotationResult> {
    const cleanToken = (rawRefreshToken || '').trim();
    if (!cleanToken || cleanToken.length < 32) {
      const err = new Error('Invalid refresh token.') as Error & { statusCode?: number; code?: string };
      err.statusCode = 401;
      err.code = 'INVALID_REFRESH_TOKEN';
      throw err;
    }

    const db = getAdapter();
    const tokenHash = hashToken(cleanToken);
    const { rows } = await db.query(
      `SELECT id, user_id, expires_at, revoked_at FROM user_sessions WHERE token_hash = ? LIMIT 1;`,
      [tokenHash]
    );

    const existing = rows[0] as
      | { id: string; user_id: string; expires_at: string; revoked_at: string | null }
      | undefined;

    if (!existing) {
      const err = new Error('Invalid or expired session. Please sign in again.') as Error & {
        statusCode?: number;
        code?: string;
      };
      err.statusCode = 401;
      err.code = 'INVALID_REFRESH_TOKEN';
      throw err;
    }

    // Replay detection: a previously rotated/revoked refresh token was presented again
    if (existing.revoked_at !== null) {
      await this.revokeAllUserSessions(existing.user_id, 'refresh_token_replay');
      writeInternalErrorLog({
        source: 'server',
        context: 'RefreshTokenReplayDetected',
        message: `Revoked refresh token replayed for user ${existing.user_id}; all sessions invalidated.`,
        meta: {
          userId: existing.user_id,
          sessionId: existing.id,
          ipHash: req ? hashIpAddress(getClientIp(req)) : null,
        },
      });
      const err = new Error('Session security alert detected. Signed out from all devices. Please sign in again.') as Error & {
        statusCode?: number;
        code?: string;
      };
      err.statusCode = 401;
      err.code = 'TOKEN_REUSE_DETECTED';
      throw err;
    }

    const nowIso = new Date().toISOString();
    if (new Date(existing.expires_at).getTime() <= Date.now()) {
      await db.run(
        `UPDATE user_sessions SET revoked_at = ?, last_active_at = ? WHERE id = ? AND revoked_at IS NULL;`,
        [nowIso, nowIso, existing.id]
      );
      const err = new Error('Refresh session expired. Please sign in again.') as Error & {
        statusCode?: number;
        code?: string;
      };
      err.statusCode = 401;
      err.code = 'SESSION_EXPIRED';
      throw err;
    }

    // Atomically revoke the used refresh token before issuing its successor
    await db.run(
      `UPDATE user_sessions SET revoked_at = ?, last_active_at = ? WHERE id = ? AND revoked_at IS NULL;`,
      [nowIso, nowIso, existing.id]
    );

    const created = await this.createSession(existing.user_id, req);
    return {
      ...created,
      userId: existing.user_id,
    };
  },

  async revokeSessionByToken(rawRefreshToken: string): Promise<void> {
    const cleanToken = (rawRefreshToken || '').trim();
    if (!cleanToken) return;
    const db = getAdapter();
    const nowIso = new Date().toISOString();
    try {
      await db.run(
        `UPDATE user_sessions SET revoked_at = ?, last_active_at = ? WHERE token_hash = ? AND revoked_at IS NULL;`,
        [nowIso, nowIso, hashToken(cleanToken)]
      );
    } catch {
      // Ignore if session already purged
    }
  },

  async revokeAllUserSessions(userId: string, _reason = 'logout_all'): Promise<void> {
    const db = getAdapter();
    const nowIso = new Date().toISOString();
    try {
      await db.run(
        `UPDATE user_sessions SET revoked_at = ?, last_active_at = ? WHERE user_id = ? AND revoked_at IS NULL;`,
        [nowIso, nowIso, userId]
      );
    } catch {
      // Ignore if user_sessions not yet present
    }
    try {
      await db.run(
        `UPDATE users SET session_version = COALESCE(session_version, 1) + 1, updated_at = ? WHERE id = ?;`,
        [nowIso, userId]
      );
    } catch {
      // Ignore if column absent prior to migration
    }
  },

  async isAccessTokenSessionActive(
    userId: string,
    tokenSessionVersion?: number,
    sessionId?: string
  ): Promise<boolean> {
    const info = await this.getUserSessionVersion(userId);
    if (!info) return false;
    if (
      typeof tokenSessionVersion === 'number' &&
      Number.isFinite(tokenSessionVersion) &&
      info.sessionVersion > tokenSessionVersion
    ) {
      return false;
    }
    if (sessionId) {
      try {
        const db = getAdapter();
        const { rows } = await db.query(
          `SELECT revoked_at, expires_at FROM user_sessions WHERE id = ? AND user_id = ? LIMIT 1;`,
          [sessionId, userId]
        );
        const row = rows[0] as { revoked_at: string | null; expires_at: string } | undefined;
        if (row) {
          if (row.revoked_at !== null) return false;
          if (new Date(row.expires_at).getTime() <= Date.now()) return false;
        }
      } catch {
        // Non-blocking fallback
      }
    }
    return true;
  },
};
