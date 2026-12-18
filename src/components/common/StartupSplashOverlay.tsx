import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Film, Sparkles, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { StartupSplashConfig } from '../../utils/customizationConfig';
import {
  clearStartupSplashSessionSeen,
  markStartupSplashSessionSeen,
  readStartupSplashSessionSeen,
} from '../../utils/startupSplashGate';

interface StartupSplashOverlayProps {
  onNavigate: (tab: string, param?: string) => void;
  forceOpen?: boolean;
  configOverride?: StartupSplashConfig | null;
  onDismiss?: () => void;
}

function normalizeArtworkUrl(raw?: string | null): string {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) return '';
  if (trimmed.startsWith('/t/p/')) return `https://image.tmdb.org${trimmed}`;
  if (/^\/[A-Za-z0-9_-]+\.(jpg|jpeg|png|webp)$/i.test(trimmed)) {
    return `https://image.tmdb.org/t/p/original${trimmed}`;
  }
  return trimmed;
}

export const StartupSplashOverlay: React.FC<StartupSplashOverlayProps> = ({
  onNavigate,
  forceOpen = false,
  configOverride = null,
  onDismiss,
}) => {
  const {
    startupSplashConfig,
    activeMediaSource,
    isInlinePlayerActive,
    catalog,
  } = useApp();

  const [visible, setVisible] = useState<boolean>(() => forceOpen);
  const [secondsLeft, setSecondsLeft] = useState<number>(() =>
    Math.max(2, Math.min(15, Number((configOverride || startupSplashConfig)?.durationSeconds) || 5))
  );
  const [previewOverride, setPreviewOverride] = useState<StartupSplashConfig | null>(null);
  const [imageError, setImageError] = useState(false);
  const initializedRef = useRef(forceOpen);
  const activeConfig = previewOverride || configOverride || startupSplashConfig;

  const isAdminPath =
    typeof window !== 'undefined' && window.location.pathname.startsWith('/admin');

  const markSplashSeen = useCallback(() => {
    markStartupSplashSessionSeen();
  }, []);

  const dismissSplash = useCallback(() => {
    markSplashSeen();
    setVisible(false);
    setPreviewOverride(null);
    onDismiss?.();
  }, [markSplashSeen, onDismiss]);

  // Listen for manual Admin "Reset & Preview Splash" button triggers
  useEffect(() => {
    const handlePreviewEvent = (e: Event) => {
      const custom = e as CustomEvent<{ config?: StartupSplashConfig }>;
      clearStartupSplashSessionSeen();
      initializedRef.current = false;
      setImageError(false);
      const nextCfg = custom.detail?.config || startupSplashConfig;
      setPreviewOverride(nextCfg);
      const dur = Math.max(2, Math.min(15, Number(nextCfg?.durationSeconds) || 5));
      setSecondsLeft(dur);
      setVisible(true);
    };
    window.addEventListener('flopshow:preview-splash', handlePreviewEvent);
    return () => window.removeEventListener('flopshow:preview-splash', handlePreviewEvent);
  }, [startupSplashConfig]);

  // Find catalog match in case config was saved cleanly before resolvedPosterUrl arrived
  const catalogMatch = React.useMemo(() => {
    if (!catalog?.length || !activeConfig) return null;
    if (activeConfig.mode === 'custom') {
      const cid = (activeConfig.customContentId || '').trim().toLowerCase();
      const ctitle = (activeConfig.customTitle || '').trim().toLowerCase();
      if (cid || ctitle) {
        return (
          catalog.find((item) => {
            const idMatch =
              cid &&
              (item.id.toLowerCase() === cid ||
                String((item as any).slug || '').toLowerCase() === cid ||
                String((item as any).tmdbId || '').toLowerCase() === cid);
            const titleMatch = ctitle && item.title.trim().toLowerCase() === ctitle;
            return Boolean(idMatch || titleMatch);
          }) || null
        );
      }
      return null;
    }
    return catalog[0] || null;
  }, [catalog, activeConfig]);

  useEffect(() => {
    if (previewOverride) return;
    if (!startupSplashConfig?.enabled || isAdminPath || activeMediaSource || isInlinePlayerActive) {
      return;
    }
    if (initializedRef.current) return;

    if (startupSplashConfig.frequency === 'once_per_session' && readStartupSplashSessionSeen()) {
      return;
    }

    const poster = normalizeArtworkUrl(
      startupSplashConfig.mode === 'custom'
        ? startupSplashConfig.customPosterUrl ||
            startupSplashConfig.resolvedPosterUrl ||
            catalogMatch?.backdropUrl ||
            catalogMatch?.posterUrl
        : startupSplashConfig.resolvedPosterUrl ||
            startupSplashConfig.customPosterUrl ||
            catalogMatch?.backdropUrl ||
            catalogMatch?.posterUrl
    );
    const title =
      startupSplashConfig.mode === 'custom'
        ? startupSplashConfig.customTitle || startupSplashConfig.resolvedTitle || catalogMatch?.title || ''
        : startupSplashConfig.resolvedTitle || startupSplashConfig.customTitle || catalogMatch?.title || '';

    // Never silently bail out when enabled with a title even if artwork URL is temporarily unavailable
    if (!poster && !title) return;

    initializedRef.current = true;
    setImageError(false);
    const dur = Math.max(2, Math.min(15, Number(startupSplashConfig.durationSeconds) || 5));
    setSecondsLeft(dur);
    setVisible(true);
  }, [
    previewOverride,
    startupSplashConfig?.enabled,
    startupSplashConfig?.mode,
    startupSplashConfig?.resolvedPosterUrl,
    startupSplashConfig?.customPosterUrl,
    startupSplashConfig?.resolvedTitle,
    startupSplashConfig?.customTitle,
    startupSplashConfig?.durationSeconds,
    startupSplashConfig?.frequency,
    isAdminPath,
    activeMediaSource,
    isInlinePlayerActive,
    catalogMatch,
  ]);

  // Only record 'seen' once the splash overlay has visibly mounted cleanly (prevents pre-render lockout)
  useEffect(() => {
    if (!visible || previewOverride) return;
    if (startupSplashConfig?.frequency !== 'once_per_session') return;
    const guardTimer = window.setTimeout(() => {
      markSplashSeen();
    }, 250);
    return () => window.clearTimeout(guardTimer);
  }, [visible, previewOverride, startupSplashConfig?.frequency, markSplashSeen]);

  useEffect(() => {
    if (!visible) return;
    if (secondsLeft <= 0) {
      dismissSplash();
      return;
    }
    const timer = window.setTimeout(() => {
      setSecondsLeft((prev) => prev - 1);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [visible, secondsLeft, dismissSplash]);

  if (!visible || (!previewOverride && isAdminPath) || activeMediaSource || isInlinePlayerActive) {
    return null;
  }

  const poster = normalizeArtworkUrl(
    activeConfig.mode === 'custom'
      ? activeConfig.customPosterUrl ||
          activeConfig.resolvedPosterUrl ||
          catalogMatch?.backdropUrl ||
          catalogMatch?.posterUrl
      : activeConfig.resolvedPosterUrl ||
          activeConfig.customPosterUrl ||
          catalogMatch?.backdropUrl ||
          catalogMatch?.posterUrl
  );
  const title =
    (activeConfig.mode === 'custom'
      ? activeConfig.customTitle || activeConfig.resolvedTitle || catalogMatch?.title
      : activeConfig.resolvedTitle || activeConfig.customTitle || catalogMatch?.title) ||
    'Trending on FLOPSHOW';
  const subtitle =
    activeConfig.resolvedSubtitle ||
    (activeConfig.mode === 'trending_1' ? 'Trending #1 Tonight • Stream Ad-Free HD' : 'Featured Premiere');

  const handleOpenBannerTarget = () => {
    dismissSplash();
    if (previewOverride && isAdminPath) return;
    const route = (activeConfig.resolvedTargetRoute || activeConfig.customTargetRoute || '').trim();
    if (route) {
      if (route.startsWith('/title/') || route.startsWith('/movie/') || route.startsWith('/series/')) {
        const slug = route.split('/').filter(Boolean).pop();
        if (slug) {
          onNavigate('details', decodeURIComponent(slug));
          return;
        }
      }
      if (route === '/plans') {
        onNavigate('plans');
        return;
      }
      if (route === '/requests') {
        onNavigate('requests');
        return;
      }
    }
    if (activeConfig.resolvedSlug || activeConfig.resolvedContentId || activeConfig.customContentId) {
      onNavigate(
        'details',
        activeConfig.resolvedSlug || activeConfig.resolvedContentId || activeConfig.customContentId
      );
      return;
    }
    if (catalogMatch) {
      onNavigate('details', (catalogMatch as any).slug || catalogMatch.id);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Featured Premiere Splash"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 99999,
        background: 'radial-gradient(circle at 50% 25%, #231C0D 0%, #09090D 58%, #000000 100%)',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'flex-end',
        overflow: 'hidden',
      }}
    >
      {/* Background Image or Rich Cinematic Fallback */}
      {poster && !imageError ? (
        <img
          src={poster}
          alt={title}
          onClick={handleOpenBannerTarget}
          onError={() => setImageError(true)}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            cursor: 'pointer',
          }}
        />
      ) : (
        <div
          onClick={handleOpenBannerTarget}
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          <Film size={96} color="rgba(245, 197, 24, 0.14)" />
        </div>
      )}
      <div
        onClick={handleOpenBannerTarget}
        style={{
          position: 'absolute',
          inset: 0,
          background: 'linear-gradient(to top, #000000 14%, rgba(0, 0, 0, 0.48) 55%, rgba(0, 0, 0, 0.58))',
          cursor: 'pointer',
        }}
      />

      {/* Top Skip Pill */}
      {activeConfig.showSkipButton !== false && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            dismissSplash();
          }}
          style={{
            position: 'absolute',
            top: 'max(16px, env(safe-area-inset-top, 16px))',
            right: '16px',
            zIndex: 20,
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '8px 16px',
            borderRadius: '9999px',
            backgroundColor: 'rgba(0, 0, 0, 0.82)',
            border: '1px solid rgba(255, 255, 255, 0.25)',
            fontSize: '12px',
            fontWeight: 800,
            color: '#FFFFFF',
            cursor: 'pointer',
          }}
        >
          <span>Skip ({Math.max(1, secondsLeft)}s)</span>
          <X size={14} />
        </button>
      )}

      {/* Brand Pill */}
      <div
        style={{
          position: 'absolute',
          top: 'max(16px, env(safe-area-inset-top, 16px))',
          left: '16px',
          zIndex: 20,
          display: 'inline-flex',
          alignItems: 'center',
          gap: '6px',
          padding: '6px 12px',
          borderRadius: '9999px',
          backgroundColor: 'rgba(0, 0, 0, 0.75)',
          border: '1px solid rgba(245, 197, 24, 0.35)',
          fontSize: '11.5px',
          fontWeight: 900,
          letterSpacing: '0.04em',
          color: '#F5C518',
        }}
      >
        <Sparkles size={14} />
        <span>FLOPSHOW SPOTLIGHT</span>
      </div>

      {/* Bottom Foreground Card */}
      <div
        onClick={handleOpenBannerTarget}
        style={{
          position: 'relative',
          zIndex: 10,
          width: '100%',
          maxWidth: '680px',
          margin: '0 auto',
          padding: '0 20px max(40px, calc(28px + env(safe-area-inset-bottom, 0px)))',
          cursor: 'pointer',
          boxSizing: 'border-box',
        }}
      >
        <span
          style={{
            display: 'inline-block',
            padding: '4px 12px',
            borderRadius: '9999px',
            backgroundColor: '#F5C518',
            color: '#000000',
            fontSize: '11px',
            fontWeight: 900,
            textTransform: 'uppercase',
            letterSpacing: '0.05em',
            marginBottom: '12px',
          }}
        >
          {subtitle}
        </span>
        <h2
          style={{
            fontSize: 'clamp(28px, 6vw, 48px)',
            fontWeight: 900,
            color: '#FFFFFF',
            lineHeight: 1.1,
            margin: 0,
            textShadow: '0 6px 24px rgba(0, 0, 0, 0.85)',
          }}
        >
          {title}
        </h2>
        <div style={{ marginTop: '20px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '12px' }}>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleOpenBannerTarget();
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '12px 24px',
              borderRadius: '12px',
              backgroundColor: '#F5C518',
              color: '#000000',
              fontWeight: 900,
              fontSize: '14px',
              border: 'none',
              cursor: 'pointer',
              boxShadow: '0 8px 24px rgba(245, 197, 24, 0.3)',
            }}
          >
            <span>Watch Now</span>
            <ArrowRight size={16} />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setVisible(false);
            }}
            style={{
              padding: '12px 20px',
              borderRadius: '12px',
              backgroundColor: 'rgba(255, 255, 255, 0.12)',
              border: '1px solid rgba(255, 255, 255, 0.22)',
              color: '#FFFFFF',
              fontSize: '14px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Continue to Home
          </button>
        </div>
      </div>
    </div>
  );
};
