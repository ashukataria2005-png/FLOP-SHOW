import React, { useState, useEffect } from 'react';
import { useApp } from '../context/AppContext';
import { api } from '../services/api';
import { ContentItem } from '../types/content';
import {
  Check,
  Crown,
  Zap,
  Film,
  ShieldCheck,
  ArrowRight,
  ChevronDown,
  Tv
} from 'lucide-react';

interface PlansPageProps {
  onNavigate: (tab: string, param?: string) => void;
  onSelectItem?: (item: ContentItem) => void;
}

export interface WatchPassPlanTemplate {
  id?: string;
  plan: string;
  name: string;
  durationDays: number;
  durationLabel?: string;
  priceRupees: number;
  originalPriceRupees?: number | null;
  badgeLabel?: string;
  description?: string;
  maxResolution?: string;
  downloadAllowed?: boolean;
  maxDevices?: number;
  allowedDevicesLabel?: string;
  allowedDeviceTypes?: string[];
  highlight?: string;
  popular?: boolean;
  benefits?: string[];
}

const DEFAULT_WATCH_PASS_PLANS: WatchPassPlanTemplate[] = [
  {
    plan: 'PASS_24H',
    name: '24 Hours Pass',
    durationDays: 1,
    priceRupees: 19,
    maxResolution: '720p',
    downloadAllowed: false,
    maxDevices: 1,
    allowedDevicesLabel: '1 Device',
  },
  {
    plan: 'PASS_3D',
    name: '3 Days Pass',
    durationDays: 3,
    priceRupees: 29,
    maxResolution: '720p',
    downloadAllowed: false,
    maxDevices: 1,
    allowedDevicesLabel: '1 Device',
  },
  {
    plan: 'PASS_7D',
    name: '7 Days Pass',
    durationDays: 7,
    priceRupees: 49,
    maxResolution: '1080p',
    downloadAllowed: true,
    maxDevices: 2,
    allowedDevicesLabel: '1 Tablet + 1 TV',
    highlight: 'Most Popular',
    popular: true,
  }
];

