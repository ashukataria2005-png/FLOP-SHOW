import { api } from '../services/api';

declare global {
  interface Window {
    Cashfree?: (opts: { mode: 'production' | 'sandbox' }) => {
      checkout: (opts: {
        paymentSessionId: string;
        redirectTarget?: '_modal' | '_self' | '_blank' | '_top';
      }) => Promise<{
        error?: { message?: string };
        redirect?: boolean;
        paymentDetails?: { paymentMessage?: string };
      }>;
    };
  }
}

export const PENDING_CF_ORDER_KEY = 'flopshow_pending_cf_order';

export interface PendingCheckoutOrder {
  orderId: string;
  createdAt: number;
}

export function savePendingCheckoutOrder(orderId: string): void {
  try {
    localStorage.setItem(
      PENDING_CF_ORDER_KEY,
      JSON.stringify({ orderId, createdAt: Date.now() })
    );
  } catch {
    // ignore storage limits
  }
}

export function getPendingCheckoutOrder(): PendingCheckoutOrder | null {
  try {
    const raw = localStorage.getItem(PENDING_CF_ORDER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingCheckoutOrder;
    if (!parsed?.orderId || typeof parsed.createdAt !== 'number') return null;
    if (Date.now() - parsed.createdAt > 24 * 60 * 60 * 1000) {
      localStorage.removeItem(PENDING_CF_ORDER_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearPendingCheckoutOrder(orderId?: string): void {
  try {
    if (orderId) {
      const existing = getPendingCheckoutOrder();
      if (existing && existing.orderId !== orderId) return;
    }
    localStorage.removeItem(PENDING_CF_ORDER_KEY);
  } catch {
    // ignore
  }
}

let sdkLoadPromise: Promise<void> | null = null;

export function loadCashfreeSdk(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Instant checkout requires a browser environment.'));
  }
  if (typeof window.Cashfree === 'function') {
    return Promise.resolve();
  }
  if (sdkLoadPromise) {
    return sdkLoadPromise;
  }

  sdkLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-cashfree-sdk="v3"]');
    if (existing) {
      existing.addEventListener('load', () => resolve());
      existing.addEventListener('error', () => {
        sdkLoadPromise = null;
        reject(new Error('Failed to load secure UPI checkout.'));
      });
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://sdk.cashfree.com/js/v3/cashfree.js';
    script.async = true;
    script.setAttribute('data-cashfree-sdk', 'v3');
    script.onload = () => resolve();
    script.onerror = () => {
      sdkLoadPromise = null;
      reject(new Error('Unable to load secure UPI checkout. Please check your internet connection.'));
    };
    document.head.appendChild(script);
  });

  return sdkLoadPromise;
}

export async function verifyOrderWithRetry(
  orderId: string,
  maxAttempts = 3,
  delayMs = 2000
): Promise<{
  success: boolean;
  status: 'PAID' | 'PENDING' | 'FAILED';
  message: string;
}> {
  let lastRes: { success: boolean; status: 'PAID' | 'PENDING' | 'FAILED'; message: string } = {
    success: false,
    status: 'PENDING',
    message: 'Payment verification pending.',
  };

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const verified = await api.payments.verifyCashfreeOrder(orderId);
      lastRes = {
        success: Boolean(verified.success && verified.status === 'PAID'),
        status: verified.status || 'PENDING',
        message: verified.message || 'Payment verification pending.',
      };
      if (lastRes.status === 'PAID' || lastRes.status === 'FAILED') {
        clearPendingCheckoutOrder(orderId);
        return lastRes;
      }
    } catch (err: any) {
      lastRes = {
        success: false,
        status: 'PENDING',
        message: err?.message || 'Unable to verify payment right now.',
      };
    }

    if (attempt < maxAttempts) {
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }

  return lastRes;
}

export interface RunCashfreeCheckoutOptions {
  purpose: 'vip_plan' | 'watch_pass' | 'single_title' | 'wallet_topup';
  planId?: string | null;
  contentId?: string | null;
  amount?: number;
  promoCode?: string | null;
  customerPhone?: string;
  onOrderCreated?: (orderId: string) => void;
  onEntitledRefresh?: () => Promise<void>;
}

export async function runCashfreeCheckout(options: RunCashfreeCheckoutOptions): Promise<{
  success: boolean;
  status: 'PAID' | 'PENDING' | 'FAILED' | 'CANCELLED';
  orderId?: string;
  customerPhone?: string;
  message: string;
}> {
  const order = await api.payments.createCashfreeOrder({
    purpose: options.purpose,
    planId: options.planId,
    contentId: options.contentId,
    amount: options.amount,
    promoCode: options.promoCode,
    customerPhone: options.customerPhone,
  });

  savePendingCheckoutOrder(order.orderId);
  if (options.onOrderCreated) {
    options.onOrderCreated(order.orderId);
  }

  await loadCashfreeSdk();
  if (typeof window.Cashfree !== 'function') {
    throw new Error('Instant UPI checkout failed to initialize.');
  }

  const cashfree = window.Cashfree({
    mode: order.environment === 'sandbox' ? 'sandbox' : 'production',
  });

  let checkoutRes: {
    error?: { message?: string };
    redirect?: boolean;
    paymentDetails?: { paymentMessage?: string };
  };

  try {
    checkoutRes = await cashfree.checkout({
      paymentSessionId: order.paymentSessionId,
      redirectTarget: '_modal',
    });
  } catch {
    checkoutRes = await cashfree.checkout({
      paymentSessionId: order.paymentSessionId,
      redirectTarget: '_self',
    });
  }

  // Even if checkoutRes?.error appears after a partial UPI switch, check backend once/retry
  const verified = await verifyOrderWithRetry(order.orderId, checkoutRes?.error ? 1 : 3, 2000);
  if (verified.success && verified.status === 'PAID') {
    if (options.onEntitledRefresh) {
      await options.onEntitledRefresh();
    }
    return {
      success: true,
      status: 'PAID',
      orderId: order.orderId,
      message: verified.message || 'Payment Successful — Access Activated!',
    };
  }

  if (checkoutRes?.error) {
    clearPendingCheckoutOrder(order.orderId);
    return {
      success: false,
      status: 'CANCELLED',
      orderId: order.orderId,
      message: checkoutRes.error.message || 'UPI checkout was cancelled or failed.',
    };
  }

  return {
    success: false,
    status: verified.status || 'PENDING',
    orderId: order.orderId,
    message: verified.message || 'Payment verification pending.',
  };
}
