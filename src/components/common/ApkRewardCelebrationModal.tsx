import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  Gift,
  Instagram,
  Loader2,
  Send,
  Share2,
  Sparkles,
  X,
  Youtube,
} from 'lucide-react';
import { api, RewardPopupConfig } from '../../services/api';
import { useApp } from '../../context/AppContext';
import { openExternalSocialUrl } from '../../utils/socials';

interface SocialPlatformCard {
  platform: 'instagram' | 'youtube' | 'telegram' | 'facebook';
  label: string;
  enabled: boolean;
  rewardType: string;
  planId: string;
  rewardLabel: string;
  validityDisplay: string;
  actionUrl: string;
  claimed: boolean;
  claimStatus: string | null;
  handleOrId: string | null;
}

const PLATFORM_META: Record<
  SocialPlatformCard['platform'],
  { color: string; bg: string; placeholder: string }
> = {
  instagram: {
    color: '#F472B6',
    bg: 'rgba(244, 114, 182, 0.14)',
    placeholder: 'Your Instagram @username',
  },
  youtube: {
    color: '#F87171',
    bg: 'rgba(248, 113, 113, 0.14)',
    placeholder: 'Your YouTube @handle',
  },
  telegram: {
    color: '#38BDF8',
    bg: 'rgba(56, 189, 248, 0.14)',
    placeholder: 'Your Telegram @username',
  },
  facebook: {
    color: '#60A5FA',
    bg: 'rgba(96, 165, 250, 0.14)',
    placeholder: 'Your Facebook profile name / ID',
  },
};

function renderPlatformIcon(platform: SocialPlatformCard['platform']) {
  const color = PLATFORM_META[platform].color;
  if (platform === 'instagram') return <Instagram size={18} color={color} />;
  if (platform === 'youtube') return <Youtube size={18} color={color} />;
  if (platform === 'telegram') return <Send size={18} color={color} />;
  return <Share2 size={18} color={color} />;
}

