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
      className="fixed inset-0 z-[1050] bg-black/85 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      style={{ overscrollBehavior: 'contain' }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-2xl border border-amber-400/40 bg-[#12121a] p-5 sm:p-6 shadow-2xl relative"
      >
        <button
          type="button"
          onClick={closeUpgradeOffer}
          aria-label="Close"
          className="absolute top-4 right-4 p-2 rounded-full bg-white/5 hover:bg-white/15 text-white/70"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Top Badge & Timer */}
        <div className="flex flex-wrap items-center gap-2 mb-3">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[11px] font-extrabold uppercase tracking-wider">
            <Sparkles className="w-3.5 h-3.5" />
            Smart Upgrade Discount Unlocked
          </span>
          {secondsLeft > 0 && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/15 border border-amber-500/35 text-amber-300 text-[11px] font-bold">
              <Clock className="w-3.5 h-3.5" />
              Expires in {formatCountdown(secondsLeft)}
            </span>
          )}
        </div>

        <h3 className="text-xl sm:text-2xl font-black text-white leading-snug">
          {upgradeOfferStatus.headlineText}
        </h3>
        <p className="text-xs sm:text-sm text-white/70 mt-1.5 leading-relaxed">
          {upgradeOfferStatus.subtext}{' '}
          {upgradeOfferStatus.purchaseTitle
            ? `Your recent unlock (${upgradeOfferStatus.purchaseTitle}) saved you ${currencySymbol}${upgradeOfferStatus.discountRupees}!`
            : ''}
        </p>

        {/* Side-by-Side Comparison */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-5">
          {/* Left: Comparison Short Pass */}
          <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-white/60 flex items-center gap-1">
                  <Zap className="w-3.5 h-3.5 text-sky-400" />
                  Short Pass
                </span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-white/10 text-white/60">
                  7 DAYS ONLY
                </span>
              </div>
              <div className="text-base font-extrabold text-white mt-2">
                {upgradeOfferStatus.comparisonPassName}
              </div>
              <div className="text-2xl font-black text-white/80 mt-1">
                {currencySymbol}{upgradeOfferStatus.comparisonPassPriceRupees}
              </div>
              <ul className="mt-3 space-y-1.5 text-xs text-white/60">
                <li>• Expires in 7 days</li>
                <li>• Standard Watch Pass</li>
              </ul>
            </div>
          </div>

          {/* Right: Discounted Monthly VIP */}
          <div className="rounded-xl border-2 border-amber-400 bg-amber-500/10 p-4 flex flex-col justify-between relative">
            <span className="absolute -top-2.5 right-3 px-2.5 py-0.5 rounded-full bg-amber-400 text-black text-[10px] font-black uppercase">
              ₹{upgradeOfferStatus.discountRupees} DEDUCTED
            </span>
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1">
                <Crown className="w-3.5 h-3.5" />
                Best Value Upgrade
              </div>
              <div className="text-base font-extrabold text-white mt-2">
                {upgradeOfferStatus.targetPlanName}
              </div>
              <div className="flex items-baseline gap-2 mt-1">
                <span className="text-3xl font-black text-amber-300">
                  {currencySymbol}{upgradeOfferStatus.finalVipPriceRupees}
                </span>
                <del className="text-sm font-bold text-white/45">
                  {currencySymbol}{upgradeOfferStatus.originalVipPriceRupees}
                </del>
              </div>
              <ul className="mt-3 space-y-1.5 text-xs text-white/90">
                <li className="flex items-center gap-1.5">
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  30 Full Days All Movies &amp; Series
                </li>
                <li className="flex items-center gap-1.5">
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  Full HD &amp; Offline Downloads
                </li>
              </ul>
            </div>
          </div>
        </div>

        {/* Actions */}
        <div className="mt-5 flex flex-col sm:flex-row gap-2.5">
          <button
            type="button"
            onClick={() => {
              closeUpgradeOffer();
              openSubscriptionModal(upgradeOfferStatus.targetPlanId, 'pay');
            }}
            className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-black font-black text-sm transition-colors"
          >
            <Crown className="w-4 h-4" />
            <span>
              Upgrade Now for {currencySymbol}{upgradeOfferStatus.finalVipPriceRupees}
            </span>
            <ArrowRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={closeUpgradeOffer}
            className="px-4 py-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-white/75"
          >
            Maybe Later
          </button>
        </div>
      </div>
    </div>
  );
};
