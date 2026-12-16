import React, { useState, useEffect } from 'react';
import { useApp } from '../context/AppContext';
import { ContentItem } from '../types/content';
import { Film, Zap, Compass, Clock, RotateCcw, Play, CheckCircle2, Layers, XCircle, Crown, AlertTriangle } from 'lucide-react';

interface LibraryPageProps {
  onSelectItem: (item: ContentItem) => void;
  onNavigate: (tab: string) => void;
}

export function formatPassPlanName(p: any): string {
  const planType = (p.plan || p.plan_type || p.planType || '').toUpperCase();
  if (planType === 'PASS_24H' || planType === '24H' || planType === '1D') return '24-Hour Watch Pass';
  if (planType === 'PASS_3D' || planType === '3D') return '3-Day Watch Pass';
  if (planType === 'PASS_7D' || planType === '7D') return '7-Day Watch Pass';
  if (planType === 'PASS_15D' || planType === '15D') return '15-Day Watch Pass';
  if (planType === 'PASS_30D' || planType === '30D' || planType === 'MONTHLY') return 'VIP Monthly Plan';
  if (planType === '3_MONTHS') return '3-Month VIP Plan';
  if (planType === 'WEEKLY') return 'Weekly VIP Plan';
  if (planType === 'YEARLY' || planType === '365D') return 'Annual VIP Plan';
  if (p.plan_name || p.planName) return p.plan_name || p.planName;
  if (p.name && !p.content_id) return p.name;
  return 'All-Access Watch Pass';
}

function getUrgencyWindowMs(planCode: string): number {
  const code = planCode.toUpperCase();
  if (code === 'PASS_24H' || code === '24H' || code === '1D') return 6 * 60 * 60 * 1000;
  if (code === 'PASS_3D' || code === '3D') return 24 * 60 * 60 * 1000;
  return 48 * 60 * 60 * 1000;
}

function formatRemainingTime(remainingMs: number): string {
  const totalMinutes = Math.max(1, Math.floor(remainingMs / 60000));
  const totalHours = Math.floor(totalMinutes / 60);
  if (totalHours >= 24) {
    const days = Math.floor(totalHours / 24);
    const hours = totalHours % 24;
    return hours > 0 ? `${days}d ${hours}h left` : `${days}d left`;
  }
  if (totalHours >= 1) {
    const mins = totalMinutes % 60;
    return mins > 0 ? `${totalHours}h ${mins}m left` : `${totalHours}h left`;
  }
  return `${totalMinutes}m left`;
}

