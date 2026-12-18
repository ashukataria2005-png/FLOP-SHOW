import crypto from 'crypto';
import { getAdapter } from '../db/adapter.js';
import { userRepository } from '../repositories/userRepository.js';

export type SmsOtpProvider = '2factor' | 'msg91' | 'custom_http';
export type EmailOtpProvider = 'resend' | 'brevo' | 'sendgrid' | 'custom_http';

export interface OtpProviderConfig {
  smsEnabled: boolean;
  smsProvider: SmsOtpProvider;
  smsApiKey: string;
  smsSenderId: string;
  smsTemplateId: string;
  smsCustomUrlTemplate: string;
  emailEnabled: boolean;
  emailProvider: EmailOtpProvider;
  emailApiKey: string;
  emailFromAddress: string;
  emailFromName: string;
  emailCustomWebhookUrl: string;
  otpExpiryMinutes: number;
}

const OTP_PROVIDER_CONFIG_KEY = 'otp_provider_config';

const DEFAULT_OTP_PROVIDER_CONFIG: OtpProviderConfig = {
  smsEnabled: false,
  smsProvider: '2factor',
  smsApiKey: '',
  smsSenderId: 'FLOPSH',
  smsTemplateId: '',
  smsCustomUrlTemplate: '',
  emailEnabled: false,
  emailProvider: 'resend',
  emailApiKey: '',
  emailFromAddress: 'no-reply@mystakeindia.com',
  emailFromName: 'FLOPSHOW Security',
  emailCustomWebhookUrl: '',
  otpExpiryMinutes: 10,
};

let ensureOtpTablePromise: Promise<void> | null = null;

async function ensureOtpTable(): Promise<void> {
  if (!ensureOtpTablePromise) {
    ensureOtpTablePromise = (async () => {
      const db = getAdapter();
      await db.exec(`
        CREATE TABLE IF NOT EXISTS user_otp_challenges (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          purpose TEXT NOT NULL,
          channel TEXT NOT NULL,
          target TEXT NOT NULL,
          otp_hash TEXT NOT NULL,
          verification_token TEXT DEFAULT NULL,
          attempts INTEGER NOT NULL DEFAULT 0,
          expires_at TEXT NOT NULL,
          verified_at TEXT DEFAULT NULL,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_user_otp_challenges_user_purpose
          ON user_otp_challenges(user_id, purpose, created_at DESC);
      `);
    })().catch((err) => {
      ensureOtpTablePromise = null;
      throw err;
    });
  }
  return ensureOtpTablePromise;
}

function hashOtp(otp: string, challengeId: string): string {
  return crypto.createHash('sha256').update(`${challengeId}:${otp}`).digest('hex');
}

function normalizePhone10(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
}

function normalizeOtpConfig(raw: unknown): OtpProviderConfig {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, any>) : {};
  const expiryRaw = Number(obj.otpExpiryMinutes);
  const smsProvider =
    obj.smsProvider === 'msg91' || obj.smsProvider === 'custom_http' ? obj.smsProvider : '2factor';
  const emailProvider =
    obj.emailProvider === 'brevo' ||
    obj.emailProvider === 'sendgrid' ||
    obj.emailProvider === 'custom_http'
      ? obj.emailProvider
      : 'resend';

  return {
    smsEnabled: Boolean(obj.smsEnabled),
    smsProvider,
    smsApiKey: typeof obj.smsApiKey === 'string' ? obj.smsApiKey.trim().slice(0, 300) : '',
    smsSenderId: typeof obj.smsSenderId === 'string' && obj.smsSenderId.trim() ? obj.smsSenderId.trim().slice(0, 24) : 'FLOPSH',
    smsTemplateId: typeof obj.smsTemplateId === 'string' ? obj.smsTemplateId.trim().slice(0, 120) : '',
    smsCustomUrlTemplate: typeof obj.smsCustomUrlTemplate === 'string' ? obj.smsCustomUrlTemplate.trim().slice(0, 500) : '',
    emailEnabled: Boolean(obj.emailEnabled),
    emailProvider,
    emailApiKey: typeof obj.emailApiKey === 'string' ? obj.emailApiKey.trim().slice(0, 300) : '',
    emailFromAddress:
      typeof obj.emailFromAddress === 'string' && obj.emailFromAddress.trim()
        ? obj.emailFromAddress.trim().slice(0, 160)
        : DEFAULT_OTP_PROVIDER_CONFIG.emailFromAddress,
    emailFromName:
      typeof obj.emailFromName === 'string' && obj.emailFromName.trim()
        ? obj.emailFromName.trim().slice(0, 80)
        : DEFAULT_OTP_PROVIDER_CONFIG.emailFromName,
    emailCustomWebhookUrl:
      typeof obj.emailCustomWebhookUrl === 'string' ? obj.emailCustomWebhookUrl.trim().slice(0, 500) : '',
    otpExpiryMinutes: Number.isFinite(expiryRaw) ? Math.max(2, Math.min(30, Math.round(expiryRaw))) : 10,
  };
}