export const PlansPage: React.FC<PlansPageProps> = ({ onNavigate }) => {
  const {
    openWatchPassModal,
    openSubscriptionModal,
    subscriptionPlans,
    watchPassPlans: liveWatchPassPlans,
    defaultMoviePrice,
    defaultSeriesPrice,
    currencySymbol,
    upgradeOfferStatus,
    openUpgradeOffer,
    refreshMonetizationConfig,
  } = useApp();
  const [watchPassPlans, setWatchPassPlans] = useState<WatchPassPlanTemplate[]>(
    () => (liveWatchPassPlans.length > 0 ? (liveWatchPassPlans as WatchPassPlanTemplate[]) : DEFAULT_WATCH_PASS_PLANS)
  );
  const [openSectionId, setOpenSectionId] = useState<'single' | 'watch_pass' | 'vip' | null>('watch_pass');
  const toggleSection = (key: 'single' | 'watch_pass' | 'vip') => {
    setOpenSectionId((prev) => (prev === key ? null : key));
  };

  useEffect(() => {
    void refreshMonetizationConfig();
    api.watchPasses.getPlans()
      .then(res => {
        if (res?.plans && Array.isArray(res.plans) && res.plans.length > 0) {
          setWatchPassPlans(res.plans as WatchPassPlanTemplate[]);
        }
      })
      .catch(() => {});
  }, []);

  const resolvedWatchPassPlans: WatchPassPlanTemplate[] =
    liveWatchPassPlans.length > 0 ? (liveWatchPassPlans as WatchPassPlanTemplate[]) : watchPassPlans;
  const minWatchPassPrice = resolvedWatchPassPlans.length > 0
    ? Math.min(...resolvedWatchPassPlans.map(p => Number(p.priceRupees) || 19))
    : 19;

  const accordionHeaderStyle = (isOpen: boolean, accent: string): React.CSSProperties => ({
    width: '100%',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '12px 16px',
    backgroundColor: isOpen ? 'rgba(255, 255, 255, 0.05)' : 'rgba(255, 255, 255, 0.02)',
    border: 'none',
    borderBottom: isOpen ? `1px solid ${accent}` : 'none',
    color: '#FFFFFF',
    cursor: 'pointer',
    textAlign: 'left',
  });

  return (
    <div style={{ minHeight: '80vh', padding: '24px 16px 72px', maxWidth: '980px', margin: '0 auto', boxSizing: 'border-box' }}>
      {/* Clean Top Header */}
      <div style={{ textAlign: 'center', marginBottom: '22px' }}>
        <h1 style={{ fontSize: 'clamp(24px, 4vw, 34px)', fontWeight: 900, color: '#FFFFFF', margin: 0, lineHeight: 1.15 }}>
          Choose How You Stream
        </h1>
      </div>

      {upgradeOfferStatus?.eligible && (
        <div
          onClick={openUpgradeOffer}
          style={{
            marginBottom: '16px',
            padding: '12px 16px',
            borderRadius: '14px',
            backgroundColor: 'rgba(16, 185, 129, 0.12)',
            border: '1px solid rgba(16, 185, 129, 0.4)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap',
            cursor: 'pointer',
          }}
        >
          <div>
            <div style={{ fontSize: '13px', fontWeight: 900, color: '#34D399' }}>
              Upgrade Offer Unlocked: {upgradeOfferStatus.targetPlanName} for {currencySymbol}{upgradeOfferStatus.finalVipPriceRupees}{' '}
              <del style={{ color: '#9CA3AF', fontWeight: 600 }}>{currencySymbol}{upgradeOfferStatus.originalVipPriceRupees}</del>
            </div>
            <div style={{ fontSize: '11.5px', color: '#D1D5DB', marginTop: '2px' }}>
              {currencySymbol}{upgradeOfferStatus.discountRupees} deducted from your recent unlock ({upgradeOfferStatus.purchaseTitle || 'Single Title'}). Compare vs {upgradeOfferStatus.comparisonPassName}!
            </div>
          </div>
          <span
            style={{
              padding: '7px 14px',
              borderRadius: '999px',
              backgroundColor: '#34D399',
              color: '#000000',
              fontSize: '12px',
              fontWeight: 900,
            }}
          >
            View Offer
          </span>
        </div>
      )}

      {/* 3 Single-Open Collapsible Accordion Sections (Watch Passes open by default) */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {/* 1. SINGLE TITLE */}
        <div
          style={{
            backgroundColor: 'var(--bg-surface, #12121A)',
            borderRadius: '14px',
            border: openSectionId === 'single' ? '1px solid rgba(96, 165, 250, 0.45)' : '1px solid rgba(255, 255, 255, 0.08)',
            overflow: 'hidden',
          }}
        >
          <button
            type="button"
            aria-expanded={openSectionId === 'single'}
            onClick={() => toggleSection('single')}
            style={accordionHeaderStyle(openSectionId === 'single', 'rgba(96, 165, 250, 0.25)')}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <Film size={18} color="#60A5FA" />
              <div>
                <div style={{ fontSize: '15px', fontWeight: 800 }}>Single Title</div>
                <div style={{ fontSize: '11.5px', color: '#9CA3AF' }}>
                  Movies {currencySymbol}{defaultMoviePrice} • Series {currencySymbol}{defaultSeriesPrice} (30-Day Access)
                </div>
              </div>
            </div>
            <ChevronDown
              size={18}
              color="#9CA3AF"
              style={{
                transform: openSectionId === 'single' ? 'rotate(180deg)' : 'rotate(0deg)',
                transition: 'transform 0.1s cubic-bezier(0.2, 0, 0, 1)',
              }}
            />
          </button>

          {openSectionId === 'single' && (
            <div
              style={{
                padding: '12px',
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))',
                gap: '10px',
              }}
            >
              {/* Part 1: Movies */}
              <div
                style={{
                  padding: '12px',
                  borderRadius: '12px',
                  backgroundColor: 'rgba(96, 165, 250, 0.06)',
                  border: '1px solid rgba(96, 165, 250, 0.28)',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '10px',
                }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
                    <span style={{ fontSize: '13px', fontWeight: 800, color: '#93C5FD', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                      <Film size={14} /> Movies
                    </span>
                    <span style={{ fontSize: '11px', color: '#9CA3AF', fontWeight: 600 }}>30 Days</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: '4px', marginBottom: '8px' }}>
                    <span style={{ fontSize: '24px', fontWeight: 900, color: '#FFFFFF' }}>{currencySymbol}{defaultMoviePrice}</span>
                    <span style={{ fontSize: '11.5px', color: '#9CA3AF' }}>/ movie</span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: '#E5E7EB' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}><Check size={13} color="#60A5FA" /> 1-Month instant unlock</span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}><Check size={13} color="#60A5FA" /> Full HD 1080p &amp; Offline Download</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('movies')}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: '8px',
                    backgroundColor: 'rgba(96, 165, 250, 0.16)',
                    border: '1px solid rgba(96, 165, 250, 0.35)',
                    color: '#FFFFFF',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px',
                  }}
                >
                  <span>Browse Movies</span>
                  <ArrowRight size={13} />
                </button>
              </div>

              {/* Part 2: Series */}
              <div
                style={{
                  padding: '12px',
                  borderRadius: '12px',
                  backgroundColor: 'rgba(245, 197, 24, 0.06)',
                  border: '1px solid rgba(245, 197, 24, 0.28)',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '10px',
                }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
                    <span style={{ fontSize: '13px', fontWeight: 800, color: '#FDE68A', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                      <Tv size={14} /> Series
                    </span>
                    <span style={{ fontSize: '11px', color: '#9CA3AF', fontWeight: 600 }}>30 Days</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: '4px', marginBottom: '8px' }}>
                    <span style={{ fontSize: '24px', fontWeight: 900, color: '#FFFFFF' }}>{currencySymbol}{defaultSeriesPrice}</span>
                    <span style={{ fontSize: '11.5px', color: '#9CA3AF' }}>/ series</span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: '#E5E7EB' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}><Check size={13} color="#F5C518" /> Full season &amp; all episodes</span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}><Check size={13} color="#F5C518" /> Full HD 1080p &amp; Offline Download</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('series')}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: '8px',
                    backgroundColor: 'rgba(245, 197, 24, 0.16)',
                    border: '1px solid rgba(245, 197, 24, 0.35)',
                    color: '#FFFFFF',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px',
                  }}
                >
                  <span>Browse Series</span>
                  <ArrowRight size={13} />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* 2. WATCH PASS (Collapsed by default) */}
        {/* 2. WATCH PASS / WEEKLY PASSES */}
        <div
          style={{
            backgroundColor: 'var(--bg-surface, #12121A)',
            borderRadius: '14px',
            border: openSectionId === 'watch_pass' ? '1px solid rgba(245, 197, 24, 0.45)' : '1px solid rgba(255, 255, 255, 0.08)',
            overflow: 'hidden',
          }}
        >
          <button
            type="button"
            aria-expanded={openSectionId === 'watch_pass'}
            onClick={() => toggleSection('watch_pass')}
            style={accordionHeaderStyle(openSectionId === 'watch_pass', 'rgba(245, 197, 24, 0.25)')}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <Zap size={18} color="#F5C518" />
              <div>
                <div style={{ fontSize: '15px', fontWeight: 800 }}>Watch Pass</div>
                <div style={{ fontSize: '11.5px', color: '#9CA3AF' }}>Unlimited catalog access from {currencySymbol}{minWatchPassPrice}</div>
              </div>
            </div>
            <ChevronDown
              size={18}
              color="#9CA3AF"
              style={{
                transform: openSectionId === 'watch_pass' ? 'rotate(180deg)' : 'rotate(0deg)',
                transition: 'transform 0.1s cubic-bezier(0.2, 0, 0, 1)',
              }}
            />
          </button>

          {openSectionId === 'watch_pass' && (
            <div
              style={{
                padding: '12px',
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                gap: '10px',
              }}
            >
              {resolvedWatchPassPlans.map(plan => {
                const isPopular = Boolean(plan.popular);
                return (
                  <div
                    key={plan.plan}
                    style={{
                      padding: '12px',
                      borderRadius: '12px',
                      backgroundColor: isPopular ? 'rgba(245, 197, 24, 0.08)' : 'rgba(255, 255, 255, 0.03)',
                      border: isPopular ? '1px solid rgba(245, 197, 24, 0.5)' : '1px solid rgba(255, 255, 255, 0.08)',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: '10px',
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
                        <span style={{ fontSize: '12.5px', fontWeight: 800, color: isPopular ? '#F5C518' : '#FFFFFF' }}>
                          {plan.name}
                        </span>
                        {(plan.badgeLabel || plan.highlight) && (
                          <span style={{ fontSize: '10px', fontWeight: 700, padding: '1px 6px', borderRadius: '6px', backgroundColor: 'rgba(245,197,24,0.18)', color: '#F5C518' }}>
                            {plan.badgeLabel || plan.highlight}
                          </span>
                        )}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px', marginBottom: '8px' }}>
                        <span style={{ fontSize: '22px', fontWeight: 900, color: '#FFFFFF' }}>{currencySymbol}{plan.priceRupees}</span>
                        {plan.originalPriceRupees && plan.originalPriceRupees > plan.priceRupees && (
                          <del style={{ fontSize: '12px', color: '#9CA3AF' }}>{currencySymbol}{plan.originalPriceRupees}</del>
                        )}
                        <span style={{ fontSize: '11px', color: '#9CA3AF' }}>/ {plan.durationDays}d</span>
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11.5px', color: '#D1D5DB' }}>
                        <span>• {plan.maxResolution || '1080p'} Streaming</span>
                        <span>• {plan.allowedDevicesLabel || `${plan.maxDevices} Device(s)`}</span>
                        <span>• {plan.downloadAllowed ? 'Offline Downloads Included' : 'Streaming Only'}</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => openWatchPassModal(null, plan.plan as any)}
                      style={{
                        width: '100%',
                        padding: '8px 10px',
                        borderRadius: '8px',
                        backgroundColor: isPopular ? 'var(--brand-gold, #F5C518)' : 'rgba(255, 255, 255, 0.08)',
                        color: isPopular ? '#0E0E12' : '#FFFFFF',
                        border: isPopular ? 'none' : '1px solid rgba(255, 255, 255, 0.14)',
                        fontSize: '12px',
                        fontWeight: 800,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '5px',
                      }}
                    >
                      <span>Get {plan.name}</span>
                      <ArrowRight size={13} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 3. VIP PLANS */}
        <div
          style={{
            backgroundColor: 'var(--bg-surface, #12121A)',
            borderRadius: '14px',
            border: openSectionId === 'vip' ? '1px solid rgba(168, 85, 247, 0.5)' : '1px solid rgba(255, 255, 255, 0.08)',
            overflow: 'hidden',
          }}
        >
          <button
            type="button"
            aria-expanded={openSectionId === 'vip'}
            onClick={() => toggleSection('vip')}
            style={accordionHeaderStyle(openSectionId === 'vip', 'rgba(168, 85, 247, 0.25)')}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <Crown size={18} color="#A855F7" />
              <div>
                <div style={{ fontSize: '15px', fontWeight: 800 }}>VIP Plans</div>
                <div style={{ fontSize: '11.5px', color: '#9CA3AF' }}>Full catalog 4K &amp; offline downloads (30–365 days)</div>
              </div>
            </div>
            <ChevronDown
              size={18}
              color="#9CA3AF"
              style={{
                transform: openSectionId === 'vip' ? 'rotate(180deg)' : 'rotate(0deg)',
                transition: 'transform 0.1s cubic-bezier(0.2, 0, 0, 1)',
              }}
            />
          </button>

          {openSectionId === 'vip' && (
            <div
              style={{
                padding: '12px',
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
                gap: '10px',
              }}
            >
              {subscriptionPlans.filter(sub => sub.id !== 'WEEKLY').map(sub => {
                const is3Months = sub.id === '3_MONTHS';
                const isYearly = sub.id === 'YEARLY';
                const hasUpgradeCredit = Boolean(upgradeOfferStatus?.eligible && upgradeOfferStatus.targetPlanId === sub.id);
                const livePrice = hasUpgradeCredit && upgradeOfferStatus
                  ? upgradeOfferStatus.finalVipPriceRupees
                  : sub.priceRupees;
                const strikePrice = hasUpgradeCredit && upgradeOfferStatus
                  ? upgradeOfferStatus.originalVipPriceRupees
                  : (sub.originalPriceRupees && sub.originalPriceRupees > sub.priceRupees ? sub.originalPriceRupees : null);
                const badgeText = hasUpgradeCredit && upgradeOfferStatus
                  ? `₹${upgradeOfferStatus.discountRupees} Off`
                  : (sub.badgeLabel || (is3Months ? 'Popular' : isYearly ? 'Best Value' : null));
                return (
                  <div
                    key={sub.id}
                    style={{
                      padding: '12px',
                      borderRadius: '12px',
                      backgroundColor: isYearly ? 'rgba(168, 85, 247, 0.09)' : 'rgba(255, 255, 255, 0.03)',
                      border: is3Months
                        ? '1px solid rgba(245, 197, 24, 0.45)'
                        : isYearly
                        ? '1px solid rgba(168, 85, 247, 0.5)'
                        : '1px solid rgba(255, 255, 255, 0.08)',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: '10px',
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
                        <span style={{ fontSize: '12.5px', fontWeight: 800, color: is3Months ? '#F5C518' : isYearly ? '#C084FC' : '#FFFFFF' }}>
                          {sub.name}
                        </span>
                        {badgeText && (
                          <span style={{ fontSize: '10px', fontWeight: 700, padding: '1px 6px', borderRadius: '6px', backgroundColor: is3Months ? 'rgba(245,197,24,0.18)' : 'rgba(168,85,247,0.2)', color: is3Months ? '#F5C518' : '#C084FC' }}>
                            {badgeText}
                          </span>
                        )}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px', marginBottom: '8px' }}>
                        <span style={{ fontSize: '22px', fontWeight: 900, color: '#FFFFFF' }}>{currencySymbol}{livePrice}</span>
                        {strikePrice && (
                          <del style={{ fontSize: '12px', color: '#9CA3AF' }}>{currencySymbol}{strikePrice}</del>
                        )}
                        <span style={{ fontSize: '11px', color: '#9CA3AF' }}>/ {sub.durationDays}d</span>
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11.5px', color: '#D1D5DB' }}>
                        <span>• Full HD 1080p &amp; 4K</span>
                        <span>• Unlimited movies &amp; series</span>
                        <span>• Offline downloads included</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => openSubscriptionModal(sub.id, 'pay')}
                      style={{
                        width: '100%',
                        padding: '8px 10px',
                        borderRadius: '8px',
                        backgroundColor: is3Months ? 'var(--brand-gold, #F5C518)' : isYearly ? '#A855F7' : 'rgba(255, 255, 255, 0.08)',
                        color: is3Months ? '#0E0E12' : '#FFFFFF',
                        border: is3Months || isYearly ? 'none' : '1px solid rgba(255, 255, 255, 0.14)',
                        fontSize: '12px',
                        fontWeight: 800,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '5px',
                      }}
                    >
                      <span>Subscribe</span>
                      <ArrowRight size={13} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Compact Safety Guarantee */}
      <div
        style={{
          marginTop: '22px',
          padding: '12px 14px',
          borderRadius: '12px',
          backgroundColor: 'rgba(255, 255, 255, 0.03)',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          display: 'flex',
          alignItems: 'center',
          gap: '10px'
        }}
      >
        <ShieldCheck size={20} color="var(--brand-gold, #F5C518)" style={{ flexShrink: 0 }} />
        <p style={{ margin: 0, fontSize: '11.5px', color: '#9CA3AF', lineHeight: 1.45 }}>
          Protected through FLOPSHOW's verified UPI gateway. Access activates automatically once verified.
        </p>
      </div>
    </div>
  );
};
