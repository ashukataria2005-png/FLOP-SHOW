import { config } from '../config/env.js';
import { adminService } from './adminService.js';

const DEFAULT_FALLBACK_BOT_TOKEN = '8743596347:AAGh8dgCJuJ70VV_eyNopzRWoh-aaWOB4rU';
const DEFAULT_FALLBACK_CHAT_ID = '8275947901';
const DEFAULT_PUBLIC_BACKEND_URL = 'https://flop-show-29a2.onrender.com';

export interface TelegramPaymentAlertDetails {
  paymentId: string;
  userId?: string | null;
  userName?: string | null;
  userEmail?: string | null;
  userPhone?: string | null;
  amountRupees: number;
  productType?: string | null;
  planName?: string | null;
  utr: string;
  submittedAt?: string | null;
  screenshotUrl?: string | null;
}

export interface ResolvedTelegramCredentials {
  botToken: string;
  chatId: string;
  webhookUrl: string;
  disabled: boolean;
  source: 'database' | 'env' | 'disabled' | 'none';
}

function maskToken(token: string): string {
  if (!token) return '';
  if (token.length <= 12) return '••••••';
  return `${token.slice(0, 8)}••••••••${token.slice(-4)}`;
}

function formatProductTypeLabel(productType?: string | null): string {
  const raw = String(productType || '').toUpperCase();
  if (raw === 'SUBSCRIPTION') return 'Subscription Plan';
  if (raw === 'WATCH_PASS') return 'Watch Pass';
  if (raw === 'DEPOSIT' || raw === 'WALLET_RECHARGE') return 'Deposit';
  if (raw === 'MOVIE' || raw === 'SERIES') return 'Content Purchase';
  return raw || 'Payment Request';
}

