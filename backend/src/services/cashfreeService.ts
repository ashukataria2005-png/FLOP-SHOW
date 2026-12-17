import crypto from 'crypto';
import { getAdapter, DbAdapter } from '../db/adapter.js';
import { adminService } from './adminService.js';
import { subscriptionService } from './subscriptionService.js';
import { watchPassService } from './watchPassService.js';
import { promoService } from './promoService.js';
import { contentRepository } from '../repositories/contentRepository.js';
import { subscriptionRepository, SubscriptionPlan } from '../repositories/subscriptionRepository.js';
import { watchPassRepository, WatchPassPlan } from '../repositories/watchPassRepository.js';
import { purchaseRepository } from '../repositories/purchaseRepository.js';
import { walletRepository } from '../repositories/walletRepository.js';
import { userRepository } from '../repositories/userRepository.js';
import { customizationConfigService } from './customizationConfigService.js';

export type CashfreeEnvironment = 'production' | 'sandbox';
export type CashfreePurpose = 'vip_plan' | 'watch_pass' | 'single_title' | 'wallet_topup';

export interface CashfreeConfig {
  enabled: boolean;
  environment: CashfreeEnvironment;
  appId: string;
  secretKey: string;
}

export interface CashfreeOrderRecord {
  order_id: string;
  user_id: string;
  purpose: CashfreePurpose;
  item_id: string | null;
  plan_name: string | null;
  content_id: string | null;
  amount_rupees: number;
  amount_paise: number;
  promo_code: string | null;
  original_amount_rupees: number | null;
  discount_percent: number | null;
  gateway: string;
  environment: CashfreeEnvironment;
  status: 'PENDING' | 'PAID' | 'FAILED';
  payment_session_id: string | null;
  cf_order_id: string | null;
  cf_payment_id: string | null;
  utr?: string | null;
  payer_upi_id?: string | null;
  customer_name?: string | null;
  customer_email?: string | null;
  customer_phone?: string | null;
  admin_id?: string | null;
  admin_note?: string | null;
  failure_reason: string | null;
  fulfilled_at: string | null;
  created_at: string;
  updated_at: string;
}

const CASHFREE_API_VERSION = '2023-08-01';

let tableInitialized = false;

