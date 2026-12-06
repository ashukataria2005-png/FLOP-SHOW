import React, { useRef, useState, useEffect, useCallback, useMemo } from 'react';
import Hls from 'hls.js';
import { formatSeconds } from '../../utils/formatters';
import {
  parseYouTubeUrl,
  parseEmbedUrl,
  isHlsStreamUrl,
  buildFallbackEmbedServers,
  PlayerServerOption,
} from '../../utils/mediaUrl';
import { api } from '../../services/api';
import { useApp } from '../../context/AppContext';
import { AdPreroll, AdConfig } from './AdPreroll';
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
  formatAudioTrackLabel,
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
  AlertCircle,
  Loader2,
  X,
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

export interface MediaPlayerSource {
  title: string;
  subtitle?: string;
  mediaType: 'MAIN' | 'TRAILER';
  url: string;
  poster?: string;
  contentId?: string;
  episodeId?: string;
  durationSeconds?: number;
  initialTimeSeconds?: number;
  vcdnStatus?: string;
  maxResolution?: '720p' | '1080p';
  downloadAllowed?: boolean;
  mimeType?: string;
  format?: 'hls' | 'mp4' | 'embed' | 'dash';
  tmdbId?: string;
  seasonNumber?: number;
  episodeNumber?: number;
  servers?: PlayerServerOption[];
  activeServerId?: string;
  fallbackEmbedUrl?: string;
  audioTracks?: Array<{
    index: number;
    label: string;
    language: string;
    name?: string;
    groupId?: string;
    isDefault?: boolean;
    url?: string;
  }>;
  subtitles?: Array<{
    id?: string;
    label: string;
    language: string;
    url: string;
    format?: string;
  }>;
}

export interface MediaPlayerProps {
  source: MediaPlayerSource | null;
  onClose: () => void;
  onNextEpisode?: () => void;
  onPrevEpisode?: () => void;
  hasNextEpisode?: boolean;
  hasPrevEpisode?: boolean;
}

