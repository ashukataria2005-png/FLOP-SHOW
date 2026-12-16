import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { runCashfreeCheckout } from '../../utils/cashfreeSdk';
import { CreditCard, Loader2, ShieldCheck, Zap } from 'lucide-react';

interface CashfreePayBoxProps {
  purpose: 'vip_plan' | 'watch_pass' | 'single_title' | 'wallet_topup';
  planId?: string | null;
  contentId?: string | null;
  amountRupees: number;
  promoCode?: string | null;
  enabledOverride?: boolean;
  showManualDivider?: boolean;
  onSuccess: (message: string) => void;
  onError?: (message: string) => void;
  onRequireAuth?: () => void;
}

export const CashfreePayBox: React.FC<CashfreePayBoxProps> = ({
  purpose,
  planId,
  contentId,
  amountRupees,
  promoCode,
  enabledOverride,
  showManualDivider = true,
  onSuccess,
  onError,
  onRequireAuth,
}) => {
  const {
    cashfreeEnabled,
    isAuthenticated,
    openAuthModal,
    syncPurchases,
    syncTransactions,
    refreshSubscriptionStatus,
    refreshWatchPassStatus,
    showToast,
  } = useApp();

  const [paying, setPaying] = useState(false);

  const isEnabled = typeof enabledOverride === 'boolean' ? enabledOverride : cashfreeEnabled;
  if (!isEnabled || amountRupees < 1) return null;

  const handlePayCashfree = async () => {
    if (paying) return;
    if (!isAuthenticated) {
      if (onRequireAuth) onRequireAuth();
      openAuthModal();
      return;
    }

    setPaying(true);
    try {
      const res = await runCashfreeCheckout({
        purpose,
        planId,
        contentId,
        amount: amountRupees,
        promoCode,
        onEntitledRefresh: async () => {
          await Promise.all([
            syncPurchases(),
            syncTransactions(),
            refreshSubscriptionStatus(),
            refreshWatchPassStatus(),
          ]);
        },
      });

      if (res.success && res.status === 'PAID') {
        showToast(res.message || 'Payment Successful — Access Activated!', 'success');
        onSuccess(res.message);
      } else {
        const msg = res.message || 'Payment not completed.';
        if (onError) onError(msg);
        else showToast(msg, 'info');
      }
    } catch (err: any) {
      const msg = err?.message || 'Cashfree checkout could not be started.';
      if (onError) onError(msg);
      else showToast(msg, 'error');
    } finally {
      setPaying(false);
    }
  };

  return (
    <div style={{ marginBottom: showManualDivider ? '16px' : '0' }}>
      <div
        style={{
          padding: '16px',
          borderRadius: '14px',
          background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.14), rgba(59, 130, 246, 0.1))',
          border: '1.5px solid rgba(52, 211, 153, 0.4)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
            <Zap size={16} color="#34D399" />
            <span style={{ fontSize: '13px', fontWeight: 800, color: '#FFFFFF' }}>
              Instant Online Payment (Cashfree)
            </span>
          </div>
          <span
            style={{
              fontSize: '10px',
              fontWeight: 800,
              padding: '2px 7px',
              borderRadius: '999px',
              backgroundColor: 'rgba(16, 185, 129, 0.2)',
              color: '#34D399',
              textTransform: 'uppercase',
            }}
          >
            Instant Activation
          </span>
        </div>

        <p style={{ fontSize: '12px', color: '#D1D5DB', margin: '0 0 12px', lineHeight: 1.45 }}>
          Pay securely via <strong>UPI Apps, Debit/Credit Cards, NetBanking, or Wallets</strong> with zero waiting for manual approval.
        </p>

        <button
          type="button"
          onClick={handlePayCashfree}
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
              <span>Opening Cashfree Checkout...</span>
            </>
          ) : (
            <>
              <CreditCard size={17} />
              <span>Pay ₹{amountRupees} with Cashfree</span>
            </>
          )}
        </button>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', marginTop: '8px', fontSize: '11px', color: '#A7F3D0' }}>
          <ShieldCheck size={13} />
          <span>256-bit Encrypted PCI-DSS Checkout</span>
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