export const ApkRewardCelebrationModal: React.FC = () => {
  const {
    isApkRewardModalOpen,
    apkRewardMessage,
    apkRewardMeta,
    rewardPopupConfig,
    closeApkRewardModal,
    refreshWatchPassStatus,
    refreshSubscriptionStatus,
    syncPurchases,
    showToast,
  } = useApp();

  const [loading, setLoading] = useState(false);
  const [platforms, setPlatforms] = useState<SocialPlatformCard[]>([]);
  const [handles, setHandles] = useState<Record<string, string>>({});
  const [claimingPlatform, setClaimingPlatform] = useState<string | null>(null);
  const [livePopupConfig, setLivePopupConfig] = useState<RewardPopupConfig>(rewardPopupConfig);
  const [countdownSeconds, setCountdownSeconds] = useState<number | null>(null);
  const [socialBannerMsg, setSocialBannerMsg] = useState<string | null>(null);

  useEffect(() => {
    setLivePopupConfig(apkRewardMeta?.popupConfig || rewardPopupConfig);
  }, [apkRewardMeta, rewardPopupConfig]);

  const loadSocialTasks = async () => {
    setLoading(true);
    try {
      const res = await api.rewards.getSocialStatus();
      if (Array.isArray(res?.platforms)) {
        setPlatforms(res.platforms);
      }
      if (res?.popupConfig) {
        setLivePopupConfig(res.popupConfig);
      }
    } catch {
      // ignore cleanly
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isApkRewardModalOpen) {
      setSocialBannerMsg(null);
      void loadSocialTasks();
    } else {
      setCountdownSeconds(null);
    }
  }, [isApkRewardModalOpen]);

  // Honor Admin Popup Timing config: Manual Close Only (default) OR Auto-Close After Timer
  useEffect(() => {
    if (!isApkRewardModalOpen) {
      setCountdownSeconds(null);
      return;
    }
    if (livePopupConfig.closeMode !== 'timer') {
      setCountdownSeconds(null);
      return;
    }
    const total = Math.min(60, Math.max(5, Number(livePopupConfig.autoCloseSeconds) || 15));
    setCountdownSeconds(total);

    const interval = window.setInterval(() => {
      setCountdownSeconds((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          window.clearInterval(interval);
          closeApkRewardModal();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(interval);
  }, [isApkRewardModalOpen, livePopupConfig.closeMode, livePopupConfig.autoCloseSeconds]);

  if (!isApkRewardModalOpen || typeof document === 'undefined') {
    return null;
  }

  const isManualOnly = livePopupConfig.closeMode !== 'timer';

  const handleClaim = async (plat: SocialPlatformCard['platform']) => {
    const raw = (handles[plat] || '').trim();
    if (raw.length < 2) {
      showToast('Enter your handle or username to claim the reward.', 'error');
      return;
    }
    setClaimingPlatform(plat);
    try {
      const res = await api.rewards.claimSocial(plat, raw);
      setSocialBannerMsg(res.message || 'Social reward activated!');
      await Promise.allSettled([
        loadSocialTasks(),
        refreshWatchPassStatus(),
        refreshSubscriptionStatus(),
        syncPurchases(),
      ]);
    } catch (err: any) {
      showToast(err?.message || 'Unable to claim social reward.', 'error');
    } finally {
      setClaimingPlatform(null);
    }
  };

  const enabledPlatforms = platforms.filter((p) => p.enabled);
  const activePlanLabel = apkRewardMeta?.rewardLabel || '24-Hour Watchpass';
  const activeValidity = apkRewardMeta?.validityDisplay || '24 Hours';

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Free Reward Activated"
      onClick={isManualOnly ? undefined : closeApkRewardModal}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9800,
        backgroundColor: 'rgba(4, 4, 9, 0.86)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
        overflowY: 'auto',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '480px',
          maxHeight: '90vh',
          overflowY: 'auto',
          borderRadius: '20px',
          background: 'linear-gradient(170deg, #171725 0%, #0C0C12 100%)',
          border: '1px solid rgba(245, 197, 24, 0.42)',
          boxShadow: '0 26px 70px rgba(0, 0, 0, 0.9)',
          padding: '22px',
          color: '#FFFFFF',
          position: 'relative',
          boxSizing: 'border-box',
        }}
      >
        <button
          type="button"
          onClick={closeApkRewardModal}
          aria-label="Close Reward Modal"
          style={{
            position: 'absolute',
            top: '14px',
            right: '14px',
            width: '32px',
            height: '32px',
            borderRadius: '50%',
            backgroundColor: 'rgba(255, 255, 255, 0.08)',
            border: '1px solid rgba(255, 255, 255, 0.14)',
            color: '#D1D5DB',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          <X size={16} />
        </button>

        {/* Celebration Hero Banner */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            textAlign: 'center',
            paddingBottom: '16px',
            borderBottom: '1px solid rgba(255, 255, 255, 0.09)',
          }}
        >
          <div
            style={{
              width: '54px',
              height: '54px',
              borderRadius: '16px',
              background: 'linear-gradient(135deg, #34D399 0%, #10B981 100%)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: '12px',
              boxShadow: '0 10px 26px rgba(16, 185, 129, 0.35)',
            }}
          >
            <Gift size={26} color="#042F2E" />
          </div>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '3px 10px',
              borderRadius: '999px',
              backgroundColor: 'rgba(16, 185, 129, 0.16)',
              border: '1px solid rgba(16, 185, 129, 0.38)',
              color: '#34D399',
              fontSize: '10.5px',
              fontWeight: 800,
              letterSpacing: '0.04em',
              textTransform: 'uppercase',
              marginBottom: '8px',
            }}
          >
            <Sparkles size={12} />
            <span>APP WELCOME REWARD UNLOCKED</span>
          </span>
          <h2 style={{ fontSize: '20px', fontWeight: 900, margin: 0, lineHeight: 1.22, color: '#FFFFFF' }}>
            {apkRewardMessage || 'Your free reward has been activated!'}
          </h2>
          <div
            style={{
              marginTop: '10px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '6px 14px',
              borderRadius: '10px',
              backgroundColor: 'rgba(245, 197, 24, 0.14)',
              border: '1px solid rgba(245, 197, 24, 0.35)',
              color: '#FDE047',
              fontSize: '12.5px',
              fontWeight: 800,
            }}
          >
            <Clock size={14} />
            <span>
              {activePlanLabel} • {activeValidity}
            </span>
          </div>
          <p style={{ fontSize: '12.5px', color: '#9CA3AF', margin: '8px 0 0', lineHeight: 1.45 }}>
            Claim extra free rewards below by following our official social channels:
          </p>
        </div>

        {/* Social Media Rewards Section */}
        <div style={{ marginTop: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
            <div style={{ fontSize: '12px', fontWeight: 800, color: '#FDE047', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Social Media Rewards
            </div>
            {!isManualOnly && countdownSeconds !== null && (
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  color: '#9CA3AF',
                  padding: '2px 8px',
                  borderRadius: '999px',
                  backgroundColor: 'rgba(255, 255, 255, 0.06)',
                }}
              >
                Closing in {countdownSeconds}s
              </span>
            )}
          </div>

          {socialBannerMsg && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '9px 12px',
                borderRadius: '10px',
                backgroundColor: 'rgba(16, 185, 129, 0.16)',
                border: '1px solid rgba(16, 185, 129, 0.45)',
                color: '#34D399',
                fontSize: '12.5px',
                fontWeight: 800,
              }}
            >
              <CheckCircle2 size={15} />
              <span>{socialBannerMsg}</span>
            </div>
          )}

          {loading ? (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', padding: '24px 0', color: '#9CA3AF', fontSize: '13px' }}>
              <Loader2 size={16} className="spin" color="#F5C518" />
              <span>Loading available social rewards...</span>
            </div>
          ) : enabledPlatforms.length === 0 ? (
            <div style={{ fontSize: '12.5px', color: '#9CA3AF', padding: '12px', borderRadius: '10px', backgroundColor: 'rgba(255,255,255,0.03)' }}>
              Enjoy streaming with your newly activated reward!
            </div>
          ) : (
            enabledPlatforms.map((card) => {
              const meta = PLATFORM_META[card.platform];
              const isClaiming = claimingPlatform === card.platform;
              return (
                <div
                  key={card.platform}
                  style={{
                    padding: '12px',
                    borderRadius: '13px',
                    backgroundColor: 'rgba(255, 255, 255, 0.04)',
                    border: card.claimed
                      ? '1px solid rgba(16, 185, 129, 0.35)'
                      : '1px solid rgba(255, 255, 255, 0.1)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '9px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <div
                        style={{
                          width: '34px',
                          height: '34px',
                          borderRadius: '10px',
                          backgroundColor: meta.bg,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        {renderPlatformIcon(card.platform)}
                      </div>
                      <div>
                        <div style={{ fontSize: '13.5px', fontWeight: 800, color: '#FFFFFF' }}>{card.label}</div>
                        <div style={{ fontSize: '11px', color: '#FDE68A', fontWeight: 700 }}>
                          Free {card.rewardLabel} ({card.validityDisplay})
                        </div>
                      </div>
                    </div>

                    {card.actionUrl && (
                      <a
                        href={card.actionUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => openExternalSocialUrl(card.actionUrl, e)}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          padding: '6px 10px',
                          borderRadius: '8px',
                          backgroundColor: 'rgba(255, 255, 255, 0.08)',
                          border: '1px solid rgba(255, 255, 255, 0.14)',
                          color: '#FFFFFF',
                          fontSize: '11.5px',
                          fontWeight: 700,
                          textDecoration: 'none',
                        }}
                      >
                        <span>Open</span>
                        <ExternalLink size={12} />
                      </a>
                    )}
                  </div>

                  {card.claimed ? (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        fontSize: '12px',
                        fontWeight: 700,
                        color: card.claimStatus === 'revoked' ? '#FB7185' : '#34D399',
                      }}
                    >
                      <CheckCircle2 size={14} />
                      <span>
                        {card.claimStatus === 'revoked'
                          ? `Recorded (${card.handleOrId}) — Revoked`
                          : `Claimed as ${card.handleOrId}`}
                      </span>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                      <input
                        type="text"
                        value={handles[card.platform] || ''}
                        onChange={(e) => setHandles((prev) => ({ ...prev, [card.platform]: e.target.value }))}
                        placeholder={meta.placeholder}
                        style={{
                          flex: 1,
                          minWidth: 0,
                          padding: '8px 10px',
                          borderRadius: '9px',
                          backgroundColor: 'rgba(0, 0, 0, 0.45)',
                          border: '1px solid rgba(255, 255, 255, 0.15)',
                          color: '#FFFFFF',
                          fontSize: '12.5px',
                          outline: 'none',
                        }}
                      />
                      <button
                        type="button"
                        disabled={isClaiming}
                        onClick={() => void handleClaim(card.platform)}
                        style={{
                          padding: '8px 14px',
                          borderRadius: '9px',
                          background: 'linear-gradient(135deg, #FDE047 0%, #F5A623 100%)',
                          color: '#09090D',
                          fontSize: '12px',
                          fontWeight: 900,
                          border: 'none',
                          cursor: isClaiming ? 'wait' : 'pointer',
                          flexShrink: 0,
                        }}
                      >
                        {isClaiming ? 'Verifying...' : 'Claim Reward'}
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        <button
          type="button"
          onClick={closeApkRewardModal}
          style={{
            marginTop: '16px',
            width: '100%',
            padding: '11px 16px',
            borderRadius: '11px',
            backgroundColor: 'rgba(255, 255, 255, 0.08)',
            border: '1px solid rgba(255, 255, 255, 0.14)',
            color: '#FFFFFF',
            fontSize: '13px',
            fontWeight: 800,
            cursor: 'pointer',
          }}
        >
          Got it • Close
        </button>
      </div>
    </div>,
    document.body
  );
};
