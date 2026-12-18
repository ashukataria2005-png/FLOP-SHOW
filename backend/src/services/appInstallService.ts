import crypto from 'crypto';
import { Request } from 'express';
import { getAdapter } from '../db/adapter.js';
import { getClientIp } from '../middlewares/rateLimitMiddleware.js';
import { userRepository } from '../repositories/userRepository.js';
import { WatchPassPlan, watchPassRepository } from '../repositories/watchPassRepository.js';

export type SocialRewardPlatform = 'instagram' | 'youtube' | 'telegram' | 'facebook';
export type RewardSourceKey = 'app_login' | SocialRewardPlatform;
export type InstallRewardStatus = 'granted' | 'blocked_ip_limit' | 'revoked';

export interface RewardRuleItem {
  enabled: boolean;
  passType: WatchPassPlan;
  actionUrl?: string;
}

export interface RewardRulesConfig {
  maxPerIp: number;
  app_login: { enabled: boolean; passType: WatchPassPlan };
  instagram: RewardRuleItem;
  youtube: RewardRuleItem;
  telegram: RewardRuleItem;
  facebook: RewardRuleItem;
}

const REWARD_RULES_SETTING_KEY = 'reward_rules_config';

const DEFAULT_REWARD_RULES: RewardRulesConfig = {
  maxPerIp: 2,
  app_login: { enabled: true, passType: 'PASS_24H' },
  instagram: { enabled: true, passType: 'PASS_24H', actionUrl: '' },
  youtube: { enabled: true, passType: 'PASS_24H', actionUrl: '' },
  telegram: { enabled: true, passType: 'PASS_24H', actionUrl: '' },
  facebook: { enabled: true, passType: 'PASS_24H', actionUrl: '' },
};

const VALID_PASS_PLANS = new Set<WatchPassPlan>([
  'PASS_24H',
  'PASS_3D',
  'PASS_7D',
  'PASS_15D',
  'PASS_30D',
]);

const PASS_DURATION_DAYS: Record<WatchPassPlan, number> = {
  PASS_24H: 1,
  PASS_3D: 3,
  PASS_7D: 7,
  PASS_15D: 15,
  PASS_30D: 30,
};

const SOCIAL_PLATFORM_LABELS: Record<SocialRewardPlatform, string> = {
  instagram: 'Instagram Follow',
  youtube: 'YouTube Subscribe',
  telegram: 'Telegram Join',
  facebook: 'Facebook Follow',
};

let ensureTablesPromise: Promise<void> | null = null;

async function ensureRewardsTables(): Promise<void> {
  if (!ensureTablesPromise) {
    ensureTablesPromise = (async () => {
      const db = getAdapter();
      await db.exec(`
        CREATE TABLE IF NOT EXISTS app_download_events (
          id TEXT PRIMARY KEY,
          source TEXT NOT NULL DEFAULT 'unified',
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

        CREATE TABLE IF NOT EXISTS social_reward_claims (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          platform TEXT NOT NULL,
          handle_or_id TEXT NOT NULL,
          normalized_handle TEXT NOT NULL,
          pass_type TEXT NOT NULL DEFAULT 'PASS_24H',
          ip_address TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'granted',
          claimed_at TEXT NOT NULL,
          expires_at TEXT DEFAULT NULL
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_social_reward_claims_platform_handle
          ON social_reward_claims(platform, normalized_handle);
        CREATE INDEX IF NOT EXISTS idx_social_reward_claims_user_platform
          ON social_reward_claims(user_id, platform);
      `);
    })().catch((err) => {
      ensureTablesPromise = null;
      throw err;
    });
  }
  return ensureTablesPromise;
}

function coercePassPlan(raw: unknown, fallback: WatchPassPlan = 'PASS_24H'): WatchPassPlan {
  const clean = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  return VALID_PASS_PLANS.has(clean as WatchPassPlan) ? (clean as WatchPassPlan) : fallback;
}

function normalizeActionUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed.slice(0, 400);
  return `https://${trimmed}`.slice(0, 400);
}

