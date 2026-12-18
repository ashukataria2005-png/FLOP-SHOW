import crypto from 'crypto';
import { Request } from 'express';
import { getAdapter } from '../db/adapter.js';
import { getClientIp } from '../middlewares/rateLimitMiddleware.js';
import { contentRepository } from '../repositories/contentRepository.js';
import { purchaseRepository } from '../repositories/purchaseRepository.js';
import { SubscriptionPlan, subscriptionRepository } from '../repositories/subscriptionRepository.js';
import { userRepository } from '../repositories/userRepository.js';
import { WatchPassPlan, watchPassRepository } from '../repositories/watchPassRepository.js';
import { invalidateResponseCache } from './responseCacheService.js';

export type SocialRewardPlatform = 'instagram' | 'youtube' | 'telegram' | 'facebook';
export type RewardSourceKey = 'app_login' | SocialRewardPlatform;
export type RewardType = 'watch_pass' | 'vip_plan' | 'single_title';
export type RewardDurationUnit = 'hours' | 'days' | 'months' | 'years';
export type InstallRewardStatus = 'granted' | 'blocked_ip_limit' | 'revoked';
export type RewardPopupCloseMode = 'manual' | 'timer';

export interface RewardPopupConfig {
  closeMode: RewardPopupCloseMode;
  autoCloseSeconds: number;
}

export interface UnifiedSourceRule {
  enabled: boolean;
  rewardType: RewardType;
  planId: string;
  durationValue: number;
  durationUnit: RewardDurationUnit;
  maxPerIp: number;
  actionUrl?: string;
}

export interface UnifiedRewardRulesV2 {
  app_login: UnifiedSourceRule;
  instagram: UnifiedSourceRule;
  youtube: UnifiedSourceRule;
  telegram: UnifiedSourceRule;
  facebook: UnifiedSourceRule;
  popupConfig: RewardPopupConfig;
}

const REWARD_RULES_V2_KEY = 'unified_reward_rules_v2';
const LEGACY_REWARD_RULES_KEY = 'reward_rules_config';

const DEFAULT_SOURCE_RULE: UnifiedSourceRule = {
  enabled: true,
  rewardType: 'watch_pass',
  planId: 'PASS_24H',
  durationValue: 24,
  durationUnit: 'hours',
  maxPerIp: 2,
  actionUrl: '',
};

export const DEFAULT_POPUP_CONFIG: RewardPopupConfig = {
  closeMode: 'manual',
  autoCloseSeconds: 15,
};

export const DEFAULT_REWARD_RULES_V2: UnifiedRewardRulesV2 = {
  app_login: { ...DEFAULT_SOURCE_RULE },
  instagram: { ...DEFAULT_SOURCE_RULE },
  youtube: { ...DEFAULT_SOURCE_RULE },
  telegram: { ...DEFAULT_SOURCE_RULE },
  facebook: { ...DEFAULT_SOURCE_RULE },
  popupConfig: { ...DEFAULT_POPUP_CONFIG },
};

const VALID_WATCH_PASS_PLANS = new Set<WatchPassPlan>([
  'PASS_24H',
  'PASS_3D',
  'PASS_7D',
  'PASS_15D',
  'PASS_30D',
]);

const VALID_VIP_PLANS = new Set<SubscriptionPlan>(['WEEKLY', 'MONTHLY', '3_MONTHS', 'YEARLY']);