export const MediaPlayer: React.FC<MediaPlayerProps> = ({
  source,
  onClose,
  onNextEpisode,
  hasNextEpisode,
}) => {
  const { saveWatchProgress, showToast } = useApp();

  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const controlsTimeoutRef = useRef<number | null>(null);
  const progressIntervalRef = useRef<number | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [zoomMode, setZoomMode] = useState<'fit' | 'fill' | 'zoom'>('fit');
  const videoFit: 'contain' | 'cover' = zoomMode === 'fit' ? 'contain' : 'cover';
  const [showControls, setShowControls] = useState(true);
  const [showSettings, setShowSettings] = useState(false);
  const [showAudioSubs, setShowAudioSubs] = useState(false);
  const [showAudioMenu, setShowAudioMenu] = useState(false);
  const [audioTracks, setAudioTracks] = useState<PlayerAudioTrack[]>([]);
  const [activeAudioTrack, setActiveAudioTrack] = useState<number>(0);
  const [orientationMode, setOrientationMode] = useState<PlayerOrientationMode>(() => detectCurrentOrientation());
  const [cssRotated, setCssRotated] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [subtitlesEnabled, setSubtitlesEnabled] = useState(true);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isBuffering, setIsBuffering] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeSubtitleIndex, setActiveSubtitleIndex] = useState<number>(0);
  const [showServerMenu, setShowServerMenu] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [serverNotice, setServerNotice] = useState<string | null>(null);

  // Parent-window popup & click-hijack blocker guard
  usePopupBlocker(true);

  // Source options: Priority 1 Auto HLS + VidSrc / VidLink / VidFast embed fallback
  const serverOptions = useMemo<PlayerServerOption[]>(() => {
    if (!source) return [];
    const providedServers = Array.isArray(source.servers) ? source.servers.filter(s => s && s.url) : [];
    const primaryUrl = (source.url || '').trim();

    if (providedServers.length > 0) {
      if (primaryUrl && !providedServers.some(s => s.url === primaryUrl)) {
        const primaryYt = parseYouTubeUrl(primaryUrl);
        const primaryEmbed = parseEmbedUrl(primaryUrl);
        const directOption: PlayerServerOption = {
          id: 'server1',
          shortLabel: 'S1',
          label: isHlsStreamUrl(primaryUrl, source.mimeType, source.format)
            ? 'Server 1 • Auto HLS'
            : 'Server 1 • Direct',
          provider: isHlsStreamUrl(primaryUrl, source.mimeType, source.format) ? 'Auto HLS' : 'Direct',
          url: primaryUrl,
          mode: !primaryYt.isYouTube && primaryEmbed.isEmbed ? 'embed' : 'native',
          format: source.format,
          sandbox: primaryEmbed.isEmbed,
        };
        return [directOption, ...providedServers.filter(s => s.id !== 'server1')];
      }
      return providedServers;
    }

    if (primaryUrl) {
      const primaryYt = parseYouTubeUrl(primaryUrl);
      const primaryEmbed = parseEmbedUrl(primaryUrl);
      const directOption: PlayerServerOption = {
        id: 'server1',
        shortLabel: 'S1',
        label: isHlsStreamUrl(primaryUrl, source.mimeType, source.format)
          ? 'Server 1 • Auto HLS'
          : 'Server 1 • Direct',
        provider: isHlsStreamUrl(primaryUrl, source.mimeType, source.format) ? 'Auto HLS' : 'Direct',
        url: primaryUrl,
        mode: !primaryYt.isYouTube && primaryEmbed.isEmbed ? 'embed' : 'native',
        format: source.format,
        sandbox: primaryEmbed.isEmbed,
      };
      const fallbackServers = buildFallbackEmbedServers(
        source.tmdbId,
        source.episodeId ? 'series' : 'movie',
        source.seasonNumber,
        source.episodeNumber
      );
      return [directOption, ...fallbackServers];
    }

    return buildFallbackEmbedServers(
      source.tmdbId,
      source.episodeId ? 'series' : 'movie',
      source.seasonNumber,
      source.episodeNumber
    );
  }, [source]);

  const [activeServerId, setActiveServerId] = useState<string>(
    () => source?.activeServerId || serverOptions[0]?.id || 'server1'
  );

  useEffect(() => {
    setActiveServerId(source?.activeServerId || serverOptions[0]?.id || 'server1');
    setShowServerMenu(false);
    setServerNotice(null);
  }, [source?.url, source?.contentId, source?.episodeId]);

  const activeServer = useMemo(
    () => serverOptions.find(s => s.id === activeServerId) || serverOptions[0],
    [serverOptions, activeServerId]
  );

  const activeUrl = activeServer?.url || source?.url || '';

  // Derived loading state for backwards compatibility
  const isLoading = isInitialLoading || isBuffering;

  // Episode metadata parser: [S2 • E4] Title
  const episodeMeta = React.useMemo(() => {
    const sub = source?.subtitle || '';
    const match = sub.match(/S(\d+)\s*E(\d+)[:\s]*(.*)/i) || sub.match(/Season\s*(\d+)\s*Episode\s*(\d+)[:\s]*(.*)/i);
    if (match) {
      const s = match[1];
      const e = match[2];
      const name = match[3]?.trim();
      return {
        pill: `[S${s} • E${e}]`,
        title: name ? `${source?.title} – ${name}` : `${source?.title} – S${s} E${e}`
      };
    }
    if (source?.episodeId) {
      return {
        pill: '[Episode]',
        title: sub ? `${source?.title} – ${sub}` : (source?.title || '')
      };
    }
    return {
      pill: null,
      title: source?.title || ''
    };
  }, [source?.subtitle, source?.title, source?.episodeId]);

  // Advertisement Pre-roll State
  const [adConfig, setAdConfig] = useState<AdConfig | null>(null);
  // adFinished: true for trailers (no ad needed), initially checked for MAIN
  const [adFinished, setAdFinished] = useState<boolean>(
    !source || source.mediaType !== 'MAIN'
  );
  // adChecking: true while we are waiting for getAdsConfig() to resolve.
  // The video element is NOT mounted until adChecking becomes false.
  // This prevents the 1-second video flash before AdPreroll appears.
  const [adChecking, setAdChecking] = useState<boolean>(
    !!(source && source.mediaType === 'MAIN')
  );

  // Determine if source is YouTube or External Embed (Universal URL Classification)
  const youtubeInfo = parseYouTubeUrl(activeUrl);
  const isYouTube = youtubeInfo.isYouTube;
  const embedInfo = parseEmbedUrl(activeUrl);
  const isEmbed = !isYouTube && embedInfo.isEmbed;
  const zoomScale = zoomMode === 'zoom' ? 1.18 : (isEmbed && zoomMode === 'fill' ? 1.08 : 1);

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

  // Auto-Landscape Launch Physics on Mount:
  // Component mount hote hi container fullscreen trigger ho.
  // Mobile screen orientation turant landscape me auto-lock ho jaye:
  // window.screen.orientation.lock('landscape').catch(() => {})
  // Close hote hi ya '✕' dabane par portrait me restore ho jaye.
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

  // Sync fullscreen state & auto-rotation unlock
  useEffect(() => {
    const handleFullscreenChange = () => {
      const isFs = Boolean(
        document.fullscreenElement ||
        (document as any).webkitFullscreenElement ||
        (document as any).mozFullScreenElement ||
        (document as any).msFullscreenElement
      );
      setIsFullscreen(isFs);
      if (!isFs && window.screen?.orientation && 'unlock' in window.screen.orientation) {
        try {
          window.screen.orientation.unlock();
        } catch {
          // Gracefully ignore
        }
      }
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    document.addEventListener('mozfullscreenchange', handleFullscreenChange);
    document.addEventListener('MSFullscreenChange', handleFullscreenChange);

    const video = videoRef.current;
    const handleWebkitBeginFs = () => setIsFullscreen(true);
    const handleWebkitEndFs = () => {
      setIsFullscreen(false);
      if (window.screen?.orientation && 'unlock' in window.screen.orientation) {
        try {
          window.screen.orientation.unlock();
        } catch {}
      }
    };
    if (video) {
      video.addEventListener('webkitbeginfullscreen', handleWebkitBeginFs);
      video.addEventListener('webkitendfullscreen', handleWebkitEndFs);
    }

    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
      document.removeEventListener('mozfullscreenchange', handleFullscreenChange);
      document.removeEventListener('MSFullscreenChange', handleFullscreenChange);
      if (video) {
        video.removeEventListener('webkitbeginfullscreen', handleWebkitBeginFs);
        video.removeEventListener('webkitendfullscreen', handleWebkitEndFs);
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

  // ─── ALL HOOKS UNCONDITIONAL — Rules of Hooks requires this ─────────────────

  // Reset zoomMode to 'fit' (scale 1, object-contain) on every new video/episode launch
  useEffect(() => {
    setZoomMode('fit');
  }, [source?.contentId, source?.episodeId, activeUrl]);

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

  // Fetch ad config once per content/episode for MAIN type
  useEffect(() => {
    let active = true;
    if (source?.mediaType === 'MAIN') {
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
          // Ad check failed — skip ads and proceed to main content immediately
          if (active) setAdFinished(true);
        })
        .finally(() => {
          if (active) setAdChecking(false);
        });
    } else {
      setAdConfig(null);
      setAdFinished(true);
      setAdChecking(false);
    }
    return () => { active = false; };
  }, [source?.contentId, source?.episodeId, source?.mediaType]);

  const hasSeekedRef = useRef(false);
  const sourceRef = useRef(source);
  useEffect(() => {
    sourceRef.current = source;
    hasSeekedRef.current = false;
  }, [source?.url, source?.contentId, source?.episodeId]);

  // Reset player state whenever the active URL changes
  useEffect(() => {
    if (!activeUrl) return;
    setErrorMessage(null);
    setIsInitialLoading(!isYouTube && !isEmbed);
    setIsBuffering(false);
    setCurrentTime(source?.initialTimeSeconds || 0);
    setDuration(0);
    setIsPlaying(false);
    setShowAudioMenu(false);
    if (Array.isArray(source?.audioTracks) && source.audioTracks.length > 0) {
      const seeded: PlayerAudioTrack[] = source.audioTracks.map((t, idx) => ({
        id: typeof t.index === 'number' ? t.index : idx,
        label: formatAudioTrackLabel(t.language, t.label || t.name, idx),
        language: (t.language || 'und').toLowerCase(),
        name: t.name || t.label,
        isDefault: Boolean(t.isDefault),
      }));
      setAudioTracks(seeded);
      const defIdx = seeded.findIndex(t => t.isDefault);
      setActiveAudioTrack(defIdx >= 0 ? seeded[defIdx].id : seeded[0].id);
    } else {
      setAudioTracks([]);
      setActiveAudioTrack(0);
    }
  }, [activeUrl, isYouTube, isEmbed, source?.audioTracks]);

  // YouTube & External Embed safety: clear loading state as soon as iframe is mounted
  useEffect(() => {
    if (isYouTube || isEmbed) {
      setIsInitialLoading(false);
      setIsBuffering(false);
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    }
  }, [isYouTube, isEmbed, activeUrl]);

  const seekToInitialTime = useCallback((vid: HTMLVideoElement) => {
    const target = sourceRef.current?.initialTimeSeconds;
    if (typeof target === 'number' && target > 1 && !hasSeekedRef.current) {
      hasSeekedRef.current = true;
      try {
        vid.currentTime = target;
        setCurrentTime(target);
      } catch (err) {
        console.warn('[Player] Initial seek failed:', err);
      }
    }
  }, []);

  // Sync watch progress to backend & local context
  const recordProgress = useCallback((curTime: number, durTime: number) => {
    const curSource = sourceRef.current;
    if (!curSource || !curSource.contentId || curSource.mediaType === 'TRAILER' || durTime <= 0) return;

    // Guard against overwriting an existing saved position on initial unbuffered mount
    if (curTime < 1 && curSource.initialTimeSeconds && curSource.initialTimeSeconds > 2) {
      return;
    }

    const percent = Math.min(100, Math.round((curTime / durTime) * 100));
    const isCompleted = percent >= 90;

    // Save to local context & storage
    saveWatchProgress({
      contentId: curSource.contentId,
      contentType: curSource.episodeId ? 'series' : 'movie',
      title: curSource.title,
      posterUrl: curSource.poster || '',
      percent,
      currentTime: Math.round(curTime),
      duration: Math.round(durTime),
      episodeId: curSource.episodeId,
      completed: isCompleted
    });

    // Save to backend database API
    api.library.saveProgress({
      contentId: curSource.contentId,
      episodeId: curSource.episodeId,
      progressPercent: percent,
      currentTimeSeconds: Math.round(curTime),
      durationSeconds: Math.round(durTime)
    }).catch(() => {
      // Background sync, suppress transient offline errors
    });
  }, [saveWatchProgress]);

  // Periodic watch progress interval (every 5 seconds)
  useEffect(() => {
    const isYT = source ? parseYouTubeUrl(source.url).isYouTube : false;
    if (!isYT && isPlaying) {
      progressIntervalRef.current = window.setInterval(() => {
        if (videoRef.current && videoRef.current.duration > 0) {
          recordProgress(videoRef.current.currentTime, videoRef.current.duration);
        }
      }, 5000);
    }
    return () => {
      if (progressIntervalRef.current) {
        clearInterval(progressIntervalRef.current);
        progressIntervalRef.current = null;
      }
    };
  }, [isPlaying, source, recordProgress]);

  // Save progress on unmount / close and tab unload
  useEffect(() => {
    const handleSaveOnExit = () => {
      const vid = videoRef.current;
      const curSource = sourceRef.current;
      if (vid && curSource && curSource.mediaType !== 'TRAILER' && vid.duration > 0 && vid.currentTime > 1) {
        recordProgress(vid.currentTime, vid.duration);
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        handleSaveOnExit();
      }
    };

    window.addEventListener('beforeunload', handleSaveOnExit);
    window.addEventListener('pagehide', handleSaveOnExit);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      handleSaveOnExit();
      window.removeEventListener('beforeunload', handleSaveOnExit);
      window.removeEventListener('pagehide', handleSaveOnExit);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [recordProgress]);

  // Poll VCDN transcoding status if video is PROCESSING
  useEffect(() => {
    if (!source || source.vcdnStatus !== 'PROCESSING' || !source.contentId) return;

    let active = true;
    const interval = setInterval(async () => {
      try {
        const mediaRes = source.episodeId
          ? await api.media.getEpisodeMedia(source.episodeId, 'MAIN')
          : await api.media.getContentMedia(source.contentId!, 'MAIN');

        if (!active) return;
        const newStatus = (mediaRes as any)?.vcdnStatus;
        if (newStatus === 'READY' && mediaRes?.url) {
          if (videoRef.current) {
            if (hlsRef.current) {
              hlsRef.current.loadSource(mediaRes.url);
              hlsRef.current.startLoad();
            } else {
              videoRef.current.src = mediaRes.url;
              videoRef.current.load();
            }
            videoRef.current.play().then(() => setIsPlaying(true)).catch(() => {});
          }
          setIsInitialLoading(false);
          setIsBuffering(false);
          clearInterval(interval);
        }
      } catch {
        // Continue polling
      }
    }, 6000);

    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [source?.contentId, source?.episodeId, source?.vcdnStatus]);

  const switchToServer = useCallback((srvId: string, notice?: string) => {
    setActiveServerId(srvId);
    setShowServerMenu(false);
    setErrorMessage(null);
    setIsInitialLoading(false);
    setIsBuffering(false);
    if (notice) {
      setServerNotice(notice);
    }
  }, []);

  useEffect(() => {
    if (!serverNotice) return;
    const t = window.setTimeout(() => setServerNotice(null), 3200);
    return () => window.clearTimeout(t);
  }, [serverNotice]);

  // 7-second buffering / stall watchdog for native HLS streams -> auto-switch to Server 2 (VidSrc)
  useEffect(() => {
    if (!source || isEmbed || isYouTube || !activeUrl || adChecking || (!adFinished && adConfig?.enabled)) {
      return;
    }
    if (!isInitialLoading && !isBuffering) return;

    const currentIdx = serverOptions.findIndex(s => s.id === activeServerId);
    const nextFallback =
      (currentIdx >= 0 ? serverOptions[currentIdx + 1] : undefined) ||
      serverOptions.find(s => s.id !== activeServerId && s.mode === 'embed');

    if (!nextFallback) return;

    const timer = window.setTimeout(() => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      switchToServer(nextFallback.id, `Switching to ${nextFallback.label}...`);
    }, 7000);

    return () => window.clearTimeout(timer);
  }, [
    source,
    isEmbed,
    isYouTube,
    activeUrl,
    adChecking,
    adFinished,
    adConfig?.enabled,
    isInitialLoading,
    isBuffering,
    serverOptions,
    activeServerId,
    switchToServer,
  ]);

  // Initialize video stream: Adaptive HLS via hls.js or native HTML5 video
  useEffect(() => {
    if (!activeUrl || isYouTube || isEmbed || adChecking || (!adFinished && adConfig?.enabled)) return;

    const video = videoRef.current;
    if (!video) return;

    const isHls = isHlsStreamUrl(activeUrl, source?.mimeType, activeServer?.format || source?.format);

    // Clean up any existing Hls instance
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    if (isHls && Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: true,
        backBufferLength: 90
      });

      hlsRef.current = hls;
      hls.loadSource(activeUrl);
      hls.attachMedia(video);

      hls.on(Hls.Events.MANIFEST_PARSED, (_event, data) => {
        // Enforce 720p resolution cap for 24H & 3D Watch Passes
        if (source?.maxResolution === '720p' && data.levels && data.levels.length > 0) {
          let maxCapIndex = -1;
          data.levels.forEach((lvl, idx) => {
            if (lvl.height && lvl.height <= 720) {
              if (maxCapIndex === -1 || (lvl.height > (data.levels[maxCapIndex].height || 0))) {
                maxCapIndex = idx;
              }
            }
          });
          if (maxCapIndex !== -1) {
            hls.autoLevelCapping = maxCapIndex;
          }
        }
        setIsInitialLoading(false);
        setIsBuffering(false);
        setErrorMessage(null);

        const parsedAudio = mapHlsAudioTracks(hls.audioTracks);
        if (parsedAudio.length > 0) {
          setAudioTracks(parsedAudio);
          setActiveAudioTrack(typeof hls.audioTrack === 'number' && hls.audioTrack >= 0 ? hls.audioTrack : 0);
        }

        seekToInitialTime(video);
        video.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
      });

      hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, (_event, data) => {
        const updated = mapHlsAudioTracks(data?.audioTracks || hls.audioTracks);
        if (updated.length > 0) {
          setAudioTracks(updated);
          if (typeof hls.audioTrack === 'number' && hls.audioTrack >= 0) {
            setActiveAudioTrack(hls.audioTrack);
          }
        }
      });

      hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, (_event, data) => {
        if (typeof data?.id === 'number') {
          setActiveAudioTrack(data.id);
        }
      });

      hls.on(Hls.Events.LEVEL_LOADED, (_event, data) => {
        if (data.details.totalduration) {
          setDuration(data.details.totalduration);
        }
      });

      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) {
          switch (data.type) {
            case Hls.ErrorTypes.NETWORK_ERROR:
              console.warn('[HLS] Network error encountered, attempting recovery...');
              hls.startLoad();
              break;
            case Hls.ErrorTypes.MEDIA_ERROR:
              console.warn('[HLS] Media error encountered, attempting recovery...');
              hls.recoverMediaError();
              break;
            default:
              console.error('[HLS] Fatal unrecoverable error:', data);
              hls.destroy();
              hlsRef.current = null;
              setIsInitialLoading(false);
              setIsBuffering(false);
              setIsPlaying(false);
              // Auto-fallback to next available server (e.g. Server 2 VidSrc) if HLS fails
              const currentIdx = serverOptions.findIndex(s => s.id === activeServerId);
              const nextFallback =
                (currentIdx >= 0 ? serverOptions[currentIdx + 1] : undefined) ||
                serverOptions.find(s => s.id !== activeServerId);
              if (nextFallback) {
                switchToServer(nextFallback.id, `Switching to ${nextFallback.label}...`);
                return;
              }
              setErrorMessage('Adaptive HLS stream failed to load. Please switch server or retry.');
              break;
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
      // Safari native HLS support
      video.src = activeUrl;
    } else {
      // Standard MP4 / WebM / direct URL video file
      video.src = activeUrl;
    }
  }, [activeUrl, isYouTube, isEmbed, adChecking, adFinished, adConfig?.enabled, source?.initialTimeSeconds]);

  // Record embed playback start immediately in Continue Watching (since cross-origin iframes hide currentTime)
  useEffect(() => {
    if (!source || !source.contentId || source.mediaType === 'TRAILER') return;
    if (!isEmbed || isYouTube || adChecking || (!adFinished && adConfig?.enabled)) return;

    saveWatchProgress({
      contentId: source.contentId,
      contentType: source.episodeId ? 'series' : 'movie',
      title: source.title,
      posterUrl: source.poster || '',
      percent: 10,
      currentTime: 0,
      duration: 0,
      episodeId: source.episodeId,
      completed: false,
    });
    api.library.saveProgress({
      contentId: source.contentId,
      episodeId: source.episodeId,
      progressPercent: 10,
      currentTimeSeconds: 0,
      durationSeconds: 0,
    }).catch(() => {});
  }, [isEmbed, isYouTube, adChecking, adFinished, adConfig?.enabled, source?.contentId, source?.episodeId]);

  // Cleanup HLS instance on component unmount
  useEffect(() => {
    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, []);

  // Stable callback when preroll ad completes or is skipped
  const handleAdComplete = useCallback(() => {
    setAdFinished(true);
  }, []);

  const activeAudioLabel = useMemo(() => {
    if (audioTracks.length === 0) return 'Original';
    const found = audioTracks.find(t => t.id === activeAudioTrack) || audioTracks[0];
    return found?.label || 'Original';
  }, [audioTracks, activeAudioTrack]);

  // ─── END UNCONDITIONAL HOOKS ─────────────────────────────────────────────────

  if (!source) return null;

  // While ad check is still in-flight, show a neutral loading overlay.
  // This prevents the video from mounting and playing for ~1s before AdPreroll appears.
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
          flexDirection: 'column',
          gap: '16px'
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '14px', pointerEvents: 'none' }}>
          <div
            style={{
              width: '48px',
              height: '48px',
              border: '4px solid rgba(245, 197, 24, 0.2)',
              borderTopColor: 'var(--brand-gold, #F5C518)',
              borderRadius: '50%',
              animation: 'spin 0.8s linear infinite'
            }}
          />
          <span style={{ fontSize: '14px', fontWeight: 600, color: 'rgba(255,255,255,0.7)' }}>Preparing playback...</span>
        </div>
        <button
          onClick={onClose}
          style={{
            marginTop: '24px',
            padding: '10px 22px',
            borderRadius: '8px',
            backgroundColor: 'rgba(255,255,255,0.08)',
            border: 'none',
            color: '#FFFFFF',
            fontWeight: 600,
            fontSize: '14px',
            cursor: 'pointer'
          }}
        >
          Cancel
        </button>
      </div>
    );
  }

  // Render Pre-roll Advertisement if active and not yet finished
  if (!adFinished && adConfig && adConfig.enabled) {
    return (
      <AdPreroll
        adConfig={adConfig}
        onComplete={handleAdComplete}
        onClose={onClose}
      />
    );
  }

  const handleRetry = () => {
    setErrorMessage(null);
    setIsInitialLoading(!isYouTube && !isEmbed);
    setIsBuffering(false);
    if (hlsRef.current && activeUrl) {
      hlsRef.current.loadSource(activeUrl);
      hlsRef.current.startLoad();
      if (videoRef.current) {
        videoRef.current.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
      }
    } else if (videoRef.current) {
      if (activeUrl) videoRef.current.src = activeUrl;
      videoRef.current.load();
      videoRef.current
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => setIsPlaying(false));
    }
  };

  // Handle controls hide on idle (3 seconds inactivity)
  const handleUserActivity = () => {
    setShowControls(true);
    if (controlsTimeoutRef.current) {
      window.clearTimeout(controlsTimeoutRef.current);
    }
    controlsTimeoutRef.current = window.setTimeout(() => {
      if (isPlaying) {
        setShowControls(false);
      }
    }, 3000);
  };

  // Re-display or toggle controls on single tap without triggering interactive elements
  const handleContainerTap = (e: React.MouseEvent | React.TouchEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest('button') || target.closest('input') || target.closest('a')) return;

    if (!showControls) {
      setShowControls(true);
      if (controlsTimeoutRef.current) window.clearTimeout(controlsTimeoutRef.current);
      controlsTimeoutRef.current = window.setTimeout(() => {
        if (isPlaying) setShowControls(false);
      }, 3000);
    } else if (isPlaying) {
      setShowControls(false);
      setShowSettings(false);
      setShowAudioSubs(false);
      setShowAudioMenu(false);
    }
  };

  const togglePlay = () => {
    if (!videoRef.current) return;
    if (isPlaying) {
      videoRef.current.pause();
      setIsPlaying(false);
      recordProgress(videoRef.current.currentTime, videoRef.current.duration);
    } else {
      videoRef.current.play().then(() => {
        setIsPlaying(true);
        if (controlsTimeoutRef.current) window.clearTimeout(controlsTimeoutRef.current);
        controlsTimeoutRef.current = window.setTimeout(() => {
          setShowControls(false);
        }, 3000);
      }).catch((err) => {
        if (err?.name === 'NotAllowedError' || err?.name === 'AbortError') {
          setIsPlaying(false);
        } else {
          setErrorMessage('Unable to play video: ' + (err?.message || 'playback error'));
        }
      });
    }
  };

  const handleTimeUpdate = () => {
    if (!videoRef.current) return;
    const cur = videoRef.current.currentTime;
    const dur = videoRef.current.duration || source.durationSeconds || 1;
    setCurrentTime(cur);
    setDuration(dur);
    if (isBuffering) {
      setIsBuffering(false);
    }
    if (isInitialLoading && cur > 0) {
      setIsInitialLoading(false);
    }
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!videoRef.current) return;
    const seekTo = (parseFloat(e.target.value) / 100) * duration;
    videoRef.current.currentTime = seekTo;
    setCurrentTime(seekTo);
    recordProgress(seekTo, duration);
  };

  const skipTime = (seconds: number) => {
    if (!videoRef.current) return;
    const target = Math.max(0, Math.min(duration, videoRef.current.currentTime + seconds));
    videoRef.current.currentTime = target;
    setCurrentTime(target);
    recordProgress(target, duration);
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
    setVolume(val);
    setIsMuted(val === 0);
  };

  const toggleZoom = () => {
    setZoomMode(prev => (prev === 'fit' ? 'fill' : prev === 'fill' ? 'zoom' : 'fit'));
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

  const toggleFullscreen = async () => {
    const container = containerRef.current;
    const video = videoRef.current;
    if (!container) return;

    const isCurrentlyFullscreen = Boolean(
      document.fullscreenElement ||
      (document as any).webkitFullscreenElement ||
      (document as any).mozFullScreenElement ||
      (document as any).msFullscreenElement ||
      isFullscreen
    );

    try {
      if (!isCurrentlyFullscreen) {
        if (container.requestFullscreen) {
          await container.requestFullscreen({ navigationUI: 'hide' } as any);
        } else if ((container as any).webkitRequestFullscreen) {
          await (container as any).webkitRequestFullscreen();
        } else if ((container as any).mozRequestFullScreen) {
          await (container as any).mozRequestFullScreen();
        } else if ((container as any).msRequestFullscreen) {
          await (container as any).msRequestFullscreen();
        } else if (video && (video as any).webkitEnterFullscreen) {
          (video as any).webkitEnterFullscreen();
        }
        setIsFullscreen(true);

        if (window.screen?.orientation && 'lock' in window.screen.orientation) {
          try {
            await (window.screen.orientation as any).lock('landscape');
          } catch {
            // Gracefully ignore if device permissions disallow orientation lock
          }
        }
      } else {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        } else if ((document as any).webkitExitFullscreen) {
          await (document as any).webkitExitFullscreen();
        } else if ((document as any).mozCancelFullScreen) {
          await (document as any).mozCancelFullScreen();
        } else if ((document as any).msExitFullscreen) {
          await (document as any).msExitFullscreen();
        }
        setIsFullscreen(false);

        if (window.screen?.orientation && 'unlock' in window.screen.orientation) {
          try {
            window.screen.orientation.unlock();
          } catch {
            // Gracefully ignore
          }
        }
      }
    } catch (err) {
      console.warn('[MediaPlayer] Fullscreen toggle notice:', err);
      if (!isCurrentlyFullscreen && video && (video as any).webkitEnterFullscreen) {
        try {
          (video as any).webkitEnterFullscreen();
          setIsFullscreen(true);
        } catch {}
      }
    }
  };

  const togglePiP = async () => {
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (videoRef.current && document.pictureInPictureEnabled) {
        await videoRef.current.requestPictureInPicture();
      }
    } catch (err) {
      console.warn('[MediaPlayer] PiP notice:', err);
    }
  };

  const toggleSubtitles = () => {
    const nextState = !subtitlesEnabled;
    setSubtitlesEnabled(nextState);
    if (videoRef.current?.textTracks) {
      const tracks = videoRef.current.textTracks;
      for (let i = 0; i < tracks.length; i++) {
        tracks[i].mode = nextState && i === activeSubtitleIndex ? 'showing' : 'hidden';
      }
    }
  };

  const selectSubtitleTrack = (index: number) => {
    setActiveSubtitleIndex(index);
    setSubtitlesEnabled(true);
    if (videoRef.current?.textTracks) {
      const tracks = videoRef.current.textTracks;
      for (let i = 0; i < tracks.length; i++) {
        tracks[i].mode = i === index ? 'showing' : 'hidden';
      }
    }
  };

  const handleSpeedChange = (rate: number) => {
    setPlaybackRate(rate);
    if (videoRef.current) {
      videoRef.current.playbackRate = rate;
    }
    setShowSettings(false);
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
    setCssRotated(false);
    await exitLandscapeFullscreen();
    if (videoRef.current && !isYouTube && !isEmbed) {
      recordProgress(videoRef.current.currentTime, videoRef.current.duration);
    }
    onClose();
  };

  return (
    <div
      ref={containerRef}
      className={`media-player-container ${isFullscreen ? 'is-fullscreen' : ''} ${cssRotated ? 'is-css-rotated' : ''}`}
      onMouseMove={handleUserActivity}
      onTouchStart={handleUserActivity}
      onClick={handleContainerTap}
      style={{
        position: 'fixed',
        zIndex: 2500,
        backgroundColor: '#000000',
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
      {/* -------------------------------------------------------------------- */}
      {/* 1. YOUTUBE EMBEDDED PLAYER */}
      {/* -------------------------------------------------------------------- */}
      {isYouTube && youtubeInfo.embedUrl ? (
        <div
          className="aspect-video w-full max-w-full"
          style={{
            position: 'relative',
            width: '100%',
            maxWidth: '100vw',
            height: isFullscreen ? '100%' : 'auto',
            maxHeight: isFullscreen ? '100dvh' : (isMobile ? '50dvh' : '100dvh'),
            aspectRatio: isFullscreen ? undefined : '16 / 9',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden'
          }}
        >
          <iframe
            key={youtubeInfo.embedUrl}
            src={youtubeInfo.embedUrl}
            title={source.title}
            className="w-full h-full border-0"
            onLoad={() => {
              setIsInitialLoading(false);
              setIsBuffering(false);
            }}
            style={{
              width: '100%',
              height: '100%',
              maxWidth: isFullscreen ? '100vw' : '1200px',
              border: 'none',
              borderRadius: isFullscreen ? '0px' : '8px',
              transform: `scale(${zoomScale})`,
              transformOrigin: 'center center',
              transition: 'transform 0.2s ease',
            }}
            allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
            allowFullScreen
            referrerPolicy="no-referrer"
            sandbox="allow-scripts allow-same-origin allow-forms allow-presentation"
          />
        </div>
      ) : isEmbed ? (
        /* ------------------------------------------------------------------ */
        /* 2. EMBED IFRAME PLAYER (VidSrc / VidLink / VidFast)                */
        /* ------------------------------------------------------------------ */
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
            backgroundColor: '#000000'
          }}
        >
          <iframe
            key={`${embedInfo.embedUrl}-${refreshKey}`}
            src={embedInfo.embedUrl}
            title={source.title}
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
        /* ------------------------------------------------------------------ */
        /* 3. HTML5 VIDEO (MP4, WebM, Local Uploaded, Direct URL) */
        /* ------------------------------------------------------------------ */
        <>
          {source.vcdnStatus === 'PROCESSING' && (
            <div
              style={{
                position: 'absolute',
                top: '72px',
                left: '50%',
                transform: 'translateX(-50%)',
                zIndex: 35,
                backgroundColor: 'rgba(15, 23, 42, 0.92)',
                border: '1px solid rgba(245, 197, 24, 0.5)',
                backdropFilter: 'blur(12px)',
                borderRadius: '12px',
                padding: '12px 20px',
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                maxWidth: '90%',
                boxShadow: '0 8px 32px rgba(0, 0, 0, 0.6)'
              }}
            >
              <div
                style={{
                  width: '20px',
                  height: '20px',
                  border: '2px solid rgba(245, 197, 24, 0.3)',
                  borderTopColor: 'var(--brand-gold, #F5C518)',
                  borderRadius: '50%',
                  animation: 'spin 0.8s linear infinite',
                  flexShrink: 0
                }}
              />
              <div>
                <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--brand-gold, #F5C518)' }}>
                  ⚡ VCDN Adaptive Streaming: Transcoding in Progress
                </div>
                <div style={{ fontSize: '12px', color: '#D1D5DB' }}>
                  This video is currently being transcoded to multi-bitrate HLS. Playback will start automatically when ready.
                </div>
              </div>
            </div>
          )}
          {source.vcdnStatus === 'FAILED' && (
            <div
              style={{
                position: 'absolute',
                top: '72px',
                left: '50%',
                transform: 'translateX(-50%)',
                zIndex: 35,
                backgroundColor: 'rgba(15, 23, 42, 0.92)',
                border: '1px solid rgba(239, 68, 68, 0.5)',
                backdropFilter: 'blur(12px)',
                borderRadius: '12px',
                padding: '12px 20px',
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                maxWidth: '90%',
                boxShadow: '0 8px 32px rgba(0, 0, 0, 0.6)'
              }}
            >
              <AlertCircle size={20} color="#EF4444" style={{ flexShrink: 0 }} />
              <div>
                <div style={{ fontSize: '13px', fontWeight: 700, color: '#EF4444' }}>
                  VCDN Transcoding Notice
                </div>
                <div style={{ fontSize: '12px', color: '#D1D5DB' }}>
                  Adaptive stream processing encountered an issue. Playback will fall back to direct media stream if available.
                </div>
              </div>
            </div>
          )}
          <video
            ref={videoRef}
            poster={source.poster}
            preload="auto"
            playsInline
            // @ts-ignore
            webkit-playsinline="true"
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              maxWidth: '100vw',
              maxHeight: '100dvh',
              objectFit: videoFit,
              transform: `scale(${zoomScale})`,
              transformOrigin: 'center center',
              transition: 'transform 0.2s ease',
              zIndex: 1
            }}
            onTimeUpdate={handleTimeUpdate}
            onLoadedMetadata={() => {
              if (!videoRef.current) return;
              const vid = videoRef.current;
              setDuration(vid.duration);
              if (!hlsRef.current) {
                const native = mapNativeVideoAudioTracks(vid);
                if (native.tracks.length > 0) {
                  setAudioTracks(native.tracks);
                  setActiveAudioTrack(native.activeIndex);
                }
              }
              seekToInitialTime(vid);
              setIsInitialLoading(false);
              setIsBuffering(false);
              setErrorMessage(null);
              vid.play()
                .then(() => setIsPlaying(true))
                .catch((err) => {
                  if (err?.name !== 'NotAllowedError' && err?.name !== 'AbortError') {
                    setErrorMessage('Unable to start playback: ' + (err?.message || 'unknown error'));
                  }
                  setIsPlaying(false);
                });
            }}
            onCanPlay={() => {
              if (videoRef.current) seekToInitialTime(videoRef.current);
              setIsInitialLoading(false);
              setIsBuffering(false);
            }}
            onWaiting={() => {
              if (!isInitialLoading) {
                setIsBuffering(true);
              }
            }}
            onStalled={() => {
              if (!isInitialLoading) {
                setIsBuffering(true);
              }
            }}
            onPlaying={() => {
              setIsInitialLoading(false);
              setIsBuffering(false);
              setIsPlaying(true);
              setErrorMessage(null);
            }}
            onPause={() => {
              setIsPlaying(false);
              setIsBuffering(false);
              if (videoRef.current && videoRef.current.duration > 0) {
                recordProgress(videoRef.current.currentTime, videoRef.current.duration);
              }
            }}
            onSeeked={() => {
              setIsBuffering(false);
              if (videoRef.current && videoRef.current.duration > 0) {
                recordProgress(videoRef.current.currentTime, videoRef.current.duration);
              }
            }}
            onError={() => {
              if (activeServerId === 'direct' && serverOptions.some(s => s.id === 'server1')) {
                setErrorMessage(null);
                setActiveServerId('server1');
                return;
              }
              setIsInitialLoading(false);
              setIsBuffering(false);
              setIsPlaying(false);
              const mediaErr = videoRef.current?.error;
              let detailMsg = 'The video stream or media file could not be loaded. Please verify the URL or try again later.';
              if (mediaErr) {
                switch (mediaErr.code) {
                  case 1:
                    detailMsg = 'Playback was aborted by the browser. Click Retry to reload the video.';
                    break;
                  case 2:
                    detailMsg = 'A network error occurred while downloading the video stream. Please check your internet connection and retry.';
                    break;
                  case 3:
                    detailMsg = 'The video file could not be decoded. The stream may be corrupt or encoded with an unsupported codec.';
                    break;
                  case 4:
                    detailMsg = 'The video format is not natively supported by your browser or the media source was not found. Standard MP4 (H.264/AAC) or WebM is required.';
                    break;
                }
              }
              setErrorMessage(detailMsg);
            }}
            onClick={togglePlay}
            onEnded={() => {
              setIsPlaying(false);
              if (duration > 0) recordProgress(duration, duration);
              if (hasNextEpisode && onNextEpisode) {
                onNextEpisode();
              }
            }}
          >
            {source.subtitles && source.subtitles.map((sub, idx) => (
              <track
                key={sub.id || idx}
                kind="subtitles"
                src={sub.url}
                srcLang={sub.language || 'en'}
                label={sub.label || 'Subtitles'}
                default={idx === 0}
              />
            ))}
          </video>

          {/* Exact Center Controls (Left: Rewind -10s, Center: Prominent Large Solid White Play/Pause, Right: Forward +10s) */}
          {!errorMessage && !isLoading && (
            <div
              style={{
                position: 'absolute',
                top: '50%',
                left: '50%',
                transform: 'translate(-50%, -50%)',
                zIndex: 25,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: isMobile ? '28px' : '44px',
                opacity: (showControls || !isPlaying) ? 1 : 0,
                pointerEvents: (showControls || !isPlaying) ? 'auto' : 'none',
                transition: 'opacity 0.25s ease'
              }}
            >
              {/* Left: Circular 10-second Rewind button ('-10s') */}
              <button
                onClick={(e) => { e.stopPropagation(); skipTime(-10); }}
                style={{
                  width: isMobile ? '50px' : '56px',
                  height: isMobile ? '50px' : '56px',
                  borderRadius: '50%',
                  backgroundColor: 'rgba(20, 20, 26, 0.72)',
                  backdropFilter: 'blur(10px)',
                  border: '1px solid rgba(255, 255, 255, 0.2)',
                  color: '#FFFFFF',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  boxShadow: '0 4px 16px rgba(0, 0, 0, 0.55)',
                  transition: 'transform 0.15s ease'
                }}
                title="Rewind 10s"
                aria-label="Rewind 10 seconds"
              >
                <RotateCcw size={isMobile ? 20 : 22} strokeWidth={2.2} />
                <span style={{ fontSize: '10px', fontWeight: 800, marginTop: '-2px', letterSpacing: '-0.02em' }}>-10s</span>
              </button>

              {/* Center: Prominent large solid white Play / Pause icon */}
              <button
                onClick={(e) => { e.stopPropagation(); togglePlay(); }}
                style={{
                  width: isMobile ? '72px' : '88px',
                  height: isMobile ? '72px' : '88px',
                  borderRadius: '50%',
                  backgroundColor: '#FFFFFF',
                  color: '#0A0A0E',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  border: 'none',
                  boxShadow: '0 8px 30px rgba(0, 0, 0, 0.7), 0 0 40px rgba(255, 255, 255, 0.35)',
                  transition: 'transform 0.15s ease'
                }}
                aria-label={isPlaying ? 'Pause' : 'Play'}
              >
                {isPlaying ? (
                  <Pause size={isMobile ? 36 : 44} fill="#0A0A0E" stroke="#0A0A0E" />
                ) : (
                  <Play size={isMobile ? 36 : 44} fill="#0A0A0E" stroke="#0A0A0E" style={{ marginLeft: '4px' }} />
                )}
              </button>

              {/* Right: Circular 10-second Forward button ('+10s') */}
              <button
                onClick={(e) => { e.stopPropagation(); skipTime(10); }}
                style={{
                  width: isMobile ? '50px' : '56px',
                  height: isMobile ? '50px' : '56px',
                  borderRadius: '50%',
                  backgroundColor: 'rgba(20, 20, 26, 0.72)',
                  backdropFilter: 'blur(10px)',
                  border: '1px solid rgba(255, 255, 255, 0.2)',
                  color: '#FFFFFF',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  boxShadow: '0 4px 16px rgba(0, 0, 0, 0.55)',
                  transition: 'transform 0.15s ease'
                }}
                title="Forward 10s"
                aria-label="Forward 10 seconds"
              >
                <RotateCw size={isMobile ? 20 : 22} strokeWidth={2.2} />
                <span style={{ fontSize: '10px', fontWeight: 800, marginTop: '-2px', letterSpacing: '-0.02em' }}>+10s</span>
              </button>
            </div>
          )}

          {/* Mid-Right Floating Pill: ▶ Next EP */}
          {source.episodeId && hasNextEpisode && onNextEpisode && (
            <button
              onClick={(e) => { e.stopPropagation(); onNextEpisode(); }}
              style={{
                position: 'absolute',
                right: isMobile ? '16px' : '32px',
                top: '50%',
                transform: 'translateY(-50%)',
                zIndex: 35,
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: isMobile ? '8px 16px' : '10px 20px',
                borderRadius: '9999px',
                backgroundColor: 'rgba(20, 20, 28, 0.88)',
                backdropFilter: 'blur(12px)',
                border: '1.5px solid rgba(255, 255, 255, 0.35)',
                color: '#FFFFFF',
                fontSize: '13px',
                fontWeight: 800,
                letterSpacing: '0.03em',
                cursor: 'pointer',
                boxShadow: '0 8px 24px rgba(0, 0, 0, 0.7)',
                opacity: showControls ? 1 : 0,
                pointerEvents: showControls ? 'auto' : 'none',
                transition: 'all 0.2s ease'
              }}
              aria-label="Play Next Episode"
            >
              <Play size={13} fill="#FFFFFF" />
              <span>Next EP</span>
            </button>
          )}
        </>
      )}

      {/* 1. Initial Cold-Start Loading Spinner & Overlay — only before media is ready and not YouTube or Embed */}
      {isInitialLoading && !isYouTube && !isEmbed && !errorMessage && (
        <div
          style={{
            position: 'absolute',
            zIndex: 15,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '12px',
            color: '#FFFFFF',
            pointerEvents: 'none'
          }}
        >
          <Loader2 size={44} className="spin" color="var(--brand-gold, #F5C518)" />
          <span style={{ fontSize: '14px', fontWeight: 600, letterSpacing: '0.02em', color: '#E5E7EB' }}>
            Loading media...
          </span>
        </div>
      )}

      {/* 2. Mid-stream Buffering Spinner — sleek spinner without blocking text */}
      {isBuffering && !isInitialLoading && isPlaying && !errorMessage && (
        <div
          style={{
            position: 'absolute',
            zIndex: 15,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            pointerEvents: 'none'
          }}
        >
          <div
            style={{
              padding: '14px',
              borderRadius: '50%',
              backgroundColor: 'rgba(10, 10, 16, 0.75)',
              backdropFilter: 'blur(8px)',
              border: '1px solid rgba(255, 255, 255, 0.12)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 4px 20px rgba(0, 0, 0, 0.5)'
            }}
          >
            <Loader2 size={36} className="spin" color="var(--brand-gold, #F5C518)" />
          </div>
        </div>
      )}

      {/* Error State Overlay */}
      {errorMessage && (
        <div
          style={{
            position: 'absolute',
            zIndex: 20,
            maxWidth: '500px',
            padding: '28px',
            backgroundColor: 'rgba(18, 18, 28, 0.96)',
            border: '1px solid rgba(239, 68, 68, 0.35)',
            borderRadius: '16px',
            textAlign: 'center',
            color: '#FFFFFF',
            boxShadow: '0 16px 40px rgba(0,0,0,0.85)'
          }}
        >
          <AlertCircle size={44} color="#EF4444" style={{ margin: '0 auto 12px' }} />
          <h4 style={{ fontSize: '18px', fontWeight: 700, marginBottom: '8px' }}>Playback Notice</h4>
          <p style={{ fontSize: '14px', color: 'var(--text-secondary, #9CA3AF)', marginBottom: '20px', lineHeight: 1.5 }}>
            {errorMessage}
          </p>
          <div style={{ display: 'flex', gap: '12px', justifyContent: 'center', flexWrap: 'wrap' }}>
            <button
              onClick={handleRetry}
              style={{
                padding: '10px 22px',
                backgroundColor: 'var(--brand-gold, #F5C518)',
                borderRadius: '8px',
                color: '#0E0E12',
                fontWeight: 700,
                fontSize: '14px',
                border: 'none',
                cursor: 'pointer'
              }}
            >
              Retry Playback
            </button>
            {serverOptions
              .filter(s => s.id !== activeServerId)
              .map(srv => (
                <button
                  key={srv.id}
                  onClick={() => {
                    setErrorMessage(null);
                    setActiveServerId(srv.id);
                  }}
                  style={{
                    padding: '10px 18px',
                    backgroundColor: '#E50914',
                    borderRadius: '8px',
                    color: '#FFFFFF',
                    fontWeight: 700,
                    fontSize: '14px',
                    border: 'none',
                    cursor: 'pointer'
                  }}
                >
                  Try {srv.label} ({srv.provider})
                </button>
              ))}
            <button
              onClick={handleClose}
              style={{
                padding: '10px 22px',
                backgroundColor: 'rgba(255, 255, 255, 0.1)',
                borderRadius: '8px',
                color: '#FFFFFF',
                fontWeight: 600,
                fontSize: '14px',
                border: 'none',
                cursor: 'pointer'
              }}
            >
              Back to Browse
            </button>
          </div>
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

      {/* -------------------------------------------------------------------- */}
      {/* MINIMALIST TOP-RIGHT SERVER SWITCHER, ORIENTATION, ZOOM & CLOSE      */}
      {/* -------------------------------------------------------------------- */}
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
          opacity: (showControls || isEmbed || isYouTube || showServerMenu) ? 1 : 0,
          transition: 'opacity 0.3s ease',
          pointerEvents: 'none'
        }}
      >
        {serverOptions.length > 0 && (
          <div style={{ position: 'relative', pointerEvents: (showControls || isEmbed || isYouTube || showServerMenu) ? 'auto' : 'none' }}>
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
                      onClick={() => switchToServer(srv.id, `Switched to ${srv.label}`)}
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
                    if (!isEmbed && !isYouTube && videoRef.current) {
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
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '5px',
            color: (orientationMode === 'landscape' || cssRotated) ? '#F5C518' : '#FFFFFF',
            height: isMobile ? '34px' : '38px',
            padding: isMobile ? '0 10px' : '0 12px',
            borderRadius: '9999px',
            backgroundColor: 'rgba(12, 12, 18, 0.7)',
            backdropFilter: 'blur(8px)',
            border: (orientationMode === 'landscape' || cssRotated)
              ? '1px solid rgba(245, 197, 24, 0.55)'
              : '1px solid rgba(255, 255, 255, 0.16)',
            fontSize: '11px',
            fontWeight: 800,
            letterSpacing: '0.04em',
            cursor: 'pointer',
            transition: 'all 0.2s ease',
            pointerEvents: (showControls || isEmbed || isYouTube) ? 'auto' : 'none',
            flexShrink: 0
          }}
          aria-label={orientationMode === 'landscape' ? 'Switch to Portrait' : 'Switch to Landscape'}
          title={orientationMode === 'landscape' ? 'Switch to Portrait' : 'Switch to Landscape'}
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
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: zoomMode !== 'fit' ? '#F5C518' : '#FFFFFF',
            height: isMobile ? '34px' : '38px',
            padding: isMobile ? '0 10px' : '0 12px',
            borderRadius: '9999px',
            backgroundColor: 'rgba(12, 12, 18, 0.7)',
            backdropFilter: 'blur(8px)',
            border: zoomMode !== 'fit' ? '1px solid rgba(245, 197, 24, 0.55)' : '1px solid rgba(255, 255, 255, 0.16)',
            fontSize: '11px',
            fontWeight: 800,
            letterSpacing: '0.04em',
            cursor: 'pointer',
            transition: 'all 0.2s ease',
            pointerEvents: (showControls || isEmbed || isYouTube) ? 'auto' : 'none',
            flexShrink: 0
          }}
          aria-label="Toggle Zoom (Fit / Fill / Zoom)"
          title="Toggle Zoom (Fit / Fill / Zoom)"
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
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#FFFFFF',
            width: isMobile ? '36px' : '42px',
            height: isMobile ? '36px' : '42px',
            borderRadius: '50%',
            backgroundColor: 'rgba(12, 12, 18, 0.65)',
            backdropFilter: 'blur(8px)',
            border: '1px solid rgba(255, 255, 255, 0.16)',
            cursor: 'pointer',
            transition: 'all 0.2s ease',
            pointerEvents: (showControls || isEmbed || isYouTube) ? 'auto' : 'none',
            flexShrink: 0
          }}
          aria-label="Close Player"
          title="Close"
        >
          <X size={20} strokeWidth={2.4} />
        </button>
      </div>

      {/* -------------------------------------------------------------------- */}
      {/* BOTTOM CONTROLS BAR (For HTML5 playback) */}
      {/* -------------------------------------------------------------------- */}
      {!isYouTube && !isEmbed && (
        <div
          className="player-controls-bottom"
          style={{
            position: 'absolute',
            bottom: 0,
            left: 0,
            right: 0,
            paddingTop: '20px',
            paddingLeft: 'max(16px, env(safe-area-inset-left))',
            paddingRight: 'max(16px, env(safe-area-inset-right))',
            paddingBottom: 'max(14px, env(safe-area-inset-bottom))',
            background: 'linear-gradient(0deg, rgba(0,0,0,0.94) 0%, transparent 100%)',
            zIndex: 40,
            opacity: showControls ? 1 : 0,
            transition: 'opacity 0.3s ease',
            pointerEvents: showControls ? 'auto' : 'none'
          }}
        >
          {/* Full-width sleek red seekbar */}
          <div style={{ position: 'relative', width: '100%', marginBottom: '14px', cursor: 'pointer' }}>
            <input
              type="range"
              min="0"
              max="100"
              step="0.1"
              value={duration > 0 ? (currentTime / duration) * 100 : 0}
              onChange={handleSeek}
              aria-label="Seek Video Timeline"
              className="player-red-seekbar"
              style={{
                width: '100%',
                height: '4px',
                borderRadius: '2px',
                accentColor: '#E50914',
                cursor: 'pointer',
                display: 'block',
                background: `linear-gradient(to right, #E50914 ${(duration > 0 ? (currentTime / duration) * 100 : 0)}%, rgba(255, 255, 255, 0.28) ${(duration > 0 ? (currentTime / duration) * 100 : 0)}%)`
              }}
            />
          </div>

          {/* Controls Row */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', gap: '16px' }}>
            {/* Bottom Left: Mini Play/Pause, Volume icon, Time counter: 04:43 / 54:18 */}
            <div style={{ display: 'flex', alignItems: 'center', gap: isMobile ? '8px' : '14px', flexShrink: 0 }}>
              <button
                onClick={togglePlay}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#FFFFFF',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  minWidth: '36px',
                  minHeight: '36px',
                  padding: '4px'
                }}
                aria-label={isPlaying ? 'Pause' : 'Play'}
              >
                {isPlaying ? <Pause size={20} fill="#FFFFFF" /> : <Play size={20} fill="#FFFFFF" />}
              </button>

              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <button
                  onClick={toggleMute}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#FFFFFF',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    minWidth: '36px',
                    minHeight: '36px',
                    padding: '4px'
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
                    style={{ width: '64px', height: '3px', accentColor: '#E50914', cursor: 'pointer' }}
                    aria-label="Volume"
                  />
                )}
              </div>

              <span
                style={{
                  fontSize: isMobile ? '12px' : '13px',
                  color: '#FFFFFF',
                  fontWeight: 600,
                  fontFamily: 'monospace, sans-serif',
                  letterSpacing: '0.02em',
                  whiteSpace: 'nowrap'
                }}
              >
                {formatSeconds(currentTime)} / {formatSeconds(duration)}
              </span>
            </div>

            {/* Bottom Center: Season/Episode pill: [S2 • E4] followed by episode title: The Gentlemen – The Bigger... */}
            <div
              style={{
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                overflow: 'hidden',
                padding: '0 8px',
                textAlign: 'center'
              }}
            >
              {episodeMeta.pill && (
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 800,
                    padding: '3px 8px',
                    borderRadius: '5px',
                    backgroundColor: 'rgba(255, 255, 255, 0.16)',
                    color: '#FFFFFF',
                    letterSpacing: '0.04em',
                    flexShrink: 0
                  }}
                >
                  {episodeMeta.pill}
                </span>
              )}
              <span
                style={{
                  fontSize: isMobile ? '12px' : '13.5px',
                  fontWeight: 600,
                  color: '#FFFFFF',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  maxWidth: isMobile ? '160px' : '400px'
                }}
                title={episodeMeta.title}
              >
                {episodeMeta.title}
              </span>
            </div>

            {/* Bottom Right Action Icons: Audio Language selector pill, Audio/Subtitles dialog icon, PiP, CC pill, Zoom, Settings, Fullscreen */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: isMobile ? '8px' : '14px',
                position: 'relative',
                flexShrink: 0
              }}
            >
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
                  transition: 'all 0.15s ease',
                }}
                title="Switch Audio Language"
                aria-label={`Audio Language: ${activeAudioLabel}`}
              >
                <Languages size={14} />
                <span>Audio: {activeAudioLabel}</span>
              </button>

              {/* Audio & Subtitles Dialog Icon */}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setShowAudioSubs(prev => !prev);
                  setShowAudioMenu(false);
                  setShowSettings(false);
                }}
                style={{
                  background: 'none',
                  border: 'none',
                  color: showAudioSubs ? '#E50914' : '#FFFFFF',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '6px',
                  transition: 'color 0.15s ease'
                }}
                title="Audio & Subtitles"
                aria-label="Audio and Subtitles"
              >
                <MessageSquare size={20} />
              </button>

              {/* Picture-in-Picture (PiP) */}
              <button
                onClick={(e) => { e.stopPropagation(); togglePiP(); }}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#FFFFFF',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '6px'
                }}
                title="Picture-in-Picture"
                aria-label="Picture-in-Picture"
              >
                <PictureInPicture size={20} />
              </button>

              {/* Closed Captions (CC pill) */}
              <button
                onClick={(e) => { e.stopPropagation(); toggleSubtitles(); }}
                style={{
                  background: subtitlesEnabled ? 'rgba(229, 9, 20, 0.25)' : 'rgba(255, 255, 255, 0.1)',
                  border: subtitlesEnabled ? '1.5px solid #E50914' : '1px solid rgba(255, 255, 255, 0.25)',
                  color: subtitlesEnabled ? '#FFFFFF' : 'rgba(255, 255, 255, 0.6)',
                  borderRadius: '5px',
                  padding: '2px 7px',
                  fontSize: '11px',
                  fontWeight: 800,
                  letterSpacing: '0.04em',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  transition: 'all 0.15s ease'
                }}
                title={subtitlesEnabled ? 'Captions Enabled' : 'Captions Disabled'}
                aria-label="Toggle Closed Captions"
              >
                CC
              </button>

              {/* Aspect Ratio / Zoom Cycle (FIT / FILL / ZOOM) */}
              <button
                onClick={(e) => { e.stopPropagation(); toggleZoom(); }}
                onTouchStart={(e) => e.stopPropagation()}
                style={{
                  background: 'rgba(255, 255, 255, 0.1)',
                  border: '1px solid rgba(255, 255, 255, 0.25)',
                  borderRadius: '5px',
                  color: zoomMode !== 'fit' ? '#E50914' : '#FFFFFF',
                  padding: '2px 7px',
                  fontSize: '11px',
                  fontWeight: 800,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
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
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '6px'
                }}
                title="Cast to TV / AirPlay"
                aria-label="Cast Video"
              >
                <Cast size={19} />
              </button>

              {/* Settings Gear Icon */}
              <button
                onClick={(e) => { e.stopPropagation(); setShowSettings(prev => !prev); setShowAudioSubs(false); setShowAudioMenu(false); }}
                style={{
                  background: 'none',
                  border: 'none',
                  color: showSettings ? '#E50914' : '#FFFFFF',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '6px',
                  transition: 'color 0.15s ease'
                }}
                title="Settings"
                aria-label="Player Settings"
              >
                <Settings size={20} />
              </button>

              {/* Fullscreen Toggle */}
              <button
                onClick={(e) => { e.stopPropagation(); toggleFullscreen(); }}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#FFFFFF',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '6px'
                }}
                title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
                aria-label="Toggle Fullscreen"
              >
                {isFullscreen ? <Minimize size={20} /> : <Maximize size={20} />}
              </button>

              {/* Audio Language Popover */}
              {showAudioMenu && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  style={{
                    position: 'absolute',
                    bottom: '50px',
                    right: '90px',
                    width: '230px',
                    backgroundColor: 'rgba(18, 18, 24, 0.96)',
                    backdropFilter: 'blur(16px)',
                    border: '1px solid rgba(255, 255, 255, 0.15)',
                    borderRadius: '12px',
                    padding: '14px',
                    boxShadow: '0 16px 40px rgba(0,0,0,0.85)',
                    zIndex: 65,
                    color: '#FFFFFF',
                    fontSize: '13px',
                  }}
                >
                  <div style={{ fontWeight: 800, marginBottom: '8px', color: '#E50914', textTransform: 'uppercase', fontSize: '11px', letterSpacing: '0.06em' }}>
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
                              padding: '7px 10px',
                              borderRadius: '6px',
                              border: 'none',
                              backgroundColor: isSelected ? 'rgba(229, 9, 20, 0.25)' : 'rgba(255,255,255,0.06)',
                              color: '#FFFFFF',
                              fontSize: '12.5px',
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
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '7px 10px', borderRadius: '6px', backgroundColor: 'rgba(229, 9, 20, 0.2)' }}>
                        <span>Original</span>
                        <Check size={14} color="#E50914" />
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Audio & Subtitles Popup Card */}
              {showAudioSubs && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  style={{
                    position: 'absolute',
                    bottom: '50px',
                    right: '50px',
                    width: '260px',
                    backgroundColor: 'rgba(18, 18, 24, 0.96)',
                    backdropFilter: 'blur(16px)',
                    border: '1px solid rgba(255, 255, 255, 0.15)',
                    borderRadius: '12px',
                    padding: '16px',
                    boxShadow: '0 16px 40px rgba(0,0,0,0.85)',
                    zIndex: 60,
                    color: '#FFFFFF',
                    fontSize: '13px'
                  }}
                >
                  <div style={{ fontWeight: 800, marginBottom: '8px', color: '#E50914', textTransform: 'uppercase', fontSize: '11px', letterSpacing: '0.06em' }}>
                    Audio & Subtitles
                  </div>
                  <div style={{ marginBottom: '12px' }}>
                    <div style={{ fontSize: '11px', color: '#9CA3AF', marginBottom: '4px' }}>Audio Track</div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '120px', overflowY: 'auto' }}>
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
                                padding: '6px 8px',
                                borderRadius: '6px',
                                border: 'none',
                                backgroundColor: isSelected ? 'rgba(229, 9, 20, 0.25)' : 'rgba(255,255,255,0.08)',
                                color: '#FFFFFF',
                                fontSize: '12.5px',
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
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 8px', borderRadius: '6px', backgroundColor: 'rgba(255,255,255,0.08)' }}>
                          <span>Original</span>
                          <Check size={14} color="#E50914" />
                        </div>
                      )}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: '11px', color: '#9CA3AF', marginBottom: '4px' }}>Subtitles</div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '140px', overflowY: 'auto' }}>
                      <div
                        onClick={() => {
                          setSubtitlesEnabled(false);
                          if (videoRef.current?.textTracks) {
                            for (let i = 0; i < videoRef.current.textTracks.length; i++) {
                              videoRef.current.textTracks[i].mode = 'hidden';
                            }
                          }
                        }}
                        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 8px', borderRadius: '6px', backgroundColor: !subtitlesEnabled ? 'rgba(229, 9, 20, 0.2)' : 'rgba(255,255,255,0.06)', cursor: 'pointer' }}
                      >
                        <span>Off</span>
                        {!subtitlesEnabled && <Check size={14} color="#E50914" />}
                      </div>
                      {source.subtitles && source.subtitles.length > 0 ? (
                        source.subtitles.map((sub, idx) => {
                          const isSelected = subtitlesEnabled && activeSubtitleIndex === idx;
                          return (
                            <div
                              key={sub.id || idx}
                              onClick={() => selectSubtitleTrack(idx)}
                              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 8px', borderRadius: '6px', backgroundColor: isSelected ? 'rgba(229, 9, 20, 0.2)' : 'rgba(255,255,255,0.06)', cursor: 'pointer' }}
                            >
                              <span>{sub.label || sub.language || `Track ${idx + 1}`}</span>
                              {isSelected && <Check size={14} color="#E50914" />}
                            </div>
                          );
                        })
                      ) : (
                        <div
                          onClick={toggleSubtitles}
                          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 8px', borderRadius: '6px', backgroundColor: subtitlesEnabled ? 'rgba(229, 9, 20, 0.2)' : 'rgba(255,255,255,0.06)', cursor: 'pointer' }}
                        >
                          <span>English [CC]</span>
                          {subtitlesEnabled && <Check size={14} color="#E50914" />}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Settings Popup Card */}
              {showSettings && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  style={{
                    position: 'absolute',
                    bottom: '50px',
                    right: '0px',
                    width: '240px',
                    backgroundColor: 'rgba(18, 18, 24, 0.96)',
                    backdropFilter: 'blur(16px)',
                    border: '1px solid rgba(255, 255, 255, 0.15)',
                    borderRadius: '12px',
                    padding: '16px',
                    boxShadow: '0 16px 40px rgba(0,0,0,0.85)',
                    zIndex: 60,
                    color: '#FFFFFF',
                    fontSize: '13px'
                  }}
                >
                  <div style={{ fontWeight: 800, marginBottom: '10px', color: '#E50914', textTransform: 'uppercase', fontSize: '11px', letterSpacing: '0.06em' }}>
                    Playback Settings
                  </div>
                  <div style={{ marginBottom: '12px' }}>
                    <div style={{ fontSize: '11px', color: '#9CA3AF', marginBottom: '6px' }}>Playback Speed</div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '4px' }}>
                      {[0.75, 1, 1.25, 1.5].map((rate) => (
                        <button
                          key={rate}
                          onClick={() => handleSpeedChange(rate)}
                          style={{
                            padding: '5px 0',
                            borderRadius: '6px',
                            border: 'none',
                            backgroundColor: playbackRate === rate ? '#E50914' : 'rgba(255,255,255,0.08)',
                            color: '#FFFFFF',
                            fontWeight: 700,
                            fontSize: '11px',
                            cursor: 'pointer'
                          }}
                        >
                          {rate}x
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: '11px', color: '#9CA3AF', marginBottom: '6px' }}>Screen Zoom &amp; Aspect Ratio</div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '6px' }}>
                      <button
                        onClick={() => { setZoomMode('fit'); setShowSettings(false); }}
                        style={{
                          padding: '6px',
                          borderRadius: '6px',
                          border: 'none',
                          backgroundColor: zoomMode === 'fit' ? '#E50914' : 'rgba(255,255,255,0.08)',
                          color: '#FFFFFF',
                          fontWeight: 700,
                          fontSize: '11px',
                          cursor: 'pointer'
                        }}
                      >
                        Fit
                      </button>
                      <button
                        onClick={() => { setZoomMode('fill'); setShowSettings(false); }}
                        style={{
                          padding: '6px',
                          borderRadius: '6px',
                          border: 'none',
                          backgroundColor: zoomMode === 'fill' ? '#E50914' : 'rgba(255,255,255,0.08)',
                          color: '#FFFFFF',
                          fontWeight: 700,
                          fontSize: '11px',
                          cursor: 'pointer'
                        }}
                      >
                        Fill
                      </button>
                      <button
                        onClick={() => { setZoomMode('zoom'); setShowSettings(false); }}
                        style={{
                          padding: '6px',
                          borderRadius: '6px',
                          border: 'none',
                          backgroundColor: zoomMode === 'zoom' ? '#E50914' : 'rgba(255,255,255,0.08)',
                          color: '#FFFFFF',
                          fontWeight: 700,
                          fontSize: '11px',
                          cursor: 'pointer'
                        }}
                      >
                        Zoom
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
