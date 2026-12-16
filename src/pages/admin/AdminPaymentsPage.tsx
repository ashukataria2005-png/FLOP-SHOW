import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import { useApp } from '../../context/AppContext';
import {
  QrCode,
  Search,
  CheckCircle2,
  XCircle,
  Clock,
  Copy,
  Check,
  Loader2,
  ShieldCheck,
  X,
  RefreshCw,
  Tag
} from 'lucide-react';

interface PaymentRequest {
  id: string;
  user_id: string;
  user_name: string | null;
  user_email: string | null;
  customer_phone?: string | null;
  amount: number;
  upi_id_snapshot: string;
  utr: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  raw_status?: string;
  product_type?: 'MOVIE' | 'SERIES' | 'WATCH_PASS' | 'SUBSCRIPTION' | 'WALLET_TOPUP';
  plan_id?: string | null;
  plan_name?: string | null;
  content_id?: string | null;
  promo_code?: string | null;
  original_amount?: number | null;
  discount_percent?: number | null;
  admin_id: string | null;
  admin_note: string | null;
  submitted_at: string;
  processed_at: string | null;
  gateway?: 'manual' | 'cashfree';
  gateway_label?: string;
  payer_upi_id?: string | null;
  cf_order_id?: string | null;
  cf_payment_id?: string | null;
  failure_reason?: string | null;
}

const getPromoDetails = (p: PaymentRequest) => {
  if (p.promo_code) {
    const orig = p.original_amount ? (p.original_amount / 100).toFixed(0) : undefined;
    const paid = (p.amount / 100).toFixed(0);
    const pct = p.discount_percent ?? undefined;
    const text = orig && pct
      ? `PROMO APPLIED: ${p.promo_code} | Original: ₹${orig} -> Paid: ₹${paid} (${pct}% Discount)`
      : `PROMO APPLIED: ${p.promo_code}`;
    return { code: p.promo_code, note: text, percent: pct, origPrice: orig, paidPrice: paid };
  }
  if (p.admin_note && p.admin_note.includes('PROMO APPLIED:')) {
    const match = p.admin_note.match(/PROMO APPLIED:\s*([A-Z0-9_-]+)/i);
    return {
      code: match ? match[1] : 'APPLIED',
      note: p.admin_note,
      percent: undefined,
      origPrice: undefined,
      paidPrice: (p.amount / 100).toFixed(0)
    };
  }
  return null;
};

const getProductBadge = (p: PaymentRequest) => {
  const type = p.product_type || 'MOVIE';
  if (type === 'SUBSCRIPTION') {
    return {
      label: 'VIP SUBSCRIPTION',
      color: '#C084FC',
      bg: 'rgba(192, 132, 252, 0.15)',
      border: 'rgba(192, 132, 252, 0.3)',
      subtitle: p.plan_name || p.plan_id || 'VIP Plan'
    };
  }
  if (type === 'WATCH_PASS') {
    return {
      label: 'WATCH PASS',
      color: '#38BDF8',
      bg: 'rgba(56, 189, 248, 0.15)',
      border: 'rgba(56, 189, 248, 0.3)',
      subtitle: p.plan_name || p.plan_id || 'Watch Pass'
    };
  }
  if (type === 'SERIES') {
    return {
      label: 'SERIES PURCHASE',
      color: '#FB923C',
      bg: 'rgba(251, 146, 60, 0.15)',
      border: 'rgba(251, 146, 60, 0.3)',
      subtitle: p.plan_name || '30-Day Series Pass'
    };
  }
  if (type === 'MOVIE') {
    return {
      label: 'MOVIE PURCHASE',
      color: 'var(--brand-gold, #F5C518)',
      bg: 'rgba(245, 197, 24, 0.15)',
      border: 'rgba(245, 197, 24, 0.3)',
      subtitle: p.plan_name || '30-Day Movie Pass'
    };
  }
  return {
    label: (type as string).replace(/_/g, ' '),
    color: '#34D399',
    bg: 'rgba(52, 211, 153, 0.15)',
    border: 'rgba(52, 211, 153, 0.3)',
    subtitle: p.plan_name || p.plan_id || (type as string).replace(/_/g, ' ')
  };
};

interface Metrics {
  pendingCount: number;
  pendingAmountPaise: number;
  approvedCount: number;
  approvedAmountPaise: number;
  rejectedCount: number;
  rejectedAmountPaise: number;
}

