import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import { useApp } from '../../context/AppContext';
import { ContentItem } from '../../types/content';
import {
  DEFAULT_UPGRADE_OFFER,
  ManagedPlanItem,
  UpgradeOfferConfig,
} from '../../utils/customizationConfig';
import {
  Crown,
  Film,
  Save,
  Loader2,
  RefreshCw,
  Search,
  CheckCircle2,
  Trash2,
  ArrowUp,
  ArrowDown,
  Eye,
  EyeOff,
  Sparkles,
} from 'lucide-react';
import {
  adminCardStyle,
  adminInnerCardStyle,
  adminHeaderWrapStyle,
  adminLabelStyle,
  adminInputStyle,
  adminSelectStyle,
  adminOptionStyle,
  adminPrimaryBtnStyle,
  adminIconBtnStyle,
  adminBadgeStyle,
} from './adminUiStyles';

interface AdminPlansPricingPageProps {
  onNavigateTab: (tab: string, param?: string) => void;
}

export const AdminPlansPricingPage: React.FC<AdminPlansPricingPageProps> = () => {
  const { showToast, refreshMonetizationConfig } = useApp();

  // Loading States
  const [loading, setLoading] = useState(true);
  const [savingAllPlans, setSavingAllPlans] = useState(false);
  const [savingUpgradeOffer, setSavingUpgradeOffer] = useState(false);
  const [savingOverride, setSavingOverride] = useState(false);

  // Full 9-Plan Catalog Manager (Features #1 & #2)
  const [managedPlans, setManagedPlans] = useState<ManagedPlanItem[]>([]);
  const [upgradeOffer, setUpgradeOffer] = useState<UpgradeOfferConfig>(DEFAULT_UPGRADE_OFFER);

  // Legacy summary metrics for Single Title Overrides comparison
  const [defaultMoviePrice, setDefaultMoviePrice] = useState<number>(30);
  const [defaultSeriesPrice, setDefaultSeriesPrice] = useState<number>(35);

  // Catalog & Custom Overrides
  const [catalog, setCatalog] = useState<ContentItem[]>([]);
  const [searchCatalogQuery, setSearchCatalogQuery] = useState('');
  const [selectedContent, setSelectedContent] = useState<ContentItem | null>(null);
  const [overridePriceInput, setOverridePriceInput] = useState<string>('');

  const loadAllPricingData = async () => {
    try {
      setLoading(true);
      const [plansRes, offerRes, catalogRes] = await Promise.all([
        api.admin.getPlansManager().catch(() => null),
        api.admin.getUpgradeOffer().catch(() => null),
        api.content.list({ limit: 1000 }).catch(() => [])
      ]);

      if (plansRes?.plans && Array.isArray(plansRes.plans)) {
        const sorted = [...plansRes.plans].sort((a, b) => a.priority - b.priority);
        setManagedPlans(sorted);
        const sm = sorted.find(p => p.id === 'SINGLE_MOVIE');
        const ss = sorted.find(p => p.id === 'SINGLE_SERIES');
        if (sm) setDefaultMoviePrice(sm.priceRupees);
        if (ss) setDefaultSeriesPrice(ss.priceRupees);
      }

      if (offerRes?.config) {
        setUpgradeOffer({ ...DEFAULT_UPGRADE_OFFER, ...offerRes.config });
      }

      if (Array.isArray(catalogRes)) {
        setCatalog(catalogRes);
      }
    } catch (err: any) {
      showToast(err.message || 'Failed to load pricing data.', 'error');
    } finally {
      setLoading(false);
    }
  };

  const updateManagedPlan = (id: string, patch: Partial<ManagedPlanItem>) => {
    setManagedPlans(prev => prev.map(p => (p.id === id ? { ...p, ...patch } : p)));
  };

  const moveManagedPlan = (index: number, direction: -1 | 1) => {
    const nextIdx = index + direction;
    if (nextIdx < 0 || nextIdx >= managedPlans.length) return;
    const copy = [...managedPlans];
    [copy[index], copy[nextIdx]] = [copy[nextIdx], copy[index]];
    setManagedPlans(copy.map((p, i) => ({ ...p, priority: i + 1 })));
  };

  const handleSaveAllPlans = async () => {
    try {
      setSavingAllPlans(true);
      const reindexed = managedPlans.map((p, idx) => ({
        ...p,
        priority: idx + 1,
        priceRupees: Math.max(0, Math.round(Number(p.priceRupees) || 0)),
        originalPriceRupees:
          p.originalPriceRupees !== null && p.originalPriceRupees !== undefined && Number(p.originalPriceRupees) > 0
            ? Math.round(Number(p.originalPriceRupees))
            : null,
        durationDays: Math.max(1, Math.round(Number(p.durationDays) || 1)),
      }));
      const res = await api.admin.updatePlansManager(reindexed);
      if (Array.isArray(res?.plans)) {
        setManagedPlans([...res.plans].sort((a, b) => a.priority - b.priority));
        const sm = res.plans.find(p => p.id === 'SINGLE_MOVIE');
        const ss = res.plans.find(p => p.id === 'SINGLE_SERIES');
        if (sm) setDefaultMoviePrice(sm.priceRupees);
        if (ss) setDefaultSeriesPrice(ss.priceRupees);
      }
      await refreshMonetizationConfig();
      showToast(res?.message || 'All plans saved live!', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to save plan catalog.', 'error');
    } finally {
      setSavingAllPlans(false);
    }
  };

  const handleSaveUpgradeOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSavingUpgradeOffer(true);
      const res = await api.admin.updateUpgradeOffer(upgradeOffer);
      if (res?.config) {
        setUpgradeOffer({ ...DEFAULT_UPGRADE_OFFER, ...res.config });
      }
      showToast(res?.message || 'Upgrade discount offer saved live!', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to save upgrade offer.', 'error');
    } finally {
      setSavingUpgradeOffer(false);
    }
  };

  useEffect(() => {
    loadAllPricingData();
  }, []);

  // Apply or Update Custom Title Price Override
  const handleApplyCustomOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedContent) {
      showToast('Please select a movie or series from the catalog first.', 'error');
      return;
    }

    const priceNum = Number(overridePriceInput);
    if (isNaN(priceNum) || priceNum <= 0) {
      showToast('Please enter a valid price greater than ₹0.', 'error');
      return;
    }

    setSavingOverride(true);
    try {
      await api.admin.updatePrice(selectedContent.id, priceNum, priceNum);
      showToast(`Custom price ₹${priceNum} applied to "${selectedContent.title}"!`, 'success');
      setSelectedContent(null);
      setOverridePriceInput('');
      setSearchCatalogQuery('');
      // Reload catalog to refresh overrides
      const items = await api.content.list({ limit: 1000 });
      setCatalog(items);
      refreshMonetizationConfig();
    } catch (err: any) {
      showToast(err.message || 'Failed to set custom price.', 'error');
    } finally {
      setSavingOverride(false);
    }
  };

  // Remove Custom Override (Revert to System Default)
  const handleRemoveOverride = async (item: ContentItem) => {
    const defaultBasePrice = item.type === 'series' ? defaultSeriesPrice : defaultMoviePrice;
    try {
      await api.admin.updatePrice(item.id, defaultBasePrice, null);
      showToast(`Reset "${item.title}" to default price ₹${defaultBasePrice}.`, 'success');
      const items = await api.content.list({ limit: 1000 });
      setCatalog(items);
      refreshMonetizationConfig();
    } catch (err: any) {
      showToast(err.message || 'Failed to remove override.', 'error');
    }
  };

  // Existing Overrides Filtered
  const existingOverrides = catalog.filter(
    item => item.customPrice !== null && item.customPrice !== undefined && item.customPrice > 0
  );

  // Search Results for Title Selector
  const searchResults = searchCatalogQuery.trim()
    ? catalog
        .filter(c => c.title.toLowerCase().includes(searchCatalogQuery.toLowerCase()))
        .slice(0, 8)
    : [];

  if (loading) {
    return (
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: '60vh',
          gap: '12px',
          color: '#9CA3AF'
        }}
      >
        <Loader2 size={24} className="animate-spin" color="var(--brand-gold, #F5C518)" />
        <span style={{ fontSize: '14px', fontWeight: 600 }}>Loading Plans & Pricing Configuration...</span>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: '1280px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '32px' }}>
      {/* Top Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '16px',
          paddingBottom: '20px',
          borderBottom: '1px solid rgba(255, 255, 255, 0.08)'
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
            <span
              style={{
                fontSize: '11px',
                fontWeight: 800,
                color: 'var(--brand-gold, #F5C518)',
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
                backgroundColor: 'rgba(245, 197, 24, 0.12)',
                padding: '3px 8px',
                borderRadius: '6px',
                border: '1px solid rgba(245, 197, 24, 0.25)'
              }}
            >
              PRICING CONTROLS
            </span>
          </div>
          <h1 style={{ fontSize: '26px', fontWeight: 900, color: '#FFFFFF', margin: 0, letterSpacing: '-0.02em' }}>
            Plans & Pricing Management
          </h1>
          <p style={{ fontSize: '13px', color: '#9CA3AF', margin: '4px 0 0' }}>
            Configure live customer pricing across Watch Passes, VIP Subscriptions, and Single Title Access with custom overrides.
          </p>
        </div>

        <button
          onClick={loadAllPricingData}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            padding: '10px 18px',
            borderRadius: '10px',
            backgroundColor: 'rgba(255, 255, 255, 0.06)',
            border: '1px solid rgba(255, 255, 255, 0.12)',
            color: '#FFFFFF',
            fontSize: '13px',
            fontWeight: 700,
            cursor: 'pointer'
          }}
        >
          <RefreshCw size={14} />
          <span>Refresh Prices</span>
        </button>
      </div>

      {/* SECTION A: FULL 9-PLAN CATALOG MANAGER (SINGLE TITLE, WATCH PASSES & VIP PLANS) */}
      <div
        style={{
          ...adminCardStyle,
          border: '1px solid rgba(245, 197, 24, 0.25)',
          padding: '24px',
          display: 'flex',
          flexDirection: 'column',
          gap: '20px',
        }}
      >
        <div style={adminHeaderWrapStyle}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flex: '1 1 320px' }}>
            <div
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '12px',
                backgroundColor: 'rgba(245, 197, 24, 0.15)',
                color: '#F5C518',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Crown size={20} />
            </div>
            <div>
              <h2 style={{ fontSize: '18px', fontWeight: 800, color: '#FFFFFF', margin: 0 }}>
                Section A: Full Plan Manager (All 9 Tiers — Prices, Badges, Visibility &amp; Order)
              </h2>
              <p style={{ fontSize: '12px', color: '#9CA3AF', margin: '3px 0 0' }}>
                Edit names, descriptions, live price, strike-through price, validity days, custom badges, priority order, or hide/unhide optional tiers (15 Days Pass is hidden by default).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleSaveAllPlans}
            disabled={savingAllPlans}
            style={adminPrimaryBtnStyle(savingAllPlans)}
          >
            {savingAllPlans ? <Loader2 size={16} className="spin" /> : <Save size={16} />}
            <span>{savingAllPlans ? 'Saving Plans...' : 'Save All Plans Live'}</span>
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {managedPlans.map((plan, idx) => (
            <div
              key={plan.id}
              style={{
                ...adminInnerCardStyle(plan.isActive),
                backgroundColor: plan.isActive ? 'rgba(0, 0, 0, 0.35)' : 'rgba(0, 0, 0, 0.2)',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '12px',
                  marginBottom: '12px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <span style={adminBadgeStyle('amber')}>#{idx + 1}</span>
                  <span style={{ fontSize: '14px', fontWeight: 800, color: '#FFFFFF' }}>{plan.id}</span>
                  <span style={adminBadgeStyle('blue')}>
                    {plan.category.replace('_', ' ')}
                  </span>
                  {plan.id === 'PASS_15D' && (
                    <span style={adminBadgeStyle('purple')}>
                      Optional Tier (Hidden by Default)
                    </span>
                  )}
                  {plan.badgeLabel && (
                    <span style={adminBadgeStyle('amber')}>
                      {plan.badgeLabel}
                    </span>
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => moveManagedPlan(idx, -1)}
                    disabled={idx === 0}
                    style={adminIconBtnStyle(idx === 0)}
                    title="Move Up"
                  >
                    <ArrowUp size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveManagedPlan(idx, 1)}
                    disabled={idx === managedPlans.length - 1}
                    style={adminIconBtnStyle(idx === managedPlans.length - 1)}
                    title="Move Down"
                  >
                    <ArrowDown size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={() => updateManagedPlan(plan.id, { isActive: !plan.isActive })}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '6px 12px',
                      borderRadius: '8px',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      backgroundColor: plan.isActive ? 'rgba(16, 185, 129, 0.16)' : 'rgba(255, 255, 255, 0.05)',
                      border: plan.isActive ? '1px solid rgba(16, 185, 129, 0.4)' : '1px solid rgba(255, 255, 255, 0.12)',
                      color: plan.isActive ? '#34D399' : '#9CA3AF',
                    }}
                  >
                    {plan.isActive ? <Eye size={14} /> : <EyeOff size={14} />}
                    <span>{plan.isActive ? 'Visible' : 'Hidden'}</span>
                  </button>
                </div>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
                  gap: '12px',
                }}
              >
                <div style={{ gridColumn: 'span 2' }}>
                  <label style={adminLabelStyle}>Display Name</label>
                  <input
                    type="text"
                    value={plan.name}
                    onChange={e => updateManagedPlan(plan.id, { name: e.target.value })}
                    style={adminInputStyle}
                  />
                </div>
                <div>
                  <label style={adminLabelStyle}>Live Price (₹)</label>
                  <input
                    type="number"
                    min={0}
                    value={plan.priceRupees}
                    onChange={e => updateManagedPlan(plan.id, { priceRupees: Math.max(0, Number(e.target.value) || 0) })}
                    style={{ ...adminInputStyle, color: '#FDE047', fontWeight: 800 }}
                  />
                </div>
                <div>
                  <label style={adminLabelStyle}>Strike Price (₹)</label>
                  <input
                    type="number"
                    min={0}
                    value={plan.originalPriceRupees ?? ''}
                    placeholder="None"
                    onChange={e => {
                      const val = e.target.value.trim();
                      updateManagedPlan(plan.id, { originalPriceRupees: val ? Number(val) : null });
                    }}
                    style={{ ...adminInputStyle, color: '#D1D5DB' }}
                  />
                </div>
                <div>
                  <label style={adminLabelStyle}>Duration (Days)</label>
                  <input
                    type="number"
                    min={1}
                    value={plan.durationDays}
                    onChange={e => {
                      const d = Math.max(1, Number(e.target.value) || 1);
                      updateManagedPlan(plan.id, {
                        durationDays: d,
                        durationLabel: d === 1 ? '24 Hours' : `${d} Days`,
                      });
                    }}
                    style={adminInputStyle}
                  />
                </div>
                <div>
                  <label style={adminLabelStyle}>Badge &amp; Color</label>
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <input
                      type="text"
                      value={plan.badgeLabel || ''}
                      placeholder="e.g. BEST VALUE"
                      onChange={e => updateManagedPlan(plan.id, { badgeLabel: e.target.value })}
                      style={{ ...adminInputStyle, flex: '2 1 0', padding: '10px' }}
                    />
                    <select
                      value={plan.badgeColor || 'amber'}
                      onChange={e => updateManagedPlan(plan.id, { badgeColor: e.target.value })}
                      style={{ ...adminSelectStyle, flex: '1 1 0', padding: '10px 6px', fontSize: '12px' }}
                    >
                      <option value="amber" style={adminOptionStyle}>Gold</option>
                      <option value="emerald" style={adminOptionStyle}>Green</option>
                      <option value="purple" style={adminOptionStyle}>Purple</option>
                      <option value="rose" style={adminOptionStyle}>Red</option>
                      <option value="blue" style={adminOptionStyle}>Blue</option>
                    </select>
                  </div>
                </div>
                <div style={{ gridColumn: '1 / -1' }}>
                  <label style={adminLabelStyle}>Plan Description</label>
                  <input
                    type="text"
                    value={plan.description}
                    onChange={e => updateManagedPlan(plan.id, { description: e.target.value })}
                    style={{ ...adminInputStyle, color: '#E5E7EB' }}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* SECTION B: SINGLE-TITLE -> MONTHLY VIP UPGRADE DISCOUNT OFFER */}
      <div
        style={{
          ...adminCardStyle,
          border: '1px solid rgba(192, 132, 252, 0.25)',
          padding: '24px',
          display: 'flex',
          flexDirection: 'column',
          gap: '18px',
        }}
      >
        <div style={adminHeaderWrapStyle}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flex: '1 1 320px' }}>
            <div
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '12px',
                backgroundColor: 'rgba(192, 132, 252, 0.15)',
                color: '#D8B4FE',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Sparkles size={20} />
            </div>
            <div>
              <h2 style={{ fontSize: '18px', fontWeight: 800, color: '#FFFFFF', margin: 0 }}>
                Section B: Single-Title to Monthly VIP Upgrade Offer
              </h2>
              <p style={{ fontSize: '12px', color: '#9CA3AF', margin: '3px 0 0' }}>
                Automatically deduct the amount paid for a Single Movie/Series from Monthly VIP checkout inside the offer window.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setUpgradeOffer(prev => ({ ...prev, enabled: !prev.enabled }))}
            style={{
              padding: '9px 16px',
              borderRadius: '10px',
              fontSize: '12px',
              fontWeight: 800,
              cursor: 'pointer',
              backgroundColor: upgradeOffer.enabled ? '#10B981' : 'rgba(255, 255, 255, 0.06)',
              border: upgradeOffer.enabled ? '1px solid #34D399' : '1px solid rgba(255, 255, 255, 0.15)',
              color: upgradeOffer.enabled ? '#06150E' : '#9CA3AF',
              flexShrink: 0,
            }}
          >
            {upgradeOffer.enabled ? 'OFFER ENABLED' : 'OFFER DISABLED'}
          </button>
        </div>

        <form onSubmit={handleSaveUpgradeOffer} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
              gap: '14px',
            }}
          >
            <div>
              <label style={adminLabelStyle}>Target VIP Plan</label>
              <select
                value={upgradeOffer.targetPlanId}
                onChange={e => setUpgradeOffer(prev => ({ ...prev, targetPlanId: e.target.value as any }))}
                style={adminSelectStyle}
              >
                <option value="MONTHLY" style={adminOptionStyle}>Monthly VIP</option>
                <option value="3_MONTHS" style={adminOptionStyle}>3 Months VIP</option>
                <option value="YEARLY" style={adminOptionStyle}>Yearly VIP</option>
              </select>
            </div>
            <div>
              <label style={adminLabelStyle}>Side-by-Side Comparison Pass</label>
              <select
                value={upgradeOffer.comparisonPassId}
                onChange={e => setUpgradeOffer(prev => ({ ...prev, comparisonPassId: e.target.value as any }))}
                style={adminSelectStyle}
              >
                <option value="PASS_7D" style={adminOptionStyle}>7 Days Pass</option>
                <option value="PASS_3D" style={adminOptionStyle}>3 Days Pass</option>
                <option value="PASS_24H" style={adminOptionStyle}>24 Hours Pass</option>
                <option value="PASS_15D" style={adminOptionStyle}>15 Days Pass</option>
              </select>
            </div>
            <div>
              <label style={adminLabelStyle}>Discount Calculation Mode</label>
              <select
                value={upgradeOffer.discountMode}
                onChange={e => setUpgradeOffer(prev => ({ ...prev, discountMode: e.target.value as any }))}
                style={adminSelectStyle}
              >
                <option value="deduct_purchase_amount" style={adminOptionStyle}>Deduct Single-Title Amount Paid</option>
                <option value="fixed_discount" style={adminOptionStyle}>Fixed Rupee Discount</option>
              </select>
            </div>
            <div>
              <label style={adminLabelStyle}>
                {upgradeOffer.discountMode === 'fixed_discount' ? 'Fixed Discount (₹)' : 'Fallback Discount (₹)'}
              </label>
              <div style={{ display: 'flex', gap: '8px' }}>
                <input
                  type="number"
                  min={1}
                  value={upgradeOffer.discountAmount}
                  onChange={e => setUpgradeOffer(prev => ({ ...prev, discountAmount: Math.max(1, Number(e.target.value) || 30) }))}
                  style={{ ...adminInputStyle, width: '50%', fontWeight: 800 }}
                />
                <input
                  type="number"
                  min={1}
                  max={720}
                  value={upgradeOffer.offerDurationHours}
                  onChange={e => setUpgradeOffer(prev => ({ ...prev, offerDurationHours: Math.max(1, Number(e.target.value) || 48) }))}
                  title="Offer Window (Hours)"
                  style={{ ...adminInputStyle, width: '50%' }}
                />
              </div>
              <div style={{ fontSize: '11px', color: '#6B7280', marginTop: '5px' }}>
                Left: Discount ₹ &bull; Right: Expiry Hours
              </div>
            </div>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
              gap: '14px',
            }}
          >
            <div>
              <label style={adminLabelStyle}>Offer Headline</label>
              <input
                type="text"
                value={upgradeOffer.headlineText}
                onChange={e => setUpgradeOffer(prev => ({ ...prev, headlineText: e.target.value }))}
                style={adminInputStyle}
              />
            </div>
            <div>
              <label style={adminLabelStyle}>Offer Subtext</label>
              <input
                type="text"
                value={upgradeOffer.subtext}
                onChange={e => setUpgradeOffer(prev => ({ ...prev, subtext: e.target.value }))}
                style={adminInputStyle}
              />
            </div>
          </div>

          <div>
            <button
              type="submit"
              disabled={savingUpgradeOffer}
              style={{
                ...adminPrimaryBtnStyle(savingUpgradeOffer),
                backgroundColor: '#C084FC',
                color: '#0E0E12',
                boxShadow: '0 4px 14px rgba(192, 132, 252, 0.28)',
              }}
            >
              {savingUpgradeOffer ? <Loader2 size={16} className="spin" /> : <Save size={16} />}
              <span>{savingUpgradeOffer ? 'Saving Offer...' : 'Save Upgrade Discount Offer'}</span>
            </button>
          </div>
        </form>
      </div>

      {/* SECTION C: PER-TITLE CUSTOM PRICE OVERRIDES */}
      <div
        style={{
          backgroundColor: 'var(--bg-surface, #12121A)',
          borderRadius: '16px',
          border: '1px solid rgba(96, 165, 250, 0.25)',
          padding: '24px',
          display: 'flex',
          flexDirection: 'column',
          gap: '24px'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div
            style={{
              width: '36px',
              height: '36px',
              borderRadius: '10px',
              backgroundColor: 'rgba(96, 165, 250, 0.15)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#60A5FA'
            }}
          >
            <Film size={20} />
          </div>
          <div>
            <h2 style={{ fontSize: '18px', fontWeight: 800, color: '#FFFFFF', margin: 0 }}>
              Section C: Per-Movie / Series Price Overrides
            </h2>
            <p style={{ fontSize: '12px', color: '#9CA3AF', margin: '2px 0 0' }}>
              Standard movie &amp; series prices are controlled in Section A above (₹{defaultMoviePrice} / ₹{defaultSeriesPrice}). Search below for individual title price overrides.
            </p>
          </div>
        </div>

        {/* 2. Custom Title Override Setter */}
        <div
          style={{
            backgroundColor: 'rgba(255, 255, 255, 0.02)',
            borderRadius: '14px',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            padding: '20px'
          }}
        >
          <h3 style={{ fontSize: '15px', fontWeight: 800, color: '#FFFFFF', margin: '0 0 6px' }}>
            2. Set Custom Price Override for a Specific Title
          </h3>
          <p style={{ fontSize: '12px', color: '#9CA3AF', margin: '0 0 16px' }}>
            Search for a blockbuster movie or premium series to assign an individual custom price (e.g. ₹49 instead of default ₹35).
          </p>

          {/* Search Catalog Input */}
          <div style={{ position: 'relative', marginBottom: '14px' }}>
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <Search size={16} color="#9CA3AF" style={{ position: 'absolute', left: '12px' }} />
              <input
                type="text"
                placeholder="Search catalog titles by name..."
                value={searchCatalogQuery}
                onChange={e => setSearchCatalogQuery(e.target.value)}
                style={{
                  width: '100%',
                  padding: '10px 14px 10px 38px',
                  borderRadius: '10px',
                  backgroundColor: 'rgba(255, 255, 255, 0.04)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  color: '#FFFFFF',
                  fontSize: '13px',
                  outline: 'none'
                }}
              />
            </div>

            {/* Dropdown Results */}
            {searchResults.length > 0 && (
              <div
                style={{
                  position: 'absolute',
                  top: '100%',
                  left: 0,
                  right: 0,
                  marginTop: '4px',
                  backgroundColor: '#161622',
                  borderRadius: '10px',
                  border: '1px solid rgba(255, 255, 255, 0.15)',
                  boxShadow: '0 12px 28px rgba(0, 0, 0, 0.6)',
                  zIndex: 20,
                  maxHeight: '260px',
                  overflowY: 'auto'
                }}
              >
                {searchResults.map(c => (
                  <div
                    key={c.id}
                    onClick={() => {
                      setSelectedContent(c);
                      setOverridePriceInput(String(c.customPrice || c.price || (c.type === 'series' ? defaultSeriesPrice : defaultMoviePrice)));
                      setSearchCatalogQuery('');
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '12px',
                      padding: '10px 14px',
                      cursor: 'pointer',
                      borderBottom: '1px solid rgba(255, 255, 255, 0.05)',
                      transition: 'background-color 0.15s ease'
                    }}
                    onMouseEnter={e => (e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.06)')}
                    onMouseLeave={e => (e.currentTarget.style.backgroundColor = 'transparent')}
                  >
                    <img
                      src={c.posterUrl}
                      alt={c.title}
                      style={{ width: '30px', height: '42px', objectFit: 'cover', borderRadius: '4px' }}
                    />
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: '13px', fontWeight: 700, color: '#FFFFFF' }}>{c.title}</div>
                      <div style={{ fontSize: '11px', color: '#9CA3AF' }}>
                        {c.type.toUpperCase()} • Current Price: ₹{c.price}
                        {c.customPrice ? ` (Custom Override: ₹${c.customPrice})` : ' (Default Base Price)'}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Selected Content Card & Price Override Form */}
          {selectedContent && (
            <form onSubmit={handleApplyCustomOverride}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '16px',
                  padding: '14px',
                  borderRadius: '12px',
                  backgroundColor: 'rgba(96, 165, 250, 0.08)',
                  border: '1px solid rgba(96, 165, 250, 0.25)',
                  flexWrap: 'wrap'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                  <img
                    src={selectedContent.posterUrl}
                    alt={selectedContent.title}
                    style={{ width: '40px', height: '56px', objectFit: 'cover', borderRadius: '6px' }}
                  />
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{ fontSize: '15px', fontWeight: 800, color: '#FFFFFF' }}>
                        {selectedContent.title}
                      </span>
                      <span
                        style={{
                          fontSize: '10px',
                          fontWeight: 800,
                          padding: '2px 6px',
                          borderRadius: '4px',
                          backgroundColor: selectedContent.type === 'series' ? 'rgba(192, 132, 252, 0.2)' : 'rgba(96, 165, 250, 0.2)',
                          color: selectedContent.type === 'series' ? '#C084FC' : '#60A5FA'
                        }}
                      >
                        {selectedContent.type.toUpperCase()}
                      </span>
                    </div>
                    <div style={{ fontSize: '12px', color: '#9CA3AF', marginTop: '2px' }}>
                      System Default: ₹{selectedContent.type === 'series' ? defaultSeriesPrice : defaultMoviePrice}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                    <span style={{ position: 'absolute', left: '10px', color: 'var(--brand-gold, #F5C518)', fontWeight: 800 }}>₹</span>
                    <input
                      type="number"
                      min="1"
                      placeholder="Custom ₹"
                      value={overridePriceInput}
                      onChange={e => setOverridePriceInput(e.target.value)}
                      required
                      style={{
                        width: '120px',
                        padding: '8px 10px 8px 24px',
                        borderRadius: '8px',
                        backgroundColor: '#0A0A10',
                        border: '1.5px solid var(--brand-gold, #F5C518)',
                        color: '#FFFFFF',
                        fontSize: '14px',
                        fontWeight: 800,
                        outline: 'none'
                      }}
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={savingOverride}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '9px 16px',
                      borderRadius: '8px',
                      backgroundColor: 'var(--brand-gold, #F5C518)',
                      color: '#000000',
                      fontWeight: 800,
                      fontSize: '13px',
                      border: 'none',
                      cursor: savingOverride ? 'not-allowed' : 'pointer'
                    }}
                  >
                    {savingOverride ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                    <span>{savingOverride ? 'Saving...' : 'Apply Price'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelectedContent(null)}
                    style={{
                      padding: '9px 12px',
                      borderRadius: '8px',
                      backgroundColor: 'rgba(255, 255, 255, 0.08)',
                      border: 'none',
                      color: '#9CA3AF',
                      cursor: 'pointer',
                      fontSize: '12px'
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>

        {/* 3. Existing Custom Overrides List */}
        <div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
            <h3 style={{ fontSize: '15px', fontWeight: 800, color: '#FFFFFF', margin: 0 }}>
              3. Active Custom Price Overrides ({existingOverrides.length})
            </h3>
            <span style={{ fontSize: '11px', color: '#9CA3AF' }}>
              Overrides take precedence over the global default price
            </span>
          </div>

          {existingOverrides.length === 0 ? (
            <div
              style={{
                padding: '28px',
                textAlign: 'center',
                borderRadius: '12px',
                backgroundColor: 'rgba(255, 255, 255, 0.02)',
                border: '1px dashed rgba(255, 255, 255, 0.1)',
                color: '#9CA3AF',
                fontSize: '13px'
              }}
            >
              No individual title price overrides are currently active. All catalog movies and series use the global defaults (₹{defaultMoviePrice} / ₹{defaultSeriesPrice}). Use the search box above to add a custom override.
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '12px' }}>
              {existingOverrides.map(item => {
                const defaultBase = item.type === 'series' ? defaultSeriesPrice : defaultMoviePrice;
                return (
                  <div
                    key={item.id}
                    style={{
                      padding: '14px',
                      borderRadius: '12px',
                      backgroundColor: 'rgba(255, 255, 255, 0.03)',
                      border: '1px solid rgba(255, 255, 255, 0.08)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '12px'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                      <img
                        src={item.posterUrl}
                        alt={item.title}
                        style={{ width: '38px', height: '52px', objectFit: 'cover', borderRadius: '6px', flexShrink: 0 }}
                      />
                      <div style={{ minWidth: 0 }}>
                        <div
                          style={{
                            fontSize: '14px',
                            fontWeight: 800,
                            color: '#FFFFFF',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis'
                          }}
                        >
                          {item.title}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '3px' }}>
                          <span
                            style={{
                              fontSize: '9px',
                              fontWeight: 800,
                              padding: '1px 5px',
                              borderRadius: '4px',
                              backgroundColor: item.type === 'series' ? 'rgba(192, 132, 252, 0.2)' : 'rgba(96, 165, 250, 0.2)',
                              color: item.type === 'series' ? '#C084FC' : '#60A5FA'
                            }}
                          >
                            {item.type.toUpperCase()}
                          </span>
                          <span style={{ fontSize: '11px', color: '#9CA3AF' }}>Default: ₹{defaultBase}</span>
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexShrink: 0 }}>
                      <div style={{ textAlign: 'right' }}>
                        <div style={{ fontSize: '16px', fontWeight: 900, color: 'var(--brand-gold, #F5C518)' }}>
                          ₹{item.customPrice}
                        </div>
                        <div style={{ fontSize: '10px', color: '#34D399', fontWeight: 700 }}>OVERRIDE</div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleRemoveOverride(item)}
                        title="Reset to default price"
                        style={{
                          width: '32px',
                          height: '32px',
                          borderRadius: '8px',
                          backgroundColor: 'rgba(239, 68, 68, 0.1)',
                          border: '1px solid rgba(239, 68, 68, 0.25)',
                          color: '#F87171',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                          transition: 'all 0.15s ease'
                        }}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
