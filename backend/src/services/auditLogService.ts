import crypto from 'crypto';
import { Request } from 'express';
import { getAdapter } from '../db/adapter.js';
import { getClientIp, hashIpAddress } from '../middlewares/rateLimitMiddleware.js';

const SENSITIVE_DETAIL_KEYS = new Set([
  'password',
  'newpassword',
  'adminpassword',
  'passwordhash',
  'bottoken',
  'token',
  'refreshtoken',
  'secret',
  'jwtsecret',
]);

function redactDetails(obj: unknown, depth = 0): unknown {
  if (depth > 5 || obj === null || obj === undefined) return obj;
  if (typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) {
    return obj.slice(0, 25).map((item) => redactDetails(item, depth + 1));
  }
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (SENSITIVE_DETAIL_KEYS.has(k.toLowerCase())) {
      clean[k] = '[REDACTED]';
    } else {
      clean[k] = redactDetails(v, depth + 1);
    }
  }
  return clean;
}

export interface AdminAuditEntry {
  id: string;
  admin_id: string;
  action: string;
  target_type: string | null;
  target_id: string | null;
  details_json: string | null;
  ip_hash: string | null;
  created_at: string;
}

export async function recordAdminAuditLog(params: {
  adminId: string;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  details?: unknown;
  req?: Request;
}): Promise<void> {
  try {
    const db = getAdapter();
    const id = `audit-${crypto.randomUUID()}`;
    const ipHash = params.req ? hashIpAddress(getClientIp(params.req)) : null;
    const detailsJson =
      params.details !== undefined
        ? JSON.stringify(redactDetails(params.details)).slice(0, 4000)
        : null;

    await db.run(
      `INSERT INTO admin_audit_logs (id, admin_id, action, target_type, target_id, details_json, ip_hash, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        id,
        params.adminId || 'unknown',
        String(params.action || 'ADMIN_ACTION').slice(0, 120),
        params.targetType ? String(params.targetType).slice(0, 64) : null,
        params.targetId ? String(params.targetId).slice(0, 120) : null,
        detailsJson,
        ipHash,
        new Date().toISOString(),
      ]
    );
  } catch (err) {
    console.warn('[AuditLog] Failed to persist admin audit entry:', (err as Error)?.message || err);
  }
}

export async function listAdminAuditLogs(limit = 100): Promise<AdminAuditEntry[]> {
  const safeLimit = Math.min(500, Math.max(1, Math.trunc(Number(limit) || 100)));
  const db = getAdapter();
  const { rows } = await db.query(
    `SELECT id, admin_id, action, target_type, target_id, details_json, ip_hash, created_at
     FROM admin_audit_logs
     ORDER BY created_at DESC
     LIMIT ?;`,
    [safeLimit]
  );
  return rows as AdminAuditEntry[];
}
