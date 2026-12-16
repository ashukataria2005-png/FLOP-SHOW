import React, { useState, useEffect, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import {
  getPendingCheckoutOrder,
  runCashfreeCheckout,
  verifyOrderWithRetry,
} from '../../utils/cashfreeSdk';
import { QrCode, Loader2, ShieldCheck, Smartphone, Zap } from 'lucide-react';

interface CashfreePayBoxProps {
  purpose: 'vip_plan' | 'watch_pass' | 'single_title' | 'wallet_topup';
  planId?: string | null;
  contentId?: string | null;
  amountRupees: number;
  promoCode?: string | null;
  enabledOverride?: boolean;
  showManualDivider?: boolean;
  autoOpen?: boolean;
  onSuccess: (message: string) => void;
  onError?: (message: string) => void;
  onRequireAuth?: () => void;
}

function isValidIndianMobile(phone?: string | null): string | null {
  const digits = String(phone || '').replace(/\D/g, '');
  const normalized = digits.length >= 10 ? digits.slice(-10) : digits;
  if (!/^[6-9]\d{9}$/.test(normalized)) return null;
  if (/^(\d)\1{9}$/.test(normalized)) return null;
  return normalized;
}

export const CashfreePayBox: React.FC<CashfreePayBoxProps> = ({
  purpose,
  planId,
  contentId,
  amountRupees,
  promoCode,
  enabledOverride,
  showManualDivider = false,
  autoOpen = false,
  onSuccess,
  onError,
  onRequireAuth,
}) => {
  const {
    user,
    cashfreeEnabled,
    isAuthenticated,
    openAuthModal,
    updateUserPhone,
    syncPurchases,
    syncTransactions,
    refreshSubscriptionStatus,
    refreshWatchPassStatus,
    showToast,
  } = useApp();

  const savedValidPhone = isValidIndianMobile(user?.phone);
  const [customerPhoneInput, setCustomerPhoneInput] = useState<string>(() => savedValidPhone || '');
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const autoOpenedRef = useRef(false);
  const activeOrderIdRef = useRef<string | null>(null);
  const verifyingOnFocusRef = useRef(false);

  const isEnabled = typeof enabledOverride === 'boolean' ? enabledOverride : cashfreeEnabled;

  // Keep checkout phone synced automatically whenever user.phone loads or updates
  useEffect(() => {
    if (savedValidPhone) {
      setCustomerPhoneInput((prev) => (prev === savedValidPhone ? prev : savedValidPhone));
      setPhoneError(null);
    }
  }, [savedValidPhone]);

  const refreshAllEntitlements = async () => {
    await Promise.allSettled([
      syncPurchases(),
      syncTransactions(),
      refreshSubscriptionStatus(),
      refreshWatchPassStatus(),
    ]);
  };

  // Re-verify automatically when returning to the tab / app after UPI app switch
  useEffect(() => {
    if (!isEnabled || !isAuthenticated) return;

    const handleReturnCheck = async () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (verifyingOnFocusRef.current) return;
      const orderId = activeOrderIdRef.current || getPendingCheckoutOrder()?.orderId;
      if (!orderId) return;

      verifyingOnFocusRef.current = true;
      try {
        const res = await verifyOrderWithRetry(orderId, 3, 2000);
        if (res.success && res.status === 'PAID') {
          activeOrderIdRef.current = null;
          await refreshAllEntitlements();
          showToast(res.message || 'Payment Successful — Access Activated!', 'success');
          onSuccess(res.message);
        }
      } finally {
        verifyingOnFocusRef.current = false;
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') void handleReturnCheck();
    };
    const onFocus = () => {
      void handleReturnCheck();
    };

    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [isEnabled, isAuthenticated]);

  const handlePayNow = async () => {
    if (paying) return;
    if (!isAuthenticated) {
      if (onRequireAuth) onRequireAuth();
      openAuthModal();
      return;
    }

    const validPhone = isValidIndianMobile(customerPhoneInput) || savedValidPhone;
    if (!validPhone) {
      const errMsg = 'Please enter a valid 10-digit Indian mobile number (starting with 6-9).';
      setPhoneError(errMsg);
      if (onError) onError(errMsg);
      else showToast(errMsg, 'error');
      return;
    }
    setPhoneError(null);

    setPaying(true);
    try {
      const res = await runCashfreeCheckout({
        purpose,
        planId,
        contentId,
        amount: amountRupees,
        promoCode,
        customerPhone: validPhone,
        onOrderCreated: (oid) => {
          activeOrderIdRef.current = oid;
          if (!savedValidPhone || validPhone !== savedValidPhone) {
            updateUserPhone(validPhone);
          }
        },
        onEntitledRefresh: refreshAllEntitlements,
      });

      if (res.success && res.status === 'PAID') {
        activeOrderIdRef.current = null;
        showToast(res.message || 'Payment Successful — Access Activated!', 'success');
        onSuccess(res.message);
      } else {
        const msg = res.message || 'Payment not completed.';
        if (onError) onError(msg);
        else showToast(msg, 'info');
      }
    } catch (err: any) {
      const msg = err?.message || 'Instant UPI checkout could not be started.';
      if (onError) onError(msg);
      else showToast(msg, 'error');
    } finally {
      setPaying(false);
    }
  };

  useEffect(() => {
    if (
      autoOpen &&
      isEnabled &&
      isAuthenticated &&
      savedValidPhone &&
      amountRupees >= 1 &&
      !autoOpenedRef.current
    ) {
      autoOpenedRef.current = true;
      void handlePayNow();
    }
  }, [autoOpen, isEnabled, isAuthenticated, savedValidPhone, amountRupees]);

  if (!isEnabled || amountRupees < 1) return null;

  return (
    <div style={{ marginBottom: showManualDivider ? '16px' : '0' }}>
      <div
        style={{
          padding: '18px',
          borderRadius: '14px',
          background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.14), rgba(59, 130, 246, 0.1))',
          border: '1.5px solid rgba(52, 211, 153, 0.42)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
            <Zap size={17} color="#34D399" />
            <span style={{ fontSize: '14px', fontWeight: 800, color: '#FFFFFF' }}>
              Instant UPI &amp; Online Pay
            </span>
          </div>
          <span
            style={{
              fontSize: '10px',
              fontWeight: 800,
              padding: '2px 8px',
              borderRadius: '999px',
              backgroundColor: 'rgba(16, 185, 129, 0.2)',
              color: '#34D399',
              textTransform: 'uppercase',
            }}
          >
            Instant Activation
          </span>
        </div>

        <p style={{ fontSize: '12.5px', color: '#D1D5DB', margin: '0 0 12px', lineHeight: 1.5 }}>
          Scan <strong>UPI QR</strong> or pay directly via <strong>GPay, PhonePe, Paytm, BHIM</strong>, Cards, or NetBanking with instant automatic unlock.
        </p>

        {/* Supported UPI & Payment App Badges */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '14px' }}>
          {['UPI QR', 'GPay', 'PhonePe', 'Paytm', 'NetBanking'].map((badge) => (
            <span
              key={badge}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                padding: '4px 9px',
                borderRadius: '999px',
                backgroundColor: 'rgba(255, 255, 255, 0.06)',
                border: '1px solid rgba(255, 255, 255, 0.12)',
                color: '#E5E7EB',
                fontSize: '11px',
                fontWeight: 700,
              }}
            >
              {badge === 'UPI QR' ? <QrCode size={11} color="#34D399" /> : <Smartphone size={11} color="#34D399" />}
              <span>{badge}</span>
            </span>
          ))}
        </div>

        {/* Real User Mobile Number — auto-prefilled from account, editable if needed */}
        <div style={{ marginBottom: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
            <label
              htmlFor="cashfree-customer-phone"
              style={{
                fontSize: '12px',
                fontWeight: 700,
                color: '#E5E7EB',
              }}
            >
              Mobile Number (10-digit)
            </label>
            {savedValidPhone && customerPhoneInput === savedValidPhone && (
              <span
                style={{
                  fontSize: '10px',
                  fontWeight: 800,
                  color: '#34D399',
                  backgroundColor: 'rgba(16, 185, 129, 0.16)',
                  border: '1px solid rgba(52, 211, 153, 0.35)',
                  padding: '2px 7px',
                  borderRadius: '999px',
                }}
              >
                Auto-Filled
              </span>
            )}
          </div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              backgroundColor: 'rgba(10, 10, 15, 0.72)',
              border: phoneError ? '1.5px solid #EF4444' : '1.5px solid rgba(52, 211, 153, 0.35)',
              borderRadius: '10px',
              padding: '0 12px',
              height: '44px',
            }}
          >
            <span style={{ fontSize: '13px', fontWeight: 800, color: '#34D399' }}>+91</span>
            <input
              id="cashfree-customer-phone"
              type="tel"
              inputMode="numeric"
              maxLength={10}
              placeholder="Enter 10-digit mobile number"
              value={customerPhoneInput}
              onChange={(e) => {
                const clean = e.target.value.replace(/\D/g, '').slice(0, 10);
                setCustomerPhoneInput(clean);
                if (phoneError) setPhoneError(null);
              }}
              style={{
                flex: 1,
                fontSize: '14px',
                fontWeight: 600,
                color: '#FFFFFF',
                background: 'transparent',
                border: 'none',
                outline: 'none',
                letterSpacing: '0.04em',
              }}
            />
          </div>
          {phoneError && (
            <div style={{ fontSize: '11.5px', color: '#FCA5A5', marginTop: '5px', fontWeight: 600 }}>
              {phoneError}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={handlePayNow}
          disabled={paying}
          style={{
            width: '100%',
            padding: '13px 16px',
            borderRadius: '10px',
            border: 'none',
            backgroundColor: '#10B981',
            color: '#052E16',
            fontSize: '14.5px',
            fontWeight: 900,
            cursor: paying ? 'wait' : 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
            boxShadow: '0 6px 18px rgba(16, 185, 129, 0.35)',
          }}
        >
          {paying ? (
            <>
              <Loader2 size={16} className="animate-spin" />
              <span>Opening UPI &amp; QR Checkout...</span>
            </>
          ) : (
            <>
              <QrCode size={17} />
              <span>Pay Instantly via UPI / QR (₹{amountRupees})</span>
            </>
          )}
        </button>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', marginTop: '9px', fontSize: '11px', color: '#A7F3D0' }}>
          <ShieldCheck size={13} />
          <span>256-bit Encrypted Instant UPI &amp; QR Checkout</span>
        </div>
      </div>

      {showManualDivider && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            marginTop: '14px',
            color: '#9CA3AF',
            fontSize: '11px',
            fontWeight: 700,
            textTransform: 'uppercase',
            letterSpacing: '0.06em',
          }}
        >
          <div style={{ flex: 1, height: '1px', backgroundColor: 'rgba(255, 255, 255, 0.1)' }} />
          <span>Or Pay via Manual UPI / QR</span>
          <div style={{ flex: 1, height: '1px', backgroundColor: 'rgba(255, 255, 255, 0.1)' }} />
        </div>
      )}
    </div>
  );
};
