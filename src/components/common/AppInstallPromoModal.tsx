import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, Download, Gift, ShieldCheck, Smartphone, X } from 'lucide-react';
import { api, API_BASE_URL, isAndroidApkClient } from '../../services/api';
import { useApp } from '../../context/AppContext';

const DISMISS_SESSION_KEY = 'flopshow_install_popup_dismissed_v1';

interface AppInstallPromoModalProps {
  splashGateActive?: boolean;
}

export const AppInstallPromoModal: React.FC<AppInstallPromoModalProps> = ({
  splashGateActive = false,
}) => {
  const { apkDownloadUrl, appBrandingIconUrl, isApkRewardModalOpen } = useApp();
  const [open, setOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [iconError, setIconError] = useState(false);
  const [usedApiFallback, setUsedApiFallback] = useState(false);

  useEffect(() => {
    setIconError(false);
    setUsedApiFallback(false);
  }, [appBrandingIconUrl]);

  const cleanBrandIcon = typeof appBrandingIconUrl === 'string' ? appBrandingIconUrl.trim() : '';
  const apiIconSrc = `${API_BASE_URL.replace(/\/+$/, '')}/app/icon`;
  const effectiveBrandIconSrc = usedApiFallback ? apiIconSrc : cleanBrandIcon;

  const isApk = isAndroidApkClient();
  const isAdminRoute =
    typeof window !== 'undefined' && window.location.pathname.startsWith('/admin');

  useEffect(() => {
    if (isApk || isAdminRoute || splashGateActive || isApkRewardModalOpen) {
      return;
    }
    try {
      if (sessionStorage.getItem(DISMISS_SESSION_KEY) === '1') {
        return;
      }
    } catch {
      // Ignore storage errors
    }

    const timer = window.setTimeout(() => {
      if (isAndroidApkClient() || isApkRewardModalOpen) return;
      if (typeof window !== 'undefined' && window.location.pathname.startsWith('/admin')) return;
      try {
        if (sessionStorage.getItem(DISMISS_SESSION_KEY) === '1') return;
      } catch {}
      setOpen(true);
    }, 5000);

    return () => window.clearTimeout(timer);
  }, [isApk, isAdminRoute, splashGateActive, isApkRewardModalOpen]);

  const dismissPopup = () => {
    try {
      sessionStorage.setItem(DISMISS_SESSION_KEY, '1');
    } catch {
      // Ignore
    }
    setOpen(false);
  };

  const handleDownloadFromPopup = async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      await api.app.trackDownload();
    } catch {
      // Non-blocking tracking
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
    } catch {
      try {
        window.location.assign(targetUrl);
      } catch {}
    } finally {
      setDownloading(false);
      dismissPopup();
    }
  };

  if (!open || isApk || isAdminRoute || splashGateActive || isApkRewardModalOpen || typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Install Flopshow App"
      onClick={dismissPopup}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9500,
        backgroundColor: 'rgba(5, 5, 10, 0.82)',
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
          background: 'linear-gradient(165deg, #161622 0%, #0D0D14 100%)',
          border: '1px solid rgba(245, 197, 24, 0.32)',
          boxShadow: '0 24px 60px rgba(0, 0, 0, 0.85)',
          padding: '24px',
          color: '#FFFFFF',
          position: 'relative',
          boxSizing: 'border-box',
        }}
      >
        <button
          type="button"
          onClick={dismissPopup}
          aria-label="Close Install Offer"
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

        {/* Top Badge & Icon */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', marginBottom: '16px' }}>
          <div
            style={{
              width: '56px',
              height: '56px',
              borderRadius: '14px',
              overflow: 'hidden',
              background: 'linear-gradient(135deg, #FFB944 0%, #F5A623 100%)',
              border: '1px solid rgba(255, 255, 255, 0.2)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              boxShadow: '0 8px 20px rgba(245, 166, 35, 0.28)',
            }}
          >
            {cleanBrandIcon && !iconError ? (
              <img
                src={effectiveBrandIconSrc}
                alt="Flopshow App"
                onError={() => {
                  if (!usedApiFallback) {
                    setUsedApiFallback(true);
                  } else {
                    setIconError(true);
                  }
                }}
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              />
            ) : (
              <Smartphone size={26} color="#09090D" />
            )}
          </div>
          <div>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '3px 9px',
                borderRadius: '999px',
                backgroundColor: 'rgba(16, 185, 129, 0.16)',
                border: '1px solid rgba(16, 185, 129, 0.38)',
                color: '#34D399',
                fontSize: '10.5px',
                fontWeight: 800,
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
                marginBottom: '6px',
              }}
            >
              <Gift size={12} />
              <span>FREE 24H WATCHPASS</span>
            </span>
            <h2 style={{ fontSize: '20px', fontWeight: 900, margin: 0, color: '#FFFFFF', lineHeight: 1.15 }}>
              Install Flopshow App
            </h2>
          </div>
        </div>

        <p style={{ fontSize: '13.5px', color: '#D1D5DB', lineHeight: 1.55, margin: '0 0 16px' }}>
          Enjoy high-speed streaming and get <strong style={{ color: '#FDE047' }}>1 FREE 24-Hour Watchpass</strong>{' '}
          automatically when you log in on the app!
        </p>

        {/* Quick Benefit Rows */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
            padding: '12px 14px',
            borderRadius: '12px',
            backgroundColor: 'rgba(255, 255, 255, 0.04)',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            marginBottom: '18px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: '#E5E7EB' }}>
            <CheckCircle2 size={14} color="#34D399" />
            <span>Zero browser redirects &amp; instant HD playback</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: '#E5E7EB' }}>
            <ShieldCheck size={14} color="#F5C518" />
            <span>Free 24h Watchpass activates after installing &amp; logging into the app</span>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <button
            type="button"
            disabled={downloading}
            onClick={handleDownloadFromPopup}
            style={{
              width: '100%',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              padding: '13px 18px',
              borderRadius: '12px',
              background: 'linear-gradient(135deg, #FDE047 0%, #F5A623 100%)',
              color: '#09090D',
              fontSize: '14px',
              fontWeight: 900,
              border: 'none',
              cursor: downloading ? 'wait' : 'pointer',
              boxShadow: '0 8px 24px rgba(245, 166, 35, 0.35)',
            }}
          >
            <Download size={17} />
            <span>{downloading ? 'Starting Download...' : 'Download App & Get Free Pass'}</span>
          </button>

          <button
            type="button"
            onClick={dismissPopup}
            style={{
              width: '100%',
              padding: '10px 14px',
              borderRadius: '10px',
              backgroundColor: 'transparent',
              border: '1px solid rgba(255, 255, 255, 0.12)',
              color: '#9CA3AF',
              fontSize: '12.5px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Maybe Later
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