export const AdminPaymentsPage: React.FC<{ onNavigateTab: (tab: string) => void }> = () => {
  const { showToast } = useApp();
  const [loading, setLoading] = useState<boolean>(true);
  const [requests, setRequests] = useState<PaymentRequest[]>([]);
  const [metrics, setMetrics] = useState<Metrics>({
    pendingCount: 0,
    pendingAmountPaise: 0,
    approvedCount: 0,
    approvedAmountPaise: 0,
    rejectedCount: 0,
    rejectedAmountPaise: 0,
  });

  const [activeFilter, setActiveFilter] = useState<'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED'>('ALL');
  const [productTypeFilter, setProductTypeFilter] = useState<'ALL' | 'MOVIE' | 'SERIES' | 'WATCH_PASS' | 'SUBSCRIPTION' | 'WALLET_TOPUP'>('ALL');
  const [gatewayFilter, setGatewayFilter] = useState<'ALL' | 'cashfree' | 'manual'>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedPayment, setSelectedPayment] = useState<PaymentRequest | null>(null);
  const [adminNote, setAdminNote] = useState<string>('');
  const [actionLoading, setActionLoading] = useState<boolean>(false);
  const [copiedUtr, setCopiedUtr] = useState<string | null>(null);
  const [approvalMode, setApprovalMode] = useState<'MANUAL' | 'AUTOMATIC'>('MANUAL');
  const [modeSwitching, setModeSwitching] = useState<boolean>(false);

  const loadData = async () => {
    try {
      setLoading(true);
      const [reqsRes, metricsRes, settingsRes] = await Promise.all([
        api.payments.getAdminRequests(activeFilter, 150),
        api.payments.getAdminMetrics(),
        api.payments.getAdminSettings().catch(() => null)
      ]);

      if (reqsRes && reqsRes.requests) {
        setRequests(reqsRes.requests);
      }
      if (metricsRes) {
        setMetrics(metricsRes);
      }
      if (settingsRes?.approvalMode) {
        setApprovalMode(settingsRes.approvalMode);
      }
    } catch (err: any) {
      showToast(err.message || 'Failed to load payment requests.', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleModeSwitch = async (newMode: 'MANUAL' | 'AUTOMATIC') => {
    if (newMode === approvalMode || modeSwitching) return;
    try {
      setModeSwitching(true);
      await api.payments.updateAdminSettings({ approvalMode: newMode });
      setApprovalMode(newMode);
      showToast(`Payment Approval Mode changed to ${newMode === 'AUTOMATIC' ? 'Automatic Approval' : 'Manual Verification'}.`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to update approval mode.', 'error');
    } finally {
      setModeSwitching(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [activeFilter]);

  const handleCopy = (text: string, id: string) => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(text);
      setCopiedUtr(id);
      showToast('Copied to clipboard!', 'info');
      setTimeout(() => setCopiedUtr(null), 2000);
    }
  };

  const handleOpenReview = (p: PaymentRequest) => {
    setSelectedPayment(p);
    setAdminNote(p.admin_note || '');
  };

  const handleApprove = async () => {
    if (!selectedPayment) return;
    try {
      setActionLoading(true);
      const res = await api.payments.approvePayment(selectedPayment.id, adminNote);
      showToast(res.message || 'Payment approved and access activated!', 'success');
      setSelectedPayment(null);
      await loadData();
    } catch (err: any) {
      showToast(err.message || 'Failed to approve payment.', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleReject = async () => {
    if (!selectedPayment) return;
    try {
      setActionLoading(true);
      const res = await api.payments.rejectPayment(selectedPayment.id, adminNote);
      showToast(res.message || 'Payment rejected.', 'info');
      setSelectedPayment(null);
      await loadData();
    } catch (err: any) {
      showToast(err.message || 'Failed to reject payment.', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  // Filter list by gateway, product type and search query
  const filteredRequests = requests.filter(r => {
    const gw = r.gateway || (r.id.startsWith('FS_') ? 'cashfree' : 'manual');
    if (gatewayFilter !== 'ALL' && gw !== gatewayFilter) return false;
    if (productTypeFilter !== 'ALL') {
      const type = r.product_type || 'MOVIE';
      if (type !== productTypeFilter) return false;
    }
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase().trim();
    return (
      (r.utr && r.utr.toLowerCase().includes(q)) ||
      (r.cf_payment_id && r.cf_payment_id.toLowerCase().includes(q)) ||
      (r.payer_upi_id && r.payer_upi_id.toLowerCase().includes(q)) ||
      (r.customer_phone && r.customer_phone.toLowerCase().includes(q)) ||
      (r.user_name && r.user_name.toLowerCase().includes(q)) ||
      (r.user_email && r.user_email.toLowerCase().includes(q)) ||
      (r.plan_name && r.plan_name.toLowerCase().includes(q)) ||
      (r.product_type && r.product_type.toLowerCase().includes(q)) ||
      r.id.toLowerCase().includes(q)
    );
  });

  return (
    <div style={{ maxWidth: '1240px', margin: '0 auto', color: '#FFFFFF' }}>
      {/* Top Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <h1 style={{ fontSize: '28px', fontWeight: 800, margin: '0 0 6px', letterSpacing: '-0.02em', display: 'flex', alignItems: 'center', gap: '10px' }}>
            <QrCode size={28} color="var(--brand-gold, #F5C518)" />
            <span>UPI Payments & Verification</span>
          </h1>
          <p style={{ fontSize: '14px', color: '#9CA3AF', margin: 0 }}>
            Review user UPI payment requests across Movies, Series, Watch Passes, and VIP Subscriptions. Verify submitted UTRs and approve access.
          </p>
        </div>

        <button
          onClick={loadData}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '10px 16px',
            borderRadius: '10px',
            backgroundColor: 'rgba(255, 255, 255, 0.05)',
            border: '1px solid rgba(255, 255, 255, 0.12)',
            color: '#FFFFFF',
            fontSize: '13px',
            fontWeight: 600,
            cursor: 'pointer'
          }}
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          <span>Refresh</span>
        </button>
      </div>

      {/* PAYMENT APPROVAL MODE SWITCHER */}
      <div
        style={{
          backgroundColor: 'var(--bg-surface, #12121A)',
          border: '1px solid rgba(255, 255, 255, 0.12)',
          borderRadius: '16px',
          padding: '20px 24px',
          marginBottom: '28px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '20px'
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '4px' }}>
            <ShieldCheck size={20} color="var(--brand-gold, #F5C518)" />
            <h3 style={{ fontSize: '16px', fontWeight: 800, color: '#FFFFFF', margin: 0, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              Payment Approval Mode
            </h3>
            <span
              style={{
                fontSize: '11px',
                fontWeight: 900,
                padding: '3px 10px',
                borderRadius: '12px',
                backgroundColor: approvalMode === 'AUTOMATIC' ? 'rgba(52, 211, 153, 0.18)' : 'rgba(245, 197, 24, 0.18)',
                color: approvalMode === 'AUTOMATIC' ? '#34D399' : 'var(--brand-gold, #F5C518)',
                border: approvalMode === 'AUTOMATIC' ? '1px solid #34D399' : '1px solid var(--brand-gold, #F5C518)',
                textTransform: 'uppercase',
                letterSpacing: '0.05em'
              }}
            >
              Active: {approvalMode === 'AUTOMATIC' ? 'Automatic Approval' : 'Manual Verification'}
            </span>
          </div>
          <p style={{ fontSize: '13px', color: '#9CA3AF', margin: 0, maxWidth: '640px', lineHeight: 1.5 }}>
            {approvalMode === 'AUTOMATIC'
              ? 'Automatic Approval: User UTR submissions are instantly approved and activated (simulated/gateway extensible).'
              : 'Manual Verification: Admin reviews each user UTR against banking receipts before activating access.'}
          </p>
        </div>

        <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
          <button
            onClick={() => handleModeSwitch('MANUAL')}
            disabled={modeSwitching}
            style={{
              padding: '10px 18px',
              borderRadius: '10px',
              border: approvalMode === 'MANUAL' ? '2px solid var(--brand-gold, #F5C518)' : '1px solid rgba(255, 255, 255, 0.15)',
              backgroundColor: approvalMode === 'MANUAL' ? 'rgba(245, 197, 24, 0.15)' : 'rgba(255, 255, 255, 0.04)',
              color: approvalMode === 'MANUAL' ? 'var(--brand-gold, #F5C518)' : '#9CA3AF',
              fontWeight: 800,
              fontSize: '13px',
              cursor: modeSwitching ? 'not-allowed' : 'pointer',
              transition: 'all 0.15s ease'
            }}
          >
            1. Manual Verification
          </button>
          <button
            onClick={() => handleModeSwitch('AUTOMATIC')}
            disabled={modeSwitching}
            style={{
              padding: '10px 18px',
              borderRadius: '10px',
              border: approvalMode === 'AUTOMATIC' ? '2px solid #34D399' : '1px solid rgba(255, 255, 255, 0.15)',
              backgroundColor: approvalMode === 'AUTOMATIC' ? 'rgba(52, 211, 153, 0.15)' : 'rgba(255, 255, 255, 0.04)',
              color: approvalMode === 'AUTOMATIC' ? '#34D399' : '#9CA3AF',
              fontWeight: 800,
              fontSize: '13px',
              cursor: modeSwitching ? 'not-allowed' : 'pointer',
              transition: 'all 0.15s ease'
            }}
          >
            2. Automatic Approval
          </button>
        </div>
      </div>

      {/* Metrics Dashboard Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px', marginBottom: '28px' }}>
        {/* Pending Card */}
        <div
          style={{
            backgroundColor: 'rgba(245, 197, 24, 0.08)',
            border: '1.5px solid rgba(245, 197, 24, 0.3)',
            borderRadius: '16px',
            padding: '20px',
            display: 'flex',
            alignItems: 'center',
            gap: '16px'
          }}
        >
          <div
            style={{
              width: '48px',
              height: '48px',
              borderRadius: '12px',
              backgroundColor: 'rgba(245, 197, 24, 0.2)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}
          >
            <Clock size={24} color="var(--brand-gold, #F5C518)" />
          </div>
          <div>
            <span style={{ fontSize: '12px', color: 'var(--brand-gold, #F5C518)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Pending Verification
            </span>
            <div style={{ fontSize: '28px', fontWeight: 800, color: '#FFFFFF', lineHeight: 1.1, marginTop: '2px' }}>
              {metrics.pendingCount}
            </div>
            <span style={{ fontSize: '12px', color: '#9CA3AF' }}>
              Total: ₹{(metrics.pendingAmountPaise / 100).toFixed(0)}
            </span>
          </div>
        </div>

        {/* Approved Card */}
        <div
          style={{
            backgroundColor: 'rgba(16, 185, 129, 0.08)',
            border: '1.5px solid rgba(16, 185, 129, 0.25)',
            borderRadius: '16px',
            padding: '20px',
            display: 'flex',
            alignItems: 'center',
            gap: '16px'
          }}
        >
          <div
            style={{
              width: '48px',
              height: '48px',
              borderRadius: '12px',
              backgroundColor: 'rgba(16, 185, 129, 0.2)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}
          >
            <CheckCircle2 size={24} color="#10B981" />
          </div>
          <div>
            <span style={{ fontSize: '12px', color: '#10B981', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Approved Purchases
            </span>
            <div style={{ fontSize: '28px', fontWeight: 800, color: '#FFFFFF', lineHeight: 1.1, marginTop: '2px' }}>
              {metrics.approvedCount}
            </div>
            <span style={{ fontSize: '12px', color: '#9CA3AF' }}>
              Total: ₹{(metrics.approvedAmountPaise / 100).toFixed(0)}
            </span>
          </div>
        </div>

        {/* Rejected Card */}
        <div
          style={{
            backgroundColor: 'rgba(239, 68, 68, 0.08)',
            border: '1.5px solid rgba(239, 68, 68, 0.25)',
            borderRadius: '16px',
            padding: '20px',
            display: 'flex',
            alignItems: 'center',
            gap: '16px'
          }}
        >
          <div
            style={{
              width: '48px',
              height: '48px',
              borderRadius: '12px',
              backgroundColor: 'rgba(239, 68, 68, 0.2)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}
          >
            <XCircle size={24} color="#EF4444" />
          </div>
          <div>
            <span style={{ fontSize: '12px', color: '#EF4444', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Declined Requests
            </span>
            <div style={{ fontSize: '28px', fontWeight: 800, color: '#FFFFFF', lineHeight: 1.1, marginTop: '2px' }}>
              {metrics.rejectedCount}
            </div>
            <span style={{ fontSize: '12px', color: '#9CA3AF' }}>
              Unverified: ₹{(metrics.rejectedAmountPaise / 100).toFixed(0)}
            </span>
          </div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div
        style={{
          backgroundColor: 'var(--bg-surface, #12121A)',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          borderRadius: '16px',
          padding: '16px 20px',
          marginBottom: '20px',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px'
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
          {/* Status Tabs */}
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {(['ALL', 'PENDING', 'APPROVED', 'REJECTED'] as const).map(tab => (
              <button
                key={tab}
                onClick={() => setActiveFilter(tab)}
                style={{
                  padding: '8px 16px',
                  borderRadius: '8px',
                  backgroundColor: activeFilter === tab ? 'var(--brand-gold, #F5C518)' : 'rgba(255, 255, 255, 0.04)',
                  color: activeFilter === tab ? '#0E0E12' : '#FFFFFF',
                  fontSize: '13px',
                  fontWeight: 700,
                  border: 'none',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease'
                }}
              >
                {tab === 'ALL' && 'All Statuses'}
                {tab === 'PENDING' && `Pending (${metrics.pendingCount})`}
                {tab === 'APPROVED' && `Approved (${metrics.approvedCount})`}
                {tab === 'REJECTED' && `Rejected (${metrics.rejectedCount})`}
              </button>
            ))}
          </div>

          {/* Search Input */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              backgroundColor: 'rgba(255, 255, 255, 0.04)',
              border: '1px solid rgba(255, 255, 255, 0.1)',
              borderRadius: '8px',
              padding: '0 12px',
              width: '280px'
            }}
          >
            <Search size={16} color="#9CA3AF" />
            <input
              type="text"
              placeholder="Search by UTR, User, or ID..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              style={{
                background: 'transparent',
                border: 'none',
                outline: 'none',
                padding: '8px 10px',
                fontSize: '13px',
                color: '#FFFFFF',
                width: '100%'
              }}
            />
          </div>
        </div>

        {/* Product Type & Gateway Filter Chips */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', paddingTop: '10px', borderTop: '1px solid rgba(255, 255, 255, 0.06)' }}>
          <span style={{ fontSize: '11.5px', color: '#9CA3AF', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', marginRight: '4px' }}>
            Gateway:
          </span>
          {[
            { id: 'ALL', label: 'All Gateways' },
            { id: 'cashfree', label: 'Automatic (Cashfree)' },
            { id: 'manual', label: 'Manual UPI' }
          ].map(g => {
            const isSelected = gatewayFilter === g.id;
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => setGatewayFilter(g.id as any)}
                style={{
                  padding: '5px 12px',
                  borderRadius: '6px',
                  fontSize: '12px',
                  fontWeight: isSelected ? 800 : 600,
                  backgroundColor: isSelected ? 'rgba(56, 189, 248, 0.18)' : 'rgba(255, 255, 255, 0.03)',
                  border: isSelected ? '1px solid #38BDF8' : '1px solid rgba(255, 255, 255, 0.08)',
                  color: isSelected ? '#38BDF8' : '#9CA3AF',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease'
                }}
              >
                {g.label}
              </button>
            );
          })}

          <span style={{ fontSize: '11.5px', color: '#9CA3AF', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', marginLeft: '10px', marginRight: '4px' }}>
            Product:
          </span>
          {[
            { id: 'ALL', label: 'All Types' },
            { id: 'MOVIE', label: 'Movies' },
            { id: 'SERIES', label: 'Series' },
            { id: 'WATCH_PASS', label: 'Watch Passes' },
            { id: 'SUBSCRIPTION', label: 'VIP Subscriptions' },
            { id: 'WALLET_TOPUP', label: 'Wallet' }
          ].map(pt => {
            const isSelected = productTypeFilter === pt.id;
            return (
              <button
                key={pt.id}
                type="button"
                onClick={() => setProductTypeFilter(pt.id as any)}
                style={{
                  padding: '5px 12px',
                  borderRadius: '6px',
                  fontSize: '12px',
                  fontWeight: isSelected ? 800 : 600,
                  backgroundColor: isSelected ? 'rgba(245, 197, 24, 0.18)' : 'rgba(255, 255, 255, 0.03)',
                  border: isSelected ? '1px solid var(--brand-gold, #F5C518)' : '1px solid rgba(255, 255, 255, 0.08)',
                  color: isSelected ? 'var(--brand-gold, #F5C518)' : '#9CA3AF',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease'
                }}
              >
                {pt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Payment Requests Table */}
      <div
        style={{
          backgroundColor: 'var(--bg-surface, #12121A)',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          borderRadius: '16px',
          overflow: 'hidden'
        }}
      >
        {loading ? (
          <div style={{ padding: '60px', textAlign: 'center', color: '#9CA3AF' }}>
            <Loader2 size={32} className="animate-spin" style={{ margin: '0 auto 12px', color: 'var(--brand-gold, #F5C518)' }} />
            <span>Loading payment records...</span>
          </div>
        ) : filteredRequests.length === 0 ? (
          <div style={{ padding: '60px', textAlign: 'center', color: '#9CA3AF' }}>
            <Clock size={36} style={{ margin: '0 auto 12px', opacity: 0.5 }} />
            <h4 style={{ fontSize: '16px', color: '#FFFFFF', marginBottom: '4px' }}>No Payment Requests Found</h4>
            <p style={{ fontSize: '13px', margin: 0 }}>
              {activeFilter === 'PENDING'
                ? 'All pending requests have been verified.'
                : 'No records matching the selected filter.'}
            </p>
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13px' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid rgba(255, 255, 255, 0.1)', backgroundColor: 'rgba(255, 255, 255, 0.02)', color: '#9CA3AF' }}>
                  <th style={{ padding: '14px 18px', fontWeight: 700 }}>Request ID / Date</th>
                  <th style={{ padding: '14px 18px', fontWeight: 700 }}>User Details</th>
                  <th style={{ padding: '14px 18px', fontWeight: 700 }}>Product / Plan</th>
                  <th style={{ padding: '14px 18px', fontWeight: 700 }}>Amount</th>
                  <th style={{ padding: '14px 18px', fontWeight: 700 }}>Submitted UTR</th>
                  <th style={{ padding: '14px 18px', fontWeight: 700 }}>Status</th>
                  <th style={{ padding: '14px 18px', fontWeight: 700, textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredRequests.map(p => (
                  <tr
                    key={p.id}
                    style={{
                      borderBottom: '1px solid rgba(255, 255, 255, 0.04)',
                      transition: 'background-color 0.15s ease'
                    }}
                    onMouseEnter={e => (e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.02)')}
                    onMouseLeave={e => (e.currentTarget.style.backgroundColor = 'transparent')}
                  >
                    {/* Request ID, Gateway & Date */}
                    <td style={{ padding: '14px 18px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        <span style={{ fontFamily: 'monospace', fontSize: '12px', fontWeight: 600, color: 'var(--brand-gold, #F5C518)' }}>
                          {p.id}
                        </span>
                        <span
                          style={{
                            fontSize: '10px',
                            fontWeight: 800,
                            padding: '2px 7px',
                            borderRadius: '9999px',
                            backgroundColor: (p.gateway || (p.id.startsWith('FS_') ? 'cashfree' : 'manual')) === 'cashfree'
                              ? 'rgba(56, 189, 248, 0.16)'
                              : 'rgba(245, 197, 24, 0.16)',
                            color: (p.gateway || (p.id.startsWith('FS_') ? 'cashfree' : 'manual')) === 'cashfree'
                              ? '#38BDF8'
                              : '#F5C518',
                            border: (p.gateway || (p.id.startsWith('FS_') ? 'cashfree' : 'manual')) === 'cashfree'
                              ? '1px solid rgba(56, 189, 248, 0.35)'
                              : '1px solid rgba(245, 197, 24, 0.35)'
                          }}
                        >
                          {(p.gateway || (p.id.startsWith('FS_') ? 'cashfree' : 'manual')) === 'cashfree' ? 'Automatic (Cashfree)' : 'Manual'}
                        </span>
                      </div>
                      <div style={{ fontSize: '11px', color: '#9CA3AF', marginTop: '3px' }}>
                        {new Date(p.submitted_at).toLocaleString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                          hour12: true
                        })}
                      </div>
                    </td>

                    {/* User */}
                    <td style={{ padding: '14px 18px' }}>
                      <div style={{ fontWeight: 700, color: '#FFFFFF' }}>{p.user_name || 'Anonymous User'}</div>
                      <div style={{ fontSize: '11px', color: '#9CA3AF' }}>{p.user_email || p.user_id}</div>
                      {p.customer_phone && (
                        <div style={{ fontSize: '11px', color: '#CBD5E1', fontFamily: 'monospace', marginTop: '2px' }}>
                          +91 {p.customer_phone}
                        </div>
                      )}
                    </td>

                    {/* Product / Plan */}
                    <td style={{ padding: '14px 18px' }}>
                      {(() => {
                        const badge = getProductBadge(p);
                        return (
                          <div>
                            <span
                              style={{
                                display: 'inline-block',
                                fontSize: '10px',
                                fontWeight: 800,
                                padding: '2px 8px',
                                borderRadius: '6px',
                                backgroundColor: badge.bg,
                                color: badge.color,
                                border: `1px solid ${badge.border}`,
                                letterSpacing: '0.04em',
                                textTransform: 'uppercase',
                                marginBottom: '4px'
                              }}
                            >
                              {badge.label}
                            </span>
                            <div style={{ fontSize: '12px', fontWeight: 600, color: '#E0E0E0' }}>
                              {badge.subtitle}
                            </div>
                          </div>
                        );
                      })()}
                    </td>

                    {/* Amount */}
                    <td style={{ padding: '14px 18px' }}>
                      <div style={{ display: 'flex', flexDirection: 'column' }}>
                        <span style={{ fontSize: '16px', fontWeight: 800, color: '#FFFFFF' }}>
                          ₹{(p.amount / 100).toFixed(0)}
                        </span>
                        {(() => {
                          const promo = getPromoDetails(p);
                          if (!promo) return null;
                          return (
                            <div style={{ marginTop: '4px' }}>
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '3px',
                                  fontSize: '10.5px',
                                  fontWeight: 800,
                                  padding: '2px 6px',
                                  borderRadius: '4px',
                                  backgroundColor: 'rgba(245, 197, 24, 0.15)',
                                  color: 'var(--brand-gold, #F5C518)',
                                  border: '1px solid rgba(245, 197, 24, 0.35)'
                                }}
                              >
                                <Tag size={10} />
                                {promo.code} {promo.percent ? `(${promo.percent}% OFF)` : ''}
                              </span>
                            </div>
                          );
                        })()}
                      </div>
                    </td>

                    {/* UTR / Gateway Ref */}
                    <td style={{ padding: '14px 18px' }}>
                      {(() => {
                        const refCode = p.utr || p.cf_payment_id || '';
                        return refCode ? (
                          <div>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                              <span
                                style={{
                                  fontFamily: 'monospace',
                                  fontSize: '13px',
                                  fontWeight: 700,
                                  backgroundColor: 'rgba(255, 255, 255, 0.05)',
                                  padding: '4px 8px',
                                  borderRadius: '6px',
                                  color: '#FFFFFF'
                                }}
                              >
                                {refCode}
                              </span>
                              <button
                                onClick={() => handleCopy(refCode, p.id)}
                                style={{
                                  background: 'none',
                                  border: 'none',
                                  color: copiedUtr === p.id ? '#10B981' : '#9CA3AF',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center'
                                }}
                                title="Copy Reference"
                              >
                                {copiedUtr === p.id ? <Check size={14} /> : <Copy size={14} />}
                              </button>
                            </div>
                            {p.payer_upi_id && (
                              <div style={{ fontSize: '11px', color: '#9CA3AF', marginTop: '3px', fontFamily: 'monospace' }}>
                                UPI: {p.payer_upi_id}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span style={{ fontSize: '11.5px', color: '#9CA3AF', fontStyle: 'italic' }}>
                            {p.gateway === 'cashfree' ? 'Awaiting Gateway UTR' : 'No UTR'}
                          </span>
                        );
                      })()}
                    </td>

                    {/* Status */}
                    <td style={{ padding: '14px 18px' }}>
                      {p.status === 'PENDING' && (
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '4px 10px',
                            borderRadius: '9999px',
                            backgroundColor: 'rgba(245, 197, 24, 0.15)',
                            color: 'var(--brand-gold, #F5C518)',
                            fontSize: '11px',
                            fontWeight: 800
                          }}
                        >
                          ● PENDING
                        </span>
                      )}
                      {p.status === 'APPROVED' && (
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '4px 10px',
                            borderRadius: '9999px',
                            backgroundColor: (p.admin_id === 'SYSTEM_AUTO' || p.admin_id === 'CASHFREE_AUTO')
                              ? 'rgba(52, 211, 153, 0.2)'
                              : 'rgba(16, 185, 129, 0.15)',
                            color: (p.admin_id === 'SYSTEM_AUTO' || p.admin_id === 'CASHFREE_AUTO') ? '#34D399' : '#10B981',
                            fontSize: '11px',
                            fontWeight: 800
                          }}
                        >
                          <CheckCircle2 size={12} />
                          {p.admin_id === 'CASHFREE_AUTO'
                            ? 'SUCCESS (AUTO)'
                            : p.admin_id === 'SYSTEM_AUTO'
                              ? 'AUTO APPROVED'
                              : 'ADMIN VERIFIED'}
                        </span>
                      )}
                      {p.status === 'REJECTED' && (
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '4px 10px',
                            borderRadius: '9999px',
                            backgroundColor: 'rgba(239, 68, 68, 0.15)',
                            color: '#EF4444',
                            fontSize: '11px',
                            fontWeight: 800
                          }}
                        >
                          <XCircle size={12} />
                          {p.gateway === 'cashfree' ? 'FAILED' : 'REJECTED'}
                        </span>
                      )}
                    </td>

                    {/* Action */}
                    <td style={{ padding: '14px 18px', textAlign: 'right' }}>
                      <button
                        onClick={() => handleOpenReview(p)}
                        style={{
                          padding: '6px 14px',
                          borderRadius: '8px',
                          backgroundColor: (p.status === 'PENDING' || (p.gateway === 'cashfree' && p.status !== 'APPROVED'))
                            ? 'var(--brand-gold, #F5C518)'
                            : 'rgba(255, 255, 255, 0.08)',
                          color: (p.status === 'PENDING' || (p.gateway === 'cashfree' && p.status !== 'APPROVED'))
                            ? '#0E0E12'
                            : '#FFFFFF',
                          fontWeight: 700,
                          fontSize: '12px',
                          border: 'none',
                          cursor: 'pointer'
                        }}
                      >
                        {p.status === 'PENDING'
                          ? 'Review & Verify'
                          : (p.gateway === 'cashfree' && p.status !== 'APPROVED')
                            ? 'Approve Access'
                            : 'View Details'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Verification Review Modal */}
      {selectedPayment && (
        <div className="modal-backdrop" onClick={() => setSelectedPayment(null)}>
          <div
            className="modal-dialog"
            onClick={e => e.stopPropagation()}
            style={{ maxWidth: '540px' }}
          >
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <ShieldCheck size={20} color="var(--brand-gold, #F5C518)" />
                <h3 style={{ fontSize: '18px', fontWeight: 800, color: '#FFFFFF', margin: 0 }}>
                  Payment Verification Details
                </h3>
              </div>
              <button
                onClick={() => setSelectedPayment(null)}
                style={{ background: 'none', border: 'none', color: '#9CA3AF', cursor: 'pointer' }}
              >
                <X size={20} />
              </button>
            </div>

            <div className="modal-body" style={{ padding: '24px' }}>
              {/* Promo Code Alert Banner (Requirement 2) */}
              {(() => {
                const promo = getPromoDetails(selectedPayment);
                if (!promo) return null;
                return (
                  <div
                    style={{
                      backgroundColor: 'rgba(245, 197, 24, 0.12)',
                      border: '1.5px solid var(--brand-gold, #F5C518)',
                      borderRadius: '12px',
                      padding: '14px 16px',
                      marginBottom: '18px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '12px',
                      boxShadow: '0 4px 14px rgba(245, 197, 24, 0.15)'
                    }}
                  >
                    <Tag size={24} color="var(--brand-gold, #F5C518)" style={{ flexShrink: 0 }} />
                    <div>
                      <div style={{ fontSize: '13.5px', fontWeight: 900, color: 'var(--brand-gold, #F5C518)', letterSpacing: '0.02em' }}>
                        {promo.note}
                      </div>
                      <div style={{ fontSize: '12px', color: '#D1D5DB', marginTop: '3px' }}>
                        Verify that the reduced amount in the user's screenshot/UTR matches this applied promo code: <strong>₹{(selectedPayment.amount / 100).toFixed(0)}</strong>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Payment Details Card */}
              <div
                style={{
                  backgroundColor: 'rgba(255, 255, 255, 0.03)',
                  border: '1px solid rgba(255, 255, 255, 0.1)',
                  borderRadius: '12px',
                  padding: '18px',
                  marginBottom: '20px'
                }}
              >
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '14px', marginBottom: '12px' }}>
                  <div>
                    <span style={{ fontSize: '11px', color: '#9CA3AF', textTransform: 'uppercase' }}>User Name</span>
                    <div style={{ fontSize: '14px', fontWeight: 700, color: '#FFFFFF', marginTop: '2px' }}>
                      {selectedPayment.user_name || 'Anonymous User'}
                    </div>
                  </div>
                  <div>
                    <span style={{ fontSize: '11px', color: '#9CA3AF', textTransform: 'uppercase' }}>User Email</span>
                    <div style={{ fontSize: '13px', color: '#E0E0E0', marginTop: '2px' }}>
                      {selectedPayment.user_email || 'Not provided'}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '14px', marginBottom: '12px' }}>
                  <div>
                    <span style={{ fontSize: '11px', color: '#9CA3AF', textTransform: 'uppercase' }}>Purchase Amount (Paid)</span>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px', marginTop: '2px' }}>
                      <span style={{ fontSize: '24px', fontWeight: 800, color: 'var(--brand-gold, #F5C518)' }}>
                        ₹{(selectedPayment.amount / 100).toFixed(0)}
                      </span>
                      {selectedPayment.original_amount && selectedPayment.original_amount > selectedPayment.amount ? (
                        <span style={{ fontSize: '14px', color: '#6B7280', textDecoration: 'line-through' }}>
                          ₹{(selectedPayment.original_amount / 100).toFixed(0)}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <div>
                    <span style={{ fontSize: '11px', color: '#9CA3AF', textTransform: 'uppercase' }}>Product & Plan</span>
                    <div style={{ marginTop: '4px' }}>
                      {(() => {
                        const badge = getProductBadge(selectedPayment);
                        return (
                          <div>
                            <span
                              style={{
                                display: 'inline-block',
                                fontSize: '10px',
                                fontWeight: 800,
                                padding: '2px 8px',
                                borderRadius: '6px',
                                backgroundColor: badge.bg,
                                color: badge.color,
                                border: `1px solid ${badge.border}`,
                                letterSpacing: '0.04em',
                                textTransform: 'uppercase',
                                marginBottom: '2px'
                              }}
                            >
                              {badge.label}
                            </span>
                            <div style={{ fontSize: '12px', fontWeight: 700, color: '#FFFFFF' }}>
                              {badge.subtitle}
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '14px', marginBottom: '12px' }}>
                  <div>
                    <span style={{ fontSize: '11px', color: '#9CA3AF', textTransform: 'uppercase' }}>Current Status</span>
                    <div style={{ marginTop: '4px' }}>
                      <span
                        style={{
                          display: 'inline-block',
                          padding: '4px 10px',
                          borderRadius: '6px',
                          fontSize: '12px',
                          fontWeight: 800,
                          backgroundColor:
                            selectedPayment.status === 'PENDING'
                              ? 'rgba(245, 197, 24, 0.15)'
                              : selectedPayment.status === 'APPROVED'
                              ? 'rgba(16, 185, 129, 0.15)'
                              : 'rgba(239, 68, 68, 0.15)',
                          color:
                            selectedPayment.status === 'PENDING'
                              ? 'var(--brand-gold, #F5C518)'
                              : selectedPayment.status === 'APPROVED'
                              ? '#10B981'
                              : '#EF4444'
                        }}
                      >
                        {selectedPayment.status}
                      </span>
                    </div>
                  </div>
                </div>

                {/* UTR / Gateway Ref Highlight Box */}
                <div
                  style={{
                    backgroundColor: 'rgba(0, 0, 0, 0.4)',
                    border: '1px solid rgba(255, 255, 255, 0.12)',
                    borderRadius: '10px',
                    padding: '12px 14px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: '12px'
                  }}
                >
                  <div>
                    <span style={{ fontSize: '11px', color: '#9CA3AF', display: 'block' }}>
                      {selectedPayment.gateway === 'cashfree' ? 'Bank UTR / Gateway Payment ID' : 'Submitted UTR / Ref Number'}
                    </span>
                    <span style={{ fontFamily: 'monospace', fontSize: '16px', fontWeight: 800, color: '#FFFFFF' }}>
                      {selectedPayment.utr || selectedPayment.cf_payment_id || selectedPayment.id}
                    </span>
                  </div>
                  <button
                    onClick={() => handleCopy(selectedPayment.utr || selectedPayment.cf_payment_id || selectedPayment.id, 'modal-utr')}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '6px 12px',
                      borderRadius: '6px',
                      backgroundColor: 'rgba(255, 255, 255, 0.08)',
                      border: '1px solid rgba(255, 255, 255, 0.15)',
                      color: copiedUtr === 'modal-utr' ? '#10B981' : '#FFFFFF',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: 'pointer'
                    }}
                  >
                    {copiedUtr === 'modal-utr' ? <Check size={14} /> : <Copy size={14} />}
                    <span>{copiedUtr === 'modal-utr' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>

                <div style={{ fontSize: '12px', color: '#9CA3AF' }}>
                  Gateway / Receiver: <strong style={{ color: '#FFFFFF' }}>{selectedPayment.upi_id_snapshot}</strong>
                </div>
                {selectedPayment.customer_phone && (
                  <div style={{ fontSize: '12px', color: '#9CA3AF', marginTop: '4px' }}>
                    Customer Mobile: <strong style={{ color: '#FFFFFF', fontFamily: 'monospace' }}>+91 {selectedPayment.customer_phone}</strong>
                  </div>
                )}
                {selectedPayment.payer_upi_id && (
                  <div style={{ fontSize: '12px', color: '#9CA3AF', marginTop: '4px' }}>
                    Customer UPI ID: <strong style={{ color: '#FFFFFF', fontFamily: 'monospace' }}>{selectedPayment.payer_upi_id}</strong>
                  </div>
                )}
                {selectedPayment.cf_payment_id && (
                  <div style={{ fontSize: '12px', color: '#9CA3AF', marginTop: '4px' }}>
                    Cashfree Payment ID: <strong style={{ color: '#FFFFFF', fontFamily: 'monospace' }}>{selectedPayment.cf_payment_id}</strong>
                  </div>
                )}
                <div style={{ fontSize: '12px', color: '#9CA3AF', marginTop: '4px' }}>
                  Submitted: {new Date(selectedPayment.submitted_at).toLocaleString('en-IN')}
                </div>
              </div>

              {/* Verification Guidance */}
              <div
                style={{
                  backgroundColor: 'rgba(245, 197, 24, 0.08)',
                  border: '1px solid rgba(245, 197, 24, 0.25)',
                  borderRadius: '10px',
                  padding: '12px 14px',
                  fontSize: '12px',
                  color: '#D1D5DB',
                  lineHeight: 1.5,
                  marginBottom: '20px'
                }}
              >
                <strong style={{ color: 'var(--brand-gold, #F5C518)' }}>Verification Checklist:</strong> Verify the transaction in your Cashfree dashboard or bank app. Approving will immediately activate the user's {selectedPayment.product_type === 'SUBSCRIPTION' ? 'VIP subscription' : selectedPayment.product_type === 'WATCH_PASS' ? 'Watch Pass' : selectedPayment.product_type === 'WALLET_TOPUP' ? 'Wallet balance' : `${selectedPayment.product_type === 'SERIES' ? 'Series' : 'Movie'} entitlement`} without duplicating webhook credits.
              </div>

              {/* Admin Note Input */}
              <div style={{ marginBottom: '24px' }}>
                <label style={{ fontSize: '13px', fontWeight: 700, color: '#E0E0E0', display: 'block', marginBottom: '6px' }}>
                  Admin Note / Reason (Optional for approval, recommended for rejection)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Verified in Cashfree dashboard / HDFC app"
                  value={adminNote}
                  onChange={e => setAdminNote(e.target.value)}
                  disabled={selectedPayment.status === 'APPROVED' || (selectedPayment.gateway !== 'cashfree' && selectedPayment.status !== 'PENDING')}
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    borderRadius: '8px',
                    backgroundColor: 'rgba(255, 255, 255, 0.04)',
                    border: '1px solid rgba(255, 255, 255, 0.12)',
                    color: '#FFFFFF',
                    fontSize: '13px'
                  }}
                />
              </div>

              {/* Action Buttons */}
              {(selectedPayment.status === 'PENDING' || (selectedPayment.gateway === 'cashfree' && selectedPayment.status !== 'APPROVED')) ? (
                <div style={{ display: 'flex', gap: '12px' }}>
                  {selectedPayment.status === 'PENDING' && (
                    <button
                      onClick={handleReject}
                      disabled={actionLoading}
                      style={{
                        flex: 1,
                        padding: '12px',
                        borderRadius: '10px',
                        backgroundColor: 'rgba(239, 68, 68, 0.15)',
                        border: '1px solid rgba(239, 68, 68, 0.3)',
                        color: '#EF4444',
                        fontWeight: 700,
                        fontSize: '14px',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px'
                      }}
                    >
                      <XCircle size={16} />
                      <span>Reject Payment</span>
                    </button>
                  )}

                  <button
                    onClick={handleApprove}
                    disabled={actionLoading}
                    style={{
                      flex: 2,
                      padding: '12px',
                      borderRadius: '10px',
                      backgroundColor: '#10B981',
                      border: 'none',
                      color: '#0E0E12',
                      fontWeight: 800,
                      fontSize: '14px',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                      boxShadow: '0 4px 14px rgba(16, 185, 129, 0.3)'
                    }}
                  >
                    {actionLoading ? (
                      <Loader2 size={16} className="animate-spin" />
                    ) : (
                      <CheckCircle2 size={16} />
                    )}
                    <span>Approve & Grant Access</span>
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => setSelectedPayment(null)}
                  className="btn btn-secondary"
                  style={{ width: '100%', padding: '12px' }}
                >
                  Close
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
