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
      className="fixed inset-0 z-[2400] bg-black flex items-center justify-center overflow-hidden"
      role="dialog"
      aria-label="Featured Premiere Splash"
    >
      {/* Background Image */}
      {poster && (
        <img
          src={poster}
          alt={title}
          onClick={handleOpenBannerTarget}
          className="absolute inset-0 w-full h-full object-cover cursor-pointer"
        />
      )}
      <div
        onClick={handleOpenBannerTarget}
        className="absolute inset-0 bg-gradient-to-t from-black via-black/45 to-black/55 cursor-pointer"
      />

      {/* Top Skip Pill */}
      {startupSplashConfig.showSkipButton !== false && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setVisible(false);
          }}
          className="absolute top-4 right-4 z-20 inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-black/80 hover:bg-black border border-white/25 text-xs font-extrabold text-white backdrop-blur-md transition-colors"
          style={{ marginTop: 'env(safe-area-inset-top, 0px)' }}
        >
          <span>Skip ({Math.max(1, secondsLeft)}s)</span>
          <X className="w-3.5 h-3.5" />
        </button>
      )}

      {/* Brand Pill */}
      <div
        className="absolute top-4 left-4 z-20 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/75 border border-amber-400/35 text-xs font-black tracking-wide text-amber-400"
        style={{ marginTop: 'env(safe-area-inset-top, 0px)' }}
      >
        <Sparkles className="w-3.5 h-3.5" />
        <span>FLOPSHOW SPOTLIGHT</span>
      </div>

      {/* Bottom Foreground Card */}
      <div
        onClick={handleOpenBannerTarget}
        className="relative z-10 w-full max-w-2xl mx-auto px-5 pb-10 sm:pb-12 mt-auto cursor-pointer"
      >
        <span className="inline-block px-3 py-1 rounded-full bg-amber-500 text-black text-[11px] font-black uppercase tracking-wider mb-3">
          {subtitle}
        </span>
        <h2 className="text-3xl sm:text-5xl font-black text-white leading-tight drop-shadow-xl">
          {title}
        </h2>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleOpenBannerTarget();
            }}
            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-black text-sm shadow-2xl transition-colors"
          >
            <span>Watch Now</span>
            <ArrowRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setVisible(false);
            }}
            className="px-5 py-3 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-sm font-bold"
          >
            Continue to Home
          </button>
        </div>
      </div>
    </div>
  );
};
