import React, { useEffect } from 'react';
import { LegalPageLayout } from './LegalPageLayout';
import { useApp } from '../../context/AppContext';
import { Check, Crown, Film, ShieldCheck, Wallet, Zap } from 'lucide-react';

interface PublicPricingPageProps {
  onNavigate: (tab: string, param?: string) => void;
}

const FALLBACK_SUBSCRIPTION_PLANS = [
  { id: 'MONTHLY', name: 'Monthly VIP Pass', durationDays: 30, priceRupees: 89, popular: false },
  { id: '3_MONTHS', name: 'Quarterly VIP Pass (3 Months)', durationDays: 90, priceRupees: 189, popular: true },
  { id: 'YEARLY', name: 'Annual VIP Pass (12 Months)', durationDays: 365, priceRupees: 449, popular: false },
];

const FALLBACK_WATCH_PASSES = [
  { plan: 'PASS_24H', name: '24 Hours Watch Pass', durationDays: 1, priceRupees: 19, maxResolution: '720p', allowedDevicesLabel: '1 Device' },
  { plan: 'PASS_3D', name: '3 Days Watch Pass', durationDays: 3, priceRupees: 29, maxResolution: '720p', allowedDevicesLabel: '1 Device' },
  { plan: 'PASS_7D', name: '7 Days Watch Pass', durationDays: 7, priceRupees: 49, maxResolution: '1080p', allowedDevicesLabel: '1 Tablet + 1 TV' },
  { plan: 'PASS_15D', name: '15 Days Watch Pass', durationDays: 15, priceRupees: 89, maxResolution: '1080p', allowedDevicesLabel: '2 Tablets + 1 TV' },
];

const WALLET_DENOMINATIONS = [50, 100, 250, 500, 1000];