const PLAN_LABELS: Record<string, string> = {
  PASS_24H: '24-Hour Watchpass',
  PASS_3D: '3-Day Watchpass',
  PASS_7D: '7-Day Watchpass',
  PASS_15D: '15-Day Watchpass',
  PASS_30D: '30-Day Watchpass',
  WEEKLY: 'Weekly VIP Plan',
  MONTHLY: '1-Month VIP Plan',
  '3_MONTHS': '3-Month VIP Plan',
  YEARLY: '1-Year VIP Plan',
  SINGLE_TITLE: 'Single Title Unlock Credit',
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
          reward_type TEXT NOT NULL DEFAULT 'watch_pass',
          duration_value INTEGER NOT NULL DEFAULT 24,
          duration_unit TEXT NOT NULL DEFAULT 'hours',
          grant_ref_id TEXT DEFAULT NULL,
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
          reward_type TEXT NOT NULL DEFAULT 'watch_pass',
          duration_value INTEGER NOT NULL DEFAULT 24,
          duration_unit TEXT NOT NULL DEFAULT 'hours',
          grant_ref_id TEXT DEFAULT NULL,
          ip_address TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'granted',
          claimed_at TEXT NOT NULL,
          expires_at TEXT DEFAULT NULL
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_social_reward_claims_platform_handle
          ON social_reward_claims(platform, normalized_handle);
        CREATE INDEX IF NOT EXISTS idx_social_reward_claims_user_platform
          ON social_reward_claims(user_id, platform);

        CREATE TABLE IF NOT EXISTS user_reward_credits (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          source_type TEXT NOT NULL DEFAULT 'admin_manual',
          source_ref_id TEXT DEFAULT NULL,
          status TEXT NOT NULL DEFAULT 'AVAILABLE',
          redeemed_content_id TEXT DEFAULT NULL,
          duration_value INTEGER NOT NULL DEFAULT 30,
          duration_unit TEXT NOT NULL DEFAULT 'days',
          expires_at TEXT DEFAULT NULL,
          created_at TEXT NOT NULL,
          redeemed_at TEXT DEFAULT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_user_reward_credits_user_status
          ON user_reward_credits(user_id, status);
      `);

      // Add v2 columns on older SQLite/Postgres DBs if tables already existed from 027/028
      const alterStmts = [
        `ALTER TABLE app_install_rewards ADD COLUMN reward_type TEXT NOT NULL DEFAULT 'watch_pass';`,
        `ALTER TABLE app_install_rewards ADD COLUMN duration_value INTEGER NOT NULL DEFAULT 24;`,
        `ALTER TABLE app_install_rewards ADD COLUMN duration_unit TEXT NOT NULL DEFAULT 'hours';`,
        `ALTER TABLE app_install_rewards ADD COLUMN grant_ref_id TEXT DEFAULT NULL;`,
        `ALTER TABLE social_reward_claims ADD COLUMN reward_type TEXT NOT NULL DEFAULT 'watch_pass';`,
        `ALTER TABLE social_reward_claims ADD COLUMN duration_value INTEGER NOT NULL DEFAULT 24;`,
        `ALTER TABLE social_reward_claims ADD COLUMN duration_unit TEXT NOT NULL DEFAULT 'hours';`,
        `ALTER TABLE social_reward_claims ADD COLUMN grant_ref_id TEXT DEFAULT NULL;`,
      ];
      for (const stmt of alterStmts) {
        try {
          await db.run(stmt);
        } catch {
          // Column already exists cleanly
        }
      }
    })().catch((err) => {
      ensureTablesPromise = null;
      throw err;
    });
  }
  return ensureTablesPromise;
}

function coerceRewardType(raw: unknown): RewardType {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'vip_plan' || s === 'vip') return 'vip_plan';
  if (s === 'single_title' || s === 'single') return 'single_title';
  return 'watch_pass';
}

function coerceDurationUnit(raw: unknown): RewardDurationUnit {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'hours' || s === 'days' || s === 'months' || s === 'years') return s;
  return 'hours';
}

function coerceDurationValue(raw: unknown, fallback = 24): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 1) return fallback;
  return Math.min(3650, Math.round(num));
}

function coercePlanIdForType(rewardType: RewardType, rawPlanId: unknown): string {
  const upper = String(rawPlanId || '').trim().toUpperCase();
  if (rewardType === 'vip_plan') {
    return VALID_VIP_PLANS.has(upper as SubscriptionPlan) ? upper : 'MONTHLY';
  }
  if (rewardType === 'single_title') {
    return 'SINGLE_TITLE';
  }
  return VALID_WATCH_PASS_PLANS.has(upper as WatchPassPlan) ? upper : 'PASS_24H';
}

export function computeDurationMs(value: number, unit: RewardDurationUnit): number {
  const safeVal = Math.max(1, Math.round(value || 1));
  switch (unit) {
    case 'hours':
      return safeVal * 60 * 60 * 1000;
    case 'days':
      return safeVal * 24 * 60 * 60 * 1000;
    case 'months':
      return safeVal * 30 * 24 * 60 * 60 * 1000;
    case 'years':
      return safeVal * 365 * 24 * 60 * 60 * 1000;
    default:
      return safeVal * 60 * 60 * 1000;
  }
}

export function formatValidityDisplay(value: number, unit: RewardDurationUnit): string {
  const safeVal = Math.max(1, Math.round(value || 1));
  const singular: Record<RewardDurationUnit, string> = {
    hours: 'Hour',
    days: 'Day',
    months: 'Month',
    years: 'Year',
  };
  const plural: Record<RewardDurationUnit, string> = {
    hours: 'Hours',
    days: 'Days',
    months: 'Months',
    years: 'Years',
  };
  return `${safeVal} ${safeVal === 1 ? singular[unit] : plural[unit]}`;
}

export function formatRewardLabel(rewardType: RewardType, planId: string): string {
  if (PLAN_LABELS[planId]) return PLAN_LABELS[planId];
  if (rewardType === 'vip_plan') return `VIP Plan (${planId})`;
  if (rewardType === 'single_title') return 'Single Title Unlock Credit';
  return `Watchpass (${planId})`;
}

function normalizeActionUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed.slice(0, 400);
  return `https://${trimmed}`.slice(0, 400);
}

function normalizeSourceRule(
  raw: unknown,
  legacyMaxPerIp?: number,
  defaultRule: UnifiedSourceRule = DEFAULT_SOURCE_RULE
): UnifiedSourceRule {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, any>) : {};
  // Support migrating legacy { enabled, passType } shape cleanly
  const rewardType = src.rewardType
    ? coerceRewardType(src.rewardType)
    : defaultRule.rewardType;
  const planId = coercePlanIdForType(rewardType, src.planId ?? src.passType ?? defaultRule.planId);

  let defaultDurVal = defaultRule.durationValue;
  let defaultDurUnit: RewardDurationUnit = defaultRule.durationUnit;
  if (src.durationValue === undefined && !src.durationUnit) {
    if (rewardType === 'vip_plan') {
      defaultDurVal = planId === 'YEARLY' ? 1 : planId === '3_MONTHS' ? 3 : planId === 'WEEKLY' ? 7 : 1;
      defaultDurUnit = planId === 'WEEKLY' ? 'days' : planId === 'YEARLY' ? 'years' : 'months';
    } else if (rewardType === 'single_title') {
      defaultDurVal = 30;
      defaultDurUnit = 'days';
    } else if (planId === 'PASS_3D') {
      defaultDurVal = 3;
      defaultDurUnit = 'days';
    } else if (planId === 'PASS_7D') {
      defaultDurVal = 7;
      defaultDurUnit = 'days';
    } else if (planId === 'PASS_15D') {
      defaultDurVal = 15;
      defaultDurUnit = 'days';
    } else if (planId === 'PASS_30D') {
      defaultDurVal = 30;
      defaultDurUnit = 'days';
    }
  }

  const maxRaw = src.maxPerIp !== undefined ? Number(src.maxPerIp) : legacyMaxPerIp ?? defaultRule.maxPerIp;
  const maxPerIp =
    Number.isFinite(maxRaw) && maxRaw >= 0 ? Math.min(100, Math.floor(maxRaw)) : defaultRule.maxPerIp;

  return {
    enabled: typeof src.enabled === 'boolean' ? src.enabled : defaultRule.enabled,
    rewardType,
    planId,
    durationValue: coerceDurationValue(src.durationValue, defaultDurVal),
    durationUnit: src.durationUnit ? coerceDurationUnit(src.durationUnit) : defaultDurUnit,
    maxPerIp,
    actionUrl: normalizeActionUrl(src.actionUrl),
  };
}

function normalizePopupConfig(raw: unknown): RewardPopupConfig {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, any>) : {};
  const closeMode: RewardPopupCloseMode =
    String(src.closeMode || '').trim().toLowerCase() === 'timer' ? 'timer' : 'manual';
  const rawSec = Number(src.autoCloseSeconds);
  const autoCloseSeconds =
    Number.isFinite(rawSec) ? Math.min(60, Math.max(5, Math.round(rawSec))) : DEFAULT_POPUP_CONFIG.autoCloseSeconds;
  return { closeMode, autoCloseSeconds };
}