async function ensureCashfreeOrdersTable(): Promise<void> {
  if (tableInitialized) return;
  const db = getAdapter();
  await db.run(`
    CREATE TABLE IF NOT EXISTS cashfree_orders (
      order_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      purpose TEXT NOT NULL,
      item_id TEXT DEFAULT NULL,
      plan_name TEXT DEFAULT NULL,
      content_id TEXT DEFAULT NULL,
      amount_rupees INTEGER NOT NULL,
      amount_paise INTEGER NOT NULL,
      promo_code TEXT DEFAULT NULL,
      original_amount_rupees INTEGER DEFAULT NULL,
      discount_percent INTEGER DEFAULT NULL,
      gateway TEXT NOT NULL DEFAULT 'cashfree',
      environment TEXT NOT NULL DEFAULT 'production',
      status TEXT NOT NULL DEFAULT 'PENDING',
      payment_session_id TEXT DEFAULT NULL,
      cf_order_id TEXT DEFAULT NULL,
      cf_payment_id TEXT DEFAULT NULL,
      utr TEXT DEFAULT NULL,
      payer_upi_id TEXT DEFAULT NULL,
      customer_name TEXT DEFAULT NULL,
      customer_email TEXT DEFAULT NULL,
      customer_phone TEXT DEFAULT NULL,
      admin_id TEXT DEFAULT NULL,
      admin_note TEXT DEFAULT NULL,
      failure_reason TEXT DEFAULT NULL,
      fulfilled_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  const migrations = [
    `ALTER TABLE cashfree_orders ADD COLUMN IF NOT EXISTS utr TEXT DEFAULT NULL;`,
    `ALTER TABLE cashfree_orders ADD COLUMN IF NOT EXISTS payer_upi_id TEXT DEFAULT NULL;`,
    `ALTER TABLE cashfree_orders ADD COLUMN IF NOT EXISTS customer_name TEXT DEFAULT NULL;`,
    `ALTER TABLE cashfree_orders ADD COLUMN IF NOT EXISTS customer_email TEXT DEFAULT NULL;`,
    `ALTER TABLE cashfree_orders ADD COLUMN IF NOT EXISTS customer_phone TEXT DEFAULT NULL;`,
    `ALTER TABLE cashfree_orders ADD COLUMN IF NOT EXISTS admin_id TEXT DEFAULT NULL;`,
    `ALTER TABLE cashfree_orders ADD COLUMN IF NOT EXISTS admin_note TEXT DEFAULT NULL;`,
  ];
  for (const sql of migrations) {
    await db.run(sql).catch(() => {});
  }
  tableInitialized = true;
}

function getCashfreeBaseUrl(env: CashfreeEnvironment): string {
  return env === 'sandbox' ? 'https://sandbox.cashfree.com/pg' : 'https://api.cashfree.com/pg';
}

async function fetchCashfreePaymentDetails(
  env: CashfreeEnvironment,
  cfg: { appId: string; secretKey: string },
  orderId: string
): Promise<{ cfPaymentId: string | null; utr: string | null; payerUpiId: string | null }> {
  try {
    const res = await fetch(`${getCashfreeBaseUrl(env)}/orders/${encodeURIComponent(orderId)}/payments`, {
      method: 'GET',
      headers: {
        'x-api-version': CASHFREE_API_VERSION,
        'x-client-id': cfg.appId,
        'x-client-secret': cfg.secretKey,
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return { cfPaymentId: null, utr: null, payerUpiId: null };
    const list = (await res.json().catch(() => [])) as any;
    const payments: any[] = Array.isArray(list) ? list : Array.isArray(list?.data) ? list.data : [];
    if (payments.length === 0) return { cfPaymentId: null, utr: null, payerUpiId: null };
    const target =
      payments.find(p => String(p?.payment_status || '').toUpperCase() === 'SUCCESS') || payments[0];
    const cfPaymentId = target?.cf_payment_id ? String(target.cf_payment_id).trim() : null;
    const utr = target?.bank_reference ? String(target.bank_reference).trim() : null;
    const payerUpiId =
      target?.payment_method?.upi?.upi_id || target?.payment_method?.upi?.vpa
        ? String(target.payment_method.upi.upi_id || target.payment_method.upi.vpa).trim()
        : null;
    return {
      cfPaymentId: cfPaymentId || null,
      utr: utr || null,
      payerUpiId: payerUpiId || null,
    };
  } catch {
    return { cfPaymentId: null, utr: null, payerUpiId: null };
  }
}

function normalizePurpose(raw?: string | null): CashfreePurpose {
  const s = (raw || '').trim().toLowerCase();
  if (s === 'subscription' || s === 'vip_plan' || s === 'vip') return 'vip_plan';
  if (s === 'watch_pass' || s === 'watchpass') return 'watch_pass';
  if (s === 'wallet_topup' || s === 'wallet' || s === 'recharge') return 'wallet_topup';
  return 'single_title';
}

export function validateRealIndianMobile(phone?: string | null): string | null {
  const digits = String(phone || '').replace(/\D/g, '');
  const normalized = digits.length >= 10 ? digits.slice(-10) : digits;
  if (!/^[6-9]\d{9}$/.test(normalized)) return null;
  if (/^(\d)\1{9}$/.test(normalized)) return null;
  return normalized;
}

export function sanitizeCashfreeCredential(raw?: string | null): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/^[\s'"]+|[\s'"]+$/g, '').trim();
}

export function detectEnvironmentMismatch(
  appId: string,
  environment: CashfreeEnvironment
): string | null {
  const cleanId = sanitizeCashfreeCredential(appId);
  if (!cleanId) return null;
  const isTestKey = /^TEST/i.test(cleanId);
  if (isTestKey && environment === 'production') {
    return 'Environment mismatch: Your App ID starts with "TEST" (Sandbox key), while Environment is set to Production. Switch to Sandbox / Test or use Live Production keys.';
  }
  if (!isTestKey && environment === 'sandbox') {
    return 'Environment mismatch: Your App ID does not start with "TEST" (Live Production key), while Environment is set to Sandbox / Test. Switch to Production or use TEST... Sandbox keys.';
  }
  return null;
}

function buildCashfreeUpstreamError(
  cfStatus: number,
  cfJson: any,
  appId: string,
  environment: CashfreeEnvironment,
  fallbackMsg: string
): Error {
  const cfCode = cfJson?.code ? String(cfJson.code) : '';
  const cfType = cfJson?.type ? String(cfJson.type) : '';
  const cfMsg = cfJson?.message ? String(cfJson.message) : fallbackMsg;

  console.error('[Cashfree] Upstream API error:', {
    status: cfStatus,
    environment,
    appIdPrefix: appId ? appId.slice(0, 6) : '',
    code: cfCode || undefined,
    type: cfType || undefined,
    message: cfMsg,
  });

  const mismatch = detectEnvironmentMismatch(appId, environment);
  const isAuthError =
    cfStatus === 401 ||
    cfStatus === 403 ||
    cfCode === 'authentication_failed' ||
    cfType === 'authentication_error';

  if (isAuthError) {
    const actionable =
      mismatch ||
      `Gateway authentication failed (${cfCode || `HTTP ${cfStatus}`}: ${cfMsg}). Please check App ID, Secret Key, Sandbox/Production environment match, and Cashfree Dashboard -> Developers -> IP Whitelist.`;
    const err = new Error(actionable);
    // Never forward upstream 401 to client (401 is reserved for user session auth)
    (err as any).statusCode = 502;
    return err;
  }

  const err = new Error(cfMsg || fallbackMsg);
  (err as any).statusCode = cfStatus >= 400 && cfStatus < 500 ? 400 : 502;
  return err;
}

export const cashfreeService = {
  async getConfig(options: { includeSecrets?: boolean } = {}): Promise<CashfreeConfig> {
    const settings = await adminService.getSettings();
    const enabled = settings.cashfree_enabled === 'true';
    const environment: CashfreeEnvironment =
      settings.cashfree_environment === 'sandbox' ? 'sandbox' : 'production';
    const appId = sanitizeCashfreeCredential(settings.cashfree_app_id || process.env.CASHFREE_APP_ID || '');
    const secretKey = sanitizeCashfreeCredential(settings.cashfree_secret_key || process.env.CASHFREE_SECRET_KEY || '');

    return {
      enabled,
      environment,
      appId: options.includeSecrets ? appId : '',
      secretKey: options.includeSecrets ? secretKey : '',
    };
  },

  async getAdminMaskedConfig(): Promise<{
    enabled: boolean;
    environment: CashfreeEnvironment;
    appId: string;
    hasSecretKey: boolean;
    secretKeyPreview: string;
  }> {
    const cfg = await this.getConfig({ includeSecrets: true });
    const masked =
      cfg.secretKey.length > 8
        ? `${cfg.secretKey.slice(0, 4)}••••••••${cfg.secretKey.slice(-4)}`
        : cfg.secretKey
          ? '••••••••'
          : '';
    return {
      enabled: cfg.enabled,
      environment: cfg.environment,
      appId: cfg.appId,
      hasSecretKey: Boolean(cfg.secretKey),
      secretKeyPreview: masked,
    };
  },

  async updateAdminConfig(input: {
    enabled?: boolean;
    environment?: CashfreeEnvironment;
    appId?: string;
    secretKey?: string;
  }) {
    const updates: Record<string, string> = {};
    if (typeof input.enabled === 'boolean') {
      updates.cashfree_enabled = input.enabled ? 'true' : 'false';
    }
    if (input.environment === 'sandbox' || input.environment === 'production') {
      updates.cashfree_environment = input.environment;
    }
    if (typeof input.appId === 'string') {
      updates.cashfree_app_id = sanitizeCashfreeCredential(input.appId);
    }
    if (typeof input.secretKey === 'string') {
      const cleanedSecret = sanitizeCashfreeCredential(input.secretKey);
      if (cleanedSecret && !cleanedSecret.includes('••••')) {
        updates.cashfree_secret_key = cleanedSecret;
      }
    }

    if (Object.keys(updates).length > 0) {
      await adminService.updateSettings(updates);
    }
    return this.getAdminMaskedConfig();
  },

  async testConnection(override?: {
    environment?: CashfreeEnvironment;
    appId?: string;
    secretKey?: string;
  }): Promise<{
    connected: boolean;
    environment: CashfreeEnvironment;
    httpStatus: number;
    mismatchWarning: string | null;
    code?: string;
    type?: string;
    message: string;
  }> {
    const saved = await this.getConfig({ includeSecrets: true });
    const environment: CashfreeEnvironment =
      override?.environment === 'sandbox'
        ? 'sandbox'
        : override?.environment === 'production'
          ? 'production'
          : saved.environment;
    const appId =
      typeof override?.appId === 'string' && sanitizeCashfreeCredential(override.appId)
        ? sanitizeCashfreeCredential(override.appId)
        : saved.appId;
    const rawOverrideSecret =
      typeof override?.secretKey === 'string' ? sanitizeCashfreeCredential(override.secretKey) : '';
    const secretKey =
      rawOverrideSecret && !rawOverrideSecret.includes('••••') ? rawOverrideSecret : saved.secretKey;

    if (!appId || !secretKey) {
      return {
        connected: false,
        environment,
        httpStatus: 400,
        mismatchWarning: null,
        message: 'Cashfree App ID and Secret Key are required before testing the connection.',
      };
    }

    const mismatchWarning = detectEnvironmentMismatch(appId, environment);
    const endpoint = `${getCashfreeBaseUrl(environment)}/orders?limit=1`;

    try {
      const res = await fetch(endpoint, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          'x-api-version': CASHFREE_API_VERSION,
          'x-client-id': appId,
          'x-client-secret': secretKey,
        },
        signal: AbortSignal.timeout(10000),
      });

      const body = (await res.json().catch(() => ({}))) as any;
      const cfCode = body?.code ? String(body.code) : undefined;
      const cfType = body?.type ? String(body.type) : undefined;
      const cfMsg = body?.message ? String(body.message) : '';

      const isAuthFailure =
        res.status === 401 ||
        res.status === 403 ||
        cfCode === 'authentication_failed' ||
        cfType === 'authentication_error';

      if (isAuthFailure) {
        console.error('[Cashfree TestConnection] Auth rejected:', {
          status: res.status,
          environment,
          appIdPrefix: appId.slice(0, 6),
          code: cfCode,
          type: cfType,
          message: cfMsg,
        });
        return {
          connected: false,
          environment,
          httpStatus: res.status,
          mismatchWarning,
          code: cfCode,
          type: cfType,
          message:
            mismatchWarning ||
            (res.status === 403
              ? `Cashfree rejected access (HTTP 403: ${cfMsg || 'Forbidden'}). Check Cashfree Dashboard -> Developers -> IP Whitelist and verify your Secret Key.`
              : `Cashfree authentication failed (${cfCode || `HTTP ${res.status}`}: ${cfMsg || 'Invalid Client ID / Secret Key'}). Check keys and Sandbox vs Production mode.`),
        };
      }

      if (mismatchWarning) {
        return {
          connected: false,
          environment,
          httpStatus: res.status,
          mismatchWarning,
          code: cfCode,
          type: cfType,
          message: mismatchWarning,
        };
      }

      return {
        connected: true,
        environment,
        httpStatus: res.status,
        mismatchWarning: null,
        code: cfCode,
        type: cfType,
        message: `Connected to Cashfree ${environment.toUpperCase()} PG (${CASHFREE_API_VERSION}) cleanly! Credentials verified.`,
      };
    } catch (err: any) {
      return {
        connected: false,
        environment,
        httpStatus: 504,
        mismatchWarning,
        message: `Network error reaching Cashfree ${environment}: ${err?.message || 'Timeout'}`,
      };
    }
  },

  async createOrder(
    user: { id: string; name?: string; email?: string; phone?: string },
    input: {
      purpose?: string;
      planId?: string | null;
      contentId?: string | null;
      amount?: number;
      promoCode?: string | null;
      customerPhone?: string | null;
      frontendOrigin?: string;
      backendOrigin?: string;
    }
  ): Promise<{
    orderId: string;
    paymentSessionId: string;
    environment: CashfreeEnvironment;
    amountRupees: number;
    customerPhone: string;
  }> {
    await ensureCashfreeOrdersTable();

    const cfg = await this.getConfig({ includeSecrets: true });
    if (!cfg.enabled) {
      const err = new Error('Cashfree payment gateway is currently disabled by administrator.');
      (err as any).statusCode = 400;
      throw err;
    }
    if (!cfg.appId || !cfg.secretKey) {
      const err = new Error('Cashfree credentials (App ID / Secret Key) are not configured.');
      (err as any).statusCode = 500;
      throw err;
    }

    const inputValidPhone = validateRealIndianMobile(input.customerPhone);
    if (input.customerPhone && String(input.customerPhone).trim() && !inputValidPhone) {
      const err = new Error('Please enter a valid 10-digit Indian mobile number (starting with 6-9).');
      (err as any).statusCode = 400;
      throw err;
    }

    const existingUserPhone = validateRealIndianMobile(user.phone);
    const verifiedPhone = inputValidPhone || existingUserPhone;
    if (!verifiedPhone) {
      const err = new Error('A valid 10-digit Indian mobile number is required to initiate payment.');
      (err as any).statusCode = 400;
      throw err;
    }

    if (inputValidPhone && inputValidPhone !== existingUserPhone) {
      await userRepository.updatePhone(user.id, inputValidPhone, new Date().toISOString()).catch(() => {});
    }

    const purpose = normalizePurpose(input.purpose);
    let itemId: string | null = null;
    let planName: string | null = null;
    let finalContentId: string | null = null;
    let amountRupees = 0;
    let promoCategory: 'single_title' | 'watch_pass' | 'vip' | 'all' = 'all';

    if (purpose === 'vip_plan') {
      promoCategory = 'vip';
      const subPlan = ((input.planId || 'MONTHLY').trim() || 'MONTHLY') as SubscriptionPlan;
      const planCfg = await subscriptionService.getPlanConfig(subPlan);
      itemId = subPlan;
      planName = planCfg.name;
      amountRupees = planCfg.priceRupees;

      // Authoritative Server-Side Upgrade Discount Check (Single-Title -> VIP)
      if (subPlan === 'MONTHLY' || subPlan === '3_MONTHS' || subPlan === 'YEARLY') {
        const upgradeOffer = await customizationConfigService
          .getUpgradeOfferForUser(user.id, subPlan)
          .catch(() => null);
        if (upgradeOffer?.eligible && upgradeOffer.discountRupees > 0) {
          amountRupees = upgradeOffer.finalVipPriceRupees;
          planName = `${planCfg.name} (Upgrade Offer -₹${upgradeOffer.discountRupees})`;
        }
      }
    } else if (purpose === 'watch_pass') {
      promoCategory = 'watch_pass';
      const passPlan = ((input.planId || 'PASS_7D').trim() || 'PASS_7D') as WatchPassPlan;
      const planCfg = await watchPassService.getPlanConfig(passPlan);
      itemId = passPlan;
      planName = planCfg.name;
      amountRupees = planCfg.priceRupees;
      if (input.contentId && input.contentId.trim()) {
        const c = await contentRepository.findByIdOrSlug(input.contentId.trim());
        if (c) finalContentId = c.id;
      }
    } else if (purpose === 'wallet_topup') {
      const parsed = Math.round(Number(input.amount || 0));
      if (!Number.isFinite(parsed) || parsed < 10 || parsed > 10000) {
        const err = new Error('Wallet top-up amount must be between ₹10 and ₹10,000.');
        (err as any).statusCode = 400;
        throw err;
      }
      itemId = 'wallet_topup';
      planName = `Wallet Recharge (₹${parsed})`;
      amountRupees = parsed;
    } else {
      // single_title
      promoCategory = 'single_title';
      const cid = (input.contentId || input.planId || '').trim();
      if (!cid) {
        const err = new Error('Content ID is required for single-title purchase.');
        (err as any).statusCode = 400;
        throw err;
      }
      const targetContent = await contentRepository.findByIdOrSlug(cid);
      if (!targetContent) {
        const err = new Error('Content not found for purchase.');
        (err as any).statusCode = 404;
        throw err;
      }
      finalContentId = targetContent.id;
      itemId = targetContent.id;
      planName = targetContent.title;
      const settings = await adminService.getSettings();
      const defaultMovie = parseInt(settings.per_movie_price || '30', 10) || 30;
      const defaultSeries = parseInt(settings.per_series_price || '35', 10) || 35;
      amountRupees =
        targetContent.priceRupees ??
        (targetContent.price > 0
          ? Math.round(targetContent.price / 100)
          : targetContent.type === 'SERIES'
            ? defaultSeries
            : defaultMovie);
    }

    const originalAmountRupees = amountRupees;
    let appliedPromoCode: string | null = null;
    let discountPercentApplied: number | null = null;

    if (purpose !== 'wallet_topup' && input.promoCode && input.promoCode.trim()) {
      const promoRes = await promoService.validatePromoForCheckout(user.id, input.promoCode.trim(), originalAmountRupees, promoCategory);
      if (promoRes.valid && promoRes.discountAmountRupees > 0) {
        amountRupees = promoRes.finalAmountRupees;
        appliedPromoCode = promoRes.code;
        discountPercentApplied = promoRes.discountPercent;
      }
    }

    if (!Number.isFinite(amountRupees) || amountRupees < 1) {
      const err = new Error('Final payable amount must be at least ₹1 for Cashfree checkout.');
      (err as any).statusCode = 400;
      throw err;
    }

    const orderId = `FS_${Date.now()}_${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const now = new Date().toISOString();
    const amountPaise = Math.round(amountRupees * 100);
    const customerName = (user.name || 'Flopshow User').trim().slice(0, 80);
    const customerEmail = user.email && user.email.includes('@') ? user.email.trim() : 'support@flopshow.tv';

    const db = getAdapter();
    await db.run(
      `INSERT INTO cashfree_orders (
         order_id, user_id, purpose, item_id, plan_name, content_id,
         amount_rupees, amount_paise, promo_code, original_amount_rupees, discount_percent,
         gateway, environment, status, customer_name, customer_email, customer_phone, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'cashfree', ?, 'PENDING', ?, ?, ?, ?, ?);`,
      [
        orderId,
        user.id,
        purpose,
        itemId,
        planName,
        finalContentId,
        amountRupees,
        amountPaise,
        appliedPromoCode,
        originalAmountRupees,
        discountPercentApplied,
        cfg.environment,
        customerName,
        customerEmail,
        verifiedPhone,
        now,
        now,
      ]
    );

    const rawOrigin = (input.frontendOrigin || process.env.FRONTEND_URL || '').trim();
    const isLocalOrigin = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(rawOrigin);
    const publicFrontendOrigin = (
      rawOrigin && !isLocalOrigin ? rawOrigin : 'https://mystakeindia.com'
    ).replace(/\/+$/, '');

    const cfEndpoint = `${getCashfreeBaseUrl(cfg.environment)}/orders`;
    const cfPayload = {
      order_id: orderId,
      order_amount: amountRupees,
      order_currency: 'INR',
      customer_details: {
        customer_id: String(user.id).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48) || 'user_1',
        customer_name: customerName,
        customer_email: customerEmail,
        customer_phone: verifiedPhone,
      },
      order_meta: {
        return_url: `${publicFrontendOrigin}/payment/cashfree/callback?order_id={order_id}`,
        notify_url: `${publicFrontendOrigin}/api/payments/cashfree/webhook`,
      },
      order_note: `${purpose}:${planName || itemId || orderId}`.slice(0, 180),
    };

    let cfRes: globalThis.Response;
    try {
      cfRes = await fetch(cfEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-version': CASHFREE_API_VERSION,
          'x-client-id': cfg.appId,
          'x-client-secret': cfg.secretKey,
        },
        body: JSON.stringify(cfPayload),
        signal: AbortSignal.timeout(12000),
      });
    } catch (netErr: any) {
      await db.run(
        `UPDATE cashfree_orders SET status = 'FAILED', failure_reason = ?, updated_at = ? WHERE order_id = ?;`,
        [String(netErr?.message || 'Cashfree request network error').slice(0, 240), new Date().toISOString(), orderId]
      ).catch(() => {});
      throw netErr;
    }

    const cfJson = (await cfRes.json().catch(() => ({}))) as any;
    if (!cfRes.ok || !cfJson?.payment_session_id) {
      await db.run(
        `UPDATE cashfree_orders SET status = 'FAILED', failure_reason = ?, updated_at = ? WHERE order_id = ?;`,
        [cfJson?.message || `Cashfree HTTP ${cfRes.status}`, new Date().toISOString(), orderId]
      );
      throw buildCashfreeUpstreamError(
        cfRes.status,
        cfJson,
        cfg.appId,
        cfg.environment,
        'Failed to create payment session. Please retry or contact support.'
      );
    }

    await db.run(
      `UPDATE cashfree_orders SET payment_session_id = ?, cf_order_id = ?, updated_at = ? WHERE order_id = ?;`,
      [String(cfJson.payment_session_id), cfJson.cf_order_id ? String(cfJson.cf_order_id) : null, new Date().toISOString(), orderId]
    );

    return {
      orderId,
      paymentSessionId: String(cfJson.payment_session_id),
      environment: cfg.environment,
      amountRupees,
      customerPhone: verifiedPhone,
    };
  },

  async ensureOrderEntitlement(
    order: CashfreeOrderRecord,
    cfDetails: { cfOrderId?: string | null; cfPaymentId?: string | null; adminId?: string | null; adminNote?: string | null },
    txAdapter: DbAdapter
  ): Promise<{ granted: boolean; message: string }> {
    const now = new Date().toISOString();

    if (order.purpose === 'vip_plan') {
      const { rows: existingSubRef } = await txAdapter.query(
        `SELECT id FROM subscriptions WHERE payment_reference = ? LIMIT 1;`,
        [order.order_id]
      );
      if (existingSubRef.length > 0) {
        return {
          granted: false,
          message: `VIP Subscription (${order.plan_name || order.item_id || 'MONTHLY'}) already active.`,
        };
      }

      const plan = ((order.item_id || 'MONTHLY') as SubscriptionPlan);
      const durationDays = plan === 'YEARLY' ? 365 : plan === '3_MONTHS' ? 90 : plan === 'WEEKLY' ? 7 : 30;
      const existingActive = await subscriptionRepository.getUserActiveSubscription(order.user_id, txAdapter);
      const nowMs = Date.now();
      const existingEndMs = existingActive?.end_date ? new Date(existingActive.end_date).getTime() : 0;
      const baseMs = existingEndMs > nowMs ? existingEndMs : nowMs;
      const startDate = existingActive?.start_date || now;
      const endDate = new Date(baseMs + durationDays * 24 * 60 * 60 * 1000).toISOString();

      await subscriptionRepository.createSubscription(
        {
          id: `sub_cf_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
          userId: order.user_id,
          plan,
          status: 'ACTIVE',
          amountPaid: order.amount_rupees,
          paymentMethod: cfDetails.adminId ? 'ADMIN_GRANT' : 'GATEWAY',
          paymentReference: order.order_id,
          adminId: cfDetails.adminId || 'CASHFREE_PG',
          adminNote: cfDetails.adminNote || `Verified via Cashfree PG (${cfDetails.cfPaymentId || order.cf_payment_id || order.order_id})`,
          submittedAt: order.created_at,
          activatedAt: now,
          startDate,
          endDate,
        },
        txAdapter
      );
      return {
        granted: true,
        message: `VIP Subscription (${order.plan_name || plan}) activated until ${new Date(endDate).toLocaleDateString('en-IN')}!`,
      };
    }

    if (order.purpose === 'watch_pass') {
      const { rows: existingPassRef } = await txAdapter.query(
        `SELECT id FROM watch_passes WHERE payment_reference = ? LIMIT 1;`,
        [order.order_id]
      );
      if (existingPassRef.length > 0) {
        return {
          granted: false,
          message: `Watch Pass (${order.plan_name || order.item_id || 'PASS'}) already active.`,
        };
      }

      const plan = ((order.item_id || 'PASS_7D') as WatchPassPlan);
      const durationMap: Record<string, number> = {
        PASS_24H: 1,
        PASS_3D: 3,
        PASS_7D: 7,
        PASS_15D: 15,
        PASS_30D: 30,
      };
      const durationDays = durationMap[plan] || 1;
      const existingPass = await watchPassRepository.getUserActivePass(
        order.user_id,
        order.content_id || undefined
      );
      const nowMs = Date.now();
      const existingPassEndMs = existingPass?.expires_at ? new Date(existingPass.expires_at).getTime() : 0;
      const baseMs = existingPassEndMs > nowMs ? existingPassEndMs : nowMs;
      const expiresAt = new Date(baseMs + durationDays * 24 * 60 * 60 * 1000).toISOString();

      await watchPassRepository.createPass(
        {
          id: `wpass_cf_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
          userId: order.user_id,
          contentId: order.content_id || null,
          plan,
          durationDays,
          amountPaid: order.amount_rupees,
          status: 'ACTIVE',
          paymentMethod: cfDetails.adminId ? 'ADMIN_GRANT' : 'GATEWAY',
          paymentReference: order.order_id,
          adminId: cfDetails.adminId || 'CASHFREE_PG',
          adminNote: cfDetails.adminNote || `Verified via Cashfree PG (${cfDetails.cfPaymentId || order.cf_payment_id || order.order_id})`,
          submittedAt: order.created_at,
          activatedAt: now,
          expiresAt,
        },
        txAdapter
      );
      return {
        granted: true,
        message: `Watch Pass (${order.plan_name || plan}) activated!`,
      };
    }

    if (order.purpose === 'wallet_topup') {
      const alreadyCredited = await walletRepository.isReferenceProcessed(order.order_id, txAdapter);
      if (!alreadyCredited) {
        await walletRepository.createWallet(order.user_id, 0, now, txAdapter);
        const currentBal = await walletRepository.getBalance(order.user_id, txAdapter);
        const nextBal = currentBal + order.amount_paise;
        await walletRepository.updateBalance(order.user_id, nextBal, now, txAdapter);
        await walletRepository.addTransaction(
          {
            id: `tx_cf_${crypto.randomUUID()}`,
            userId: order.user_id,
            type: 'RECHARGE',
            amount: order.amount_paise,
            balanceAfter: nextBal,
            description: `Cashfree Wallet Top-up (₹${order.amount_rupees})`,
            referenceId: order.order_id,
            createdAt: now,
          },
          txAdapter
        );
        return {
          granted: true,
          message: `₹${order.amount_rupees} added to your Wallet via Cashfree!`,
        };
      }
      return {
        granted: false,
        message: `Wallet Top-up (₹${order.amount_rupees}) already credited.`,
      };
    }

    // single_title (Movie or Series 30-day unlock)
    const rawContentRef = String(order.content_id || order.item_id || '').trim();
    if (!rawContentRef) {
      return {
        granted: false,
        message: `Order ${order.order_id} has no content_id/item_id.`,
      };
    }

    const canonicalContentId = await purchaseRepository.resolveCanonicalContentId(rawContentRef, txAdapter);
    const { rows: existingActive } = await txAdapter.query(
      `SELECT id, content_id, expires_at FROM purchases
       WHERE user_id = ?
         AND (content_id = ? OR content_id = ?)
         AND status = 'COMPLETED'
         AND expires_at IS NOT NULL
         AND expires_at > ?
       LIMIT 1;`,
      [order.user_id, canonicalContentId, rawContentRef, now]
    );

    if (existingActive.length > 0 && (existingActive[0] as any).content_id === canonicalContentId) {
      return {
        granted: false,
        message: `Title "${order.plan_name || canonicalContentId}" is already unlocked.`,
      };
    }

    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    await purchaseRepository.createPurchase(
      {
        id: `pur_cf_${crypto.randomUUID()}`,
        userId: order.user_id,
        contentId: canonicalContentId,
        amountPaid: order.amount_paise,
        status: 'COMPLETED',
        purchasedAt: now,
        expiresAt,
      },
      txAdapter
    );

    return {
      granted: true,
      message: `Unlocked "${order.plan_name || canonicalContentId}" for 30 days!`,
    };
  },

  async fulfillPaidOrder(
    orderId: string,
    cfDetails: {
      cfOrderId?: string | null;
      cfPaymentId?: string | null;
      utr?: string | null;
      payerUpiId?: string | null;
      adminId?: string | null;
      adminNote?: string | null;
    } = {}
  ): Promise<{
    alreadyFulfilled: boolean;
    order: CashfreeOrderRecord;
    message: string;
  }> {
    await ensureCashfreeOrdersTable();
    const db = getAdapter();
    const now = new Date().toISOString();

    return db.transaction(async (txAdapter: DbAdapter) => {
      const { rows } = await txAdapter.query(`SELECT * FROM cashfree_orders WHERE order_id = ?;`, [orderId]);
      const order = rows[0] as CashfreeOrderRecord | undefined;
      if (!order) {
        const err = new Error(`Cashfree order "${orderId}" not found.`);
        (err as any).statusCode = 404;
        throw err;
      }

      if (order.status === 'PAID' && order.fulfilled_at) {
        if (cfDetails.cfOrderId || cfDetails.cfPaymentId || cfDetails.utr || cfDetails.payerUpiId) {
          await txAdapter.run(
            `UPDATE cashfree_orders
             SET cf_order_id = COALESCE(cf_order_id, ?),
                 cf_payment_id = COALESCE(cf_payment_id, ?),
                 utr = COALESCE(utr, ?),
                 payer_upi_id = COALESCE(payer_upi_id, ?),
                 updated_at = ?
             WHERE order_id = ?;`,
            [
              cfDetails.cfOrderId || null,
              cfDetails.cfPaymentId || null,
              cfDetails.utr || null,
              cfDetails.payerUpiId || null,
              now,
              orderId,
            ]
          );
        }
        const verified = await this.ensureOrderEntitlement(order, cfDetails, txAdapter);
        return {
          alreadyFulfilled: !verified.granted,
          order,
          message: verified.granted ? verified.message : 'Payment already verified and access activated.',
        };
      }

      // Atomic idempotency guard: only transition non-PAID rows once
      const updatedCount = await txAdapter.run(
        `UPDATE cashfree_orders
         SET status = 'PAID',
             cf_order_id = COALESCE(?, cf_order_id),
             cf_payment_id = COALESCE(?, cf_payment_id),
             utr = COALESCE(?, utr),
             payer_upi_id = COALESCE(?, payer_upi_id),
             admin_id = COALESCE(?, admin_id),
             admin_note = COALESCE(?, admin_note),
             failure_reason = NULL,
             fulfilled_at = COALESCE(fulfilled_at, ?),
             updated_at = ?
         WHERE order_id = ? AND status != 'PAID';`,
        [
          cfDetails.cfOrderId || null,
          cfDetails.cfPaymentId || null,
          cfDetails.utr || null,
          cfDetails.payerUpiId || null,
          cfDetails.adminId || null,
          cfDetails.adminNote || null,
          now,
          now,
          orderId,
        ]
      );

      if (updatedCount === 0) {
        const { rows: reread } = await txAdapter.query(`SELECT * FROM cashfree_orders WHERE order_id = ?;`, [orderId]);
        const currentOrder = (reread[0] as CashfreeOrderRecord) || order;
        if (!currentOrder.fulfilled_at) {
          await txAdapter.run(
            `UPDATE cashfree_orders SET fulfilled_at = ?, updated_at = ? WHERE order_id = ?;`,
            [now, now, orderId]
          );
        }
        const verified = await this.ensureOrderEntitlement(currentOrder, cfDetails, txAdapter);
        return {
          alreadyFulfilled: !verified.granted,
          order: currentOrder,
          message: verified.granted ? verified.message : 'Payment already verified and access activated.',
        };
      }

      if (order.promo_code) {
        try {
          await promoService.applyApprovedPromoRedemption(
            {
              paymentRequestId: order.order_id,
              userId: order.user_id,
              promoCode: order.promo_code,
              productType:
                order.purpose === 'vip_plan'
                  ? 'SUBSCRIPTION'
                  : order.purpose === 'watch_pass'
                    ? 'WATCH_PASS'
                    : 'MOVIE',
              planName: order.plan_name,
              originalPriceRupees: order.original_amount_rupees || order.amount_rupees,
              discountPercent: order.discount_percent || 0,
              amountPaidRupees: order.amount_rupees,
              contentId: order.content_id,
            },
            txAdapter
          );
        } catch (promoErr) {
          console.error('[Cashfree] Failed to log promo redemption:', promoErr);
        }
      }

      const entitlement = await this.ensureOrderEntitlement(order, cfDetails, txAdapter);
      const { rows: updatedRows } = await txAdapter.query(`SELECT * FROM cashfree_orders WHERE order_id = ?;`, [orderId]);
      return {
        alreadyFulfilled: false,
        order: (updatedRows[0] as CashfreeOrderRecord) || order,
        message: entitlement.message,
      };
    });
  },

  async verifyOrder(
    orderId: string,
    requestingUserId?: string
  ): Promise<{
    success: boolean;
    status: 'PAID' | 'PENDING' | 'FAILED';
    alreadyFulfilled?: boolean;
    message: string;
    order?: CashfreeOrderRecord;
  }> {
    await ensureCashfreeOrdersTable();
    const db = getAdapter();
    const { rows } = await db.query(`SELECT * FROM cashfree_orders WHERE order_id = ?;`, [orderId]);
    const localOrder = rows[0] as CashfreeOrderRecord | undefined;

    if (!localOrder) {
      const err = new Error('Order not found.');
      (err as any).statusCode = 404;
      throw err;
    }

    if (requestingUserId && localOrder.user_id !== requestingUserId) {
      const err = new Error('You are not authorized to verify this order.');
      (err as any).statusCode = 403;
      throw err;
    }

    if (localOrder.status === 'PAID' && localOrder.fulfilled_at) {
      let enrichedOrder = localOrder;
      if (!localOrder.utr || !localOrder.payer_upi_id) {
        const cfgForBackfill = await this.getConfig({ includeSecrets: true }).catch(() => null);
        if (cfgForBackfill?.appId && cfgForBackfill?.secretKey) {
          const envForBackfill = localOrder.environment || cfgForBackfill.environment;
          const extra = await fetchCashfreePaymentDetails(envForBackfill, cfgForBackfill, orderId);
          if (extra.utr || extra.payerUpiId || extra.cfPaymentId) {
            await db.run(
              `UPDATE cashfree_orders
               SET cf_payment_id = COALESCE(cf_payment_id, ?),
                   utr = COALESCE(utr, ?),
                   payer_upi_id = COALESCE(payer_upi_id, ?),
                   updated_at = ?
               WHERE order_id = ?;`,
              [extra.cfPaymentId, extra.utr, extra.payerUpiId, new Date().toISOString(), orderId]
            ).catch(() => {});
            enrichedOrder = {
              ...localOrder,
              cf_payment_id: localOrder.cf_payment_id || extra.cfPaymentId,
              utr: localOrder.utr || extra.utr,
              payer_upi_id: localOrder.payer_upi_id || extra.payerUpiId,
            };
          }
        }
      }
      return {
        success: true,
        status: 'PAID',
        alreadyFulfilled: true,
        message: 'Payment Successful — Access Activated!',
        order: enrichedOrder,
      };
    }

    const cfg = await this.getConfig({ includeSecrets: true });
    if (!cfg.appId || !cfg.secretKey) {
      throw new Error('Cashfree credentials missing on server.');
    }
    const envToUse = localOrder.environment || cfg.environment;

    const cfEndpoint = `${getCashfreeBaseUrl(envToUse)}/orders/${encodeURIComponent(orderId)}`;
    const cfRes = await fetch(cfEndpoint, {
      method: 'GET',
      headers: {
        'x-api-version': CASHFREE_API_VERSION,
        'x-client-id': cfg.appId,
        'x-client-secret': cfg.secretKey,
      },
      signal: AbortSignal.timeout(12000),
    });

    const cfData = (await cfRes.json().catch(() => ({}))) as any;
    if (!cfRes.ok) {
      throw buildCashfreeUpstreamError(
        cfRes.status,
        cfData,
        cfg.appId,
        envToUse,
        `Failed to verify payment (HTTP ${cfRes.status}).`
      );
    }

    const orderStatus = String(cfData?.order_status || '').toUpperCase();
    if (orderStatus === 'PAID') {
      const paymentDetails = await fetchCashfreePaymentDetails(envToUse, cfg, orderId);
      const fulfilled = await this.fulfillPaidOrder(orderId, {
        cfOrderId: cfData?.cf_order_id ? String(cfData.cf_order_id) : null,
        cfPaymentId:
          paymentDetails.cfPaymentId ||
          (cfData?.payment_completion_time ? String(cfData.cf_order_id || orderId) : null),
        utr: paymentDetails.utr,
        payerUpiId: paymentDetails.payerUpiId,
      });
      return {
        success: true,
        status: 'PAID',
        alreadyFulfilled: fulfilled.alreadyFulfilled,
        message: fulfilled.message,
        order: fulfilled.order,
      };
    }

    if (orderStatus === 'EXPIRED' || orderStatus === 'TERMINATED' || orderStatus === 'CANCELLED') {
      await db.run(
        `UPDATE cashfree_orders SET status = 'FAILED', failure_reason = ?, updated_at = ? WHERE order_id = ? AND status = 'PENDING';`,
        [orderStatus, new Date().toISOString(), orderId]
      );
      return {
        success: false,
        status: 'FAILED',
        message: `Payment ${orderStatus.toLowerCase()}.`,
        order: localOrder,
      };
    }

    return {
      success: false,
      status: 'PENDING',
      message: `Payment status is ${orderStatus || 'ACTIVE'}. If you completed payment, please wait a moment and retry.`,
      order: localOrder,
    };
  },

  verifyWebhookSignature(timestamp: string, rawBody: string, signature: string, secretKey: string): boolean {
    if (!timestamp || !rawBody || !signature || !secretKey) return false;
    const expected = crypto
      .createHmac('sha256', secretKey)
      .update(`${timestamp}${rawBody}`)
      .digest('base64');

    const sigBuf = Buffer.from(signature.trim());
    const expBuf = Buffer.from(expected.trim());
    if (sigBuf.length !== expBuf.length) return false;
    return crypto.timingSafeEqual(sigBuf, expBuf);
  },

  async handleWebhook(headers: Record<string, string | string[] | undefined>, rawBody: string, parsedBody: any): Promise<{ ok: boolean; handled: string }> {
    await ensureCashfreeOrdersTable();
    const cfg = await this.getConfig({ includeSecrets: true });
    if (!cfg.secretKey) {
      const err = new Error('Cashfree secret key not configured.');
      (err as any).statusCode = 500;
      throw err;
    }

    const sigHeader = headers['x-webhook-signature'];
    const tsHeader = headers['x-webhook-timestamp'];
    const signature = Array.isArray(sigHeader) ? sigHeader[0] : sigHeader || '';
    const timestamp = Array.isArray(tsHeader) ? tsHeader[0] : tsHeader || '';

    const payloadString = rawBody || JSON.stringify(parsedBody || {});
    const isValid = this.verifyWebhookSignature(timestamp, payloadString, signature, cfg.secretKey);
    if (!isValid) {
      const err = new Error('Invalid Cashfree webhook signature.');
      (err as any).statusCode = 401;
      throw err;
    }

    const eventType = String(parsedBody?.type || '').toUpperCase();
    const orderData = parsedBody?.data?.order || {};
    const paymentData = parsedBody?.data?.payment || {};
    const orderId = String(orderData?.order_id || '').trim();

    if (!orderId) {
      return { ok: true, handled: 'ignored_no_order_id' };
    }

    const paymentStatus = String(paymentData?.payment_status || '').toUpperCase();
    const orderStatus = String(orderData?.order_status || '').toUpperCase();

    if (eventType === 'PAYMENT_SUCCESS_WEBHOOK' || orderStatus === 'PAID' || paymentStatus === 'SUCCESS') {
      const rawUtr = paymentData?.bank_reference ? String(paymentData.bank_reference).trim() : null;
      const rawUpiId =
        paymentData?.payment_method?.upi?.upi_id || paymentData?.payment_method?.upi?.vpa || null;
      await this.fulfillPaidOrder(orderId, {
        cfOrderId: orderData?.cf_order_id ? String(orderData.cf_order_id) : null,
        cfPaymentId: paymentData?.cf_payment_id ? String(paymentData.cf_payment_id) : null,
        utr: rawUtr || null,
        payerUpiId: rawUpiId ? String(rawUpiId).trim() : null,
      });
      return { ok: true, handled: `paid:${orderId}` };
    }

    if (
      eventType === 'PAYMENT_FAILED_WEBHOOK' ||
      eventType === 'PAYMENT_USER_DROPPED_WEBHOOK' ||
      paymentStatus === 'FAILED' ||
      paymentStatus === 'USER_DROPPED'
    ) {
      const db = getAdapter();
      const reason = String(
        paymentData?.payment_message || parsedBody?.data?.error_details?.error_description || eventType || 'FAILED'
      );
      await db.run(
        `UPDATE cashfree_orders SET status = 'FAILED', failure_reason = ?, updated_at = ? WHERE order_id = ? AND status = 'PENDING';`,
        [reason, new Date().toISOString(), orderId]
      );
      return { ok: true, handled: `failed:${orderId}` };
    }

    return { ok: true, handled: `ignored:${eventType}` };
  },

  async syncPendingOrdersForUser(userId: string): Promise<{
    checkedCount: number;
    paidCount: number;
    fulfilledOrders: Array<{ orderId: string; status: string; message: string }>;
  }> {
    await ensureCashfreeOrdersTable();
    const db = getAdapter();
    const cutoffIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { rows } = await db.query(
      `SELECT order_id
       FROM cashfree_orders
       WHERE user_id = ? AND status = 'PENDING' AND created_at >= ?
       ORDER BY created_at DESC
       LIMIT 10;`,
      [userId, cutoffIso]
    );

    const fulfilledOrders: Array<{ orderId: string; status: string; message: string }> = [];
    let paidCount = 0;

    for (const r of (rows || []) as Array<{ order_id: string }>) {
      try {
        const verified = await this.verifyOrder(String(r.order_id), userId);
        if (verified.success && verified.status === 'PAID') {
          paidCount++;
        }
        fulfilledOrders.push({
          orderId: String(r.order_id),
          status: verified.status,
          message: verified.message,
        });
      } catch (err: any) {
        fulfilledOrders.push({
          orderId: String(r.order_id),
          status: 'PENDING',
          message: err?.message || 'Verification deferred',
        });
      }
    }

    return {
      checkedCount: (rows || []).length,
      paidCount,
      fulfilledOrders,
    };
  },

  async reconcileAllPaidOrders(): Promise<{
    scannedCount: number;
    repairedCount: number;
    alreadyActiveCount: number;
    orders: Array<{
      orderId: string;
      userId: string;
      purpose: CashfreePurpose;
      contentId: string | null;
      status: 'REPAIRED' | 'ALREADY_ACTIVE';
      message: string;
    }>;
  }> {
    await ensureCashfreeOrdersTable();
    const db = getAdapter();
    const now = new Date().toISOString();
    const { rows } = await db.query(
      `SELECT * FROM cashfree_orders WHERE status = 'PAID' ORDER BY created_at DESC;`
    );

    const paidOrders = (rows || []) as CashfreeOrderRecord[];
    let repairedCount = 0;
    let alreadyActiveCount = 0;
    const details: Array<{
      orderId: string;
      userId: string;
      purpose: CashfreePurpose;
      contentId: string | null;
      status: 'REPAIRED' | 'ALREADY_ACTIVE';
      message: string;
    }> = [];

    for (const order of paidOrders) {
      const outcome = await db.transaction(async (txAdapter: DbAdapter) => {
        if (!order.fulfilled_at) {
          await txAdapter.run(
            `UPDATE cashfree_orders SET fulfilled_at = ?, updated_at = ? WHERE order_id = ?;`,
            [now, now, order.order_id]
          );
        }
        return this.ensureOrderEntitlement(
          order,
          { cfOrderId: order.cf_order_id, cfPaymentId: order.cf_payment_id },
          txAdapter
        );
      });

      if (outcome.granted) {
        repairedCount++;
        details.push({
          orderId: order.order_id,
          userId: order.user_id,
          purpose: order.purpose,
          contentId: order.content_id || order.item_id || null,
          status: 'REPAIRED',
          message: outcome.message,
        });
      } else {
        alreadyActiveCount++;
        details.push({
          orderId: order.order_id,
          userId: order.user_id,
          purpose: order.purpose,
          contentId: order.content_id || order.item_id || null,
          status: 'ALREADY_ACTIVE',
          message: outcome.message,
        });
      }
    }

    return {
      scannedCount: paidOrders.length,
      repairedCount,
      alreadyActiveCount,
      orders: details,
    };
  },

  async listAdminOrders(status = 'ALL', limit = 150): Promise<CashfreeOrderRecord[]> {
    await ensureCashfreeOrdersTable();
    const db = getAdapter();
    const safeLimit = Math.min(Math.max(Number(limit) || 100, 1), 500);
    const upper = String(status || 'ALL').toUpperCase();
    let whereClause = '';
    const params: any[] = [];
    if (upper === 'PENDING') {
      whereClause = `WHERE o.status = 'PENDING'`;
    } else if (upper === 'APPROVED' || upper === 'PAID') {
      whereClause = `WHERE o.status = 'PAID'`;
    } else if (upper === 'REJECTED' || upper === 'FAILED') {
      whereClause = `WHERE o.status = 'FAILED'`;
    }
    params.push(safeLimit);

    const { rows } = await db.query(
      `SELECT o.*,
              COALESCE(NULLIF(o.customer_name, ''), u.name) AS resolved_customer_name,
              COALESCE(NULLIF(o.customer_email, ''), u.email) AS resolved_customer_email,
              COALESCE(NULLIF(o.customer_phone, ''), u.phone) AS resolved_customer_phone
       FROM cashfree_orders o
       LEFT JOIN users u ON u.id = o.user_id
       ${whereClause}
       ORDER BY o.created_at DESC
       LIMIT ?;`,
      params
    );

    return (rows || []).map((r: any) => ({
      ...r,
      customer_name: r.resolved_customer_name || r.customer_name || null,
      customer_email: r.resolved_customer_email || r.customer_email || null,
      customer_phone: r.resolved_customer_phone || r.customer_phone || null,
    }));
  },

  async getAdminOrderMetrics(): Promise<{
    pendingCount: number;
    pendingAmountPaise: number;
    approvedCount: number;
    approvedAmountPaise: number;
    rejectedCount: number;
    rejectedAmountPaise: number;
  }> {
    await ensureCashfreeOrdersTable();
    const db = getAdapter();
    const { rows } = await db.query(
      `SELECT status, COUNT(*) AS cnt, COALESCE(SUM(amount_paise), 0) AS total_paise
       FROM cashfree_orders
       GROUP BY status;`
    );
    const out = {
      pendingCount: 0,
      pendingAmountPaise: 0,
      approvedCount: 0,
      approvedAmountPaise: 0,
      rejectedCount: 0,
      rejectedAmountPaise: 0,
    };
    for (const r of (rows || []) as Array<{ status: string; cnt: number | string; total_paise: number | string }>) {
      const cnt = Number(r.cnt || 0);
      const paise = Number(r.total_paise || 0);
      if (r.status === 'PENDING') {
        out.pendingCount += cnt;
        out.pendingAmountPaise += paise;
      } else if (r.status === 'PAID') {
        out.approvedCount += cnt;
        out.approvedAmountPaise += paise;
      } else if (r.status === 'FAILED') {
        out.rejectedCount += cnt;
        out.rejectedAmountPaise += paise;
      }
    }
    return out;
  },

  async adminApproveOrder(adminId: string, orderId: string, adminNote?: string): Promise<{
    payment: CashfreeOrderRecord;
    alreadyFulfilled: boolean;
    message: string;
  }> {
    await ensureCashfreeOrdersTable();
    const db = getAdapter();
    const { rows } = await db.query(`SELECT * FROM cashfree_orders WHERE order_id = ?;`, [orderId]);
    const order = rows[0] as CashfreeOrderRecord | undefined;
    if (!order) {
      const err = new Error(`Order "${orderId}" not found.`);
      (err as any).statusCode = 404;
      throw err;
    }
    if (order.status === 'PAID' && order.fulfilled_at) {
      const err = new Error('This automatic order is already paid and activated.');
      (err as any).statusCode = 409;
      throw err;
    }
    const noteText = (adminNote && adminNote.trim()) || 'Manually verified & approved by Admin';
    const result = await this.fulfillPaidOrder(orderId, {
      adminId,
      adminNote: noteText,
      cfPaymentId: order.cf_payment_id || `ADMIN_${Date.now()}`,
    });
    return {
      payment: result.order,
      alreadyFulfilled: result.alreadyFulfilled,
      message: result.message || 'Automatic order approved and entitlement activated!',
    };
  },

  async adminRejectOrder(adminId: string, orderId: string, adminNote?: string): Promise<CashfreeOrderRecord> {
    await ensureCashfreeOrdersTable();
    const db = getAdapter();
    const { rows } = await db.query(`SELECT * FROM cashfree_orders WHERE order_id = ?;`, [orderId]);
    const order = rows[0] as CashfreeOrderRecord | undefined;
    if (!order) {
      const err = new Error(`Order "${orderId}" not found.`);
      (err as any).statusCode = 404;
      throw err;
    }
    if (order.status === 'PAID') {
      const err = new Error('Cannot reject an already PAID Cashfree order.');
      (err as any).statusCode = 409;
      throw err;
    }
    const now = new Date().toISOString();
    const noteText = (adminNote && adminNote.trim()) || 'Rejected by Admin';
    await db.run(
      `UPDATE cashfree_orders
       SET status = 'FAILED',
           admin_id = ?,
           admin_note = ?,
           failure_reason = ?,
           updated_at = ?
       WHERE order_id = ? AND status != 'PAID';`,
      [adminId, noteText, noteText, now, orderId]
    );
    const { rows: updated } = await db.query(`SELECT * FROM cashfree_orders WHERE order_id = ?;`, [orderId]);
    return (updated[0] as CashfreeOrderRecord) || order;
  },

  async listUserOrders(userId: string, limit = 100): Promise<CashfreeOrderRecord[]> {
    await ensureCashfreeOrdersTable();
    const db = getAdapter();
    const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
    const { rows } = await db.query(
      `SELECT o.*,
              COALESCE(NULLIF(o.customer_name, ''), u.name) AS resolved_customer_name,
              COALESCE(NULLIF(o.customer_email, ''), u.email) AS resolved_customer_email,
              COALESCE(NULLIF(o.customer_phone, ''), u.phone) AS resolved_customer_phone
       FROM cashfree_orders o
       LEFT JOIN users u ON u.id = o.user_id
       WHERE o.user_id = ?
       ORDER BY o.created_at DESC
       LIMIT ?;`,
      [userId, safeLimit]
    );
    return (rows || []).map((r: any) => ({
      ...r,
      customer_name: r.resolved_customer_name || r.customer_name || null,
      customer_email: r.resolved_customer_email || r.customer_email || null,
      customer_phone: r.resolved_customer_phone || r.customer_phone || null,
    }));
  },
};
