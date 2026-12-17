import React, { useRef, useState, useEffect, useCallback, useMemo } from 'react';
import type HlsType from 'hls.js';
import { formatSeconds } from '../../utils/formatters';
import {
  parseYouTubeUrl,
  parseEmbedUrl,
  isHlsStreamUrl,
  PlayerServerOption,
} from '../../utils/mediaUrl';
import { api } from '../../services/api';
import { useApp } from '../../context/AppContext';
import { AdPreroll } from './AdPreroll';
import { shouldPlayFirstPartyAd, markFirstPartyAdPlayed } from '../../utils/adSessionTracker';
import { getCachedRemoteStreamConfig } from '../../../lib/sources/remoteStreamConfig';
import {
  usePopupBlocker,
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
  format?: 'hls' | 'mp4' | 'iframe';
  tmdbId?: string;
  seasonNumber?: number;
  episodeNumber?: number;
  servers?: PlayerServerOption[];
  activeServerId?: string;
  fallbackEmbedUrl?: string;
  skipPrerollAd?: boolean;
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
  inline?: boolean;
  onNextEpisode?: () => void;
  onPrevEpisode?: () => void;
  hasNextEpisode?: boolean;
  hasPrevEpisode?: boolean;
}

export const MediaPlayer: React.FC<MediaPlayerProps> = ({
  source,
  onClose,
  inline = false,
  onNextEpisode,
  hasNextEpisode,
}) => {
  const { saveWatchProgress, showToast, adsConfig } = useApp();
  const [showPrerollAd, setShowPrerollAd] = useState<boolean>(() =>
    Boolean(source && !source.skipPrerollAd && source.mediaType === 'MAIN' && shouldPlayFirstPartyAd(adsConfig, source.contentId))
  );

  // Re-evaluate first-party Admin pre-roll ad whenever a new title/episode playback starts
  useEffect(() => {
    if (!source || source.skipPrerollAd || source.mediaType !== 'MAIN') {
      setShowPrerollAd(false);
      return;
    }
    const shouldPlay = shouldPlayFirstPartyAd(adsConfig, source.contentId);
    setShowPrerollAd(shouldPlay);
  }, [source?.url, source?.contentId, source?.episodeId, source?.mediaType, source?.skipPrerollAd]);

  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<HlsType | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const hasRenderedFrameRef = useRef<boolean>(false);
  const stallTimerRef = useRef<number | null>(null);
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
  const activeAudioLabel =
    audioTracks.find((t) => t.id === activeAudioTrack)?.label ||
    audioTracks[0]?.label ||
    'Default';
  const [orientationMode, setOrientationMode] = useState<PlayerOrientationMode>(() => detectCurrentOrientation());
  const [cssRotated, setCssRotated] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [subtitlesEnabled, setSubtitlesEnabled] = useState(true);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isBuffering, setIsBuffering] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeSubtitleIndex, setActiveSubtitleIndex] = useState<number>(0);

  useEffect(() => {
    if (!errorMessage) return;
    api.logs.reportClientError({
      source: 'player',
      context: 'MediaPlayerError',
      route: typeof window !== 'undefined' ? window.location.pathname : undefined,
      tmdbId: source?.tmdbId,
      provider: activeServer?.provider || source?.title,
      message: errorMessage,
      meta: { url: activeUrl, contentId: source?.contentId, episodeId: source?.episodeId },
    });
  }, [errorMessage]);

  // Parent-window popup & click-hijack blocker guard
  usePopupBlocker(true);

  const sourceServersSig = JSON.stringify(source?.servers || []);
  const serverOptions = useMemo<PlayerServerOption[]>(() => {
    if (!source) return [];
    const providedServers = Array.isArray(source.servers) ? source.servers.filter(s => s && s.url) : [];
    const primaryUrl = (source.url || '').trim();
    if (primaryUrl) {
      if (providedServers.length > 0) return providedServers;
      const primaryEmbed = parseEmbedUrl(primaryUrl, source.format);
      const inferredKind: 'hls' | 'mp4' | 'iframe' =
        source.format || (primaryEmbed.isEmbed ? 'iframe' : isHlsStreamUrl(primaryUrl, source.mimeType) ? 'hls' : 'mp4');
      return [
        {
          id: 'direct',
          label: inferredKind === 'iframe' ? 'Fallback Embed' : 'Direct',
          provider: inferredKind === 'hls' ? 'hls' : inferredKind === 'mp4' ? 'mp4' : 'iframe',
          quality: '1080p',
          kind: inferredKind,
          url: primaryUrl,
        },
      ];
    }
    return providedServers;
  }, [source?.url, source?.format, source?.mimeType, sourceServersSig]);

  const initialDefaultServerId = useMemo(() => {
    return source?.activeServerId || serverOptions[0]?.id || 'direct';
  }, [serverOptions, source?.activeServerId]);

  const [activeServerId, setActiveServerId] = useState<string>(initialDefaultServerId);
  const [showServerMenu, setShowServerMenu] = useState<boolean>(false);
  const failedServerIdsRef = useRef<Set<string>>(new Set());
  const embedLoadedRef = useRef<boolean>(false);
  const wasInFullscreenRef = useRef<boolean>(false);
  const fsExitConfirmTimerRef = useRef<number | null>(null);

  useEffect(() => {
    failedServerIdsRef.current.clear();
    setShowServerMenu(false);
    setActiveServerId(initialDefaultServerId);
  }, [source?.url, source?.contentId, source?.episodeId, initialDefaultServerId]);

  const activeServer = useMemo(
    () => serverOptions.find(s => s.id === activeServerId) || serverOptions[0],
    [serverOptions, activeServerId]
  );

  const activeUrl = activeServer?.url || source?.url || '';

  const tryAdvanceNextServer = useCallback((): boolean => {
    failedServerIdsRef.current.add(activeServerId);
    const currentIdx = serverOptions.findIndex(s => s.id === activeServerId);
    const nextCandidate = serverOptions.find(
      (s, idx) =>
        idx > currentIdx &&
        !failedServerIdsRef.current.has(s.id) &&
        s.url !== activeUrl
    );
    if (nextCandidate) {
      setErrorMessage(null);
      embedLoadedRef.current = false;
      setIsInitialLoading(true);
      setActiveServerId(nextCandidate.id);
      return true;
    }
    return false;
  }, [activeServerId, serverOptions, activeUrl]);

  const tryAdvanceNextServerRef = useRef(tryAdvanceNextServer);
  tryAdvanceNextServerRef.current = tryAdvanceNextServer;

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

  // Determine if source is YouTube or Iframe Embed
  const youtubeInfo = parseYouTubeUrl(activeUrl);
  const isYouTube = youtubeInfo.isYouTube;
  const embedInfo = parseEmbedUrl(activeUrl, activeServer?.kind || source?.format);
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

  const inlineRef = useRef(Boolean(inline));
  inlineRef.current = Boolean(inline);

  // Portrait-First Playback:
  // Playback begins cleanly in Portrait mode; only tapping Fullscreen enters Landscape.
  // Exiting fullscreen/landscape restores Portrait seamlessly and KEEPS PLAYING.
  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined') {
        (window as any).__FLOPSHOW_FULLSCREEN_ACTIVE__ = false;
        try {
          (window as any).AndroidBridge?.setLandscapeFullscreenActive?.(false);
        } catch {}
      }
      void exitLandscapeFullscreen();
    };
  }, []);

  // Track landscape/fullscreen state for hardware Back interception & Android orientation restore
  useEffect(() => {
    const active = Boolean(isFullscreen || cssRotated);
    if (typeof window !== 'undefined') {
      (window as any).__FLOPSHOW_FULLSCREEN_ACTIVE__ = active;
      try {
        (window as any).AndroidBridge?.setLandscapeFullscreenActive?.(active);
      } catch {}
      if (active && !(window.history.state && (window.history.state as any).flopshowFullscreen)) {
        try {
          window.history.pushState(
            { ...(window.history.state || {}), flopshowFullscreen: true },
            '',
            window.location.href
          );
        } catch {}
      }
    }
  }, [isFullscreen, cssRotated]);

  // Sync fullscreen state; Back/Exit returns to Portrait mode cleanly without stopping or pausing playback
  useEffect(() => {
    const exitFullscreenKeepPlaying = () => {
      if (fsExitConfirmTimerRef.current !== null) {
        window.clearTimeout(fsExitConfirmTimerRef.current);
        fsExitConfirmTimerRef.current = null;
      }
      wasInFullscreenRef.current = false;
      setIsFullscreen(false);
      setCssRotated(false);
      if (typeof window !== 'undefined') {
        (window as any).__FLOPSHOW_FULLSCREEN_ACTIVE__ = false;
        try {
          (window as any).AndroidBridge?.setLandscapeFullscreenActive?.(false);
        } catch {}
      }
      void exitLandscapeFullscreen();
    };

    const handleFullscreenChange = () => {
      const isFs = Boolean(
        document.fullscreenElement ||
        (document as any).webkitFullscreenElement ||
        (document as any).mozFullScreenElement ||
        (document as any).msFullscreenElement
      );
      if (isFs) {
        if (fsExitConfirmTimerRef.current !== null) {
          window.clearTimeout(fsExitConfirmTimerRef.current);
          fsExitConfirmTimerRef.current = null;
        }
        setIsFullscreen(true);
        wasInFullscreenRef.current = true;
      } else if (wasInFullscreenRef.current) {
        // Guard against transient fullscreenchange flickers caused by control/focus changes on tap
        if (fsExitConfirmTimerRef.current !== null) {
          window.clearTimeout(fsExitConfirmTimerRef.current);
        }
        fsExitConfirmTimerRef.current = window.setTimeout(() => {
          fsExitConfirmTimerRef.current = null;
          const stillNotFs = !Boolean(
            document.fullscreenElement ||
            (document as any).webkitFullscreenElement ||
            (document as any).mozFullScreenElement ||
            (document as any).msFullscreenElement
          );
          if (stillNotFs && wasInFullscreenRef.current) {
            exitFullscreenKeepPlaying();
          }
        }, 250);
      } else {
        setIsFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    document.addEventListener('mozfullscreenchange', handleFullscreenChange);
    document.addEventListener('MSFullscreenChange', handleFullscreenChange);
    window.addEventListener('flopshow:exit-fullscreen-keep-playing', exitFullscreenKeepPlaying);
    window.addEventListener('flopshow:exit-fullscreen-stop', exitFullscreenKeepPlaying);

    const video = videoRef.current;
    const handleWebkitBeginFs = () => {
      if (fsExitConfirmTimerRef.current !== null) {
        window.clearTimeout(fsExitConfirmTimerRef.current);
        fsExitConfirmTimerRef.current = null;
      }
      wasInFullscreenRef.current = true;
      setIsFullscreen(true);
    };
    const handleWebkitEndFs = () => {
      if (wasInFullscreenRef.current) {
        if (fsExitConfirmTimerRef.current !== null) {
          window.clearTimeout(fsExitConfirmTimerRef.current);
        }
        fsExitConfirmTimerRef.current = window.setTimeout(() => {
          fsExitConfirmTimerRef.current = null;
          exitFullscreenKeepPlaying();
        }, 250);
      } else {
        setIsFullscreen(false);
        void exitLandscapeFullscreen();
      }
    };
    if (video) {
      video.addEventListener('webkitbeginfullscreen', handleWebkitBeginFs);
      video.addEventListener('webkitendfullscreen', handleWebkitEndFs);
    }

    return () => {
      if (fsExitConfirmTimerRef.current !== null) {
        window.clearTimeout(fsExitConfirmTimerRef.current);
        fsExitConfirmTimerRef.current = null;
      }
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
      document.removeEventListener('mozfullscreenchange', handleFullscreenChange);
      document.removeEventListener('MSFullscreenChange', handleFullscreenChange);
      window.removeEventListener('flopshow:exit-fullscreen-keep-playing', exitFullscreenKeepPlaying);
      window.removeEventListener('flopshow:exit-fullscreen-stop', exitFullscreenKeepPlaying);
      if (video) {
        video.removeEventListener('webkitbeginfullscreen', handleWebkitBeginFs);
        video.removeEventListener('webkitendfullscreen', handleWebkitEndFs);
      }
    };
  }, []);

  // Lock document body scroll only in fullscreen / modal mode (never lock in inline portrait mode)
  useEffect(() => {
    const shouldLockScroll = !inline || isFullscreen || cssRotated;
    if (shouldLockScroll) {
      document.body.style.overflow = 'hidden';
      document.documentElement.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = '';
        document.documentElement.style.overflow = '';
        document.body.style.pointerEvents = '';
      };
    } else {
      document.body.style.overflow = '';
      document.documentElement.style.overflow = '';
      document.body.style.pointerEvents = '';
    }
  }, [inline, isFullscreen, cssRotated]);

  // ─── ALL HOOKS UNCONDITIONAL — Rules of Hooks requires this ─────────────────

  useEffect(() => {
    const handleKeyGuard = (e: KeyboardEvent) => {
      const key = e.key.toUpperCase();
      if (
        e.key === 'F12' ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && (key === 'I' || key === 'J' || key === 'C')) ||
        ((e.ctrlKey || e.metaKey) && !e.shiftKey && key === 'U')
      ) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('keydown', handleKeyGuard, true);
    return () => window.removeEventListener('keydown', handleKeyGuard, true);
  }, []);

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

  // Periodic watch progress interval (every 5s for HTML5 video, every 15s for iframe embed streams)
  const embedWatchSecRef = useRef<number>(0);
  useEffect(() => {
    const isYT = source ? parseYouTubeUrl(source.url).isYouTube : false;
    if (showPrerollAd || isYT || !source || !source.contentId || source.mediaType === 'TRAILER') return;

    if (isEmbed && activeUrl) {
      const estDuration = Math.max(source.durationSeconds || 5400, 1800);
      embedWatchSecRef.current = Math.max(15, source.initialTimeSeconds || 15);
      // Record immediately after start (3s) so newly watched titles enter Continue Watching reliably
      const initialTimer = window.setTimeout(() => {
        recordProgress(embedWatchSecRef.current, estDuration);
      }, 3000);

      progressIntervalRef.current = window.setInterval(() => {
        embedWatchSecRef.current = Math.min(estDuration - 30, embedWatchSecRef.current + 15);
        recordProgress(embedWatchSecRef.current, estDuration);
      }, 15000);

      return () => {
        window.clearTimeout(initialTimer);
        if (progressIntervalRef.current) {
          clearInterval(progressIntervalRef.current);
          progressIntervalRef.current = null;
        }
        recordProgress(embedWatchSecRef.current, estDuration);
      };
    }

    if (isPlaying) {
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
  }, [isPlaying, isEmbed, activeUrl, source, recordProgress, showPrerollAd]);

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

  const seekToInitialTimeRef = useRef(seekToInitialTime);
  seekToInitialTimeRef.current = seekToInitialTime;

  // 12-second embed fetch/load watchdog (silent fallback only, no server status banners)
  useEffect(() => {
    if (!isEmbed || isYouTube || showPrerollAd || !activeUrl) {
      return;
    }
    embedLoadedRef.current = false;
    const timer = window.setTimeout(() => {
      if (!embedLoadedRef.current) {
        tryAdvanceNextServerRef.current();
      }
    }, 12000);
    return () => window.clearTimeout(timer);
  }, [activeUrl, isEmbed, isYouTube, showPrerollAd]);

  // Initialize video stream: Dynamic hls.js import for HLS or native HTML5 <video>
  // Pause main media initialization until first-party Admin pre-roll ad completes.
  useEffect(() => {
    if (showPrerollAd || !activeUrl || isYouTube || isEmbed) return;

    const video = videoRef.current;
    if (!video) return;

    let cancelled = false;
    hasRenderedFrameRef.current = false;
    if (stallTimerRef.current) {
      window.clearTimeout(stallTimerRef.current);
      stallTimerRef.current = null;
    }

    // 12-second loadeddata watchdog with no frames -> auto-advance to next server cleanly
    stallTimerRef.current = window.setTimeout(() => {
      if (cancelled || hasRenderedFrameRef.current) return;
      if (video.currentTime > 0 || (video.readyState >= 2 && !video.paused)) {
        hasRenderedFrameRef.current = true;
        return;
      }
      if (!tryAdvanceNextServerRef.current()) {
        setIsInitialLoading(false);
        setIsBuffering(false);
        setIsPlaying(false);
        setErrorMessage('Stream stalled with no video frames. Please retry playback.');
      }
    }, 12000);

    const isHls = isHlsStreamUrl(activeUrl, source?.mimeType, activeServer?.kind || source?.format);

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    const setupStream = async () => {
      if (isHls) {
        try {
          const { default: Hls } = await import('hls.js');
          if (cancelled) return;

          if (Hls.isSupported()) {
            const hls = new Hls({
              enableWorker: true,
              lowLatencyMode: true,
              backBufferLength: 90,
            });

            hlsRef.current = hls;
            hls.loadSource(activeUrl);
            hls.attachMedia(video);

            hls.on(Hls.Events.MANIFEST_PARSED, (_event, data) => {
              if (cancelled) return;
              if (source?.maxResolution === '720p' && data.levels && data.levels.length > 0) {
                let maxCapIndex = -1;
                data.levels.forEach((lvl, idx) => {
                  if (lvl.height && lvl.height <= 720) {
                    if (maxCapIndex === -1 || lvl.height > (data.levels[maxCapIndex].height || 0)) {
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

              seekToInitialTimeRef.current(video);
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
              if (!data.fatal || cancelled) return;
              switch (data.type) {
                case Hls.ErrorTypes.NETWORK_ERROR:
                  hls.startLoad();
                  break;
                case Hls.ErrorTypes.MEDIA_ERROR:
                  hls.recoverMediaError();
                  break;
                default:
                  hls.destroy();
                  hlsRef.current = null;
                  if (!tryAdvanceNextServerRef.current()) {
                    setIsInitialLoading(false);
                    setIsBuffering(false);
                    setIsPlaying(false);
                    setErrorMessage('Stream failed to load. Please retry playback.');
                  }
                  break;
              }
            });
            return;
          }
        } catch {
          if (cancelled) return;
        }
      }

      if (cancelled) return;
      video.src = activeUrl;
      video.load();
      video.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
    };

    void setupStream();

    return () => {
      cancelled = true;
      if (stallTimerRef.current) {
        window.clearTimeout(stallTimerRef.current);
        stallTimerRef.current = null;
      }
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [activeUrl, activeServer?.kind, isYouTube, isEmbed, source?.format, source?.maxResolution, source?.mimeType, showPrerollAd]);

  // Record embed playback start immediately in Continue Watching (once pre-roll ad finishes)
  useEffect(() => {
    if (showPrerollAd || !source || !source.contentId || source.mediaType === 'TRAILER') return;
    if (!isEmbed || isYouTube) return;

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
  }, [isEmbed, isYouTube, source?.contentId, source?.episodeId, source?.mediaType, source?.poster, source?.title, saveWatchProgress]);

  // Cleanup HLS instance on component unmount
  useEffect(() => {
    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, []);

  if (!source) return null;

  const handleRetry = () => {
    failedServerIdsRef.current.clear();
    hasRenderedFrameRef.current = false;
    setErrorMessage(null);
    setActiveServerId(initialDefaultServerId);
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

  const isInlineBoxMode = inline && !isFullscreen && !cssRotated;

  return (
    <div
      ref={containerRef}
      className={`media-player-container ${isFullscreen ? 'is-fullscreen' : ''} ${cssRotated ? 'is-css-rotated' : ''}`}
      onContextMenu={(e) => e.preventDefault()}
      onMouseMove={handleUserActivity}
      onTouchStart={handleUserActivity}
      onClick={handleContainerTap}
      style={{
        position: isInlineBoxMode ? 'absolute' : 'fixed',
        zIndex: isInlineBoxMode ? 20 : 2500,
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
          : isInlineBoxMode
            ? {
                inset: 0,
                width: '100%',
                height: '100%',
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
            referrerPolicy="origin"
          />
        </div>
      ) : isEmbed && !showPrerollAd ? (
        /* ------------------------------------------------------------------ */
        /* 2. EMBED IFRAME FALLBACK                                           */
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
            key={`${activeServer?.provider || 'embed'}-fallback-frame`}
            src={embedInfo.embedUrl}
            title={source.title}
            className="w-full h-full border-0"
            allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
            allowFullScreen
            frameBorder="0"
            referrerPolicy="origin"
            loading="eager"
            {...(getCachedRemoteStreamConfig().providers.find((p) => p.id === activeServer?.provider)?.popupShield
              ? { sandbox: 'allow-scripts allow-same-origin allow-forms allow-presentation' }
              : {})}
            onLoad={() => {
              embedLoadedRef.current = true;
            }}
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
        /* 3. HTML5 VIDEO (HLS.js dynamic / Direct MP4)                       */
        /* ------------------------------------------------------------------ */
        <>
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
            onTimeUpdate={() => {
              if (videoRef.current && videoRef.current.currentTime > 0) {
                hasRenderedFrameRef.current = true;
                if (stallTimerRef.current) {
                  window.clearTimeout(stallTimerRef.current);
                  stallTimerRef.current = null;
                }
              }
              handleTimeUpdate();
            }}
            onLoadedData={() => {
              hasRenderedFrameRef.current = true;
              if (stallTimerRef.current) {
                window.clearTimeout(stallTimerRef.current);
                stallTimerRef.current = null;
              }
            }}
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
                    if (tryAdvanceNextServer()) {
                      return;
                    }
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
              hasRenderedFrameRef.current = true;
              if (stallTimerRef.current) {
                window.clearTimeout(stallTimerRef.current);
                stallTimerRef.current = null;
              }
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
              if (tryAdvanceNextServer()) {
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
          <AlertCircle size={36} color="#EF4444" style={{ margin: '0 auto 12px' }} />
          <p style={{ fontSize: '14px', color: '#E5E7EB', marginBottom: '18px', lineHeight: 1.4 }}>
            Network connection unstable. Please check your internet and tap Retry.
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
              Retry
            </button>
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
              Back
            </button>
          </div>
        </div>
      )}

      {/* -------------------------------------------------------------------- */}
      {/* TOP BAR: SERVER SELECTOR ABOVE PLAYER + ORIENTATION/ZOOM/CLOSE       */}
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
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: '10px',
          zIndex: 9999,
          opacity: (showControls || isEmbed || isYouTube || isFullscreen || cssRotated || showServerMenu || Boolean(errorMessage)) ? 1 : 0,
          transition: 'opacity 0.3s ease',
          pointerEvents: 'none'
        }}
      >
        <div />

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0, pointerEvents: 'none' }}>
        {serverOptions.length > 0 && (
          <div
            style={{
              position: 'relative',
              pointerEvents: (showControls || isEmbed || isYouTube || showServerMenu || isFullscreen || cssRotated) ? 'auto' : 'none',
              flexShrink: 0,
              zIndex: 9999,
            }}
            onClick={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowServerMenu((prev) => !prev);
              }}
              aria-label="Switch Server"
              title="Switch Server"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                height: isMobile ? '34px' : '38px',
                padding: isMobile ? '0 10px' : '0 12px',
                borderRadius: '9999px',
                backgroundColor: 'rgba(12, 12, 18, 0.78)',
                backdropFilter: 'blur(8px)',
                border: showServerMenu
                  ? '1px solid rgba(245, 197, 24, 0.65)'
                  : '1px solid rgba(255, 255, 255, 0.16)',
                color: '#FFFFFF',
                fontSize: '11px',
                fontWeight: 800,
                letterSpacing: '0.02em',
                cursor: 'pointer',
              }}
            >
              <Server size={13} color="#F5C518" />
              <span>{activeServer?.label || 'Server 1'}</span>
              <ChevronDown size={13} />
            </button>

            {showServerMenu && (
              <div
                style={{
                  position: 'absolute',
                  top: 'calc(100% + 6px)',
                  right: 0,
                  minWidth: '180px',
                  padding: '8px',
                  borderRadius: '10px',
                  backgroundColor: 'rgba(14, 14, 22, 0.96)',
                  border: '1px solid rgba(255, 255, 255, 0.16)',
                  boxShadow: '0 12px 30px rgba(0, 0, 0, 0.75)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '5px',
                  zIndex: 10000,
                }}
              >
                {serverOptions.map((srv) => {
                  const isCurrent = srv.id === activeServer?.id;
                  return (
                    <button
                      key={srv.id}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setErrorMessage(null);
                        embedLoadedRef.current = false;
                        setIsInitialLoading(true);
                        setActiveServerId(srv.id);
                        setShowServerMenu(false);
                        showToast(`Switched to ${srv.label}`, 'info');
                      }}
                      style={{
                        width: '100%',
                        padding: '7px 10px',
                        borderRadius: '7px',
                        backgroundColor: isCurrent ? 'rgba(245, 197, 24, 0.18)' : 'rgba(255, 255, 255, 0.04)',
                        border: isCurrent ? '1px solid rgba(245, 197, 24, 0.5)' : '1px solid rgba(255, 255, 255, 0.08)',
                        color: isCurrent ? '#F5C518' : '#E5E7EB',
                        fontSize: '12px',
                        fontWeight: 700,
                        textAlign: 'left',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        cursor: 'pointer',
                      }}
                    >
                      <span>{srv.label}</span>
                      {isCurrent && <Check size={13} />}
                    </button>
                  );
                })}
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
      {/* First-Party Admin Pre-Roll Ad (never blocked by third-party popup blockers or direct HLS/MP4) */}
      {showPrerollAd && adsConfig && (
        <>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleClose();
            }}
            style={{
              position: 'absolute',
              top: '12px',
              left: '14px',
              zIndex: 50,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '7px 13px',
              borderRadius: '9999px',
              backgroundColor: 'rgba(10, 10, 15, 0.78)',
              border: '1px solid rgba(255, 255, 255, 0.2)',
              color: '#FFFFFF',
              fontSize: '13px',
              fontWeight: 700,
              cursor: 'pointer',
              backdropFilter: 'blur(8px)',
            }}
            aria-label="Back"
          >
            <span>← Back</span>
          </button>
          <AdPreroll
            adConfig={adsConfig}
            onComplete={() => {
              markFirstPartyAdPlayed(source?.contentId);
              setShowPrerollAd(false);
            }}
            onClose={handleClose}
          />
        </>
      )}
    </div>
  );
};