export const PublicPricingPage: React.FC<PublicPricingPageProps> = ({ onNavigate }) => {
  const {
    subscriptionPlans,
    watchPassPlans,
    defaultMoviePrice,
    defaultSeriesPrice,
    currencySymbol,
    isAuthenticated,
    openAuthModal,
    refreshMonetizationConfig,
  } = useApp();

  useEffect(() => {
    void refreshMonetizationConfig();
  }, []);

  const sym = currencySymbol || '₹';
  const activeSubs = subscriptionPlans.length > 0 ? subscriptionPlans : FALLBACK_SUBSCRIPTION_PLANS;
  const activePasses = watchPassPlans.length > 0 ? watchPassPlans : FALLBACK_WATCH_PASSES;
  const moviePrice = defaultMoviePrice > 0 ? defaultMoviePrice : 30;
  const seriesPrice = defaultSeriesPrice > 0 ? defaultSeriesPrice : 35;

  const handleSelectAction = () => {
    if (isAuthenticated) {
      onNavigate('plans');
    } else {
      onNavigate('discover');
      openAuthModal();
    }
  };

  return (
    <LegalPageLayout
      title="Pricing & Plans"
      subtitle="Transparent INR (₹) pricing for VIP Subscriptions, Watch Passes, Single-Title Unlocks, and Wallet Credits."
      activePath="/pricing"
      onNavigate={onNavigate}
    >
      {/* VIP Subscriptions */}
      <section style={{ marginBottom: '28px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
          <Crown size={20} color="#F5A623" />
          <h2 style={{ fontSize: '19px', fontWeight: 800, color: '#FFFFFF', margin: 0 }}>
            VIP Subscription Plans
          </h2>
        </div>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: '14px',
          }}
        >
          {activeSubs.map((plan) => {
            const isPopular = plan.id === '3_MONTHS' || ('popular' in plan && Boolean(plan.popular));
            return (
            <div
              key={plan.id}
              style={{
                padding: '18px',
                borderRadius: '14px',
                backgroundColor: isPopular ? 'rgba(245, 166, 35, 0.08)' : 'rgba(255, 255, 255, 0.03)',
                border: isPopular ? '1px solid rgba(245, 166, 35, 0.5)' : '1px solid rgba(255, 255, 255, 0.08)',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '12px',
              }}
            >
              <div>
                <div style={{ fontSize: '13px', fontWeight: 700, color: '#F5A623', marginBottom: '4px' }}>
                  {plan.name}
                </div>
                <div style={{ fontSize: '28px', fontWeight: 900, color: '#FFFFFF', lineHeight: 1.15 }}>
                  {sym}{plan.priceRupees}
                  <span style={{ fontSize: '12.5px', fontWeight: 500, color: '#9CA3AF', marginLeft: '6px' }}>
                    / {plan.durationDays} days
                  </span>
                </div>
                <ul style={{ listStyle: 'none', padding: 0, margin: '12px 0 0', fontSize: '13px', color: '#D1D5DB' }}>
                  <li style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '4px' }}>
                    <Check size={14} color="#22C55E" /> Unlimited catalog streaming
                  </li>
                  <li style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '4px' }}>
                    <Check size={14} color="#22C55E" /> Up to 1080p HD quality
                  </li>
                  <li style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Check size={14} color="#22C55E" /> Instant digital activation
                  </li>
                </ul>
              </div>
              <button
                type="button"
                onClick={handleSelectAction}
                style={{
                  width: '100%',
                  padding: '10px 14px',
                  borderRadius: '9px',
                  border: 'none',
                  backgroundColor: '#F5A623',
                  color: '#0E0E12',
                  fontSize: '13px',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                {isAuthenticated ? 'Choose Plan' : 'Sign In to Subscribe'}
              </button>
            </div>
            );
          })}
        </div>
      </section>

      {/* Watch Passes */}
      <section style={{ marginBottom: '28px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
          <Zap size={20} color="#F5A623" />
          <h2 style={{ fontSize: '19px', fontWeight: 800, color: '#FFFFFF', margin: 0 }}>
            Short-Term Watch Passes
          </h2>
        </div>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(195px, 1fr))',
            gap: '12px',
          }}
        >
          {activePasses.map((wp) => (
            <div
              key={wp.plan}
              style={{
                padding: '16px',
                borderRadius: '12px',
                backgroundColor: 'rgba(255, 255, 255, 0.03)',
                border: '1px solid rgba(255, 255, 255, 0.08)',
              }}
            >
              <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#FFFFFF', marginBottom: '4px' }}>
                {wp.name}
              </div>
              <div style={{ fontSize: '24px', fontWeight: 900, color: '#F5A623', marginBottom: '6px' }}>
                {sym}{wp.priceRupees}
              </div>
              <div style={{ fontSize: '12px', color: '#9CA3AF' }}>
                {wp.durationDays} {wp.durationDays === 1 ? 'Day' : 'Days'} • {wp.maxResolution || '1080p'} • {wp.allowedDevicesLabel || '1 Device'}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Single-Title Unlock & Wallet Top-Up */}
      <section
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
          gap: '14px',
          marginBottom: '24px',
        }}
      >
        <div
          style={{
            padding: '18px',
            borderRadius: '12px',
            backgroundColor: 'rgba(255, 255, 255, 0.03)',
            border: '1px solid rgba(255, 255, 255, 0.08)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
            <Film size={18} color="#F5A623" />
            <h3 style={{ fontSize: '16px', fontWeight: 800, color: '#FFFFFF', margin: 0 }}>
              Single-Title Watch Pass
            </h3>
          </div>
          <p style={{ fontSize: '13px', color: '#9CA3AF', margin: '0 0 10px' }}>
            Pay once to unlock an individual movie or complete web series without a monthly commitment:
          </p>
          <div style={{ fontSize: '14px', color: '#FFFFFF', fontWeight: 700 }}>
            Movies: <span style={{ color: '#F5A623' }}>{sym}{moviePrice}</span> &nbsp;|&nbsp; Web Series:{' '}
            <span style={{ color: '#F5A623' }}>{sym}{seriesPrice}</span>
          </div>
        </div>

        <div
          style={{
            padding: '18px',
            borderRadius: '12px',
            backgroundColor: 'rgba(255, 255, 255, 0.03)',
            border: '1px solid rgba(255, 255, 255, 0.08)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
            <Wallet size={18} color="#F5A623" />
            <h3 style={{ fontSize: '16px', fontWeight: 800, color: '#FFFFFF', margin: 0 }}>
              Wallet Top-Up Credits
            </h3>
          </div>
          <p style={{ fontSize: '13px', color: '#9CA3AF', margin: '0 0 10px' }}>
            Add instant wallet balance for one-tap unlocks across movies, series, and passes:
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            {WALLET_DENOMINATIONS.map((amt) => (
              <span
                key={amt}
                style={{
                  padding: '4px 10px',
                  borderRadius: '999px',
                  backgroundColor: 'rgba(245, 166, 35, 0.12)',
                  border: '1px solid rgba(245, 166, 35, 0.3)',
                  color: '#F5A623',
                  fontSize: '12.5px',
                  fontWeight: 700,
                }}
              >
                {sym}{amt}
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* Transparent Billing Notice */}
      <section
        style={{
          padding: '16px 18px',
          borderRadius: '12px',
          backgroundColor: 'rgba(34, 197, 94, 0.07)',
          border: '1px solid rgba(34, 197, 94, 0.25)',
          display: 'flex',
          alignItems: 'flex-start',
          gap: '12px',
        }}
      >
        <ShieldCheck size={20} color="#22C55E" style={{ flexShrink: 0, marginTop: '2px' }} />
        <div style={{ fontSize: '13.5px', color: '#E5E7EB' }}>
          <strong>Transparent Billing Policy:</strong> All listed prices are in Indian Rupees (<strong>INR ₹</strong>) and
          are inclusive of applicable taxes. Digital memberships, Watch Passes, and Wallet Credits are activated
          <strong> immediately upon payment confirmation</strong> with <strong>zero hidden charges</strong>.
        </div>
      </section>
    </LegalPageLayout>
  );
};
