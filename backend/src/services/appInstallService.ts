import crypto from 'crypto';
import { Request } from 'express';
import { getAdapter } from '../db/adapter.js';
import { getClientIp } from '../middlewares/rateLimitMiddleware.js';
import { watchPassRepository } from '../repositories/watchPassRepository.js';

export type DownloadSource = 'popup' | 'direct';
export type InstallRewardStatus = 'granted' | 'blocked_ip_limit';

const MAX_REWARDS_PER_IP = 2;

let ensureTablesPromise: Promise<void> | null = null;

async function ensureAppInstallTables(): Promise<void> {
  if (!ensureTablesPromise) {
    ensureTablesPromise = (async () => {
      const db = getAdapter();
      await db.exec(`
        CREATE TABLE IF NOT EXISTS app_download_events (
          id TEXT PRIMARY KEY,
          source TEXT NOT NULL DEFAULT 'direct',
          user_id TEXT DEFAULT NULL,
          ip_address TEXT NOT NULL,
          user_agent TEXT DEFAULT '',
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_app_download_events_created ON app_download_events(created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_app_download_events_source_ip ON app_download_events(source, ip_address);

        CREATE TABLE IF NOT EXISTS app_install_rewards (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          ip_address TEXT NOT NULL,
          pass_type TEXT NOT NULL DEFAULT 'PASS_24H',
          granted_at TEXT NOT NULL,
          expires_at TEXT DEFAULT NULL,
          status TEXT NOT NULL DEFAULT 'granted'
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_app_install_rewards_user ON app_install_rewards(user_id);
        CREATE INDEX IF NOT EXISTS idx_app_install_rewards_ip_status ON app_install_rewards(ip_address, status);
      `);
    })().catch((err) => {
      ensureTablesPromise = null;
      throw err;
    });
  }
  return ensureTablesPromise;
}

export function normalizeRequestIp(req: Request): string {
  const raw = getClientIp(req);
  const clean = String(raw || '')
    .replace(/^::ffff:/i, '')
    .trim();
  return clean || 'unknown';
}

export function isAndroidApkRequest(req: Request): boolean {
  const p1 = String(req.headers['x-flopshow-platform'] || '').trim().toLowerCase();
  const p2 = String(req.headers['x-client-platform'] || '').trim().toLowerCase();
  const pBody = String((req.body as Record<string, unknown> | undefined)?.platform || '').trim().toLowerCase();
  const ua = String(req.headers['user-agent'] || '');

  return (
    p1 === 'android-apk' ||
    p2 === 'android-apk' ||
    pBody === 'android-apk' ||
    /MyStakeIndia-Android/i.test(ua) ||
    /;\s*wv\)/i.test(ua)
  );
}

export interface ApkInstallRewardOutcome {
  granted: boolean;
  status?: InstallRewardStatus | 'already_evaluated' | 'skipped_admin' | 'skipped_web';
  expiresAt?: string | null;
  message?: string;
}

