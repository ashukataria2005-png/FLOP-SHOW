import React, { useState, useRef, useEffect } from 'react';
import { Download, X } from 'lucide-react';
import { API_BASE_URL } from '../../services/api';

interface ApkDownloadFabProps {
  apkDownloadUrl?: string;
  hidden?: boolean;
}

const FAB_POS_KEY = 'flopshow_apk_fab_pos_v1';
const FAB_SIZE = 54;

interface FabPos {
  x: number;
  y: number;
}

function getDefaultPos(): FabPos {
  if (typeof window === 'undefined') return { x: 300, y: 500 };
  return {
    x: Math.max(8, window.innerWidth - FAB_SIZE - 16),
    y: Math.max(76, window.innerHeight - FAB_SIZE - 84),
  };
}

function clampPos(x: number, y: number): FabPos {
  if (typeof window === 'undefined') return { x, y };
  const maxX = Math.max(8, window.innerWidth - FAB_SIZE - 8);
  const maxY = Math.max(76, window.innerHeight - FAB_SIZE - 16);
  return {
    x: Math.min(Math.max(8, x), maxX),
    y: Math.min(Math.max(76, y), maxY),
  };
}

function readStoredPos(): FabPos {
  if (typeof window === 'undefined') return getDefaultPos();
  try {
    const raw = localStorage.getItem(FAB_POS_KEY);
    if (!raw) return getDefaultPos();
    const parsed = JSON.parse(raw);
    if (typeof parsed?.x === 'number' && typeof parsed?.y === 'number') {
      return clampPos(parsed.x, parsed.y);
    }
  } catch {
    // Ignore storage read error
  }
  return getDefaultPos();
}

export const ApkDownloadFab: React.FC<ApkDownloadFabProps> = ({
  apkDownloadUrl,
  hidden = false,
}) => {
  const defaultEndpoint = `${API_BASE_URL.replace(/\/+$/, '')}/app/download-apk`;
  const effectiveApkUrl =
    apkDownloadUrl &&
    apkDownloadUrl.trim() &&
    apkDownloadUrl.trim() !== '/app-release.apk' &&
    !/github\.com/i.test(apkDownloadUrl)
      ? apkDownloadUrl.trim()
      : defaultEndpoint;
  const [pos, setPos] = useState<FabPos>(readStoredPos);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const [apkStatusMessage, setApkStatusMessage] = useState<string | null>(null);
  const [downloadingApk, setDownloadingApk] = useState<boolean>(false);

  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    movedDist: number;
    openedByPointer: boolean;
  }>({ active: false, startX: 0, startY: 0, origX: 0, origY: 0, movedDist: 0, openedByPointer: false });

  useEffect(() => {
    const onResize = () => {
      setPos(prev => clampPos(prev.x, prev.y));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Automatically close confirmation if hidden becomes true (player/payment opened)
  useEffect(() => {
    if (hidden && confirmOpen) {
      setConfirmOpen(false);
    }
  }, [hidden, confirmOpen]);

  if (hidden) return null;

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: pos.x,
      origY: pos.y,
      movedDist: 0,
      openedByPointer: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    dragRef.current.movedDist = Math.max(dragRef.current.movedDist, Math.hypot(dx, dy));
    if (dragRef.current.movedDist >= 10) {
      setPos(clampPos(dragRef.current.origX + dx, dragRef.current.origY + dy));
    }
  };

  const handlePointerUp = () => {
    if (!dragRef.current.active) return;
    const isTap = dragRef.current.movedDist < 10;
    dragRef.current.active = false;
    try {
      localStorage.setItem(FAB_POS_KEY, JSON.stringify(pos));
    } catch {
      // Ignore storage write error
    }
    if (isTap) {
      dragRef.current.openedByPointer = true;
      setApkStatusMessage(null);
      setConfirmOpen(true);
    }
  };

  const handleFabClick = () => {
    if (dragRef.current.openedByPointer) {
      dragRef.current.openedByPointer = false;
      return;
    }
    if (dragRef.current.movedDist < 10) {
      setApkStatusMessage(null);
      setConfirmOpen(true);
    }
  };

  const triggerDownload = async () => {
    if (downloadingApk) return;
    setApkStatusMessage(null);
    setDownloadingApk(true);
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
      // Fallback direct anchor / assign trigger if CORS blocks HEAD preflight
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

  return (
    <>
      <button
        type="button"
        data-testid="apk-download-fab"
        aria-label="Download Official App APK"
        title="Download Official App APK"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onClick={handleFabClick}
        onPointerCancel={() => {
          dragRef.current.active = false;
        }}
        style={{
          position: 'fixed',
          left: `${pos.x}px`,
          top: `${pos.y}px`,
          width: `${FAB_SIZE}px`,
          height: `${FAB_SIZE}px`,
          borderRadius: '50%',
          background: 'linear-gradient(135deg, var(--brand-gold-light, #FFBF52) 0%, var(--brand-gold, #F5A623) 100%)',
          color: '#0B0B10',
          border: '2px solid rgba(255, 255, 255, 0.28)',
          boxShadow: '0 8px 24px rgba(0, 0, 0, 0.55), 0 0 18px rgba(245, 166, 35, 0.35)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 950,
          cursor: 'grab',
          touchAction: 'none',
          userSelect: 'none',
        }}
      >
        <Download size={22} strokeWidth={2.4} />
      </button>

      {confirmOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Download Official App APK"
          onClick={() => setConfirmOpen(false)}
          style={{ zIndex: 9999 }}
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
                    width: '36px',
                    height: '36px',
                    borderRadius: '10px',
                    backgroundColor: 'rgba(245, 166, 35, 0.16)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: 'var(--brand-gold, #F5A623)',
                  }}
                >
                  <Download size={18} />
                </div>
                <h3 style={{ fontSize: '16px', fontWeight: 800, margin: 0 }}>Download Official App APK?</h3>
              </div>
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                aria-label="Cancel"
                style={{ color: '#9CA3AF', padding: '4px', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>

            <p style={{ fontSize: '13.5px', color: '#9CA3AF', lineHeight: 1.5, marginBottom: apkStatusMessage ? '10px' : '18px' }}>
              Install the official Android app package for faster streaming and direct access.
            </p>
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
                  cursor: downloadingApk ? 'wait' : 'pointer',
                }}
              >
                {downloadingApk ? 'Preparing…' : 'Download Now'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
