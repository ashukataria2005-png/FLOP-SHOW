import React, { useRef, useState, useEffect, useMemo, useCallback } from 'react';
import Hls from 'hls.js';
import { useApp } from '../../context/AppContext';
import { Episode } from '../../types/content';
import { formatSeconds } from '../../utils/formatters';
import {
  parseEmbedUrl,
  parseYouTubeUrl,
  isHlsStreamUrl,
  buildFallbackEmbedServers,
  withMaxVolumeEmbedParams,
  inferServerSandboxDefault,
  PlayerServerOption,
} from '../../utils/mediaUrl';
import { ServerSwitcherBar } from './core/ServerSwitcherBar';
import { useAudioBooster } from './hooks/useAudioBooster';
import {
  usePopupBlocker,
  enterLandscapeFullscreen,
  exitLandscapeFullscreen,
} from './hooks/usePopupBlocker';
import {
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
  Maximize,
  Minimize,
  ListVideo,
  X,
  AlertTriangle,
  Settings,
  MessageSquare,
  PictureInPicture,
  Check
} from 'lucide-react';
import { AdPreroll, AdConfig } from './AdPreroll';
import { api } from '../../services/api';

export const VideoPlayer: React.FC = () => {
  const {
    activePlayerContent,
    activeEpisode,
    startPlaying,
    closePlayer,
    getProgress,
    saveWatchProgress,
  } = useApp();

  const videoRef = useRef<HTMLVideoElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const controlsTimerRef = useRef<number | null>(null);
  const failedServersRef = useRef<Set<string>>(new Set());
  const iframeLoadedRef = useRef<boolean>(false);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  // Default videoFit to 'cover' for notch-to-notch horizontal full-width display
  const [videoFit, setVideoFit] = useState<'contain' | 'cover'>('cover');
  const toggleZoom = () => setVideoFit(prev => prev === 'contain' ? 'cover' : 'contain');
  const [showControls, setShowControls] = useState(true);
  const [showEpisodeDrawer, setShowEpisodeDrawer] = useState(false);
  const [selectedSeasonIndex, setSelectedSeasonIndex] = useState(0);
  const [showSettings, setShowSettings] = useState(false);
  const [showAudioSubs, setShowAudioSubs] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [subtitlesEnabled, setSubtitlesEnabled] = useState(true);
  const [compatMode, setCompatMode] = useState(false);
  const [activeServerId, setActiveServerId] = useState<string>('direct');

  // Parent-window popup & click-hijack blocker guard
  usePopupBlocker(Boolean(activePlayerContent));

  // Advertisement Pre-roll State
  const [adConfig, setAdConfig] = useState<AdConfig | null>(null);
  const [adFinished, setAdFinished] = useState(false);
  const [adChecking, setAdChecking] = useState(true);
  /** Set when the video element fires an error or produces no decoded frames */
  const [codecError, setCodecError] = useState(false);

  // Track mobile viewport (< 768px)
  const [isMobile, setIsMobile] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return window.innerWidth < 768;
    }
    return false;
  });

  useEffect(() => {
    const handleResize = () => {
      setIsMobile(window.innerWidth < 768);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // ── Auto-Landscape Launch Physics on Mount ──────────────────────────────
  useEffect(() => {
    let unmounted = false;
    enterLandscapeFullscreen(containerRef.current).then((entered) => {
      if (!unmounted && entered) setIsFullscreen(true);
    });

    return () => {
      unmounted = true;
      exitLandscapeFullscreen();
    };
  }, []);

  // Listen to fullscreen changes across all browsers and unlock orientation on exit
  useEffect(() => {
    const handleFsChange = () => {
      const isFs = !!(
        document.fullscreenElement ||
        (document as any).webkitFullscreenElement ||
        (document as any).mozFullScreenElement ||
        (document as any).msFullscreenElement
      );
      setIsFullscreen(isFs);
      if (!isFs && window.screen?.orientation?.unlock) {
        try {
          window.screen.orientation.unlock();
        } catch {}
      }
    };

    const handleVideoEndFullscreen = () => {
      setIsFullscreen(false);
      if (window.screen?.orientation?.unlock) {
        try {
          window.screen.orientation.unlock();
        } catch {}
      }
    };

    document.addEventListener('fullscreenchange', handleFsChange);
    document.addEventListener('webkitfullscreenchange', handleFsChange);
    document.addEventListener('mozfullscreenchange', handleFsChange);
    document.addEventListener('MSFullscreenChange', handleFsChange);

    const videoEl = videoRef.current;
    if (videoEl) {
      videoEl.addEventListener('webkitendfullscreen', handleVideoEndFullscreen);
    }

    return () => {
      document.removeEventListener('fullscreenchange', handleFsChange);
      document.removeEventListener('webkitfullscreenchange', handleFsChange);
      document.removeEventListener('mozfullscreenchange', handleFsChange);
      document.removeEventListener('MSFullscreenChange', handleFsChange);
      if (videoEl) {
        videoEl.removeEventListener('webkitendfullscreen', handleVideoEndFullscreen);
      }
    };
  }, []);

  // Lock document body scroll while player is active
  useEffect(() => {
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, []);

  // Fetch native advertisement config for active content
  useEffect(() => {
    let active = true;
    setAdChecking(true);
    api.content.getAdsConfig()
      .then(cfg => {
        if (active) {
          if (cfg && cfg.enabled && cfg.mediaUrl && cfg.mediaUrl.trim() !== '') {
            setAdConfig(cfg);
            setAdFinished(false);
          } else {
            setAdFinished(true);
          }
        }
      })
      .catch(() => {
        if (active) setAdFinished(true);
      })
      .finally(() => {
        if (active) setAdChecking(false);
      });
    return () => { active = false; };
  }, [activePlayerContent?.id, activeEpisode?.id]);

  // ── Restore watch-progress on mount / content change ─────────────────────
  useEffect(() => {
    if (!activePlayerContent) return;
    setCodecError(false);
    failedServersRef.current.clear();
    const existing = getProgress(activePlayerContent.id);
    if (existing && existing.currentTime > 5 && videoRef.current) {
      videoRef.current.currentTime = existing.currentTime;
    }
  }, [activePlayerContent?.id, activeEpisode?.id, getProgress]);

  const isSeries = activePlayerContent?.type === 'series';
  const rawPrimarySrc = isSeries
    ? (activeEpisode?.videoUrl || activePlayerContent?.seasons?.[0]?.episodes[0]?.videoUrl || '')
    : (activePlayerContent?.videoUrl || '');

  const serverOptions = useMemo<PlayerServerOption[]>(() => {
    if (!activePlayerContent) return [];
    const list: PlayerServerOption[] = [];
    const tmdbId = activePlayerContent.tmdbId || activePlayerContent.tmdb_id;
    const fallbacks = buildFallbackEmbedServers(
      tmdbId,
      isSeries ? 'series' : 'movie',
      activeEpisode?.seasonNumber || 1,
      activeEpisode?.episodeNumber || 1
    );

    if (rawPrimarySrc && !fallbacks.some(f => f.url === rawPrimarySrc)) {
      const yt = parseYouTubeUrl(rawPrimarySrc);
      const emb = parseEmbedUrl(rawPrimarySrc);
      list.push({
        id: 'direct',
        label: 'Direct',
        provider: isHlsStreamUrl(rawPrimarySrc) ? 'HLS' : 'Direct',
        url: rawPrimarySrc,
        mode: !yt.isYouTube && emb.isEmbed ? 'embed' : 'native',
        sandbox: !emb.isEmbed ? true : inferServerSandboxDefault(rawPrimarySrc),
      });
    }

    for (const srv of fallbacks) {
      if (!list.some(s => s.id === srv.id || s.url === srv.url)) {
        list.push(srv);
      }
    }
    return list;
  }, [activePlayerContent, isSeries, activeEpisode?.seasonNumber, activeEpisode?.episodeNumber, rawPrimarySrc]);

  // Reset active server to first available option when content/episode changes
  useEffect(() => {
    if (serverOptions.length > 0) {
      setActiveServerId(serverOptions[0].id);
    }
  }, [activePlayerContent?.id, activeEpisode?.id, rawPrimarySrc]);

  const activeServer = useMemo(
    () => serverOptions.find(s => s.id === activeServerId) || serverOptions[0],
    [serverOptions, activeServerId]
  );

  const currentVideoSrc = activeServer?.url || rawPrimarySrc;
  const ytInfo = parseYouTubeUrl(currentVideoSrc || '');
  const embedInfo = parseEmbedUrl(currentVideoSrc || '');
  const isEmbed = ytInfo.isYouTube || embedInfo.isEmbed;
  const rawEmbedUrl = ytInfo.isYouTube ? (ytInfo.embedUrl || currentVideoSrc) : embedInfo.embedUrl;
  const resolvedEmbedUrl = !ytInfo.isYouTube && embedInfo.isEmbed
    ? withMaxVolumeEmbedParams(rawEmbedUrl)
    : rawEmbedUrl;

  // Smart Per-Server Sandbox Rule: keep sandbox ON for VidSrc servers, auto-compat for VidFast/VidLink
  useEffect(() => {
    if (!activeServer) {
      setCompatMode(false);
      return;
    }
    const shouldUseSandbox =
      activeServer.sandbox !== undefined
        ? activeServer.sandbox
        : inferServerSandboxDefault(activeServer.url);
    setCompatMode(!shouldUseSandbox);
  }, [activeServer?.id, activeServer?.url, activeServer?.sandbox]);

  // Web Audio Gain Booster (100% -> 200% -> 300%) + Cross-origin Iframe max-volume messaging
  const { boostLevel, boostOsdMessage, cycleBoostLevel, sendIframeMaxVolume } = useAudioBooster({
    videoRef,
    iframeRef,
    isEmbed,
    activeUrl: currentVideoSrc || '',
  });

  // Advance to the next healthy server in the configured chain
  const advanceToNextServer = useCallback((reason?: string) => {
    if (serverOptions.length <= 1) return false;
    failedServersRef.current.add(activeServerId);
    const next =
      serverOptions.find(s => s.id !== activeServerId && !failedServersRef.current.has(s.id)) ||
      serverOptions.find(s => s.id !== activeServerId);
    if (!next) return false;
    setCodecError(false);
    setActiveServerId(next.id);
    if (reason) {
      console.info(`[VideoPlayer] Auto-failover -> ${next.label} (${next.provider}): ${reason}`);
    }
    return true;
  }, [serverOptions, activeServerId]);

  // Client-Side Watchdog Auto-Failover: if iframe fails to initialize within 5s, advance cleanly
  useEffect(() => {
    if (!activePlayerContent || !isEmbed || serverOptions.length <= 1) return;
    iframeLoadedRef.current = false;
    const timer = window.setTimeout(() => {
      if (!iframeLoadedRef.current) {
        advanceToNextServer('5s embed load watchdog timeout');
      }
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [activePlayerContent, isEmbed, activeServerId, currentVideoSrc, serverOptions.length, advanceToNextServer]);

  // ── HLS.js + Native HTML5 Video Stream Initialization ────────────────────
  useEffect(() => {
    if (!activePlayerContent || !currentVideoSrc || isEmbed || adChecking || (!adFinished && adConfig?.enabled)) {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      return;
    }

    const video = videoRef.current;
    if (!video) return;

    const isHls = isHlsStreamUrl(currentVideoSrc);

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    if (isHls && Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: true,
        backBufferLength: 90,
      });
      hlsRef.current = hls;
      hls.loadSource(currentVideoSrc);
      hls.attachMedia(video);

      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        setCodecError(false);
        video.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
      });

      hls.on(Hls.Events.LEVEL_LOADED, (_event, data) => {
        if (data?.details?.totalduration) {
          setDuration(data.details.totalduration);
        }
      });

      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) {
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
            hls.startLoad();
          } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
            hls.recoverMediaError();
          } else {
            hls.destroy();
            hlsRef.current = null;
            setCodecError(true);
          }
        }
      });

      return () => {
        if (hlsRef.current) {
          hlsRef.current.destroy();
          hlsRef.current = null;
        }
      };
    } else if (isHls && video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = currentVideoSrc;
    } else {
      video.src = currentVideoSrc;
    }
  }, [activePlayerContent, currentVideoSrc, isEmbed, adChecking, adFinished, adConfig?.enabled]);

  if (!activePlayerContent) return null;

  // Episode metadata parser
  const episodeMeta = {
    pill: isSeries && activeEpisode ? `[S${activeEpisode.seasonNumber} • E${activeEpisode.episodeNumber}]` : null,
    title: isSeries && activeEpisode
      ? `${activePlayerContent.title} – ${activeEpisode.title || `Episode ${activeEpisode.episodeNumber}`}`
      : activePlayerContent.title,
  };

  // ── Controls idle-hide (3 seconds of inactivity) ─────────────────────────
  const handleUserActivity = () => {
    setShowControls(true);
    if (controlsTimerRef.current) window.clearTimeout(controlsTimerRef.current);
    controlsTimerRef.current = window.setTimeout(() => {
      if (isPlaying) {
        setShowControls(false);
        setShowSettings(false);
        setShowAudioSubs(false);
      }
    }, 3500);
  };

  const handleContainerTap = (e: React.MouseEvent | React.TouchEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest('button') || target.closest('input') || target.closest('a')) return;

    if (!showControls) {
      setShowControls(true);
      if (controlsTimerRef.current) window.clearTimeout(controlsTimerRef.current);
      controlsTimerRef.current = window.setTimeout(() => {
        if (isPlaying) setShowControls(false);
      }, 3500);
    } else if (isPlaying) {
      setShowControls(false);
      setShowSettings(false);
      setShowAudioSubs(false);
    }
  };

  // ── Play / Pause ──────────────────────────────────────────────────────────
  const togglePlay = () => {
    if (!videoRef.current) return;
    if (isPlaying) {
      videoRef.current.pause();
      setIsPlaying(false);
    } else {
      videoRef.current.play().catch(console.error);
      setIsPlaying(true);
    }
  };

  // ── Time update → save progress ───────────────────────────────────────────
  const handleTimeUpdate = () => {
    if (!videoRef.current) return;
    const cur = videoRef.current.currentTime;
    const dur = videoRef.current.duration || 1;
    setCurrentTime(cur);
    setDuration(dur);
    saveWatchProgress({
      contentId: activePlayerContent.id,
      contentType: activePlayerContent.type,
      title: activePlayerContent.title,
      posterUrl: activePlayerContent.posterUrl,
      percent: Math.round((cur / dur) * 100),
      currentTime: cur,
      duration: dur,
      episodeId: activeEpisode?.id,
      seasonNumber: activeEpisode?.seasonNumber,
      episodeNumber: activeEpisode?.episodeNumber,
    });
  };

  const handleLoadedMetadata = () => {
    if (!videoRef.current) return;
    setDuration(videoRef.current.duration || 0);
    videoRef.current.play()
      .then(() => setIsPlaying(true))
      .catch(() => setIsPlaying(false));
  };

  const handleVideoError = () => setCodecError(true);

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!videoRef.current) return;
    const seekTo = (parseFloat(e.target.value) / 100) * duration;
    videoRef.current.currentTime = seekTo;
    setCurrentTime(seekTo);
  };

  const skipTime = (seconds: number) => {
    if (!videoRef.current) return;
    videoRef.current.currentTime = Math.max(
      0,
      Math.min(duration, videoRef.current.currentTime + seconds),
    );
  };

  const toggleMute = () => {
    if (!videoRef.current) return;
    const newMuted = !isMuted;
    videoRef.current.muted = newMuted;
    setIsMuted(newMuted);
  };

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!videoRef.current) return;
    const val = parseFloat(e.target.value);
    videoRef.current.volume = val;
    videoRef.current.muted = val === 0;
    setVolume(val);
    setIsMuted(val === 0);
  };

  const handleSpeedChange = (speed: number) => {
    setPlaybackRate(speed);
    if (videoRef.current) {
      videoRef.current.playbackRate = speed;
    }
    setShowSettings(false);
  };

  const togglePiP = async () => {
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (videoRef.current && document.pictureInPictureEnabled) {
        await videoRef.current.requestPictureInPicture();
      }
    } catch (err) {
      console.warn('PiP error:', err);
    }
  };

  // Fullscreen with auto-rotation handling
  const toggleFullscreen = async () => {
    if (!containerRef.current) return;
    try {
      const isCurrentlyFs = !!(
        document.fullscreenElement ||
        (document as any).webkitFullscreenElement ||
        (document as any).mozFullScreenElement ||
        (document as any).msFullscreenElement
      );

      if (!isCurrentlyFs) {
        if (containerRef.current.requestFullscreen) {
          await containerRef.current.requestFullscreen({ navigationUI: 'hide' } as any);
        } else if ((containerRef.current as any).webkitRequestFullscreen) {
          await (containerRef.current as any).webkitRequestFullscreen();
        } else if (videoRef.current && (videoRef.current as any).webkitEnterFullscreen) {
          (videoRef.current as any).webkitEnterFullscreen();
        }
        setIsFullscreen(true);
        if (window.screen?.orientation && 'lock' in window.screen.orientation) {
          (window.screen.orientation as any).lock('landscape').catch(() => {});
        }
      } else {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        } else if ((document as any).webkitExitFullscreen) {
          await (document as any).webkitExitFullscreen();
        }
        setIsFullscreen(false);
        if (window.screen?.orientation?.unlock) {
          try {
            window.screen.orientation.unlock();
          } catch {}
        }
      }
    } catch (err) {
      console.warn('Fullscreen toggle error:', err);
    }
  };

  const handleClose = async () => {
    await exitLandscapeFullscreen();
    closePlayer();
  };

  // Series: find next episode
  const findNextEpisode = (): Episode | null => {
    if (!isSeries || !activePlayerContent.seasons || !activeEpisode) return null;
    const season = activePlayerContent.seasons.find(
      s => s.seasonNumber === activeEpisode.seasonNumber,
    );
    if (!season) return null;
    const idx = season.episodes.findIndex(e => e.id === activeEpisode.id);
    if (idx < season.episodes.length - 1) return season.episodes[idx + 1];
    const next = activePlayerContent.seasons.find(
      s => s.seasonNumber === activeEpisode.seasonNumber + 1,
    );
    return next?.episodes.length ? next.episodes[0] : null;
  };

  const nextEp = findNextEpisode();

  const handleSwitchEpisode = (ep: Episode) => {
    startPlaying(activePlayerContent, ep);
    setShowEpisodeDrawer(false);
    setCodecError(false);
    if (videoRef.current) {
      videoRef.current.currentTime = 0;
      videoRef.current.play().catch(console.error);
      setIsPlaying(true);
    }
  };

  // Render native advertisement pre-roll before main playback
  if (!adFinished && adConfig && adConfig.enabled && adConfig.mediaUrl && !adChecking) {
    return (
      <AdPreroll
        adConfig={adConfig}
        onComplete={() => setAdFinished(true)}
        onClose={closePlayer}
      />
    );
  }

  return (
    <div
      ref={containerRef}
      className={`media-player-container ${isFullscreen ? 'is-fullscreen' : ''}`}
      onMouseMove={handleUserActivity}
      onTouchStart={handleUserActivity}
      onClick={handleContainerTap}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 2000,
        backgroundColor: '#000',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        userSelect: 'none',
        overflow: 'hidden',
        width: '100vw',
        maxWidth: '100vw',
        height: '100vh',
        maxHeight: '100vh',
      }}
    >
      {/* ── Video wrapper ──────────────────────────── */}
      {isEmbed ? (
        <div
          style={{
            position: 'relative',
            width: '100%',
            maxWidth: '100vw',
            height: '100%',
            maxHeight: '100vh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
          }}
        >
          <iframe
            ref={iframeRef}
            key={`${resolvedEmbedUrl}-${compatMode ? 'compat' : 'sandbox'}`}
            src={resolvedEmbedUrl}
            title={activePlayerContent.title}
            className="w-full h-full border-0"
            allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
            allowFullScreen
            referrerPolicy="no-referrer"
            sandbox={compatMode ? undefined : 'allow-scripts allow-same-origin allow-forms allow-presentation'}
            onLoad={() => {
              iframeLoadedRef.current = true;
              sendIframeMaxVolume();
            }}
            onError={() => {
              advanceToNextServer('iframe error event');
            }}
            style={{
              width: '100%',
              height: '100%',
              border: 0,
            }}
          />
        </div>
      ) : (
        <div
          style={{
            position: 'relative',
            width: '100%',
            maxWidth: '100vw',
            height: '100%',
            maxHeight: '100vh',
            backgroundColor: '#000',
            overflow: 'hidden',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {/* Poster — visible until playback starts */}
          {activePlayerContent.posterUrl && !isPlaying && !codecError && (
            <img
              src={activePlayerContent.posterUrl}
              alt="poster"
              style={{
                position: 'absolute',
                inset: 0,
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                zIndex: 1,
                pointerEvents: 'none',
              }}
            />
          )}

          {/* Codec-unsupported overlay */}
          {codecError && (
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                position: 'absolute',
                inset: 0,
                zIndex: 10,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: 'rgba(0, 0, 0, 0.88)',
                padding: '28px',
                gap: '16px',
                textAlign: 'center',
              }}
            >
              <AlertTriangle size={48} color="#F5A623" strokeWidth={1.5} />
              <p style={{ fontSize: '17px', fontWeight: 700, color: '#FFFFFF', margin: 0 }}>
                Stream or codec unavailable
              </p>
              <p
                style={{
                  fontSize: '14px',
                  color: 'rgba(255,255,255,0.65)',
                  margin: 0,
                  lineHeight: 1.6,
                  maxWidth: '360px',
                }}
              >
                This browser requires <strong style={{ color: '#fff' }}>H.264 (MP4)</strong> or <strong style={{ color: '#fff' }}>HLS (.m3u8)</strong> video.
                {serverOptions.some(s => s.id !== activeServerId) && ' You can switch to Server 1 or Server 2 below.'}
              </p>
              {serverOptions.some(s => s.id !== activeServerId) && (
                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', justifyContent: 'center' }}>
                  {serverOptions
                    .filter(s => s.id !== activeServerId)
                    .map(srv => (
                      <button
                        key={srv.id}
                        onClick={() => {
                          setCodecError(false);
                          setActiveServerId(srv.id);
                        }}
                        style={{
                          padding: '9px 16px',
                          backgroundColor: '#E50914',
                          borderRadius: '8px',
                          color: '#FFFFFF',
                          fontWeight: 700,
                          fontSize: '13px',
                          border: 'none',
                          cursor: 'pointer'
                        }}
                      >
                        Try {srv.label} ({srv.provider})
                      </button>
                    ))}
                </div>
              )}
            </div>
          )}

          {/* Native HTML5 / HLS.js video with cover notch-to-notch fit */}
          <video
            ref={videoRef}
            style={{
              width: '100%',
              height: '100%',
              maxWidth: '100vw',
              maxHeight: '100vh',
              objectFit: videoFit,
              display: 'block',
              position: 'relative',
              zIndex: 2,
            }}
            preload="metadata"
            playsInline
            // @ts-ignore
            webkit-playsinline="true"
            onTimeUpdate={handleTimeUpdate}
            onLoadedMetadata={handleLoadedMetadata}
            onError={handleVideoError}
            onClick={togglePlay}
            onEnded={() => {
              setIsPlaying(false);
              if (nextEp) handleSwitchEpisode(nextEp);
            }}
          />
        </div>
      )}

      {/* ── ISOLATED TOP BAR (z-30+ with stopPropagation): Server Switcher, Boost, Episodes, Fullscreen, '✕' Close ── */}
      <div
        className="player-controls-top"
        onClick={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          padding: isMobile ? '12px 14px' : '18px 24px',
          background: 'linear-gradient(180deg, rgba(0,0,0,0.88) 0%, transparent 100%)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
          zIndex: 35,
          opacity: (showControls || isEmbed) ? 1 : 0,
          pointerEvents: (showControls || isEmbed) ? 'auto' : 'none',
          transition: 'opacity 0.25s cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      >
        <div style={{ minWidth: 0, overflow: 'hidden', flex: 1 }}>
          <div style={{ fontSize: '13px', fontWeight: 700, color: '#FFFFFF', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {episodeMeta.title}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
          {(serverOptions.length > 0 || isEmbed) && (
            <ServerSwitcherBar
              servers={serverOptions}
              activeServerId={activeServerId}
              onSelectServer={(srv) => {
                setCodecError(false);
                setActiveServerId(srv.id);
              }}
              onNextServer={() => advanceToNextServer('manual next server')}
              isEmbed={isEmbed}
              compatMode={compatMode}
              onToggleCompatMode={() => setCompatMode(prev => !prev)}
              boostLevel={boostLevel}
              onCycleBoost={cycleBoostLevel}
              compact={isMobile}
            />
          )}

          {isSeries && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                setShowEpisodeDrawer(true);
              }}
              onTouchStart={(e) => e.stopPropagation()}
              style={{
                color: '#FFFFFF',
                background: 'rgba(0, 0, 0, 0.45)',
                border: '1px solid rgba(255, 255, 255, 0.14)',
                borderRadius: '9999px',
                padding: isMobile ? '6px 10px' : '8px 14px',
                height: isMobile ? '36px' : '42px',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
                backdropFilter: 'blur(10px)',
              }}
              aria-label="Episodes list"
            >
              <ListVideo size={16} />
              {!isMobile && <span>Episodes</span>}
            </button>
          )}

          {isEmbed && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                toggleFullscreen();
              }}
              style={{
                color: '#FFFFFF',
                background: 'rgba(0, 0, 0, 0.45)',
                border: '1px solid rgba(255, 255, 255, 0.14)',
                borderRadius: '50%',
                width: isMobile ? '36px' : '42px',
                height: isMobile ? '36px' : '42px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                backdropFilter: 'blur(10px)',
              }}
              title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
              aria-label="Toggle Fullscreen"
            >
              {isFullscreen ? <Minimize size={18} /> : <Maximize size={18} />}
            </button>
          )}

          <button
            onClick={(e) => {
              e.stopPropagation();
              handleClose();
            }}
            style={{
              color: '#FFFFFF',
              background: 'rgba(0, 0, 0, 0.45)',
              border: '1px solid rgba(255, 255, 255, 0.14)',
              borderRadius: '50%',
              width: isMobile ? '36px' : '42px',
              height: isMobile ? '36px' : '42px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              backdropFilter: 'blur(10px)',
            }}
            title="Close Player"
            aria-label="Close Player"
          >
            <X size={20} strokeWidth={2.2} />
          </button>
        </div>
      </div>

      {/* Audio Booster OSD helper pill */}
      {boostOsdMessage && (
        <div
          style={{
            position: 'absolute',
            top: isMobile ? '62px' : '74px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 45,
            padding: '8px 16px',
            borderRadius: '9999px',
            backgroundColor: 'rgba(15, 23, 42, 0.92)',
            border: '1px solid rgba(250, 204, 21, 0.45)',
            color: '#FEF08A',
            fontSize: '12px',
            fontWeight: 700,
            whiteSpace: 'nowrap',
            pointerEvents: 'none',
            boxShadow: '0 8px 24px rgba(0, 0, 0, 0.55)',
            backdropFilter: 'blur(10px)',
          }}
        >
          {boostOsdMessage}
        </div>
      )}

      {/* ── CENTER CONTROLS: -10s, PROMINENT SOLID PLAY/PAUSE, +10s ───────── */}
      {!isEmbed && !codecError && (
        <div
          style={{
            position: 'absolute',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: isMobile ? '28px' : '48px',
            zIndex: 30,
            opacity: showControls ? 1 : 0,
            pointerEvents: showControls ? 'auto' : 'none',
            transition: 'opacity 0.25s cubic-bezier(0.16, 1, 0.3, 1)',
          }}
        >
          {/* -10s Rewind */}
          <button
            onClick={(e) => {
              e.stopPropagation();
              skipTime(-10);
            }}
            style={{
              position: 'relative',
              width: isMobile ? '52px' : '64px',
              height: isMobile ? '52px' : '64px',
              borderRadius: '50%',
              backgroundColor: 'rgba(15, 15, 20, 0.55)',
              border: '1px solid rgba(255, 255, 255, 0.15)',
              color: '#FFFFFF',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              backdropFilter: 'blur(8px)',
              transition: 'transform 0.15s ease, background-color 0.2s',
            }}
            title="Rewind 10 seconds"
            aria-label="Rewind 10 seconds"
          >
            <RotateCcw size={isMobile ? 22 : 26} strokeWidth={2.2} />
            <span style={{ fontSize: '9px', fontWeight: 800, marginTop: '-2px', letterSpacing: '-0.02em' }}>10</span>
          </button>

          {/* Large Solid White Play / Pause */}
          <button
            onClick={(e) => {
              e.stopPropagation();
              togglePlay();
            }}
            style={{
              width: isMobile ? '72px' : '88px',
              height: isMobile ? '72px' : '88px',
              borderRadius: '50%',
              backgroundColor: '#FFFFFF',
              border: 'none',
              color: '#0A0A0E',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              boxShadow: '0 8px 30px rgba(0, 0, 0, 0.7), 0 0 40px rgba(255, 255, 255, 0.35)',
              transition: 'transform 0.15s cubic-bezier(0.16, 1, 0.3, 1), background-color 0.2s',
            }}
            title={isPlaying ? 'Pause' : 'Play'}
            aria-label={isPlaying ? 'Pause' : 'Play'}
          >
            {isPlaying ? (
              <Pause size={isMobile ? 36 : 44} fill="#0A0A0E" color="#0A0A0E" />
            ) : (
              <Play size={isMobile ? 36 : 44} fill="#0A0A0E" color="#0A0A0E" style={{ marginLeft: '4px' }} />
            )}
          </button>

          {/* +10s Forward */}
          <button
            onClick={(e) => {
              e.stopPropagation();
              skipTime(10);
            }}
            style={{
              position: 'relative',
              width: isMobile ? '52px' : '64px',
              height: isMobile ? '52px' : '64px',
              borderRadius: '50%',
              backgroundColor: 'rgba(15, 15, 20, 0.55)',
              border: '1px solid rgba(255, 255, 255, 0.15)',
              color: '#FFFFFF',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              backdropFilter: 'blur(8px)',
              transition: 'transform 0.15s ease, background-color 0.2s',
            }}
            title="Forward 10 seconds"
            aria-label="Forward 10 seconds"
          >
            <RotateCw size={isMobile ? 22 : 26} strokeWidth={2.2} />
            <span style={{ fontSize: '9px', fontWeight: 800, marginTop: '-2px', letterSpacing: '-0.02em' }}>10</span>
          </button>
        </div>
      )}

      {/* ── MID-RIGHT FLOATING PILL: ▶ Next EP ───────────────────────────── */}
      {isSeries && nextEp && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            handleSwitchEpisode(nextEp);
          }}
          style={{
            position: 'absolute',
            right: isMobile ? '16px' : '32px',
            top: '50%',
            transform: 'translateY(-50%)',
            zIndex: 32,
            backgroundColor: 'rgba(20, 20, 26, 0.85)',
            border: '1px solid rgba(255, 255, 255, 0.18)',
            color: '#FFFFFF',
            borderRadius: '9999px',
            padding: isMobile ? '8px 14px' : '10px 18px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            fontSize: isMobile ? '12px' : '13px',
            fontWeight: 700,
            cursor: 'pointer',
            backdropFilter: 'blur(12px)',
            boxShadow: '0 4px 20px rgba(0,0,0,0.5)',
            opacity: showControls ? 1 : 0,
            pointerEvents: showControls ? 'auto' : 'none',
            transition: 'opacity 0.25s ease, transform 0.2s ease, background-color 0.2s',
          }}
          title={`Next: ${nextEp.title}`}
          aria-label="Next Episode"
        >
          <Play size={14} fill="#FFFFFF" color="#FFFFFF" />
          <span>Next EP</span>
        </button>
      )}

      {/* ── BOTTOM CONTROLS BAR: FULL-WIDTH SLEEK RED SEEKBAR & EXACT NETFLIX-STYLE BAR ── */}
      {!isEmbed && (
        <div
          className="player-controls-bottom"
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'absolute',
            bottom: 0,
            left: 0,
            right: 0,
            padding: isMobile ? '10px 16px 20px' : '16px 32px 28px',
            background: 'linear-gradient(0deg, rgba(0,0,0,0.95) 0%, rgba(0,0,0,0.6) 65%, transparent 100%)',
            zIndex: 25,
            opacity: showControls ? 1 : 0,
            pointerEvents: showControls ? 'auto' : 'none',
            transition: 'opacity 0.3s cubic-bezier(0.16, 1, 0.3, 1)',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          {/* Full-width sleek red seekbar */}
          <div style={{ position: 'relative', width: '100%', display: 'flex', alignItems: 'center' }}>
            <input
              type="range"
              min="0"
              max="100"
              step="0.1"
              value={duration > 0 ? (currentTime / duration) * 100 : 0}
              onChange={handleSeek}
              style={{
                width: '100%',
                height: '4px',
                accentColor: '#E50914',
                cursor: 'pointer',
                borderRadius: '9999px',
                outline: 'none',
              }}
              aria-label="Seek timeline"
            />
          </div>

          {/* Action Row */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              width: '100%',
            }}
          >
            {/* Bottom Left: Mini Play/Pause, Volume, Time counter */}
            <div style={{ display: 'flex', alignItems: 'center', gap: isMobile ? '10px' : '16px' }}>
              <button
                onClick={togglePlay}
                style={{
                  color: '#FFFFFF',
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '4px',
                }}
                aria-label={isPlaying ? 'Pause' : 'Play'}
              >
                {isPlaying ? <Pause size={20} fill="#FFF" /> : <Play size={20} fill="#FFF" />}
              </button>

              {/* Volume */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <button
                  onClick={toggleMute}
                  style={{
                    color: '#FFFFFF',
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '4px',
                  }}
                  aria-label={isMuted ? 'Unmute' : 'Mute'}
                >
                  {isMuted || volume === 0 ? <VolumeX size={20} /> : <Volume2 size={20} />}
                </button>
                {!isMobile && (
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={isMuted ? 0 : volume}
                    onChange={handleVolumeChange}
                    style={{ width: '64px', height: '4px', accentColor: '#E50914', cursor: 'pointer' }}
                    aria-label="Volume slider"
                  />
                )}
              </div>

              {/* Time counter: 04:43 / 54:18 */}
              <span style={{ fontSize: isMobile ? '12px' : '13px', color: 'rgba(255, 255, 255, 0.85)', fontWeight: 600, letterSpacing: '0.02em' }}>
                {formatSeconds(currentTime)} / {formatSeconds(duration)}
              </span>
            </div>

            {/* Bottom Center: Season/Episode pill: [S2 • E4] The Gentlemen – The Bigger... */}
            <div
              style={{
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                padding: '0 12px',
                minWidth: 0,
                overflow: 'hidden',
              }}
            >
              {episodeMeta.pill && (
                <span
                  style={{
                    padding: '2px 8px',
                    borderRadius: '4px',
                    backgroundColor: 'rgba(255, 255, 255, 0.15)',
                    color: '#FFFFFF',
                    fontSize: isMobile ? '11px' : '12px',
                    fontWeight: 700,
                    letterSpacing: '0.04em',
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                  }}
                >
                  {episodeMeta.pill}
                </span>
              )}
              <span
                style={{
                  fontSize: isMobile ? '12px' : '14px',
                  fontWeight: 600,
                  color: '#FFFFFF',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  opacity: 0.9,
                }}
              >
                {episodeMeta.title}
              </span>
            </div>

            {/* Bottom Right: Audio/Subtitles, PiP, CC, Settings, Fullscreen */}
            <div style={{ display: 'flex', alignItems: 'center', gap: isMobile ? '12px' : '18px', flexShrink: 0 }}>
              {/* Audio/Subtitles Dialog Icon */}
              <button
                onClick={() => {
                  setShowAudioSubs(prev => !prev);
                  setShowSettings(false);
                }}
                style={{
                  background: 'none',
                  border: 'none',
                  color: showAudioSubs ? '#E50914' : '#FFFFFF',
                  cursor: 'pointer',
                  padding: '4px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
                title="Audio & Subtitles"
                aria-label="Audio & Subtitles"
              >
                <MessageSquare size={19} />
              </button>

              {/* PiP */}
              <button
                onClick={togglePiP}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#FFFFFF',
                  cursor: 'pointer',
                  padding: '4px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
                title="Picture-in-Picture"
                aria-label="Picture-in-Picture"
              >
                <PictureInPicture size={19} />
              </button>

              {/* CC Pill */}
              <button
                onClick={() => setSubtitlesEnabled(prev => !prev)}
                style={{
                  background: subtitlesEnabled ? 'rgba(229, 9, 20, 0.2)' : 'rgba(255, 255, 255, 0.1)',
                  border: `1px solid ${subtitlesEnabled ? '#E50914' : 'rgba(255, 255, 255, 0.3)'}`,
                  color: subtitlesEnabled ? '#E50914' : '#FFFFFF',
                  borderRadius: '4px',
                  padding: '2px 6px',
                  fontSize: '11px',
                  fontWeight: 800,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  letterSpacing: '0.05em',
                }}
                title="Toggle Subtitles"
                aria-label="Closed Captions"
              >
                CC
              </button>

              {/* Aspect Ratio Fill/Fit */}
              <button
                onClick={toggleZoom}
                style={{
                  background: 'rgba(255, 255, 255, 0.1)',
                  border: '1px solid rgba(255, 255, 255, 0.25)',
                  borderRadius: '4px',
                  color: videoFit === 'cover' ? '#E50914' : '#FFFFFF',
                  padding: '2px 6px',
                  fontSize: '11px',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
                title={videoFit === 'contain' ? 'Zoom to Fill (Cover)' : 'Original Ratio (Fit)'}
                aria-label="Toggle Video Aspect Ratio"
              >
                {videoFit === 'contain' ? 'FIT' : 'FILL'}
              </button>

              {/* Settings Gear */}
              <button
                onClick={() => {
                  setShowSettings(prev => !prev);
                  setShowAudioSubs(false);
                }}
                style={{
                  background: 'none',
                  border: 'none',
                  color: showSettings ? '#E50914' : '#FFFFFF',
                  cursor: 'pointer',
                  padding: '4px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
                title="Playback Settings"
                aria-label="Playback Settings"
              >
                <Settings size={19} />
              </button>

              {/* Fullscreen */}
              <button
                onClick={toggleFullscreen}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#FFFFFF',
                  cursor: 'pointer',
                  padding: '4px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
                title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
                aria-label="Toggle Fullscreen"
              >
                {isFullscreen ? <Minimize size={20} /> : <Maximize size={20} />}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Settings Dropdown Popup ────────────────────────────────────────── */}
      {showSettings && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'absolute',
            bottom: '70px',
            right: '24px',
            width: '210px',
            backgroundColor: 'rgba(20, 20, 26, 0.95)',
            backdropFilter: 'blur(16px)',
            border: '1px solid rgba(255, 255, 255, 0.15)',
            borderRadius: '10px',
            padding: '12px',
            zIndex: 40,
            boxShadow: '0 8px 30px rgba(0, 0, 0, 0.7)',
          }}
        >
          <div style={{ fontSize: '12px', fontWeight: 700, color: 'rgba(255, 255, 255, 0.5)', textTransform: 'uppercase', marginBottom: '8px', letterSpacing: '0.05em' }}>
            Playback Speed
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            {[0.5, 0.75, 1, 1.25, 1.5, 2].map((speed) => (
              <button
                key={speed}
                onClick={() => handleSpeedChange(speed)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '6px 10px',
                  background: playbackRate === speed ? 'rgba(229, 9, 20, 0.2)' : 'transparent',
                  border: 'none',
                  borderRadius: '6px',
                  color: playbackRate === speed ? '#E50914' : '#FFFFFF',
                  fontSize: '13px',
                  fontWeight: playbackRate === speed ? 700 : 500,
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <span>{speed === 1 ? 'Normal (1x)' : `${speed}x`}</span>
                {playbackRate === speed && <Check size={14} color="#E50914" />}
              </button>
            ))}
          </div>
          <div style={{ marginTop: '10px', paddingTop: '10px', borderTop: '1px solid rgba(255,255,255,0.08)' }}>
            <div style={{ fontSize: '11px', fontWeight: 700, color: 'rgba(255, 255, 255, 0.5)', textTransform: 'uppercase', marginBottom: '6px' }}>
              Embed Sandbox Guard
            </div>
            <button
              onClick={() => setCompatMode(prev => !prev)}
              style={{
                width: '100%',
                padding: '6px 8px',
                borderRadius: '6px',
                border: '1px solid rgba(255,255,255,0.14)',
                backgroundColor: compatMode ? 'rgba(245, 158, 11, 0.2)' : 'rgba(16, 185, 129, 0.18)',
                color: compatMode ? '#FBBF24' : '#34D399',
                fontWeight: 700,
                fontSize: '11px',
                cursor: 'pointer',
                textAlign: 'left',
              }}
            >
              {compatMode ? 'Compat Mode (Un-sandboxed): ON' : 'Compat Mode (Un-sandboxed): OFF'}
            </button>
          </div>
        </div>
      )}

      {/* ── Audio & Subtitles Dropdown Popup ─────────────────────────────────── */}
      {showAudioSubs && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'absolute',
            bottom: '70px',
            right: '60px',
            width: '260px',
            backgroundColor: 'rgba(20, 20, 26, 0.95)',
            backdropFilter: 'blur(16px)',
            border: '1px solid rgba(255, 255, 255, 0.15)',
            borderRadius: '10px',
            padding: '14px',
            zIndex: 40,
            boxShadow: '0 8px 30px rgba(0, 0, 0, 0.7)',
          }}
        >
          <div style={{ fontSize: '12px', fontWeight: 700, color: 'rgba(255, 255, 255, 0.5)', textTransform: 'uppercase', marginBottom: '8px', letterSpacing: '0.05em' }}>
            Audio & Subtitles
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 8px', borderRadius: '6px', backgroundColor: 'rgba(255, 255, 255, 0.05)' }}>
              <span style={{ fontSize: '13px', color: '#FFF' }}>Original Audio</span>
              <Check size={14} color="#E50914" />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 8px', borderRadius: '6px', backgroundColor: 'rgba(255, 255, 255, 0.05)' }}>
              <span style={{ fontSize: '13px', color: '#FFF' }}>English Subtitles</span>
              <button
                onClick={() => setSubtitlesEnabled(prev => !prev)}
                style={{
                  background: subtitlesEnabled ? '#E50914' : 'rgba(255,255,255,0.2)',
                  border: 'none',
                  borderRadius: '12px',
                  width: '36px',
                  height: '20px',
                  cursor: 'pointer',
                  position: 'relative',
                  transition: 'background 0.2s',
                }}
              >
                <div
                  style={{
                    position: 'absolute',
                    top: '2px',
                    left: subtitlesEnabled ? '18px' : '2px',
                    width: '16px',
                    height: '16px',
                    borderRadius: '50%',
                    backgroundColor: '#FFFFFF',
                    transition: 'left 0.2s',
                  }}
                />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Series Episode Drawer ────────────────────────────────────────── */}
      {isSeries && showEpisodeDrawer && activePlayerContent.seasons && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            right: 0,
            width: 'clamp(300px, 85vw, 420px)',
            backgroundColor: 'rgba(14,14,20,0.96)',
            backdropFilter: 'blur(20px)',
            borderLeft: '1px solid rgba(255,255,255,0.1)',
            zIndex: 100,
            display: 'flex',
            flexDirection: 'column',
            padding: '24px 20px',
            animation: 'fadeIn 0.2s ease-out',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px' }}>
            <h3 style={{ fontSize: '18px', fontWeight: 800, color: '#FFF', margin: 0 }}>Select Episode</h3>
            <button
              onClick={() => setShowEpisodeDrawer(false)}
              style={{
                color: 'var(--text-secondary)',
                minWidth: '44px',
                minHeight: '44px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: 'none',
                border: 'none',
                cursor: 'pointer',
              }}
              aria-label="Close episode drawer"
            >
              <X size={22} />
            </button>
          </div>

          {/* Season pills */}
          {activePlayerContent.seasons.length > 1 && (
            <div style={{ display: 'flex', gap: '8px', marginBottom: '18px', overflowX: 'auto', paddingBottom: '4px' }}>
              {activePlayerContent.seasons.map((season, idx) => (
                <button
                  key={season.seasonNumber}
                  onClick={() => setSelectedSeasonIndex(idx)}
                  style={{
                    flex: '1 0 auto',
                    minHeight: '40px',
                    padding: '8px 14px',
                    borderRadius: '8px',
                    fontSize: '13px',
                    fontWeight: 700,
                    border: 'none',
                    backgroundColor: selectedSeasonIndex === idx ? '#E50914' : 'rgba(255,255,255,0.08)',
                    color: '#FFF',
                    cursor: 'pointer',
                  }}
                >
                  Season {season.seasonNumber}
                </button>
              ))}
            </div>
          )}

          {/* Episode list */}
          <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {activePlayerContent.seasons[selectedSeasonIndex]?.episodes.map(ep => {
              const isSelected = activeEpisode?.id === ep.id;
              const epProgress = getProgress(activePlayerContent.id, ep.id);
              const percent = epProgress?.percent ?? (
                epProgress?.duration && epProgress.duration > 0
                  ? Math.round((epProgress.currentTime / epProgress.duration) * 100)
                  : 0
              );
              const clampedPercent = Math.min(Math.max(percent, 0), 100);
              const isWatched = Boolean(epProgress && (epProgress.completed || clampedPercent >= 90));
              const hasProgress = clampedPercent > 0;
              const barFillPercent = isWatched ? 100 : clampedPercent;

              return (
                <div
                  key={ep.id}
                  onClick={() => handleSwitchEpisode(ep)}
                  style={{
                    display: 'flex',
                    gap: '12px',
                    padding: '10px',
                    borderRadius: '12px',
                    backgroundColor: isSelected ? 'rgba(229, 9, 20, 0.15)' : 'rgba(255,255,255,0.04)',
                    border: `1px solid ${isSelected ? '#E50914' : 'rgba(255,255,255,0.06)'}`,
                    cursor: 'pointer',
                    alignItems: 'center',
                  }}
                >
                  {/* Thumbnail with progress bar */}
                  <div style={{ position: 'relative', width: '80px', height: '48px', borderRadius: '6px', overflow: 'hidden', flexShrink: 0, backgroundColor: '#181824' }}>
                    <img
                      src={ep.thumbnailUrl}
                      alt={ep.title}
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    />
                    {hasProgress && (
                      <div
                        style={{
                          position: 'absolute',
                          bottom: 0,
                          left: 0,
                          right: 0,
                          height: '3px',
                          backgroundColor: 'rgba(255, 255, 255, 0.2)',
                          overflow: 'hidden',
                          zIndex: 3,
                        }}
                      >
                        <div
                          style={{
                            width: `${barFillPercent}%`,
                            height: '100%',
                            backgroundColor: '#E50914',
                            transition: 'width 0.3s ease',
                          }}
                        />
                      </div>
                    )}
                  </div>

                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: '11px', fontWeight: 800, color: '#E50914' }}>
                      EPISODE {ep.episodeNumber}
                    </div>
                    <div style={{ fontSize: '14px', fontWeight: 600, color: '#FFF', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {ep.title}
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{ep.duration}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
