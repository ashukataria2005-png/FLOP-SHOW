import React, { useState, useEffect, useCallback } from 'react';
import { useApp } from '../context/AppContext';
import { api } from '../services/api';
import {
  Receipt,
  CheckCircle2,
  Clock,
  XCircle,
  Copy,
  Check,
  RefreshCw,
  ArrowLeft,
  ShieldCheck,
  CreditCard,
  Loader2,
  Smartphone,
  User as UserIcon
} from 'lucide-react';

interface PaymentHistoryItem {
  orderId: string;
  itemTitle: string;
  itemType: string;
  amount: number;
  amountPaise: number;
  gateway: 'cashfree' | 'manual';
  status: 'SUCCESS' | 'PENDING' | 'FAILED';
  utr: string | null;
  cfPaymentId: string | null;
  customerName: string | null;
  customerPhone: string | null;
  payerUpiId: string | null;
  failureReason: string | null;
  createdAt: string;
  paidAt: string | null;
}

interface PaymentHistoryPageProps {
  onNavigate?: (tab: string, param?: string) => void;
}

const GOLD = '#F5A623';

export const PaymentHistoryPage: React.FC<PaymentHistoryPageProps> = ({ onNavigate }) => {
  const { isAuthenticated, openAuthModal, showToast } = useApp();
  const [history, setHistory] = useState<PaymentHistoryItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'SUCCESS' | 'PENDING' | 'FAILED'>('ALL');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const loadHistory = useCallback(async (isManualRefresh = false) => {
    if (!isAuthenticated) {
      setLoading(false);
      return;
    }
    try {
      if (isManualRefresh) setRefreshing(true);
      else setLoading(true);
      const res = await api.payments.getMyHistory(100);
      setHistory(Array.isArray(res?.history) ? res.history : []);
    } catch (err: any) {
      showToast(err?.message || 'Could not load payment history.', 'error');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [isAuthenticated, showToast]);

  useEffect(() => {
    void loadHistory(false);
  }, [loadHistory]);

  const handleCopy = (value: string, key: string) => {
    if (!value) return;
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(value);
      setCopiedKey(key);
      showToast('Copied to clipboard!', 'info');
      setTimeout(() => setCopiedKey(prev => (prev === key ? null : prev)), 2000);
    }
  };

  const formatIstTime = (iso?: string | null): string => {
    if (!iso) return '—';
    try {
      return new Date(iso).toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      }) + ' IST';
    } catch {
      return iso;
    }
  };

  const counts = history.reduce(
    (acc, item) => {
      acc.ALL += 1;
      acc[item.status] += 1;
      return acc;
    },
    { ALL: 0, SUCCESS: 0, PENDING: 0, FAILED: 0 }
  );

  const visibleHistory = history.filter(item =>
    statusFilter === 'ALL' ? true : item.status === statusFilter
  );

  if (!isAuthenticated) {
    return (
      <div
        style={{
          minHeight: '72vh',
          padding: '48px 20px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          textAlign: 'center',
          color: '#FFFFFF',
        }}
      >
        <div
          style={{
            width: '64px',
            height: '64px',
            borderRadius: '20px',
            backgroundColor: 'rgba(245, 166, 35, 0.14)',
            border: '1px solid rgba(245, 166, 35, 0.35)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: GOLD,
            marginBottom: '18px',
          }}
        >
          <Receipt size={30} />
        </div>
        <h1 style={{ fontSize: '24px', fontWeight: 800, margin: '0 0 8px' }}>Payment History</h1>
        <p style={{ fontSize: '14px', color: 'rgba(255,255,255,0.65)', maxWidth: '380px', marginBottom: '22px', lineHeight: 1.6 }}>
          Sign in to view all your orders, UTR numbers, UPI transaction IDs, and pass receipts.
        </p>
        <button
          onClick={() => openAuthModal()}
          style={{
            padding: '12px 26px',
            borderRadius: '12px',
            backgroundColor: GOLD,
            color: '#0E0E12',
            fontWeight: 800,
            fontSize: '14px',
            border: 'none',
            cursor: 'pointer',
          }}
        >
          Sign In to Continue
        </button>
      </div>
    );
  }

  return (
    <div
      style={{
        maxWidth: '920px',
        margin: '0 auto',
        padding: '24px 16px 88px',
        color: '#FFFFFF',
      }}
    >
      {/* Top Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          flexWrap: 'wrap',
          marginBottom: '22px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('discover')}
              aria-label="Back to Home"
              style={{
                width: '38px',
                height: '38px',
                borderRadius: '10px',
                backgroundColor: 'rgba(255,255,255,0.06)',
                border: '1px solid rgba(255,255,255,0.12)',
                color: '#FFFFFF',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <ArrowLeft size={18} />
            </button>
          )}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Receipt size={22} color={GOLD} />
              <h1 style={{ fontSize: '22px', fontWeight: 900, margin: 0, letterSpacing: '-0.01em' }}>
                Payment History
              </h1>
            </div>
            <p style={{ fontSize: '13px', color: 'rgba(255,255,255,0.6)', margin: '4px 0 0' }}>
              All Cashfree Automatic &amp; Manual UPI orders, UTR references, and pass activations.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void loadHistory(true)}
          disabled={refreshing}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '9px 14px',
            borderRadius: '10px',
            backgroundColor: 'rgba(255,255,255,0.06)',
            border: '1px solid rgba(255,255,255,0.12)',
            color: '#FFFFFF',
            fontSize: '13px',
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
          <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
        </button>
      </div>

      {/* Filter Pills */}
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '20px' }}>
        {([
          { id: 'ALL', label: `All (${counts.ALL})` },
          { id: 'SUCCESS', label: `Success (${counts.SUCCESS})` },
          { id: 'PENDING', label: `Pending (${counts.PENDING})` },
          { id: 'FAILED', label: `Failed (${counts.FAILED})` },
        ] as const).map(pill => {
          const active = statusFilter === pill.id;
          return (
            <button
              key={pill.id}
              type="button"
              onClick={() => setStatusFilter(pill.id)}
              style={{
                padding: '8px 14px',
                borderRadius: '9999px',
                fontSize: '12.5px',
                fontWeight: 700,
                border: active ? `1px solid ${GOLD}` : '1px solid rgba(255,255,255,0.1)',
                backgroundColor: active ? 'rgba(245, 166, 35, 0.18)' : 'rgba(255,255,255,0.04)',
                color: active ? GOLD : 'rgba(255,255,255,0.75)',
                cursor: 'pointer',
              }}
            >
              {pill.label}
            </button>
          );
        })}
      </div>

      {/* List */}
      {loading ? (
        <div style={{ padding: '64px 20px', textAlign: 'center', color: '#9CA3AF' }}>
          <Loader2 size={32} className="animate-spin" style={{ margin: '0 auto 12px', color: GOLD }} />
          <div style={{ fontSize: '14px' }}>Loading your payment transactions...</div>
        </div>
      ) : visibleHistory.length === 0 ? (
        <div
          style={{
            backgroundColor: '#111118',
            border: '1px solid rgba(255,255,255,0.08)',
            borderRadius: '16px',
            padding: '48px 20px',
            textAlign: 'center',
          }}
        >
          <CreditCard size={36} color="rgba(255,255,255,0.3)" style={{ margin: '0 auto 12px' }} />
          <h3 style={{ fontSize: '16px', fontWeight: 700, margin: '0 0 6px' }}>No Payments Found</h3>
          <p style={{ fontSize: '13px', color: 'rgba(255,255,255,0.55)', margin: '0 0 18px' }}>
            {statusFilter === 'ALL'
              ? 'You have not initiated any VIP, Watch Pass, or movie/series orders yet.'
              : `No ${statusFilter.toLowerCase()} transactions found.`}
          </p>
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('plans')}
              style={{
                padding: '10px 20px',
                borderRadius: '10px',
                backgroundColor: GOLD,
                color: '#0E0E12',
                fontWeight: 800,
                fontSize: '13px',
                border: 'none',
                cursor: 'pointer',
              }}
            >
              Explore Plans &amp; Passes
            </button>
          )}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {visibleHistory.map(tx => {
            const badgeStyle =
              tx.status === 'SUCCESS'
                ? {
                    bg: 'rgba(16, 185, 129, 0.14)',
                    border: 'rgba(16, 185, 129, 0.35)',
                    color: '#10B981',
                    label: 'Success',
                    Icon: CheckCircle2,
                  }
                : tx.status === 'PENDING'
                  ? {
                      bg: 'rgba(245, 166, 35, 0.14)',
                      border: 'rgba(245, 166, 35, 0.35)',
                      color: '#F5A623',
                      label: 'Pending',
                      Icon: Clock,
                    }
                  : {
                      bg: 'rgba(244, 63, 94, 0.14)',
                      border: 'rgba(244, 63, 94, 0.35)',
                      color: '#F43F5E',
                      label: 'Failed',
                      Icon: XCircle,
                    };

            const StatusIcon = badgeStyle.Icon;

            return (
              <div
                key={tx.orderId}
                style={{
                  backgroundColor: '#111118',
                  border: '1px solid rgba(255,255,255,0.09)',
                  borderRadius: '16px',
                  padding: '18px',
                }}
              >
                {/* Header Row: Title, Item Type, Amount & Status */}
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    gap: '12px',
                    flexWrap: 'wrap',
                    paddingBottom: '12px',
                    borderBottom: '1px solid rgba(255,255,255,0.07)',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <span
                        style={{
                          fontSize: '10.5px',
                          fontWeight: 800,
                          textTransform: 'uppercase',
                          letterSpacing: '0.05em',
                          padding: '2px 8px',
                          borderRadius: '6px',
                          backgroundColor: 'rgba(245, 166, 35, 0.14)',
                          color: GOLD,
                          border: '1px solid rgba(245, 166, 35, 0.3)',
                        }}
                      >
                        {tx.itemType}
                      </span>
                      <span
                        style={{
                          fontSize: '10.5px',
                          fontWeight: 700,
                          padding: '2px 8px',
                          borderRadius: '6px',
                          backgroundColor:
                            tx.gateway === 'cashfree'
                              ? 'rgba(56, 189, 248, 0.14)'
                              : 'rgba(255, 255, 255, 0.06)',
                          color: tx.gateway === 'cashfree' ? '#38BDF8' : '#CBD5E1',
                          border:
                            tx.gateway === 'cashfree'
                              ? '1px solid rgba(56, 189, 248, 0.3)'
                              : '1px solid rgba(255, 255, 255, 0.12)',
                        }}
                      >
                        {tx.gateway === 'cashfree' ? 'Automatic (Cashfree)' : 'Manual UPI'}
                      </span>
                    </div>
                    <h3 style={{ fontSize: '17px', fontWeight: 800, margin: '8px 0 0', color: '#FFFFFF' }}>
                      {tx.itemTitle}
                    </h3>
                  </div>

                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontSize: '21px', fontWeight: 900, color: '#FFFFFF' }}>
                      ₹{tx.amount}
                    </div>
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        marginTop: '4px',
                        padding: '3px 10px',
                        borderRadius: '9999px',
                        fontSize: '11.5px',
                        fontWeight: 800,
                        backgroundColor: badgeStyle.bg,
                        border: `1px solid ${badgeStyle.border}`,
                        color: badgeStyle.color,
                      }}
                    >
                      <StatusIcon size={13} />
                      <span>{badgeStyle.label}</span>
                    </span>
                  </div>
                </div>

                {/* Details Grid */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
                    gap: '12px',
                    paddingTop: '12px',
                    fontSize: '12.5px',
                  }}
                >
                  {/* Order ID */}
                  <div>
                    <div style={{ fontSize: '11px', color: '#9CA3AF', textTransform: 'uppercase' }}>Order ID</div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '3px' }}>
                      <span style={{ fontFamily: 'monospace', fontWeight: 700, color: '#E2E8F0', wordBreak: 'break-all' }}>
                        {tx.orderId}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopy(tx.orderId, `ord-${tx.orderId}`)}
                        title="Copy Order ID"
                        style={{
                          background: 'none',
                          border: 'none',
                          color: copiedKey === `ord-${tx.orderId}` ? '#10B981' : '#9CA3AF',
                          cursor: 'pointer',
                          padding: 0,
                          display: 'flex',
                        }}
                      >
                        {copiedKey === `ord-${tx.orderId}` ? <Check size={13} /> : <Copy size={13} />}
                      </button>
                    </div>
                  </div>

                  {/* UTR / Bank Reference */}
                  {(tx.utr || tx.cfPaymentId) && (
                    <div>
                      <div style={{ fontSize: '11px', color: '#9CA3AF', textTransform: 'uppercase' }}>
                        {tx.utr ? 'UTR / Bank Reference' : 'Cashfree Payment ID'}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '3px' }}>
                        <span style={{ fontFamily: 'monospace', fontWeight: 700, color: '#F8FAFC', wordBreak: 'break-all' }}>
                          {tx.utr || tx.cfPaymentId}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopy((tx.utr || tx.cfPaymentId)!, `utr-${tx.orderId}`)}
                          title="Copy Reference"
                          style={{
                            background: 'none',
                            border: 'none',
                            color: copiedKey === `utr-${tx.orderId}` ? '#10B981' : '#9CA3AF',
                            cursor: 'pointer',
                            padding: 0,
                            display: 'flex',
                          }}
                        >
                          {copiedKey === `utr-${tx.orderId}` ? <Check size={13} /> : <Copy size={13} />}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Payer UPI ID (only when available) */}
                  {tx.payerUpiId && (
                    <div>
                      <div style={{ fontSize: '11px', color: '#9CA3AF', textTransform: 'uppercase' }}>Payer UPI ID</div>
                      <div style={{ fontFamily: 'monospace', fontWeight: 700, color: '#38BDF8', marginTop: '3px' }}>
                        {tx.payerUpiId}
                      </div>
                    </div>
                  )}

                  {/* Customer Name & Mobile */}
                  <div>
                    <div style={{ fontSize: '11px', color: '#9CA3AF', textTransform: 'uppercase' }}>Account &amp; Mobile</div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '3px', color: '#E2E8F0', flexWrap: 'wrap' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontWeight: 600 }}>
                        <UserIcon size={12} color="#9CA3AF" />
                        {tx.customerName || 'Flopshow Member'}
                      </span>
                      {tx.customerPhone && (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', fontFamily: 'monospace', color: '#CBD5E1' }}>
                          <Smartphone size={12} color="#9CA3AF" />
                          +91 {tx.customerPhone}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Timestamps */}
                  <div>
                    <div style={{ fontSize: '11px', color: '#9CA3AF', textTransform: 'uppercase' }}>
                      {tx.paidAt ? 'Paid / Activated At' : 'Order Created'}
                    </div>
                    <div style={{ fontWeight: 600, color: '#CBD5E1', marginTop: '3px' }}>
                      {formatIstTime(tx.paidAt || tx.createdAt)}
                    </div>
                  </div>
                </div>

                {tx.failureReason && tx.status === 'FAILED' && (
                  <div
                    style={{
                      marginTop: '10px',
                      padding: '8px 12px',
                      borderRadius: '8px',
                      backgroundColor: 'rgba(244, 63, 94, 0.08)',
                      border: '1px solid rgba(244, 63, 94, 0.25)',
                      color: '#FDA4AF',
                      fontSize: '12px',
                    }}
                  >
                    Note: {tx.failureReason}
                  </div>
                )}

                {tx.status === 'SUCCESS' && (
                  <div
                    style={{
                      marginTop: '10px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      fontSize: '11.5px',
                      color: '#34D399',
                      fontWeight: 600,
                    }}
                  >
                    <ShieldCheck size={14} />
                    <span>Payment Verified</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