function normalizeRewardRules(raw: unknown): RewardRulesConfig {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, any>) : {};
  const maxPerIpNum = Number(obj.maxPerIp);
  const maxPerIp =
    Number.isFinite(maxPerIpNum) && maxPerIpNum >= 1
      ? Math.min(20, Math.floor(maxPerIpNum))
      : DEFAULT_REWARD_RULES.maxPerIp;

  const parseSocialRule = (key: SocialRewardPlatform): RewardRuleItem => {
    const src = obj[key] && typeof obj[key] === 'object' ? obj[key] : {};
    return {
      enabled: typeof src.enabled === 'boolean' ? src.enabled : true,
      passType: coercePassPlan(src.passType, 'PASS_24H'),
      actionUrl: normalizeActionUrl(src.actionUrl),
    };
  };

  const appLoginRaw = obj.app_login && typeof obj.app_login === 'object' ? obj.app_login : {};

  return {
    maxPerIp,
    app_login: {
      enabled: typeof appLoginRaw.enabled === 'boolean' ? appLoginRaw.enabled : true,
      passType: coercePassPlan(appLoginRaw.passType, 'PASS_24H'),
    },
    instagram: parseSocialRule('instagram'),
    youtube: parseSocialRule('youtube'),
    telegram: parseSocialRule('telegram'),
    facebook: parseSocialRule('facebook'),
  };
}