function maskSecret(secret: string): string {
  if (!secret) return '';
  if (secret.length <= 6) return '*'.repeat(secret.length);
  return `${secret.slice(0, 3)}${'*'.repeat(Math.min(12, secret.length - 6))}${secret.slice(-3)}`;
}

async function dispatchSmsOtp(cfg: OtpProviderConfig, phone10: string, otp: string): Promise<void> {
  if (!cfg.smsEnabled || !cfg.smsApiKey) {
    const err = new Error('SMS OTP delivery is not configured in Admin -> OTP / SMS & Email settings.');
    (err as any).statusCode = 503;
    throw err;
  }

  if (cfg.smsProvider === '2factor') {
    const tplSegment = cfg.smsTemplateId ? `/${encodeURIComponent(cfg.smsTemplateId)}` : '';
    const url = `https://2factor.in/API/V1/${encodeURIComponent(cfg.smsApiKey)}/SMS/${encodeURIComponent(`+91${phone10}`)}/${encodeURIComponent(otp)}${tplSegment}`;
    const res = await fetch(url, { method: 'GET', signal: AbortSignal.timeout(8000) });
    if (!res.ok) {
      throw new Error(`SMS provider (2Factor) returned HTTP ${res.status}`);
    }
    const body = (await res.json().catch(() => ({}))) as { Status?: string; Details?: string };
    if (body.Status && body.Status.toLowerCase() === 'error') {
      throw new Error(body.Details || '2Factor SMS gateway rejected OTP send.');
    }
    return;
  }

  if (cfg.smsProvider === 'msg91') {
    const res = await fetch('https://control.msg91.com/api/v5/otp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        authkey: cfg.smsApiKey,
      },
      body: JSON.stringify({
        template_id: cfg.smsTemplateId || undefined,
        mobile: `91${phone10}`,
        otp,
        sender: cfg.smsSenderId || 'FLOPSH',
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      throw new Error(`SMS provider (MSG91) returned HTTP ${res.status}`);
    }
    return;
  }

  if (!cfg.smsCustomUrlTemplate) {
    throw new Error('Custom SMS URL template is empty in Admin OTP settings.');
  }
  const targetUrl = cfg.smsCustomUrlTemplate
    .replace(/\{phone\}/gi, encodeURIComponent(phone10))
    .replace(/\{otp\}/gi, encodeURIComponent(otp))
    .replace(/\{sender\}/gi, encodeURIComponent(cfg.smsSenderId || 'FLOPSH'))
    .replace(/\{template\}/gi, encodeURIComponent(cfg.smsTemplateId || ''))
    .replace(/\{apikey\}/gi, encodeURIComponent(cfg.smsApiKey));
  const res = await fetch(targetUrl, { method: 'GET', signal: AbortSignal.timeout(8000) });
  if (!res.ok) {
    throw new Error(`Custom SMS OTP endpoint returned HTTP ${res.status}`);
  }
}

async function dispatchEmailOtp(cfg: OtpProviderConfig, email: string, otp: string): Promise<void> {
  if (!cfg.emailEnabled || !cfg.emailApiKey) {
    const err = new Error('Email OTP delivery is not configured in Admin -> OTP / SMS & Email settings.');
    (err as any).statusCode = 503;
    throw err;
  }

  const subject = `Your FLOPSHOW Verification Code: ${otp}`;
  const html = `<div style="font-family:sans-serif;background:#0e0e14;color:#ffffff;padding:24px;border-radius:12px;">
    <h2 style="color:#F5C518;margin:0 0 10px;">FLOPSHOW Verification</h2>
    <p style="color:#d1d5db;font-size:14px;">Use the 6-digit verification code below to confirm your account change. Valid for ${cfg.otpExpiryMinutes} minutes.</p>
    <div style="font-size:28px;font-weight:900;letter-spacing:6px;color:#ffffff;background:#1a1a26;padding:14px 20px;border-radius:10px;display:inline-block;margin:12px 0;">${otp}</div>
    <p style="color:#9ca3af;font-size:12px;margin-top:14px;">If you did not request this code, ignore this message.</p>
  </div>`;

  if (cfg.emailProvider === 'resend') {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.emailApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: `${cfg.emailFromName} <${cfg.emailFromAddress}>`,
        to: [email],
        subject,
        html,
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Email OTP (Resend) failed: ${txt.slice(0, 140) || `HTTP ${res.status}`}`);
    }
    return;
  }

  if (cfg.emailProvider === 'brevo') {
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': cfg.emailApiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sender: { name: cfg.emailFromName, email: cfg.emailFromAddress },
        to: [{ email }],
        subject,
        htmlContent: html,
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      throw new Error(`Email OTP (Brevo) failed with HTTP ${res.status}`);
    }
    return;
  }

  if (cfg.emailProvider === 'sendgrid') {
    const res = await fetch('https://api.sendgrid.com/v3/mail/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.emailApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        personalizations: [{ to: [{ email }] }],
        from: { email: cfg.emailFromAddress, name: cfg.emailFromName },
        subject,
        content: [{ type: 'text/html', value: html }],
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      throw new Error(`Email OTP (SendGrid) failed with HTTP ${res.status}`);
    }
    return;
  }

  if (!cfg.emailCustomWebhookUrl) {
    throw new Error('Custom Email OTP webhook URL is empty in Admin OTP settings.');
  }
  const res = await fetch(cfg.emailCustomWebhookUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.emailApiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      to: email,
      from: cfg.emailFromAddress,
      fromName: cfg.emailFromName,
      subject,
      otp,
      html,
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error(`Custom Email OTP webhook returned HTTP ${res.status}`);
  }
}

export const otpService = {
  async getProviderConfig(): Promise<OtpProviderConfig> {
    try {
      const db = getAdapter();
      const { rows } = await db.query(
        `SELECT value FROM app_settings WHERE key = ? LIMIT 1;`,
        [OTP_PROVIDER_CONFIG_KEY]
      );
      const rawVal = (rows?.[0] as { value?: string } | undefined)?.value;
      if (rawVal) {
        return normalizeOtpConfig(JSON.parse(rawVal));
      }
    } catch {
      // Fallback cleanly to defaults
    }
    return { ...DEFAULT_OTP_PROVIDER_CONFIG };
  },

  async getAdminProviderConfigView(): Promise<{
    config: Omit<OtpProviderConfig, 'smsApiKey' | 'emailApiKey'> & {
      smsApiKeyMasked: string;
      emailApiKeyMasked: string;
      hasSmsApiKey: boolean;
      hasEmailApiKey: boolean;
    };
  }> {
    const cfg = await this.getProviderConfig();
    return {
      config: {
        smsEnabled: cfg.smsEnabled,
        smsProvider: cfg.smsProvider,
        smsSenderId: cfg.smsSenderId,
        smsTemplateId: cfg.smsTemplateId,
        smsCustomUrlTemplate: cfg.smsCustomUrlTemplate,
        smsApiKeyMasked: maskSecret(cfg.smsApiKey),
        hasSmsApiKey: Boolean(cfg.smsApiKey),
        emailEnabled: cfg.emailEnabled,
        emailProvider: cfg.emailProvider,
        emailFromAddress: cfg.emailFromAddress,
        emailFromName: cfg.emailFromName,
        emailCustomWebhookUrl: cfg.emailCustomWebhookUrl,
        emailApiKeyMasked: maskSecret(cfg.emailApiKey),
        hasEmailApiKey: Boolean(cfg.emailApiKey),
        otpExpiryMinutes: cfg.otpExpiryMinutes,
      },
    };
  },

  async saveProviderConfig(input: Record<string, unknown>): Promise<OtpProviderConfig> {
    const existing = await this.getProviderConfig();
    const rawSmsKey = typeof input.smsApiKey === 'string' ? input.smsApiKey.trim() : '';
    const rawEmailKey = typeof input.emailApiKey === 'string' ? input.emailApiKey.trim() : '';

    const merged = normalizeOtpConfig({
      ...existing,
      ...input,
      smsApiKey: rawSmsKey && !rawSmsKey.includes('***') ? rawSmsKey : existing.smsApiKey,
      emailApiKey: rawEmailKey && !rawEmailKey.includes('***') ? rawEmailKey : existing.emailApiKey,
    });

    const db = getAdapter();
    await db.run(
      `INSERT INTO app_settings (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
      [OTP_PROVIDER_CONFIG_KEY, JSON.stringify(merged), new Date().toISOString()]
    );
    return merged;
  },

  async sendTestOtp(params: { channel: 'sms' | 'email'; target: string }): Promise<{ message: string }> {
    const cfg = await this.getProviderConfig();
    const otp = String(crypto.randomInt(100000, 999999));
    if (params.channel === 'sms') {
      const phone10 = normalizePhone10(params.target);
      if (!/^[6-9]\d{9}$/.test(phone10)) {
        const err = new Error('Enter a valid 10-digit Indian mobile number to test SMS OTP.');
        (err as any).statusCode = 400;
        throw err;
      }
      await dispatchSmsOtp(cfg, phone10, otp);
      return { message: `Test SMS OTP dispatched cleanly to +91 ${phone10}.` };
    }
    const cleanEmail = String(params.target || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      const err = new Error('Enter a valid email address to test Email OTP.');
      (err as any).statusCode = 400;
      throw err;
    }
    await dispatchEmailOtp(cfg, cleanEmail, otp);
    return { message: `Test Email OTP dispatched cleanly to ${cleanEmail}.` };
  },

  async sendStep1CurrentContactOtp(params: {
    userId: string;
    channel: 'email' | 'sms';
  }): Promise<{ challengeId: string; maskedTarget: string; channel: 'email' | 'sms'; expiresInSeconds: number }> {
    await ensureOtpTable();
    const user = await userRepository.findById(params.userId);
    if (!user) {
      const err = new Error('User account not found.');
      (err as any).statusCode = 404;
      throw err;
    }

    const cfg = await this.getProviderConfig();
    let target = '';
    let maskedTarget = '';
    const otp = String(crypto.randomInt(100000, 999999));

    if (params.channel === 'sms') {
      const phone10 = normalizePhone10(user.phone || '');
      if (!/^[6-9]\d{9}$/.test(phone10)) {
        const err = new Error('No verified 10-digit mobile number is on your account. Choose Email OTP instead.');
        (err as any).statusCode = 400;
        throw err;
      }
      await dispatchSmsOtp(cfg, phone10, otp);
      target = phone10;
      maskedTarget = `******${phone10.slice(-4)}`;
    } else {
      const cleanEmail = (user.email || '').trim().toLowerCase();
      if (!cleanEmail || cleanEmail.endsWith('@flopshow.user')) {
        const err = new Error('No real email address is registered on this account. Choose Mobile OTP instead.');
        (err as any).statusCode = 400;
        throw err;
      }
      await dispatchEmailOtp(cfg, cleanEmail, otp);
      target = cleanEmail;
      const [local, domain] = cleanEmail.split('@');
      maskedTarget = `${local.slice(0, 2)}***@${domain}`;
    }

    const db = getAdapter();
    const challengeId = `otp1_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const nowMs = Date.now();
    const expiresAt = new Date(nowMs + cfg.otpExpiryMinutes * 60 * 1000).toISOString();

    await db.run(
      `INSERT INTO user_otp_challenges (id, user_id, purpose, channel, target, otp_hash, attempts, expires_at, created_at)
       VALUES (?, ?, 'profile_verify_old', ?, ?, ?, 0, ?, ?);`,
      [challengeId, user.id, params.channel, target, hashOtp(otp, challengeId), expiresAt, new Date(nowMs).toISOString()]
    );

    return {
      challengeId,
      maskedTarget,
      channel: params.channel,
      expiresInSeconds: cfg.otpExpiryMinutes * 60,
    };
  },

  async verifyStep1CurrentContactOtp(params: {
    userId: string;
    challengeId: string;
    otp: string;
  }): Promise<{ step1Token: string }> {
    await ensureOtpTable();
    const db = getAdapter();
    const { rows } = await db.query(
      `SELECT * FROM user_otp_challenges
       WHERE id = ? AND user_id = ? AND purpose = 'profile_verify_old'
       LIMIT 1;`,
      [params.challengeId, params.userId]
    );
    const ch = rows?.[0] as any;
    if (!ch) {
      const err = new Error('Verification challenge not found. Please request a new OTP.');
      (err as any).statusCode = 400;
      throw err;
    }
    if (ch.verified_at) {
      const err = new Error('This OTP has already been used.');
      (err as any).statusCode = 400;
      throw err;
    }
    if (Date.now() > new Date(ch.expires_at).getTime()) {
      const err = new Error('OTP expired. Please request a fresh code.');
      (err as any).statusCode = 400;
      throw err;
    }
    if (Number(ch.attempts || 0) >= 5) {
      const err = new Error('Too many wrong OTP attempts. Please request a new code.');
      (err as any).statusCode = 429;
      throw err;
    }

    const cleanOtp = String(params.otp || '').trim();
    if (hashOtp(cleanOtp, ch.id) !== ch.otp_hash) {
      await db.run(`UPDATE user_otp_challenges SET attempts = attempts + 1 WHERE id = ?;`, [ch.id]);
      const err = new Error('Incorrect OTP code. Please check and try again.');
      (err as any).statusCode = 400;
      throw err;
    }

    const step1Token = `st1_${crypto.randomBytes(24).toString('hex')}`;
    await db.run(
      `UPDATE user_otp_challenges SET verified_at = ?, verification_token = ? WHERE id = ?;`,
      [new Date().toISOString(), step1Token, ch.id]
    );

    return { step1Token };
  },

  async sendStep2NewContactOtp(params: {
    userId: string;
    step1Token: string;
    field: 'email' | 'phone';
    newValue: string;
  }): Promise<{ challengeId: string; maskedTarget: string; channel: 'email' | 'sms'; expiresInSeconds: number }> {
    await ensureOtpTable();
    const db = getAdapter();
    const { rows: step1Rows } = await db.query(
      `SELECT id, expires_at FROM user_otp_challenges
       WHERE user_id = ? AND purpose = 'profile_verify_old' AND verification_token = ? AND verified_at IS NOT NULL
       LIMIT 1;`,
      [params.userId, params.step1Token]
    );
    if (step1Rows.length === 0) {
      const err = new Error('Step 1 verification is invalid or expired. Verify your current contact first.');
      (err as any).statusCode = 401;
      throw err;
    }

    const user = await userRepository.findById(params.userId);
    if (!user) {
      const err = new Error('User account not found.');
      (err as any).statusCode = 404;
      throw err;
    }

    const cfg = await this.getProviderConfig();
    const otp = String(crypto.randomInt(100000, 999999));
    let target = '';
    let maskedTarget = '';
    const channel: 'email' | 'sms' = params.field === 'phone' ? 'sms' : 'email';

    if (params.field === 'phone') {
      const phone10 = normalizePhone10(params.newValue);
      if (!/^[6-9]\d{9}$/.test(phone10) || /^(\d)\1{9}$/.test(phone10)) {
        const err = new Error('Please enter a valid new 10-digit Indian mobile number.');
        (err as any).statusCode = 400;
        throw err;
      }
      if (user.phone === phone10) {
        const err = new Error('New mobile number must differ from your current mobile number.');
        (err as any).statusCode = 400;
        throw err;
      }
      const existingPhone = await userRepository.findByPhone(phone10);
      if (existingPhone && existingPhone.id !== user.id) {
        const err = new Error('This mobile number is already registered with another account.');
        (err as any).statusCode = 409;
        throw err;
      }
      await dispatchSmsOtp(cfg, phone10, otp);
      target = phone10;
      maskedTarget = `******${phone10.slice(-4)}`;
    } else {
      const cleanEmail = String(params.newValue || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        const err = new Error('Please enter a valid new email address.');
        (err as any).statusCode = 400;
        throw err;
      }
      if (user.email.toLowerCase() === cleanEmail) {
        const err = new Error('New email must differ from your current email address.');
        (err as any).statusCode = 400;
        throw err;
      }
      const existingEmail = await userRepository.findByEmail(cleanEmail);
      if (existingEmail && existingEmail.id !== user.id) {
        const err = new Error('This email address is already registered with another account.');
        (err as any).statusCode = 409;
        throw err;
      }
      await dispatchEmailOtp(cfg, cleanEmail, otp);
      target = cleanEmail;
      const [local, domain] = cleanEmail.split('@');
      maskedTarget = `${local.slice(0, 2)}***@${domain}`;
    }

    const challengeId = `otp2_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const nowMs = Date.now();
    const expiresAt = new Date(nowMs + cfg.otpExpiryMinutes * 60 * 1000).toISOString();

    await db.run(
      `INSERT INTO user_otp_challenges (id, user_id, purpose, channel, target, otp_hash, verification_token, attempts, expires_at, created_at)
       VALUES (?, ?, 'profile_verify_new', ?, ?, ?, ?, 0, ?, ?);`,
      [challengeId, user.id, channel, target, hashOtp(otp, challengeId), params.step1Token, expiresAt, new Date(nowMs).toISOString()]
    );

    return {
      challengeId,
      maskedTarget,
      channel,
      expiresInSeconds: cfg.otpExpiryMinutes * 60,
    };
  },

  async completeStep2ContactUpdate(params: {
    userId: string;
    challengeId: string;
    step1Token: string;
    otp: string;
  }): Promise<{ field: 'email' | 'phone'; target: string }> {
    await ensureOtpTable();
    const db = getAdapter();
    const { rows } = await db.query(
      `SELECT * FROM user_otp_challenges
       WHERE id = ? AND user_id = ? AND purpose = 'profile_verify_new' AND verification_token = ?
       LIMIT 1;`,
      [params.challengeId, params.userId, params.step1Token]
    );
    const ch = rows?.[0] as any;
    if (!ch) {
      const err = new Error('Step 2 verification session not found. Please request a new OTP.');
      (err as any).statusCode = 400;
      throw err;
    }
    if (ch.verified_at) {
      const err = new Error('This OTP has already been verified.');
      (err as any).statusCode = 400;
      throw err;
    }
    if (Date.now() > new Date(ch.expires_at).getTime()) {
      const err = new Error('OTP expired. Please request a fresh code.');
      (err as any).statusCode = 400;
      throw err;
    }
    if (Number(ch.attempts || 0) >= 5) {
      const err = new Error('Too many incorrect OTP attempts. Start verification again.');
      (err as any).statusCode = 429;
      throw err;
    }

    const cleanOtp = String(params.otp || '').trim();
    if (hashOtp(cleanOtp, ch.id) !== ch.otp_hash) {
      await db.run(`UPDATE user_otp_challenges SET attempts = attempts + 1 WHERE id = ?;`, [ch.id]);
      const err = new Error('Incorrect Step 2 OTP code.');
      (err as any).statusCode = 400;
      throw err;
    }

    const user = await userRepository.findById(params.userId);
    if (!user) {
      const err = new Error('User account not found.');
      (err as any).statusCode = 404;
      throw err;
    }

    const nowIso = new Date().toISOString();
    const field: 'email' | 'phone' = ch.channel === 'sms' ? 'phone' : 'email';

    if (field === 'phone') {
      await userRepository.updatePhone(user.id, ch.target, nowIso);
    } else {
      await userRepository.updateProfileAndEmail(user.id, user.name, ch.target, nowIso);
    }

    await db.run(
      `UPDATE user_otp_challenges SET verified_at = ? WHERE id = ?;`,
      [nowIso, ch.id]
    );
    // Invalidate step1 token so it cannot be reused
    await db.run(
      `UPDATE user_otp_challenges SET verification_token = NULL WHERE user_id = ? AND verification_token = ?;`,
      [user.id, params.step1Token]
    );

    return { field, target: ch.target };
  },
};