function normalizeRewardRulesV2(raw: unknown): UnifiedRewardRulesV2 {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, any>) : {};
  const legacyMaxIp =
    Number.isFinite(Number(obj.maxPerIp)) && Number(obj.maxPerIp) >= 0
      ? Math.min(100, Math.floor(Number(obj.maxPerIp)))
      : 2;

  return {
    app_login: normalizeSourceRule(obj.app_login, legacyMaxIp, DEFAULT_REWARD_RULES_V2.app_login),
    instagram: normalizeSourceRule(obj.instagram, 2, DEFAULT_REWARD_RULES_V2.instagram),
    youtube: normalizeSourceRule(obj.youtube, 2, DEFAULT_REWARD_RULES_V2.youtube),
    telegram: normalizeSourceRule(obj.telegram, 2, DEFAULT_REWARD_RULES_V2.telegram),
    facebook: normalizeSourceRule(obj.facebook, 2, DEFAULT_REWARD_RULES_V2.facebook),
    popupConfig: normalizePopupConfig(obj.popupConfig),
  };
}

export function normalizeSocialHandle(platform: SocialRewardPlatform, raw: string): string {
  let clean = String(raw || '').trim();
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

async function fulfillRewardEntitlement(params: {
  userId: string;
  sourceType: string;
  sourceRefId: string;
  rewardType: RewardType;
  planId: string;
  durationValue: number;
  durationUnit: RewardDurationUnit;
  adminId: string;
  adminNote: string;
  contentId?: string;
}): Promise<{
  grantRefId: string;
  planId: string;
  rewardType: RewardType;
  expiresAt: string;
}> {
  await ensureRewardsTables();
  const db = getAdapter();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const durationMs = computeDurationMs(params.durationValue, params.durationUnit);
  const durationDays = Math.max(1, Math.round(durationMs / (24 * 60 * 60 * 1000)));
  const cleanPlanId = coercePlanIdForType(params.rewardType, params.planId);

  if (params.rewardType === 'vip_plan') {
    const activeSub = await subscriptionRepository.getUserActiveSubscription(params.userId).catch(() => null);
    let baseTimeMs = nowMs;
    if (activeSub?.end_date) {
      const existingEnd = new Date(activeSub.end_date).getTime();
      if (Number.isFinite(existingEnd) && existingEnd > baseTimeMs) {
        baseTimeMs = existingEnd;
      }
    }
    const expiresAt = new Date(baseTimeMs + durationMs).toISOString();
    const subId = `sub_rew_${nowMs}_${crypto.randomBytes(4).toString('hex')}`;
    await subscriptionRepository.createSubscription({
      id: subId,
      userId: params.userId,
      plan: cleanPlanId as SubscriptionPlan,
      status: 'ACTIVE',
      amountPaid: 0,
      paymentMethod: 'ADMIN_GRANT',
      paymentReference: `REWARD_${params.sourceType.toUpperCase()}_${params.sourceRefId}`,
      adminId: params.adminId,
      adminNote: params.adminNote,
      submittedAt: nowIso,
      activatedAt: nowIso,
      startDate: nowIso,
      endDate: expiresAt,
    });
    return { grantRefId: subId, planId: cleanPlanId, rewardType: 'vip_plan', expiresAt };
  }

  if (params.rewardType === 'single_title') {
    const expiresAt = new Date(nowMs + durationMs).toISOString();
    if (params.contentId && params.contentId.trim()) {
      const purchaseId = `pur_rew_${nowMs}_${crypto.randomBytes(4).toString('hex')}`;
      await purchaseRepository.createPurchase({
        id: purchaseId,
        userId: params.userId,
        contentId: params.contentId.trim(),
        amountPaid: 0,
        status: 'COMPLETED',
        purchasedAt: nowIso,
        expiresAt,
      });
      return { grantRefId: purchaseId, planId: 'SINGLE_TITLE', rewardType: 'single_title', expiresAt };
    }

    const creditId = `crd_rew_${nowMs}_${crypto.randomBytes(4).toString('hex')}`;
    await db.run(
      `INSERT INTO user_reward_credits
         (id, user_id, source_type, source_ref_id, status, duration_value, duration_unit, expires_at, created_at)
       VALUES (?, ?, ?, ?, 'AVAILABLE', ?, ?, ?, ?);`,
      [
        creditId,
        params.userId,
        params.sourceType,
        params.sourceRefId,
        params.durationValue,
        params.durationUnit,
        expiresAt,
        nowIso,
      ]
    );
    return { grantRefId: creditId, planId: 'SINGLE_TITLE', rewardType: 'single_title', expiresAt };
  }

  // Default: watch_pass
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
    plan: cleanPlanId as WatchPassPlan,
    durationDays,
    amountPaid: 0,
    status: 'ACTIVE',
    paymentMethod: 'ADMIN_GRANT',
    paymentReference: `REWARD_${params.sourceType.toUpperCase()}_${params.sourceRefId}`,
    adminId: params.adminId,
    adminNote: params.adminNote,
    submittedAt: nowIso,
    activatedAt: nowIso,
    expiresAt,
  });

  return { grantRefId: passId, planId: cleanPlanId, rewardType: 'watch_pass', expiresAt };
}

export interface ApkInstallRewardOutcome {
  granted: boolean;
  newlyGranted?: boolean;
  rewardType?: RewardType;
  planId?: string;
  passType?: string;
  rewardLabel?: string;
  validityDisplay?: string;
  status?: InstallRewardStatus | 'already_evaluated' | 'skipped_admin' | 'skipped_web' | 'disabled';
  expiresAt?: string | null;
  message?: string;
  popupConfig?: RewardPopupConfig;
}

