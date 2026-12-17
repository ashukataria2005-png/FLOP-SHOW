import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Sparkles, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';

interface StartupSplashOverlayProps {
  onNavigate: (tab: string, param?: string) => void;
}

const SESSION_KEY = 'flopshow_startup_splash_seen_v1';

export const StartupSplashOverlay: React.FC<StartupSplashOverlayProps> = ({ onNavigate }) => {
  const {
    startupSplashConfig,
    activeMediaSource,
    isInlinePlayerActive,
    catalog,
  } = useApp();

  const [visible, setVisible] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState<number>(5);
  const initializedRef = useRef(false);

  const isAdminPath =
    typeof window !== 'undefined' && window.location.pathname.startsWith('/admin');

  useEffect(() => {
    if (!startupSplashConfig?.enabled || isAdminPath || activeMediaSource || isInlinePlayerActive) {
      return;
    }
    if (initializedRef.current) return;

    if (startupSplashConfig.frequency === 'once_per_session') {
      try {
        if (sessionStorage.getItem(SESSION_KEY) === '1') {
          return;
        }
        sessionStorage.setItem(SESSION_KEY, '1');
      } catch {
        // Ignore storage errors
      }
    }

    const poster =
      startupSplashConfig.resolvedPosterUrl ||
      startupSplashConfig.customPosterUrl ||
      catalog?.[0]?.backdropUrl ||
      catalog?.[0]?.posterUrl ||
      '';
    if (!poster) return;

    initializedRef.current = true;
    const dur = Math.max(2, Math.min(15, Number(startupSplashConfig.durationSeconds) || 5));
    setSecondsLeft(dur);
    setVisible(true);
  }, [
    startupSplashConfig?.enabled,
    startupSplashConfig?.resolvedPosterUrl,
    startupSplashConfig?.customPosterUrl,
    startupSplashConfig?.durationSeconds,
    startupSplashConfig?.frequency,
    isAdminPath,
    activeMediaSource,
    isInlinePlayerActive,
    catalog,
  ]);

  useEffect(() => {
    if (!visible) return;
    if (secondsLeft <= 0) {
      setVisible(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setSecondsLeft((prev) => prev - 1);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [visible, secondsLeft]);

  if (!visible || isAdminPath || activeMediaSource || isInlinePlayerActive) {
    return null;
  }

  const poster =
    startupSplashConfig.resolvedPosterUrl ||
    startupSplashConfig.customPosterUrl ||
    catalog?.[0]?.backdropUrl ||
    catalog?.[0]?.posterUrl ||
    '';
  const title =
    startupSplashConfig.resolvedTitle ||
    startupSplashConfig.customTitle ||
    catalog?.[0]?.title ||
    'Trending on FLOPSHOW';
  const subtitle =
    startupSplashConfig.resolvedSubtitle ||
    (startupSplashConfig.mode === 'trending_1' ? 'Trending #1 Tonight • Stream Ad-Free HD' : 'Featured Release');

  const handleOpenBannerTarget = () => {
    setVisible(false);
    const route = (startupSplashConfig.resolvedTargetRoute || startupSplashConfig.customTargetRoute || '').trim();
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
    if (startupSplashConfig.resolvedSlug || startupSplashConfig.resolvedContentId) {
      onNavigate('details', startupSplashConfig.resolvedSlug || startupSplashConfig.resolvedContentId);
      return;
    }
    if (catalog?.[0]) {
      onNavigate('details', (catalog[0] as any).slug || catalog[0].id);
    }
  };

  return (
    <div
      role="dialog"
      aria-label="Featured Premiere Splash"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 2400,
        backgroundColor: '#000000',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'flex-end',
        overflow: 'hidden',
      }}
    >
      {/* Background Image */}
      {poster && (
        <img
          src={poster}
          alt={title}
          onClick={handleOpenBannerTarget}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            cursor: 'pointer',
          }}
        />
      )}
      <div
        onClick={handleOpenBannerTarget}
        style={{
          position: 'absolute',
          inset: 0,
          background: 'linear-gradient(to top, #000000 12%, rgba(0, 0, 0, 0.45) 55%, rgba(0, 0, 0, 0.55))',
          cursor: 'pointer',
        }}
      />

      {/* Top Skip Pill */}
      {startupSplashConfig.showSkipButton !== false && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setVisible(false);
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
            backgroundColor: 'rgba(0, 0, 0, 0.8)',
            border: '1px solid rgba(255, 255, 255, 0.25)',
            fontSize: '12px',
            fontWeight: 800,
            color: '#FFFFFF',
            backdropFilter: 'blur(8px)',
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
