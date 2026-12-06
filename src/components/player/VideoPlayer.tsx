import React, { useRef, useState, useEffect, useMemo } from 'react';
import Hls from 'hls.js';
import { useApp } from '../../context/AppContext';
import { Episode } from '../../types/content';
import { formatSeconds } from '../../utils/formatters';
import {
  parseEmbedUrl,
  parseYouTubeUrl,
  isHlsStreamUrl,
  buildFallbackEmbedServers,
  PlayerServerOption,
} from '../../utils/mediaUrl';
import {
  usePopupBlocker,
  enterLandscapeFullscreen,
  exitLandscapeFullscreen,
  togglePlayerOrientation,
  detectCurrentOrientation,
  PlayerOrientationMode,
} from './hooks/usePopupBlocker';
import {
  PlayerAudioTrack,
  mapHlsAudioTracks,
  mapNativeVideoAudioTracks,
} from '../../utils/audioTracks';
import {
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
  Maximize,
  Minimize,
  X,
  AlertTriangle,
  Settings,
  MessageSquare,
  PictureInPicture,
  Check,
  Languages,
  Smartphone,
  Cast,
  Server,
  ChevronDown,
  RefreshCw,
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
    showToast,
  } = useApp();

  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const controlsTimerRef = useRef<number | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  // Default zoom starts at 1.0 (fit / object-contain) so controls are never clipped on launch
  const [zoomMode, setZoomMode] = useState<'fit' | 'fill' | 'zoom'>('fit');
  const toggleZoom = () => setZoomMode(prev => prev === 'fit' ? 'fill' : prev === 'fill' ? 'zoom' : 'fit');
  const [showControls, setShowControls] = useState(true);
  const [showEpisodeDrawer, setShowEpisodeDrawer] = useState(false);
  const [selectedSeasonIndex, setSelectedSeasonIndex] = useState(0);
  const [showSettings, setShowSettings] = useState(false);
  const [showAudioSubs, setShowAudioSubs] = useState(false);
  const [showAudioMenu, setShowAudioMenu] = useState(false);
  const [audioTracks, setAudioTracks] = useState<PlayerAudioTrack[]>([]);
  const [activeAudioTrack, setActiveAudioTrack] = useState<number>(0);
  const [orientationMode, setOrientationMode] = useState<PlayerOrientationMode>(() => detectCurrentOrientation());
  const [cssRotated, setCssRotated] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [subtitlesEnabled, setSubtitlesEnabled] = useState(true);
  const [activeServerId, setActiveServerId] = useState<string>('server1');
  const [showServerMenu, setShowServerMenu] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [serverNotice, setServerNotice] = useState<string | null>(null);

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
      if (!unmounted && entered) {
        setIsFullscreen(true);
        setOrientationMode('landscape');
      }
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

  // Lock document body scroll while player is active (always clear cleanly on unmount)
  useEffect(() => {
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = '';
      document.documentElement.style.overflow = '';
      document.body.style.pointerEvents = '';
    };
  }, []);

  // Reset zoomMode to 'fit' (scale 1, object-contain) on every new video/episode launch
  useEffect(() => {
    setZoomMode('fit');
  }, [activePlayerContent?.id, activeEpisode?.id]);

  // Keep --app-vh synced to exact innerHeight across mobile orientation changes
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const updateAppVh = () => {
      document.documentElement.style.setProperty('--app-vh', `${window.innerHeight * 0.01}px`);
    };
    updateAppVh();
    window.addEventListener('resize', updateAppVh);
    window.addEventListener('orientationchange', updateAppVh);
    return () => {
      window.removeEventListener('resize', updateAppVh);
      window.removeEventListener('orientationchange', updateAppVh);
    };
  }, []);

  // Fetch native advertisement config for active content
  useEffect(() => {
    let active = true;
    setAdConfig(null);
    setAdFinished(false);
    setAdChecking(true);
    api.content.getAdsConfig()
      .then(cfg => {
        if (active) {
          if (cfg && cfg.enabled) {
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
    const tmdbId = activePlayerContent.tmdbId || activePlayerContent.tmdb_id;
    const fallbacks = buildFallbackEmbedServers(
      tmdbId,
      isSeries ? 'series' : 'movie',
      activeEpisode?.seasonNumber || 1,
      activeEpisode?.episodeNumber || 1
    );
    if (rawPrimarySrc) {
      const yt = parseYouTubeUrl(rawPrimarySrc);
      const emb = parseEmbedUrl(rawPrimarySrc);
      const primaryOption: PlayerServerOption = {
        id: 'server1',
        shortLabel: 'S1',
        label: isHlsStreamUrl(rawPrimarySrc) ? 'Server 1 • Auto HLS' : 'Server 1 • Direct',
        provider: isHlsStreamUrl(rawPrimarySrc) ? 'Auto HLS' : 'Direct',
        url: rawPrimarySrc,
        mode: !yt.isYouTube && emb.isEmbed ? 'embed' : 'native',
        sandbox: !yt.isYouTube && emb.isEmbed,
      };
      return [primaryOption, ...fallbacks.filter(f => f.url !== rawPrimarySrc)];
    }
    return fallbacks;
  }, [activePlayerContent, isSeries, activeEpisode?.seasonNumber, activeEpisode?.episodeNumber, rawPrimarySrc]);

  // Reset active server to first available option when content/episode changes
  useEffect(() => {
    if (serverOptions.length > 0) {
      setActiveServerId(serverOptions[0].id);
    }
    setShowServerMenu(false);
    setServerNotice(null);
  }, [activePlayerContent?.id, activeEpisode?.id, rawPrimarySrc]);

  useEffect(() => {
    if (!serverNotice) return;
    const t = window.setTimeout(() => setServerNotice(null), 3200);
    return () => window.clearTimeout(t);
  }, [serverNotice]);

  const activeServer = useMemo(
    () => serverOptions.find(s => s.id === activeServerId) || serverOptions[0],
    [serverOptions, activeServerId]
  );

  const currentVideoSrc = activeServer?.url || rawPrimarySrc;
  const ytInfo = parseYouTubeUrl(currentVideoSrc || '');
  const embedInfo = parseEmbedUrl(currentVideoSrc || '');
  const isEmbed = ytInfo.isYouTube || embedInfo.isEmbed;
  const resolvedEmbedUrl = ytInfo.isYouTube ? (ytInfo.embedUrl || currentVideoSrc) : embedInfo.embedUrl;
  const videoFit: 'contain' | 'cover' = zoomMode === 'fit' ? 'contain' : 'cover';
  const zoomScale = zoomMode === 'zoom' ? 1.18 : (isEmbed && zoomMode === 'fill' ? 1.08 : 1);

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
        const parsedAudio = mapHlsAudioTracks(hls.audioTracks);
        setAudioTracks(parsedAudio);
        setActiveAudioTrack(typeof hls.audioTrack === 'number' && hls.audioTrack >= 0 ? hls.audioTrack : 0);
        const existing = getProgress(activePlayerContent.id, activeEpisode?.id);
        if (existing && !existing.completed && (existing.percent || 0) < 90 && existing.currentTime > 2) {
          try {
            video.currentTime = existing.currentTime;
            setCurrentTime(existing.currentTime);
          } catch {}
        }
        video.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
      });

      hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, (_event, data) => {
        const updated = mapHlsAudioTracks(data?.audioTracks || hls.audioTracks);
        setAudioTracks(updated);
        if (typeof hls.audioTrack === 'number' && hls.audioTrack >= 0) {
          setActiveAudioTrack(hls.audioTrack);
        }
      });

      hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, (_event, data) => {
        if (typeof data?.id === 'number') {
          setActiveAudioTrack(data.id);
        }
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
            const currentIdx = serverOptions.findIndex(s => s.id === activeServerId);
            const nextFallback =
              (currentIdx >= 0 ? serverOptions[currentIdx + 1] : undefined) ||
              serverOptions.find(s => s.id !== activeServerId);
            if (nextFallback) {
              setActiveServerId(nextFallback.id);
              setCodecError(false);
              setServerNotice(`Switching to ${nextFallback.label}...`);
            } else {
              setCodecError(true);
            }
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
      setAudioTracks([]);
    } else {
      video.src = currentVideoSrc;
      setAudioTracks([]);
    }
  }, [activePlayerContent, currentVideoSrc, isEmbed, adChecking, adFinished, adConfig?.enabled]);

  const isEmbedForEffect = Boolean(
    activePlayerContent &&
    (parseYouTubeUrl(currentVideoSrc || '').isYouTube || parseEmbedUrl(currentVideoSrc || '').isEmbed)
  );
  const lastProgressSyncRef = useRef<number>(0);

  // Record embed playback start immediately in Continue Watching
  useEffect(() => {
    if (!activePlayerContent || !isEmbedForEffect || adChecking || (!adFinished && adConfig?.enabled)) return;
    saveWatchProgress({
      contentId: activePlayerContent.id,
      contentType: activePlayerContent.type,
      title: activePlayerContent.title,
      posterUrl: activePlayerContent.posterUrl,
      percent: 10,
      currentTime: 0,
      duration: 0,
      episodeId: activeEpisode?.id,
      seasonNumber: activeEpisode?.seasonNumber,
      episodeNumber: activeEpisode?.episodeNumber,
      completed: false,
    });
    api.library.saveProgress({
      contentId: activePlayerContent.id,
      episodeId: activeEpisode?.id,
      progressPercent: 10,
      currentTimeSeconds: 0,
      durationSeconds: 0,
    }).catch(() => {});
  }, [activePlayerContent?.id, activeEpisode?.id, isEmbedForEffect, adChecking, adFinished, adConfig?.enabled]);

  // Save watch progress on beforeunload / visibilitychange
  useEffect(() => {
    if (!activePlayerContent) return;
    const flushOnExit = () => {
      const vid = videoRef.current;
      if (vid && vid.duration > 0 && vid.currentTime > 1) {
        const pct = Math.min(100, Math.round((vid.currentTime / vid.duration) * 100));
        saveWatchProgress({
          contentId: activePlayerContent.id,
          contentType: activePlayerContent.type,
          title: activePlayerContent.title,
          posterUrl: activePlayerContent.posterUrl,
          percent: pct,
          currentTime: Math.round(vid.currentTime),
          duration: Math.round(vid.duration),
          episodeId: activeEpisode?.id,
          seasonNumber: activeEpisode?.seasonNumber,
          episodeNumber: activeEpisode?.episodeNumber,
        });
        api.library.saveProgress({
          contentId: activePlayerContent.id,
          episodeId: activeEpisode?.id,
          progressPercent: pct,
          currentTimeSeconds: Math.round(vid.currentTime),
          durationSeconds: Math.round(vid.duration),
        }).catch(() => {});
      }
    };
    const onVis = () => {
      if (document.visibilityState === 'hidden') flushOnExit();
    };
    window.addEventListener('beforeunload', flushOnExit);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      flushOnExit();
      window.removeEventListener('beforeunload', flushOnExit);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [activePlayerContent?.id, activeEpisode?.id]);

  const activeAudioLabel = useMemo(() => {
    if (audioTracks.length === 0) return 'Original';
    const found = audioTracks.find(t => t.id === activeAudioTrack) || audioTracks[0];
    return found?.label || 'Original';
  }, [audioTracks, activeAudioTrack]);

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
        setShowAudioMenu(false);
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
      setShowAudioMenu(false);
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

  // ── Time update → save progress (throttled to 5s, guarded against initial 0s overwrite) ───
  const handleTimeUpdate = () => {
    if (!videoRef.current) return;
    const cur = videoRef.current.currentTime;
    const dur = videoRef.current.duration || 1;
    setCurrentTime(cur);
    setDuration(dur);
    const now = Date.now();
    if (cur > 1 && dur > 0 && now - lastProgressSyncRef.current >= 5000) {
      lastProgressSyncRef.current = now;
      const pct = Math.min(100, Math.round((cur / dur) * 100));
      saveWatchProgress({
        contentId: activePlayerContent.id,
        contentType: activePlayerContent.type,
        title: activePlayerContent.title,
        posterUrl: activePlayerContent.posterUrl,
        percent: pct,
        currentTime: Math.round(cur),
        duration: Math.round(dur),
        episodeId: activeEpisode?.id,
        seasonNumber: activeEpisode?.seasonNumber,
        episodeNumber: activeEpisode?.episodeNumber,
      });
      api.library.saveProgress({
        contentId: activePlayerContent.id,
        episodeId: activeEpisode?.id,
        progressPercent: pct,
        currentTimeSeconds: Math.round(cur),
        durationSeconds: Math.round(dur),
      }).catch(() => {});
    }
  };

  const handleLoadedMetadata = () => {
    if (!videoRef.current) return;
    setDuration(videoRef.current.duration || 0);
    const existing = getProgress(activePlayerContent.id, activeEpisode?.id);
    if (existing && !existing.completed && (existing.percent || 0) < 90 && existing.currentTime > 2) {
      try {
        videoRef.current.currentTime = existing.currentTime;
        setCurrentTime(existing.currentTime);
      } catch {}
    }
    if (!hlsRef.current) {
      const native = mapNativeVideoAudioTracks(videoRef.current);
      if (native.tracks.length > 0) {
        setAudioTracks(native.tracks);
        setActiveAudioTrack(native.activeIndex);
      }
    }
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

  const toggleOrientation = async () => {
    const nextMode: PlayerOrientationMode = orientationMode === 'landscape' ? 'portrait' : 'landscape';
    const result = await togglePlayerOrientation(nextMode, containerRef.current);
    setOrientationMode(result.orientation);
    setCssRotated(result.cssRotationFallback);
    if (result.enteredFullscreen) {
      setIsFullscreen(true);
    }
  };

  const handleSelectAudioTrack = (trackIndex: number) => {
    const video = videoRef.current;
    const savedTime = video ? video.currentTime : null;

    if (hlsRef.current) {
      hlsRef.current.audioTrack = trackIndex;
      setActiveAudioTrack(trackIndex);
      if (video && savedTime !== null && !Number.isNaN(savedTime) && Math.abs(video.currentTime - savedTime) > 0.5) {
        try {
          video.currentTime = savedTime;
        } catch {
          // Ignore seek correction errors
        }
      }
      setShowAudioMenu(false);
      return;
    }

    const nativeTracks = (video as any)?.audioTracks;
    if (nativeTracks && typeof nativeTracks.length === 'number') {
      for (let i = 0; i < nativeTracks.length; i++) {
        nativeTracks[i].enabled = i === trackIndex;
      }
    }
    setActiveAudioTrack(trackIndex);
    setShowAudioMenu(false);
  };

  const handleCast = async () => {
    const vid = videoRef.current as any;
    try {
      if (vid?.remote && typeof vid.remote.prompt === 'function') {
        await vid.remote.prompt();
        return;
      }
      if (typeof vid?.webkitShowPlaybackTargetPicker === 'function') {
        vid.webkitShowPlaybackTargetPicker();
        return;
      }
      showToast('Use your browser or device Cast / AirPlay menu to cast to TV.', 'info');
    } catch {
      showToast('No Cast / AirPlay devices available right now.', 'info');
    }
  };

  const handleClose = async () => {
    const vid = videoRef.current;
    if (vid && vid.duration > 0 && vid.currentTime > 1) {
      const pct = Math.min(100, Math.round((vid.currentTime / vid.duration) * 100));
      saveWatchProgress({
        contentId: activePlayerContent.id,
        contentType: activePlayerContent.type,
        title: activePlayerContent.title,
        posterUrl: activePlayerContent.posterUrl,
        percent: pct,
        currentTime: Math.round(vid.currentTime),
        duration: Math.round(vid.duration),
        episodeId: activeEpisode?.id,
        seasonNumber: activeEpisode?.seasonNumber,
        episodeNumber: activeEpisode?.episodeNumber,
      });
      api.library.saveProgress({
        contentId: activePlayerContent.id,
        episodeId: activeEpisode?.id,
        progressPercent: pct,
        currentTimeSeconds: Math.round(vid.currentTime),
        durationSeconds: Math.round(vid.duration),
      }).catch(() => {});
    }
    setCssRotated(false);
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

  // Defer mounting main movie/iframe while checking Admin Ad configuration
  if (adChecking) {
    return (
      <div
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 2500,
          backgroundColor: '#000000',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'rgba(255, 255, 255, 0.72)',
          fontSize: '14px',
          fontWeight: 600,
        }}
      >
        Preparing playback...
      </div>
    );
  }

  // Render native advertisement pre-roll before main playback
  if (!adFinished && adConfig && adConfig.enabled) {
    return (
      <AdPreroll
        adConfig={adConfig}
        onComplete={() => setAdFinished(true)}
        onClose={handleClose}
      />
    );
  }

  return (
    <div
      ref={containerRef}
      className={`media-player-container ${isFullscreen ? 'is-fullscreen' : ''} ${cssRotated ? 'is-css-rotated' : ''}`}
      onMouseMove={handleUserActivity}
      onTouchStart={handleUserActivity}
      onClick={handleContainerTap}
      style={{
        position: 'fixed',
        zIndex: 2000,
        backgroundColor: '#000',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        userSelect: 'none',
        overflow: 'hidden',
        transition: 'transform 0.25s cubic-bezier(0.16, 1, 0.3, 1)',
        ...(cssRotated
          ? {
              top: '50%',
              left: '50%',
              right: 'auto',
              bottom: 'auto',
              width: '100dvh',
              maxWidth: '100dvh',
              height: '100vw',
              maxHeight: '100vw',
              transform: 'translate(-50%, -50%) rotate(90deg)',
              transformOrigin: 'center center',
            }
          : {
              inset: 0,
              width: '100vw',
              maxWidth: '100vw',
              height: 'calc(var(--app-vh, 1dvh) * 100)',
              maxHeight: 'calc(var(--app-vh, 1dvh) * 100)',
            }),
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
            maxHeight: '100dvh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
          }}
        >
          <iframe
            key={`${resolvedEmbedUrl}-${refreshKey}`}
            src={resolvedEmbedUrl}
            title={activePlayerContent.title}
            className="w-full h-full border-0"
            allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
            allowFullScreen
            referrerPolicy="origin"
            sandbox={
              activeServer?.sandbox === false
                ? undefined
                : 'allow-scripts allow-same-origin allow-forms allow-presentation'
            }
            style={{
              width: '100%',
              height: '100%',
              border: 0,
              overflow: 'hidden',
              transform: `scale(${zoomScale})`,
              transformOrigin: 'center center',
              transition: 'transform 0.2s ease',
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
            maxHeight: '100dvh',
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
              </p>
            </div>
          )}

          {/* Native HTML5 / HLS.js video with cover notch-to-notch fit */}
          <video
            ref={videoRef}
            style={{
              width: '100%',
              height: '100%',
              maxWidth: '100vw',
              maxHeight: '100dvh',
              objectFit: videoFit,
              transform: `scale(${zoomScale})`,
              transformOrigin: 'center center',
              transition: 'transform 0.2s ease',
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
            onPause={() => {
              setIsPlaying(false);
              const vid = videoRef.current;
              if (vid && vid.duration > 0 && vid.currentTime > 1) {
                const pct = Math.min(100, Math.round((vid.currentTime / vid.duration) * 100));
                saveWatchProgress({
                  contentId: activePlayerContent.id,
                  contentType: activePlayerContent.type,
                  title: activePlayerContent.title,
                  posterUrl: activePlayerContent.posterUrl,
                  percent: pct,
                  currentTime: Math.round(vid.currentTime),
                  duration: Math.round(vid.duration),
                  episodeId: activeEpisode?.id,
                  seasonNumber: activeEpisode?.seasonNumber,
                  episodeNumber: activeEpisode?.episodeNumber,
                });
                api.library.saveProgress({
                  contentId: activePlayerContent.id,
                  episodeId: activeEpisode?.id,
                  progressPercent: pct,
                  currentTimeSeconds: Math.round(vid.currentTime),
                  durationSeconds: Math.round(vid.duration),
                }).catch(() => {});
              }
            }}
            onError={handleVideoError}
            onClick={togglePlay}
            onEnded={() => {
              setIsPlaying(false);
              if (nextEp) handleSwitchEpisode(nextEp);
            }}
          />
        </div>
      )}

      {/* Auto-fallback toast pill */}
      {serverNotice && (
        <div
          style={{
            position: 'absolute',
            top: isMobile ? '56px' : '68px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 45,
            backgroundColor: 'rgba(15, 23, 42, 0.92)',
            border: '1px solid rgba(245, 197, 24, 0.5)',
            backdropFilter: 'blur(12px)',
            borderRadius: '9999px',
            padding: '7px 14px',
            color: '#F5C518',
            fontSize: '12px',
            fontWeight: 700,
            pointerEvents: 'none',
            boxShadow: '0 8px 24px rgba(0,0,0,0.6)',
            whiteSpace: 'nowrap',
          }}
        >
          {serverNotice}
        </div>
      )}

      {/* ── MINIMALIST TOP-RIGHT SERVER SWITCHER, ORIENTATION, ZOOM & CLOSE ── */}
      <div
        className="player-controls-top"
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          padding: isMobile ? '12px 14px' : '18px 24px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'flex-end',
          gap: '8px',
          zIndex: 40,
          opacity: (showControls || isEmbed || showServerMenu) ? 1 : 0,
          pointerEvents: 'none',
          transition: 'opacity 0.25s cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      >
        {serverOptions.length > 0 && (
          <div style={{ position: 'relative', pointerEvents: (showControls || isEmbed || showServerMenu) ? 'auto' : 'none' }}>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowServerMenu(prev => !prev);
              }}
              onTouchStart={(e) => e.stopPropagation()}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                color: showServerMenu ? '#F5C518' : '#FFFFFF',
                height: isMobile ? '34px' : '38px',
                padding: isMobile ? '0 10px' : '0 13px',
                borderRadius: '9999px',
                backgroundColor: 'rgba(12, 12, 18, 0.78)',
                backdropFilter: 'blur(10px)',
                border: showServerMenu
                  ? '1px solid rgba(245, 197, 24, 0.65)'
                  : '1px solid rgba(255, 255, 255, 0.18)',
                fontSize: '11px',
                fontWeight: 800,
                letterSpacing: '0.03em',
                cursor: 'pointer',
                transition: 'all 0.2s ease',
                flexShrink: 0,
                whiteSpace: 'nowrap',
              }}
              aria-label="Change Server"
              title="Change Streaming Server"
            >
              <Server size={13} color="#F5C518" />
              <span>{isMobile ? (activeServer?.shortLabel || 'Server') : (activeServer?.label || 'Change Server')}</span>
              <ChevronDown
                size={12}
                style={{
                  transform: showServerMenu ? 'rotate(180deg)' : 'rotate(0deg)',
                  transition: 'transform 0.2s ease',
                }}
              />
            </button>

            {showServerMenu && (
              <div
                onClick={(e) => e.stopPropagation()}
                onTouchStart={(e) => e.stopPropagation()}
                style={{
                  position: 'absolute',
                  top: 'calc(100% + 8px)',
                  right: 0,
                  minWidth: '210px',
                  backgroundColor: 'rgba(14, 15, 22, 0.96)',
                  border: '1px solid rgba(255, 255, 255, 0.14)',
                  borderRadius: '14px',
                  padding: '6px',
                  boxShadow: '0 14px 36px rgba(0, 0, 0, 0.75)',
                  backdropFilter: 'blur(16px)',
                  zIndex: 60,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '3px',
                }}
              >
                <div
                  style={{
                    fontSize: '10px',
                    fontWeight: 800,
                    textTransform: 'uppercase',
                    letterSpacing: '0.08em',
                    color: 'rgba(255, 255, 255, 0.5)',
                    padding: '4px 10px 6px',
                  }}
                >
                  Change Server
                </div>
                {serverOptions.map((srv) => {
                  const isActive = srv.id === activeServer?.id;
                  return (
                    <button
                      key={srv.id}
                      type="button"
                      onClick={() => {
                        setActiveServerId(srv.id);
                        setCodecError(false);
                        setShowServerMenu(false);
                        setServerNotice(`Switched to ${srv.label}`);
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '10px',
                        width: '100%',
                        padding: '8px 10px',
                        borderRadius: '9px',
                        border: 'none',
                        backgroundColor: isActive ? 'rgba(245, 197, 24, 0.16)' : 'transparent',
                        color: isActive ? '#F5C518' : '#FFFFFF',
                        fontSize: '12px',
                        fontWeight: isActive ? 700 : 600,
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                    >
                      <span style={{ whiteSpace: 'nowrap' }}>{srv.label}</span>
                      {isActive && <Check size={14} color="#F5C518" />}
                    </button>
                  );
                })}
                <div style={{ height: '1px', backgroundColor: 'rgba(255, 255, 255, 0.1)', margin: '3px 6px' }} />
                <button
                  type="button"
                  onClick={() => {
                    setRefreshKey(k => k + 1);
                    setShowServerMenu(false);
                    if (!isEmbed && videoRef.current) {
                      if (hlsRef.current) {
                        hlsRef.current.startLoad();
                      } else {
                        videoRef.current.load();
                      }
                    }
                    setServerNotice('Refreshing stream...');
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    width: '100%',
                    padding: '8px 10px',
                    borderRadius: '9px',
                    border: 'none',
                    backgroundColor: 'transparent',
                    color: 'rgba(255, 255, 255, 0.85)',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <RefreshCw size={13} />
                  <span>Refresh Stream</span>
                </button>
              </div>
            )}
          </div>
        )}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            toggleOrientation();
          }}
          onTouchStart={(e) => e.stopPropagation()}
          style={{
            color: (orientationMode === 'landscape' || cssRotated) ? '#F5C518' : '#FFFFFF',
            background: 'rgba(12, 12, 18, 0.7)',
            border: (orientationMode === 'landscape' || cssRotated)
              ? '1px solid rgba(245, 197, 24, 0.55)'
              : '1px solid rgba(255, 255, 255, 0.16)',
            borderRadius: '9999px',
            height: isMobile ? '34px' : '38px',
            padding: isMobile ? '0 10px' : '0 12px',
            fontSize: '11px',
            fontWeight: 800,
            letterSpacing: '0.04em',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '5px',
            cursor: 'pointer',
            backdropFilter: 'blur(10px)',
            pointerEvents: (showControls || isEmbed) ? 'auto' : 'none',
          }}
          title={orientationMode === 'landscape' ? 'Switch to Portrait' : 'Switch to Landscape'}
          aria-label={orientationMode === 'landscape' ? 'Switch to Portrait' : 'Switch to Landscape'}
        >
          <Smartphone
            size={13}
            style={{
              transform: orientationMode === 'landscape' ? 'rotate(90deg)' : 'rotate(0deg)',
              transition: 'transform 0.2s ease',
            }}
          />
          <span>{orientationMode === 'landscape' ? 'Landscape' : 'Portrait'}</span>
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            toggleZoom();
          }}
          onTouchStart={(e) => e.stopPropagation()}
          style={{
            color: zoomMode !== 'fit' ? '#F5C518' : '#FFFFFF',
            background: 'rgba(12, 12, 18, 0.7)',
            border: zoomMode !== 'fit' ? '1px solid rgba(245, 197, 24, 0.55)' : '1px solid rgba(255, 255, 255, 0.16)',
            borderRadius: '9999px',
            height: isMobile ? '34px' : '38px',
            padding: isMobile ? '0 10px' : '0 12px',
            fontSize: '11px',
            fontWeight: 800,
            letterSpacing: '0.04em',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            backdropFilter: 'blur(10px)',
            pointerEvents: (showControls || isEmbed) ? 'auto' : 'none',
          }}
          title="Toggle Zoom (Fit / Fill / Zoom)"
          aria-label="Toggle Video Zoom"
        >
          {zoomMode === 'fit' ? 'Fit' : zoomMode === 'fill' ? 'Fill' : 'Zoom'}
        </button>

        <button
          onClick={(e) => {
            e.stopPropagation();
            handleClose();
          }}
          onTouchStart={(e) => e.stopPropagation()}
          style={{
            color: '#FFFFFF',
            background: 'rgba(12, 12, 18, 0.65)',
            border: '1px solid rgba(255, 255, 255, 0.16)',
            borderRadius: '50%',
            width: isMobile ? '36px' : '42px',
            height: isMobile ? '36px' : '42px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            backdropFilter: 'blur(10px)',
            pointerEvents: (showControls || isEmbed) ? 'auto' : 'none',
          }}
          title="Close Player"
          aria-label="Close Player"
        >
          <X size={20} strokeWidth={2.2} />
        </button>
      </div>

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
            paddingTop: isMobile ? '10px' : '16px',
            paddingLeft: 'max(16px, env(safe-area-inset-left))',
            paddingRight: 'max(16px, env(safe-area-inset-right))',
            paddingBottom: 'max(12px, env(safe-area-inset-bottom))',
            background: 'linear-gradient(0deg, rgba(0,0,0,0.95) 0%, rgba(0,0,0,0.6) 65%, transparent 100%)',
            zIndex: 40,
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

            {/* Bottom Right: Audio Language Pill, Audio/Subtitles, PiP, CC, Settings, Fullscreen */}
            <div style={{ display: 'flex', alignItems: 'center', gap: isMobile ? '8px' : '14px', flexShrink: 0, position: 'relative' }}>
              {/* Audio Language Selector Pill */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowAudioMenu(prev => !prev);
                  setShowAudioSubs(false);
                  setShowSettings(false);
                }}
                onTouchStart={(e) => e.stopPropagation()}
                style={{
                  background: showAudioMenu || audioTracks.length > 1
                    ? 'rgba(229, 9, 20, 0.22)'
                    : 'rgba(255, 255, 255, 0.1)',
                  border: showAudioMenu || audioTracks.length > 1
                    ? '1px solid rgba(229, 9, 20, 0.75)'
                    : '1px solid rgba(255, 255, 255, 0.25)',
                  color: '#FFFFFF',
                  borderRadius: '9999px',
                  padding: isMobile ? '3px 8px' : '4px 10px',
                  fontSize: '11px',
                  fontWeight: 700,
                  letterSpacing: '0.02em',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '5px',
                  whiteSpace: 'nowrap',
                }}
                title="Switch Audio Language"
                aria-label={`Audio Language: ${activeAudioLabel}`}
              >
                <Languages size={14} />
                <span>Audio: {activeAudioLabel}</span>
              </button>

              {/* Audio/Subtitles Dialog Icon */}
              <button
                onClick={() => {
                  setShowAudioSubs(prev => !prev);
                  setShowAudioMenu(false);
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

              {/* Aspect Ratio / Zoom Cycle (FIT / FILL / ZOOM) */}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  toggleZoom();
                }}
                onTouchStart={(e) => e.stopPropagation()}
                style={{
                  background: 'rgba(255, 255, 255, 0.1)',
                  border: '1px solid rgba(255, 255, 255, 0.25)',
                  borderRadius: '4px',
                  color: zoomMode !== 'fit' ? '#E50914' : '#FFFFFF',
                  padding: '2px 6px',
                  fontSize: '11px',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
                title="Cycle Zoom (Fit / Fill / Zoom)"
                aria-label="Toggle Video Zoom"
              >
                {zoomMode.toUpperCase()}
              </button>

              {/* Cast / AirPlay */}
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); handleCast(); }}
                onTouchStart={(e) => e.stopPropagation()}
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
                title="Cast to TV / AirPlay"
                aria-label="Cast Video"
              >
                <Cast size={18} />
              </button>

              {/* Settings Gear */}
              <button
                onClick={() => {
                  setShowSettings(prev => !prev);
                  setShowAudioSubs(false);
                  setShowAudioMenu(false);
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
        </div>
      )}

      {/* ── Audio Language Popover ─────────────────────────────────────────── */}
      {showAudioMenu && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'absolute',
            bottom: '70px',
            right: '110px',
            width: '230px',
            backgroundColor: 'rgba(20, 20, 26, 0.95)',
            backdropFilter: 'blur(16px)',
            border: '1px solid rgba(255, 255, 255, 0.15)',
            borderRadius: '10px',
            padding: '14px',
            zIndex: 45,
            boxShadow: '0 8px 30px rgba(0, 0, 0, 0.7)',
          }}
        >
          <div style={{ fontSize: '12px', fontWeight: 700, color: '#E50914', textTransform: 'uppercase', marginBottom: '8px', letterSpacing: '0.05em' }}>
            Audio Language
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '180px', overflowY: 'auto' }}>
            {audioTracks.length > 0 ? (
              audioTracks.map((track) => {
                const isSelected = track.id === activeAudioTrack;
                return (
                  <button
                    key={track.id}
                    type="button"
                    onClick={() => handleSelectAudioTrack(track.id)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '6px 10px',
                      background: isSelected ? 'rgba(229, 9, 20, 0.22)' : 'rgba(255, 255, 255, 0.05)',
                      border: 'none',
                      borderRadius: '6px',
                      color: '#FFFFFF',
                      fontSize: '13px',
                      fontWeight: isSelected ? 700 : 500,
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    <span>{track.label}</span>
                    {isSelected && <Check size={14} color="#E50914" />}
                  </button>
                );
              })
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 10px', borderRadius: '6px', backgroundColor: 'rgba(229, 9, 20, 0.18)' }}>
                <span style={{ fontSize: '13px', color: '#FFF' }}>Original</span>
                <Check size={14} color="#E50914" />
              </div>
            )}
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
            {audioTracks.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '120px', overflowY: 'auto' }}>
                {audioTracks.map((track) => {
                  const isSelected = track.id === activeAudioTrack;
                  return (
                    <button
                      key={track.id}
                      type="button"
                      onClick={() => handleSelectAudioTrack(track.id)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '6px 8px',
                        borderRadius: '6px',
                        border: 'none',
                        backgroundColor: isSelected ? 'rgba(229, 9, 20, 0.22)' : 'rgba(255, 255, 255, 0.05)',
                        color: '#FFF',
                        fontSize: '13px',
                        fontWeight: isSelected ? 700 : 500,
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                    >
                      <span>{track.label}</span>
                      {isSelected && <Check size={14} color="#E50914" />}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 8px', borderRadius: '6px', backgroundColor: 'rgba(255, 255, 255, 0.05)' }}>
                <span style={{ fontSize: '13px', color: '#FFF' }}>Original Audio</span>
                <Check size={14} color="#E50914" />
              </div>
            )}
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
