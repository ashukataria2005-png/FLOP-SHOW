import { Router, Request, Response } from 'express';
import { paymentRequestService } from '../services/paymentRequestService.js';
import { cashfreeService } from '../services/cashfreeService.js';
import { bumpConfigRevision } from '../services/configRevisionService.js';
import { telegramService } from '../services/telegramService.js';
import { recordAdminAuditLog } from '../services/auditLogService.js';
import { userRepository } from '../repositories/userRepository.js';
import { requireAuth, AuthenticatedRequest } from '../middlewares/authMiddleware.js';
import { requireAdmin, requirePermission, requireAnyPermission } from '../middlewares/adminMiddleware.js';

export const paymentRouter = Router();

// ============================================================================
// 1. PUBLIC PAYMENT CONFIG (for Recharge Modal)
// ============================================================================
paymentRouter.get('/config', async (_req, res, next) => {
  try {
    const config = await paymentRequestService.getPublicPaymentConfig();
    res.json(config);
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// 2. AUTHENTICATED USER PAYMENT ENDPOINTS
// ============================================================================

// Submit a new manual UPI payment request with UTR
paymentRouter.post('/submit-request', requireAuth, async (req: AuthenticatedRequest, res: Response, next) => {
  try {
    const { amount, utr, userName, userEmail, contentId, productType, planId, planName, promoCode, screenshotUrl, screenshot } = req.body;
    const request = await paymentRequestService.submitPaymentRequest(req.user!.id, {
      amountRupees: amount !== undefined && amount !== null && amount !== '' ? Number(amount) : undefined,
      utr,
      userName: userName || (req.user as any)?.name,
      userEmail: userEmail || req.user!.email,
      contentId: contentId || null,
      productType: productType || 'MOVIE',
      planId: planId || null,
      planName: planName || null,
      promoCode: promoCode || null,
      screenshotUrl: screenshotUrl || screenshot || null,
    });

    const isApproved = request.status === 'APPROVED';

    res.status(201).json({
      success: true,
      message: isApproved
        ? 'Payment approved! Access is now active.'
        : 'Payment request submitted successfully. Awaiting administrator verification.',
      payment: request,
    });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// 4. CASHFREE PAYMENT GATEWAY ROUTES (PG v2023-08-01)
// ============================================================================

// Admin: Get masked Cashfree configuration
paymentRouter.get('/admin/cashfree', requireAuth, requireAnyPermission(['settings', 'payments', 'monetization']), async (_req, res, next) => {
  try {
    const config = await cashfreeService.getAdminMaskedConfig();
    res.json({ success: true, config });
  } catch (err) {
    next(err);
  }
});

// Admin: Save Cashfree configuration
paymentRouter.post('/admin/cashfree', requireAuth, requireAnyPermission(['settings', 'payments', 'monetization']), async (req: AuthenticatedRequest, res, next) => {
  try {
    const { enabled, environment, appId, secretKey } = req.body || {};
    const updated = await cashfreeService.updateAdminConfig({
      enabled: typeof enabled === 'boolean' ? enabled : undefined,
      environment: environment === 'sandbox' ? 'sandbox' : environment === 'production' ? 'production' : undefined,
      appId: typeof appId === 'string' ? appId : undefined,
      secretKey: typeof secretKey === 'string' ? secretKey : undefined,
    });
    await bumpConfigRevision().catch(() => {});
    void recordAdminAuditLog({
      adminId: req.user!.id,
      action: 'UPDATE_CASHFREE_SETTINGS',
      targetType: 'payment_settings',
      targetId: 'cashfree',
      details: { enabled: updated.enabled, environment: updated.environment },
      req,
    });
    res.json({
      success: true,
      message: 'Cashfree gateway settings updated successfully.',
      config: updated,
    });
  } catch (err) {
    next(err);
  }
});

// Admin: Test Cashfree credentials & environment match
paymentRouter.post('/admin/cashfree/test', requireAuth, requireAnyPermission(['settings', 'payments', 'monetization']), async (req, res, next) => {
  try {
    const result = await cashfreeService.testConnection({
      environment: req.body?.environment === 'sandbox' ? 'sandbox' : req.body?.environment === 'production' ? 'production' : undefined,
      appId: typeof req.body?.appId === 'string' ? req.body.appId : undefined,
      secretKey: typeof req.body?.secretKey === 'string' ? req.body.secretKey : undefined,
    });
    res.json({ success: result.connected, ...result });
  } catch (err) {
    next(err);
  }
});

// Admin: Reconcile all PAID Cashfree orders and grant missing entitlements
paymentRouter.post('/admin/cashfree/reconcile-all', requireAuth, requireAnyPermission(['settings', 'payments', 'monetization']), async (req: AuthenticatedRequest, res, next) => {
  try {
    const result = await cashfreeService.reconcileAllPaidOrders();
    void recordAdminAuditLog({
      adminId: req.user!.id,
      action: 'RECONCILE_CASHFREE_ENTITLEMENTS',
      targetType: 'payment_orders',
      targetId: 'cashfree_all_paid',
      details: {
        scannedCount: result.scannedCount,
        repairedCount: result.repairedCount,
        alreadyActiveCount: result.alreadyActiveCount,
      },
      req,
    });
    res.json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

// User: Create Cashfree Order (validates prices & real customerPhone strictly server-side)
paymentRouter.post('/cashfree/create-order', requireAuth, async (req: AuthenticatedRequest, res: Response, next) => {
  try {
    const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    const backendOrigin = `${req.protocol}://${req.get('host')}`;
    const dbUser = await userRepository.findById(req.user!.id).catch(() => null);
    const result = await cashfreeService.createOrder(
      {
        id: req.user!.id,
        name: dbUser?.name || (req.user as any)?.name,
        email: dbUser?.email || req.user!.email,
        phone: dbUser?.phone || (req.user as any)?.phone || undefined,
      },
      {
        purpose: req.body?.purpose,
        planId: req.body?.planId,
        contentId: req.body?.contentId,
        amount: req.body?.amount !== undefined ? Number(req.body.amount) : undefined,
        promoCode: req.body?.promoCode,
        customerPhone: typeof req.body?.customerPhone === 'string' ? req.body.customerPhone : undefined,
        frontendOrigin: originHeader,
        backendOrigin,
      }
    );
    res.status(201).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

// User: Verify Cashfree Order & Atomically Fulfill Purchase
paymentRouter.post('/cashfree/verify', requireAuth, async (req: AuthenticatedRequest, res: Response, next) => {
  try {
    const orderId = String(req.body?.orderId || req.body?.order_id || '').trim();
    if (!orderId) {
      return res.status(400).json({ error: { code: 'MISSING_ORDER_ID', message: 'orderId is required.' } });
    }
    const result = await cashfreeService.verifyOrder(orderId, req.user!.id);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// User: Reconcile recent PENDING orders (fallback even if webhook missed or browser closed early)
paymentRouter.post('/cashfree/sync-pending', requireAuth, async (req: AuthenticatedRequest, res: Response, next) => {
  try {
    const result = await cashfreeService.syncPendingOrdersForUser(req.user!.id);
    res.json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

// Public: Cashfree Webhook Handler (HMAC-SHA256 verified)
paymentRouter.post('/cashfree/webhook', async (req: Request, res: Response, next) => {
  try {
    const rawBody = (req as any).rawBody || JSON.stringify(req.body || {});
    const outcome = await cashfreeService.handleWebhook(req.headers, rawBody, req.body);
    res.json({ success: true, ...outcome });
  } catch (err) {
    next(err);
  }
});

// Get authenticated user's payment requests
paymentRouter.get('/my-requests', requireAuth, async (req: AuthenticatedRequest, res: Response, next) => {
  try {
    const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 50;
    const requests = await paymentRequestService.getUserRequests(req.user!.id, limit);
    res.json({ count: requests.length, requests });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// 3. ADMIN-ONLY VERIFICATION & SETTINGS ENDPOINTS
// ============================================================================

// Admin metrics
paymentRouter.get('/admin/metrics', requireAuth, requirePermission('payments'), async (_req, res, next) => {
  try {
    const metrics = await paymentRequestService.getMetrics();
    res.json(metrics);
  } catch (err) {
    next(err);
  }
});

// Admin list all requests (filter by status: PENDING, APPROVED, REJECTED, ALL)
paymentRouter.get('/admin/requests', requireAuth, requirePermission('payments'), async (req, res, next) => {
  try {
    const status = (req.query.status as string) || 'ALL';
    const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 100;
    const requests = await paymentRequestService.getAllRequests(status, limit);
    res.json({ count: requests.length, requests });
  } catch (err) {
    next(err);
  }
});

// Admin get payment configuration
paymentRouter.get('/admin/settings', requireAuth, requireAnyPermission(['settings', 'payments', 'monetization']), async (_req, res, next) => {
  try {
    const config = await paymentRequestService.getPublicPaymentConfig();
    res.json(config);
  } catch (err) {
    next(err);
  }
});

// Admin update payment configuration
paymentRouter.post('/admin/settings', requireAuth, requireAnyPermission(['settings', 'payments', 'monetization']), async (req: AuthenticatedRequest, res, next) => {
  try {
    const { upiId, merchantName, approvalMode } = req.body;
    // Only pass 'enabled' when it is explicitly provided; otherwise undefined preserves existing value.
    const enabled = 'enabled' in req.body ? Boolean(req.body.enabled) : undefined;
    const updated = await paymentRequestService.updatePaymentConfig({
      upiId,
      enabled,
      merchantName,
      approvalMode,
    });
    void recordAdminAuditLog({
      adminId: req.user!.id,
      action: 'UPDATE_PAYMENT_SETTINGS',
      targetType: 'payment_settings',
      targetId: 'upi',
      details: { enabled, approvalMode },
      req,
    });
    res.json({
      success: true,
      message: 'UPI payment settings updated successfully.',
      config: updated,
    });
  } catch (err) {
    next(err);
  }
});

// Admin approve payment request and atomically credit wallet
paymentRouter.post('/admin/requests/:id/approve', requireAuth, requirePermission('payments'), async (req: AuthenticatedRequest, res: Response, next) => {
  try {
    const id = String(req.params.id);
    const { adminNote } = req.body;
    const result = await paymentRequestService.approvePayment(req.user!.id, id, adminNote);
    void recordAdminAuditLog({
      adminId: req.user!.id,
      action: 'APPROVE_PAYMENT_REQUEST',
      targetType: 'payment_request',
      targetId: id,
      details: { adminNote },
      req,
    });
    res.json({
      success: true,
      ...result,
    });
  } catch (err) {
    next(err);
  }
});

// Admin reject payment request
paymentRouter.post('/admin/requests/:id/reject', requireAuth, requirePermission('payments'), async (req: AuthenticatedRequest, res: Response, next) => {
  try {
    const id = String(req.params.id);
    const { adminNote } = req.body;
    const payment = await paymentRequestService.rejectPayment(req.user!.id, id, adminNote);
    void recordAdminAuditLog({
      adminId: req.user!.id,
      action: 'REJECT_PAYMENT_REQUEST',
      targetType: 'payment_request',
      targetId: id,
      details: { adminNote },
      req,
    });
    res.json({
      success: true,
      message: 'Payment request rejected. Wallet balance unchanged.',
      payment,
    });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// 4. TELEGRAM INSTANT PAYMENT WEBHOOK (1-Click Approve / Reject Bot)
// Endpoint: POST /api/payments/telegram-webhook
// ============================================================================

export async function telegramWebhookHandler(req: Request, res: Response): Promise<void> {
  // Always return 200 OK fast to acknowledge Telegram update delivery
  try {
    const update = req.body || {};

    // Handle /start and plain text commands
    if (update.message?.chat?.id && typeof update.message.text === 'string') {
      const chatId = update.message.chat.id;
      const text = update.message.text.trim();
      if (text.startsWith('/start')) {
        await telegramService.sendMessage(
          chatId,
          `✅ <b>FLOPSHOW Admin Bot Active!</b>\n\nYour Chat ID: <code>${chatId}</code>\n\nCopy this Chat ID into <b>Admin Panel → Purchases → Telegram Bot</b> to receive instant payment alerts.`
        );
      }
      res.status(200).json({ ok: true });
      return;
    }

    const callbackQuery = update.callback_query;

    if (callbackQuery) {
      const callbackQueryId = String(callbackQuery.id);
      const data = String(callbackQuery.data || '');
      const from = callbackQuery.from || {};
      const adminName = from.first_name
        ? `${from.first_name}${from.last_name ? ' ' + from.last_name : ''}`
        : (from.username ? `@${from.username}` : 'Telegram Admin');
      const message = callbackQuery.message;
      const chatId = message?.chat?.id;
      const messageId = message?.message_id;
      const isCaption = Boolean(message?.caption !== undefined && message?.caption !== null);
      const originalText = isCaption ? message?.caption : message?.text;

      console.log(`[Telegram Webhook] Received callback_query: ${data} from ${adminName} (from=${from.id}, chat=${chatId})`);

      const colonIdx = data.indexOf(':');
      if (colonIdx <= 0) {
        await telegramService.answerCallbackQuery(callbackQueryId, 'Unknown button action.', false);
        res.status(200).json({ ok: true });
        return;
      }

      const actionKey = data.slice(0, colonIdx);
      const paymentId = data.slice(colonIdx + 1).trim();

      if (
        actionKey === 'approve_pay' ||
        actionKey === 'reject_pay' ||
        actionKey === 'pay_approve' ||
        actionKey === 'pay_reject' ||
        actionKey === 'approve_pass' ||
        actionKey === 'reject_pass'
      ) {
        // Verify sender/chat authorization against configured telegram_admin_chat_id
        const creds = await telegramService.resolveCredentials();
        if (
          creds.chatId &&
          String(from.id || '') !== String(creds.chatId) &&
          String(chatId || '') !== String(creds.chatId)
        ) {
          console.warn(`[Telegram Webhook] Unauthorized callback attempt by from=${from.id} chat=${chatId} (expected ${creds.chatId})`);
          await telegramService.answerCallbackQuery(
            callbackQueryId,
            'Unauthorized: only configured Admin Chat ID can approve or reject.',
            true
          );
          res.status(200).json({ ok: true });
          return;
        }

        const isApprove = actionKey === 'approve_pay' || actionKey === 'pay_approve' || actionKey === 'approve_pass';

        if (paymentId.startsWith('test_')) {
          await telegramService.answerCallbackQuery(
            callbackQueryId,
            isApprove ? '✅ Test Alert Approved (Preview)' : '❌ Test Alert Rejected (Preview)',
            false
          );
          if (chatId && messageId) {
            await telegramService.updateMessageStatus({
              chatId,
              messageId,
              action: isApprove ? 'APPROVED' : 'REJECTED',
              paymentId,
              originalText,
              isCaption,
              adminName,
            });
          }
          res.status(200).json({ ok: true });
          return;
        }

        if (isApprove) {
          try {
            const approveResult = await paymentRequestService.approvePayment(
              `TELEGRAM_ADMIN (${adminName})`,
              paymentId,
              `Approved via Telegram 1-Click Bot by ${adminName}`
            );

            console.log(`[Telegram Webhook] ✓ Payment ${paymentId} approved by ${adminName}`);
            await telegramService.answerCallbackQuery(
              callbackQueryId,
              `✅ ${approveResult.message || 'Payment Approved!'}`,
              false
            );

            if (chatId && messageId) {
              await telegramService.updateMessageStatus({
                chatId,
                messageId,
                action: 'APPROVED',
                paymentId,
                originalText,
                isCaption,
                adminName,
              });
            }
          } catch (approveErr: any) {
            console.error(`[Telegram Webhook] Approval failed for ${paymentId}:`, approveErr?.message || approveErr);
            await telegramService.answerCallbackQuery(
              callbackQueryId,
              `❌ ${approveErr?.message || 'Approval failed'}`,
              true
            );
          }
        } else {
          try {
            await paymentRequestService.rejectPayment(
              `TELEGRAM_ADMIN (${adminName})`,
              paymentId,
              `Rejected via Telegram 1-Click Bot by ${adminName}`
            );

            console.log(`[Telegram Webhook] ✗ Payment ${paymentId} rejected by ${adminName}`);
            await telegramService.answerCallbackQuery(
              callbackQueryId,
              '❌ Payment Rejected.',
              false
            );

            if (chatId && messageId) {
              await telegramService.updateMessageStatus({
                chatId,
                messageId,
                action: 'REJECTED',
                paymentId,
                originalText,
                isCaption,
                adminName,
              });
            }
          } catch (rejectErr: any) {
            console.error(`[Telegram Webhook] Rejection failed for ${paymentId}:`, rejectErr?.message || rejectErr);
            await telegramService.answerCallbackQuery(
              callbackQueryId,
              `❌ ${rejectErr?.message || 'Rejection failed'}`,
              true
            );
          }
        }
      } else {
        await telegramService.answerCallbackQuery(callbackQueryId, 'Unsupported callback action.', false);
      }
    }

    res.status(200).json({ ok: true });
  } catch (err: any) {
    console.error('[Telegram Webhook] Error processing update:', err);
    res.status(200).json({ ok: false, error: err?.message || 'Internal error' });
  }
}

paymentRouter.post('/telegram-webhook', telegramWebhookHandler);

// Admin endpoint to manually trigger webhook registration
paymentRouter.post('/admin/telegram/register-webhook', requireAuth, requirePermission('payments'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { overrideBaseUrl } = req.body || {};
    const reg = await telegramService.autoRegisterWebhook(overrideBaseUrl);
    res.json({
      success: reg.ok,
      webhookUrl: reg.webhookUrl,
      message: reg.ok
        ? 'Telegram webhook successfully registered with Telegram API.'
        : (reg.description || 'Failed to register Telegram webhook.'),
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

// Admin endpoint to test Telegram payment alert
paymentRouter.post('/admin/telegram/test-alert', requireAuth, requirePermission('payments'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const result = await telegramService.sendPaymentAlert({
      paymentId: `test_${Date.now()}`,
      userId: req.user!.id,
      userName: (req.user as any)?.name || 'Admin Tester',
      userEmail: req.user!.email,
      amountRupees: 99,
      productType: 'SUBSCRIPTION',
      planName: 'VIP Monthly Test Pass',
      utr: 'TEST999988887777',
      submittedAt: new Date().toISOString(),
    });

    res.json({
      success: Boolean(result?.success),
      result,
      message: result?.success
        ? 'Test alert sent to Telegram admin channel!'
        : (result?.error || 'Failed to send test alert. Check Bot Token and Admin Chat ID in Admin Settings.'),
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