export const LibraryPage: React.FC<LibraryPageProps> = ({ onSelectItem, onNavigate }) => {
  const {
    purchases,
    catalog,
    openPurchaseModal,
    userWatchPasses,
    activeSubscription,
    hasActiveSubscription,
    openPlanSelector,
    openWatchPassModal,
    openSubscriptionModal,
  } = useApp();
  const activeCatalog = catalog || [];
  const [activeTab, setActiveTab] = useState<'all' | 'owned' | 'passes'>('all');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  const ownedItems = purchases
    .filter(p => !p.isExpired)
    .map((p): ContentItem | undefined => {
      const matched = activeCatalog.find(
        c =>
          c.id === p.contentId ||
          c.id === p.canonicalContentId ||
          (p.slug && (c as any).slug === p.slug) ||
          (p.tmdbId && String(c.tmdbId || (c as any).tmdb_id || '') === String(p.tmdbId))
      );
      if (matched) return matched;
      if (!p.title && !p.poster) return undefined;
      const isSeries = String(p.contentType || '').toLowerCase().includes('series') || String(p.contentId).includes('tv-');
      return {
        id: p.canonicalContentId || p.contentId,
        tmdbId: p.tmdbId,
        type: isSeries ? 'series' : 'movie',
        title: p.title || 'Unlocked Title',
        description: 'Unlocked 30-day access pass.',
        about: 'Unlocked 30-day access pass.',
        posterUrl: p.poster || '',
        backdropUrl: p.poster || '',
        releaseYear: new Date().getFullYear(),
        rating: 8.0,
        genres: [],
        language: 'Hindi',
        isFree: false,
        price: p.price || 0,
      };
    })
    .filter((c): c is ContentItem => c !== undefined);

  const combinedPasses: Array<{
    id: string;
    name: string;
    planCode: string;
    expiresAt?: string;
    isExpired: boolean;
    isVip?: boolean;
  }> = [
    ...(hasActiveSubscription && activeSubscription
      ? [{
          id: activeSubscription.id || 'vip-sub',
          name: formatPassPlanName({ plan: activeSubscription.plan }),
          planCode: String(activeSubscription.plan || 'MONTHLY').toUpperCase(),
          expiresAt: activeSubscription.end_date,
          isExpired: false,
          isVip: true,
        }]
      : []),
    ...(userWatchPasses.activePasses || []).map((p: any, idx: number) => ({
      id: p.id || `active-pass-${idx}`,
      name: formatPassPlanName(p),
      planCode: String(p.plan || p.plan_type || p.planType || 'PASS_7D').toUpperCase(),
      expiresAt: p.expires_at || p.expiresAt,
      isExpired: false,
    })),
    ...(userWatchPasses.expiredPasses || []).map((p: any, idx: number) => ({
      id: p.id || `expired-pass-${idx}`,
      name: formatPassPlanName(p),
      planCode: String(p.plan || p.plan_type || p.planType || 'PASS_7D').toUpperCase(),
      expiresAt: p.expires_at || p.expiresAt,
      isExpired: true,
    })),
  ];

  const tabs = [
    { id: 'all', label: 'All', count: ownedItems.length + combinedPasses.length, icon: Layers },
    { id: 'owned', label: 'My Purchases', count: ownedItems.length, icon: Film },
    { id: 'passes', label: 'My Passes', count: combinedPasses.length, icon: Zap },
  ];

  const handleRenewPass = (pass: { planCode: string; isVip?: boolean }) => {
    if (pass.isVip || ['MONTHLY', '3_MONTHS', 'YEARLY', 'WEEKLY'].includes(pass.planCode)) {
      const subPlan = (['MONTHLY', '3_MONTHS', 'YEARLY', 'WEEKLY'].includes(pass.planCode) ? pass.planCode : 'MONTHLY') as 'MONTHLY' | '3_MONTHS' | 'YEARLY' | 'WEEKLY';
      openSubscriptionModal(subPlan, 'pay');
      return;
    }
    const passPlan = (['PASS_24H', 'PASS_3D', 'PASS_7D', 'PASS_15D'].includes(pass.planCode) ? pass.planCode : 'PASS_7D') as 'PASS_24H' | 'PASS_3D' | 'PASS_7D' | 'PASS_15D';
    openWatchPassModal(null, passPlan, 'pay');
  };

  const renderPurchaseCards = () => (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
        gap: '12px'
      }}
    >
      {ownedItems.map(item => {
        const purchase = purchases.find(p => p.contentId === item.id);
        const countdown = (() => {
          if (!purchase?.expiresAt) {
            return { label: '30d left', isExpired: Boolean(purchase?.isExpired), isUrgent: false };
          }
          const exp = new Date(purchase.expiresAt).getTime();
          const diffMs = exp - nowMs;
          if (purchase.isExpired || diffMs <= 0) {
            return { label: 'Expired', isExpired: true, isUrgent: true };
          }
          const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
          const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
          if (diffDays >= 1) return { label: `${diffDays}d left`, isExpired: false, isUrgent: false };
          if (diffHours >= 1) return { label: `${diffHours}h left`, isExpired: false, isUrgent: true };
          return { label: `${Math.max(1, Math.floor(diffMs / 60000))}m left`, isExpired: false, isUrgent: true };
        })();

        const isExpired = countdown.isExpired;

        return (
          <div
            key={item.id}
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderRadius: '12px',
              border: isExpired
                ? '1px solid rgba(239, 68, 68, 0.35)'
                : '1px solid rgba(255, 255, 255, 0.1)',
              padding: '10px',
              display: 'flex',
              alignItems: 'center',
              gap: '12px',
              boxShadow: '0 4px 14px rgba(0,0,0,0.3)'
            }}
          >
            <div
              onClick={() => (isExpired ? openPurchaseModal(item) : onSelectItem(item))}
              className="w-24 sm:w-28"
              style={{
                position: 'relative',
                aspectRatio: '2 / 3',
                maxHeight: '144px',
                flexShrink: 0,
                borderRadius: '8px',
                overflow: 'hidden',
                cursor: 'pointer',
                backgroundColor: '#12121A'
              }}
            >
              <img
                src={item.posterUrl || item.backdropUrl}
                alt={item.title}
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  filter: isExpired ? 'grayscale(0.75) brightness(0.6)' : 'none'
                }}
              />
            </div>

            <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '2px 7px',
                    borderRadius: '999px',
                    fontSize: '10px',
                    fontWeight: 700,
                    marginBottom: '4px',
                    backgroundColor: isExpired ? 'rgba(239, 68, 68, 0.2)' : 'rgba(16, 185, 129, 0.18)',
                    color: isExpired ? '#F87171' : '#34D399'
                  }}
                >
                  <Clock size={10} />
                  <span>{countdown.label}</span>
                </span>
                <h4
                  onClick={() => (isExpired ? openPurchaseModal(item) : onSelectItem(item))}
                  style={{
                    fontSize: '14px',
                    fontWeight: 700,
                    color: '#FFFFFF',
                    margin: 0,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis'
                  }}
                >
                  {item.title}
                </h4>
              </div>

              {isExpired ? (
                <button
                  onClick={() => openPurchaseModal(item)}
                  style={{
                    padding: '6px 10px',
                    borderRadius: '8px',
                    backgroundColor: 'var(--brand-gold)',
                    color: '#0E0E12',
                    border: 'none',
                    fontWeight: 800,
                    fontSize: '11.5px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '5px',
                    cursor: 'pointer'
                  }}
                >
                  <RotateCcw size={12} />
                  <span>Renew</span>
                </button>
              ) : (
                <button
                  onClick={() => onSelectItem(item)}
                  style={{
                    padding: '6px 10px',
                    borderRadius: '8px',
                    backgroundColor: 'rgba(255, 255, 255, 0.1)',
                    color: '#FFFFFF',
                    border: '1px solid rgba(255, 255, 255, 0.16)',
                    fontWeight: 700,
                    fontSize: '11.5px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '5px',
                    cursor: 'pointer'
                  }}
                >
                  <Play size={12} fill="#FFFFFF" />
                  <span>Watch Now</span>
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );

  const renderPassCards = () => (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(255px, 1fr))',
        gap: '12px'
      }}
    >
      {combinedPasses.map(pass => {
        const expMs = pass.expiresAt ? new Date(pass.expiresAt).getTime() : 0;
        const remainingMs = expMs > 0 ? expMs - nowMs : 0;
        const isActiveWithTime = !pass.isExpired && expMs > 0 && remainingMs > 0;
        const isUrgent = isActiveWithTime && remainingMs <= getUrgencyWindowMs(pass.planCode);
        const isFinalHour = isActiveWithTime && remainingMs <= 60 * 60 * 1000;
        const remainingLabel = isActiveWithTime ? formatRemainingTime(remainingMs) : null;

        const formattedDate = pass.expiresAt
          ? new Date(pass.expiresAt).toLocaleString('en-IN', {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            })
          : null;

        return (
          <div
            key={pass.id}
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderRadius: '12px',
              border: isUrgent
                ? '1px solid rgba(239, 68, 68, 0.45)'
                : pass.isExpired
                ? '1px solid rgba(255, 255, 255, 0.1)'
                : '1px solid rgba(16, 185, 129, 0.4)',
              padding: '12px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap' }}>
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  fontSize: '11px',
                  fontWeight: 700,
                  padding: '2px 8px',
                  borderRadius: '999px',
                  backgroundColor: pass.isExpired ? 'rgba(239, 68, 68, 0.16)' : 'rgba(16, 185, 129, 0.18)',
                  color: pass.isExpired ? '#F87171' : '#34D399'
                }}
              >
                {pass.isExpired ? (
                  <XCircle size={12} />
                ) : pass.isVip ? (
                  <Crown size={12} />
                ) : (
                  <CheckCircle2 size={12} />
                )}
                <span>{pass.isExpired ? 'Expired' : 'Active'}</span>
              </span>

              {remainingLabel && (
                isUrgent ? (
                  <span
                    className={isFinalHour ? 'animate-pulse' : undefined}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      fontSize: '10.5px',
                      fontWeight: 700,
                      padding: '2px 8px',
                      borderRadius: '999px',
                      backgroundColor: 'rgba(239, 68, 68, 0.15)',
                      border: '1px solid rgba(239, 68, 68, 0.4)',
                      color: '#F87171',
                    }}
                  >
                    <AlertTriangle size={11} />
                    <span>{remainingLabel}</span>
                  </span>
                ) : (
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      fontSize: '10.5px',
                      fontWeight: 600,
                      padding: '2px 8px',
                      borderRadius: '999px',
                      backgroundColor: 'rgba(255, 255, 255, 0.07)',
                      border: '1px solid rgba(255, 255, 255, 0.14)',
                      color: '#D1D5DB',
                    }}
                  >
                    <Clock size={11} />
                    <span>{remainingLabel}</span>
                  </span>
                )
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
              <div style={{ minWidth: 0 }}>
                <h4 style={{ fontSize: '15px', fontWeight: 700, color: '#FFFFFF', margin: '0 0 2px' }}>
                  {pass.name}
                </h4>
                {formattedDate && (
                  <div style={{ fontSize: '11.5px', color: '#9CA3AF' }}>
                    {pass.isExpired ? `Expired on ${formattedDate}` : `Valid till ${formattedDate}`}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => handleRenewPass(pass)}
                style={{
                  flexShrink: 0,
                  padding: '6px 10px',
                  borderRadius: '8px',
                  backgroundColor: isUrgent || pass.isExpired ? 'var(--brand-gold, #F5C518)' : 'rgba(255, 255, 255, 0.08)',
                  color: isUrgent || pass.isExpired ? '#0E0E12' : '#FFFFFF',
                  border: isUrgent || pass.isExpired ? 'none' : '1px solid rgba(255, 255, 255, 0.16)',
                  fontSize: '11.5px',
                  fontWeight: 800,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                <RotateCcw size={11} />
                <span>Renew</span>
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );

  return (
    <div style={{ padding: '20px', maxWidth: 'var(--max-width)', margin: '0 auto' }}>
      <div style={{ marginBottom: '14px' }}>
        <h1
          style={{
            fontSize: 'clamp(24px, 3.6vw, 32px)',
            fontWeight: 800,
            color: '#FFFFFF',
            letterSpacing: '-0.02em',
            margin: 0
          }}
        >
          My Library
        </h1>
      </div>

      {/* Compact Filter Tabs: All -> My Purchases -> My Passes */}
      <div
        className="no-scrollbar scrollbar-none"
        style={{
          display: 'flex',
          gap: '8px',
          overflowX: 'auto',
          paddingBottom: '10px',
          marginBottom: '18px',
          borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
          scrollbarWidth: 'none',
          msOverflowStyle: 'none'
        }}
      >
        {tabs.map(tab => {
          const Icon = tab.icon;
          const isSelected = activeTab === tab.id;

          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 12px',
                borderRadius: '8px',
                fontSize: '12px',
                fontWeight: 600,
                backgroundColor: isSelected ? 'var(--brand-gold)' : 'rgba(255, 255, 255, 0.06)',
                color: isSelected ? '#0E0E12' : 'var(--text-secondary)',
                border: isSelected ? '1px solid var(--brand-gold)' : '1px solid rgba(255, 255, 255, 0.1)',
                whiteSpace: 'nowrap',
                cursor: 'pointer',
                transition: 'all var(--transition-fast)'
              }}
            >
              <Icon size={13} />
              <span>{tab.label}</span>
              <span
                style={{
                  padding: '1px 6px',
                  borderRadius: '9999px',
                  fontSize: '10.5px',
                  fontWeight: 700,
                  backgroundColor: isSelected ? 'rgba(0, 0, 0, 0.18)' : 'rgba(255, 255, 255, 0.12)',
                  color: isSelected ? '#0E0E12' : '#FFFFFF'
                }}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Tab: All */}
      {activeTab === 'all' && (
        ownedItems.length > 0 || combinedPasses.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {combinedPasses.length > 0 && (
              <div>
                <h3 style={{ fontSize: '13px', fontWeight: 700, color: '#9CA3AF', textTransform: 'uppercase', letterSpacing: '0.05em', margin: '0 0 10px' }}>
                  Passes &amp; Plans
                </h3>
                {renderPassCards()}
              </div>
            )}
            {ownedItems.length > 0 && (
              <div>
                <h3 style={{ fontSize: '13px', fontWeight: 700, color: '#9CA3AF', textTransform: 'uppercase', letterSpacing: '0.05em', margin: '0 0 10px' }}>
                  Purchased Titles
                </h3>
                {renderPurchaseCards()}
              </div>
            )}
          </div>
        ) : (
          <div
            style={{
              textAlign: 'center',
              padding: '48px 20px',
              backgroundColor: 'rgba(22, 22, 34, 0.35)',
              borderRadius: '16px',
              border: '1px dashed rgba(255, 255, 255, 0.12)',
              maxWidth: '460px',
              margin: '28px auto'
            }}
          >
            <h3 style={{ fontSize: '18px', fontWeight: 800, color: '#FFFFFF', marginBottom: '8px' }}>
              Your Library Is Empty
            </h3>
            <p style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.5, marginBottom: '18px' }}>
              Purchased movies, Watch Passes, and VIP plans will appear here.
            </p>
            <button onClick={() => onNavigate('discover')} className="btn btn-primary btn-sm">
              <Compass size={16} />
              <span>Explore Discover</span>
            </button>
          </div>
        )
      )}

      {/* Tab: My Purchases */}
      {activeTab === 'owned' && (
        ownedItems.length > 0 ? (
          renderPurchaseCards()
        ) : (
          <div
            style={{
              textAlign: 'center',
              padding: '48px 20px',
              backgroundColor: 'rgba(22, 22, 34, 0.35)',
              borderRadius: '16px',
              border: '1px dashed rgba(255, 255, 255, 0.12)',
              maxWidth: '460px',
              margin: '28px auto'
            }}
          >
            <Film size={28} color="var(--brand-gold)" style={{ margin: '0 auto 10px' }} />
            <h3 style={{ fontSize: '18px', fontWeight: 800, color: '#FFFFFF', marginBottom: '8px' }}>
              No Purchased Titles Yet
            </h3>
            <button onClick={() => onNavigate('discover')} className="btn btn-primary btn-sm">
              <Compass size={16} />
              <span>Explore Discover</span>
            </button>
          </div>
        )
      )}

      {/* Tab: My Passes */}
      {activeTab === 'passes' && (
        combinedPasses.length > 0 ? (
          renderPassCards()
        ) : (
          <div
            style={{
              textAlign: 'center',
              padding: '48px 20px',
              backgroundColor: 'rgba(22, 22, 34, 0.35)',
              borderRadius: '16px',
              border: '1px dashed rgba(255, 255, 255, 0.12)',
              maxWidth: '460px',
              margin: '28px auto'
            }}
          >
            <Zap size={28} color="#10B981" style={{ margin: '0 auto 10px' }} />
            <h3 style={{ fontSize: '18px', fontWeight: 800, color: '#FFFFFF', marginBottom: '12px' }}>
              No Active Watch Passes
            </h3>
            <button onClick={() => openPlanSelector()} className="btn btn-primary btn-sm">
              <Zap size={15} />
              <span>Explore Watch Passes &amp; VIP</span>
            </button>
          </div>
        )
      )}
    </div>
  );
};
