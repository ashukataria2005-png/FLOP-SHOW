import React, { useEffect, useState } from 'react';
import { api } from '../services/api';
import { useApp } from '../context/AppContext';
import { CheckCircle2, AlertCircle, Loader2, RefreshCw, ArrowRight } from 'lucide-react';

interface CashfreeCallbackPageProps {
  onNavigate: (tab: string, param?: string) => void;
}

export const CashfreeCallbackPage: React.FC<CashfreeCallbackPageProps> = ({ onNavigate }) => {
  const {
    isAuthenticated,
    openAuthModal,
    syncPurchases,
    syncTransactions,
    refreshSubscriptionStatus,
    refreshWatchPassStatus,
    showToast,
  } = useApp();

  const [orderId] = useState<string>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return (params.get('order_id') || params.get('orderId') || '').trim();
    } catch {
      return '';
    }
  });

  const [state, setState] = useState<'verifying' | 'paid' | 'pending' | 'failed'>('verifying');
  const [message, setMessage] = useState<string>('Verifying your Cashfree payment...');

  const verifyNow = async () => {
    if (!orderId) {
      setState('failed');
      setMessage('Missing order_id in Cashfree return URL.');
      return;
    }
    setState('verifying');
    setMessage('Confirming transaction status with Cashfree...');
    try {
      const res = await api.payments.verifyCashfreeOrder(orderId);
      if (res.success && res.status === 'PAID') {
        await Promise.all([
          syncPurchases(),
          syncTransactions(),
          refreshSubscriptionStatus(),
          refreshWatchPassStatus(),
        ]);
        setState('paid');
        setMessage(res.message || 'Payment Successful — Access Activated!');
        showToast('Payment Successful — Access Activated!', 'success');
      } else if (res.status === 'FAILED') {
        setState('failed');
        setMessage(res.message || 'Payment failed or was cancelled.');
      } else {
        setState('pending');
        setMessage(res.message || 'Payment confirmation is still processing.');
      }
    } catch (err: any) {
      setState('failed');
      setMessage(err?.message || 'Unable to verify payment right now.');
    }
  };

  useEffect(() => {
    if (isAuthenticated && orderId) {
      void verifyNow();
    } else if (!orderId) {
      setState('failed');
      setMessage('Invalid payment callback: no order ID found.');
    }
  }, [isAuthenticated, orderId]);

  return (
    <div
      style={{
        minHeight: '72vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '28px 16px',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '480px',
          backgroundColor: '#12121A',
          border: '1px solid rgba(255, 255, 255, 0.1)',
          borderRadius: '20px',
          padding: '32px 24px',
          textAlign: 'center',
          boxShadow: '0 20px 50px rgba(0, 0, 0, 0.65)',
        }}
      >
        {!isAuthenticated ? (
          <>
            <AlertCircle size={44} color="#F5C518" style={{ margin: '0 auto 14px' }} />
            <h1 style={{ fontSize: '20px', fontWeight: 800, color: '#FFFFFF', margin: '0 0 8px' }}>
              Sign In to Complete Verification
            </h1>
            <p style={{ fontSize: '13.5px', color: '#9CA3AF', margin: '0 0 20px', lineHeight: 1.5 }}>
              Order <code style={{ color: '#F5C518' }}>{orderId}</code> returned from Cashfree. Sign in to verify and
              activate your access.
            </p>
            <button
              type="button"
              onClick={openAuthModal}
              className="btn btn-primary"
              style={{ width: '100%', padding: '12px' }}
            >
              Sign In to Verify Payment
            </button>
          </>
        ) : state === 'verifying' ? (
          <>
            <Loader2 size={44} className="animate-spin" color="#34D399" style={{ margin: '0 auto 14px' }} />
            <h1 style={{ fontSize: '20px', fontWeight: 800, color: '#FFFFFF', margin: '0 0 8px' }}>
              Verifying Payment
            </h1>
            <p style={{ fontSize: '13.5px', color: '#9CA3AF', margin: 0 }}>{message}</p>
          </>
        ) : state === 'paid' ? (
          <>
            <CheckCircle2 size={48} color="#10B981" style={{ margin: '0 auto 14px' }} />
            <h1 style={{ fontSize: '22px', fontWeight: 900, color: '#FFFFFF', margin: '0 0 8px' }}>
              Payment Successful &mdash; Access Activated
            </h1>
            <p style={{ fontSize: '13.5px', color: '#D1D5DB', margin: '0 0 8px', lineHeight: 1.5 }}>
              {message}
            </p>
            <p style={{ fontSize: '12px', color: '#9CA3AF', margin: '0 0 22px' }}>
              Order ID: <code>{orderId}</code>
            </p>
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => onNavigate('discover')}
                className="btn btn-primary"
                style={{ flex: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
              >
                <span>Start Watching</span>
                <ArrowRight size={16} />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('library')}
                className="btn btn-secondary"
                style={{ flex: 1 }}
              >
                My Library
              </button>
            </div>
          </>
        ) : (
          <>
            <AlertCircle size={46} color={state === 'pending' ? '#F5C518' : '#EF4444'} style={{ margin: '0 auto 14px' }} />
            <h1 style={{ fontSize: '20px', fontWeight: 800, color: '#FFFFFF', margin: '0 0 8px' }}>
              {state === 'pending' ? 'Payment Pending Verification' : 'Payment Could Not Be Verified'}
            </h1>
            <p style={{ fontSize: '13.5px', color: '#9CA3AF', margin: '0 0 20px', lineHeight: 1.5 }}>
              {message}
            </p>
            <div style={{ display: 'flex', gap: '10px' }}>
              <button
                type="button"
                onClick={verifyNow}
                className="btn btn-primary"
                style={{ flex: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
              >
                <RefreshCw size={15} />
                <span>Re-Verify</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('discover')}
                className="btn btn-secondary"
                style={{ flex: 1 }}
              >
                Back to Home
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