export const appInstallService = {
  async trackDownload(params: {
    source: DownloadSource;
    userId?: string | null;
    ipAddress: string;
    userAgent?: string;
  }): Promise<{ id: string }> {
    await ensureAppInstallTables();
    const db = getAdapter();
    const id = `dl_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const safeSource: DownloadSource = params.source === 'popup' ? 'popup' : 'direct';
    const cleanIp = (params.ipAddress || 'unknown').slice(0, 120);
    const cleanUa = String(params.userAgent || '').slice(0, 320);
    const now = new Date().toISOString();

    await db.run(
      `INSERT INTO app_download_events (id, source, user_id, ip_address, user_agent, created_at)
       VALUES (?, ?, ?, ?, ?, ?);`,
      [id, safeSource, params.userId || null, cleanIp, cleanUa, now]
    );
    return { id };
  },

  async evaluateAndGrantApkInstallReward(params: {
    req: Request;
    userId: string;
    userRole?: string;
  }): Promise<ApkInstallRewardOutcome> {
    if (!isAndroidApkRequest(params.req)) {
      return { granted: false, status: 'skipped_web' };
    }
    if (String(params.userRole || '').toUpperCase() === 'ADMIN') {
      return { granted: false, status: 'skipped_admin' };
    }

    await ensureAppInstallTables();
    const db = getAdapter();
    const ipAddress = normalizeRequestIp(params.req).slice(0, 120);

    // Check idempotency first so repeat logins never re-evaluate
    const { rows: existingRows } = await db.query(
      `SELECT id, status, expires_at FROM app_install_rewards WHERE user_id = ? LIMIT 1;`,
      [params.userId]
    );
    if (existingRows.length > 0) {
      return { granted: false, status: 'already_evaluated' };
    }

    // Count how many free passes were already granted on this IP
    const { rows: countRows } = await db.query(
      `SELECT COUNT(*) AS cnt FROM app_install_rewards WHERE ip_address = ? AND status = 'granted';`,
      [ipAddress]
    );
    const grantedForIp = Number((countRows?.[0] as { cnt?: unknown } | undefined)?.cnt || 0);
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const rewardId = `apk_rew_${nowMs}_${crypto.randomBytes(4).toString('hex')}`;

    if (grantedForIp >= MAX_REWARDS_PER_IP) {
      await db.run(
        `INSERT INTO app_install_rewards (id, user_id, ip_address, pass_type, granted_at, expires_at, status)
         VALUES (?, ?, ?, 'PASS_24H', ?, NULL, 'blocked_ip_limit')
         ON CONFLICT (user_id) DO NOTHING;`,
        [rewardId, params.userId, ipAddress, nowIso]
      );
      return { granted: false, status: 'blocked_ip_limit' };
    }

    // Determine Watchpass validity (extend any active Watchpass by +24h cleanly)
    const activePass = await watchPassRepository.getUserActivePass(params.userId).catch(() => null);
    let baseTimeMs = nowMs;
    if (activePass?.expires_at) {
      const existingEnd = new Date(activePass.expires_at).getTime();
      if (Number.isFinite(existingEnd) && existingEnd > baseTimeMs) {
        baseTimeMs = existingEnd;
      }
    }
    const expiresAt = new Date(baseTimeMs + 24 * 60 * 60 * 1000).toISOString();

    // Atomic unique claim on user_id prevents double-granting under concurrent logins
    const inserted = await db.run(
      `INSERT INTO app_install_rewards (id, user_id, ip_address, pass_type, granted_at, expires_at, status)
       VALUES (?, ?, ?, 'PASS_24H', ?, ?, 'granted')
       ON CONFLICT (user_id) DO NOTHING;`,
      [rewardId, params.userId, ipAddress, nowIso, expiresAt]
    );

    if (inserted <= 0) {
      return { granted: false, status: 'already_evaluated' };
    }

    const passId = `wpass_apk_${nowMs}_${crypto.randomBytes(4).toString('hex')}`;
    await watchPassRepository.createPass({
      id: passId,
      userId: params.userId,
      contentId: null,
      plan: 'PASS_24H',
      durationDays: 1,
      amountPaid: 0,
      status: 'ACTIVE',
      paymentMethod: 'ADMIN_GRANT',
      paymentReference: `APK_BONUS_${rewardId}`,
      adminId: 'SYSTEM_APK_REWARD',
      adminNote: `Free 24-Hour Watchpass unlocked on Android APK login (IP ${ipAddress})`,
      submittedAt: nowIso,
      activatedAt: nowIso,
      expiresAt,
    });

    return {
      granted: true,
      status: 'granted',
      expiresAt,
      message: '🎉 Welcome to Flopshow App! Free 24-Hour Watchpass activated.',
    };
  },

  async getAdminAnalytics(): Promise<{
    summary: {
      popupDownloads: number;
      directDownloads: number;
      totalPassesGranted: number;
      blockedIpLimit: number;
    };
    events: Array<{
      id: string;
      recordType: 'reward' | 'download';
      userId: string | null;
      userName: string | null;
      userEmail: string | null;
      userPhone: string | null;
      source: 'popup' | 'direct' | 'apk_login';
      ipAddress: string;
      rewardStatus: 'granted' | 'blocked_ip_limit' | 'download_only';
      createdAt: string;
      expiresAt: string | null;
    }>;
  }> {
    await ensureAppInstallTables();
    const db = getAdapter();

    const [dlSummaryRes, rewSummaryRes, rewardsRes, downloadsRes] = await Promise.all([
      db.query(
        `SELECT
           SUM(CASE WHEN source = 'popup' THEN 1 ELSE 0 END) AS popup_downloads,
           SUM(CASE WHEN source = 'direct' THEN 1 ELSE 0 END) AS direct_downloads
         FROM app_download_events;`
      ),
      db.query(
        `SELECT
           SUM(CASE WHEN status = 'granted' THEN 1 ELSE 0 END) AS total_granted,
           SUM(CASE WHEN status = 'blocked_ip_limit' THEN 1 ELSE 0 END) AS blocked_ip
         FROM app_install_rewards;`
      ),
      db.query(
        `SELECT r.id, r.user_id, r.ip_address, r.pass_type, r.granted_at, r.expires_at, r.status,
                u.name AS user_name, u.email AS user_email, u.phone AS user_phone,
                (SELECT d.source FROM app_download_events d
                 WHERE (d.user_id = r.user_id OR d.ip_address = r.ip_address)
                 ORDER BY d.created_at DESC LIMIT 1) AS attributed_source
         FROM app_install_rewards r
         LEFT JOIN users u ON r.user_id = u.id
         ORDER BY r.granted_at DESC
         LIMIT 250;`
      ),
      db.query(
        `SELECT d.id, d.source, d.user_id, d.ip_address, d.created_at,
                u.name AS user_name, u.email AS user_email, u.phone AS user_phone,
                r.status AS user_reward_status, r.expires_at AS user_reward_expires_at
         FROM app_download_events d
         LEFT JOIN users u ON d.user_id = u.id
         LEFT JOIN app_install_rewards r ON d.user_id IS NOT NULL AND d.user_id = r.user_id
         ORDER BY d.created_at DESC
         LIMIT 250;`
      ),
    ]);

    const dlRow = (dlSummaryRes.rows?.[0] || {}) as Record<string, unknown>;
    const rewRow = (rewSummaryRes.rows?.[0] || {}) as Record<string, unknown>;

    const rewardUserIds = new Set<string>();
    const rewardRows = (rewardsRes.rows as any[]).map((r) => {
      if (r.user_id) rewardUserIds.add(String(r.user_id));
      return {
        id: String(r.id),
        recordType: 'reward' as const,
        userId: r.user_id ? String(r.user_id) : null,
        userName: r.user_name ? String(r.user_name) : null,
        userEmail: r.user_email ? String(r.user_email) : null,
        userPhone: r.user_phone ? String(r.user_phone) : null,
        source: (r.attributed_source === 'popup' ? 'popup' : r.attributed_source === 'direct' ? 'direct' : 'apk_login') as
          | 'popup'
          | 'direct'
          | 'apk_login',
        ipAddress: String(r.ip_address || 'unknown'),
        rewardStatus: (r.status === 'blocked_ip_limit' ? 'blocked_ip_limit' : 'granted') as
          | 'granted'
          | 'blocked_ip_limit',
        createdAt: String(r.granted_at || ''),
        expiresAt: r.expires_at ? String(r.expires_at) : null,
      };
    });

    const downloadRows = (downloadsRes.rows as any[]).map((d) => ({
      id: String(d.id),
      recordType: 'download' as const,
      userId: d.user_id ? String(d.user_id) : null,
      userName: d.user_name ? String(d.user_name) : null,
      userEmail: d.user_email ? String(d.user_email) : null,
      userPhone: d.user_phone ? String(d.user_phone) : null,
      source: (d.source === 'popup' ? 'popup' : 'direct') as 'popup' | 'direct',
      ipAddress: String(d.ip_address || 'unknown'),
      rewardStatus: (
        d.user_reward_status === 'granted'
          ? 'granted'
          : d.user_reward_status === 'blocked_ip_limit'
            ? 'blocked_ip_limit'
            : 'download_only'
      ) as 'granted' | 'blocked_ip_limit' | 'download_only',
      createdAt: String(d.created_at || ''),
      expiresAt: d.user_reward_expires_at ? String(d.user_reward_expires_at) : null,
    }));

    const events = [...rewardRows, ...downloadRows].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );

    return {
      summary: {
        popupDownloads: Number(dlRow.popup_downloads || 0),
        directDownloads: Number(dlRow.direct_downloads || 0),
        totalPassesGranted: Number(rewRow.total_granted || 0),
        blockedIpLimit: Number(rewRow.blocked_ip || 0),
      },
      events,
    };
  },
};
