import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, ShieldCheck, X } from 'lucide-react';
import { api, API_BASE_URL } from '../../services/api';
import { useApp } from '../../context/AppContext';

interface HeaderApkDownloadButtonProps {
  apkDownloadUrl?: string;
}

export const HeaderApkDownloadButton: React.FC<HeaderApkDownloadButtonProps> = ({
  apkDownloadUrl,
}) => {
  const { appBrandingIconUrl } = useApp();
  const [iconImgError, setIconImgError] = useState(false);
  const [usedApiIconFallback, setUsedApiIconFallback] = useState(false);

  useEffect(() => {
    setIconImgError(false);
    setUsedApiIconFallback(false);
  }, [appBrandingIconUrl]);

  const cleanBrandIcon = typeof appBrandingIconUrl === 'string' ? appBrandingIconUrl.trim() : '';
  const apiIconSrc = `${API_BASE_URL.replace(/\/+$/, '')}/app/icon`;
  const effectiveBrandIconSrc = usedApiIconFallback ? apiIconSrc : cleanBrandIcon;
  const defaultEndpoint = `${API_BASE_URL.replace(/\/+$/, '')}/app/download-apk`;
  const effectiveApkUrl =
    apkDownloadUrl &&
    apkDownloadUrl.trim() &&
    apkDownloadUrl.trim() !== '/app-release.apk' &&
    !/github\.com/i.test(apkDownloadUrl)
      ? apkDownloadUrl.trim()
      : defaultEndpoint;

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [apkStatusMessage, setApkStatusMessage] = useState<string | null>(null);
  const [downloadingApk, setDownloadingApk] = useState(false);

  const handleOpenModal = () => {
    setApkStatusMessage(null);
    setConfirmOpen(true);
  };

  const triggerDownload = async () => {
    if (downloadingApk) return;
    setApkStatusMessage(null);
    setDownloadingApk(true);
    void api.app.trackDownload();
    try {
      const check = await fetch(effectiveApkUrl, { method: 'HEAD' });
      if (!check.ok) {
        setApkStatusMessage('APK build is currently syncing, please retry in 1 minute.');
        return;
      }
      const link = document.createElement('a');
      link.href = effectiveApkUrl;
      link.setAttribute('download', 'MyStakeIndia.apk');
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setConfirmOpen(false);
    } catch {
      const link = document.createElement('a');
      link.href = effectiveApkUrl;
      link.setAttribute('download', 'MyStakeIndia.apk');
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      try {
        window.location.assign(effectiveApkUrl);
      } catch {
        // Ignore
      }
      setConfirmOpen(false);
    } finally {
      setDownloadingApk(false);
    }
  };

  const modalNode = confirmOpen && typeof document !== 'undefined'
    ? createPortal(
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Download Official App APK"
          onClick={() => setConfirmOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.78)',
            backdropFilter: 'blur(6px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
            zIndex: 9999,
          }}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '360px',
              backgroundColor: '#12121A',
              border: '1px solid rgba(255, 255, 255, 0.14)',
              borderRadius: '18px',
              padding: '22px',
              boxShadow: '0 24px 60px rgba(0, 0, 0, 0.85)',
              color: '#FFFFFF',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div
                  style={{
                    width: '40px',
                    height: '40px',
                    borderRadius: '11px',
                    backgroundColor: 'rgba(245, 166, 35, 0.16)',
                    border: '1px solid rgba(245, 166, 35, 0.35)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: 'var(--brand-gold, #F5A623)',
                    overflow: 'hidden',
                    flexShrink: 0,
                  }}
                >
                  {cleanBrandIcon && !iconImgError ? (
                    <img
                      src={effectiveBrandIconSrc}
                      alt="App Icon"
                      onError={() => {
                        if (!usedApiIconFallback) {
                          setUsedApiIconFallback(true);
                        } else {
                          setIconImgError(true);
                        }
                      }}
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    />
                  ) : (
                    <Download size={18} />
                  )}
                </div>
                <h3 style={{ fontSize: '16px', fontWeight: 800, margin: 0 }}>Download Official App APK?</h3>
              </div>
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                aria-label="Cancel"
                style={{ color: '#9CA3AF', padding: '4px', cursor: 'pointer', background: 'none', border: 'none' }}
              >
                <X size={18} />
              </button>
            </div>

            <p style={{ fontSize: '13.5px', color: '#9CA3AF', lineHeight: 1.5, marginBottom: '12px' }}>
              Install the official signed Android app package for faster streaming, in-app auto-updates, and zero browser popups.
            </p>

            {/* 2-Step Install Trust Guide */}
            <div
              style={{
                padding: '12px',
                borderRadius: '12px',
                backgroundColor: 'rgba(16, 185, 129, 0.08)',
                border: '1px solid rgba(16, 185, 129, 0.28)',
                marginBottom: apkStatusMessage ? '12px' : '16px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 800, color: '#34D399', marginBottom: '6px' }}>
                <ShieldCheck size={15} />
                <span>Quick 2-Step Safe Install Guide</span>
              </div>
              <p style={{ fontSize: '11.5px', color: '#D1D5DB', lineHeight: 1.45, margin: '0 0 6px' }}>
                Because this official app is distributed directly outside the Play Store, Android may display a standard Play Protect scan prompt:
              </p>
              <ol style={{ margin: 0, paddingLeft: '18px', fontSize: '11.5px', color: '#E5E7EB', lineHeight: 1.5 }}>
                <li>
                  Tap <strong style={{ color: '#FFFFFF' }}>Settings / Allow</strong> once if asked for{' '}
                  <strong style={{ color: '#FFFFFF' }}>Install unknown apps</strong>.
                </li>
                <li>
                  If Play Protect asks, tap{' '}
                  <strong style={{ color: '#F5C518' }}>More details &rarr; Install anyway</strong> to finish installing safely.
                </li>
              </ol>
            </div>

            {apkStatusMessage && (
              <p style={{ fontSize: '12.5px', color: '#FBBF24', marginBottom: '14px', fontWeight: 600 }}>
                {apkStatusMessage}
              </p>
            )}

            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                style={{
                  padding: '10px 16px',
                  borderRadius: '10px',
                  backgroundColor: 'rgba(255, 255, 255, 0.08)',
                  color: '#E5E7EB',
                  fontSize: '13px',
                  fontWeight: 700,
                  border: 'none',
                  cursor: 'pointer',
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={downloadingApk}
                onClick={triggerDownload}
                style={{
                  padding: '10px 18px',
                  borderRadius: '10px',
                  backgroundColor: 'var(--brand-gold, #F5A623)',
                  color: '#0B0B10',
                  fontSize: '13px',
                  fontWeight: 800,
                  border: 'none',
                  cursor: downloadingApk ? 'wait' : 'pointer',
                }}
              >
                {downloadingApk ? 'Preparing…' : 'Download Now'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )
    : null;

  return (
    <>
      <button
        type="button"
        data-testid="header-apk-download-btn"
        onClick={handleOpenModal}
        title="Download Official App APK"
        aria-label="Download Official App APK"
        style={{
          width: '40px',
          height: '40px',
          borderRadius: '50%',
          backgroundColor: 'rgba(245, 166, 35, 0.14)',
          border: '1.5px solid rgba(245, 166, 35, 0.5)',
          color: 'var(--brand-gold, #F5C518)',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
          flexShrink: 0,
          touchAction: 'manipulation',
          transition: 'all var(--transition-fast)',
        }}
      >
        <Download size={18} strokeWidth={2.3} />
      </button>
      {modalNode}
    </>
  );
};