export function normalizeSocialHandle(platform: SocialRewardPlatform, raw: string): string {
  let clean = String(raw || '').trim();
  // Strip common URL prefixes cleanly so "@ashu_123" and "https://instagram.com/ashu_123/" normalize identically
  clean = clean
    .replace(/^https?:\/\/(www\.)?(instagram\.com|instagr\.am|youtube\.com|youtu\.be|t\.me|telegram\.me|facebook\.com|fb\.com)\//i, '')
    .replace(/^@+/, '')
    .split('?')[0]
    .split('#')[0]
    .replace(/\/+$/, '')
    .trim()
    .toLowerCase();

  if (platform === 'youtube' && clean.startsWith('@')) {
    clean = clean.slice(1);
  }
  return clean;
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

async function grantWatchPassDuration(params: {
  userId: string;
  plan: WatchPassPlan;
  paymentReference: string;
  adminId: string;
  adminNote: string;
}): Promise<{ passId: string; expiresAt: string }> {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const durationDays = PASS_DURATION_DAYS[params.plan] || 1;
  const durationMs = durationDays * 24 * 60 * 60 * 1000;

  const activePass = await watchPassRepository.getUserActivePass(params.userId).catch(() => null);
  let baseTimeMs = nowMs;
  if (activePass?.expires_at) {
    const existingEnd = new Date(activePass.expires_at).getTime();
    if (Number.isFinite(existingEnd) && existingEnd > baseTimeMs) {
      baseTimeMs = existingEnd;
    }
  }
  const expiresAt = new Date(baseTimeMs + durationMs).toISOString();
  const passId = `wpass_rew_${nowMs}_${crypto.randomBytes(4).toString('hex')}`;

  await watchPassRepository.createPass({
    id: passId,
    userId: params.userId,
    contentId: null,
    plan: params.plan,
    durationDays,
    amountPaid: 0,
    status: 'ACTIVE',
    paymentMethod: 'ADMIN_GRANT',
    paymentReference: params.paymentReference,
    adminId: params.adminId,
    adminNote: params.adminNote,
    submittedAt: nowIso,
    activatedAt: nowIso,
    expiresAt,
  });

  return { passId, expiresAt };
}

export interface ApkInstallRewardOutcome {
  granted: boolean;
  newlyGranted?: boolean;
  passType?: WatchPassPlan;
  status?: InstallRewardStatus | 'already_evaluated' | 'skipped_admin' | 'skipped_web' | 'disabled';
  expiresAt?: string | null;
  message?: string;
}

export const appInstallService = {
  async getRewardRules(): Promise<RewardRulesConfig> {
    try {
      const db = getAdapter();
      const { rows } = await db.query(
        `SELECT value FROM app_settings WHERE key = ? LIMIT 1;`,
        [REWARD_RULES_SETTING_KEY]
      );
      const rawVal = (rows?.[0] as { value?: string } | undefined)?.value;
      if (rawVal) {
        return normalizeRewardRules(JSON.parse(rawVal));
      }
    } catch {
      // Fallback cleanly to defaults
    }
    return { ...DEFAULT_REWARD_RULES };
  },

  async saveRewardRules(input: unknown): Promise<RewardRulesConfig> {
    const normalized = normalizeRewardRules(input);
    const db = getAdapter();
    await db.run(
      `INSERT INTO app_settings (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
      [REWARD_RULES_SETTING_KEY, JSON.stringify(normalized), new Date().toISOString()]
    );
    return normalized;
  },

  async trackDownload(params: {
    source?: string;
    userId?: string | null;
    ipAddress: string;
    userAgent?: string;
  }): Promise<{ id: string }> {
    await ensureRewardsTables();
    const db = getAdapter();
    const id = `dl_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const cleanIp = (params.ipAddress || 'unknown').slice(0, 120);
    const cleanUa = String(params.userAgent || '').slice(0, 320);
    const now = new Date().toISOString();

    // Unified download telemetry only — clicking download NEVER grants any reward
    await db.run(
      `INSERT INTO app_download_events (id, source, user_id, ip_address, user_agent, created_at)
       VALUES (?, ?, ?, ?, ?, ?);`,
      [id, 'unified', params.userId || null, cleanIp, cleanUa, now]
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

    const rules = await this.getRewardRules();
    if (!rules.app_login.enabled) {
      return { granted: false, status: 'disabled' };
    }

    await ensureRewardsTables();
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
    const targetPlan = rules.app_login.passType || 'PASS_24H';

    if (grantedForIp >= rules.maxPerIp) {
      await db.run(
        `INSERT INTO app_install_rewards (id, user_id, ip_address, pass_type, granted_at, expires_at, status)
         VALUES (?, ?, ?, ?, ?, NULL, 'blocked_ip_limit')
         ON CONFLICT (user_id) DO NOTHING;`,
        [rewardId, params.userId, ipAddress, targetPlan, nowIso]
      );
      return { granted: false, status: 'blocked_ip_limit' };
    }

    const durationDays = PASS_DURATION_DAYS[targetPlan] || 1;
    const activePass = await watchPassRepository.getUserActivePass(params.userId).catch(() => null);
    let baseTimeMs = nowMs;
    if (activePass?.expires_at) {
      const existingEnd = new Date(activePass.expires_at).getTime();
      if (Number.isFinite(existingEnd) && existingEnd > baseTimeMs) {
        baseTimeMs = existingEnd;
      }
    }
    const expiresAt = new Date(baseTimeMs + durationDays * 24 * 60 * 60 * 1000).toISOString();

    const inserted = await db.run(
      `INSERT INTO app_install_rewards (id, user_id, ip_address, pass_type, granted_at, expires_at, status)
       VALUES (?, ?, ?, ?, ?, ?, 'granted')
       ON CONFLICT (user_id) DO NOTHING;`,
      [rewardId, params.userId, ipAddress, targetPlan, nowIso, expiresAt]
    );

    if (inserted <= 0) {
      return { granted: false, status: 'already_evaluated' };
    }

    const passId = `wpass_apk_${nowMs}_${crypto.randomBytes(4).toString('hex')}`;
    await watchPassRepository.createPass({
      id: passId,
      userId: params.userId,
      contentId: null,
      plan: targetPlan,
      durationDays,
      amountPaid: 0,
      status: 'ACTIVE',
      paymentMethod: 'ADMIN_GRANT',
      paymentReference: `APK_BONUS_${rewardId}`,
      adminId: 'SYSTEM_APK_REWARD',
      adminNote: `Free Watchpass (${targetPlan}) unlocked on Android APK login (IP ${ipAddress})`,
      submittedAt: nowIso,
      activatedAt: nowIso,
      expiresAt,
    });

    return {
      granted: true,
      newlyGranted: true,
      passType: targetPlan,
      status: 'granted',
      expiresAt,
      message: 'Your free 24hr watch pass has been activated!',
    };
  },

  async getSocialRewardStatus(userId?: string | null): Promise<{
    rules: RewardRulesConfig;
    platforms: Array<{
      platform: SocialRewardPlatform;
      label: string;
      enabled: boolean;
      passType: WatchPassPlan;
      actionUrl: string;
      claimed: boolean;
      claimStatus: string | null;
      handleOrId: string | null;
      claimedAt: string | null;
      expiresAt: string | null;
    }>;
  }> {
    await ensureRewardsTables();
    const db = getAdapter();
    const [rules, socialRowRes, claimsRes] = await Promise.all([
      this.getRewardRules(),
      db.query(`SELECT value FROM app_settings WHERE key = 'social_links_json' LIMIT 1;`).catch(() => ({ rows: [] })),
      userId
        ? db.query(
            `SELECT platform, handle_or_id, pass_type, status, claimed_at, expires_at
             FROM social_reward_claims WHERE user_id = ?;`,
            [userId]
          )
        : Promise.resolve({ rows: [] }),
    ]);

    let siteSocials: Record<string, string> = {};
    try {
      const rawJson = (socialRowRes.rows?.[0] as { value?: string } | undefined)?.value;
      if (rawJson) {
        siteSocials = JSON.parse(rawJson) || {};
      }
    } catch {
      siteSocials = {};
    }

    const claimsByPlatform = new Map<string, any>();
    for (const row of claimsRes.rows as any[]) {
      claimsByPlatform.set(String(row.platform), row);
    }

    const list: SocialRewardPlatform[] = ['instagram', 'youtube', 'telegram', 'facebook'];
    const platforms = list.map((plat) => {
      const cfg = rules[plat];
      const claim = claimsByPlatform.get(plat);
      const fallbackUrl = normalizeActionUrl(siteSocials[plat] || '');
      return {
        platform: plat,
        label: SOCIAL_PLATFORM_LABELS[plat],
        enabled: cfg.enabled,
        passType: cfg.passType,
        actionUrl: cfg.actionUrl || fallbackUrl,
        claimed: Boolean(claim),
        claimStatus: claim ? String(claim.status) : null,
        handleOrId: claim ? String(claim.handle_or_id) : null,
        claimedAt: claim ? String(claim.claimed_at) : null,
        expiresAt: claim?.expires_at ? String(claim.expires_at) : null,
      };
    });

    return { rules, platforms };
  },

  async claimSocialReward(params: {
    req: Request;
    userId: string;
    platform: SocialRewardPlatform;
    handleOrId: string;
  }): Promise<{
    granted: boolean;
    passType: WatchPassPlan;
    expiresAt: string;
    message: string;
  }> {
    const allowedPlatforms: SocialRewardPlatform[] = ['instagram', 'youtube', 'telegram', 'facebook'];
    if (!allowedPlatforms.includes(params.platform)) {
      const err = new Error('Invalid social reward platform.');
      (err as any).statusCode = 400;
      throw err;
    }

    const rules = await this.getRewardRules();
    const rule = rules[params.platform];
    if (!rule.enabled) {
      const err = new Error(`${SOCIAL_PLATFORM_LABELS[params.platform]} reward is currently disabled.`);
      (err as any).statusCode = 403;
      throw err;
    }

    const rawHandle = String(params.handleOrId || '').trim();
    const normalizedHandle = normalizeSocialHandle(params.platform, rawHandle);
    if (!normalizedHandle || normalizedHandle.length < 2) {
      const err = new Error('Please enter a valid username, handle, or ID (at least 2 characters).');
      (err as any).statusCode = 400;
      throw err;
    }

    await ensureRewardsTables();
    const db = getAdapter();

    // Permanent anti-abuse check: block if handle OR user was EVER recorded (even if unfollowed/revoked)
    const { rows: existingRows } = await db.query(
      `SELECT id, user_id, normalized_handle, status
       FROM social_reward_claims
       WHERE platform = ? AND (normalized_handle = ? OR user_id = ?)
       LIMIT 1;`,
      [params.platform, normalizedHandle, params.userId]
    );

    if (existingRows.length > 0) {
      const existing = existingRows[0] as { user_id: string; normalized_handle: string };
      const msg =
        existing.normalized_handle === normalizedHandle
          ? `The handle "${rawHandle}" has already been used to claim the ${SOCIAL_PLATFORM_LABELS[params.platform]} reward.`
          : `You have already claimed the ${SOCIAL_PLATFORM_LABELS[params.platform]} reward on this account.`;
      const err = new Error(msg);
      (err as any).statusCode = 409;
      throw err;
    }

    const ipAddress = normalizeRequestIp(params.req).slice(0, 120);
    const nowIso = new Date().toISOString();
    const claimId = `soc_rew_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const targetPlan = rule.passType || 'PASS_24H';

    const { expiresAt } = await grantWatchPassDuration({
      userId: params.userId,
      plan: targetPlan,
      paymentReference: `SOCIAL_BONUS_${params.platform.toUpperCase()}_${claimId}`,
      adminId: 'SYSTEM_SOCIAL_REWARD',
      adminNote: `${SOCIAL_PLATFORM_LABELS[params.platform]} reward claimed by @${normalizedHandle} (IP ${ipAddress})`,
    });

    await db.run(
      `INSERT INTO social_reward_claims
         (id, user_id, platform, handle_or_id, normalized_handle, pass_type, ip_address, status, claimed_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'granted', ?, ?);`,
      [claimId, params.userId, params.platform, rawHandle.slice(0, 120), normalizedHandle, targetPlan, ipAddress, nowIso, expiresAt]
    );

    return {
      granted: true,
      passType: targetPlan,
      expiresAt,
      message: `${SOCIAL_PLATFORM_LABELS[params.platform]} verified! Free Watchpass (${targetPlan}) activated.`,
    };
  },

  async adminManualGrantReward(params: {
    userIdentifier: string;
    passType?: WatchPassPlan;
    adminId: string;
    note?: string;
  }): Promise<{ passId: string; userId: string; userEmail: string; passType: WatchPassPlan; expiresAt: string }> {
    await ensureRewardsTables();
    const identifier = String(params.userIdentifier || '').trim();
    if (!identifier) {
      const err = new Error('User ID, email, or mobile number is required.');
      (err as any).statusCode = 400;
      throw err;
    }

    const user =
      (await userRepository.findById(identifier)) ||
      (await userRepository.findByEmailOrPhone(identifier));

    if (!user) {
      const err = new Error(`User not found for "${identifier}".`);
      (err as any).statusCode = 404;
      throw err;
    }

    const plan = coercePassPlan(params.passType, 'PASS_24H');
    const cleanNote = String(params.note || '').trim() || `Manual Admin Watchpass grant (${plan})`;
    const { passId, expiresAt } = await grantWatchPassDuration({
      userId: user.id,
      plan,
      paymentReference: `ADMIN_REWARD_GRANT_${Date.now()}`,
      adminId: params.adminId,
      adminNote: cleanNote,
    });

    return {
      passId,
      userId: user.id,
      userEmail: user.email,
      passType: plan,
      expiresAt,
    };
  },

  async adminRevokeReward(params: {
    recordType?: 'app_install' | 'social_claim';
    recordId?: string;
    userId: string;
    adminId: string;
  }): Promise<{ revokedPassesCount: number }> {
    await ensureRewardsTables();
    const db = getAdapter();
    const nowIso = new Date().toISOString();

    if (params.recordType === 'app_install' && params.recordId) {
      await db.run(
        `UPDATE app_install_rewards SET status = 'revoked', expires_at = ? WHERE id = ?;`,
        [nowIso, params.recordId]
      );
    } else if (params.recordType === 'social_claim' && params.recordId) {
      // NEVER delete social_reward_claims row so unfollow/re-follow abuse stays blocked permanently
      await db.run(
        `UPDATE social_reward_claims SET status = 'revoked', expires_at = ? WHERE id = ?;`,
        [nowIso, params.recordId]
      );
    }

    const res = await db.query(
      `UPDATE watch_passes
       SET status = 'EXPIRED', expires_at = ?, admin_note = COALESCE(admin_note, '') || ' [Revoked by Admin]', updated_at = ?
       WHERE user_id = ? AND status = 'ACTIVE';`,
      [nowIso, nowIso, params.userId]
    );

    return { revokedPassesCount: res.rowCount || 0 };
  },

  async getAdminAnalytics(): Promise<{
    summary: {
      totalDownloads: number;
      apkPassesGranted: number;
      socialPassesGranted: number;
      blockedIpLimit: number;
    };
    rules: RewardRulesConfig;
    events: Array<{
      id: string;
      recordType: 'app_install' | 'social_claim' | 'download';
      userId: string | null;
      userName: string | null;
      userEmail: string | null;
      userPhone: string | null;
      platform: string;
      handleOrId: string | null;
      passType: string | null;
      ipAddress: string;
      rewardStatus: 'granted' | 'blocked_ip_limit' | 'revoked' | 'download_only';
      hasActivePass: boolean;
      createdAt: string;
      expiresAt: string | null;
    }>;
  }> {
    await ensureRewardsTables();
    const db = getAdapter();
    const nowIso = new Date().toISOString();
    const rules = await this.getRewardRules();

    const [dlSummaryRes, rewSummaryRes, socialSummaryRes, apkRewardsRes, socialClaimsRes, downloadsRes] =
      await Promise.all([
        db.query(`SELECT COUNT(*) AS total_downloads FROM app_download_events;`),
        db.query(
          `SELECT
             SUM(CASE WHEN status = 'granted' THEN 1 ELSE 0 END) AS total_granted,
             SUM(CASE WHEN status = 'blocked_ip_limit' THEN 1 ELSE 0 END) AS blocked_ip
           FROM app_install_rewards;`
        ),
        db.query(
          `SELECT SUM(CASE WHEN status = 'granted' THEN 1 ELSE 0 END) AS total_social_granted
           FROM social_reward_claims;`
        ),
        db.query(
          `SELECT r.id, r.user_id, r.ip_address, r.pass_type, r.granted_at, r.expires_at, r.status,
                  u.name AS user_name, u.email AS user_email, u.phone AS user_phone,
                  EXISTS(
                    SELECT 1 FROM watch_passes wp
                    WHERE wp.user_id = r.user_id AND wp.status = 'ACTIVE' AND (wp.expires_at IS NULL OR wp.expires_at > ?)
                  ) AS has_active_pass
           FROM app_install_rewards r
           LEFT JOIN users u ON r.user_id = u.id
           ORDER BY r.granted_at DESC
           LIMIT 250;`,
          [nowIso]
        ),
        db.query(
          `SELECT s.id, s.user_id, s.platform, s.handle_or_id, s.pass_type, s.ip_address, s.status, s.claimed_at, s.expires_at,
                  u.name AS user_name, u.email AS user_email, u.phone AS user_phone,
                  EXISTS(
                    SELECT 1 FROM watch_passes wp
                    WHERE wp.user_id = s.user_id AND wp.status = 'ACTIVE' AND (wp.expires_at IS NULL OR wp.expires_at > ?)
                  ) AS has_active_pass
           FROM social_reward_claims s
           LEFT JOIN users u ON s.user_id = u.id
           ORDER BY s.claimed_at DESC
           LIMIT 250;`,
          [nowIso]
        ),
        db.query(
          `SELECT d.id, d.user_id, d.ip_address, d.created_at,
                  u.name AS user_name, u.email AS user_email, u.phone AS user_phone,
                  r.status AS user_reward_status, r.expires_at AS user_reward_expires_at, r.pass_type AS user_pass_type
           FROM app_download_events d
           LEFT JOIN users u ON d.user_id = u.id
           LEFT JOIN app_install_rewards r ON d.user_id IS NOT NULL AND d.user_id = r.user_id
           ORDER BY d.created_at DESC
           LIMIT 200;`
        ),
      ]);

    const dlRow = (dlSummaryRes.rows?.[0] || {}) as Record<string, unknown>;
    const rewRow = (rewSummaryRes.rows?.[0] || {}) as Record<string, unknown>;
    const socRow = (socialSummaryRes.rows?.[0] || {}) as Record<string, unknown>;

    const apkRows = (apkRewardsRes.rows as any[]).map((r) => ({
      id: String(r.id),
      recordType: 'app_install' as const,
      userId: r.user_id ? String(r.user_id) : null,
      userName: r.user_name ? String(r.user_name) : null,
      userEmail: r.user_email ? String(r.user_email) : null,
      userPhone: r.user_phone ? String(r.user_phone) : null,
      platform: 'App Download + Login',
      handleOrId: null,
      passType: r.pass_type ? String(r.pass_type) : 'PASS_24H',
      ipAddress: String(r.ip_address || 'unknown'),
      rewardStatus: (r.status === 'blocked_ip_limit'
        ? 'blocked_ip_limit'
        : r.status === 'revoked'
          ? 'revoked'
          : 'granted') as 'granted' | 'blocked_ip_limit' | 'revoked',
      hasActivePass: Boolean(r.has_active_pass),
      createdAt: String(r.granted_at || ''),
      expiresAt: r.expires_at ? String(r.expires_at) : null,
    }));

    const socialRows = (socialClaimsRes.rows as any[]).map((s) => ({
      id: String(s.id),
      recordType: 'social_claim' as const,
      userId: s.user_id ? String(s.user_id) : null,
      userName: s.user_name ? String(s.user_name) : null,
      userEmail: s.user_email ? String(s.user_email) : null,
      userPhone: s.user_phone ? String(s.user_phone) : null,
      platform: SOCIAL_PLATFORM_LABELS[s.platform as SocialRewardPlatform] || String(s.platform),
      handleOrId: s.handle_or_id ? String(s.handle_or_id) : null,
      passType: s.pass_type ? String(s.pass_type) : 'PASS_24H',
      ipAddress: String(s.ip_address || 'unknown'),
      rewardStatus: (s.status === 'revoked' ? 'revoked' : 'granted') as 'granted' | 'revoked',
      hasActivePass: Boolean(s.has_active_pass),
      createdAt: String(s.claimed_at || ''),
      expiresAt: s.expires_at ? String(s.expires_at) : null,
    }));

    const downloadRows = (downloadsRes.rows as any[]).map((d) => ({
      id: String(d.id),
      recordType: 'download' as const,
      userId: d.user_id ? String(d.user_id) : null,
      userName: d.user_name ? String(d.user_name) : null,
      userEmail: d.user_email ? String(d.user_email) : null,
      userPhone: d.user_phone ? String(d.user_phone) : null,
      platform: 'App Download',
      handleOrId: null,
      passType: d.user_pass_type ? String(d.user_pass_type) : null,
      ipAddress: String(d.ip_address || 'unknown'),
      rewardStatus: (d.user_reward_status === 'granted'
        ? 'granted'
        : d.user_reward_status === 'blocked_ip_limit'
          ? 'blocked_ip_limit'
          : d.user_reward_status === 'revoked'
            ? 'revoked'
            : 'download_only') as 'granted' | 'blocked_ip_limit' | 'revoked' | 'download_only',
      hasActivePass: false,
      createdAt: String(d.created_at || ''),
      expiresAt: d.user_reward_expires_at ? String(d.user_reward_expires_at) : null,
    }));

    const events = [...apkRows, ...socialRows, ...downloadRows].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );

    return {
      summary: {
        totalDownloads: Number(dlRow.total_downloads || 0),
        apkPassesGranted: Number(rewRow.total_granted || 0),
        socialPassesGranted: Number(socRow.total_social_granted || 0),
        blockedIpLimit: Number(rewRow.blocked_ip || 0),
      },
      rules,
      events,
    };
  },
};
