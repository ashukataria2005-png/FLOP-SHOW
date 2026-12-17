import { Router, Request, Response } from 'express';
import { paymentRequestService } from '../services/paymentRequestService.js';
import { cashfreeService } from '../services/cashfreeService.js';
import { bumpConfigRevision } from '../services/configRevisionService.js';
import { telegramService } from '../services/telegramService.js';
import { recordAdminAuditLog } from '../services/auditLogService.js';
import { userRepository } from '../repositories/userRepository.js';
import { requireAuth, AuthenticatedRequest } from '../middlewares/authMiddleware.js';
import { requireAdmin, requirePermission, requireAnyPermission } from '../middlewares/adminMiddleware.js';
import { customizationConfigService } from '../services/customizationConfigService.js';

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

// Check authenticated user's Single-Title -> Monthly VIP Upgrade Offer eligibility & authoritative discount
paymentRouter.get('/upgrade-offer', requireAuth, async (req: AuthenticatedRequest, res: Response, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const offer = await customizationConfigService.getUpgradeOfferForUser(req.user!.id);
    res.json({ success: true, offer });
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

// Get authenticated user's payment requests (legacy manual)
paymentRouter.get('/my-requests', requireAuth, async (req: AuthenticatedRequest, res: Response, next) => {
  try {
    const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 50;
    const requests = await paymentRequestService.getUserRequests(req.user!.id, limit);
    res.json({ count: requests.length, requests });
  } catch (err) {
    next(err);
  }
});

// Unified User Payment History (Cashfree Automatic + Manual UPI, newest first)
paymentRouter.get('/my-history', requireAuth, async (req: AuthenticatedRequest, res: Response, next) => {
  try {
    const limit = Math.min(Math.max(req.query.limit ? parseInt(req.query.limit as string, 10) : 100, 1), 200);
    const userId = req.user!.id;

    const [cfOrders, manualRequests, dbUser] = await Promise.all([
      cashfreeService.listUserOrders(userId, limit),
      paymentRequestService.getUserRequests(userId, limit),
      userRepository.findById(userId).catch(() => null),
    ]);

    const formatPurposeLabel = (purpose: string, idOrContent?: string | null): string => {
      if (purpose === 'vip_plan' || purpose === 'SUBSCRIPTION') return 'VIP Plan';
      if (purpose === 'watch_pass' || purpose === 'WATCH_PASS') return 'Watch Pass';
      if (purpose === 'wallet_topup' || purpose === 'WALLET_TOPUP') return 'Wallet Recharge';
      if (purpose === 'SERIES' || String(idOrContent || '').includes('-tv-')) return 'Series';
      return 'Movie';
    };

    const cfMapped = cfOrders.map(o => {
      const normalizedStatus: 'SUCCESS' | 'PENDING' | 'FAILED' =
        o.status === 'PAID' ? 'SUCCESS' : o.status === 'FAILED' ? 'FAILED' : 'PENDING';
      return {
        orderId: o.order_id,
        itemTitle:
          o.plan_name ||
          (o.purpose === 'wallet_topup' ? 'Wallet Recharge' : o.item_id || 'Flopshow Pass'),
        itemType: formatPurposeLabel(o.purpose, o.content_id || o.item_id),
        amount: Number(o.amount_rupees || Math.round((o.amount_paise || 0) / 100)),
        amountPaise: Number(o.amount_paise || 0),
        gateway: 'cashfree' as const,
        status: normalizedStatus,
        utr: o.utr || null,
        cfPaymentId: o.cf_payment_id || null,
        customerName: o.customer_name || dbUser?.name || (req.user as any)?.name || null,
        customerPhone: o.customer_phone || dbUser?.phone || (req.user as any)?.phone || null,
        payerUpiId: o.payer_upi_id || null,
        failureReason: o.failure_reason || null,
        createdAt: o.created_at,
        paidAt: o.fulfilled_at || null,
      };
    });

    const manualMapped = manualRequests.map(r => {
      const normalizedStatus: 'SUCCESS' | 'PENDING' | 'FAILED' =
        r.status === 'APPROVED' ? 'SUCCESS' : r.status === 'REJECTED' ? 'FAILED' : 'PENDING';
      return {
        orderId: r.id,
        itemTitle: r.plan_name || r.plan_id || 'Flopshow Access',
        itemType: formatPurposeLabel(r.product_type || 'MOVIE', r.content_id),
        amount: Math.round((Number(r.amount || 0)) / 100),
        amountPaise: Number(r.amount || 0),
        gateway: 'manual' as const,
        status: normalizedStatus,
        utr: r.utr || null,
        cfPaymentId: null,
        customerName: r.user_name || dbUser?.name || (req.user as any)?.name || null,
        customerPhone: dbUser?.phone || (req.user as any)?.phone || null,
        payerUpiId: null,
        failureReason: r.status === 'REJECTED' ? (r.admin_note || 'Rejected') : null,
        createdAt: r.submitted_at,
        paidAt: r.status === 'APPROVED' ? r.processed_at || null : null,
      };
    });

    const history = [...cfMapped, ...manualMapped]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, limit);

    res.json({ count: history.length, history });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// 3. ADMIN-ONLY VERIFICATION & SETTINGS ENDPOINTS
// ============================================================================

// Admin metrics (combined Manual UPI + Automatic Cashfree orders)
paymentRouter.get('/admin/metrics', requireAuth, requirePermission('payments'), async (_req, res, next) => {
  try {
    const [manualMetrics, cfMetrics] = await Promise.all([
      paymentRequestService.getMetrics(),
      cashfreeService.getAdminOrderMetrics(),
    ]);
    res.json({
      pendingCount: (manualMetrics.pendingCount || 0) + (cfMetrics.pendingCount || 0),
      pendingAmountPaise: (manualMetrics.pendingAmountPaise || 0) + (cfMetrics.pendingAmountPaise || 0),
      approvedCount: (manualMetrics.approvedCount || 0) + (cfMetrics.approvedCount || 0),
      approvedAmountPaise: (manualMetrics.approvedAmountPaise || 0) + (cfMetrics.approvedAmountPaise || 0),
      rejectedCount: (manualMetrics.rejectedCount || 0) + (cfMetrics.rejectedCount || 0),
      rejectedAmountPaise: (manualMetrics.rejectedAmountPaise || 0) + (cfMetrics.rejectedAmountPaise || 0),
    });
  } catch (err) {
    next(err);
  }
});

// Admin list all requests (unified Manual + Automatic Cashfree, filter by status: PENDING, APPROVED, REJECTED, ALL)
paymentRouter.get('/admin/requests', requireAuth, requirePermission('payments'), async (req, res, next) => {
  try {
    const status = (req.query.status as string) || 'ALL';
    const limit = Math.min(Math.max(req.query.limit ? parseInt(req.query.limit as string, 10) : 150, 1), 500);
    const [manualReqs, cfOrders] = await Promise.all([
      paymentRequestService.getAllRequests(status, limit),
      cashfreeService.listAdminOrders(status, limit),
    ]);

    const normalizedManual = manualReqs.map((r: any) => ({
      ...r,
      gateway: 'manual' as const,
      gateway_label: 'Manual UPI',
      raw_status: r.status,
      customer_phone: r.customer_phone || null,
      payer_upi_id: null,
      cf_order_id: null,
      cf_payment_id: null,
      failure_reason: null,
    }));

    const normalizedCf = cfOrders.map((o) => {
      const unifiedStatus: 'PENDING' | 'APPROVED' | 'REJECTED' =
        o.status === 'PAID' ? 'APPROVED' : o.status === 'FAILED' ? 'REJECTED' : 'PENDING';
      const productType =
        o.purpose === 'vip_plan'
          ? 'SUBSCRIPTION'
          : o.purpose === 'watch_pass'
            ? 'WATCH_PASS'
            : o.purpose === 'wallet_topup'
              ? 'WALLET_TOPUP'
              : String(o.content_id || o.item_id || '').includes('-tv-')
                ? 'SERIES'
                : 'MOVIE';
      return {
        id: o.order_id,
        user_id: o.user_id,
        user_name: o.customer_name || null,
        user_email: o.customer_email || null,
        customer_phone: o.customer_phone || null,
        amount: o.amount_paise,
        upi_id_snapshot: 'Cashfree Automatic Gateway',
        utr: o.utr || '',
        status: unifiedStatus,
        raw_status: o.status,
        product_type: productType,
        plan_id: o.item_id || null,
        plan_name: o.plan_name || (o.purpose === 'wallet_topup' ? 'Wallet Recharge' : o.item_id),
        content_id: o.content_id || null,
        promo_code: o.promo_code || null,
        original_amount: o.original_amount_rupees ? o.original_amount_rupees * 100 : null,
        discount_percent: o.discount_percent ?? null,
        admin_id: o.admin_id || (o.status === 'PAID' ? 'CASHFREE_AUTO' : null),
        admin_note: o.admin_note || o.failure_reason || null,
        submitted_at: o.created_at,
        processed_at: o.fulfilled_at || (o.status === 'FAILED' ? o.updated_at : null),
        gateway: 'cashfree' as const,
        gateway_label: 'Automatic (Cashfree)',
        payer_upi_id: o.payer_upi_id || null,
        cf_order_id: o.cf_order_id || null,
        cf_payment_id: o.cf_payment_id || null,
        failure_reason: o.failure_reason || null,
      };
    });

    const requests = [...normalizedCf, ...normalizedManual]
      .sort((a, b) => new Date(b.submitted_at).getTime() - new Date(a.submitted_at).getTime())
      .slice(0, limit);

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

// Admin approve payment request and atomically activate entitlement (Manual UPI + Automatic Cashfree)
paymentRouter.post('/admin/requests/:id/approve', requireAuth, requirePermission('payments'), async (req: AuthenticatedRequest, res: Response, next) => {
  try {
    const id = String(req.params.id);
    const { adminNote } = req.body || {};
    const isCashfreeOrder = id.startsWith('FS_');
    const result = isCashfreeOrder
      ? await cashfreeService.adminApproveOrder(req.user!.id, id, adminNote)
      : await paymentRequestService.approvePayment(req.user!.id, id, adminNote);
    void recordAdminAuditLog({
      adminId: req.user!.id,
      action: isCashfreeOrder ? 'APPROVE_CASHFREE_ORDER' : 'APPROVE_PAYMENT_REQUEST',
      targetType: 'payment_request',
      targetId: id,
      details: { adminNote, gateway: isCashfreeOrder ? 'cashfree' : 'manual' },
      req,
    });
    res.json({
      success: true,
      ...result,
    });
  } catch (err: any) {
    const statusCode =
      typeof err?.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 600
        ? err.statusCode
        : 500;
    const msg = typeof err?.message === 'string' && err.message.trim()
      ? err.message.trim()
      : 'Failed to approve payment order.';
    console.error(`[Payments Admin Approve] ${req.params.id}:`, err);
    res.status(statusCode).json({
      success: false,
      message: msg,
      error: {
        code: err?.code || 'APPROVE_FAILED',
        message: msg,
      },
    });
  }
});

// Admin reject payment request (Manual UPI + pending Automatic Cashfree)
paymentRouter.post('/admin/requests/:id/reject', requireAuth, requirePermission('payments'), async (req: AuthenticatedRequest, res: Response, next) => {
  try {
    const id = String(req.params.id);
    const { adminNote } = req.body || {};
    const isCashfreeOrder = id.startsWith('FS_');
    const payment = isCashfreeOrder
      ? await cashfreeService.adminRejectOrder(req.user!.id, id, adminNote)
      : await paymentRequestService.rejectPayment(req.user!.id, id, adminNote);
    void recordAdminAuditLog({
      adminId: req.user!.id,
      action: isCashfreeOrder ? 'REJECT_CASHFREE_ORDER' : 'REJECT_PAYMENT_REQUEST',
      targetType: 'payment_request',
      targetId: id,
      details: { adminNote, gateway: isCashfreeOrder ? 'cashfree' : 'manual' },
      req,
    });
    res.json({
      success: true,
      message: isCashfreeOrder
        ? 'Automatic order marked as rejected/failed.'
        : 'Payment request rejected. Wallet balance unchanged.',
      payment,
    });
  } catch (err: any) {
    const statusCode =
      typeof err?.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 600
        ? err.statusCode
        : 500;
    const msg = typeof err?.message === 'string' && err.message.trim()
      ? err.message.trim()
      : 'Failed to reject payment order.';
    console.error(`[Payments Admin Reject] ${req.params.id}:`, err);
    res.status(statusCode).json({
      success: false,
      message: msg,
      error: {
        code: err?.code || 'REJECT_FAILED',
        message: msg,
      },
    });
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

