import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import { useApp } from '../../context/AppContext';
import {
  Gift,
  Plus,
  Clock,
  CheckCircle2,
  XCircle,
  Trash2,
  RotateCcw,
  Sparkles,
  Loader2,
  Film,
  Users,
  AlertCircle,
  Copy,
  Check,
  Edit2,
  Percent,
  Infinity as InfinityIcon,
  Globe,
  Lock,
  X,
  Save,
  History,
  Tag,
  Search
} from 'lucide-react';
import {
  adminLabelStyle,
  adminInputStyle,
  adminSelectStyle,
  adminOptionStyle,
  adminBadgeStyle,
} from './adminUiStyles';

interface PromoCodeItem {
  id: string;
  code: string;
  description: string;
  validity_hours: number;
  status: 'ACTIVE' | 'DISABLED';
  perk_type: string;
  times_used: number;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
  is_expired?: boolean;
  time_remaining_hours?: number;
  visibility?: 'PUBLIC' | 'PRIVATE';
  discount_enabled?: boolean | number;
  discount_percent?: number;
  max_uses?: number | null;
  is_lifetime?: boolean | number;
  campaign_type?: 'general' | 'weekend' | 'festival' | 'telegram';
  active_days?: string[] | null;
  badge_label?: string | null;
  min_plan_category?: 'all' | 'single_title' | 'watch_pass' | 'vip';
}

const WEEKDAY_PILLS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

const CAMPAIGN_LABELS: Record<'general' | 'weekend' | 'festival' | 'telegram', string> = {
  general: 'General',
  weekend: 'Weekend Offer',
  festival: 'Festival Special',
  telegram: 'Telegram Members',
};

interface PromoRedemptionAuditItem {
  id: string;
  promo_code_id: string;
  promo_code: string;
  user_id: string;
  user_name: string | null;
  user_email: string | null;
  user_phone: string | null;
  item_type: string;
  item_title: string;
  original_price: number;
  discount_percent: number;
  amount_paid: number;
  status: string;
  payment_request_id?: string | null;
  redeemed_at: string;
  created_at: string;
  content_title?: string;
}

interface AdminPromoCodesPageProps {
  onNavigateTab?: (tab: string, param?: string) => void;
}

