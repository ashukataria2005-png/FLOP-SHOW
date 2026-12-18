import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Film,
  Gift,
  Instagram,
  Loader2,
  Send,
  Share2,
  ShieldAlert,
  Smartphone,
  Sparkles,
  X,
  Youtube,
} from 'lucide-react';
import { api, API_BASE_URL, isAndroidApkClient, RewardPopupConfig } from '../services/api';
import { useApp } from '../context/AppContext';
import { ContentItem } from '../types/content';
import { openExternalSocialUrl } from '../utils/socials';

interface RewardsPageProps {
  onNavigate: (tab: string, param?: string) => void;
}

type SocialPlatformKey = 'instagram' | 'youtube' | 'telegram' | 'facebook';

interface SocialPlatformStatus {
  platform: SocialPlatformKey;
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
  claimedAt: string | null;
  expiresAt: string | null;
}

interface AppInstallTaskStatus {
  enabled: boolean;
  label: string;
  rewardType: string;
  planId: string;
  rewardLabel: string;
  validityDisplay: string;
  completed: boolean;
  status: string | null;
  grantedAt: string | null;
  expiresAt: string | null;
  downloadCount: number;
}

const PLATFORM_ORDER: SocialPlatformKey[] = ['instagram', 'youtube', 'telegram', 'facebook'];

const PLATFORM_META: Record<
  SocialPlatformKey,
  { color: string; bg: string; placeholder: string }
> = {
  instagram: {
    color: '#F472B6',
    bg: 'rgba(244, 114, 182, 0.14)',
    placeholder: 'Enter Instagram @username',
  },
  youtube: {
    color: '#F87171',
    bg: 'rgba(248, 113, 113, 0.14)',
    placeholder: 'Enter YouTube @handle',
  },
  telegram: {
    color: '#38BDF8',
    bg: 'rgba(56, 189, 248, 0.14)',
    placeholder: 'Enter Telegram @username',
  },
  facebook: {
    color: '#60A5FA',
    bg: 'rgba(96, 165, 250, 0.14)',
    placeholder: 'Enter Facebook profile name / ID',
  },
};

function renderPlatformIcon(plat: SocialPlatformKey) {
  const color = PLATFORM_META[plat].color;
  if (plat === 'instagram') return <Instagram size={20} color={color} />;
  if (plat === 'youtube') return <Youtube size={20} color={color} />;
  if (plat === 'telegram') return <Send size={20} color={color} />;
  return <Share2 size={20} color={color} />;
}

