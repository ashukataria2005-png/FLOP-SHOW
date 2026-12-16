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

export interface RunCashfreeCheckoutOptions {
  purpose: 'vip_plan' | 'watch_pass' | 'single_title' | 'wallet_topup';
  planId?: string | null;
  contentId?: string | null;
  amount?: number;
  promoCode?: string | null;
  onEntitledRefresh?: () => Promise<void>;
}

export async function runCashfreeCheckout(options: RunCashfreeCheckoutOptions): Promise<{
  success: boolean;
  status: 'PAID' | 'PENDING' | 'FAILED' | 'CANCELLED';
  orderId?: string;
  message: string;
}> {
  const order = await api.payments.createCashfreeOrder({
    purpose: options.purpose,
    planId: options.planId,
    contentId: options.contentId,
    amount: options.amount,
    promoCode: options.promoCode,
  });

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

  if (checkoutRes?.error) {
    return {
      success: false,
      status: 'CANCELLED',
      orderId: order.orderId,
      message: checkoutRes.error.message || 'UPI checkout was cancelled or failed.',
    };
  }

  // Verify immediately against Cashfree PG Orders API & fulfill entitlement
  const verified = await api.payments.verifyCashfreeOrder(order.orderId);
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

  return {
    success: false,
    status: verified.status || 'PENDING',
    orderId: order.orderId,
    message: verified.message || 'Payment verification pending.',
  };
}