export const appInstallService = {
  async getRewardRules(): Promise<UnifiedRewardRulesV2> {
    try {
      const db = getAdapter();
      const { rows } = await db.query(
        `SELECT key, value FROM app_settings WHERE key IN (?, ?) ORDER BY CASE WHEN key = ? THEN 0 ELSE 1 END LIMIT 1;`,
        [REWARD_RULES_V2_KEY, LEGACY_REWARD_RULES_KEY, REWARD_RULES_V2_KEY]
      );
      const rawVal = (rows?.[0] as { value?: string } | undefined)?.value;
      if (rawVal) {
        return normalizeRewardRulesV2(JSON.parse(rawVal));
      }
    } catch {
      // Fallback cleanly to defaults
    }
    return {
      app_login: { ...DEFAULT_REWARD_RULES_V2.app_login },
      instagram: { ...DEFAULT_REWARD_RULES_V2.instagram },
      youtube: { ...DEFAULT_REWARD_RULES_V2.youtube },
      telegram: { ...DEFAULT_REWARD_RULES_V2.telegram },
      facebook: { ...DEFAULT_REWARD_RULES_V2.facebook },
      popupConfig: { ...DEFAULT_POPUP_CONFIG },
    };
  },

  async saveRewardRules(input: unknown): Promise<UnifiedRewardRulesV2> {
    const normalized = normalizeRewardRulesV2(input);
    const db = getAdapter();
    const nowIso = new Date().toISOString();
    await db.run(
      `INSERT INTO app_settings (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
      [REWARD_RULES_V2_KEY, JSON.stringify(normalized), nowIso]
    );
    invalidateResponseCache();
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
    const appRule = rules.app_login;
    if (!appRule.enabled) {
      return { granted: false, status: 'disabled' };
    }

    await ensureRewardsTables();
    const db = getAdapter();
    const ipAddress = normalizeRequestIp(params.req).slice(0, 120);

    // Idempotent per user so repeat logins never re-grant
    const { rows: existingRows } = await db.query(
      `SELECT id FROM app_install_rewards WHERE user_id = ? LIMIT 1;`,
      [params.userId]
    );
    if (existingRows.length > 0) {
      return { granted: false, status: 'already_evaluated' };
    }

    if (appRule.maxPerIp > 0) {
      const { rows: countRows } = await db.query(
        `SELECT COUNT(*) AS cnt FROM app_install_rewards WHERE ip_address = ? AND status = 'granted';`,
        [ipAddress]
      );
      const grantedForIp = Number((countRows?.[0] as { cnt?: unknown } | undefined)?.cnt || 0);
      if (grantedForIp >= appRule.maxPerIp) {
        const blockedId = `apk_blk_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
        await db.run(
          `INSERT INTO app_install_rewards
             (id, user_id, ip_address, pass_type, reward_type, duration_value, duration_unit, granted_at, expires_at, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, 'blocked_ip_limit')
           ON CONFLICT (user_id) DO NOTHING;`,
          [
            blockedId,
            params.userId,
            ipAddress,
            appRule.planId,
            appRule.rewardType,
            appRule.durationValue,
            appRule.durationUnit,
            new Date().toISOString(),
          ]
        );
        return { granted: false, status: 'blocked_ip_limit' };
      }
    }

    const nowIso = new Date().toISOString();
    const rewardId = `apk_rew_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const rewardLabel = formatRewardLabel(appRule.rewardType, appRule.planId);
    const validityDisplay = formatValidityDisplay(appRule.durationValue, appRule.durationUnit);

    // Claim row atomically first so concurrent logins cannot race
    const inserted = await db.run(
      `INSERT INTO app_install_rewards
         (id, user_id, ip_address, pass_type, reward_type, duration_value, duration_unit, granted_at, expires_at, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, 'granted')
       ON CONFLICT (user_id) DO NOTHING;`,
      [
        rewardId,
        params.userId,
        ipAddress,
        appRule.planId,
        appRule.rewardType,
        appRule.durationValue,
        appRule.durationUnit,
        nowIso,
      ]
    );
    if (inserted <= 0) {
      return { granted: false, status: 'already_evaluated' };
    }

    const granted = await fulfillRewardEntitlement({
      userId: params.userId,
      sourceType: 'app_login',
      sourceRefId: rewardId,
      rewardType: appRule.rewardType,
      planId: appRule.planId,
      durationValue: appRule.durationValue,
      durationUnit: appRule.durationUnit,
      adminId: 'SYSTEM_APK_REWARD',
      adminNote: `APK Login Reward: ${rewardLabel} (${validityDisplay}) on IP ${ipAddress}`,
    });

    await db.run(
      `UPDATE app_install_rewards SET expires_at = ?, grant_ref_id = ? WHERE id = ?;`,
      [granted.expiresAt, granted.grantRefId, rewardId]
    );

    return {
      granted: true,
      newlyGranted: true,
      rewardType: granted.rewardType,
      planId: granted.planId,
      passType: granted.planId,
      rewardLabel,
      validityDisplay,
      status: 'granted',
      expiresAt: granted.expiresAt,
      message: 'Your free reward has been activated!',
      popupConfig: rules.popupConfig,
    };
  },

  async getUserRewardCredits(userId: string): Promise<Array<{
    id: string;
    sourceType: string;
    durationValue: number;
    durationUnit: RewardDurationUnit;
    expiresAt: string | null;
    createdAt: string;
  }>> {
    await ensureRewardsTables();
    const db = getAdapter();
    const { rows } = await db.query(
      `SELECT id, source_type, duration_value, duration_unit, expires_at, created_at
       FROM user_reward_credits
       WHERE user_id = ? AND status = 'AVAILABLE'
       ORDER BY created_at DESC;`,
      [userId]
    );
    return (rows as any[]).map((r) => ({
      id: String(r.id),
      sourceType: String(r.source_type || 'admin_manual'),
      durationValue: Number(r.duration_value || 30),
      durationUnit: coerceDurationUnit(r.duration_unit || 'days'),
      expiresAt: r.expires_at ? String(r.expires_at) : null,
      createdAt: String(r.created_at || ''),
    }));
  },

  async redeemSingleTitleCredit(params: {
    userId: string;
    contentId: string;
  }): Promise<{ contentTitle: string; expiresAt: string; remainingCredits: number }> {
    await ensureRewardsTables();
    const content = await contentRepository.findByIdOrSlug(params.contentId);
    if (!content || content.status !== 'PUBLISHED') {
      const err = new Error('Selected movie or web series is unavailable.');
      (err as any).statusCode = 404;
      throw err;
    }

    if (await purchaseRepository.isOwned(params.userId, content.id)) {
      const err = new Error('You already have active access to this title.');
      (err as any).statusCode = 409;
      throw err;
    }

    const db = getAdapter();
    const { rows } = await db.query(
      `SELECT id, duration_value, duration_unit FROM user_reward_credits
       WHERE user_id = ? AND status = 'AVAILABLE'
       ORDER BY created_at ASC LIMIT 1;`,
      [params.userId]
    );
    const credit = rows?.[0] as { id: string; duration_value: number; duration_unit: RewardDurationUnit } | undefined;
    if (!credit) {
      const err = new Error('You have no available Single Title Unlock Credits.');
      (err as any).statusCode = 400;
      throw err;
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const durMs = computeDurationMs(Number(credit.duration_value || 30), coerceDurationUnit(credit.duration_unit || 'days'));
    const expiresAt = new Date(nowMs + durMs).toISOString();

    await purchaseRepository.createPurchase({
      id: `pur_crd_${nowMs}_${crypto.randomBytes(4).toString('hex')}`,
      userId: params.userId,
      contentId: content.id,
      amountPaid: 0,
      status: 'COMPLETED',
      purchasedAt: nowIso,
      expiresAt,
    });

    await db.run(
      `UPDATE user_reward_credits
       SET status = 'REDEEMED', redeemed_content_id = ?, expires_at = ?, redeemed_at = ?
       WHERE id = ?;`,
      [content.id, expiresAt, nowIso, credit.id]
    );

    const remaining = await this.getUserRewardCredits(params.userId);
    return {
      contentTitle: content.title,
      expiresAt,
      remainingCredits: remaining.length,
    };
  },

  async getSocialRewardStatus(userId?: string | null): Promise<{
    rules: UnifiedRewardRulesV2;
    popupConfig: RewardPopupConfig;
    appInstallTask: {
      enabled: boolean;
      label: string;
      rewardType: RewardType;
      planId: string;
      rewardLabel: string;
      validityDisplay: string;
      completed: boolean;
      status: string | null;
      grantedAt: string | null;
      expiresAt: string | null;
      downloadCount: number;
    };
    availableCredits: Array<{
      id: string;
      sourceType: string;
      durationValue: number;
      durationUnit: RewardDurationUnit;
      expiresAt: string | null;
      createdAt: string;
    }>;
    platforms: Array<{
      platform: SocialRewardPlatform;
      label: string;
      enabled: boolean;
      rewardType: RewardType;
      planId: string;
      passType: string;
      durationValue: number;
      durationUnit: RewardDurationUnit;
      rewardLabel: string;
      validityDisplay: string;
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
    const [rules, socialRowRes, claimsRes, availableCredits, apkInstallRes, userDlRes] = await Promise.all([
      this.getRewardRules(),
      db.query(`SELECT value FROM app_settings WHERE key = 'social_links_json' LIMIT 1;`).catch(() => ({ rows: [] })),
      userId
        ? db.query(
            `SELECT platform, handle_or_id, pass_type, reward_type, duration_value, duration_unit, status, claimed_at, expires_at
             FROM social_reward_claims WHERE user_id = ?;`,
            [userId]
          )
        : Promise.resolve({ rows: [] }),
      userId ? this.getUserRewardCredits(userId) : Promise.resolve([]),
      userId
        ? db.query(
            `SELECT status, granted_at, expires_at, pass_type, reward_type, duration_value, duration_unit
             FROM app_install_rewards WHERE user_id = ? LIMIT 1;`,
            [userId]
          )
        : Promise.resolve({ rows: [] }),
      userId
        ? db.query(
            `SELECT COUNT(*) AS cnt FROM app_download_events WHERE user_id = ?;`,
            [userId]
          )
        : Promise.resolve({ rows: [] }),
    ]);

    const apkRow = (apkInstallRes.rows?.[0] || null) as any;
    const userDlCount = Number(((userDlRes.rows?.[0] || {}) as { cnt?: unknown }).cnt || 0);
    const appCfg = rules.app_login;
    const apkStatus = apkRow?.status ? String(apkRow.status) : null;
    const appInstallTask = {
      enabled: appCfg.enabled,
      label: 'Download & Login on App (APK)',
      rewardType: appCfg.rewardType,
      planId: appCfg.planId,
      rewardLabel: formatRewardLabel(appCfg.rewardType, appCfg.planId),
      validityDisplay: formatValidityDisplay(appCfg.durationValue, appCfg.durationUnit),
      completed: apkStatus === 'granted',
      status: apkStatus,
      grantedAt: apkRow?.granted_at ? String(apkRow.granted_at) : null,
      expiresAt: apkRow?.expires_at ? String(apkRow.expires_at) : null,
      downloadCount: userDlCount,
    };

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
        rewardType: cfg.rewardType,
        planId: cfg.planId,
        passType: cfg.planId,
        durationValue: cfg.durationValue,
        durationUnit: cfg.durationUnit,
        rewardLabel: formatRewardLabel(cfg.rewardType, cfg.planId),
        validityDisplay: formatValidityDisplay(cfg.durationValue, cfg.durationUnit),
        actionUrl: cfg.actionUrl || fallbackUrl,
        claimed: Boolean(claim),
        claimStatus: claim ? String(claim.status) : null,
        handleOrId: claim ? String(claim.handle_or_id) : null,
        claimedAt: claim ? String(claim.claimed_at) : null,
        expiresAt: claim?.expires_at ? String(claim.expires_at) : null,
      };
    });

    return { rules, popupConfig: rules.popupConfig, appInstallTask, availableCredits, platforms };
  },

  async claimSocialReward(params: {
    req: Request;
    userId: string;
    platform: SocialRewardPlatform;
    handleOrId: string;
  }): Promise<{
    granted: boolean;
    rewardType: RewardType;
    planId: string;
    passType: string;
    rewardLabel: string;
    validityDisplay: string;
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
      `SELECT id, user_id, normalized_handle
       FROM social_reward_claims
       WHERE platform = ? AND (normalized_handle = ? OR user_id = ?)
       LIMIT 1;`,
      [params.platform, normalizedHandle, params.userId]
    );

    if (existingRows.length > 0) {
      const existing = existingRows[0] as { normalized_handle: string };
      const msg =
        existing.normalized_handle === normalizedHandle
          ? 'This username/ID has already claimed the reward.'
          : `You have already claimed the ${SOCIAL_PLATFORM_LABELS[params.platform]} reward on this account.`;
      const err = new Error(msg);
      (err as any).statusCode = 409;
      throw err;
    }

    const ipAddress = normalizeRequestIp(params.req).slice(0, 120);
    if (rule.maxPerIp > 0) {
      const { rows: ipRows } = await db.query(
        `SELECT COUNT(*) AS cnt FROM social_reward_claims WHERE platform = ? AND ip_address = ?;`,
        [params.platform, ipAddress]
      );
      if (Number((ipRows?.[0] as { cnt?: unknown } | undefined)?.cnt || 0) >= rule.maxPerIp) {
        const err = new Error('Maximum rewards claimed from this IP address.');
        (err as any).statusCode = 429;
        throw err;
      }
    }

    const nowIso = new Date().toISOString();
    const claimId = `soc_rew_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const rewardLabel = formatRewardLabel(rule.rewardType, rule.planId);
    const validityDisplay = formatValidityDisplay(rule.durationValue, rule.durationUnit);

    const granted = await fulfillRewardEntitlement({
      userId: params.userId,
      sourceType: params.platform,
      sourceRefId: claimId,
      rewardType: rule.rewardType,
      planId: rule.planId,
      durationValue: rule.durationValue,
      durationUnit: rule.durationUnit,
      adminId: 'SYSTEM_SOCIAL_REWARD',
      adminNote: `${SOCIAL_PLATFORM_LABELS[params.platform]} reward (${rewardLabel} • ${validityDisplay}) by @${normalizedHandle} (IP ${ipAddress})`,
    });

    await db.run(
      `INSERT INTO social_reward_claims
         (id, user_id, platform, handle_or_id, normalized_handle, pass_type, reward_type, duration_value, duration_unit, grant_ref_id, ip_address, status, claimed_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'granted', ?, ?);`,
      [
        claimId,
        params.userId,
        params.platform,
        rawHandle.slice(0, 120),
        normalizedHandle,
        granted.planId,
        granted.rewardType,
        rule.durationValue,
        rule.durationUnit,
        granted.grantRefId,
        ipAddress,
        nowIso,
        granted.expiresAt,
      ]
    );

    return {
      granted: true,
      rewardType: granted.rewardType,
      planId: granted.planId,
      passType: granted.planId,
      rewardLabel,
      validityDisplay,
      expiresAt: granted.expiresAt,
      message: `${SOCIAL_PLATFORM_LABELS[params.platform]} verified! ${rewardLabel} (${validityDisplay}) activated.`,
    };
  },

  async adminManualGrantReward(params: {
    userIdentifier: string;
    rewardType?: RewardType;
    planId?: string;
    passType?: string;
    durationValue?: number;
    durationUnit?: RewardDurationUnit;
    contentId?: string;
    adminId: string;
    note?: string;
  }): Promise<{
    grantRefId: string;
    userId: string;
    userEmail: string;
    rewardType: RewardType;
    planId: string;
    expiresAt: string;
  }> {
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

    const rewardType = coerceRewardType(params.rewardType || 'watch_pass');
    const planId = coercePlanIdForType(rewardType, params.planId ?? params.passType);
    const durationUnit = coerceDurationUnit(params.durationUnit || (rewardType === 'vip_plan' ? 'months' : rewardType === 'single_title' ? 'days' : 'days'));
    const durationValue = coerceDurationValue(params.durationValue, rewardType === 'watch_pass' ? 1 : rewardType === 'vip_plan' ? 1 : 30);
    const label = formatRewardLabel(rewardType, planId);
    const validity = formatValidityDisplay(durationValue, durationUnit);
    const cleanNote = String(params.note || '').trim() || `Manual Admin Grant: ${label} (${validity})`;

    const granted = await fulfillRewardEntitlement({
      userId: user.id,
      sourceType: 'admin_manual',
      sourceRefId: `manual_${Date.now()}`,
      rewardType,
      planId,
      durationValue,
      durationUnit,
      adminId: params.adminId,
      adminNote: cleanNote,
      contentId: params.contentId,
    });

    return {
      grantRefId: granted.grantRefId,
      userId: user.id,
      userEmail: user.email,
      rewardType: granted.rewardType,
      planId: granted.planId,
      expiresAt: granted.expiresAt,
    };
  },

  async adminEditUserRewardPlan(params: {
    recordType?: 'app_install' | 'social_claim' | 'download';
    recordId?: string;
    userId: string;
    rewardType: RewardType;
    planId: string;
    durationValue: number;
    durationUnit: RewardDurationUnit;
    adminId: string;
    contentId?: string;
  }): Promise<{ grantRefId: string; rewardType: RewardType; planId: string; expiresAt: string }> {
    await ensureRewardsTables();
    // First expire any existing active reward entitlements so the new edited plan replaces cleanly
    await this.adminRevokeReward({
      userId: params.userId,
      adminId: params.adminId,
      keepStatusUnmarked: true,
    });

    const rewardType = coerceRewardType(params.rewardType);
    const planId = coercePlanIdForType(rewardType, params.planId);
    const durationValue = coerceDurationValue(params.durationValue, 1);
    const durationUnit = coerceDurationUnit(params.durationUnit);
    const label = formatRewardLabel(rewardType, planId);
    const validity = formatValidityDisplay(durationValue, durationUnit);

    const granted = await fulfillRewardEntitlement({
      userId: params.userId,
      sourceType: params.recordType || 'admin_edit',
      sourceRefId: params.recordId || `edit_${Date.now()}`,
      rewardType,
      planId,
      durationValue,
      durationUnit,
      adminId: params.adminId,
      adminNote: `Admin Edited Plan -> ${label} (${validity})`,
      contentId: params.contentId,
    });

    const db = getAdapter();
    if (params.recordType === 'app_install' && params.recordId) {
      await db.run(
        `UPDATE app_install_rewards
         SET pass_type = ?, reward_type = ?, duration_value = ?, duration_unit = ?, grant_ref_id = ?, expires_at = ?, status = 'granted'
         WHERE id = ?;`,
        [granted.planId, granted.rewardType, durationValue, durationUnit, granted.grantRefId, granted.expiresAt, params.recordId]
      );
    } else if (params.recordType === 'social_claim' && params.recordId) {
      await db.run(
        `UPDATE social_reward_claims
         SET pass_type = ?, reward_type = ?, duration_value = ?, duration_unit = ?, grant_ref_id = ?, expires_at = ?, status = 'granted'
         WHERE id = ?;`,
        [granted.planId, granted.rewardType, durationValue, durationUnit, granted.grantRefId, granted.expiresAt, params.recordId]
      );
    }

    return {
      grantRefId: granted.grantRefId,
      rewardType: granted.rewardType,
      planId: granted.planId,
      expiresAt: granted.expiresAt,
    };
  },

  async adminRevokeReward(params: {
    recordType?: 'app_install' | 'social_claim' | 'download';
    recordId?: string;
    userId: string;
    adminId: string;
    keepStatusUnmarked?: boolean;
  }): Promise<{ revokedPassesCount: number }> {
    await ensureRewardsTables();
    const db = getAdapter();
    const nowIso = new Date().toISOString();

    if (!params.keepStatusUnmarked) {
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
      } else {
        // Revoke across user's granted rows if triggered from a download row
        await db.run(
          `UPDATE app_install_rewards SET status = 'revoked', expires_at = ? WHERE user_id = ? AND status = 'granted';`,
          [nowIso, params.userId]
        );
      }
    }

    const [wpRes, subRes, crdRes, purRes] = await Promise.all([
      db.query(
        `UPDATE watch_passes
         SET status = 'EXPIRED', expires_at = ?, admin_note = COALESCE(admin_note, '') || ' [Revoked by Admin]', updated_at = ?
         WHERE user_id = ? AND status = 'ACTIVE';`,
        [nowIso, nowIso, params.userId]
      ),
      db.query(
        `UPDATE subscriptions
         SET status = 'CANCELLED', end_date = ?, admin_note = COALESCE(admin_note, '') || ' [Revoked by Admin]', updated_at = ?
         WHERE user_id = ? AND status = 'ACTIVE' AND payment_method = 'ADMIN_GRANT';`,
        [nowIso, nowIso, params.userId]
      ),
      db.query(
        `UPDATE user_reward_credits
         SET status = 'REVOKED', expires_at = ?
         WHERE user_id = ? AND status = 'AVAILABLE';`,
        [nowIso, params.userId]
      ),
      db.query(
        `UPDATE purchases
         SET expires_at = ?
         WHERE user_id = ? AND amount_paid = 0 AND status = 'COMPLETED' AND (expires_at IS NULL OR expires_at > ?);`,
        [nowIso, params.userId, nowIso]
      ),
    ]);

    return {
      revokedPassesCount:
        (wpRes.rowCount || 0) + (subRes.rowCount || 0) + (crdRes.rowCount || 0) + (purRes.rowCount || 0),
    };
  },

  async getAdminAnalytics(): Promise<{
    summary: {
      totalDownloads: number;
      apkPassesGranted: number;
      socialPassesGranted: number;
      blockedIpLimit: number;
    };
    rules: UnifiedRewardRulesV2;
    downloadAndApkRecords: Array<{
      id: string;
      recordType: 'app_install' | 'download';
      userId: string | null;
      userName: string | null;
      userEmail: string | null;
      userPhone: string | null;
      ipAddress: string;
      userAgent: string;
      downloadCount: number;
      rewardStatus: 'granted' | 'blocked_ip_limit' | 'revoked' | 'download_only';
      rewardType: RewardType;
      planId: string | null;
      rewardLabel: string | null;
      durationValue: number | null;
      durationUnit: RewardDurationUnit | null;
      hasActivePlan: boolean;
      createdAt: string;
      expiresAt: string | null;
    }>;
    socialClaimRecords: Array<{
      id: string;
      recordType: 'social_claim';
      userId: string | null;
      userName: string | null;
      userEmail: string | null;
      userPhone: string | null;
      platform: SocialRewardPlatform;
      platformLabel: string;
      handleOrId: string;
      ipAddress: string;
      rewardStatus: 'granted' | 'revoked';
      rewardType: RewardType;
      planId: string;
      rewardLabel: string;
      durationValue: number;
      durationUnit: RewardDurationUnit;
      hasActivePlan: boolean;
      createdAt: string;
      expiresAt: string | null;
    }>;
  }> {
    await ensureRewardsTables();
    const db = getAdapter();
    const nowIso = new Date().toISOString();
    const rules = await this.getRewardRules();

    const [
      dlSummaryRes,
      rewSummaryRes,
      socialSummaryRes,
      apkRewardsRes,
      socialClaimsRes,
      userDownloadsGroupedRes,
      guestDownloadsGroupedRes,
    ] = await Promise.all([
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
        `SELECT r.id, r.user_id, r.ip_address, r.pass_type, r.reward_type, r.duration_value, r.duration_unit,
                r.granted_at, r.expires_at, r.status,
                u.name AS user_name, u.email AS user_email, u.phone AS user_phone,
                (
                  EXISTS(SELECT 1 FROM watch_passes wp WHERE wp.user_id = r.user_id AND wp.status = 'ACTIVE' AND (wp.expires_at IS NULL OR wp.expires_at > ?))
                  OR EXISTS(SELECT 1 FROM subscriptions sub WHERE sub.user_id = r.user_id AND sub.status = 'ACTIVE' AND (sub.end_date IS NULL OR sub.end_date > ?))
                  OR EXISTS(SELECT 1 FROM user_reward_credits crd WHERE crd.user_id = r.user_id AND crd.status = 'AVAILABLE')
                ) AS has_active_plan
         FROM app_install_rewards r
         LEFT JOIN users u ON r.user_id = u.id
         ORDER BY r.granted_at DESC
         LIMIT 500;`,
        [nowIso, nowIso]
      ),
      db.query(
        `SELECT s.id, s.user_id, s.platform, s.handle_or_id, s.pass_type, s.reward_type, s.duration_value, s.duration_unit,
                s.ip_address, s.status, s.claimed_at, s.expires_at,
                u.name AS user_name, u.email AS user_email, u.phone AS user_phone,
                (
                  EXISTS(SELECT 1 FROM watch_passes wp WHERE wp.user_id = s.user_id AND wp.status = 'ACTIVE' AND (wp.expires_at IS NULL OR wp.expires_at > ?))
                  OR EXISTS(SELECT 1 FROM subscriptions sub WHERE sub.user_id = s.user_id AND sub.status = 'ACTIVE' AND (sub.end_date IS NULL OR sub.end_date > ?))
                  OR EXISTS(SELECT 1 FROM user_reward_credits crd WHERE crd.user_id = s.user_id AND crd.status = 'AVAILABLE')
                ) AS has_active_plan
         FROM social_reward_claims s
         LEFT JOIN users u ON s.user_id = u.id
         ORDER BY s.claimed_at DESC
         LIMIT 500;`,
        [nowIso, nowIso]
      ),
      db.query(
        `SELECT d.user_id,
                COUNT(*) AS download_count,
                MAX(d.created_at) AS last_download_at,
                MAX(d.ip_address) AS last_ip,
                MAX(d.user_agent) AS last_ua,
                u.name AS user_name,
                u.email AS user_email,
                u.phone AS user_phone
         FROM app_download_events d
         LEFT JOIN users u ON d.user_id = u.id
         WHERE d.user_id IS NOT NULL AND d.user_id <> ''
         GROUP BY d.user_id, u.name, u.email, u.phone
         ORDER BY last_download_at DESC
         LIMIT 500;`
      ),
      db.query(
        `SELECT d.ip_address,
                COUNT(*) AS download_count,
                MAX(d.created_at) AS last_download_at,
                MAX(d.user_agent) AS last_ua
         FROM app_download_events d
         WHERE d.user_id IS NULL OR d.user_id = ''
         GROUP BY d.ip_address
         ORDER BY last_download_at DESC
         LIMIT 500;`
      ),
    ]);

    const dlRow = (dlSummaryRes.rows?.[0] || {}) as Record<string, unknown>;
    const rewRow = (rewSummaryRes.rows?.[0] || {}) as Record<string, unknown>;
    const socRow = (socialSummaryRes.rows?.[0] || {}) as Record<string, unknown>;

    const userDlStatsMap = new Map<
      string,
      {
        downloadCount: number;
        lastDownloadAt: string;
        lastIp: string;
        lastUa: string;
        userName: string | null;
        userEmail: string | null;
        userPhone: string | null;
      }
    >();
    for (const row of userDownloadsGroupedRes.rows as any[]) {
      const uid = String(row.user_id || '').trim();
      if (!uid) continue;
      userDlStatsMap.set(uid, {
        downloadCount: Number(row.download_count || 0),
        lastDownloadAt: String(row.last_download_at || ''),
        lastIp: String(row.last_ip || 'unknown'),
        lastUa: String(row.last_ua || ''),
        userName: row.user_name ? String(row.user_name) : null,
        userEmail: row.user_email ? String(row.user_email) : null,
        userPhone: row.user_phone ? String(row.user_phone) : null,
      });
    }

    // Deduplicate strictly: 1 registered userId = 1 row; 1 guest IP = 1 row
    const seenUserIds = new Set<string>();
    const combinedRows: Array<{
      id: string;
      recordType: 'app_install' | 'download';
      userId: string | null;
      userName: string | null;
      userEmail: string | null;
      userPhone: string | null;
      ipAddress: string;
      userAgent: string;
      downloadCount: number;
      rewardStatus: 'granted' | 'blocked_ip_limit' | 'revoked' | 'download_only';
      rewardType: RewardType;
      planId: string | null;
      rewardLabel: string | null;
      durationValue: number | null;
      durationUnit: RewardDurationUnit | null;
      hasActivePlan: boolean;
      createdAt: string;
      expiresAt: string | null;
    }> = [];

    for (const r of apkRewardsRes.rows as any[]) {
      const uid = r.user_id ? String(r.user_id) : '';
      if (!uid || seenUserIds.has(uid)) continue;
      seenUserIds.add(uid);
      const dlStats = userDlStatsMap.get(uid);
      const rType = coerceRewardType(r.reward_type);
      const pId = r.pass_type ? String(r.pass_type) : 'PASS_24H';
      const grantedAt = String(r.granted_at || '');
      const latestTs =
        dlStats?.lastDownloadAt && dlStats.lastDownloadAt > grantedAt ? dlStats.lastDownloadAt : grantedAt;

      combinedRows.push({
        id: String(r.id),
        recordType: 'app_install',
        userId: uid,
        userName: r.user_name ? String(r.user_name) : dlStats?.userName || null,
        userEmail: r.user_email ? String(r.user_email) : dlStats?.userEmail || null,
        userPhone: r.user_phone ? String(r.user_phone) : dlStats?.userPhone || null,
        ipAddress: String(r.ip_address || dlStats?.lastIp || 'unknown'),
        userAgent: dlStats?.lastUa || 'Android APK',
        downloadCount: dlStats ? dlStats.downloadCount : 0,
        rewardStatus:
          r.status === 'blocked_ip_limit'
            ? 'blocked_ip_limit'
            : r.status === 'revoked'
              ? 'revoked'
              : 'granted',
        rewardType: rType,
        planId: pId,
        rewardLabel: formatRewardLabel(rType, pId),
        durationValue: Number(r.duration_value || 24),
        durationUnit: coerceDurationUnit(r.duration_unit || 'hours'),
        hasActivePlan: Boolean(r.has_active_plan),
        createdAt: latestTs,
        expiresAt: r.expires_at ? String(r.expires_at) : null,
      });
    }

    for (const [uid, dlStats] of userDlStatsMap.entries()) {
      if (seenUserIds.has(uid)) continue;
      seenUserIds.add(uid);
      combinedRows.push({
        id: `dl_user_${uid}`,
        recordType: 'download',
        userId: uid,
        userName: dlStats.userName,
        userEmail: dlStats.userEmail,
        userPhone: dlStats.userPhone,
        ipAddress: dlStats.lastIp,
        userAgent: dlStats.lastUa,
        downloadCount: dlStats.downloadCount,
        rewardStatus: 'download_only',
        rewardType: 'watch_pass',
        planId: null,
        rewardLabel: null,
        durationValue: null,
        durationUnit: null,
        hasActivePlan: false,
        createdAt: dlStats.lastDownloadAt,
        expiresAt: null,
      });
    }

    for (const g of guestDownloadsGroupedRes.rows as any[]) {
      const ip = String(g.ip_address || 'unknown');
      combinedRows.push({
        id: `dl_guest_${ip}`,
        recordType: 'download',
        userId: null,
        userName: null,
        userEmail: null,
        userPhone: null,
        ipAddress: ip,
        userAgent: String(g.last_ua || ''),
        downloadCount: Number(g.download_count || 1),
        rewardStatus: 'download_only',
        rewardType: 'watch_pass',
        planId: null,
        rewardLabel: null,
        durationValue: null,
        durationUnit: null,
        hasActivePlan: false,
        createdAt: String(g.last_download_at || ''),
        expiresAt: null,
      });
    }

    const downloadAndApkRecords = combinedRows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const socialClaimRecords = (socialClaimsRes.rows as any[]).map((s) => {
      const plat = String(s.platform || 'instagram') as SocialRewardPlatform;
      const rType = coerceRewardType(s.reward_type);
      const pId = String(s.pass_type || 'PASS_24H');
      return {
        id: String(s.id),
        recordType: 'social_claim' as const,
        userId: s.user_id ? String(s.user_id) : null,
        userName: s.user_name ? String(s.user_name) : null,
        userEmail: s.user_email ? String(s.user_email) : null,
        userPhone: s.user_phone ? String(s.user_phone) : null,
        platform: plat,
        platformLabel: SOCIAL_PLATFORM_LABELS[plat] || plat,
        handleOrId: String(s.handle_or_id || ''),
        ipAddress: String(s.ip_address || 'unknown'),
        rewardStatus: (s.status === 'revoked' ? 'revoked' : 'granted') as 'granted' | 'revoked',
        rewardType: rType,
        planId: pId,
        rewardLabel: formatRewardLabel(rType, pId),
        durationValue: Number(s.duration_value || 24),
        durationUnit: coerceDurationUnit(s.duration_unit || 'hours'),
        hasActivePlan: Boolean(s.has_active_plan),
        createdAt: String(s.claimed_at || ''),
        expiresAt: s.expires_at ? String(s.expires_at) : null,
      };
    });

    return {
      summary: {
        totalDownloads: Number(dlRow.total_downloads || 0),
        apkPassesGranted: Number(rewRow.total_granted || 0),
        socialPassesGranted: Number(socRow.total_social_granted || 0),
        blockedIpLimit: Number(rewRow.blocked_ip || 0),
      },
      rules,
      downloadAndApkRecords,
      socialClaimRecords,
    };
  },
};