export const RewardsPage: React.FC<RewardsPageProps> = ({ onNavigate }) => {
  const {
    isAuthenticated,
    openAuthModal,
    apkDownloadUrl,
    catalog,
    rewardPopupConfig,
    refreshWatchPassStatus,
    refreshSubscriptionStatus,
    syncPurchases,
    showToast,
  } = useApp();

  const [loading, setLoading] = useState(true);
  const [appTask, setAppTask] = useState<AppInstallTaskStatus | null>(null);
  const [platforms, setPlatforms] = useState<SocialPlatformStatus[]>([]);
  const [availableCredits, setAvailableCredits] = useState<
    Array<{ id: string; sourceType: string; durationValue: number; durationUnit: string }>
  >([]);
  const [popupConfig, setPopupConfig] = useState<RewardPopupConfig>(rewardPopupConfig);
  const [handles, setHandles] = useState<Record<string, string>>({});
  const [claimingPlatform, setClaimingPlatform] = useState<string | null>(null);
  const [downloadingApk, setDownloadingApk] = useState(false);

  // Single Title Credit Picker
  const [creditPickerOpen, setCreditPickerOpen] = useState(false);
  const [catalogTitles, setCatalogTitles] = useState<ContentItem[]>([]);
  const [creditTitleId, setCreditTitleId] = useState('');
  const [redeemingCredit, setRedeemingCredit] = useState(false);

  // Social Claim Activation Popup (respects Admin Close Mode / Timer)
  const [claimedPopup, setClaimedPopup] = useState<{
    headline: string;
    planLabel: string;
    validity: string;
    platformLabel: string;
  } | null>(null);
  const [popupCountdown, setPopupCountdown] = useState<number | null>(null);

  const isApk = isAndroidApkClient();

  const fetchRewardsData = async () => {
    if (!isAuthenticated) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await api.rewards.getSocialStatus();
      if (res?.appInstallTask) setAppTask(res.appInstallTask);
      if (Array.isArray(res?.platforms)) setPlatforms(res.platforms);
      if (Array.isArray(res?.availableCredits)) setAvailableCredits(res.availableCredits);
      if (res?.popupConfig) setPopupConfig(res.popupConfig);
    } catch {
      // ignore gracefully
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setPopupConfig(rewardPopupConfig);
  }, [rewardPopupConfig]);

  useEffect(() => {
    void fetchRewardsData();
  }, [isAuthenticated]);

  useEffect(() => {
    if (!claimedPopup) {
      setPopupCountdown(null);
      return;
    }
    if (popupConfig.closeMode !== 'timer') {
      setPopupCountdown(null);
      return;
    }
    const total = Math.min(60, Math.max(5, Number(popupConfig.autoCloseSeconds) || 15));
    setPopupCountdown(total);

    const interval = window.setInterval(() => {
      setPopupCountdown((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          window.clearInterval(interval);
          setClaimedPopup(null);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(interval);
  }, [claimedPopup, popupConfig.closeMode, popupConfig.autoCloseSeconds]);

  const loadCatalogIfNeeded = async () => {
    if (catalogTitles.length > 0) return;
    try {
      const items = await api.content.list();
      setCatalogTitles(items);
    } catch {
      // fallback to AppContext catalog
    }
  };

  const handleDownloadApk = async () => {
    if (downloadingApk) return;
    setDownloadingApk(true);
    try {
      await api.app.trackDownload();
    } catch {
      // ignore tracking error
    }

    const defaultEndpoint = `${API_BASE_URL.replace(/\/+$/, '')}/app/download-apk`;
    const targetUrl =
      apkDownloadUrl &&
      apkDownloadUrl.trim() &&
      apkDownloadUrl.trim() !== '/app-release.apk' &&
      !/github\.com/i.test(apkDownloadUrl)
        ? apkDownloadUrl.trim()
        : defaultEndpoint;

    try {
      const link = document.createElement('a');
      link.href = targetUrl;
      link.setAttribute('download', 'MyStakeIndia.apk');
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      showToast('Downloading APK... Install & sign in on the app to activate your reward!', 'info', 4500);
    } catch {
      try {
        window.location.assign(targetUrl);
      } catch {}
    } finally {
      setDownloadingApk(false);
      void fetchRewardsData();
    }
  };

  const handleClaimSocial = async (plat: SocialPlatformStatus) => {
    if (!isAuthenticated) {
      openAuthModal();
      return;
    }
    const raw = (handles[plat.platform] || '').trim();
    if (raw.length < 2) {
      showToast('Please enter your Username / Handle / ID first.', 'error');
      return;
    }
    setClaimingPlatform(plat.platform);
    try {
      const res = await api.rewards.claimSocial(plat.platform, raw);
      setClaimedPopup({
        headline: 'Your free reward has been activated!',
        planLabel: res.rewardLabel || plat.rewardLabel,
        validity: res.validityDisplay || plat.validityDisplay,
        platformLabel: plat.label,
      });
      await Promise.allSettled([
        fetchRewardsData(),
        refreshWatchPassStatus(),
        refreshSubscriptionStatus(),
        syncPurchases(),
      ]);
    } catch (err: any) {
      showToast(err?.message || 'Unable to claim reward.', 'error');
    } finally {
      setClaimingPlatform(null);
    }
  };

  const handleRedeemCredit = async () => {
    if (!creditTitleId) {
      showToast('Choose a movie or web series first.', 'error');
      return;
    }
    setRedeemingCredit(true);
    try {
      const res = await api.rewards.redeemCredit(creditTitleId);
      setClaimedPopup({
        headline: `"${res.contentTitle}" has been unlocked!`,
        planLabel: 'Single Title Unlock Credit',
        validity: 'Redeemed',
        platformLabel: 'Reward Credit',
      });
      setCreditPickerOpen(false);
      await Promise.allSettled([fetchRewardsData(), syncPurchases()]);
    } catch (err: any) {
      showToast(err?.message || 'Unable to redeem title credit.', 'error');
    } finally {
      setRedeemingCredit(false);
    }
  };

  const orderedPlatforms = PLATFORM_ORDER
    .map((key) => platforms.find((p) => p.platform === key))
    .filter((p): p is SocialPlatformStatus => Boolean(p && p.enabled));

  const totalChecklistCount = (appTask?.enabled !== false ? 1 : 0) + orderedPlatforms.length;
  const completedCount =
    (appTask?.enabled !== false && appTask?.completed ? 1 : 0) +
    orderedPlatforms.filter((p) => p.claimed && p.claimStatus !== 'revoked').length;

  const selectableCatalog = catalogTitles.length > 0 ? catalogTitles : catalog || [];
  const isManualOnly = popupConfig.closeMode !== 'timer';

  return (
    <div style={{ maxWidth: '920px', margin: '0 auto', padding: '20px 16px 72px', color: '#FFFFFF' }}>
      {/* Top Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px',
          marginBottom: '20px',
          paddingBottom: '16px',
          borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <button
            type="button"
            onClick={() => onNavigate('profile')}
            aria-label="Back to Profile"
            style={{
              width: '36px',
              height: '36px',
              borderRadius: '10px',
              backgroundColor: 'rgba(255, 255, 255, 0.06)',
              border: '1px solid rgba(255, 255, 255, 0.12)',
              color: '#FFFFFF',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <ArrowLeft size={17} />
          </button>
          <div>
            <h1 style={{ fontSize: '21px', fontWeight: 900, margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Gift size={20} color="#F5C518" />
              <span>Rewards Checklist</span>
            </h1>
            <p style={{ fontSize: '12.5px', color: '#9CA3AF', margin: '3px 0 0' }}>
              Complete the tasks below to unlock free Watchpasses, VIP plans, or single-title credits.
            </p>
          </div>
        </div>

        {isAuthenticated && totalChecklistCount > 0 && (
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 12px',
              borderRadius: '999px',
              backgroundColor:
                completedCount > 0 ? 'rgba(16, 185, 129, 0.16)' : 'rgba(245, 197, 24, 0.14)',
              border:
                completedCount > 0
                  ? '1px solid rgba(16, 185, 129, 0.4)'
                  : '1px solid rgba(245, 197, 24, 0.35)',
              color: completedCount > 0 ? '#34D399' : '#FDE047',
              fontSize: '12px',
              fontWeight: 800,
            }}
          >
            <CheckCircle2 size={14} />
            <span>
              {completedCount} / {totalChecklistCount} Completed
            </span>
          </div>
        )}
      </div>

      {!isAuthenticated ? (
        <div
          style={{
            backgroundColor: '#12121A',
            border: '1px solid rgba(245, 197, 24, 0.3)',
            borderRadius: '16px',
            padding: '28px 20px',
            textAlign: 'center',
          }}
        >
          <Sparkles size={28} color="#F5C518" style={{ margin: '0 auto 10px' }} />
          <h2 style={{ fontSize: '17px', fontWeight: 800, margin: '0 0 6px' }}>
            Sign in to View &amp; Claim Your Rewards
          </h2>
          <p style={{ fontSize: '13px', color: '#9CA3AF', margin: '0 0 18px' }}>
            Track your App Download reward and social follow bonuses in one checklist.
          </p>
          <button
            type="button"
            onClick={openAuthModal}
            style={{
              padding: '10px 22px',
              borderRadius: '10px',
              backgroundColor: '#F5C518',
              color: '#09090D',
              fontSize: '13.5px',
              fontWeight: 900,
              border: 'none',
              cursor: 'pointer',
            }}
          >
            Sign In / Create Account
          </button>
        </div>
      ) : loading ? (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '72px 0', gap: '10px', color: '#9CA3AF' }}>
          <Loader2 size={20} className="spin" color="#F5C518" />
          <span>Loading your rewards checklist...</span>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {/* Available Single Title Unlock Credits Banner */}
          {availableCredits.length > 0 && (
            <div
              style={{
                backgroundColor: 'rgba(16, 185, 129, 0.08)',
                border: '1px solid rgba(16, 185, 129, 0.38)',
                borderRadius: '14px',
                padding: '14px 16px',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '9px' }}>
                  <Film size={18} color="#34D399" />
                  <div>
                    <div style={{ fontSize: '14px', fontWeight: 800, color: '#FFFFFF' }}>
                      You have {availableCredits.length} Free Movie / Web Series Unlock Credit{availableCredits.length > 1 ? 's' : ''}!
                    </div>
                    <div style={{ fontSize: '12px', color: '#A7F3D0' }}>
                      Redeem any paid title directly from your reward credits.
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setCreditPickerOpen((prev) => !prev);
                    void loadCatalogIfNeeded();
                  }}
                  style={{
                    padding: '8px 14px',
                    borderRadius: '9px',
                    backgroundColor: '#10B981',
                    color: '#042F2E',
                    fontSize: '12px',
                    fontWeight: 900,
                    border: 'none',
                    cursor: 'pointer',
                  }}
                >
                  {creditPickerOpen ? 'Close Picker' : 'Redeem Free Title Credit'}
                </button>
              </div>

              {creditPickerOpen && (
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                  <select
                    value={creditTitleId}
                    onChange={(e) => setCreditTitleId(e.target.value)}
                    style={{
                      flex: 1,
                      minWidth: '220px',
                      padding: '9px 12px',
                      borderRadius: '9px',
                      backgroundColor: '#12121A',
                      border: '1px solid rgba(255, 255, 255, 0.18)',
                      color: '#FFFFFF',
                      fontSize: '13px',
                    }}
                  >
                    <option value="">-- Choose Movie or Web Series --</option>
                    {selectableCatalog.slice(0, 150).map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.title} ({item.type === 'series' ? 'Series' : 'Movie'})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={redeemingCredit}
                    onClick={() => void handleRedeemCredit()}
                    style={{
                      padding: '9px 16px',
                      borderRadius: '9px',
                      backgroundColor: '#34D399',
                      color: '#042F2E',
                      fontSize: '12.5px',
                      fontWeight: 900,
                      border: 'none',
                      cursor: redeemingCredit ? 'wait' : 'pointer',
                    }}
                  >
                    {redeemingCredit ? 'Unlocking...' : 'Unlock Free Now'}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* TASK #1 AT TOP: DOWNLOAD & LOGIN ON APP (APK) */}
          {(!appTask || appTask.enabled) && (
            <div
              style={{
                borderRadius: '16px',
                padding: '16px 18px',
                backgroundColor: appTask?.completed
                  ? 'rgba(16, 185, 129, 0.1)'
                  : '#12121A',
                border: appTask?.completed
                  ? '1px solid rgba(16, 185, 129, 0.55)'
                  : '1px solid rgba(245, 197, 24, 0.3)',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div
                    style={{
                      width: '44px',
                      height: '44px',
                      borderRadius: '12px',
                      backgroundColor: appTask?.completed
                        ? 'rgba(16, 185, 129, 0.2)'
                        : 'rgba(245, 197, 24, 0.15)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <Smartphone size={22} color={appTask?.completed ? '#34D399' : '#F5C518'} />
                  </div>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '15.5px', fontWeight: 900, color: '#FFFFFF' }}>
                        1. Download &amp; Login on App (APK)
                      </span>
                      {appTask?.completed && (
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '3px 9px',
                            borderRadius: '999px',
                            backgroundColor: 'rgba(16, 185, 129, 0.22)',
                            border: '1px solid rgba(16, 185, 129, 0.5)',
                            color: '#34D399',
                            fontSize: '11px',
                            fontWeight: 900,
                          }}
                        >
                          <CheckCircle2 size={12} />
                          <span>Completed</span>
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: '12.5px', color: appTask?.completed ? '#A7F3D0' : '#FDE047', fontWeight: 700, marginTop: '2px' }}>
                      Reward: {appTask?.rewardLabel || '24-Hour Watchpass'} ({appTask?.validityDisplay || '24 Hours'})
                    </div>
                  </div>
                </div>

                {appTask?.completed ? (
                  <button
                    type="button"
                    disabled
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '8px 14px',
                      borderRadius: '10px',
                      backgroundColor: 'rgba(16, 185, 129, 0.18)',
                      border: '1px solid rgba(16, 185, 129, 0.45)',
                      color: '#34D399',
                      fontSize: '12px',
                      fontWeight: 900,
                      cursor: 'default',
                    }}
                  >
                    <CheckCircle2 size={14} />
                    <span>✓ Reward Activated</span>
                  </button>
                ) : appTask?.status === 'blocked_ip_limit' ? (
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '6px 12px',
                      borderRadius: '999px',
                      backgroundColor: 'rgba(244, 63, 94, 0.15)',
                      border: '1px solid rgba(244, 63, 94, 0.4)',
                      color: '#FB7185',
                      fontSize: '11.5px',
                      fontWeight: 800,
                    }}
                  >
                    <ShieldAlert size={13} />
                    <span>Blocked — IP Limit Reached</span>
                  </span>
                ) : appTask?.status === 'revoked' ? (
                  <span
                    style={{
                      padding: '6px 12px',
                      borderRadius: '999px',
                      backgroundColor: 'rgba(244, 63, 94, 0.15)',
                      border: '1px solid rgba(244, 63, 94, 0.4)',
                      color: '#FB7185',
                      fontSize: '11.5px',
                      fontWeight: 800,
                    }}
                  >
                    Revoked by Admin
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={downloadingApk}
                    onClick={() => void handleDownloadApk()}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '7px',
                      padding: '9px 16px',
                      borderRadius: '10px',
                      background: 'linear-gradient(135deg, #FDE047 0%, #F5A623 100%)',
                      color: '#09090D',
                      fontSize: '12.5px',
                      fontWeight: 900,
                      border: 'none',
                      cursor: downloadingApk ? 'wait' : 'pointer',
                    }}
                  >
                    <Download size={15} />
                    <span>{downloadingApk ? 'Starting Download...' : 'Download App'}</span>
                  </button>
                )}
              </div>

              <div style={{ fontSize: '12px', color: appTask?.completed ? '#A7F3D0' : '#9CA3AF' }}>
                {appTask?.completed
                  ? `Activated on your account${appTask.expiresAt ? ` • Valid until ${new Date(appTask.expiresAt).toLocaleString('en-IN')}` : ''}.`
                  : isApk
                    ? 'You are already inside the APK! Rewards are evaluated automatically on sign-in.'
                    : 'Download & install the Android APK, then log in on the app to activate automatically.'}
              </div>
            </div>
          )}

          {/* ITEMS #2-#5: SOCIAL MEDIA REWARD CHECKLIST */}
          {orderedPlatforms.map((plat, idx) => {
            const meta = PLATFORM_META[plat.platform];
            const isCompleted = plat.claimed && plat.claimStatus !== 'revoked';
            const isRevoked = plat.claimed && plat.claimStatus === 'revoked';
            const isBusy = claimingPlatform === plat.platform;
            const stepNum = (appTask?.enabled !== false ? 2 : 1) + idx;

            return (
              <div
                key={plat.platform}
                style={{
                  borderRadius: '16px',
                  padding: '16px 18px',
                  backgroundColor: isCompleted ? 'rgba(16, 185, 129, 0.1)' : '#12121A',
                  border: isCompleted
                    ? '1px solid rgba(16, 185, 129, 0.55)'
                    : isRevoked
                      ? '1px solid rgba(244, 63, 94, 0.35)'
                      : '1px solid rgba(255, 255, 255, 0.09)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <div
                      style={{
                        width: '42px',
                        height: '42px',
                        borderRadius: '11px',
                        backgroundColor: isCompleted ? 'rgba(16, 185, 129, 0.2)' : meta.bg,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      {renderPlatformIcon(plat.platform)}
                    </div>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '15px', fontWeight: 800, color: '#FFFFFF' }}>
                          {stepNum}. {plat.label}
                        </span>
                        {isCompleted && (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              padding: '3px 9px',
                              borderRadius: '999px',
                              backgroundColor: 'rgba(16, 185, 129, 0.22)',
                              border: '1px solid rgba(16, 185, 129, 0.5)',
                              color: '#34D399',
                              fontSize: '11px',
                              fontWeight: 900,
                            }}
                          >
                            <CheckCircle2 size={12} />
                            <span>✓ Completed</span>
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: '12px', color: isCompleted ? '#A7F3D0' : '#FDE047', fontWeight: 700, marginTop: '2px' }}>
                        Reward: {plat.rewardLabel} ({plat.validityDisplay})
                      </div>
                    </div>
                  </div>

                  {plat.actionUrl && (
                    <a
                      href={plat.actionUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => openExternalSocialUrl(plat.actionUrl, e)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        padding: '7px 12px',
                        borderRadius: '9px',
                        backgroundColor: 'rgba(255, 255, 255, 0.08)',
                        border: '1px solid rgba(255, 255, 255, 0.14)',
                        color: '#FFFFFF',
                        fontSize: '12px',
                        fontWeight: 700,
                        textDecoration: 'none',
                      }}
                    >
                      <span>Open Channel</span>
                      <ExternalLink size={12} />
                    </a>
                  )}
                </div>

                {isCompleted ? (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: '8px',
                      padding: '9px 12px',
                      borderRadius: '10px',
                      backgroundColor: 'rgba(16, 185, 129, 0.14)',
                      border: '1px solid rgba(16, 185, 129, 0.3)',
                      color: '#34D399',
                      fontSize: '12.5px',
                      fontWeight: 800,
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                      <CheckCircle2 size={14} />
                      <span>Completed &amp; Claimed as {plat.handleOrId}</span>
                    </span>
                    <span style={{ fontSize: '11.5px', color: '#A7F3D0' }}>Reward Locked ✓</span>
                  </div>
                ) : isRevoked ? (
                  <div
                    style={{
                      padding: '9px 12px',
                      borderRadius: '10px',
                      backgroundColor: 'rgba(244, 63, 94, 0.12)',
                      border: '1px solid rgba(244, 63, 94, 0.3)',
                      color: '#FB7185',
                      fontSize: '12.5px',
                      fontWeight: 700,
                    }}
                  >
                    Recorded ({plat.handleOrId}) — Revoked
                  </div>
                ) : (
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <input
                      type="text"
                      value={handles[plat.platform] || ''}
                      onChange={(e) =>
                        setHandles((prev) => ({ ...prev, [plat.platform]: e.target.value }))
                      }
                      placeholder={meta.placeholder}
                      style={{
                        flex: '1 1 220px',
                        minWidth: 0,
                        padding: '10px 12px',
                        borderRadius: '10px',
                        backgroundColor: 'rgba(0, 0, 0, 0.45)',
                        border: '1px solid rgba(255, 255, 255, 0.15)',
                        color: '#FFFFFF',
                        fontSize: '13px',
                        outline: 'none',
                      }}
                    />
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleClaimSocial(plat)}
                      style={{
                        padding: '10px 18px',
                        borderRadius: '10px',
                        backgroundColor: '#F5C518',
                        color: '#09090D',
                        fontSize: '12.5px',
                        fontWeight: 900,
                        border: 'none',
                        cursor: isBusy ? 'wait' : 'pointer',
                        flexShrink: 0,
                      }}
                    >
                      {isBusy ? 'Verifying...' : 'Follow & Claim'}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Social Reward Activated Popup Modal (Honors Admin Close Mode / Timer) */}
      {claimedPopup &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Reward Activated"
            onClick={isManualOnly ? undefined : () => setClaimedPopup(null)}
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 9850,
              backgroundColor: 'rgba(4, 4, 9, 0.84)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '16px',
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                width: '100%',
                maxWidth: '400px',
                borderRadius: '20px',
                background: 'linear-gradient(170deg, #171725 0%, #0C0C12 100%)',
                border: '1px solid rgba(16, 185, 129, 0.5)',
                padding: '24px',
                color: '#FFFFFF',
                position: 'relative',
                textAlign: 'center',
                boxShadow: '0 24px 60px rgba(0, 0, 0, 0.9)',
              }}
            >
              <button
                type="button"
                onClick={() => setClaimedPopup(null)}
                aria-label="Close"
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

              <div
                style={{
                  width: '54px',
                  height: '54px',
                  borderRadius: '16px',
                  background: 'linear-gradient(135deg, #34D399 0%, #10B981 100%)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  margin: '0 auto 12px',
                }}
              >
                <CheckCircle2 size={28} color="#042F2E" />
              </div>

              <div style={{ fontSize: '11px', fontWeight: 800, color: '#34D399', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '6px' }}>
                {claimedPopup.platformLabel}
              </div>
              <h2 style={{ fontSize: '19px', fontWeight: 900, margin: '0 0 10px' }}>
                {claimedPopup.headline}
              </h2>
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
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
                  {claimedPopup.planLabel} • {claimedPopup.validity}
                </span>
              </div>

              {!isManualOnly && popupCountdown !== null && (
                <div style={{ marginTop: '12px', fontSize: '11.5px', color: '#9CA3AF' }}>
                  Auto-closing in {popupCountdown}s
                </div>
              )}

              <button
                type="button"
                onClick={() => setClaimedPopup(null)}
                style={{
                  marginTop: '18px',
                  width: '100%',
                  padding: '11px 16px',
                  borderRadius: '11px',
                  backgroundColor: '#F5C518',
                  color: '#09090D',
                  fontSize: '13px',
                  fontWeight: 900,
                  border: 'none',
                  cursor: 'pointer',
                }}
              >
                Got it • Close
              </button>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
