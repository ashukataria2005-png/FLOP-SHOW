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
      <div className="rounded-2xl border border-amber-500/25 bg-[#12121a] p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center">
              <Crown className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-white">
                Section A: Full Plan Manager (All 9 Tiers — Prices, Badges, Visibility & Order)
              </h2>
              <p className="text-xs text-white/55">
                Edit names, descriptions, live price, strike-through price, validity days, custom badges, priority order, or hide/unhide optional tiers (15 Days Pass is hidden by default).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleSaveAllPlans}
            disabled={savingAllPlans}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-extrabold text-xs transition-colors disabled:opacity-60 flex-shrink-0"
          >
            {savingAllPlans ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>{savingAllPlans ? 'Saving Plans...' : 'Save All Plans Live'}</span>
          </button>
        </div>

        <div className="space-y-3">
          {managedPlans.map((plan, idx) => (
            <div
              key={plan.id}
              className={`rounded-2xl border p-4 transition-colors ${
                plan.isActive
                  ? 'border-white/15 bg-black/35'
                  : 'border-white/5 bg-black/20 opacity-65'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <span className="px-2 py-0.5 rounded-md bg-white/10 text-[11px] font-bold text-amber-400">
                    #{idx + 1}
                  </span>
                  <span className="text-sm font-extrabold text-white">{plan.id}</span>
                  <span className="px-2 py-0.5 rounded-md bg-sky-500/15 text-sky-300 text-[10px] font-bold uppercase">
                    {plan.category.replace('_', ' ')}
                  </span>
                  {plan.id === 'PASS_15D' && (
                    <span className="px-2 py-0.5 rounded-md bg-purple-500/15 text-purple-300 text-[10px] font-bold">
                      Optional Tier (Hidden by Default)
                    </span>
                  )}
                  {plan.badgeLabel && (
                    <span className="px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 text-[10px] font-bold">
                      {plan.badgeLabel}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2 self-end sm:self-center">
                  <button
                    type="button"
                    onClick={() => moveManagedPlan(idx, -1)}
                    disabled={idx === 0}
                    className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-white/75 disabled:opacity-30"
                    title="Move Up"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveManagedPlan(idx, 1)}
                    disabled={idx === managedPlans.length - 1}
                    className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-white/75 disabled:opacity-30"
                    title="Move Down"
                  >
                    <ArrowDown className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => updateManagedPlan(plan.id, { isActive: !plan.isActive })}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border ${
                      plan.isActive
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                        : 'bg-white/5 border-white/10 text-white/50'
                    }`}
                  >
                    {plan.isActive ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    {plan.isActive ? 'Visible' : 'Hidden'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
                <div className="lg:col-span-2">
                  <label className="block text-[10px] font-bold uppercase text-white/50 mb-1">Display Name</label>
                  <input
                    type="text"
                    value={plan.name}
                    onChange={e => updateManagedPlan(plan.id, { name: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-black/50 border border-white/15 text-xs font-bold text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-white/50 mb-1">Live Price (₹)</label>
                  <input
                    type="number"
                    min={0}
                    value={plan.priceRupees}
                    onChange={e => updateManagedPlan(plan.id, { priceRupees: Math.max(0, Number(e.target.value) || 0) })}
                    className="w-full px-3 py-2 rounded-lg bg-black/50 border border-white/15 text-xs font-extrabold text-amber-300"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-white/50 mb-1">Strike Price (₹)</label>
                  <input
                    type="number"
                    min={0}
                    value={plan.originalPriceRupees ?? ''}
                    placeholder="None"
                    onChange={e => {
                      const val = e.target.value.trim();
                      updateManagedPlan(plan.id, { originalPriceRupees: val ? Number(val) : null });
                    }}
                    className="w-full px-3 py-2 rounded-lg bg-black/50 border border-white/15 text-xs text-white/80"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-white/50 mb-1">Duration (Days)</label>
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
                    className="w-full px-3 py-2 rounded-lg bg-black/50 border border-white/15 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-white/50 mb-1">Badge &amp; Color</label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={plan.badgeLabel || ''}
                      placeholder="e.g. BEST VALUE"
                      onChange={e => updateManagedPlan(plan.id, { badgeLabel: e.target.value })}
                      className="w-2/3 px-2.5 py-2 rounded-lg bg-black/50 border border-white/15 text-xs text-white"
                    />
                    <select
                      value={plan.badgeColor || 'amber'}
                      onChange={e => updateManagedPlan(plan.id, { badgeColor: e.target.value })}
                      className="w-1/3 px-1.5 py-2 rounded-lg bg-black/50 border border-white/15 text-[11px] text-white"
                    >
                      <option value="amber">Gold</option>
                      <option value="emerald">Green</option>
                      <option value="purple">Purple</option>
                      <option value="rose">Red</option>
                      <option value="blue">Blue</option>
                    </select>
                  </div>
                </div>
                <div className="sm:col-span-2 lg:col-span-6">
                  <label className="block text-[10px] font-bold uppercase text-white/50 mb-1">Plan Description</label>
                  <input
                    type="text"
                    value={plan.description}
                    onChange={e => updateManagedPlan(plan.id, { description: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-black/50 border border-white/15 text-xs text-white/85"
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* SECTION B: SINGLE-TITLE -> MONTHLY VIP UPGRADE DISCOUNT OFFER */}
      <div className="rounded-2xl border border-purple-500/25 bg-[#12121a] p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-purple-500/15 text-purple-300 flex items-center justify-center">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-white">
                Section B: Single-Title to Monthly VIP Upgrade Offer
              </h2>
              <p className="text-xs text-white/55">
                Automatically deduct the amount paid for a Single Movie/Series from Monthly VIP checkout inside the offer window.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setUpgradeOffer(prev => ({ ...prev, enabled: !prev.enabled }))}
            className={`px-4 py-2 rounded-xl text-xs font-extrabold border ${
              upgradeOffer.enabled
                ? 'bg-emerald-500 text-black border-emerald-400'
                : 'bg-white/5 text-white/60 border-white/15'
            }`}
          >
            {upgradeOffer.enabled ? 'OFFER ENABLED' : 'OFFER DISABLED'}
          </button>
        </div>

        <form onSubmit={handleSaveUpgradeOffer} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-[11px] font-bold uppercase text-white/50 mb-1">Target VIP Plan</label>
              <select
                value={upgradeOffer.targetPlanId}
                onChange={e => setUpgradeOffer(prev => ({ ...prev, targetPlanId: e.target.value as any }))}
                className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
              >
                <option value="MONTHLY">Monthly VIP</option>
                <option value="3_MONTHS">3 Months VIP</option>
                <option value="YEARLY">Yearly VIP</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase text-white/50 mb-1">Side-by-Side Comparison Pass</label>
              <select
                value={upgradeOffer.comparisonPassId}
                onChange={e => setUpgradeOffer(prev => ({ ...prev, comparisonPassId: e.target.value as any }))}
                className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
              >
                <option value="PASS_7D">7 Days Pass</option>
                <option value="PASS_3D">3 Days Pass</option>
                <option value="PASS_24H">24 Hours Pass</option>
                <option value="PASS_15D">15 Days Pass</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase text-white/50 mb-1">Discount Calculation Mode</label>
              <select
                value={upgradeOffer.discountMode}
                onChange={e => setUpgradeOffer(prev => ({ ...prev, discountMode: e.target.value as any }))}
                className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
              >
                <option value="deduct_purchase_amount">Deduct Single-Title Amount Paid</option>
                <option value="fixed_discount">Fixed Rupee Discount</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase text-white/50 mb-1">
                {upgradeOffer.discountMode === 'fixed_discount' ? 'Fixed Discount (₹)' : 'Fallback Discount (₹)'}
              </label>
              <div className="flex gap-2">
                <input
                  type="number"
                  min={1}
                  value={upgradeOffer.discountAmount}
                  onChange={e => setUpgradeOffer(prev => ({ ...prev, discountAmount: Math.max(1, Number(e.target.value) || 30) }))}
                  className="w-1/2 px-3 py-2 rounded-xl bg-black/50 border border-white/15 text-xs font-bold text-white"
                />
                <input
                  type="number"
                  min={1}
                  max={720}
                  value={upgradeOffer.offerDurationHours}
                  onChange={e => setUpgradeOffer(prev => ({ ...prev, offerDurationHours: Math.max(1, Number(e.target.value) || 48) }))}
                  title="Offer Window (Hours)"
                  className="w-1/2 px-3 py-2 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                />
              </div>
              <div className="text-[10px] text-white/40 mt-1">Left: Discount ₹ • Right: Expiry Hours</div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-[11px] font-bold uppercase text-white/50 mb-1">Offer Headline</label>
              <input
                type="text"
                value={upgradeOffer.headlineText}
                onChange={e => setUpgradeOffer(prev => ({ ...prev, headlineText: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase text-white/50 mb-1">Offer Subtext</label>
              <input
                type="text"
                value={upgradeOffer.subtext}
                onChange={e => setUpgradeOffer(prev => ({ ...prev, subtext: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={savingUpgradeOffer}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-purple-400 hover:bg-purple-300 text-black font-extrabold text-xs transition-colors disabled:opacity-60"
          >
            {savingUpgradeOffer ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>{savingUpgradeOffer ? 'Saving Offer...' : 'Save Upgrade Discount Offer'}</span>
          </button>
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