export const telegramService = {
  getBackendBaseUrl(overrideBaseUrl?: string): string {
    return (
      overrideBaseUrl?.trim() ||
      process.env.BACKEND_PUBLIC_URL?.trim() ||
      process.env.BACKEND_BASE_URL?.trim() ||
      process.env.RENDER_EXTERNAL_URL?.trim() ||
      config.backendBaseUrl ||
      DEFAULT_PUBLIC_BACKEND_URL
    ).replace(/\/+$/, '');
  },

  /**
   * Database-first credential resolution from app_settings, falling back to env only if DB is empty and not disabled.
   */
  async resolveCredentials(): Promise<ResolvedTelegramCredentials> {
    const settings = await adminService.getSettings().catch(() => ({} as Record<string, string>));
    const disabled = settings.telegram_bot_disabled === 'true';

    if (disabled) {
      return {
        botToken: '',
        chatId: '',
        webhookUrl: settings.telegram_webhook_url || '',
        disabled: true,
        source: 'disabled',
      };
    }

    const dbToken = (settings.telegram_bot_token || '').trim();
    const dbChatId = (settings.telegram_admin_chat_id || '').trim();
    const envToken = (process.env.TELEGRAM_BOT_TOKEN || config.telegramBotToken || '').trim();
    const envChatId = (process.env.TELEGRAM_ADMIN_CHAT_ID || config.telegramAdminChatId || '').trim();

    const botToken = dbToken || envToken;
    const chatId = dbChatId || envChatId;
    const webhookUrl =
      (settings.telegram_webhook_url || '').trim() ||
      `${this.getBackendBaseUrl()}/api/telegram/webhook`;

    const source: ResolvedTelegramCredentials['source'] =
      dbToken && dbChatId
        ? 'database'
        : botToken && chatId
          ? 'env'
          : 'none';

    return {
      botToken,
      chatId,
      webhookUrl,
      disabled: false,
      source,
    };
  },

  /**
   * Startup seed: if telegram_bot_token and telegram_admin_chat_id are unset in app_settings
   * and telegram_bot_disabled !== 'true', seed default credentials once and register webhook.
   */
  async initDefaultTelegramSettings(): Promise<void> {
    try {
      const settings = await adminService.getSettings();
      if (settings.telegram_bot_disabled === 'true') {
        console.log('[Telegram Bot] Disabled by Admin Panel setting (telegram_bot_disabled=true).');
        return;
      }

      const updates: Record<string, string> = {};
      if (!settings.telegram_bot_token || !settings.telegram_bot_token.trim()) {
        updates.telegram_bot_token = process.env.TELEGRAM_BOT_TOKEN?.trim() || DEFAULT_FALLBACK_BOT_TOKEN;
      }
      if (!settings.telegram_admin_chat_id || !settings.telegram_admin_chat_id.trim()) {
        updates.telegram_admin_chat_id = process.env.TELEGRAM_ADMIN_CHAT_ID?.trim() || DEFAULT_FALLBACK_CHAT_ID;
      }
      if (settings.telegram_bot_disabled === undefined) {
        updates.telegram_bot_disabled = 'false';
      }

      if (Object.keys(updates).length > 0) {
        await adminService.updateSettings(updates);
        console.log('✓ [Telegram Bot] Seeded default Telegram bot settings into app_settings.');
      }

      await this.autoRegisterWebhook();
    } catch (err: any) {
      console.warn('[Telegram Bot] Startup init warning:', err?.message || err);
    }
  },

  /**
   * Register webhook with Telegram Bot API using DB-resolved credentials.
   */
  async autoRegisterWebhook(overrideBaseUrl?: string): Promise<{ ok: boolean; webhookUrl?: string; description?: string; raw?: any }> {
    const creds = await this.resolveCredentials();
    if (creds.disabled || !creds.botToken) {
      console.log('[Telegram Bot] Disabled or no bot token configured. Webhook registration skipped.');
      return { ok: false, description: creds.disabled ? 'Telegram bot is disabled.' : 'Bot token not configured.' };
    }

    const baseUrl = this.getBackendBaseUrl(overrideBaseUrl);
    const webhookUrl = `${baseUrl}/api/telegram/webhook`;

    try {
      console.log(`[Telegram Bot] Registering webhook at: ${webhookUrl}...`);
      const url = `https://api.telegram.org/bot${creds.botToken}/setWebhook`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: webhookUrl,
          allowed_updates: ['message', 'callback_query'],
          drop_pending_updates: false,
        }),
      });

      const data: any = await res.json().catch(() => ({}));
      if (data.ok) {
        await adminService.updateSettings({ telegram_webhook_url: webhookUrl }).catch(() => { });
        console.log(`✓ [Telegram Bot] Webhook registered successfully: ${webhookUrl}`);
        return { ok: true, webhookUrl, description: data.description || 'Webhook registered', raw: data };
      } else {
        console.warn('[Telegram Bot] Webhook registration rejected:', JSON.stringify(data));
        return { ok: false, webhookUrl, description: data.description || 'Telegram rejected setWebhook', raw: data };
      }
    } catch (err: any) {
      console.error('[Telegram Bot] Failed to register webhook:', err?.message || err);
      return { ok: false, webhookUrl, description: err?.message || 'Network error' };
    }
  },

  /**
   * Fetch Admin Telegram status + live Telegram getWebhookInfo.
   */
  async getAdminConfigStatus(): Promise<{
    connected: boolean;
    disabled: boolean;
    source: ResolvedTelegramCredentials['source'];
    maskedToken: string;
    chatId: string;
    webhookUrl: string;
    telegramWebhookInfo: any;
  }> {
    const creds = await this.resolveCredentials();
    let telegramWebhookInfo: any = null;

    if (!creds.disabled && creds.botToken) {
      try {
        const res = await fetch(`https://api.telegram.org/bot${creds.botToken}/getWebhookInfo`);
        const data: any = await res.json().catch(() => ({}));
        if (data?.ok) {
          telegramWebhookInfo = data.result;
        } else {
          telegramWebhookInfo = { error: data?.description || 'Failed to query getWebhookInfo' };
        }
      } catch (err: any) {
        telegramWebhookInfo = { error: err?.message || 'Network error querying Telegram' };
      }
    }

    const connected = Boolean(
      !creds.disabled &&
      creds.botToken &&
      creds.chatId &&
      telegramWebhookInfo &&
      !telegramWebhookInfo.error &&
      telegramWebhookInfo.url
    );

    return {
      connected,
      disabled: creds.disabled,
      source: creds.source,
      maskedToken: maskToken(creds.botToken),
      chatId: creds.chatId,
      webhookUrl: creds.webhookUrl,
      telegramWebhookInfo,
    };
  },

  /**
   * Admin: Save credentials into app_settings, enable bot, and bind webhook immediately.
   */
  async saveConfigAndConnect(params: {
    botToken?: string;
    chatId: string;
    publicBaseUrl?: string;
  }): Promise<{ ok: boolean; webhookUrl?: string; description?: string; raw?: any }> {
    const existing = await adminService.getSettings().catch(() => ({} as Record<string, string>));
    const cleanToken = params.botToken?.trim() || existing.telegram_bot_token?.trim() || '';
    const cleanChatId = params.chatId.trim();

    if (!cleanToken) {
      return { ok: false, description: 'Bot Token is required.' };
    }
    if (!cleanChatId) {
      return { ok: false, description: 'Admin Chat ID is required.' };
    }

    const webhookUrl = `${this.getBackendBaseUrl(params.publicBaseUrl)}/api/telegram/webhook`;
    await adminService.updateSettings({
      telegram_bot_token: cleanToken,
      telegram_admin_chat_id: cleanChatId,
      telegram_webhook_url: webhookUrl,
      telegram_bot_disabled: 'false',
    });

    return this.autoRegisterWebhook(params.publicBaseUrl);
  },

  /**
   * Admin: Delete Telegram webhook, clear credentials in app_settings, and disable bot.
   */
  async disconnectBot(): Promise<{ ok: boolean; description?: string }> {
    const creds = await this.resolveCredentials();
    let deleteDesc = 'Webhook deleted.';

    if (creds.botToken) {
      try {
        const res = await fetch(`https://api.telegram.org/bot${creds.botToken}/deleteWebhook`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ drop_pending_updates: false }),
        });
        const data: any = await res.json().catch(() => ({}));
        deleteDesc = data?.description || (data?.ok ? 'Webhook deleted from Telegram.' : 'Telegram deleteWebhook returned warning.');
      } catch (err: any) {
        deleteDesc = err?.message || 'Failed to call Telegram deleteWebhook; cleared locally.';
      }
    }

    await adminService.updateSettings({
      telegram_bot_token: '',
      telegram_admin_chat_id: '',
      telegram_webhook_url: '',
      telegram_bot_disabled: 'true',
    });

    return { ok: true, description: deleteDesc };
  },

  /**
   * Send a plain/HTML Telegram message to a specific chat.
   */
  async sendMessage(chatId: string | number, text: string): Promise<{ ok: boolean; description?: string; raw?: any }> {
    const creds = await this.resolveCredentials();
    if (creds.disabled || !creds.botToken) {
      return { ok: false, description: 'Telegram bot is disabled or token is missing.' };
    }

    try {
      const res = await fetch(`https://api.telegram.org/bot${creds.botToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text,
          parse_mode: 'HTML',
        }),
      });
      const data: any = await res.json().catch(() => ({}));
      if (!data.ok) {
        console.error('[Telegram Bot] sendMessage error:', JSON.stringify(data));
      }
      return { ok: Boolean(data.ok), description: data.description, raw: data };
    } catch (err: any) {
      console.error('[Telegram Bot] sendMessage network error:', err?.message || err);
      return { ok: false, description: err?.message || 'Network error' };
    }
  },

  /**
   * Send a rich instant payment/deposit/plan/watch-pass alert to Telegram Admin with Approve / Reject inline buttons.
   */
  async sendPaymentAlert(details: TelegramPaymentAlertDetails): Promise<{ ok: boolean; success: boolean; messageId?: number; response?: any; error?: string } | null> {
    const creds = await this.resolveCredentials();
    if (creds.disabled) {
      console.log('[Telegram Bot] Bot is disabled in Admin settings. Skipping payment alert.');
      return null;
    }
    const { botToken, chatId } = creds;

    if (!botToken || !chatId) {
      console.log('[Telegram Bot] Bot Token or Admin Chat ID not configured. Skipping alert.');
      return null;
    }

    const escapeHtml = (text: string) =>
      text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

    const formattedTime = details.submittedAt
      ? new Date(details.submittedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'medium' })
      : new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'medium' });

    const reqTypeLabel = escapeHtml(formatProductTypeLabel(details.productType));
    const itemLabel = escapeHtml(
      details.planName
        ? `${details.planName}`
        : (details.productType || 'Catalog Title / Content')
    );

    const contactInfo = escapeHtml(
      details.userEmail || details.userPhone || (details.userId ? `User ID: ${details.userId}` : 'Not provided')
    );
    const userName = escapeHtml(details.userName || 'Anonymous User');
    const utr = escapeHtml(details.utr || '');
    const paymentId = escapeHtml(details.paymentId || '');

    const messageHtml = [
      `🔔 <b>NEW ${reqTypeLabel.toUpperCase()} REQUEST</b>`,
      ``,
      `📌 <b>Type:</b> ${reqTypeLabel}`,
      `👤 <b>User:</b> ${userName}`,
      `📧 <b>Contact:</b> ${contactInfo}`,
      `💎 <b>Plan / Item:</b> ${itemLabel}`,
      `💵 <b>Amount:</b> ₹${details.amountRupees}`,
      `🔢 <b>UTR / Ref No:</b> <code>${utr}</code>`,
      `🕒 <b>Time (IST):</b> ${formattedTime} IST`,
      `🆔 <b>Request ID:</b> <code>${paymentId}</code>`,
      ``,
      `<i>Tap below to verify and grant immediate access:</i>`
    ].join('\n');

    const inlineKeyboard = {
      inline_keyboard: [
        [
          { text: '✅ Approve', callback_data: `approve_pay:${details.paymentId}` },
          { text: '❌ Reject', callback_data: `reject_pay:${details.paymentId}` }
        ]
      ]
    };

    // If payment screenshot URL is provided, try sending photo first
    if (details.screenshotUrl && details.screenshotUrl.trim().startsWith('http')) {
      try {
        const photoUrl = `https://api.telegram.org/bot${botToken}/sendPhoto`;
        const res = await fetch(photoUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: chatId,
            photo: details.screenshotUrl.trim(),
            caption: messageHtml,
            parse_mode: 'HTML',
            reply_markup: inlineKeyboard
          })
        });

        const data: any = await res.json().catch(() => ({}));
        if (data.ok) {
          console.log(`[Telegram Bot] ✓ Payment photo alert sent for payment ${details.paymentId}`);
          return { ok: true, success: true, messageId: data.result?.message_id, response: data };
        } else {
          console.warn('[Telegram Bot] sendPhoto returned error, falling back to sendMessage:', JSON.stringify(data));
        }
      } catch (err: any) {
        console.warn('[Telegram Bot] Failed to send photo, falling back to sendMessage:', err?.message || err);
      }
    }

    // Default or fallback: Send text message
    try {
      const textUrl = `https://api.telegram.org/bot${botToken}/sendMessage`;
      const fullText = details.screenshotUrl
        ? `${messageHtml}\n\n🖼️ <b>Screenshot:</b> <a href="${escapeHtml(details.screenshotUrl)}">View Payment Screenshot</a>`
        : messageHtml;

      const res = await fetch(textUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: fullText,
          parse_mode: 'HTML',
          disable_web_page_preview: false,
          reply_markup: inlineKeyboard
        })
      });

      const data: any = await res.json().catch(() => ({}));
      if (data.ok) {
        console.log(`[Telegram Bot] ✓ Payment alert sent for payment ${details.paymentId}`);
        return { ok: true, success: true, messageId: data.result?.message_id, response: data };
      } else {
        console.error('[Telegram Bot] sendMessage error:', JSON.stringify(data, null, 2));
        return { ok: false, success: false, response: data, error: data.description || 'Telegram rejected message' };
      }
    } catch (err: any) {
      console.error('[Telegram Bot] Network error sending payment alert:', err?.message || err);
      return { ok: false, success: false, error: err?.message || 'Network error' };
    }
  },

  /**
   * Stop loading spinner on Telegram client when button is tapped.
   */
  async answerCallbackQuery(callbackQueryId: string, text?: string, showAlert = false): Promise<boolean> {
    const creds = await this.resolveCredentials();
    if (!creds.botToken || !callbackQueryId) return false;

    try {
      const url = `https://api.telegram.org/bot${creds.botToken}/answerCallbackQuery`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          callback_query_id: callbackQueryId,
          text: (text || 'Processing...').slice(0, 200),
          show_alert: showAlert
        })
      });
      const data: any = await res.json().catch(() => ({}));
      if (!data.ok) {
        console.warn('[Telegram Bot] answerCallbackQuery error:', JSON.stringify(data));
      }
      return Boolean(data.ok);
    } catch (err: any) {
      console.warn('[Telegram Bot] answerCallbackQuery network error:', err?.message || err);
      return false;
    }
  },

  /**
   * Update the Telegram message after action (Approve / Reject) and remove inline buttons.
   */
  async updateMessageStatus(params: {
    chatId: string | number;
    messageId: number;
    action: 'APPROVED' | 'REJECTED';
    paymentId: string;
    originalText?: string;
    isCaption?: boolean;
    adminName?: string;
  }): Promise<boolean> {
    const creds = await this.resolveCredentials();
    if (!creds.botToken || !params.chatId || !params.messageId) return false;

    const escapeHtml = (text: string) =>
      text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

    const actionTime = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'medium' });
    const safeAdmin = escapeHtml(params.adminName || 'Admin');
    const statusLine = params.action === 'APPROVED'
      ? `\n\n══════════════════════\n✅ <b>APPROVED</b> by ${safeAdmin} at ${actionTime} IST`
      : `\n\n══════════════════════\n❌ <b>REJECTED</b> by ${safeAdmin} at ${actionTime} IST`;

    const baseText = escapeHtml(params.originalText || `Request ID: ${params.paymentId}`);
    const newText = `${baseText}${statusLine}`;

    const endpoint = params.isCaption ? 'editMessageCaption' : 'editMessageText';
    const body: any = {
      chat_id: params.chatId,
      message_id: params.messageId,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [] }
    };

    if (params.isCaption) {
      body.caption = newText;
    } else {
      body.text = newText;
    }

    try {
      const url = `https://api.telegram.org/bot${creds.botToken}/${endpoint}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const data: any = await res.json().catch(() => ({}));
      if (data.ok) return true;

      console.warn(`[Telegram Bot] ${endpoint} failed:`, JSON.stringify(data));
      // Fallback: strip inline buttons even if message text/caption edit failed
      const markupRes = await fetch(`https://api.telegram.org/bot${creds.botToken}/editMessageReplyMarkup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: params.chatId,
          message_id: params.messageId,
          reply_markup: { inline_keyboard: [] }
        })
      });
      const markupData: any = await markupRes.json().catch(() => ({}));
      return Boolean(markupData.ok);
    } catch (err: any) {
      console.warn('[Telegram Bot] Failed to edit message:', err?.message || err);
      return false;
    }
  }
};

export const sendPaymentRequestTelegramAlert = telegramService.sendPaymentAlert.bind(telegramService);