export const AdminPromoCodesPage: React.FC<AdminPromoCodesPageProps> = () => {
  const { showToast } = useApp();
  const [promos, setPromos] = useState<PromoCodeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Redemptions Audit State (Requirement 4)
  const [redemptions, setRedemptions] = useState<PromoRedemptionAuditItem[]>([]);
  const [redemptionsLoading, setRedemptionsLoading] = useState(false);
  const [redemptionSearch, setRedemptionSearch] = useState('');

  // Creation Form State
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<'PUBLIC' | 'PRIVATE'>('PUBLIC');
  const [discountEnabled, setDiscountEnabled] = useState(false);
  const [discountPercent, setDiscountPercent] = useState('20');
  const [maxUses, setMaxUses] = useState('');
  const [validityMode, setValidityMode] = useState<'preset' | 'lifetime' | 'custom_days' | 'exact_date'>('preset');
  const [presetDuration, setPresetDuration] = useState('30'); // 30, 90, 180
  const [customDays, setCustomDays] = useState('14');
  const [customExpiry, setCustomExpiry] = useState('');
  const [campaignType, setCampaignType] = useState<'general' | 'weekend' | 'festival' | 'telegram'>('general');
  const [activeDays, setActiveDays] = useState<string[]>([]);
  const [badgeLabel, setBadgeLabel] = useState('');
  const [minPlanCategory, setMinPlanCategory] = useState<'all' | 'single_title' | 'watch_pass' | 'vip'>('all');
  const [campaignFilter, setCampaignFilter] = useState<'ALL' | 'weekend' | 'festival' | 'telegram' | 'general'>('ALL');

  // Edit Modal State
  const [editingPromo, setEditingPromo] = useState<PromoCodeItem | null>(null);
  const [editCode, setEditCode] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editVisibility, setEditVisibility] = useState<'PUBLIC' | 'PRIVATE'>('PUBLIC');
  const [editDiscountEnabled, setEditDiscountEnabled] = useState(false);
  const [editDiscountPercent, setEditDiscountPercent] = useState('20');
  const [editMaxUses, setEditMaxUses] = useState('');
  const [editValidityMode, setEditValidityMode] = useState<'preset' | 'lifetime' | 'custom_days' | 'exact_date'>('preset');
  const [editPresetDuration, setEditPresetDuration] = useState('30');
  const [editCustomDays, setEditCustomDays] = useState('30');
  const [editCustomExpiry, setEditCustomExpiry] = useState('');
  const [editCampaignType, setEditCampaignType] = useState<'general' | 'weekend' | 'festival' | 'telegram'>('general');
  const [editActiveDays, setEditActiveDays] = useState<string[]>([]);
  const [editBadgeLabel, setEditBadgeLabel] = useState('');
  const [editMinPlanCategory, setEditMinPlanCategory] = useState<'all' | 'single_title' | 'watch_pass' | 'vip'>('all');
  const [updating, setUpdating] = useState(false);

  const fetchPromos = async () => {
    try {
      setLoading(true);
      const res = await api.promos.adminGetAll();
      if (res.promos) {
        setPromos(res.promos);
      }
    } catch (err: any) {
      showToast(err.message || 'Failed to load promo codes.', 'error');
    } finally {
      setLoading(false);
    }
  };

  const fetchRedemptions = async () => {
    try {
      setRedemptionsLoading(true);
      const res = await api.promos.adminGetRedemptions(150);
      if (res && res.redemptions) {
        setRedemptions(res.redemptions);
      }
    } catch (err: any) {
      console.error('Failed to load promo redemptions:', err);
    } finally {
      setRedemptionsLoading(false);
    }
  };

  useEffect(() => {
    fetchPromos();
    fetchRedemptions();
  }, []);

  // Open Edit Modal with prefilled values
  const handleOpenEdit = (promo: PromoCodeItem) => {
    setEditingPromo(promo);
    setEditCode(promo.code);
    setEditDescription(promo.description || '');
    setEditVisibility((promo.visibility as 'PUBLIC' | 'PRIVATE') || 'PUBLIC');
    setEditDiscountEnabled(Boolean(promo.discount_enabled));
    setEditDiscountPercent(String(promo.discount_percent || 20));
    setEditMaxUses(promo.max_uses ? String(promo.max_uses) : '');
    setEditCampaignType((promo.campaign_type as any) || 'general');
    setEditActiveDays(Array.isArray(promo.active_days) ? promo.active_days : []);
    setEditBadgeLabel(promo.badge_label || '');
    setEditMinPlanCategory((promo.min_plan_category as any) || 'all');

    if (promo.is_lifetime) {
      setEditValidityMode('lifetime');
    } else if (promo.expires_at) {
      setEditValidityMode('exact_date');
      // Format as YYYY-MM-DDTHH:mm
      try {
        const d = new Date(promo.expires_at);
        const iso = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
        setEditCustomExpiry(iso);
      } catch {
        setEditCustomExpiry('');
      }
    } else {
      const days = Math.round((promo.validity_hours || 720) / 24);
      if ([30, 90, 180].includes(days)) {
        setEditValidityMode('preset');
        setEditPresetDuration(String(days));
      } else {
        setEditValidityMode('custom_days');
        setEditCustomDays(String(days));
      }
    }
  };

  const handleCreatePromo = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = code.trim().toUpperCase();
    if (!cleanCode) {
      showToast('Please provide a promo code.', 'error');
      return;
    }

    try {
      setCreating(true);
      const payload: any = {
        code: cleanCode,
        description: description.trim() || (discountEnabled ? `${discountPercent}% Discount Promo Coupon` : '1-Time Free Access to ANY Movie or Series.'),
        visibility,
        discount_enabled: discountEnabled,
        discount_percent: discountEnabled ? Math.min(100, Math.max(1, parseInt(discountPercent) || 20)) : 0,
        max_uses: maxUses.trim() ? Math.max(1, parseInt(maxUses) || 1) : null,
        campaign_type: campaignType,
        active_days: activeDays.length > 0 ? activeDays : null,
        badge_label: badgeLabel.trim() || null,
        min_plan_category: minPlanCategory,
      };

      if (validityMode === 'lifetime') {
        payload.is_lifetime = true;
      } else if (validityMode === 'exact_date' && customExpiry) {
        payload.expires_at = new Date(customExpiry).toISOString();
        payload.is_lifetime = false;
      } else if (validityMode === 'custom_days') {
        payload.validity_days = Math.max(1, parseInt(customDays) || 1);
        payload.is_lifetime = false;
      } else {
        payload.validity_days = Math.max(1, parseInt(presetDuration) || 30);
        payload.is_lifetime = false;
      }

      const res = await api.promos.adminCreate(payload);
      showToast(res.message || `Promo code "${cleanCode}" created!`, 'success');
      setCode('');
      setDescription('');
      setVisibility('PUBLIC');
      setDiscountEnabled(false);
      setDiscountPercent('20');
      setMaxUses('');
      setValidityMode('preset');
      setPresetDuration('30');
      setCustomExpiry('');
      setCampaignType('general');
      setActiveDays([]);
      setBadgeLabel('');
      setMinPlanCategory('all');
      await fetchPromos();
    } catch (err: any) {
      showToast(err.message || 'Failed to create promo code.', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleUpdatePromo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPromo) return;

    const cleanCode = editCode.trim().toUpperCase();
    if (!cleanCode) {
      showToast('Promo code string cannot be empty.', 'error');
      return;
    }

    try {
      setUpdating(true);
      const payload: any = {
        code: cleanCode,
        description: editDescription.trim(),
        visibility: editVisibility,
        discount_enabled: editDiscountEnabled,
        discount_percent: editDiscountEnabled ? Math.min(100, Math.max(1, parseInt(editDiscountPercent) || 20)) : 0,
        max_uses: editMaxUses.trim() ? Math.max(1, parseInt(editMaxUses) || 1) : null,
        campaign_type: editCampaignType,
        active_days: editActiveDays.length > 0 ? editActiveDays : null,
        badge_label: editBadgeLabel.trim() || null,
        min_plan_category: editMinPlanCategory,
      };

      if (editValidityMode === 'lifetime') {
        payload.is_lifetime = true;
      } else if (editValidityMode === 'exact_date' && editCustomExpiry) {
        payload.expires_at = new Date(editCustomExpiry).toISOString();
        payload.is_lifetime = false;
      } else if (editValidityMode === 'custom_days') {
        payload.validity_days = Math.max(1, parseInt(editCustomDays) || 1);
        payload.is_lifetime = false;
      } else {
        payload.validity_days = Math.max(1, parseInt(editPresetDuration) || 30);
        payload.is_lifetime = false;
      }

      const res = await api.promos.adminUpdate(editingPromo.id, payload);
      showToast(res.message || `Promo code "${cleanCode}" updated successfully!`, 'success');
      setEditingPromo(null);
      await fetchPromos();
    } catch (err: any) {
      showToast(err.message || 'Failed to update promo code.', 'error');
    } finally {
      setUpdating(false);
    }
  };

  const handleToggleStatus = async (item: PromoCodeItem) => {
    const nextStatus = item.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE';
    try {
      await api.promos.adminSetStatus(item.id, nextStatus);
      showToast(`Promo code "${item.code}" is now ${nextStatus}.`, 'success');
      setPromos(prev =>
        prev.map(p => (p.id === item.id ? { ...p, status: nextStatus } : p))
      );
    } catch (err: any) {
      showToast(err.message || 'Failed to update promo status.', 'error');
    }
  };

  const handleDeletePromo = async (id: string, promoCode: string) => {
    if (!window.confirm(`Are you sure you want to delete promo code "${promoCode}"?`)) {
      return;
    }

    try {
      await api.promos.adminDelete(id);
      showToast(`Promo code "${promoCode}" deleted.`, 'success');
      setPromos(prev => prev.filter(p => p.id !== id));
    } catch (err: any) {
      showToast(err.message || 'Failed to delete promo code.', 'error');
    }
  };

  const copyCode = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    showToast(`Copied "${text}" to clipboard!`, 'success');
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div style={{ maxWidth: '1180px', margin: '0 auto', padding: '16px 0 48px' }}>
      {/* Header */}
      <div style={{ marginBottom: '28px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '8px' }}>
          <div
            style={{
              width: '44px',
              height: '44px',
              borderRadius: '12px',
              backgroundColor: 'rgba(245, 197, 24, 0.15)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--brand-gold, #F5C518)',
              border: '1px solid rgba(245, 197, 24, 0.3)'
            }}
          >
            <Gift size={24} />
          </div>
          <div>
            <h1 style={{ fontSize: '26px', fontWeight: 800, color: '#FFFFFF', letterSpacing: '-0.02em', margin: 0 }}>
              Bonus &amp; Promo Codes v2
            </h1>
            <p style={{ fontSize: '13px', color: '#9CA3AF', margin: '4px 0 0' }}>
              Create, edit live, and manage coupons with Public/Private visibility, percentage discounts, claim limits, and flexible validity.
            </p>
          </div>
        </div>
      </div>

      {/* Feature Highlights Banner */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
          gap: '14px',
          marginBottom: '28px'
        }}
      >
        <div
          style={{
            backgroundColor: 'rgba(245, 197, 24, 0.08)',
            border: '1px solid rgba(245, 197, 24, 0.25)',
            borderRadius: '14px',
            padding: '16px 18px',
            display: 'flex',
            alignItems: 'flex-start',
            gap: '12px'
          }}
        >
          <Edit2 size={20} color="var(--brand-gold, #F5C518)" style={{ flexShrink: 0, marginTop: '2px' }} />
          <div>
            <h3 style={{ fontSize: '13.5px', fontWeight: 700, color: '#FFFFFF', margin: '0 0 4px' }}>
              Live Editable Codes
            </h3>
            <p style={{ fontSize: '12px', color: '#D1D5DB', margin: 0, lineHeight: 1.45 }}>
              Update promo string, discount %, usage limits, or validity anytime without disabling the promo.
            </p>
          </div>
        </div>

        <div
          style={{
            backgroundColor: 'rgba(139, 92, 246, 0.08)',
            border: '1px solid rgba(139, 92, 246, 0.25)',
            borderRadius: '14px',
            padding: '16px 18px',
            display: 'flex',
            alignItems: 'flex-start',
            gap: '12px'
          }}
        >
          <Lock size={20} color="#A78BFA" style={{ flexShrink: 0, marginTop: '2px' }} />
          <div>
            <h3 style={{ fontSize: '13.5px', fontWeight: 700, color: '#FFFFFF', margin: '0 0 4px' }}>
              Public vs Private Visibility
            </h3>
            <p style={{ fontSize: '12px', color: '#D1D5DB', margin: 0, lineHeight: 1.45 }}>
              Public promos appear in user Bonus Hub; Private promos stay hidden for VIPs / direct outreach.
            </p>
          </div>
        </div>

        <div
          style={{
            backgroundColor: 'rgba(16, 185, 129, 0.08)',
            border: '1px solid rgba(16, 185, 129, 0.25)',
            borderRadius: '14px',
            padding: '16px 18px',
            display: 'flex',
            alignItems: 'flex-start',
            gap: '12px'
          }}
        >
          <Percent size={20} color="#10B981" style={{ flexShrink: 0, marginTop: '2px' }} />
          <div>
            <h3 style={{ fontSize: '13.5px', fontWeight: 700, color: '#FFFFFF', margin: '0 0 4px' }}>
              Discount (%) or Free Pass
            </h3>
            <p style={{ fontSize: '12px', color: '#D1D5DB', margin: 0, lineHeight: 1.45 }}>
              Toggle between flat 1-title free pass or percentage discount (10%-100%) applied during checkout.
            </p>
          </div>
        </div>

        <div
          style={{
            backgroundColor: 'rgba(59, 130, 246, 0.08)',
            border: '1px solid rgba(59, 130, 246, 0.25)',
            borderRadius: '14px',
            padding: '16px 18px',
            display: 'flex',
            alignItems: 'flex-start',
            gap: '12px'
          }}
        >
          <Users size={20} color="#60A5FA" style={{ flexShrink: 0, marginTop: '2px' }} />
          <div>
            <h3 style={{ fontSize: '13.5px', fontWeight: 700, color: '#FFFFFF', margin: '0 0 4px' }}>
              Max Claims &amp; Lifetime Validity
            </h3>
            <p style={{ fontSize: '12px', color: '#D1D5DB', margin: 0, lineHeight: 1.45 }}>
              Cap redemptions (e.g. first 50 users) and choose Lifetime or 1/3/6-month expiration.
            </p>
          </div>
        </div>
      </div>

      {/* Form: Create Promo Code */}
      <div
        style={{
          backgroundColor: 'var(--bg-surface, #12121A)',
          borderRadius: '16px',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          padding: '24px',
          marginBottom: '32px'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '20px' }}>
          <Sparkles size={18} color="var(--brand-gold, #F5C518)" />
          <h2 style={{ fontSize: '17px', fontWeight: 800, color: '#FFFFFF', margin: 0 }}>
            Create New Promo Code
          </h2>
        </div>

        {/* 1-Click Campaign Presets */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: '8px',
            marginBottom: '20px',
          }}
        >
          <span
            style={{
              fontSize: '11px',
              fontWeight: 800,
              textTransform: 'uppercase',
              letterSpacing: '0.05em',
              color: '#9CA3AF',
              marginRight: '4px',
            }}
          >
            Quick Presets:
          </span>
          <button
            type="button"
            onClick={() => {
              setCode('WEEKEND25');
              setCampaignType('weekend');
              setActiveDays(['Sat', 'Sun']);
              setBadgeLabel('SAT-SUN SPECIAL');
              setDiscountEnabled(true);
              setDiscountPercent('25');
              setMinPlanCategory('all');
              setVisibility('PUBLIC');
              setDescription('Saturday & Sunday special 25% discount on all plans!');
            }}
            style={{
              padding: '7px 12px',
              borderRadius: '8px',
              backgroundColor: 'rgba(245, 197, 24, 0.15)',
              border: '1px solid rgba(245, 197, 24, 0.35)',
              color: '#FDE047',
              fontSize: '12px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Weekend Special (Sat-Sun 25% Off)
          </button>
          <button
            type="button"
            onClick={() => {
              setCode('FESTIVAL30');
              setCampaignType('festival');
              setActiveDays([]);
              setBadgeLabel('FESTIVAL OFFER');
              setDiscountEnabled(true);
              setDiscountPercent('30');
              setMinPlanCategory('vip');
              setVisibility('PUBLIC');
              setDescription('Festive Season 30% Off VIP Subscriptions!');
            }}
            style={{
              padding: '7px 12px',
              borderRadius: '8px',
              backgroundColor: 'rgba(16, 185, 129, 0.15)',
              border: '1px solid rgba(16, 185, 129, 0.35)',
              color: '#34D399',
              fontSize: '12px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Festival Offer (30% Off VIP)
          </button>
          <button
            type="button"
            onClick={() => {
              setCode('TELEGRAMVIP');
              setCampaignType('telegram');
              setActiveDays([]);
              setBadgeLabel('TELEGRAM DROP');
              setDiscountEnabled(true);
              setDiscountPercent('20');
              setMinPlanCategory('all');
              setVisibility('PRIVATE');
              setDescription('Exclusive discount for Telegram channel members!');
            }}
            style={{
              padding: '7px 12px',
              borderRadius: '8px',
              backgroundColor: 'rgba(56, 189, 248, 0.15)',
              border: '1px solid rgba(56, 189, 248, 0.35)',
              color: '#7DD3FC',
              fontSize: '12px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Telegram Member Exclusive (Private)
          </button>
        </div>

        <form onSubmit={handleCreatePromo}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '18px', marginBottom: '18px' }}>
            {/* Code */}
            <div>
              <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase', marginBottom: '6px' }}>
                Promo Code String *
              </label>
              <input
                type="text"
                value={code}
                onChange={e => setCode(e.target.value.toUpperCase().replace(/\s+/g, ''))}
                placeholder="e.g. VIP50, WELCOMEFREE"
                required
                style={{
                  width: '100%',
                  padding: '11px 14px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(255, 255, 255, 0.05)',
                  border: '1px solid rgba(255, 255, 255, 0.15)',
                  color: '#FFFFFF',
                  fontSize: '14px',
                  fontWeight: 700,
                  letterSpacing: '0.04em',
                  boxSizing: 'border-box'
                }}
              />
            </div>

            {/* Visibility Toggle (Requirement 2) */}
            <div>
              <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase', marginBottom: '6px' }}>
                Visibility (Hub vs Direct Only)
              </label>
              <div style={{ display: 'flex', gap: '6px' }}>
                <button
                  type="button"
                  onClick={() => setVisibility('PUBLIC')}
                  style={{
                    flex: 1,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px',
                    padding: '10px',
                    borderRadius: '8px',
                    backgroundColor: visibility === 'PUBLIC' ? 'rgba(16, 185, 129, 0.2)' : 'rgba(255, 255, 255, 0.04)',
                    border: visibility === 'PUBLIC' ? '1.5px solid #10B981' : '1px solid rgba(255, 255, 255, 0.1)',
                    color: visibility === 'PUBLIC' ? '#34D399' : '#9CA3AF',
                    fontSize: '12.5px',
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  <Globe size={14} />
                  <span>PUBLIC</span>
                </button>

                <button
                  type="button"
                  onClick={() => setVisibility('PRIVATE')}
                  style={{
                    flex: 1,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px',
                    padding: '10px',
                    borderRadius: '8px',
                    backgroundColor: visibility === 'PRIVATE' ? 'rgba(167, 139, 250, 0.2)' : 'rgba(255, 255, 255, 0.04)',
                    border: visibility === 'PRIVATE' ? '1.5px solid #A78BFA' : '1px solid rgba(255, 255, 255, 0.1)',
                    color: visibility === 'PRIVATE' ? '#C4B5FD' : '#9CA3AF',
                    fontSize: '12.5px',
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  <Lock size={14} />
                  <span>PRIVATE</span>
                </button>
              </div>
              <div style={{ fontSize: '11px', color: '#6B7280', marginTop: '4px' }}>
                {visibility === 'PUBLIC' ? 'Visible in User Bonus Hub list' : 'Hidden from Hub list (manual code entry only)'}
              </div>
            </div>

            {/* Benefit Mode: Discount (%) Toggle (Requirement 3) */}
            <div>
              <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase', marginBottom: '6px' }}>
                Perk Mode / Benefit
              </label>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minHeight: '42px' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', userSelect: 'none' }}>
                  <input
                    type="checkbox"
                    checked={discountEnabled}
                    onChange={e => setDiscountEnabled(e.target.checked)}
                    style={{ width: '18px', height: '18px', accentColor: 'var(--brand-gold, #F5C518)', cursor: 'pointer' }}
                  />
                  <span style={{ fontSize: '13px', fontWeight: 700, color: discountEnabled ? 'var(--brand-gold, #F5C518)' : '#D1D5DB' }}>
                    Enable Discount (%)
                  </span>
                </label>

                {discountEnabled ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <input
                      type="number"
                      min="1"
                      max="100"
                      value={discountPercent}
                      onChange={e => setDiscountPercent(e.target.value)}
                      style={{
                        width: '70px',
                        padding: '8px 10px',
                        borderRadius: '6px',
                        backgroundColor: 'rgba(255, 255, 255, 0.08)',
                        border: '1px solid var(--brand-gold, #F5C518)',
                        color: '#FFFFFF',
                        fontSize: '13.5px',
                        fontWeight: 800,
                        textAlign: 'center'
                      }}
                    />
                    <span style={{ fontSize: '13px', fontWeight: 800, color: 'var(--brand-gold, #F5C518)' }}>%</span>
                  </div>
                ) : (
                  <span style={{ fontSize: '11.5px', color: '#10B981', fontWeight: 600 }}>
                    (100% Free Title Pass)
                  </span>
                )}
              </div>
            </div>

            {/* Claim Limit (Requirement 4) */}
            <div>
              <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase', marginBottom: '6px' }}>
                Usage / Claim Limit (Max Claims)
              </label>
              <input
                type="number"
                min="1"
                value={maxUses}
                onChange={e => setMaxUses(e.target.value)}
                placeholder="Unlimited (e.g. 50, 100)"
                style={{
                  width: '100%',
                  padding: '11px 14px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(255, 255, 255, 0.05)',
                  border: '1px solid rgba(255, 255, 255, 0.15)',
                  color: '#FFFFFF',
                  fontSize: '13px',
                  boxSizing: 'border-box'
                }}
              />
              <div style={{ fontSize: '11px', color: '#6B7280', marginTop: '4px' }}>
                Leave empty or blank for unlimited claims
              </div>
            </div>
          </div>

          {/* Validity Duration Modes (Requirement 5) */}
          <div style={{ marginBottom: '18px' }}>
            <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase', marginBottom: '8px' }}>
              Validity Duration (Flexible Options)
            </label>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '12px' }}>
              <button
                type="button"
                onClick={() => setValidityMode('lifetime')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '8px 14px',
                  borderRadius: '8px',
                  backgroundColor: validityMode === 'lifetime' ? 'rgba(245, 197, 24, 0.2)' : 'rgba(255, 255, 255, 0.05)',
                  border: validityMode === 'lifetime' ? '1.5px solid var(--brand-gold, #F5C518)' : '1px solid rgba(255, 255, 255, 0.1)',
                  color: validityMode === 'lifetime' ? 'var(--brand-gold, #F5C518)' : '#D1D5DB',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                <InfinityIcon size={14} />
                <span>Lifetime (Never Expires)</span>
              </button>

              <button
                type="button"
                onClick={() => { setValidityMode('preset'); setPresetDuration('30'); }}
                style={{
                  padding: '8px 14px',
                  borderRadius: '8px',
                  backgroundColor: validityMode === 'preset' && presetDuration === '30' ? 'rgba(245, 197, 24, 0.2)' : 'rgba(255, 255, 255, 0.05)',
                  border: validityMode === 'preset' && presetDuration === '30' ? '1.5px solid var(--brand-gold, #F5C518)' : '1px solid rgba(255, 255, 255, 0.1)',
                  color: validityMode === 'preset' && presetDuration === '30' ? 'var(--brand-gold, #F5C518)' : '#D1D5DB',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                1 Month (30 Days)
              </button>

              <button
                type="button"
                onClick={() => { setValidityMode('preset'); setPresetDuration('90'); }}
                style={{
                  padding: '8px 14px',
                  borderRadius: '8px',
                  backgroundColor: validityMode === 'preset' && presetDuration === '90' ? 'rgba(245, 197, 24, 0.2)' : 'rgba(255, 255, 255, 0.05)',
                  border: validityMode === 'preset' && presetDuration === '90' ? '1.5px solid var(--brand-gold, #F5C518)' : '1px solid rgba(255, 255, 255, 0.1)',
                  color: validityMode === 'preset' && presetDuration === '90' ? 'var(--brand-gold, #F5C518)' : '#D1D5DB',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                3 Months (90 Days)
              </button>

              <button
                type="button"
                onClick={() => { setValidityMode('preset'); setPresetDuration('180'); }}
                style={{
                  padding: '8px 14px',
                  borderRadius: '8px',
                  backgroundColor: validityMode === 'preset' && presetDuration === '180' ? 'rgba(245, 197, 24, 0.2)' : 'rgba(255, 255, 255, 0.05)',
                  border: validityMode === 'preset' && presetDuration === '180' ? '1.5px solid var(--brand-gold, #F5C518)' : '1px solid rgba(255, 255, 255, 0.1)',
                  color: validityMode === 'preset' && presetDuration === '180' ? 'var(--brand-gold, #F5C518)' : '#D1D5DB',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                6 Months (180 Days)
              </button>

              <button
                type="button"
                onClick={() => setValidityMode('custom_days')}
                style={{
                  padding: '8px 14px',
                  borderRadius: '8px',
                  backgroundColor: validityMode === 'custom_days' ? 'rgba(245, 197, 24, 0.2)' : 'rgba(255, 255, 255, 0.05)',
                  border: validityMode === 'custom_days' ? '1.5px solid var(--brand-gold, #F5C518)' : '1px solid rgba(255, 255, 255, 0.1)',
                  color: validityMode === 'custom_days' ? 'var(--brand-gold, #F5C518)' : '#D1D5DB',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                Custom Days
              </button>

              <button
                type="button"
                onClick={() => setValidityMode('exact_date')}
                style={{
                  padding: '8px 14px',
                  borderRadius: '8px',
                  backgroundColor: validityMode === 'exact_date' ? 'rgba(245, 197, 24, 0.2)' : 'rgba(255, 255, 255, 0.05)',
                  border: validityMode === 'exact_date' ? '1.5px solid var(--brand-gold, #F5C518)' : '1px solid rgba(255, 255, 255, 0.1)',
                  color: validityMode === 'exact_date' ? 'var(--brand-gold, #F5C518)' : '#D1D5DB',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                Exact Date / Time
              </button>
            </div>

            {validityMode === 'custom_days' && (
              <div style={{ maxWidth: '240px' }}>
                <label style={{ display: 'block', fontSize: '11px', color: '#9CA3AF', marginBottom: '4px' }}>
                  Number of Days
                </label>
                <input
                  type="number"
                  min="1"
                  value={customDays}
                  onChange={e => setCustomDays(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: '8px',
                    backgroundColor: 'rgba(255, 255, 255, 0.05)',
                    border: '1px solid rgba(255, 255, 255, 0.15)',
                    color: '#FFFFFF',
                    fontSize: '13px'
                  }}
                />
              </div>
            )}

            {validityMode === 'exact_date' && (
              <div style={{ maxWidth: '300px' }}>
                <label style={{ display: 'block', fontSize: '11px', color: '#9CA3AF', marginBottom: '4px' }}>
                  Select Expiry Date &amp; Time
                </label>
                <input
                  type="datetime-local"
                  value={customExpiry}
                  onChange={e => setCustomExpiry(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: '8px',
                    backgroundColor: 'rgba(255, 255, 255, 0.05)',
                    border: '1px solid rgba(255, 255, 255, 0.15)',
                    color: '#FFFFFF',
                    fontSize: '13px'
                  }}
                />
              </div>
            )}
          </div>

          {/* Campaign Targeting & Active Days */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: '16px',
              marginBottom: '20px',
              padding: '16px',
              borderRadius: '12px',
              backgroundColor: 'rgba(0, 0, 0, 0.3)',
              border: '1px solid rgba(255, 255, 255, 0.1)',
            }}
          >
            <div>
              <label style={adminLabelStyle}>Campaign Category</label>
              <select
                value={campaignType}
                onChange={e => setCampaignType(e.target.value as any)}
                style={adminSelectStyle}
              >
                <option value="general" style={adminOptionStyle}>General Promo</option>
                <option value="weekend" style={adminOptionStyle}>Weekend Offer</option>
                <option value="festival" style={adminOptionStyle}>Festival Special</option>
                <option value="telegram" style={adminOptionStyle}>Telegram Exclusive</option>
              </select>
            </div>
            <div>
              <label style={adminLabelStyle}>Applies To Plan Category</label>
              <select
                value={minPlanCategory}
                onChange={e => setMinPlanCategory(e.target.value as any)}
                style={adminSelectStyle}
              >
                <option value="all" style={adminOptionStyle}>All Checkout Plans</option>
                <option value="single_title" style={adminOptionStyle}>Single Movie / Series Only</option>
                <option value="watch_pass" style={adminOptionStyle}>Watch Passes Only</option>
                <option value="vip" style={adminOptionStyle}>VIP Plans Only</option>
              </select>
            </div>
            <div>
              <label style={adminLabelStyle}>Custom Pill Badge (Optional)</label>
              <input
                type="text"
                value={badgeLabel}
                onChange={e => setBadgeLabel(e.target.value)}
                placeholder="e.g. DIWALI SALE, SAT-SUN ONLY"
                style={adminInputStyle}
              />
            </div>

            <div style={{ gridColumn: '1 / -1' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '8px',
                  marginBottom: '8px',
                }}
              >
                <label style={{ fontSize: '11px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase' }}>
                  Active Days (IST — leave unchecked for All Days)
                </label>
                <div style={{ display: 'flex', gap: '12px' }}>
                  <button
                    type="button"
                    onClick={() => setActiveDays(['Sat', 'Sun'])}
                    style={{
                      fontSize: '11px',
                      fontWeight: 700,
                      color: '#FDE047',
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      textDecoration: 'underline',
                    }}
                  >
                    Select Sat + Sun
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveDays([])}
                    style={{
                      fontSize: '11px',
                      fontWeight: 600,
                      color: '#9CA3AF',
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      textDecoration: 'underline',
                    }}
                  >
                    Clear (All Days)
                  </button>
                </div>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {WEEKDAY_PILLS.map((day) => {
                  const selected = activeDays.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      onClick={() =>
                        setActiveDays(prev =>
                          prev.includes(day) ? prev.filter(d => d !== day) : [...prev, day]
                        )
                      }
                      style={{
                        padding: '5px 12px',
                        borderRadius: '8px',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        backgroundColor: selected ? '#F5C518' : 'rgba(255, 255, 255, 0.05)',
                        color: selected ? '#0E0E12' : '#D1D5DB',
                        border: selected ? '1px solid #FDE047' : '1px solid rgba(255, 255, 255, 0.12)',
                      }}
                    >
                      {day}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Description */}
          <div style={{ marginBottom: '20px' }}>
            <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase', marginBottom: '6px' }}>
              Description / Campaign Note
            </label>
            <input
              type="text"
              value={description}
              onChange={e => setDescription(e.target.value)}
              placeholder="e.g. Welcome promo: Unlock any 1 movie or series completely free for 30 days!"
              style={{
                width: '100%',
                padding: '11px 14px',
                borderRadius: '8px',
                backgroundColor: 'rgba(255, 255, 255, 0.05)',
                border: '1px solid rgba(255, 255, 255, 0.15)',
                color: '#FFFFFF',
                fontSize: '13px',
                boxSizing: 'border-box'
              }}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button
              type="submit"
              disabled={creating}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                padding: '12px 24px',
                borderRadius: '8px',
                backgroundColor: 'var(--brand-gold, #F5C518)',
                color: '#0A0A0F',
                fontSize: '14px',
                fontWeight: 800,
                border: 'none',
                cursor: creating ? 'not-allowed' : 'pointer',
                boxShadow: '0 4px 14px rgba(245, 197, 24, 0.3)'
              }}
            >
              {creating ? <Loader2 size={16} className="spin" /> : <Plus size={16} />}
              <span>{creating ? 'Creating Promo...' : 'Create Promo Code'}</span>
            </button>
          </div>
        </form>
      </div>

      {/* Promo Codes Table */}
      <div
        style={{
          backgroundColor: 'var(--bg-surface, #12121A)',
          borderRadius: '16px',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          overflow: 'hidden'
        }}
      >
        <div
          style={{
            padding: '20px 24px',
            borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px'
          }}
        >
          <div>
            <h2 style={{ fontSize: '17px', fontWeight: 800, color: '#FFFFFF', margin: 0 }}>
              Created Promo Codes ({promos.length})
            </h2>
            <p style={{ fontSize: '12.5px', color: '#9CA3AF', margin: '4px 0 0' }}>
              Manage active and live coupons. Filter by campaign type or click &quot;Edit&quot; to update rules in real time.
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px', marginTop: '12px' }}>
              {(['ALL', 'weekend', 'festival', 'telegram', 'general'] as const).map(tab => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setCampaignFilter(tab)}
                  style={{
                    padding: '6px 12px',
                    borderRadius: '8px',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    backgroundColor: campaignFilter === tab ? '#F5C518' : 'rgba(255, 255, 255, 0.05)',
                    color: campaignFilter === tab ? '#0E0E12' : '#D1D5DB',
                    border: campaignFilter === tab ? '1px solid #FDE047' : '1px solid rgba(255, 255, 255, 0.12)',
                  }}
                >
                  {tab === 'ALL' ? 'All Offers' : CAMPAIGN_LABELS[tab]}
                </button>
              ))}
            </div>
          </div>

          <button
            onClick={fetchPromos}
            disabled={loading}
            title="Refresh list"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 14px',
              borderRadius: '8px',
              backgroundColor: 'rgba(255, 255, 255, 0.05)',
              border: '1px solid rgba(255, 255, 255, 0.1)',
              color: '#D1D5DB',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer'
            }}
          >
            <RotateCcw size={14} className={loading ? 'spin' : ''} />
            <span>Refresh</span>
          </button>
        </div>

        {loading && promos.length === 0 ? (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '60px 0', gap: '10px', color: '#9CA3AF' }}>
            <Loader2 size={24} className="spin" color="var(--brand-gold, #F5C518)" />
            <span>Loading promo codes...</span>
          </div>
        ) : promos.length === 0 ? (
          <div style={{ padding: '60px 20px', textAlign: 'center', color: '#9CA3AF' }}>
            <AlertCircle size={32} style={{ margin: '0 auto 12px', opacity: 0.5 }} />
            <div style={{ fontSize: '15px', fontWeight: 700, color: '#FFFFFF' }}>No promo codes created yet</div>
            <p style={{ fontSize: '13px', margin: '4px 0 0' }}>
              Use the form above to generate your first promo code.
            </p>
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
              <thead>
                <tr style={{ backgroundColor: 'rgba(255, 255, 255, 0.02)', borderBottom: '1px solid rgba(255, 255, 255, 0.06)' }}>
                  <th style={{ padding: '14px 20px', fontSize: '11px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase' }}>Promo Code</th>
                  <th style={{ padding: '14px 20px', fontSize: '11px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase' }}>Perk / Benefit</th>
                  <th style={{ padding: '14px 20px', fontSize: '11px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase' }}>Visibility</th>
                  <th style={{ padding: '14px 20px', fontSize: '11px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase' }}>Usage / Cap</th>
                  <th style={{ padding: '14px 20px', fontSize: '11px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase' }}>Validity</th>
                  <th style={{ padding: '14px 20px', fontSize: '11px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase' }}>Status</th>
                  <th style={{ padding: '14px 20px', fontSize: '11px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase', textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {promos
                  .filter(item => campaignFilter === 'ALL' || (item.campaign_type || 'general') === campaignFilter)
                  .map(item => {
                  const isCapReached = item.max_uses !== null && item.max_uses !== undefined && item.times_used >= item.max_uses;

                  return (
                    <tr
                      key={item.id}
                      style={{
                        borderBottom: '1px solid rgba(255, 255, 255, 0.05)',
                        transition: 'background-color 0.15s ease'
                      }}
                    >
                      {/* Code */}
                      <td style={{ padding: '16px 20px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span
                            style={{
                              fontSize: '14px',
                              fontWeight: 800,
                              letterSpacing: '0.06em',
                              padding: '4px 10px',
                              borderRadius: '6px',
                              backgroundColor: 'rgba(245, 197, 24, 0.15)',
                              color: 'var(--brand-gold, #F5C518)',
                              border: '1px solid rgba(245, 197, 24, 0.3)'
                            }}
                          >
                            {item.code}
                          </span>
                          <button
                            onClick={() => copyCode(item.code, item.id)}
                            title="Copy promo code"
                            style={{
                              background: 'none',
                              border: 'none',
                              color: copiedId === item.id ? '#10B981' : '#9CA3AF',
                              cursor: 'pointer',
                              padding: '4px'
                            }}
                          >
                            {copiedId === item.id ? <Check size={14} /> : <Copy size={14} />}
                          </button>
                        </div>
                      </td>

                      {/* Perk / Description */}
                      <td style={{ padding: '16px 20px', maxWidth: '240px' }}>
                        {item.discount_enabled ? (
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '3px 8px', borderRadius: '6px', backgroundColor: 'rgba(16, 185, 129, 0.15)', color: '#34D399', fontSize: '11px', fontWeight: 800, marginBottom: '4px' }}>
                            <Percent size={12} />
                            <span>{item.discount_percent}% DISCOUNT</span>
                          </div>
                        ) : (
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '3px 8px', borderRadius: '6px', backgroundColor: 'rgba(245, 197, 24, 0.15)', color: 'var(--brand-gold, #F5C518)', fontSize: '11px', fontWeight: 800, marginBottom: '4px' }}>
                            <Film size={12} />
                            <span>100% FREE PASS</span>
                          </div>
                        )}
                        <div style={{ fontSize: '12px', color: '#D1D5DB', lineHeight: 1.4 }}>
                          {item.description || (item.discount_enabled ? `${item.discount_percent}% off checkout` : 'Free title access')}
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '6px' }}>
                          <span style={adminBadgeStyle('neutral')}>
                            {CAMPAIGN_LABELS[(item.campaign_type as 'general' | 'weekend' | 'festival' | 'telegram') || 'general'] || 'General'}
                          </span>
                          {item.badge_label && (
                            <span style={adminBadgeStyle('amber')}>
                              {item.badge_label}
                            </span>
                          )}
                          {Array.isArray(item.active_days) && item.active_days.length > 0 && (
                            <span style={adminBadgeStyle('purple')}>
                              {item.active_days.join(', ')}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Visibility (Requirement 2) */}
                      <td style={{ padding: '16px 20px' }}>
                        {item.visibility === 'PRIVATE' ? (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              fontSize: '11px',
                              fontWeight: 800,
                              padding: '3px 8px',
                              borderRadius: '6px',
                              backgroundColor: 'rgba(167, 139, 250, 0.15)',
                              color: '#C4B5FD',
                              border: '1px solid rgba(167, 139, 250, 0.3)'
                            }}
                            title="Hidden from Bonus Hub public list. Users must enter direct code."
                          >
                            <Lock size={12} />
                            PRIVATE
                          </span>
                        ) : (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              fontSize: '11px',
                              fontWeight: 800,
                              padding: '3px 8px',
                              borderRadius: '6px',
                              backgroundColor: 'rgba(16, 185, 129, 0.15)',
                              color: '#34D399',
                              border: '1px solid rgba(16, 185, 129, 0.3)'
                            }}
                            title="Visible in User Bonus Hub list"
                          >
                            <Globe size={12} />
                            PUBLIC
                          </span>
                        )}
                      </td>

                      {/* Usage / Cap (Requirement 4) */}
                      <td style={{ padding: '16px 20px' }}>
                        <div style={{ fontSize: '14px', fontWeight: 800, color: '#FFFFFF' }}>
                          {item.times_used}
                          <span style={{ fontSize: '12px', fontWeight: 500, color: '#9CA3AF' }}>
                            {item.max_uses ? ` / ${item.max_uses} limit` : ' (Unlimited)'}
                          </span>
                        </div>
                        {isCapReached && (
                          <div style={{ fontSize: '10.5px', fontWeight: 800, color: '#F87171', marginTop: '2px' }}>
                            CAP REACHED
                          </div>
                        )}
                      </td>

                      {/* Validity (Requirement 5) */}
                      <td style={{ padding: '16px 20px' }}>
                        {item.is_lifetime ? (
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '12px', fontWeight: 700, color: 'var(--brand-gold, #F5C518)' }}>
                            <InfinityIcon size={14} />
                            <span>Lifetime (Never Expires)</span>
                          </div>
                        ) : (
                          <>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12.5px', color: '#D1D5DB' }}>
                              <Clock size={13} color="#9CA3AF" />
                              <span>
                                {item.expires_at ? new Date(item.expires_at).toLocaleDateString() : `${Math.round(item.validity_hours / 24)} Days`}
                              </span>
                            </div>
                            {item.time_remaining_hours !== undefined && !item.is_expired && (
                              <div style={{ fontSize: '11px', color: '#F5C518', marginTop: '2px' }}>
                                {item.time_remaining_hours}h remaining
                              </div>
                            )}
                          </>
                        )}
                      </td>

                      {/* Status */}
                      <td style={{ padding: '16px 20px' }}>
                        {item.is_expired ? (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              fontSize: '11px',
                              fontWeight: 800,
                              padding: '3px 8px',
                              borderRadius: '6px',
                              backgroundColor: 'rgba(239, 68, 68, 0.15)',
                              color: '#F87171',
                              border: '1px solid rgba(239, 68, 68, 0.3)'
                            }}
                          >
                            <XCircle size={12} />
                            EXPIRED
                          </span>
                        ) : item.status === 'ACTIVE' ? (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              fontSize: '11px',
                              fontWeight: 800,
                              padding: '3px 8px',
                              borderRadius: '6px',
                              backgroundColor: 'rgba(16, 185, 129, 0.15)',
                              color: '#34D399',
                              border: '1px solid rgba(16, 185, 129, 0.3)'
                            }}
                          >
                            <CheckCircle2 size={12} />
                            ACTIVE
                          </span>
                        ) : (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              fontSize: '11px',
                              fontWeight: 800,
                              padding: '3px 8px',
                              borderRadius: '6px',
                              backgroundColor: 'rgba(255, 255, 255, 0.08)',
                              color: '#9CA3AF',
                              border: '1px solid rgba(255, 255, 255, 0.15)'
                            }}
                          >
                            DISABLED
                          </span>
                        )}
                      </td>

                      {/* Actions: Edit (Requirement 1), Status, Delete */}
                      <td style={{ padding: '16px 20px', textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          {/* EDIT BUTTON */}
                          <button
                            onClick={() => handleOpenEdit(item)}
                            title="Edit promo properties (even if active)"
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              padding: '6px 10px',
                              borderRadius: '6px',
                              backgroundColor: 'rgba(245, 197, 24, 0.12)',
                              border: '1px solid rgba(245, 197, 24, 0.3)',
                              color: 'var(--brand-gold, #F5C518)',
                              fontSize: '11.5px',
                              fontWeight: 700,
                              cursor: 'pointer'
                            }}
                          >
                            <Edit2 size={12} />
                            <span>Edit</span>
                          </button>

                          {/* Toggle Status */}
                          <button
                            onClick={() => handleToggleStatus(item)}
                            style={{
                              padding: '6px 10px',
                              borderRadius: '6px',
                              backgroundColor: item.status === 'ACTIVE' ? 'rgba(239, 68, 68, 0.12)' : 'rgba(16, 185, 129, 0.15)',
                              border: item.status === 'ACTIVE' ? '1px solid rgba(239, 68, 68, 0.3)' : '1px solid rgba(16, 185, 129, 0.3)',
                              color: item.status === 'ACTIVE' ? '#F87171' : '#34D399',
                              fontSize: '11.5px',
                              fontWeight: 700,
                              cursor: 'pointer'
                            }}
                          >
                            {item.status === 'ACTIVE' ? 'Disable' : 'Enable'}
                          </button>

                          {/* Delete */}
                          <button
                            onClick={() => handleDeletePromo(item.id, item.code)}
                            title="Delete promo code"
                            style={{
                              padding: '6px 8px',
                              borderRadius: '6px',
                              backgroundColor: 'rgba(255, 255, 255, 0.05)',
                              border: '1px solid rgba(255, 255, 255, 0.1)',
                              color: '#9CA3AF',
                              cursor: 'pointer'
                            }}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* REQUIREMENT 4: USED PROMOS / REDEMPTIONS AUDIT SECTION */}
      <div
        style={{
          marginTop: '36px',
          backgroundColor: 'var(--bg-surface, #12121A)',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          borderRadius: '16px',
          overflow: 'hidden'
        }}
      >
        {/* Audit Header */}
        <div
          style={{
            padding: '20px 24px',
            borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '14px'
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <History size={20} color="var(--brand-gold, #F5C518)" />
              <h2 style={{ fontSize: '17px', fontWeight: 800, color: '#FFFFFF', margin: 0 }}>
                Used Promos / Redemptions History ({redemptions.length})
              </h2>
            </div>
            <p style={{ fontSize: '12.5px', color: '#9CA3AF', margin: '4px 0 0' }}>
              Full audit log of users who applied and redeemed promo codes across VIP Plans, Watch Passes, and Single Titles.
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            {/* Search */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                backgroundColor: 'rgba(255, 255, 255, 0.04)',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                borderRadius: '8px',
                padding: '0 10px',
                width: '240px'
              }}
            >
              <Search size={14} color="#9CA3AF" />
              <input
                type="text"
                placeholder="Search user, code, or ID..."
                value={redemptionSearch}
                onChange={e => setRedemptionSearch(e.target.value)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  outline: 'none',
                  padding: '7px 8px',
                  fontSize: '12.5px',
                  color: '#FFFFFF',
                  width: '100%'
                }}
              />
            </div>

            <button
              onClick={fetchRedemptions}
              disabled={redemptionsLoading}
              title="Refresh redemptions"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '7px 12px',
                borderRadius: '8px',
                backgroundColor: 'rgba(255, 255, 255, 0.05)',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                color: '#D1D5DB',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer'
              }}
            >
              <RotateCcw size={13} className={redemptionsLoading ? 'spin' : ''} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {redemptionsLoading && redemptions.length === 0 ? (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '60px 0', gap: '10px', color: '#9CA3AF' }}>
            <Loader2 size={24} className="spin" color="var(--brand-gold, #F5C518)" />
            <span>Loading redemptions audit log...</span>
          </div>
        ) : redemptions.length === 0 ? (
          <div style={{ padding: '60px 20px', textAlign: 'center', color: '#9CA3AF' }}>
            <History size={32} style={{ margin: '0 auto 12px', opacity: 0.5 }} />
            <div style={{ fontSize: '15px', fontWeight: 700, color: '#FFFFFF' }}>No promo redemptions recorded yet</div>
            <p style={{ fontSize: '13px', margin: '4px 0 0' }}>
              When users redeem promo codes or get approved with coupons, audit logs will display here.
            </p>
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
              <thead>
                <tr style={{ backgroundColor: 'rgba(255, 255, 255, 0.02)', borderBottom: '1px solid rgba(255, 255, 255, 0.06)' }}>
                  <th style={{ padding: '12px 18px', fontSize: '11px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase' }}>User Name / ID</th>
                  <th style={{ padding: '12px 18px', fontSize: '11px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase' }}>User Email / Phone</th>
                  <th style={{ padding: '12px 18px', fontSize: '11px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase' }}>Promo Code</th>
                  <th style={{ padding: '12px 18px', fontSize: '11px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase' }}>Item Purchased</th>
                  <th style={{ padding: '12px 18px', fontSize: '11px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase' }}>Discount %</th>
                  <th style={{ padding: '12px 18px', fontSize: '11px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase' }}>Amount Paid</th>
                  <th style={{ padding: '12px 18px', fontSize: '11px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase' }}>Redeemed At</th>
                  <th style={{ padding: '12px 18px', fontSize: '11px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase' }}>Status</th>
                </tr>
              </thead>
              <tbody>
                {redemptions
                  .filter(r => {
                    if (!redemptionSearch.trim()) return true;
                    const q = redemptionSearch.toLowerCase().trim();
                    return (
                      (r.promo_code && r.promo_code.toLowerCase().includes(q)) ||
                      (r.user_name && r.user_name.toLowerCase().includes(q)) ||
                      (r.user_email && r.user_email.toLowerCase().includes(q)) ||
                      (r.user_phone && r.user_phone.toLowerCase().includes(q)) ||
                      (r.user_id && r.user_id.toLowerCase().includes(q)) ||
                      (r.item_title && r.item_title.toLowerCase().includes(q)) ||
                      (r.item_type && r.item_type.toLowerCase().includes(q))
                    );
                  })
                  .map(r => {
                    const isVip = r.item_type === 'SUBSCRIPTION';
                    const isPass = r.item_type === 'WATCH_PASS';
                    const itemTypeLabel = isVip ? 'VIP PLAN' : isPass ? 'WATCH PASS' : 'MOVIE / SERIES';
                    const badgeColor = isVip ? '#C084FC' : isPass ? '#38BDF8' : 'var(--brand-gold, #F5C518)';
                    const badgeBg = isVip ? 'rgba(192, 132, 252, 0.15)' : isPass ? 'rgba(56, 189, 248, 0.15)' : 'rgba(245, 197, 24, 0.15)';
                    const badgeBorder = isVip ? 'rgba(192, 132, 252, 0.35)' : isPass ? 'rgba(56, 189, 248, 0.35)' : 'rgba(245, 197, 24, 0.35)';

                    return (
                      <tr
                        key={r.id}
                        style={{
                          borderBottom: '1px solid rgba(255, 255, 255, 0.04)',
                          transition: 'background-color 0.15s ease'
                        }}
                      >
                        {/* User Name & ID */}
                        <td style={{ padding: '14px 18px' }}>
                          <div style={{ fontWeight: 700, color: '#FFFFFF', fontSize: '13px' }}>
                            {r.user_name || 'Anonymous User'}
                          </div>
                          <div style={{ fontFamily: 'monospace', fontSize: '11px', color: '#6B7280', marginTop: '2px' }}>
                            {r.user_id}
                          </div>
                        </td>

                        {/* User Email / Phone */}
                        <td style={{ padding: '14px 18px' }}>
                          <div style={{ fontSize: '12.5px', color: '#D1D5DB' }}>
                            {r.user_email || '—'}
                          </div>
                          {r.user_phone && (
                            <div style={{ fontSize: '11px', color: '#9CA3AF', marginTop: '2px' }}>
                              {r.user_phone}
                            </div>
                          )}
                        </td>

                        {/* Promo Code */}
                        <td style={{ padding: '14px 18px' }}>
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              fontSize: '12px',
                              fontWeight: 900,
                              letterSpacing: '0.04em',
                              padding: '3px 8px',
                              borderRadius: '6px',
                              backgroundColor: 'rgba(245, 197, 24, 0.15)',
                              color: 'var(--brand-gold, #F5C518)',
                              border: '1px solid rgba(245, 197, 24, 0.35)'
                            }}
                          >
                            <Tag size={11} />
                            {r.promo_code}
                          </span>
                        </td>

                        {/* Item Purchased */}
                        <td style={{ padding: '14px 18px' }}>
                          <span
                            style={{
                              display: 'inline-block',
                              fontSize: '9.5px',
                              fontWeight: 800,
                              padding: '2px 6px',
                              borderRadius: '4px',
                              backgroundColor: badgeBg,
                              color: badgeColor,
                              border: `1px solid ${badgeBorder}`,
                              marginBottom: '3px'
                            }}
                          >
                            {itemTypeLabel}
                          </span>
                          <div style={{ fontSize: '12px', fontWeight: 600, color: '#FFFFFF' }}>
                            {r.item_title || r.content_title || 'Content'}
                          </div>
                        </td>

                        {/* Discount % */}
                        <td style={{ padding: '14px 18px' }}>
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              fontSize: '11.5px',
                              fontWeight: 800,
                              padding: '2px 7px',
                              borderRadius: '4px',
                              backgroundColor: 'rgba(16, 185, 129, 0.15)',
                              color: '#34D399',
                              border: '1px solid rgba(16, 185, 129, 0.3)'
                            }}
                          >
                            {r.discount_percent ?? 100}%
                          </span>
                        </td>

                        {/* Amount Paid */}
                        <td style={{ padding: '14px 18px' }}>
                          <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
                            <span style={{ fontSize: '14px', fontWeight: 900, color: 'var(--brand-gold, #F5C518)' }}>
                              ₹{r.amount_paid ?? 0}
                            </span>
                            {r.original_price && r.original_price > (r.amount_paid ?? 0) ? (
                              <span style={{ fontSize: '11px', color: '#6B7280', textDecoration: 'line-through' }}>
                                ₹{r.original_price}
                              </span>
                            ) : null}
                          </div>
                        </td>

                        {/* Timestamp */}
                        <td style={{ padding: '14px 18px', fontSize: '12px', color: '#9CA3AF' }}>
                          {new Date(r.created_at || r.redeemed_at).toLocaleString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                            hour12: true
                          })}
                        </td>

                        {/* Status */}
                        <td style={{ padding: '14px 18px' }}>
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              fontSize: '10.5px',
                              fontWeight: 800,
                              padding: '3px 8px',
                              borderRadius: '6px',
                              backgroundColor: 'rgba(16, 185, 129, 0.15)',
                              color: '#34D399',
                              border: '1px solid rgba(16, 185, 129, 0.3)'
                            }}
                          >
                            <CheckCircle2 size={11} />
                            {r.status || 'APPROVED'}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* EDIT PROMO MODAL (Requirement 1) */}
      {editingPromo && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1000,
            backgroundColor: 'rgba(0, 0, 0, 0.85)',
            backdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px'
          }}
          onClick={() => setEditingPromo(null)}
        >
          <div
            style={{
              backgroundColor: '#161622',
              border: '1px solid rgba(245, 197, 24, 0.3)',
              borderRadius: '18px',
              maxWidth: '620px',
              width: '100%',
              maxHeight: '90vh',
              overflowY: 'auto',
              padding: '26px',
              boxShadow: '0 20px 50px rgba(0, 0, 0, 0.6)'
            }}
            onClick={e => e.stopPropagation()}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '18px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Edit2 size={18} color="var(--brand-gold, #F5C518)" />
                <h3 style={{ fontSize: '18px', fontWeight: 800, color: '#FFFFFF', margin: 0 }}>
                  Edit Promo Code: <span style={{ color: 'var(--brand-gold, #F5C518)' }}>{editingPromo.code}</span>
                </h3>
              </div>
              <button
                onClick={() => setEditingPromo(null)}
                style={{ background: 'none', border: 'none', color: '#9CA3AF', cursor: 'pointer' }}
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleUpdatePromo}>
              {/* Code */}
              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase', marginBottom: '6px' }}>
                  Promo Code String *
                </label>
                <input
                  type="text"
                  value={editCode}
                  onChange={e => setEditCode(e.target.value.toUpperCase().replace(/\s+/g, ''))}
                  required
                  style={{
                    width: '100%',
                    padding: '11px 14px',
                    borderRadius: '8px',
                    backgroundColor: 'rgba(255, 255, 255, 0.05)',
                    border: '1px solid rgba(255, 255, 255, 0.15)',
                    color: '#FFFFFF',
                    fontSize: '14px',
                    fontWeight: 700,
                    boxSizing: 'border-box'
                  }}
                />
              </div>

              {/* Visibility (Requirement 2) */}
              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase', marginBottom: '6px' }}>
                  Visibility (Hub vs Direct Code Only)
                </label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setEditVisibility('PUBLIC')}
                    style={{
                      flex: 1,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                      padding: '10px',
                      borderRadius: '8px',
                      backgroundColor: editVisibility === 'PUBLIC' ? 'rgba(16, 185, 129, 0.2)' : 'rgba(255, 255, 255, 0.04)',
                      border: editVisibility === 'PUBLIC' ? '1.5px solid #10B981' : '1px solid rgba(255, 255, 255, 0.1)',
                      color: editVisibility === 'PUBLIC' ? '#34D399' : '#9CA3AF',
                      fontSize: '12.5px',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    <Globe size={14} />
                    <span>PUBLIC (Shown in Bonus Hub)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setEditVisibility('PRIVATE')}
                    style={{
                      flex: 1,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                      padding: '10px',
                      borderRadius: '8px',
                      backgroundColor: editVisibility === 'PRIVATE' ? 'rgba(167, 139, 250, 0.2)' : 'rgba(255, 255, 255, 0.04)',
                      border: editVisibility === 'PRIVATE' ? '1.5px solid #A78BFA' : '1px solid rgba(255, 255, 255, 0.1)',
                      color: editVisibility === 'PRIVATE' ? '#C4B5FD' : '#9CA3AF',
                      fontSize: '12.5px',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    <Lock size={14} />
                    <span>PRIVATE (Hidden from Hub)</span>
                  </button>
                </div>
              </div>

              {/* Discount Toggle (Requirement 3) */}
              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase', marginBottom: '6px' }}>
                  Discount (%) or Free Pass
                </label>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={editDiscountEnabled}
                      onChange={e => setEditDiscountEnabled(e.target.checked)}
                      style={{ width: '18px', height: '18px', accentColor: 'var(--brand-gold, #F5C518)', cursor: 'pointer' }}
                    />
                    <span style={{ fontSize: '13px', fontWeight: 700, color: editDiscountEnabled ? 'var(--brand-gold, #F5C518)' : '#D1D5DB' }}>
                      Enable Discount (%)
                    </span>
                  </label>

                  {editDiscountEnabled && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <input
                        type="number"
                        min="1"
                        max="100"
                        value={editDiscountPercent}
                        onChange={e => setEditDiscountPercent(e.target.value)}
                        style={{
                          width: '70px',
                          padding: '8px 10px',
                          borderRadius: '6px',
                          backgroundColor: 'rgba(255, 255, 255, 0.08)',
                          border: '1px solid var(--brand-gold, #F5C518)',
                          color: '#FFFFFF',
                          fontSize: '13.5px',
                          fontWeight: 800,
                          textAlign: 'center'
                        }}
                      />
                      <span style={{ fontSize: '13px', fontWeight: 800, color: 'var(--brand-gold, #F5C518)' }}>%</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Claim Limit (Requirement 4) */}
              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase', marginBottom: '6px' }}>
                  Max Usage / Claims Limit
                </label>
                <input
                  type="number"
                  min="1"
                  value={editMaxUses}
                  onChange={e => setEditMaxUses(e.target.value)}
                  placeholder="Unlimited (e.g. 50, 100)"
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    borderRadius: '8px',
                    backgroundColor: 'rgba(255, 255, 255, 0.05)',
                    border: '1px solid rgba(255, 255, 255, 0.15)',
                    color: '#FFFFFF',
                    fontSize: '13px',
                    boxSizing: 'border-box'
                  }}
                />
              </div>

              {/* Validity Options (Requirement 5) */}
              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase', marginBottom: '8px' }}>
                  Validity Duration
                </label>
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '10px' }}>
                  <button
                    type="button"
                    onClick={() => setEditValidityMode('lifetime')}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '7px 12px',
                      borderRadius: '6px',
                      backgroundColor: editValidityMode === 'lifetime' ? 'rgba(245, 197, 24, 0.2)' : 'rgba(255, 255, 255, 0.05)',
                      border: editValidityMode === 'lifetime' ? '1.5px solid var(--brand-gold, #F5C518)' : '1px solid rgba(255, 255, 255, 0.1)',
                      color: editValidityMode === 'lifetime' ? 'var(--brand-gold, #F5C518)' : '#D1D5DB',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    <InfinityIcon size={13} />
                    <span>Lifetime</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => { setEditValidityMode('preset'); setEditPresetDuration('30'); }}
                    style={{
                      padding: '7px 12px',
                      borderRadius: '6px',
                      backgroundColor: editValidityMode === 'preset' && editPresetDuration === '30' ? 'rgba(245, 197, 24, 0.2)' : 'rgba(255, 255, 255, 0.05)',
                      border: editValidityMode === 'preset' && editPresetDuration === '30' ? '1.5px solid var(--brand-gold, #F5C518)' : '1px solid rgba(255, 255, 255, 0.1)',
                      color: editValidityMode === 'preset' && editPresetDuration === '30' ? 'var(--brand-gold, #F5C518)' : '#D1D5DB',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    1 Month (30d)
                  </button>

                  <button
                    type="button"
                    onClick={() => { setEditValidityMode('preset'); setEditPresetDuration('90'); }}
                    style={{
                      padding: '7px 12px',
                      borderRadius: '6px',
                      backgroundColor: editValidityMode === 'preset' && editPresetDuration === '90' ? 'rgba(245, 197, 24, 0.2)' : 'rgba(255, 255, 255, 0.05)',
                      border: editValidityMode === 'preset' && editPresetDuration === '90' ? '1.5px solid var(--brand-gold, #F5C518)' : '1px solid rgba(255, 255, 255, 0.1)',
                      color: editValidityMode === 'preset' && editPresetDuration === '90' ? 'var(--brand-gold, #F5C518)' : '#D1D5DB',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    3 Months (90d)
                  </button>

                  <button
                    type="button"
                    onClick={() => { setEditValidityMode('preset'); setEditPresetDuration('180'); }}
                    style={{
                      padding: '7px 12px',
                      borderRadius: '6px',
                      backgroundColor: editValidityMode === 'preset' && editPresetDuration === '180' ? 'rgba(245, 197, 24, 0.2)' : 'rgba(255, 255, 255, 0.05)',
                      border: editValidityMode === 'preset' && editPresetDuration === '180' ? '1.5px solid var(--brand-gold, #F5C518)' : '1px solid rgba(255, 255, 255, 0.1)',
                      color: editValidityMode === 'preset' && editPresetDuration === '180' ? 'var(--brand-gold, #F5C518)' : '#D1D5DB',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    6 Months (180d)
                  </button>

                  <button
                    type="button"
                    onClick={() => setEditValidityMode('custom_days')}
                    style={{
                      padding: '7px 12px',
                      borderRadius: '6px',
                      backgroundColor: editValidityMode === 'custom_days' ? 'rgba(245, 197, 24, 0.2)' : 'rgba(255, 255, 255, 0.05)',
                      border: editValidityMode === 'custom_days' ? '1.5px solid var(--brand-gold, #F5C518)' : '1px solid rgba(255, 255, 255, 0.1)',
                      color: editValidityMode === 'custom_days' ? 'var(--brand-gold, #F5C518)' : '#D1D5DB',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    Custom Days
                  </button>

                  <button
                    type="button"
                    onClick={() => setEditValidityMode('exact_date')}
                    style={{
                      padding: '7px 12px',
                      borderRadius: '6px',
                      backgroundColor: editValidityMode === 'exact_date' ? 'rgba(245, 197, 24, 0.2)' : 'rgba(255, 255, 255, 0.05)',
                      border: editValidityMode === 'exact_date' ? '1.5px solid var(--brand-gold, #F5C518)' : '1px solid rgba(255, 255, 255, 0.1)',
                      color: editValidityMode === 'exact_date' ? 'var(--brand-gold, #F5C518)' : '#D1D5DB',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    Exact Date
                  </button>
                </div>

                {editValidityMode === 'custom_days' && (
                  <input
                    type="number"
                    min="1"
                    value={editCustomDays}
                    onChange={e => setEditCustomDays(e.target.value)}
                    placeholder="Days (e.g. 45)"
                    style={{
                      maxWidth: '200px',
                      padding: '8px 12px',
                      borderRadius: '8px',
                      backgroundColor: 'rgba(255, 255, 255, 0.05)',
                      border: '1px solid rgba(255, 255, 255, 0.15)',
                      color: '#FFFFFF',
                      fontSize: '13px'
                    }}
                  />
                )}

                {editValidityMode === 'exact_date' && (
                  <input
                    type="datetime-local"
                    value={editCustomExpiry}
                    onChange={e => setEditCustomExpiry(e.target.value)}
                    style={{
                      maxWidth: '280px',
                      padding: '8px 12px',
                      borderRadius: '8px',
                      backgroundColor: 'rgba(255, 255, 255, 0.05)',
                      border: '1px solid rgba(255, 255, 255, 0.15)',
                      color: '#FFFFFF',
                      fontSize: '13px'
                    }}
                  />
                )}
              </div>

              {/* Campaign Category & Active Days (Edit Modal) */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                  gap: '12px',
                  marginBottom: '16px',
                  padding: '12px',
                  borderRadius: '12px',
                  backgroundColor: 'rgba(0, 0, 0, 0.3)',
                  border: '1px solid rgba(255, 255, 255, 0.1)',
                }}
              >
                <div>
                  <label style={adminLabelStyle}>Campaign Category</label>
                  <select
                    value={editCampaignType}
                    onChange={e => setEditCampaignType(e.target.value as any)}
                    style={adminSelectStyle}
                  >
                    <option value="general" style={adminOptionStyle}>General</option>
                    <option value="weekend" style={adminOptionStyle}>Weekend Offer</option>
                    <option value="festival" style={adminOptionStyle}>Festival Special</option>
                    <option value="telegram" style={adminOptionStyle}>Telegram Members</option>
                  </select>
                </div>
                <div>
                  <label style={adminLabelStyle}>Applies To Plans</label>
                  <select
                    value={editMinPlanCategory}
                    onChange={e => setEditMinPlanCategory(e.target.value as any)}
                    style={adminSelectStyle}
                  >
                    <option value="all" style={adminOptionStyle}>All Checkout Plans</option>
                    <option value="single_title" style={adminOptionStyle}>Single Title Only</option>
                    <option value="watch_pass" style={adminOptionStyle}>Watch Passes Only</option>
                    <option value="vip" style={adminOptionStyle}>VIP Plans Only</option>
                  </select>
                </div>
                <div style={{ gridColumn: '1 / -1' }}>
                  <label style={adminLabelStyle}>Custom Badge Tag</label>
                  <input
                    type="text"
                    value={editBadgeLabel}
                    onChange={e => setEditBadgeLabel(e.target.value)}
                    placeholder="e.g. SAT-SUN ONLY"
                    style={adminInputStyle}
                  />
                </div>
                <div style={{ gridColumn: '1 / -1' }}>
                  <label style={adminLabelStyle}>Active Days (IST — leave unchecked for All Days)</label>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                    {WEEKDAY_PILLS.map(day => {
                      const selected = editActiveDays.includes(day);
                      return (
                        <button
                          key={day}
                          type="button"
                          onClick={() =>
                            setEditActiveDays(prev =>
                              prev.includes(day) ? prev.filter(d => d !== day) : [...prev, day]
                            )
                          }
                          style={{
                            padding: '5px 10px',
                            borderRadius: '7px',
                            fontSize: '12px',
                            fontWeight: 700,
                            cursor: 'pointer',
                            backgroundColor: selected ? '#F5C518' : 'rgba(255, 255, 255, 0.05)',
                            color: selected ? '#0E0E12' : '#D1D5DB',
                            border: selected ? '1px solid #FDE047' : '1px solid rgba(255, 255, 255, 0.12)',
                          }}
                        >
                          {day}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Description */}
              <div style={{ marginBottom: '22px' }}>
                <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase', marginBottom: '6px' }}>
                  Description / Campaign Note
                </label>
                <input
                  type="text"
                  value={editDescription}
                  onChange={e => setEditDescription(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    borderRadius: '8px',
                    backgroundColor: 'rgba(255, 255, 255, 0.05)',
                    border: '1px solid rgba(255, 255, 255, 0.15)',
                    color: '#FFFFFF',
                    fontSize: '13px',
                    boxSizing: 'border-box'
                  }}
                />
              </div>

              {/* Footer Buttons */}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button
                  type="button"
                  onClick={() => setEditingPromo(null)}
                  style={{
                    padding: '10px 18px',
                    borderRadius: '8px',
                    backgroundColor: 'rgba(255, 255, 255, 0.06)',
                    border: '1px solid rgba(255, 255, 255, 0.15)',
                    color: '#D1D5DB',
                    fontSize: '13px',
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  disabled={updating}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '10px 20px',
                    borderRadius: '8px',
                    backgroundColor: 'var(--brand-gold, #F5C518)',
                    color: '#0A0A0F',
                    fontSize: '13.5px',
                    fontWeight: 800,
                    border: 'none',
                    cursor: updating ? 'not-allowed' : 'pointer'
                  }}
                >
                  {updating ? <Loader2 size={15} className="spin" /> : <Save size={15} />}
                  <span>{updating ? 'Saving...' : 'Save Changes'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
