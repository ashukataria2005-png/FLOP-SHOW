import React, { useEffect, useState } from 'react';
import { ArrowRight, Check, Clock, Crown, Sparkles, X, Zap } from 'lucide-react';
import { useApp } from '../../context/AppContext';

function formatCountdown(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  return `${String(hrs).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
}

export const UpgradeOfferModal: React.FC = () => {
  const {
    isUpgradeOfferOpen,
    closeUpgradeOffer,
    upgradeOfferStatus,
    openSubscriptionModal,
    currencySymbol,
  } = useApp();

  const [secondsLeft, setSecondsLeft] = useState<number>(0);

  useEffect(() => {
    if (!upgradeOfferStatus?.eligible) {
      setSecondsLeft(0);
      return;
    }
    const computeRemaining = () => {
      if (upgradeOfferStatus.offerExpiresAt) {
        const diff = Math.floor(
          (new Date(upgradeOfferStatus.offerExpiresAt).getTime() - Date.now()) / 1000
        );
        return Math.max(0, diff);
      }
      return Math.max(0, Number(upgradeOfferStatus.remainingSeconds || 0));
    };

    setSecondsLeft(computeRemaining());
    const id = window.setInterval(() => {
      setSecondsLeft(computeRemaining());
    }, 1000);
    return () => window.clearInterval(id);
  }, [upgradeOfferStatus?.eligible, upgradeOfferStatus?.offerExpiresAt, upgradeOfferStatus?.remainingSeconds]);

  if (!isUpgradeOfferOpen || !upgradeOfferStatus?.eligible) {
    return null;
  }

  return (
    <div
      onClick={closeUpgradeOffer}
      className="modal-backdrop"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1050,
        backgroundColor: 'rgba(0, 0, 0, 0.86)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '14px',
        overflowY: 'auto',
        overscrollBehavior: 'contain',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '580px',
          borderRadius: '20px',
          border: '1px solid rgba(245, 197, 24, 0.4)',
          backgroundColor: '#12121A',
          padding: '24px',
          boxShadow: '0 24px 80px rgba(0, 0, 0, 0.9)',
          position: 'relative',
          color: '#FFFFFF',
          boxSizing: 'border-box',
        }}
      >
        <button
          type="button"
          onClick={closeUpgradeOffer}
          aria-label="Close"
          style={{
            position: 'absolute',
            top: '16px',
            right: '16px',
            width: '32px',
            height: '32px',
            borderRadius: '9999px',
            backgroundColor: 'rgba(255, 255, 255, 0.07)',
            border: '1px solid rgba(255, 255, 255, 0.12)',
            color: '#D1D5DB',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          <X size={16} />
        </button>

        {/* Top Badge & Timer */}
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', marginBottom: '12px', paddingRight: '32px' }}>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '4px 10px',
              borderRadius: '9999px',
              backgroundColor: 'rgba(16, 185, 129, 0.18)',
              border: '1px solid rgba(16, 185, 129, 0.4)',
              color: '#34D399',
              fontSize: '11px',
              fontWeight: 800,
              textTransform: 'uppercase',
            }}
          >
            <Sparkles size={13} />
            <span>Smart Upgrade Discount Unlocked</span>
          </span>
          {secondsLeft > 0 && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '4px 10px',
                borderRadius: '9999px',
                backgroundColor: 'rgba(245, 197, 24, 0.15)',
                border: '1px solid rgba(245, 197, 24, 0.35)',
                color: '#FDE047',
                fontSize: '11px',
                fontWeight: 700,
              }}
            >
              <Clock size={13} />
              <span>Expires in {formatCountdown(secondsLeft)}</span>
            </span>
          )}
        </div>

        <h3 style={{ fontSize: 'clamp(19px, 3vw, 24px)', fontWeight: 900, color: '#FFFFFF', lineHeight: 1.25, margin: 0 }}>
          {upgradeOfferStatus.headlineText}
        </h3>
        <p style={{ fontSize: '13px', color: '#D1D5DB', marginTop: '6px', marginBottom: 0, lineHeight: 1.5 }}>
          {upgradeOfferStatus.subtext}{' '}
          {upgradeOfferStatus.purchaseTitle
            ? `Your recent unlock (${upgradeOfferStatus.purchaseTitle}) saved you ${currencySymbol}${upgradeOfferStatus.discountRupees}!`
            : ''}
        </p>

        {/* Side-by-Side Comparison */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: '12px',
            marginTop: '20px',
          }}
        >
          {/* Left: Comparison Short Pass */}
          <div
            style={{
              borderRadius: '14px',
              border: '1px solid rgba(255, 255, 255, 0.1)',
              backgroundColor: 'rgba(255, 255, 255, 0.03)',
              padding: '16px',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
            }}
          >
            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                <span style={{ fontSize: '11px', fontWeight: 800, textTransform: 'uppercase', color: '#9CA3AF', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                  <Zap size={13} color="#38BDF8" />
                  <span>Short Pass</span>
                </span>
                <span style={{ fontSize: '10px', fontWeight: 800, padding: '2px 7px', borderRadius: '5px', backgroundColor: 'rgba(255,255,255,0.1)', color: '#D1D5DB' }}>
                  7 DAYS ONLY
                </span>
              </div>
              <div style={{ fontSize: '16px', fontWeight: 800, color: '#FFFFFF', marginTop: '8px' }}>
                {upgradeOfferStatus.comparisonPassName}
              </div>
              <div style={{ fontSize: '26px', fontWeight: 900, color: '#E5E7EB', marginTop: '4px' }}>
                {currencySymbol}{upgradeOfferStatus.comparisonPassPriceRupees}
              </div>
              <ul style={{ margin: '12px 0 0', padding: 0, listStyle: 'none', fontSize: '12px', color: '#9CA3AF', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <li>• Expires in 7 days</li>
                <li>• Standard Watch Pass</li>
              </ul>
            </div>
          </div>

          {/* Right: Discounted Monthly VIP */}
          <div
            style={{
              borderRadius: '14px',
              border: '2px solid #F5C518',
              backgroundColor: 'rgba(245, 197, 24, 0.09)',
              padding: '16px',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              position: 'relative',
            }}
          >
            <span
              style={{
                position: 'absolute',
                top: '-10px',
                right: '12px',
                padding: '2px 10px',
                borderRadius: '9999px',
                backgroundColor: '#F5C518',
                color: '#000000',
                fontSize: '10px',
                fontWeight: 900,
                textTransform: 'uppercase',
              }}
            >
              ₹{upgradeOfferStatus.discountRupees} DEDUCTED
            </span>
            <div>
              <div style={{ fontSize: '11px', fontWeight: 800, textTransform: 'uppercase', color: '#FDE047', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <Crown size={13} />
                <span>Best Value Upgrade</span>
              </div>
              <div style={{ fontSize: '16px', fontWeight: 800, color: '#FFFFFF', marginTop: '8px' }}>
                {upgradeOfferStatus.targetPlanName}
              </div>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px', marginTop: '4px' }}>
                <span style={{ fontSize: '30px', fontWeight: 900, color: '#FDE047' }}>
                  {currencySymbol}{upgradeOfferStatus.finalVipPriceRupees}
                </span>
                <del style={{ fontSize: '14px', fontWeight: 700, color: '#9CA3AF' }}>
                  {currencySymbol}{upgradeOfferStatus.originalVipPriceRupees}
                </del>
              </div>
              <ul style={{ margin: '12px 0 0', padding: 0, listStyle: 'none', fontSize: '12px', color: '#F3F4F6', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <li style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Check size={14} color="#34D399" />
                  <span>30 Full Days All Movies &amp; Series</span>
                </li>
                <li style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Check size={14} color="#34D399" />
                  <span>Full HD &amp; Offline Downloads</span>
                </li>
              </ul>
            </div>
          </div>
        </div>

        {/* Actions */}
        <div style={{ marginTop: '20px', display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
          <button
            type="button"
            onClick={() => {
              closeUpgradeOffer();
              openSubscriptionModal(upgradeOfferStatus.targetPlanId, 'pay');
            }}
            style={{
              flex: '1 1 240px',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              padding: '13px 18px',
              borderRadius: '12px',
              backgroundColor: '#F5C518',
              color: '#000000',
              fontWeight: 900,
              fontSize: '14px',
              border: 'none',
              cursor: 'pointer',
            }}
          >
            <Crown size={16} />
            <span>
              Upgrade Now for {currencySymbol}{upgradeOfferStatus.finalVipPriceRupees}
            </span>
            <ArrowRight size={16} />
          </button>
          <button
            type="button"
            onClick={closeUpgradeOffer}
            style={{
              padding: '13px 18px',
              borderRadius: '12px',
              backgroundColor: 'rgba(255, 255, 255, 0.06)',
              border: '1px solid rgba(255, 255, 255, 0.14)',
              fontSize: '12.5px',
              fontWeight: 700,
              color: '#D1D5DB',
              cursor: 'pointer',
            }}
          >
            Maybe Later
          </button>
        </div>
      </div>
    </div>
  );
};
