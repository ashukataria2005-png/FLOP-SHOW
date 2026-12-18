import React, { useState, useEffect, useMemo, useRef, useCallback, Suspense } from 'react';
import { ContentItem, Episode } from '../types/content';
import { useApp } from '../context/AppContext';
import { EpisodeCard } from '../components/cards/EpisodeCard';
import { api } from '../services/api';
import { AdPreroll } from '../components/player/AdPreroll';
import type { MediaPlayerSource } from '../components/player/MediaPlayer';
const InlineMediaPlayer = React.lazy(() =>
  import('../components/player/MediaPlayer').then(m => ({ default: m.MediaPlayer }))
);
import { shouldPlayFirstPartyAd, markFirstPartyAdPlayed } from '../utils/adSessionTracker';
import {
  usePopupBlocker,
  isAllowedOrigin,
  enterLandscapeFullscreen,
  exitLandscapeFullscreen,
} from '../components/player/hooks/usePopupBlocker';
import { isDirectMediaStreamUrl } from '../utils/mediaUrl';
import { isAllowedInHomeAndSuggestions, isHindiLanguageTitle, isIndianOriginTitle } from '../utils/contentFilters';
import { DEFAULT_ACCENT_HEX, NormalizedSourceItem } from '../../lib/sources/providers';
import {
  BuiltEmbedSource,
  ProviderId,
  ProviderRemoteConfig,
  StreamMediaRequest,
} from '../../lib/sources/StreamSource';
import {
  resolveCanonicalIds,
  toStreamMediaRequest,
} from '../../lib/sources/idResolver';
import {
  EMBEDWAVE_SUB_SERVERS,
  EmbedWaveSubServer,
  MOONFLIX_SUB_SERVERS,
  MoonflixSubServer,
} from '../../lib/sources/adapters/index';
import { moonflixTitleCache } from '../../lib/sources/moonflixTitleCache';
import {
  RemoteStreamConfig,
  extractAllowedHostsFromConfig,
  getCachedRemoteStreamConfig,
  normalizeRemoteStreamConfig,
  saveCachedRemoteStreamConfig,
} from '../../lib/sources/remoteStreamConfig';
import { providerCooldownStore } from '../../lib/sources/providerCooldownStore';
import {
  ProviderFailureReason,
  ProviderResolver,
} from '../../lib/sources/ProviderResolver';
import { emitPlayerAnalyticsEvent } from '../services/sources/playerAnalytics';
import { recordTtffMeasurement } from '../utils/ttff';
import {
  ArrowLeft,
  Play,
  Plus,
  Check,
  Star,
  Clock,
  Zap,
  Download,
  Loader2,
  Volume2,
  Maximize2,
  Minimize2,
  AlertCircle,
  RotateCcw,
  Server,
  Flag,
  ChevronDown,
  Tag
} from 'lucide-react';

interface DetailsPageProps {
  item: ContentItem;
  onBack: () => void;
  onSelectItem: (item: ContentItem) => void;
  initialSeasonNumber?: number;
  onSeasonChange?: (seasonNumber: number) => void;
  autoResume?: boolean;
}

type TabType = 'episodes' | 'more-like-this' | 'more-details';

type AuthorizeStreamPayload = Awaited<ReturnType<typeof api.sources.authorizeStream>>;
interface PrewarmAuthorizeEntry {
  expiresAt: number;
  promise: Promise<AuthorizeStreamPayload>;
  data?: AuthorizeStreamPayload;
}

const STREAM_PREWARM_TTL_MS = 5 * 60 * 1000;
const streamPrewarmCache = new Map<string, PrewarmAuthorizeEntry>();

function isProviderEligibleClient(
  p: ProviderRemoteConfig,
  authorizedUrls?: Partial<Record<ProviderId, string>>
): boolean {
  if (!p.enabled) return false;
  if (
    p.id === 'nexstream' &&
    p.configured !== true &&
    !p.apiKey &&
    !p.defaultParams?.apikey &&
    !authorizedUrls?.nexstream
  ) {
    return false;
  }
  return true;
}

function getPrimaryProviderId(
  cfg: RemoteStreamConfig,
  authorizedUrls?: Partial<Record<ProviderId, string>>
): ProviderId {
  if (cfg.featureFlags.forceLegacyVidPrime) return 'vidprime';
  const sorted = [...cfg.providers]
    .filter((p) => isProviderEligibleClient(p, authorizedUrls))
    .sort((a, b) => a.priority - b.priority);
  return sorted[0]?.id || 'moonflix';
}

export const DetailsPage: React.FC<DetailsPageProps> = ({
  item,
  onBack,
  onSelectItem,
  initialSeasonNumber,
  onSeasonChange,
  autoResume = false,
}) => {
  const {
    isOwned,
    openPlanSelector,
    startPlaying,
    inMyList,
    toggleMyList,
    activeEpisode,
    catalog,
    getProgress,
    saveWatchProgress,
    hasActiveSubscription,
    hasActiveWatchPass,
    entitlementLoading,
    plansEnabled,
    openAuthModal,
    isAuthenticated,
    showToast,
    theme,
    setIsInlinePlayerActive,
    adsConfig,
    watchPassPlans,
    currencySymbol,
    syncPurchases,
    isEpisodeFree,
    getFreeEpisodeCount,
    detailsPageLayout,
    upgradeOfferStatus,
    openUpgradeOffer
  } = useApp();

  const [details, setDetails] = useState<ContentItem>(item);
  const [serverOwned, setServerOwned] = useState<boolean>(false);
  const [loadingDetails, setLoadingDetails] = useState<boolean>(
    () => item.type === 'series' && (!item.seasons || item.seasons.length === 0)
  );
  const [downloading, setDownloading] = useState(false);
  const [launchingPlay, setLaunchingPlay] = useState(false);
  const [passStatusLoading, setPassStatusLoading] = useState<boolean>(false);
  const [passStatus, setPassStatus] = useState<{
    hasActivePass: boolean;
    activePass: any;
    pendingPass: any;
    isExpired: boolean;
  }>({
    hasActivePass: false,
    activePass: null,
    pendingPass: null,
    isExpired: false
  });

  // Tab State: default to 'episodes' for series, 'more-like-this' for standalone movies
  const [activeTab, setActiveTab] = useState<TabType>(() =>
    item.type === 'series' ? 'episodes' : 'more-like-this'
  );

  // Sync tab when switching items
  useEffect(() => {
    setActiveTab(item.type === 'series' ? 'episodes' : 'more-like-this');
  }, [item.id, item.type]);

  const handleDownload = async () => {
    if (!isAuthenticated) {
      showToast('Please sign in to download content.', 'info');
      return;
    }
    setDownloading(true);
    try {
      const res = await api.media.downloadContent(details.id);
      if (res?.downloadUrl) {
        window.open(res.downloadUrl, '_blank');
        showToast(`Starting download: ${details.title}`, 'success');
      }
    } catch (err: any) {
      showToast(err.message || 'Offline download is only available on 7-Day & 15-Day Watch Passes, 1-Month Ownership, and VIP Subscriptions.', 'error');
    } finally {
      setDownloading(false);
    }
  };

  const getInitialSeasonNumber = (seasonsList?: { seasonNumber: number }[]) => {
    if (!seasonsList || seasonsList.length === 0) return 1;
    const hasS1 = seasonsList.some(s => s.seasonNumber === 1);
    return hasS1 ? 1 : seasonsList[0].seasonNumber;
  };

  const [selectedSeasonNumber, setSelectedSeasonNumber] = useState<number>(() =>
    initialSeasonNumber || getInitialSeasonNumber(item.seasons)
  );

  // Inline player state (stays inside .details-hero-container; never position:fixed)
  const heroBoxRef = useRef<HTMLDivElement | null>(null);
  const inlineIframeRef = useRef<HTMLIFrameElement | null>(null);
  const iframeLoadedRef = useRef<boolean>(false);
  const iframeErroredRef = useRef<boolean>(false);
  const playbackConfirmedRef = useRef<boolean>(false);
  const bingepostMessageActiveRef = useRef<boolean>(false);
  const bingeDurationRef = useRef<number | null>(null);
  const pendingResumeSeekRef = useRef<number>(0);
  const didSendResumeSeekRef = useRef<boolean>(false);
  const lastPostMessageProgressAtRef = useRef<number>(0);
  const attemptStartedAtRef = useRef<number>(0);
  const watchdogTimerRef = useRef<number | null>(null);
  const embedSettleTimerRef = useRef<number | null>(null);
  const ttffRecordedRef = useRef<boolean>(false);
  const playStartPerfRef = useRef<number | null>(null);

  const [remoteStreamConfig, setRemoteStreamConfig] = useState<RemoteStreamConfig>(() =>
    getCachedRemoteStreamConfig()
  );
  const resolverRef = useRef<ProviderResolver>(
    new ProviderResolver(remoteStreamConfig, providerCooldownStore)
  );
  resolverRef.current.updateConfig(remoteStreamConfig);

  const [hasStartedPlayback, setHasStartedPlayback] = useState<boolean>(false);
  const [isInlineRevealed, setIsInlineRevealed] = useState<boolean>(false);
  const [inlineEpisode, setInlineEpisode] = useState<Episode | undefined>(undefined);
  const [inlineEmbedUrl, setInlineEmbedUrl] = useState<string>('');
  const [inlineMediaSource, setInlineMediaSource] = useState<MediaPlayerSource | null>(null);
  const [activeBuiltSource, setActiveBuiltSource] = useState<BuiltEmbedSource | null>(null);
  const [activeProviderId, setActiveProviderId] = useState<ProviderId>(() =>
    getPrimaryProviderId(getCachedRemoteStreamConfig())
  );
  const [activeAttemptNumber, setActiveAttemptNumber] = useState<number>(1);
  const [activeSubServer, setActiveSubServer] = useState<EmbedWaveSubServer | undefined>(undefined);
  const [activeMoonflixServer, setActiveMoonflixServer] = useState<MoonflixSubServer | undefined>(undefined);
  const [allProvidersFailed, setAllProvidersFailed] = useState<boolean>(false);
  const [isServerMenuOpen, setIsServerMenuOpen] = useState<boolean>(false);
  const [isHeroFullscreen, setIsHeroFullscreen] = useState<boolean>(false);
  const [showReportForm, setShowReportForm] = useState<boolean>(false);
  const [reportProviderId, setReportProviderId] = useState<ProviderId>(() =>
    getPrimaryProviderId(getCachedRemoteStreamConfig())
  );
  const [reportReason, setReportReason] = useState<string>('Stream timed out or failed to load');
  const [reportSubmitting, setReportSubmitting] = useState<boolean>(false);
  const [reportSubmitted, setReportSubmitted] = useState<boolean>(false);
  const authorizedStreamsRef = useRef<Map<string, NormalizedSourceItem[]>>(new Map());

  useEffect(() => {
    const syncRemoteConfig = () => {
      setRemoteStreamConfig(getCachedRemoteStreamConfig());
    };
    window.addEventListener('flopshow_source_config_updated', syncRemoteConfig);

    // Non-blocking fresh fetch from backend remote config endpoint
    api.sources
      .getPublicConfig()
      .then((res) => {
        if (res?.config?.remoteConfig) {
          const normalized = normalizeRemoteStreamConfig(res.config.remoteConfig);
          saveCachedRemoteStreamConfig(normalized);
          setRemoteStreamConfig(normalized);
        } else if (res?.config?.providers?.length) {
          const normalized = normalizeRemoteStreamConfig({
            configVersion: res.configVersion ?? 1,
            featureFlags: res.featureFlags,
            providers: res.config.providers.map((p: any) => ({
              id: p.id,
              name: p.label,
              enabled: p.enabled,
              priority: p.priority,
              baseUrl: p.baseUrl,
              allowedHosts: p.allowedHosts ?? [],
              timeoutMs: p.timeoutMs ?? 12000,
              maxAttempts: p.maxAttempts ?? 2,
              cooldownMs: p.cooldownMs ?? 600000,
              defaultParams: p.defaultParams ?? {},
              ...(typeof p.configured === 'boolean' ? { configured: p.configured } : {}),
            })),
          });
          saveCachedRemoteStreamConfig(normalized);
          setRemoteStreamConfig(normalized);
        }
      })
      .catch(() => {});

    return () => {
      window.removeEventListener('flopshow_source_config_updated', syncRemoteConfig);
    };
  }, []);

  // Keep idle activeProviderId & reportProviderId synced with latest admin priority config
  useEffect(() => {
    if (hasStartedPlayback) return;
    const nextPrimary = getPrimaryProviderId(remoteStreamConfig);
    setActiveProviderId(nextPrimary);
    setReportProviderId(nextPrimary);
  }, [remoteStreamConfig, hasStartedPlayback]);

  // Inject preconnect + dns-prefetch hints for top 2 enabled server origins on DetailsPage open
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const enabledSorted = [...remoteStreamConfig.providers]
      .filter((p) => p.enabled && p.baseUrl)
      .sort((a, b) => a.priority - b.priority);
    const origins: string[] = [];
    for (const provider of enabledSorted) {
      try {
        const origin = new URL(provider.baseUrl).origin;
        if (origin && !origins.includes(origin)) {
          origins.push(origin);
        }
      } catch {
        // ignore invalid baseUrl
      }
      if (origins.length >= 2) break;
    }

    const injectedLinks: HTMLLinkElement[] = [];
    for (const origin of origins) {
      const preconnect = document.createElement('link');
      preconnect.rel = 'preconnect';
      preconnect.href = origin;
      preconnect.crossOrigin = 'anonymous';
      document.head.appendChild(preconnect);
      injectedLinks.push(preconnect);

      const dnsPrefetch = document.createElement('link');
      dnsPrefetch.rel = 'dns-prefetch';
      dnsPrefetch.href = origin;
      document.head.appendChild(dnsPrefetch);
      injectedLinks.push(dnsPrefetch);
    }

    return () => {
      for (const linkEl of injectedLinks) {
        linkEl.parentNode?.removeChild(linkEl);
      }
    };
  }, [remoteStreamConfig]);

  // Ensure html/body never retain overflow:hidden on detail pages
  useEffect(() => {
    if (typeof document !== 'undefined' && !document.fullscreenElement) {
      document.body.style.overflow = '';
      document.documentElement.style.overflow = '';
    }
    return () => {
      if (typeof document !== 'undefined' && !document.fullscreenElement) {
        document.body.style.overflow = '';
        document.documentElement.style.overflow = '';
      }
    };
  }, []);

  useEffect(() => {
    setDetails(item);
    let active = true;
    const needsDetailsFetch = item.type === 'series' && (!item.seasons || item.seasons.length === 0);
    setLoadingDetails(needsDetailsFetch);
    api.content.getDetails(item.id)
      .then(full => {
        if (!active) return;
        if (full) {
          setDetails(full);
          if (full.type === 'series' && full.seasons && full.seasons.length > 0) {
            setSelectedSeasonNumber(prev => {
              if (initialSeasonNumber && full.seasons!.some(s => s.seasonNumber === initialSeasonNumber)) {
                return initialSeasonNumber;
              }
              const seasonExists = full.seasons!.some(s => s.seasonNumber === prev);
              if (seasonExists) return prev;
              return getInitialSeasonNumber(full.seasons);
            });
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingDetails(false);
      });

    // Check user pass status + direct ownership for this specific item without flashing Subscribe button
    setServerOwned(false);
    if (isAuthenticated) {
      setPassStatusLoading(true);
      Promise.all([
        api.watchPasses.getContentStatus(item.id).catch(() => null),
        api.purchases.checkOwnership(item.id).catch(() => false),
      ])
        .then(([res, isDirectOwned]) => {
          if (!active) return;
          if (res) {
            setPassStatus({
              hasActivePass: Boolean(res.hasActivePass),
              activePass: res.activePass || null,
              pendingPass: res.pendingPass || null,
              isExpired: Boolean(res.isExpired)
            });
          }
          if (isDirectOwned) {
            setServerOwned(true);
            void syncPurchases();
          }
        })
        .catch(() => {})
        .finally(() => {
          if (active) setPassStatusLoading(false);
        });
    } else {
      setPassStatusLoading(false);
    }
    return () => {
      active = false;
    };
  }, [item.id, isAuthenticated]);

  const currentItem = details || item;
  const isSeries = currentItem.type === 'series';
  const seasons = currentItem.seasons || [];
  const activeSeason = seasons.find(s => s.seasonNumber === selectedSeasonNumber) || seasons[0];
  const episodes = activeSeason?.episodes || [];
  const allFlatEpisodes = useMemo(() => seasons.flatMap(s => s.episodes || []), [seasons]);
  const freeEpisodesCount = getFreeEpisodeCount(currentItem);
  const isEpUnlockedFree = (ep?: Episode) => {
    if (!ep) return false;
    const idx = allFlatEpisodes.findIndex(e => e.id === ep.id);
    return idx >= 0 && isEpisodeFree(currentItem, idx);
  };
  const owned = isOwned(currentItem.id) || serverOwned;
  const isInList = inMyList(currentItem.id);

  // Available audio tracks for horizontal language slider
  const availableLanguages = useMemo(() => {
    const list: string[] = [];
    const seen = new Set<string>();
    const add = (lang: string) => {
      const clean = lang.trim();
      if (clean && !seen.has(clean.toLowerCase())) {
        seen.add(clean.toLowerCase());
        list.push(clean);
      }
    };

    if (currentItem.language) add(currentItem.language);
    const itemLangs = (currentItem as any).languages;
    if (Array.isArray(itemLangs)) {
      itemLangs.forEach((l: any) => {
        if (typeof l === 'string') add(l);
      });
    }
    // High-fidelity standard languages
    ['Hindi', 'English', 'Tamil', 'Telugu', 'Malayalam', 'Kannada', 'Bengali', 'Spanish'].forEach(l => add(l));
    return list;
  }, [currentItem]);

  const [selectedLanguage, setSelectedLanguage] = useState<string>(() => currentItem.language || 'Hindi');

  // Related titles (More Like This): show Hindi (>=2020, 2023-2026 prioritized) + International, hide non-Hindi regional & TV serials
  const relatedTitles = useMemo(() => {
    const pool = (catalog || []).filter(
      c => c.id !== currentItem.id && isAllowedInHomeAndSuggestions(c, { minInternationalYear: 2000 })
    );
    const matches = pool.filter(c => c.genres.some(g => currentItem.genres.includes(g)));
    const source = matches.length >= 6 ? matches : pool;
    return [...source]
      .sort((a, b) => {
        const aRecentHindi = ((a.releaseYear || 0) >= 2023 && isIndianOriginTitle(a) && isHindiLanguageTitle(a)) ? 1 : 0;
        const bRecentHindi = ((b.releaseYear || 0) >= 2023 && isIndianOriginTitle(b) && isHindiLanguageTitle(b)) ? 1 : 0;
        if (bRecentHindi !== aRecentHindi) return bRecentHindi - aRecentHindi;
        if ((b.releaseYear || 0) !== (a.releaseYear || 0)) return (b.releaseYear || 0) - (a.releaseYear || 0);
        return (b.rating || 0) - (a.rating || 0);
      })
      .slice(0, 12);
  }, [catalog, currentItem]);

  const isFreeItem = Boolean(currentItem.isFree || currentItem.price === 0);
  const hasPass = Boolean(passStatus.hasActivePass || hasActiveWatchPass);
  // Any active subscription (Monthly / 3-Months / Yearly / Weekly) OR active Watch Pass OR ownership OR plansEnabled=false grants watch access
  const canWatch = !plansEnabled || isFreeItem || owned || hasPass || hasActiveSubscription;
  const checkingAccess = Boolean(isAuthenticated && !canWatch && (entitlementLoading || passStatusLoading));

  const canonicalIds = useMemo(
    () =>
      resolveCanonicalIds({
        id: currentItem.id,
        type: currentItem.type,
        tmdbId: currentItem.tmdbId,
        tmdb_id: currentItem.tmdb_id,
        imdbId: currentItem.extendedDetails?.imdbId,
        extendedDetails: currentItem.extendedDetails,
        videoUrl: currentItem.videoUrl,
      }),
    [
      currentItem.id,
      currentItem.type,
      currentItem.tmdbId,
      currentItem.tmdb_id,
      currentItem.extendedDetails,
      currentItem.videoUrl,
    ]
  );

  const resolvedTmdbId = canonicalIds.tmdbId || '';

  const defaultSeriesEpisode = useMemo(() => {
    if (currentItem.type !== 'series' || !currentItem.seasons?.length) return undefined;
    const allEps = currentItem.seasons
      .flatMap(s => s.episodes ?? [])
      .sort((a, b) => {
        if ((a.seasonNumber ?? 0) !== (b.seasonNumber ?? 0)) {
          return (a.seasonNumber ?? 0) - (b.seasonNumber ?? 0);
        }
        return (a.episodeNumber ?? 0) - (b.episodeNumber ?? 0);
      });
    return allEps[0];
  }, [currentItem.type, currentItem.seasons]);

  const accentHex = theme === 'netflix-red' ? 'E50914' : DEFAULT_ACCENT_HEX;

  const getProgressRef = useRef(getProgress);
  getProgressRef.current = getProgress;
  const wasInlineFullscreenRef = useRef<boolean>(false);
  const fsExitConfirmTimerRef = useRef<number | null>(null);

  const getCustomStreamUrlFor = useCallback(
    (ep?: Episode): string => {
      const candidate = (ep?.videoUrl || currentItem.videoUrl || '').trim();
      if (!candidate || candidate === currentItem.trailerUrl) return '';
      if (/commondatastorage\.googleapis\.com/i.test(candidate)) return '';
      return candidate;
    },
    [currentItem.videoUrl, currentItem.trailerUrl]
  );

  const clearPlaybackTimers = useCallback(() => {
    if (watchdogTimerRef.current !== null) {
      window.clearTimeout(watchdogTimerRef.current);
      watchdogTimerRef.current = null;
    }
    if (embedSettleTimerRef.current !== null) {
      window.clearTimeout(embedSettleTimerRef.current);
      embedSettleTimerRef.current = null;
    }
  }, []);

  const currentMediaRequest = useMemo<StreamMediaRequest>(() => {
    const ep = inlineEpisode || defaultSeriesEpisode;
    const saved = getProgressRef.current(currentItem.id, ep?.id);
    const resumeSec =
      saved && !saved.completed && (saved.percent || 0) < 90 ? saved.currentTime || 0 : 0;
    return toStreamMediaRequest(
      {
        contentId: currentItem.id,
        id: currentItem.id,
        type: currentItem.type,
        tmdbId: currentItem.tmdbId,
        tmdb_id: currentItem.tmdb_id,
        imdbId: currentItem.extendedDetails?.imdbId,
        extendedDetails: currentItem.extendedDetails,
      },
      {
        season: ep?.seasonNumber || 1,
        episode: ep?.episodeNumber || 1,
        resumeSeconds: resumeSec,
        themeColor: accentHex,
        preferredSubServer: activeSubServer,
      }
    );
  }, [
    currentItem.id,
    currentItem.type,
    currentItem.tmdbId,
    currentItem.tmdb_id,
    currentItem.extendedDetails,
    inlineEpisode?.id,
    inlineEpisode?.seasonNumber,
    inlineEpisode?.episodeNumber,
    defaultSeriesEpisode?.id,
    accentHex,
    activeSubServer,
  ]);

  const manualSwitchOptions = useMemo<ProviderRemoteConfig[]>(
    () => resolverRef.current.getManualSwitchOptions(currentMediaRequest),
    [remoteStreamConfig, currentMediaRequest]
  );

  const allowedEmbedHosts = useMemo<string[]>(
    () => extractAllowedHostsFromConfig(remoteStreamConfig),
    [remoteStreamConfig]
  );

  // Background pre-warm authorize-stream when signed-in & entitled user lands on title/episode
  useEffect(() => {
    if (!isAuthenticated || !canWatch || !currentItem?.id) return;
    if (!canonicalIds.tmdbId && !canonicalIds.imdbId) return;

    const targetEp = inlineEpisode || defaultSeriesEpisode;
    const season = targetEp?.seasonNumber || 1;
    const episode = targetEp?.episodeNumber || 1;
    const mediaType: 'movie' | 'tv' = currentItem.type === 'series' ? 'tv' : 'movie';
    const primaryId = getPrimaryProviderId(remoteStreamConfig);
    const cacheKey = `${currentItem.id}:${canonicalIds.tmdbId || ''}:${mediaType}:${season}:${episode}:${primaryId}`;

    const existing = streamPrewarmCache.get(cacheKey);
    if (existing && existing.expiresAt > Date.now()) {
      return;
    }

    const saved = getProgressRef.current(currentItem.id, targetEp?.id);
    const resumeSec =
      saved && !saved.completed && (saved.percent || 0) < 90 ? saved.currentTime || 0 : 0;

    const controller = new AbortController();
    let cancelled = false;

    const reqPromise = api.sources
      .authorizeStream(
        {
          contentId: currentItem.id,
          season,
          episode,
          episodeId: targetEp?.id,
          progress: Math.floor(resumeSec),
        },
        { signal: controller.signal }
      )
      .then((res) => {
        if (!cancelled) {
          const entry = streamPrewarmCache.get(cacheKey);
          if (entry && entry.promise === reqPromise) {
            entry.data = res;
          }
        }
        return res;
      })
      .catch((err) => {
        const entry = streamPrewarmCache.get(cacheKey);
        if (entry && entry.promise === reqPromise) {
          streamPrewarmCache.delete(cacheKey);
        }
        throw err;
      });

    if (streamPrewarmCache.size >= 30) {
      const oldestKey = streamPrewarmCache.keys().next().value;
      if (oldestKey) streamPrewarmCache.delete(oldestKey);
    }

    streamPrewarmCache.set(cacheKey, {
      expiresAt: Date.now() + STREAM_PREWARM_TTL_MS,
      promise: reqPromise,
    });

    // Prevent unhandled rejection noise during background pre-warm
    void reqPromise.catch(() => {});

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [
    isAuthenticated,
    canWatch,
    currentItem.id,
    currentItem.type,
    canonicalIds.tmdbId,
    canonicalIds.imdbId,
    inlineEpisode?.id,
    inlineEpisode?.seasonNumber,
    inlineEpisode?.episodeNumber,
    defaultSeriesEpisode?.id,
    defaultSeriesEpisode?.seasonNumber,
    defaultSeriesEpisode?.episodeNumber,
    remoteStreamConfig,
  ]);

  useEffect(() => {
    if (!hasStartedPlayback) return;
    if (import.meta.env.DEV) {
      const routeParam =
        typeof window !== 'undefined' ? window.location.pathname : currentItem.id;
      const dbMatchLabel = currentItem?.id ? `matched(${currentItem.id})` : 'none';
      const rawTmdb = canonicalIds.tmdbId || currentItem.tmdbId || currentItem.tmdb_id || 'NULL';
      const mediaTypeLabel = currentItem.type === 'series' ? 'tv' : 'movie';
      console.log(`[id-trace] route param: ${routeParam}`);
      console.log(`[id-trace] DB lookup: ${dbMatchLabel}`);
      console.log(`[id-trace] content.id: ${currentItem.id}`);
      console.log(`[id-trace] content.tmdb_id: ${rawTmdb} | imdb_id: ${canonicalIds.imdbId || 'NULL'}`);
      console.log(`[id-trace] content.media_type: ${mediaTypeLabel}`);
      console.log(`[id-trace] final iframe src (${activeProviderId}#${activeAttemptNumber}): ${inlineEmbedUrl}`);
    }
  }, [
    hasStartedPlayback,
    currentItem.id,
    currentItem.tmdbId,
    currentItem.tmdb_id,
    currentItem.type,
    canonicalIds.tmdbId,
    canonicalIds.imdbId,
    activeProviderId,
    activeAttemptNumber,
    inlineEmbedUrl,
  ]);

  const emitInlineTtff = useCallback(
    (modeLabel: string) => {
      if (ttffRecordedRef.current || playStartPerfRef.current === null) return;
      ttffRecordedRef.current = true;
      const elapsed = Math.max(1, Math.round(performance.now() - playStartPerfRef.current));
      recordTtffMeasurement({
        tmdbId: resolvedTmdbId || canonicalIds.imdbId || currentItem.id,
        title: currentItem.title,
        ms: elapsed,
        mode: modeLabel,
      });
    },
    [resolvedTmdbId, canonicalIds.imdbId, currentItem.id, currentItem.title]
  );

  const activateAttempt = useCallback(
    (
      built: BuiltEmbedSource,
      attemptNumber: number,
      reqMeta: { mediaType: 'movie' | 'tv'; season?: number; episode?: number }
    ) => {
      clearPlaybackTimers();
      iframeLoadedRef.current = false;
      iframeErroredRef.current = false;
      playbackConfirmedRef.current = false;
      bingepostMessageActiveRef.current = false;
      didSendResumeSeekRef.current = false;
      attemptStartedAtRef.current = Date.now();
      playStartPerfRef.current = typeof performance !== 'undefined' ? performance.now() : 0;
      ttffRecordedRef.current = false;

      setActiveBuiltSource(built);
      setActiveProviderId(built.providerId);
      setActiveAttemptNumber(attemptNumber);
      setReportProviderId(built.providerId);
      setAllProvidersFailed(false);
      setShowReportForm(false);
      setReportSubmitted(false);
      setInlineEmbedUrl(built.url);

      if (inlineIframeRef.current) {
        const curSrc = inlineIframeRef.current.getAttribute('src') || '';
        if (curSrc !== built.url) {
          inlineIframeRef.current.src = built.url;
        }
      }

      emitPlayerAnalyticsEvent({
        event: 'provider_attempt',
        contentId: currentItem.id,
        tmdbId: canonicalIds.tmdbId,
        imdbId: canonicalIds.imdbId,
        mediaType: reqMeta.mediaType,
        season: reqMeta.season,
        episode: reqMeta.episode,
        providerId: built.providerId,
        attemptNumber,
      });

      const timeoutMs = built.timeoutMs > 0 ? built.timeoutMs : 12000;
      watchdogTimerRef.current = window.setTimeout(() => {
        if (!playbackConfirmedRef.current) {
          triggerProviderFailureRef.current('timeout');
        }
      }, timeoutMs);
    },
    [clearPlaybackTimers, currentItem.id, canonicalIds.tmdbId, canonicalIds.imdbId]
  );

  const triggerProviderFailure = useCallback(
    (reason: ProviderFailureReason) => {
      if (!hasStartedPlayback || !isInlineRevealed || allProvidersFailed) return;
      clearPlaybackTimers();

      const failedProviderId = activeBuiltSource?.providerId || activeProviderId;
      const durationMs = Math.max(0, Date.now() - (attemptStartedAtRef.current || Date.now()));

      emitPlayerAnalyticsEvent({
        event: 'provider_failed',
        contentId: currentItem.id,
        tmdbId: canonicalIds.tmdbId,
        imdbId: canonicalIds.imdbId,
        providerId: failedProviderId,
        attemptNumber: activeAttemptNumber,
        reason,
        durationMs,
      });

      const res = resolverRef.current.recordFailureAndAdvance(failedProviderId, reason);

      if (res.action === 'retry_same') {
        activateAttempt(res.source, res.attemptNumber, {
          mediaType: currentMediaRequest.mediaType,
          season: currentMediaRequest.season,
          episode: currentMediaRequest.episode,
        });
        return;
      }

      if (res.action === 'fallback') {
        emitPlayerAnalyticsEvent({
          event: 'fallback_triggered',
          contentId: currentItem.id,
          tmdbId: canonicalIds.tmdbId,
          imdbId: canonicalIds.imdbId,
          fromProviderId: res.fromProviderId,
          toProviderId: res.toProviderId,
          reason,
        });
        api.logs.reportClientError({
          source: 'player',
          context: 'ProviderFailover',
          route: typeof window !== 'undefined' ? window.location.pathname : undefined,
          tmdbId: canonicalIds.tmdbId || canonicalIds.imdbId || currentItem.id,
          provider: res.fromProviderId,
          message: `Failover ${res.fromProviderId} -> ${res.toProviderId} (${reason})`,
        });
        activateAttempt(res.source, res.attemptNumber, {
          mediaType: currentMediaRequest.mediaType,
          season: currentMediaRequest.season,
          episode: currentMediaRequest.episode,
        });
        return;
      }

      emitPlayerAnalyticsEvent({
        event: 'all_providers_failed',
        contentId: currentItem.id,
        tmdbId: canonicalIds.tmdbId,
        imdbId: canonicalIds.imdbId,
        attemptedProviders: res.attemptedProviders,
        cooldownsActive: res.cooldownsActive,
      });
      api.logs.reportClientError({
        source: 'player',
        context: 'AllSourcesFailed',
        route: typeof window !== 'undefined' ? window.location.pathname : undefined,
        tmdbId: canonicalIds.tmdbId || canonicalIds.imdbId || currentItem.id,
        provider: failedProviderId,
        message: `All playback sources exhausted (${res.attemptedProviders.join(', ')}) reason=${reason}`,
      });
      setAllProvidersFailed(true);
    },
    [
      hasStartedPlayback,
      isInlineRevealed,
      allProvidersFailed,
      clearPlaybackTimers,
      activeBuiltSource,
      activeProviderId,
      activeAttemptNumber,
      currentItem.id,
      canonicalIds.tmdbId,
      canonicalIds.imdbId,
      currentMediaRequest.mediaType,
      currentMediaRequest.season,
      currentMediaRequest.episode,
      activateAttempt,
    ]
  );

  const triggerProviderFailureRef = useRef(triggerProviderFailure);
  triggerProviderFailureRef.current = triggerProviderFailure;

  const sendBingeCommand = useCallback(
    (
      command: 'play' | 'pause' | 'seek' | 'volume' | 'mute' | 'fullscreen',
      value?: unknown
    ) => {
      const iframe = inlineIframeRef.current;
      if (!iframe?.contentWindow) return;
      let targetOrigin = 'https://bingeapi.st';
      try {
        if (activeBuiltSource?.url) {
          targetOrigin = new URL(activeBuiltSource.url).origin;
        }
      } catch {
        // fallback origin
      }
      try {
        iframe.contentWindow.postMessage(
          value !== undefined
            ? { source: 'bingeapi_player_command', command, value }
            : { source: 'bingeapi_player_command', command },
          targetOrigin
        );
      } catch {
        // ignore cross-origin postMessage errors
      }
    },
    [activeBuiltSource?.url]
  );

  // Reset inline player state when navigating to a different title (strictly click-to-play)
  useEffect(() => {
    clearPlaybackTimers();
    setHasStartedPlayback(false);
    setIsInlineRevealed(false);
    setIsInlinePlayerActive(false);
    setInlineEpisode(undefined);
    setInlineEmbedUrl('');
    setInlineMediaSource(null);
    setActiveBuiltSource(null);
    setAllProvidersFailed(false);
    setIsServerMenuOpen(false);
    setShowReportForm(false);
    setReportSubmitted(false);
    iframeLoadedRef.current = false;
    iframeErroredRef.current = false;
    playbackConfirmedRef.current = false;
    bingepostMessageActiveRef.current = false;
    bingeDurationRef.current = null;
    pendingResumeSeekRef.current = 0;
    didSendResumeSeekRef.current = false;
    ttffRecordedRef.current = false;
    playStartPerfRef.current = null;
    autoResumeTriggeredRef.current = false;
    return () => {
      clearPlaybackTimers();
      setIsInlinePlayerActive(false);
    };
  }, [item.id, setIsInlinePlayerActive, clearPlaybackTimers]);

  const inlineElapsedRef = useRef<number>(0);
  const autoResumeTriggeredRef = useRef<boolean>(false);
  const [showInlineAd, setShowInlineAd] = useState<boolean>(false);
  const pendingAdEpisodeRef = useRef<Episode | undefined>(undefined);

  // Dynamic host-whitelisted anti-popup, middle-click & redirect blocker while embed player is active
  usePopupBlocker(Boolean(isInlineRevealed || showInlineAd), {
    allowedHosts: allowedEmbedHosts,
  });

  // Reset per-launch ad guard when navigating between titles
  useEffect(() => {
    setShowInlineAd(false);
    pendingAdEpisodeRef.current = undefined;
  }, [item.id]);

  const persistInlineProgress = useCallback(
    (curSeconds: number, ep?: Episode, durationOverrideSec?: number | null) => {
      const durSec =
        typeof durationOverrideSec === 'number' && Number.isFinite(durationOverrideSec) && durationOverrideSec > 60
          ? durationOverrideSec
          : ep?.durationSeconds && ep.durationSeconds > 60
            ? ep.durationSeconds
            : currentItem.extendedDetails?.runtimeMinutes
              ? Number(currentItem.extendedDetails.runtimeMinutes) * 60
              : currentItem.type === 'series'
                ? 2700
                : 6600;
      const safeDur = Math.max(600, Math.round(durSec));
      const safeCur = Math.min(safeDur - 30, Math.max(15, Math.round(curSeconds)));
      const percent = Math.min(88, Math.max(5, Math.round((safeCur / safeDur) * 100)));

      saveWatchProgress({
        contentId: currentItem.id,
        contentType: ep ? 'series' : currentItem.type,
        title: currentItem.title,
        posterUrl: currentItem.posterUrl || currentItem.backdropUrl || '',
        percent,
        currentTime: safeCur,
        duration: safeDur,
        episodeId: ep?.id,
        completed: false,
      });

      if (isAuthenticated) {
        api.library
          .saveProgress({
            contentId: currentItem.id,
            episodeId: ep?.id,
            progressPercent: percent,
            currentTimeSeconds: safeCur,
            durationSeconds: safeDur,
          })
          .catch(() => {});
      }
    },
    [currentItem, isAuthenticated, saveWatchProgress]
  );

  // Live Continue Watching tracking during inline iframe playback (fallback timer when BingeAPI postMessage isn't driving time updates)
  useEffect(() => {
    if (!isInlineRevealed || allProvidersFailed) return;
    const ep = inlineEpisode || defaultSeriesEpisode;
    const saved = getProgress(currentItem.id, ep?.id);
    const startSec = Math.max(25, saved && !saved.completed ? saved.currentTime || 25 : 25);
    inlineElapsedRef.current = startSec;

    persistInlineProgress(startSec, ep, bingeDurationRef.current);

    const timer = window.setInterval(() => {
      if (!bingepostMessageActiveRef.current) {
        inlineElapsedRef.current += 15;
        persistInlineProgress(inlineElapsedRef.current, ep, bingeDurationRef.current);
      }
    }, 15000);

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        persistInlineProgress(inlineElapsedRef.current, ep, bingeDurationRef.current);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibility);
      persistInlineProgress(inlineElapsedRef.current, ep, bingeDurationRef.current);
    };
  }, [isInlineRevealed, allProvidersFailed, currentItem.id, inlineEpisode?.id]);

  // Two-way BingeAPI postMessage listener filtered strictly by allowedHosts & source === 'bingeapi_player'
  useEffect(() => {
    if (!hasStartedPlayback || !isInlineRevealed) return;

    const handleWindowMessage = (event: MessageEvent) => {
      if (!isAllowedOrigin(event.origin, allowedEmbedHosts)) return;
      const raw = event.data;
      let parsed: Record<string, unknown> | null = null;
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        parsed = raw as Record<string, unknown>;
      } else if (typeof raw === 'string' && raw.trim().startsWith('{')) {
        try {
          const obj = JSON.parse(raw);
          if (obj && typeof obj === 'object') parsed = obj as Record<string, unknown>;
        } catch {
          parsed = null;
        }
      }
      if (!parsed || parsed.source !== 'bingeapi_player') return;

      const evName = String(parsed.event || '').trim().toLowerCase();
      const ep = inlineEpisode || defaultSeriesEpisode;

      if (evName === 'play') {
        playbackConfirmedRef.current = true;
        clearPlaybackTimers();
        emitInlineTtff('bingeapi-play');
        if (pendingResumeSeekRef.current > 5 && !didSendResumeSeekRef.current) {
          didSendResumeSeekRef.current = true;
          sendBingeCommand('seek', pendingResumeSeekRef.current);
        }
        return;
      }

      if (evName === 'pause') {
        persistInlineProgress(inlineElapsedRef.current, ep, bingeDurationRef.current);
        return;
      }

      if (evName === 'ended') {
        const finalTime = bingeDurationRef.current ? Math.max(inlineElapsedRef.current, bingeDurationRef.current - 30) : inlineElapsedRef.current;
        persistInlineProgress(finalTime, ep, bingeDurationRef.current);
        return;
      }

      if (evName === 'time' || evName === 'duration') {
        const durVal = Number(parsed.duration ?? parsed.totalTime);
        if (Number.isFinite(durVal) && durVal > 0) {
          bingeDurationRef.current = durVal;
        }
        const curVal = Number(parsed.currentTime ?? parsed.time ?? parsed.position);
        if (Number.isFinite(curVal) && curVal >= 0) {
          bingepostMessageActiveRef.current = true;
          if (curVal > 0) {
            playbackConfirmedRef.current = true;
            clearPlaybackTimers();
            emitInlineTtff('bingeapi-time');
          }
          inlineElapsedRef.current = curVal;
          const nowMs = Date.now();
          if (nowMs - lastPostMessageProgressAtRef.current >= 5000) {
            lastPostMessageProgressAtRef.current = nowMs;
            persistInlineProgress(curVal, ep, bingeDurationRef.current);
          }
        }
        return;
      }

      if (evName === 'server') {
        const internalServer = String(parsed.server ?? parsed.name ?? parsed.value ?? 'unknown');
        console.info('[BingeAPI:server]', internalServer, parsed);
        emitPlayerAnalyticsEvent({
          event: 'server_selected',
          contentId: currentItem.id,
          tmdbId: canonicalIds.tmdbId,
          providerId: 'bingeapi',
          server: internalServer,
        });
        return;
      }

      if (evName === 'error') {
        triggerProviderFailureRef.current('postmessage_error');
      }
    };

    window.addEventListener('message', handleWindowMessage);
    return () => {
      window.removeEventListener('message', handleWindowMessage);
    };
  }, [
    hasStartedPlayback,
    isInlineRevealed,
    allowedEmbedHosts,
    inlineEpisode,
    defaultSeriesEpisode,
    clearPlaybackTimers,
    emitInlineTtff,
    sendBingeCommand,
    persistInlineProgress,
    currentItem.id,
    canonicalIds.tmdbId,
  ]);

  // Detect whether user has saved Continue Watching progress or ?resume=1 (never auto-plays without a click)
  const savedTitleProgress = getProgressRef.current(currentItem.id, defaultSeriesEpisode?.id) || getProgressRef.current(currentItem.id);
  const hasSavedProgress = Boolean(
    (autoResume ||
      (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('resume') === '1') ||
      (savedTitleProgress && !savedTitleProgress.completed && (savedTitleProgress.percent || 0) >= 5))
  );

  // If opened on a series with saved episode progress, pre-select its season tab without auto-playing
  useEffect(() => {
    if (autoResumeTriggeredRef.current) return;
    const saved = getProgressRef.current(currentItem.id);
    if (currentItem.type === 'series' && Array.isArray(currentItem.seasons) && saved?.episodeId) {
      const matched = currentItem.seasons.flatMap(s => s.episodes).find(e => e.id === saved.episodeId);
      if (matched) {
        setSelectedSeasonNumber(matched.seasonNumber);
      }
    }
    autoResumeTriggeredRef.current = true;
  }, [currentItem.id, currentItem.type]);

  useEffect(() => {
    setIsInlinePlayerActive(isInlineRevealed);
  }, [isInlineRevealed, setIsInlinePlayerActive]);

  // Removed legacy unconditional 12s index-based timeout; per-provider watchdog runs strictly inside activateAttempt & clearPlaybackTimers

  const stopInlinePlaybackToBanner = useCallback(() => {
    if (fsExitConfirmTimerRef.current !== null) {
      window.clearTimeout(fsExitConfirmTimerRef.current);
      fsExitConfirmTimerRef.current = null;
    }
    clearPlaybackTimers();
    wasInlineFullscreenRef.current = false;
    setIsHeroFullscreen(false);
    setShowInlineAd(false);
    pendingAdEpisodeRef.current = undefined;
    setHasStartedPlayback(false);
    setIsInlineRevealed(false);
    setIsInlinePlayerActive(false);
    setIsServerMenuOpen(false);
    setInlineEmbedUrl('');
    setInlineMediaSource(null);
    iframeLoadedRef.current = false;
    iframeErroredRef.current = false;
    playbackConfirmedRef.current = false;
    bingepostMessageActiveRef.current = false;
    if (inlineIframeRef.current) {
      try {
        inlineIframeRef.current.src = 'about:blank';
      } catch {}
    }
    void exitLandscapeFullscreen();
  }, [setIsInlinePlayerActive, clearPlaybackTimers]);

  const exitFullscreenToInlinePortrait = useCallback(() => {
    if (fsExitConfirmTimerRef.current !== null) {
      window.clearTimeout(fsExitConfirmTimerRef.current);
      fsExitConfirmTimerRef.current = null;
    }
    wasInlineFullscreenRef.current = false;
    setIsHeroFullscreen(false);
    if (typeof window !== 'undefined') {
      (window as any).__FLOPSHOW_FULLSCREEN_ACTIVE__ = false;
      try {
        (window as any).AndroidBridge?.setLandscapeFullscreenActive?.(false);
      } catch {}
    }
    void exitLandscapeFullscreen();
  }, []);

  // Track landscape/fullscreen state for hardware Back interception & Android WebView orientation guard
  useEffect(() => {
    if (typeof window === 'undefined') return;
    (window as any).__FLOPSHOW_FULLSCREEN_ACTIVE__ = isHeroFullscreen;
    try {
      (window as any).AndroidBridge?.setLandscapeFullscreenActive?.(isHeroFullscreen);
    } catch {}
    if (isHeroFullscreen && !(window.history.state && (window.history.state as any).flopshowFullscreen)) {
      try {
        window.history.pushState(
          { ...(window.history.state || {}), flopshowFullscreen: true },
          '',
          window.location.href
        );
      } catch {}
    }
  }, [isHeroFullscreen]);

  // Portrait-First -> Fullscreen Landscape -> Back exits ONLY fullscreen and keeps playing inline in Portrait
  useEffect(() => {
    const handleExitFullscreenKeepPlaying = () => {
      exitFullscreenToInlinePortrait();
    };
    const handleFullscreenChange = () => {
      const isFs = Boolean(
        document.fullscreenElement ||
        (document as any).webkitFullscreenElement ||
        (document as any).mozFullScreenElement ||
        (document as any).msFullscreenElement
      );
      setIsHeroFullscreen(isFs);
      if (isFs) {
        if (fsExitConfirmTimerRef.current !== null) {
          window.clearTimeout(fsExitConfirmTimerRef.current);
          fsExitConfirmTimerRef.current = null;
        }
        wasInlineFullscreenRef.current = true;
      } else if (wasInlineFullscreenRef.current) {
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
          if (stillNotFs && wasInlineFullscreenRef.current) {
            exitFullscreenToInlinePortrait();
          }
        }, 250);
      }
    };

    window.addEventListener('flopshow:exit-fullscreen-keep-playing', handleExitFullscreenKeepPlaying);
    window.addEventListener('flopshow:exit-fullscreen-stop', handleExitFullscreenKeepPlaying);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    document.addEventListener('mozfullscreenchange', handleFullscreenChange);
    document.addEventListener('MSFullscreenChange', handleFullscreenChange);
    return () => {
      if (fsExitConfirmTimerRef.current !== null) {
        window.clearTimeout(fsExitConfirmTimerRef.current);
        fsExitConfirmTimerRef.current = null;
      }
      window.removeEventListener('flopshow:exit-fullscreen-keep-playing', handleExitFullscreenKeepPlaying);
      window.removeEventListener('flopshow:exit-fullscreen-stop', handleExitFullscreenKeepPlaying);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
      document.removeEventListener('mozfullscreenchange', handleFullscreenChange);
      document.removeEventListener('MSFullscreenChange', handleFullscreenChange);
    };
  }, [exitFullscreenToInlinePortrait]);

  // Block casual DevTools/view-source inspection shortcuts during active playback
  useEffect(() => {
    if (!hasStartedPlayback) return;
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
  }, [hasStartedPlayback]);

  const revealInlineEmbed = (episode?: Episode, allowCooldownBypass = false) => {
    if (!isAuthenticated) {
      setHasStartedPlayback(false);
      showToast('Please sign in to start watching.', 'info');
      openAuthModal();
      return false;
    }

    const targetEp = episode || defaultSeriesEpisode;
    const saved = getProgress(currentItem.id, targetEp?.id);
    const resumeSec =
      saved && !saved.completed && (saved.percent || 0) < 90 ? saved.currentTime || 0 : 0;
    pendingResumeSeekRef.current = resumeSec;

    const req = toStreamMediaRequest(
      {
        contentId: currentItem.id,
        id: currentItem.id,
        type: currentItem.type,
        tmdbId: currentItem.tmdbId,
        tmdb_id: currentItem.tmdb_id,
        imdbId: currentItem.extendedDetails?.imdbId,
        extendedDetails: currentItem.extendedDetails,
      },
      {
        season: targetEp?.seasonNumber || 1,
        episode: targetEp?.episodeNumber || 1,
        resumeSeconds: resumeSec,
        themeColor: accentHex,
        preferredSubServer: activeSubServer,
      }
    );

    setInlineEpisode(targetEp);
    setInlineMediaSource(null);
    setHasStartedPlayback(true);
    setIsInlineRevealed(true);
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });

    const launchInlineDirectSource = (src: MediaPlayerSource) => {
      clearPlaybackTimers();
      setInlineEmbedUrl('');
      setActiveBuiltSource(null);
      setAllProvidersFailed(false);
      setHasStartedPlayback(true);
      setIsInlineRevealed(true);
      setInlineMediaSource(src);
    };

    void (async () => {
      try {
        const primaryForPrewarm = getPrimaryProviderId(remoteStreamConfig);
        const prewarmKey = `${currentItem.id}:${canonicalIds.tmdbId || ''}:${req.mediaType}:${req.season ?? 1}:${req.episode ?? 1}:${primaryForPrewarm}`;
        const cachedPrewarm = !allowCooldownBypass ? streamPrewarmCache.get(prewarmKey) : undefined;
        let authRes: AuthorizeStreamPayload;
        if (cachedPrewarm && cachedPrewarm.expiresAt > Date.now()) {
          try {
            authRes = cachedPrewarm.data || (await cachedPrewarm.promise);
          } catch {
            authRes = await api.sources.authorizeStream({
              contentId: currentItem.id,
              season: req.season,
              episode: req.episode,
              episodeId: targetEp?.id,
              progress: Math.floor(resumeSec),
            });
          }
        } else {
          authRes = await api.sources.authorizeStream({
            contentId: currentItem.id,
            season: req.season,
            episode: req.episode,
            episodeId: targetEp?.id,
            progress: Math.floor(resumeSec),
          });
        }

        const authUrlMap: Partial<Record<ProviderId, string>> = {};
        for (const s of authRes.sources || []) {
          if (s.provider && s.url && !authUrlMap[s.provider as ProviderId]) {
            authUrlMap[s.provider as ProviderId] = s.url;
          }
        }
        resolverRef.current.setAuthorizedUrls(authUrlMap);

        if (authRes.directUrl && isDirectMediaStreamUrl(authRes.directUrl)) {
          setLaunchingPlay(true);
          try {
            if (currentItem.type === 'series' && targetEp) {
              await startPlaying(currentItem, targetEp, false, { onInlineSource: launchInlineDirectSource });
            } else {
              await startPlaying(currentItem, undefined, false, { onInlineSource: launchInlineDirectSource });
            }
          } finally {
            setLaunchingPlay(false);
          }
          return;
        }

        if (authRes.directUrl) {
          const customBuilt: BuiltEmbedSource = {
            providerId: 'bingeapi',
            providerName: 'Direct Embed',
            url: authRes.directUrl,
            allowedHosts: allowedEmbedHosts,
            supportsPostMessage: false,
            timeoutMs: 12000,
          };
          activateAttempt(customBuilt, 1, {
            mediaType: req.mediaType,
            season: req.season,
            episode: req.episode,
          });
          return;
        }

        if (Array.isArray(authRes.sources) && authRes.sources.length > 0) {
          const mappedByProvider = new Map<string, any>();
          for (const s of authRes.sources) {
            if (!mappedByProvider.has(s.provider)) {
              mappedByProvider.set(s.provider, s);
            }
          }
          authorizedStreamsRef.current.set(currentItem.id, authRes.sources);
        }

        const orderedEnabled = [...remoteStreamConfig.providers]
          .filter((p) => isProviderEligibleClient(p, authUrlMap))
          .sort((a, b) => a.priority - b.priority);

        const primaryId: ProviderId = remoteStreamConfig.featureFlags.forceLegacyVidPrime
          ? 'vidprime'
          : (orderedEnabled[0]?.id || 'moonflix');

        const enableHindiPrimary =
          primaryId === 'moonflix' &&
          remoteStreamConfig.featureFlags.enableHindiPrimaryProvider &&
          !remoteStreamConfig.featureFlags.forceLegacyVidPrime;

        // Primary Hindi Layer when Moonflix is #1 -> fallback to ordered remaining providers
        if (
          enableHindiPrimary &&
          canonicalIds.isValidTmdb &&
          canonicalIds.tmdbId &&
          (allowCooldownBypass ||
            (!providerCooldownStore.isInCooldown('moonflix') &&
              moonflixTitleCache.shouldAttemptPrimary({
                tmdbId: canonicalIds.tmdbId,
                mediaType: req.mediaType,
                season: req.season,
                episode: req.episode,
              })))
        ) {
          const moonStartedAt = Date.now();
          try {
            const moonRes = await Promise.race([
              api.sources.resolveMoonflix({
                contentId: currentItem.id,
                tmdbId: canonicalIds.tmdbId,
                type: req.mediaType,
                season: req.season,
                episode: req.episode,
                bypassCache: allowCooldownBypass,
              }),
              new Promise<null>((resolve) => setTimeout(() => resolve(null), 11_000)),
            ]);

            if (moonRes && !moonRes.skippedByFlag) {
              if (!moonRes.upstreamError) {
                moonflixTitleCache.recordValidResult({
                  tmdbId: canonicalIds.tmdbId,
                  mediaType: req.mediaType,
                  season: req.season,
                  episode: req.episode,
                  available: moonRes.available,
                  hasHindi: moonRes.hasHindi,
                  hasOriginal: moonRes.hasOriginal,
                  audioLanguages: moonRes.audioLanguages,
                  selectedAudio: moonRes.selectedAudio,
                  serverUsed: moonRes.serverUsed,
                  hlsUrl: moonRes.hlsUrl,
                  embedUrl: moonRes.embedUrl,
                  upstreamError: false,
                });
              }

              if (moonRes.available && !moonRes.hasHindi) {
                emitPlayerAnalyticsEvent({
                  event: 'hindi_unavailable',
                  contentId: currentItem.id,
                  tmdbId: canonicalIds.tmdbId,
                  mediaType: req.mediaType,
                  providerId: 'moonflix',
                  selectedAudio: moonRes.selectedAudio === 'original' ? 'original' : 'none',
                  serverUsed: moonRes.serverUsed,
                });
              }

              // Priority 1: Ad-free Hindi-defaulted native HLS stream inside inline portrait player first
              if (moonRes.available && moonRes.proxiedManifestUrl) {
                const fallbackServers = Array.isArray(authRes.sources)
                  ? authRes.sources.filter((s) => s.provider !== 'moonflix')
                  : [];
                const primaryServerLabel = moonRes.hasHindi
                  ? 'Hindi HD (Primary)'
                  : 'Original HD (Primary)';
                const orderedServers = [
                  {
                    id: `moonflix-hls-${req.mediaType}-${canonicalIds.tmdbId}`,
                    label: primaryServerLabel,
                    provider: 'moonflix',
                    quality: '1080p',
                    kind: 'hls' as const,
                    url: moonRes.proxiedManifestUrl,
                  },
                  ...fallbackServers,
                ];
                launchInlineDirectSource({
                  title: currentItem.title,
                  subtitle: targetEp ? `S${req.season} E${req.episode} • ${targetEp.title}` : undefined,
                  mediaType: 'MAIN',
                  url: moonRes.proxiedManifestUrl,
                  poster: targetEp?.thumbnailUrl || currentItem.backdropUrl || currentItem.posterUrl,
                  contentId: currentItem.id,
                  episodeId: targetEp?.id,
                  initialTimeSeconds: resumeSec,
                  format: 'hls',
                  tmdbId: canonicalIds.tmdbId,
                  seasonNumber: req.season,
                  episodeNumber: req.episode,
                  servers: orderedServers,
                  activeServerId: orderedServers[0].id,
                  fallbackEmbedUrl: fallbackServers[0]?.url,
                  skipPrerollAd: true,
                });
                return;
              }

              // Priority 2: Verified ad-safe Moonflix secondary iframe server (Nitno / Ranger / Hexon)
              if (moonRes.available && moonRes.embedUrl) {
                resolverRef.current.startSession(req, { allowCooldownBypass });
                activateAttempt(
                  {
                    providerId: 'moonflix',
                    providerName: moonRes.hasHindi ? 'Moonflix (Hindi)' : 'Moonflix',
                    url: moonRes.embedUrl,
                    allowedHosts: allowedEmbedHosts,
                    supportsPostMessage: false,
                    timeoutMs: 10000,
                  },
                  1,
                  {
                    mediaType: req.mediaType,
                    season: req.season,
                    episode: req.episode,
                  }
                );
                return;
              }
            }

            // Moonflix unavailable, timed out, or errored -> advance straight to BingeAPI -> EmbedWave
            const failReason = !moonRes
              ? 'timeout'
              : moonRes.upstreamError
                ? 'upstream_error'
                : 'no_source';
            if (!moonRes || moonRes.upstreamError) {
              providerCooldownStore.markCooldown('moonflix', failReason, 180_000);
            }
            emitPlayerAnalyticsEvent({
              event: 'primary_failed',
              contentId: currentItem.id,
              tmdbId: canonicalIds.tmdbId,
              mediaType: req.mediaType,
              providerId: 'moonflix',
              reason: failReason,
              durationMs: Math.max(1, Date.now() - moonStartedAt),
              fallbackTo: 'bingeapi',
            });
          } catch (moonErr: unknown) {
            providerCooldownStore.markCooldown('moonflix', 'resolve_exception', 180_000);
            emitPlayerAnalyticsEvent({
              event: 'primary_failed',
              contentId: currentItem.id,
              tmdbId: canonicalIds.tmdbId,
              mediaType: req.mediaType,
              providerId: 'moonflix',
              reason: moonErr instanceof Error ? moonErr.message : 'resolve_error',
              durationMs: Math.max(1, Date.now() - moonStartedAt),
              fallbackTo: 'bingeapi',
            });
          }
        }

        const firstAttempt = allowCooldownBypass
          ? resolverRef.current.resetForManualRetry(req)
          : resolverRef.current.startSession(req);

        const authorizedPrimary = authRes.primarySource;
        const resolvedAttempt = firstAttempt || (authorizedPrimary
          ? {
              source: {
                providerId: (authorizedPrimary.provider as ProviderId) || primaryId,
                providerName: authorizedPrimary.label || authorizedPrimary.provider,
                url: authorizedPrimary.url,
                allowedHosts: allowedEmbedHosts,
                supportsPostMessage: authorizedPrimary.provider === 'bingeapi',
                timeoutMs: 12000,
              } as BuiltEmbedSource,
              attemptNumber: 1,
            }
          : null);

        if (!resolvedAttempt) {
          emitPlayerAnalyticsEvent({
            event: 'provider_failed',
            contentId: currentItem.id,
            tmdbId: canonicalIds.tmdbId,
            imdbId: canonicalIds.imdbId,
            providerId: primaryId,
            attemptNumber: 1,
            reason: 'missing_id',
            durationMs: 0,
          });
          setAllProvidersFailed(true);
          return;
        }

        activateAttempt(resolvedAttempt.source, resolvedAttempt.attemptNumber, {
          mediaType: req.mediaType,
          season: req.season,
          episode: req.episode,
        });
      } catch (err: any) {
        stopInlinePlaybackToBanner();
        if (err?.status === 401) {
          showToast('Please sign in to start watching.', 'info');
          openAuthModal();
          return;
        }
        if (err?.status === 403) {
          showToast(err?.message || 'Subscribe or get a Watch Pass to watch this title', 'info');
          openPlanSelector(currentItem);
          return;
        }
        if (err?.status === 429) {
          showToast(err?.message || 'Too many playback requests. Please wait a moment.', 'error');
          return;
        }
        showToast(err?.message || 'Unable to authorize playback right now.', 'error');
      }
    })();

    return true;
  };

  const handleManualSwitchProvider = (
    providerId: ProviderId,
    subServer?: EmbedWaveSubServer | MoonflixSubServer
  ) => {
    if (providerId === 'embedwave' && subServer) {
      setActiveSubServer(subServer as EmbedWaveSubServer);
    } else if (providerId === 'moonflix' && subServer) {
      setActiveMoonflixServer(subServer as MoonflixSubServer);
    }
    const switched = resolverRef.current.switchToProvider(providerId, subServer);
    if (!switched) {
      showToast('This server does not support the current title ID.', 'error');
      return;
    }
    setIsServerMenuOpen(false);
    setAllProvidersFailed(false);
    activateAttempt(switched.source, switched.attemptNumber, {
      mediaType: currentMediaRequest.mediaType,
      season: currentMediaRequest.season,
      episode: currentMediaRequest.episode,
    });
    showToast(
      `Switched to ${switched.source.providerName}${subServer ? ` (${subServer})` : ''}`,
      'info'
    );
  };

  const handleManualRetry = () => {
    revealInlineEmbed(inlineEpisode, true);
  };

  const handleSubmitBrokenReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (reportSubmitting) return;
    try {
      setReportSubmitting(true);
      await api.sources.reportBroken({
        contentId: currentItem.id,
        tmdbId: canonicalIds.tmdbId,
        imdbId: canonicalIds.imdbId,
        mediaType: currentItem.type === 'series' ? 'tv' : 'movie',
        season: inlineEpisode?.seasonNumber || defaultSeriesEpisode?.seasonNumber || undefined,
        episode: inlineEpisode?.episodeNumber || defaultSeriesEpisode?.episodeNumber || undefined,
        providerId: reportProviderId,
        errorReason: reportReason,
      });
      setReportSubmitted(true);
      showToast('Broken stream report submitted. Thank you!', 'success');
    } catch {
      showToast('Unable to submit report right now. Please try again.', 'error');
    } finally {
      setReportSubmitting(false);
    }
  };

  const handlePrimaryAction = async () => {
    if (launchingPlay || checkingAccess) return;
    if (!isAuthenticated) {
      showToast('Please sign in to start watching.', 'info');
      openAuthModal();
      return;
    }
    let targetEp = currentItem.type === 'series' ? defaultSeriesEpisode : undefined;
    if (currentItem.type === 'series' && Array.isArray(currentItem.seasons)) {
      const saved = getProgressRef.current(currentItem.id);
      if (saved?.episodeId) {
        const matched = currentItem.seasons.flatMap(s => s.episodes).find(e => e.id === saved.episodeId);
        if (matched) targetEp = matched;
      }
    }
    const primaryAllowed = canWatch || isEpUnlockedFree(targetEp);
    if (primaryAllowed) {

      setHasStartedPlayback(true);
      const customUrl = getCustomStreamUrlFor(targetEp);
      const hasDirectMedia = Boolean(customUrl) && isDirectMediaStreamUrl(customUrl);

      if (!hasDirectMedia) {
        if (shouldPlayFirstPartyAd(adsConfig, currentItem.id)) {
          pendingAdEpisodeRef.current = targetEp;
          setShowInlineAd(true);
          if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
          return;
        }
        if (revealInlineEmbed(targetEp)) {
          return;
        }
      }

      setLaunchingPlay(true);
      setHasStartedPlayback(true);
      setIsInlineRevealed(true);
      setInlineEpisode(targetEp);
      if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
      try {
        const assignInline = (src: MediaPlayerSource) => {
          clearPlaybackTimers();
          setInlineEmbedUrl('');
          setAllProvidersFailed(false);
          setInlineMediaSource(src);
        };
        if (currentItem.type === 'series' && targetEp) {
          await startPlaying(currentItem, targetEp, false, { onInlineSource: assignInline });
        } else {
          await startPlaying(currentItem, undefined, false, { onInlineSource: assignInline });
        }
      } finally {
        setLaunchingPlay(false);
      }
    } else {
      showToast('Subscribe or get a Watch Pass to watch this title', 'info');
      openPlanSelector(currentItem);
    }
  };

  const handlePlayEpisode = async (episode: Episode) => {
    if (launchingPlay) return;
    if (!isAuthenticated) {
      showToast('Please sign in to start watching.', 'info');
      openAuthModal();
      return;
    }
    if (canWatch || isEpUnlockedFree(episode)) {
      setHasStartedPlayback(true);
      const customUrl = getCustomStreamUrlFor(episode);
      const hasDirectMedia = Boolean(customUrl) && isDirectMediaStreamUrl(customUrl);

      if (!hasDirectMedia) {
        if (shouldPlayFirstPartyAd(adsConfig, currentItem.id)) {
          pendingAdEpisodeRef.current = episode;
          setShowInlineAd(true);
          if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
          return;
        }
        if (revealInlineEmbed(episode)) {
          return;
        }
      }

      setLaunchingPlay(true);
      setHasStartedPlayback(true);
      setIsInlineRevealed(true);
      setInlineEpisode(episode);
      if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
      try {
        await startPlaying(currentItem, episode, false, {
          onInlineSource: (src) => {
            clearPlaybackTimers();
            setInlineEmbedUrl('');
            setAllProvidersFailed(false);
            setInlineMediaSource(src);
          },
        });
      } finally {
        setLaunchingPlay(false);
      }
    } else {
      showToast('Subscribe or get a Watch Pass to watch this title', 'info');
      openPlanSelector(currentItem);
    }
  };

  // Tone tags derived from genre & title
  const toneTags = useMemo(() => {
    const tags: string[] = [];
    if (currentItem.genres?.includes('Crime') || currentItem.genres?.includes('Action')) tags.push('Gritty', 'Adrenaline-Fueled');
    if (currentItem.genres?.includes('Thriller') || currentItem.genres?.includes('Mystery')) tags.push('Suspenseful', 'Mind-Bending');
    if (currentItem.genres?.includes('Comedy')) tags.push('Witty', 'Feel-Good');
    if (currentItem.genres?.includes('Drama')) tags.push('Emotional', 'Compelling');
    if (currentItem.genres?.includes('Horror')) tags.push('Ominous', 'Dark');
    if (tags.length === 0) tags.push('Compelling', 'Atmospheric', 'Immersive');
    return Array.from(new Set(tags));
  }, [currentItem.genres]);

  return (
    <div style={{ position: 'relative', width: '100%', minHeight: '100vh', overflowY: 'auto', backgroundColor: 'var(--bg-black, #07070A)' }}>
      {/* Floating Back Navigation Button on top left (stays clickable at zIndex: 50 above inline pre-roll ad) */}
      <div
        style={{
          position: 'absolute',
          top: '16px',
          left: '20px',
          zIndex: 50
        }}
      >
        <button
          onClick={() => {
            setShowInlineAd(false);
            pendingAdEpisodeRef.current = undefined;
            setHasStartedPlayback(false);
            setIsInlineRevealed(false);
            setIsInlinePlayerActive(false);
            setInlineMediaSource(null);
            if (inlineIframeRef.current) {
              try {
                inlineIframeRef.current.src = 'about:blank';
              } catch {}
            }
            onBack();
          }}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            padding: '8px 16px',
            borderRadius: 'var(--radius-pill, 9999px)',
            backgroundColor: 'rgba(10, 10, 15, 0.75)',
            backdropFilter: 'blur(12px)',
            WebkitBackdropFilter: 'blur(12px)',
            border: '1px solid rgba(255, 255, 255, 0.15)',
            color: '#FFFFFF',
            fontSize: '14px',
            fontWeight: 700,
            cursor: 'pointer',
            transition: 'background-color var(--transition-fast)',
            boxShadow: '0 4px 16px rgba(0, 0, 0, 0.6)'
          }}
          onMouseEnter={e => (e.currentTarget.style.backgroundColor = 'rgba(245, 197, 24, 0.25)')}
          onMouseLeave={e => (e.currentTarget.style.backgroundColor = 'rgba(10, 10, 15, 0.75)')}
        >
          <ArrowLeft size={16} />
          <span>Back</span>
        </button>
      </div>

      {/* TASK 2: CLEAN DETAILS HERO / INLINE PREFETCH PLAYER BOX */}
      <div
        ref={heroBoxRef}
        className="details-hero-container"
        onContextMenu={(e) => {
          if (hasStartedPlayback) e.preventDefault();
        }}
        style={{
          position: 'relative',
          width: '100%',
          height: 'clamp(260px, 56.25vw, 500px)',
          overflow: 'hidden',
          backgroundColor: '#0A0A10'
        }}
      >
        {/* Inline Portrait HLS/MP4 Player (expands fullscreen/landscape only on explicit user button tap) */}
        {hasStartedPlayback && inlineMediaSource && !showInlineAd && (
          <Suspense
            fallback={
              <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: '#000' }}>
                <Loader2 size={28} color="#F5A623" className="animate-spin" />
              </div>
            }
          >
            <InlineMediaPlayer
              source={inlineMediaSource}
              inline
              onClose={stopInlinePlaybackToBanner}
            />
          </Suspense>
        )}

        {/* Inline player iframe mounts ONLY after explicit user Play/Watch/Episode click */}
        {hasStartedPlayback && !inlineMediaSource && inlineEmbedUrl && !showInlineAd && (
          <iframe
            key="stream-inline-frame"
            ref={inlineIframeRef}
            src={inlineEmbedUrl}
            title={currentItem.title}
            allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
            allowFullScreen
            frameBorder="0"
            referrerPolicy="origin"
            loading="eager"
            {...(remoteStreamConfig.providers.find((p) => p.id === (activeBuiltSource?.providerId || activeProviderId))?.popupShield
              ? { sandbox: 'allow-scripts allow-same-origin allow-forms allow-presentation' }
              : {})}
            onLoad={() => {
              iframeLoadedRef.current = true;
              iframeErroredRef.current = false;
              const activeId = activeBuiltSource?.providerId || activeProviderId;
              // Non-postMessage providers (EmbedWave, VidPrime) confirm playback cleanly via settled iframe onLoad
              if (!activeBuiltSource?.supportsPostMessage) {
                if (embedSettleTimerRef.current !== null) {
                  window.clearTimeout(embedSettleTimerRef.current);
                }
                embedSettleTimerRef.current = window.setTimeout(() => {
                  embedSettleTimerRef.current = null;
                  if (!iframeErroredRef.current && inlineIframeRef.current) {
                    playbackConfirmedRef.current = true;
                    clearPlaybackTimers();
                    emitInlineTtff(`${activeId}-loaded`);
                  }
                }, 750);
              }
            }}
            onError={() => {
              iframeErroredRef.current = true;
              triggerProviderFailureRef.current('load_error');
            }}
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              border: 0,
              zIndex: 1,
              backgroundColor: '#000000',
            }}
          />
        )}

        {/* First-Party Admin Pre-Roll Ad scoped strictly inside the video player box */}
        {hasStartedPlayback && showInlineAd && adsConfig && (
          <AdPreroll
            adConfig={adsConfig}
            onComplete={() => {
              markFirstPartyAdPlayed(currentItem.id);
              setShowInlineAd(false);
              revealInlineEmbed(pendingAdEpisodeRef.current);
            }}
            onClose={() => {
              setShowInlineAd(false);
              setHasStartedPlayback(false);
              pendingAdEpisodeRef.current = undefined;
            }}
          />
        )}

        {/* All-Providers-Failed Dark Overlay: Retry + Forced-Source Report Issue */}
        {hasStartedPlayback && isInlineRevealed && !inlineMediaSource && allProvidersFailed && (
          <div
            data-testid="retry-panel"
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 25,
              backgroundColor: 'rgba(10, 10, 16, 0.95)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '12px',
              padding: '20px',
              textAlign: 'center',
              overflowY: 'auto',
            }}
          >
            <AlertCircle size={32} color="#EF4444" />
            <div style={{ fontSize: '15px', fontWeight: 800, color: '#FFFFFF' }}>
              Stream Temporarily Unavailable
            </div>
            <div style={{ fontSize: '12.5px', color: '#9CA3AF', maxWidth: '380px', lineHeight: 1.45 }}>
              The active playback sources did not respond in time for this title. Tap Retry or report the broken source below.
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', justifyContent: 'center' }}>
              <button
                type="button"
                onClick={handleManualRetry}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '9px 18px',
                  borderRadius: '8px',
                  backgroundColor: 'var(--brand-gold, #F5A623)',
                  color: '#07070A',
                  fontWeight: 800,
                  fontSize: '13px',
                  border: 'none',
                  cursor: 'pointer',
                }}
              >
                <RotateCcw size={14} />
                <span>Retry</span>
              </button>

              <button
                type="button"
                onClick={() => setShowReportForm(prev => !prev)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '9px 16px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(255, 255, 255, 0.08)',
                  border: '1px solid rgba(255, 255, 255, 0.16)',
                  color: '#FFFFFF',
                  fontWeight: 700,
                  fontSize: '13px',
                  cursor: 'pointer',
                }}
              >
                <Flag size={14} />
                <span>Report Issue</span>
              </button>
            </div>

            {showReportForm && (
              <form
                onSubmit={handleSubmitBrokenReport}
                style={{
                  marginTop: '6px',
                  width: '100%',
                  maxWidth: '380px',
                  padding: '12px',
                  borderRadius: '10px',
                  backgroundColor: 'rgba(255, 255, 255, 0.04)',
                  border: '1px solid rgba(255, 255, 255, 0.1)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                  textAlign: 'left',
                }}
              >
                {reportSubmitted ? (
                  <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#34D399', textAlign: 'center' }}>
                    Broken stream report received. Thank you!
                  </div>
                ) : (
                  <>
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                      <select
                        value={reportProviderId}
                        onChange={(e) => setReportProviderId(e.target.value as ProviderId)}
                        aria-label="Select source to report"
                        style={{
                          flex: '1 1 130px',
                          padding: '7px 10px',
                          borderRadius: '6px',
                          backgroundColor: '#12121A',
                          border: '1px solid rgba(255, 255, 255, 0.16)',
                          color: '#FFFFFF',
                          fontSize: '12px',
                        }}
                      >
                        {remoteStreamConfig.providers
                          .filter((p) => p.enabled)
                          .sort((a, b) => a.priority - b.priority)
                          .map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                      </select>

                      <select
                        value={reportReason}
                        onChange={(e) => setReportReason(e.target.value)}
                        aria-label="Issue reason"
                        style={{
                          flex: '1 1 180px',
                          padding: '7px 10px',
                          borderRadius: '6px',
                          backgroundColor: '#12121A',
                          border: '1px solid rgba(255, 255, 255, 0.16)',
                          color: '#FFFFFF',
                          fontSize: '12px',
                        }}
                      >
                        <option value="Stream timed out or failed to load">Stream timed out / won't play</option>
                        <option value="Wrong movie or episode">Wrong movie / episode</option>
                        <option value="Audio or subtitle issue">Audio / subtitle sync issue</option>
                        <option value="Blocked or network error">Blocked / network error</option>
                      </select>
                    </div>

                    <button
                      type="submit"
                      disabled={reportSubmitting}
                      style={{
                        padding: '8px 14px',
                        borderRadius: '7px',
                        backgroundColor: 'rgba(239, 68, 68, 0.85)',
                        color: '#FFFFFF',
                        border: 'none',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {reportSubmitting ? 'Submitting...' : 'Submit Report'}
                    </button>
                  </>
                )}
              </form>
            )}
          </div>
        )}

        {/* Poster/Banner + Center Play Button (stays visible until user clicks Play / Watch Now / Episode) */}
        {(!hasStartedPlayback || !isInlineRevealed) && !showInlineAd && (
          <div
            data-testid="poster-overlay"
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 2,
              pointerEvents: 'auto',
            }}
          >
            <img
              src={currentItem.backdropUrl || currentItem.posterUrl}
              alt={currentItem.title}
              style={{
                position: 'absolute',
                inset: 0,
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                objectPosition: 'center 20%',
              }}
              onError={e => {
                (e.currentTarget as HTMLImageElement).src =
                  'https://images.unsplash.com/photo-1485846234645-a62644f84728?auto=format&fit=crop&w=1400&q=80';
              }}
            />

            {/* Subtle dark gradient overlay so center Play button pops cleanly */}
            <div
              style={{
                position: 'absolute',
                inset: 0,
                background:
                  'linear-gradient(to top, #07070A 0%, rgba(7, 7, 10, 0.55) 45%, rgba(7, 7, 10, 0.35) 100%)',
                pointerEvents: 'none',
              }}
            />

            {/* Prominent Center Play Icon Button */}
            <button
              type="button"
              onClick={handlePrimaryAction}
              disabled={launchingPlay || checkingAccess}
              aria-label={hasSavedProgress ? `Resume ${currentItem.title}` : `Play ${currentItem.title}`}
              style={{
                position: 'absolute',
                top: '50%',
                left: '50%',
                transform: 'translate(-50%, -50%)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '10px',
                background: 'none',
                border: 'none',
                cursor: launchingPlay || checkingAccess ? 'wait' : 'pointer',
                zIndex: 10,
                padding: '12px',
                touchAction: 'manipulation',
              }}
            >
              <span
                style={{
                  width: '72px',
                  height: '72px',
                  borderRadius: '50%',
                  backgroundColor: 'rgba(14, 14, 22, 0.78)',
                  backdropFilter: 'blur(10px)',
                  WebkitBackdropFilter: 'blur(10px)',
                  border: '2px solid rgba(245, 197, 24, 0.9)',
                  boxShadow: '0 8px 32px rgba(0, 0, 0, 0.65), 0 0 24px rgba(245, 197, 24, 0.25)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#F5C518',
                  transition: 'transform 110ms cubic-bezier(0.2, 0, 0, 1)',
                }}
              >
                {launchingPlay || checkingAccess ? (
                  <Loader2 size={30} className="animate-spin" />
                ) : (
                  <Play size={30} fill="#F5C518" style={{ marginLeft: '3px' }} />
                )}
              </span>
              <span
                style={{
                  padding: '4px 12px',
                  borderRadius: '9999px',
                  backgroundColor: 'rgba(10, 10, 16, 0.78)',
                  border: '1px solid rgba(255, 255, 255, 0.16)',
                  color: '#FFFFFF',
                  fontSize: '12px',
                  fontWeight: 700,
                  letterSpacing: '0.03em',
                }}
              >
                {launchingPlay ? 'Starting…' : hasSavedProgress ? 'Resume' : 'Tap to Play'}
              </span>
            </button>
          </div>
        )}

        {/* Revealed iframe player top-right controls (visible in portrait & fullscreen landscape): Manual Switch Server + Fullscreen */}
        {hasStartedPlayback && isInlineRevealed && !inlineMediaSource && !showInlineAd && !allProvidersFailed && (
          <div
            style={{
              position: 'absolute',
              top: '14px',
              right: '16px',
              zIndex: 9999,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'flex-end',
              gap: '8px',
              pointerEvents: 'none',
            }}
          >
            {remoteStreamConfig.featureFlags.allowManualServerSwitch !== false && manualSwitchOptions.length > 0 && (
              <div style={{ position: 'relative', pointerEvents: 'auto', zIndex: 9999 }}>
                <button
                  type="button"
                  onClick={() => setIsServerMenuOpen((prev) => !prev)}
                  aria-label="Switch Server"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '6px 11px',
                    borderRadius: '8px',
                    backgroundColor: 'rgba(12, 12, 18, 0.78)',
                    backdropFilter: 'blur(10px)',
                    WebkitBackdropFilter: 'blur(10px)',
                    border: '1px solid rgba(255, 255, 255, 0.16)',
                    color: '#FFFFFF',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  <Server size={13} color="#F5C518" />
                  <span>
                    {manualSwitchOptions.find((opt) => opt.id === activeProviderId)?.name || 'Switch Server'}
                  </span>
                  <ChevronDown size={13} />
                </button>

                {isServerMenuOpen && (
                  <div
                    style={{
                      position: 'absolute',
                      top: 'calc(100% + 6px)',
                      right: 0,
                      minWidth: '195px',
                      padding: '8px',
                      borderRadius: '10px',
                      backgroundColor: 'rgba(14, 14, 22, 0.96)',
                      border: '1px solid rgba(255, 255, 255, 0.15)',
                      boxShadow: '0 10px 28px rgba(0, 0, 0, 0.7)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '6px',
                      zIndex: 10000,
                    }}
                  >
                    {manualSwitchOptions.map((opt) => {
                      const isCurrent = opt.id === activeProviderId;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => handleManualSwitchProvider(opt.id)}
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
                          <span>{opt.name}</span>
                          {isCurrent && <Check size={13} />}
                        </button>
                      );
                    })}

                    {manualSwitchOptions.some((o) => o.id === 'moonflix') && (
                      <div style={{ borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '6px' }}>
                        <div style={{ fontSize: '10px', fontWeight: 700, color: '#9CA3AF', marginBottom: '4px', textTransform: 'uppercase' }}>
                          {remoteStreamConfig.providers.find((p) => p.id === 'moonflix')?.name || 'Server 1'} Mirrors
                        </div>
                        <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                          {MOONFLIX_SUB_SERVERS.map((srv) => {
                            const selected = activeProviderId === 'moonflix' && activeMoonflixServer === srv;
                            return (
                              <button
                                key={srv}
                                type="button"
                                onClick={() => handleManualSwitchProvider('moonflix', srv)}
                                style={{
                                  padding: '3px 8px',
                                  borderRadius: '5px',
                                  fontSize: '11px',
                                  fontWeight: 700,
                                  backgroundColor: selected ? 'rgba(52, 211, 153, 0.25)' : 'rgba(255, 255, 255, 0.06)',
                                  border: selected ? '1px solid rgba(52, 211, 153, 0.6)' : '1px solid rgba(255, 255, 255, 0.1)',
                                  color: selected ? '#6EE7B7' : '#D1D5DB',
                                  cursor: 'pointer',
                                }}
                              >
                                {srv}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {manualSwitchOptions.some((o) => o.id === 'embedwave') && (
                      <div style={{ borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '6px' }}>
                        <div style={{ fontSize: '10px', fontWeight: 700, color: '#9CA3AF', marginBottom: '4px', textTransform: 'uppercase' }}>
                          {remoteStreamConfig.providers.find((p) => p.id === 'embedwave')?.name || 'Server 3'} Mirrors
                        </div>
                        <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                          {EMBEDWAVE_SUB_SERVERS.map((srv) => {
                            const selected = activeProviderId === 'embedwave' && activeSubServer === srv;
                            return (
                              <button
                                key={srv}
                                type="button"
                                onClick={() => handleManualSwitchProvider('embedwave', srv)}
                                style={{
                                  padding: '3px 8px',
                                  borderRadius: '5px',
                                  fontSize: '11px',
                                  fontWeight: 700,
                                  backgroundColor: selected ? 'rgba(96, 165, 250, 0.25)' : 'rgba(255, 255, 255, 0.06)',
                                  border: selected ? '1px solid rgba(96, 165, 250, 0.6)' : '1px solid rgba(255, 255, 255, 0.1)',
                                  color: selected ? '#93C5FD' : '#D1D5DB',
                                  cursor: 'pointer',
                                }}
                              >
                                {srv}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                if (isHeroFullscreen) {
                  void exitLandscapeFullscreen();
                } else {
                  wasInlineFullscreenRef.current = true;
                  void enterLandscapeFullscreen(heroBoxRef.current);
                }
              }}
              aria-label={isHeroFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
              title={isHeroFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
              style={{
                padding: '8px',
                borderRadius: '8px',
                backgroundColor: 'rgba(12, 12, 18, 0.78)',
                border: '1px solid rgba(255, 255, 255, 0.14)',
                color: '#FFFFFF',
                cursor: 'pointer',
                pointerEvents: 'auto',
                flexShrink: 0,
              }}
            >
              {isHeroFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            </button>
          </div>
        )}
      </div>

      {/* CONTENT BODY BELOW HERO: Dynamic Admin-Ordered Sections */}
      {(() => {
        const sortedBlocks = [...(detailsPageLayout || [])].sort((a, b) => a.order - b.order);
        const getBlock = (type: string) => sortedBlocks.find(b => b.type === type);
        const isSectionVisible = (type: string) => {
          const b = getBlock(type);
          return b ? b.visible : true;
        };
        const getSectionOrder = (type: string, fallbackOrder: number) => getBlock(type)?.order ?? fallbackOrder;

        const episodesBlock = getBlock('episodes_list');
        const recsBlock = getBlock('recommendations');
        const castBlock = getBlock('cast_info');
        const showEpisodesTab = isSeries && isSectionVisible('episodes_list');
        const showRecsTab = isSectionVisible('recommendations');
        const showCastTab = isSectionVisible('cast_info');
        const showAnyTab = showEpisodesTab || showRecsTab || showCastTab;
        const tabsOrder = Math.min(
          showEpisodesTab ? episodesBlock?.order ?? 6 : 999,
          showRecsTab ? recsBlock?.order ?? 8 : 999,
          showCastTab ? castBlock?.order ?? 7 : 999
        );
        const buyBannerBlock = getBlock('buy_banner');
        const customBlocks = sortedBlocks.filter(b => (b.isCustom || b.type === 'custom') && b.visible);

        return (
          <div
            style={{
              maxWidth: 'var(--max-width, 1400px)',
              margin: '0 auto',
              padding: '24px 20px 60px',
              boxSizing: 'border-box',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            {isSectionVisible('title_meta') && (
              <div style={{ order: getSectionOrder('title_meta', 2) }}>
                {/* Title and Category Tag */}
                <div style={{ marginBottom: '14px' }}>
          <h1
            style={{
              fontSize: 'clamp(28px, 4.8vw, 50px)',
              fontWeight: 900,
              letterSpacing: '-0.02em',
              color: '#FFFFFF',
              lineHeight: 1.1,
              margin: 0
            }}
          >
            {currentItem.title}
          </h1>

          <div
            style={{
              fontSize: '12px',
              fontWeight: 500,
              letterSpacing: '0.01em',
              color: 'rgba(255, 255, 255, 0.6)',
              marginTop: '6px'
            }}
          >
            {currentItem.categoryLabel || `${currentItem.type === 'series' ? 'Series' : 'Movie'} • ${currentItem.genres?.join(' • ')}`}
          </div>
        </div>

        {/* Metadata Badges Row: Match %, Release Year, Maturity Badge, Seasons / Runtime, HD, Star Rating */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '12px',
            fontSize: '14px',
            color: 'var(--text-secondary, #9CA3AF)',
            marginBottom: '18px'
          }}
        >
          {/* Match Percentage (Green) */}
          <span style={{ color: '#10B981', fontWeight: 800 }}>
            {Math.round(Math.min(99, Math.max(86, (currentItem.rating || 8.0) * 10)))}% Match
          </span>

          {/* Release Year */}
          <span style={{ fontWeight: 600 }}>{currentItem.releaseYear}</span>

          {/* Maturity Rating Badge */}
          <span
            style={{
              padding: '2px 8px',
              borderRadius: '4px',
              backgroundColor: 'rgba(255, 255, 255, 0.1)',
              border: '1px solid rgba(255, 255, 255, 0.2)',
              color: '#FFFFFF',
              fontSize: '11px',
              fontWeight: 700
            }}
          >
            {currentItem.rating >= 8.5 ? 'U/A 16+' : 'U/A 13+'}
          </span>

          {/* Season Count or Runtime */}
          <span style={{ fontWeight: 600 }}>
            {isSeries
              ? `${seasons.length > 0 ? seasons.length : (currentItem.seasonsCount || 1)} Seasons`
              : currentItem.runtime}
          </span>

          {/* HD Badge */}
          <span
            style={{
              padding: '1px 6px',
              borderRadius: '4px',
              border: '1px solid rgba(255, 255, 255, 0.3)',
              color: '#FFFFFF',
              fontSize: '10px',
              fontWeight: 800,
              letterSpacing: '0.05em'
            }}
          >
            HD
          </span>

          {/* Star Rating */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', color: 'var(--brand-gold, #F5C518)', fontWeight: 700 }}>
            <Star size={15} fill="var(--brand-gold, #F5C518)" />
            <span>{currentItem.rating.toFixed(1)}</span>
          </div>

          {currentItem.director && (
            <span style={{ color: '#9CA3AF', fontSize: '13.5px' }}>
              Directed by <strong style={{ color: '#FFFFFF' }}>{currentItem.director}</strong>
            </span>
          )}
        </div>

        {/* TASK 3: HORIZONTAL SCROLLABLE AUDIO / LANGUAGE PILLS SLIDER */}
        {/* Placed right below metadata badges and above Play / Download buttons */}
        <div style={{ marginBottom: '22px' }}>
          <div
            style={{
              fontSize: '11px',
              fontWeight: 800,
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              color: '#9CA3AF',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              marginBottom: '6px'
            }}
          >
            <Volume2 size={13} color="var(--brand-gold, #F5C518)" />
            <span>Audio & Language Options</span>
          </div>

          <div
            className="no-scrollbar scrollbar-none"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              overflowX: 'auto',
              whiteSpace: 'nowrap',
              flexWrap: 'nowrap',
              padding: '4px 0',
              WebkitOverflowScrolling: 'touch',
              scrollbarWidth: 'none',
              msOverflowStyle: 'none'
            }}
          >
            {availableLanguages.map(lang => {
              const isActive = selectedLanguage.toLowerCase() === lang.toLowerCase();
              return (
                <button
                  key={lang}
                  type="button"
                  onClick={() => setSelectedLanguage(lang)}
                  style={{
                    flex: '0 0 auto',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    padding: '4px 10px',
                    borderRadius: '8px',
                    fontSize: '12px',
                    fontWeight: isActive ? 600 : 500,
                    backgroundColor: isActive ? 'rgba(251, 191, 36, 0.15)' : 'rgba(255, 255, 255, 0.06)',
                    color: isActive ? '#FDE68A' : 'rgba(255, 255, 255, 0.85)',
                    border: isActive ? '1px solid rgba(252, 211, 77, 0.4)' : '1px solid rgba(255, 255, 255, 0.1)',
                    cursor: 'pointer',
                    transition: 'all 0.2s cubic-bezier(0.4, 0, 0.2, 1)',
                  }}
                >
                  {isActive && <Play size={10} fill="#FDE68A" />}
                  <span>{lang}</span>
                </button>
              );
            })}
          </div>
        </div>
              </div>
            )}

        {/* Action CTAs: Play / Download / Watch Pass / Trailer / My List */}
        {isSectionVisible('action_buttons') && (
        <div
          className="details-actions-row"
          style={{
            order: getSectionOrder('action_buttons', 3),
            display: 'flex',
            alignItems: 'center',
            gap: '14px',
            flexWrap: 'wrap',
            marginBottom: '26px'
          }}
        >
          {/* Primary Action Button */}
          <button
            onClick={handlePrimaryAction}
            disabled={launchingPlay || checkingAccess}
            className="btn btn-primary btn-lg"
            style={{
              minWidth: '150px',
              ...(checkingAccess
                ? {
                    background: 'rgba(255, 255, 255, 0.1)',
                    color: '#D1D5DB',
                    border: '1px solid rgba(255, 255, 255, 0.15)',
                    boxShadow: 'none',
                  }
                : {}),
            }}
          >
            {launchingPlay || checkingAccess ? (
              <Loader2 size={18} className="animate-spin" />
            ) : (
              <Play size={18} fill="#0E0E12" />
            )}
            <span>
              {launchingPlay
                ? 'Loading stream...'
                : checkingAccess
                ? 'Checking access...'
                : canWatch
                ? hasSavedProgress
                  ? 'Resume'
                  : 'Watch now'
                : isSeries && freeEpisodesCount > 0
                ? 'Watch Ep 1 Free'
                : 'Subscribe to Watch'}
            </span>
          </button>

          {/* Download CTA (Available when user can watch) */}
          {canWatch && (
            <button
              onClick={handleDownload}
              disabled={downloading}
              className="btn btn-secondary btn-lg"
              style={{
                minWidth: '140px',
                display: 'flex',
                alignItems: 'center',
                gap: '8px'
              }}
              title="Download for offline viewing"
            >
              {downloading ? (
                <Loader2 size={18} className="animate-spin" color="var(--brand-gold, #F5C518)" />
              ) : (
                <Download size={18} color="var(--brand-gold, #F5C518)" />
              )}
              <span>{downloading ? 'Preparing...' : 'Download'}</span>
            </button>
          )}

          {/* Watch Pass CTA (Shown when Plans & Monetization is ON and user does NOT already permanently own this title and it is not free) */}
          {plansEnabled && !isFreeItem && !owned && (
            <>
              {passStatus.hasActivePass ? (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '10px 18px',
                    borderRadius: '12px',
                    backgroundColor: 'rgba(16, 185, 129, 0.15)',
                    border: '1.5px solid #10B981',
                    color: '#34D399',
                    fontSize: '13px',
                    fontWeight: 800
                  }}
                >
                  <Clock size={16} />
                  <span>
                    Pass Active: {passStatus.activePass?.remainingHours > 24 ? `${passStatus.activePass.remainingDays}d left` : `${passStatus.activePass?.remainingHours || 1}h left`}
                  </span>
                </div>
              ) : passStatus.pendingPass ? (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '10px 18px',
                    borderRadius: '12px',
                    backgroundColor: 'rgba(245, 197, 24, 0.12)',
                    border: '1.5px solid var(--brand-gold, #F5C518)',
                    color: 'var(--brand-gold, #F5C518)',
                    fontSize: '13px',
                    fontWeight: 800
                  }}
                >
                  <Clock size={16} />
                  <span>Watch Pass Pending Review</span>
                </div>
              ) : (
                <button
                  onClick={() => openPlanSelector(currentItem)}
                  className="btn btn-secondary btn-lg"
                  style={{
                    minWidth: '160px',
                    borderColor: 'rgba(245, 197, 24, 0.4)',
                    backgroundColor: 'rgba(245, 197, 24, 0.1)',
                    color: 'var(--brand-gold, #F5C518)'
                  }}
                >
                  <Zap size={17} />
                  <span>
                    {passStatus.isExpired
                      ? 'Renew Watch Pass / Plans'
                      : `Buy Watchpass (From ${currencySymbol}${
                          watchPassPlans.length > 0
                            ? Math.min(...watchPassPlans.map(p => Number(p.priceRupees) || 19))
                            : 19
                        })`}
                  </span>
                </button>
              )}
            </>
          )}

          {/* Buy Movie / Series CTA */}
          {plansEnabled && !isFreeItem && !owned && (
            <button
              type="button"
              onClick={() => openPlanSelector(currentItem)}
              className="btn btn-secondary btn-lg"
              style={{
                minWidth: '150px',
                borderColor: 'rgba(16, 185, 129, 0.45)',
                backgroundColor: 'rgba(16, 185, 129, 0.14)',
                color: '#34D399'
              }}
            >
              <Tag size={17} color="#34D399" />
              <span>{currentItem.type === 'series' ? 'Buy Series' : 'Buy Movie'}</span>
            </button>
          )}

          {/* My List Toggle */}
          <button
            onClick={() => toggleMyList(currentItem.id)}
            className="btn btn-secondary btn-lg"
            style={{ minWidth: '130px' }}
          >
            {isInList ? (
              <>
                <Check size={18} color="var(--badge-owned-bg, #10B981)" />
                <span>In My list</span>
              </>
            ) : (
              <>
                <Plus size={18} />
                <span>My list</span>
              </>
            )}
          </button>
        </div>
        )}

        {/* VIP & Watch Pass Promo Banner (Feature #5 & #8) */}
        {isSectionVisible('buy_banner') && plansEnabled && (!canWatch || upgradeOfferStatus?.eligible) && (
          <div
            style={{
              order: buyBannerBlock?.order ?? 4,
              marginBottom: '22px',
              padding: '14px 16px',
              borderRadius: '14px',
              background: upgradeOfferStatus?.eligible
                ? 'linear-gradient(135deg, rgba(16, 185, 129, 0.14), rgba(245, 197, 24, 0.1))'
                : 'rgba(245, 197, 24, 0.08)',
              border: upgradeOfferStatus?.eligible
                ? '1px solid rgba(16, 185, 129, 0.4)'
                : '1px solid rgba(245, 197, 24, 0.25)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              flexWrap: 'wrap',
            }}
          >
            <div>
              <div style={{ fontSize: '13.5px', fontWeight: 800, color: '#FFFFFF' }}>
                {upgradeOfferStatus?.eligible
                  ? `${upgradeOfferStatus.headlineText} — Only ${currencySymbol}${upgradeOfferStatus.finalVipPriceRupees}!`
                  : buyBannerBlock?.heading || 'Unlock All Movies & Series with a Watch Pass or VIP Plan'}
              </div>
              <div style={{ fontSize: '12px', color: '#D1D5DB', marginTop: '2px' }}>
                {upgradeOfferStatus?.eligible
                  ? `₹${upgradeOfferStatus.discountRupees} deducted from ${upgradeOfferStatus.purchaseTitle || 'your recent purchase'}. Compare vs ${upgradeOfferStatus.comparisonPassName}!`
                  : isSeries && freeEpisodesCount > 0 && !canWatch
                  ? `First ${freeEpisodesCount} episode(s) play FREE — unlock full series & all catalog anytime.`
                  : 'Compare Single Title, Short Passes & VIP Plans in one tap.'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => (upgradeOfferStatus?.eligible ? openUpgradeOffer() : openPlanSelector(currentItem))}
              style={{
                padding: '8px 14px',
                borderRadius: '10px',
                border: 'none',
                backgroundColor: upgradeOfferStatus?.eligible ? '#34D399' : '#F5C518',
                color: '#0E0E12',
                fontSize: '12px',
                fontWeight: 900,
                cursor: 'pointer',
              }}
            >
              {upgradeOfferStatus?.eligible ? 'Claim Discount' : 'See All Plans'}
            </button>
          </div>
        )}

        {/* Custom Admin Blocks */}
        {customBlocks.map(cb => (
          <div
            key={cb.id}
            style={{
              order: cb.order,
              marginBottom: '22px',
              padding: '14px 16px',
              borderRadius: '14px',
              backgroundColor: 'rgba(255, 255, 255, 0.04)',
              border: '1px solid rgba(255, 255, 255, 0.12)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              flexWrap: 'wrap',
            }}
          >
            <div>
              {cb.heading && (
                <div style={{ fontSize: '14px', fontWeight: 800, color: '#FFFFFF' }}>{cb.heading}</div>
              )}
              {cb.bodyText && (
                <div style={{ fontSize: '12.5px', color: '#D1D5DB', marginTop: '3px' }}>{cb.bodyText}</div>
              )}
            </div>
            {cb.buttonLabel && cb.buttonUrl && (
              <button
                type="button"
                onClick={() => {
                  if (cb.buttonUrl === '/plans') {
                    openPlanSelector(currentItem);
                  } else if (cb.buttonUrl?.startsWith('http')) {
                    window.open(cb.buttonUrl, '_blank', 'noopener,noreferrer');
                  } else if (cb.buttonUrl) {
                    window.history.pushState(null, '', cb.buttonUrl);
                    window.dispatchEvent(new PopStateEvent('popstate'));
                  }
                }}
                style={{
                  padding: '8px 14px',
                  borderRadius: '10px',
                  border: 'none',
                  backgroundColor: 'var(--brand-gold, #F5C518)',
                  color: '#0E0E12',
                  fontSize: '12px',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                {cb.buttonLabel}
              </button>
            )}
          </div>
        ))}

        {/* Synopsis & About Summary */}
        {isSectionVisible('synopsis') && (
        <div style={{ order: getSectionOrder('synopsis', 5), marginBottom: '32px' }}>
          {getBlock('synopsis')?.heading && (
            <h3 style={{ fontSize: '13px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase', margin: '0 0 8px' }}>
              {getBlock('synopsis')?.heading}
            </h3>
          )}
          <p
            style={{
              fontSize: 'clamp(14.5px, 2vw, 16px)',
              color: 'rgba(255, 255, 255, 0.88)',
              lineHeight: 1.65,
              maxWidth: '840px',
              margin: 0
            }}
          >
            {currentItem.description || currentItem.about}
          </p>
        </div>
        )}

        {/* TASK 4 & 5: THREE-TAB SECTION: [EPISODES] | [MORE LIKE THIS] | [MORE DETAILS] */}
        {showAnyTab && (() => {
          const resolvedTab: TabType =
            activeTab === 'episodes' && !showEpisodesTab
              ? showRecsTab
                ? 'more-like-this'
                : 'more-details'
              : activeTab === 'more-like-this' && !showRecsTab
              ? showEpisodesTab
                ? 'episodes'
                : 'more-details'
              : activeTab === 'more-details' && !showCastTab
              ? showEpisodesTab
                ? 'episodes'
                : 'more-like-this'
              : activeTab;
          return (
        <div style={{ order: tabsOrder, marginTop: '8px' }}>
          {/* Tab Bar Selector */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '24px',
              borderBottom: '2px solid rgba(255, 255, 255, 0.1)',
              marginBottom: '28px',
              overflowX: 'auto',
              scrollbarWidth: 'none',
              msOverflowStyle: 'none'
            }}
            className="no-scrollbar scrollbar-none"
          >
            {/* Tab 1: Episodes (visible for series) */}
            {showEpisodesTab && (
              <button
                type="button"
                onClick={() => setActiveTab('episodes')}
                style={{
                  position: 'relative',
                  padding: '12px 4px 16px',
                  background: 'none',
                  border: 'none',
                  fontSize: '17px',
                  fontWeight: 800,
                  color: resolvedTab === 'episodes' ? '#FFFFFF' : '#9CA3AF',
                  cursor: 'pointer',
                  letterSpacing: '0.01em',
                  transition: 'color 0.2s ease',
                  whiteSpace: 'nowrap'
                }}
              >
                <span>{episodesBlock?.heading || 'Episodes'}</span>
                {resolvedTab === 'episodes' && (
                  <div
                    style={{
                      position: 'absolute',
                      bottom: '-2px',
                      left: 0,
                      right: 0,
                      height: '3px',
                      backgroundColor: 'var(--brand-gold, #F5C518)',
                      borderRadius: '3px 3px 0 0'
                    }}
                  />
                )}
              </button>
            )}

            {/* Tab 2: More Like This */}
            {showRecsTab && (
            <button
              type="button"
              onClick={() => setActiveTab('more-like-this')}
              style={{
                position: 'relative',
                padding: '12px 4px 16px',
                background: 'none',
                border: 'none',
                fontSize: '17px',
                fontWeight: 800,
                color: resolvedTab === 'more-like-this' ? '#FFFFFF' : '#9CA3AF',
                cursor: 'pointer',
                letterSpacing: '0.01em',
                transition: 'color 0.2s ease',
                whiteSpace: 'nowrap'
              }}
            >
              <span>{recsBlock?.heading || 'More Like This'}</span>
              {resolvedTab === 'more-like-this' && (
                <div
                  style={{
                    position: 'absolute',
                    bottom: '-2px',
                    left: 0,
                    right: 0,
                    height: '3px',
                    backgroundColor: 'var(--brand-gold, #F5C518)',
                    borderRadius: '3px 3px 0 0'
                  }}
                />
              )}
            </button>
            )}

            {/* Tab 3: More Details */}
            {showCastTab && (
            <button
              type="button"
              onClick={() => setActiveTab('more-details')}
              style={{
                position: 'relative',
                padding: '12px 4px 16px',
                background: 'none',
                border: 'none',
                fontSize: '17px',
                fontWeight: 800,
                color: resolvedTab === 'more-details' ? '#FFFFFF' : '#9CA3AF',
                cursor: 'pointer',
                letterSpacing: '0.01em',
                transition: 'color 0.2s ease',
                whiteSpace: 'nowrap'
              }}
            >
              <span>{castBlock?.heading || 'More Details'}</span>
              {resolvedTab === 'more-details' && (
                <div
                  style={{
                    position: 'absolute',
                    bottom: '-2px',
                    left: 0,
                    right: 0,
                    height: '3px',
                    backgroundColor: 'var(--brand-gold, #F5C518)',
                    borderRadius: '3px 3px 0 0'
                  }}
                />
              )}
            </button>
            )}
          </div>

          {/* TAB 1: EPISODES LISTING */}
          {resolvedTab === 'episodes' && showEpisodesTab && (
            <div>
              {/* Season Selection and Header */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '14px',
                  marginBottom: '20px'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '12px' }}>
                  <h2 style={{ fontSize: '20px', fontWeight: 800, color: '#FFFFFF', margin: 0 }}>
                    {activeSeason?.title || `Season ${activeSeason?.seasonNumber || 1}`}
                  </h2>
                  <span style={{ fontSize: '13px', color: 'var(--text-secondary, #9CA3AF)', fontWeight: 600 }}>
                    {loadingDetails && episodes.length === 0
                      ? 'Loading episodes…'
                      : `${episodes.length} ${episodes.length === 1 ? 'Episode' : 'Episodes'}`}
                  </span>
                </div>

                {/* Season Pills Selector */}
                {seasons.length > 1 && (
                  <div
                    className="no-scrollbar scrollbar-none"
                    style={{
                      display: 'flex',
                      gap: '8px',
                      overflowX: 'auto',
                      flexWrap: 'nowrap',
                      WebkitOverflowScrolling: 'touch',
                      scrollbarWidth: 'none',
                      msOverflowStyle: 'none',
                      maxWidth: '100%',
                    }}
                  >
                    {seasons.map(s => {
                      const isSelected = selectedSeasonNumber === s.seasonNumber;
                      return (
                        <button
                          key={s.seasonNumber}
                          type="button"
                          onClick={() => {
                            setSelectedSeasonNumber(s.seasonNumber);
                            onSeasonChange?.(s.seasonNumber);
                          }}
                          style={{
                            padding: '7px 18px',
                            borderRadius: 'var(--radius-pill, 9999px)',
                            fontSize: '13px',
                            fontWeight: 700,
                            backgroundColor: isSelected ? 'var(--brand-gold, #F5C518)' : 'rgba(255, 255, 255, 0.08)',
                            color: isSelected ? '#0E0E12' : '#FFFFFF',
                            border: isSelected ? '1px solid var(--brand-gold, #F5C518)' : '1px solid rgba(255, 255, 255, 0.12)',
                            cursor: 'pointer',
                            transition: 'all 0.2s ease'
                          }}
                        >
                          {s.title || `Season ${s.seasonNumber}`}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Episode Cards List */}
              {loadingDetails && episodes.length === 0 ? (
                <div
                  style={{
                    padding: '36px 20px',
                    borderRadius: '16px',
                    backgroundColor: 'rgba(22, 22, 34, 0.4)',
                    border: '1px solid rgba(255, 255, 255, 0.08)',
                    textAlign: 'center',
                    color: 'var(--text-secondary, #9CA3AF)',
                    fontSize: '14px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '10px'
                  }}
                >
                  <Loader2 size={18} className="animate-spin" style={{ color: 'var(--brand-gold, #F5C518)' }} />
                  <span>Loading episodes from catalog…</span>
                </div>
              ) : episodes.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  {episodes.map(ep => (
                    <EpisodeCard
                      key={ep.id}
                      episode={ep}
                      seriesPosterUrl={currentItem.posterUrl}
                      isCurrent={activeEpisode?.id === ep.id}
                      isFreeEpisode={Boolean(isSeries && !isFreeItem && isEpUnlockedFree(ep))}
                      progress={getProgress(currentItem.id, ep.id)}
                      onPlay={handlePlayEpisode}
                    />
                  ))}
                </div>
              ) : (
                <div
                  style={{
                    padding: '36px 20px',
                    borderRadius: '16px',
                    backgroundColor: 'rgba(22, 22, 34, 0.4)',
                    border: '1px dashed rgba(255, 255, 255, 0.12)',
                    textAlign: 'center',
                    color: 'var(--text-secondary, #9CA3AF)',
                    fontSize: '14px'
                  }}
                >
                  No episodes available in this season yet.
                </div>
              )}
            </div>
          )}

          {/* TAB 2: MORE LIKE THIS (Compact Posters on Mobile) */}
          {resolvedTab === 'more-like-this' && showRecsTab && (
            <div>
              <div className="details-more-like-this-grid">
                {relatedTitles.map(rec => (
                  <div
                    key={rec.id}
                    onClick={() => onSelectItem(rec)}
                    className="details-more-card"
                  >
                    <div className="details-more-poster-wrap">
                      <img
                        src={rec.posterUrl || rec.backdropUrl}
                        alt={rec.title}
                        loading="lazy"
                        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                      />
                      <div
                        style={{
                          position: 'absolute',
                          top: '6px',
                          right: '6px',
                          padding: '1px 5px',
                          borderRadius: '4px',
                          backgroundColor: 'rgba(10, 10, 15, 0.85)',
                          fontSize: '10px',
                          fontWeight: 800,
                          color: 'var(--brand-gold, #F5C518)'
                        }}
                      >
                        ★ {rec.rating.toFixed(1)}
                      </div>
                    </div>
                    <div className="details-more-info">
                      <h4 className="details-more-title" title={rec.title}>
                        {rec.title}
                      </h4>
                      <div className="details-more-meta">
                        <span style={{ color: '#10B981', fontWeight: 700 }}>
                          {Math.round(Math.min(99, Math.max(85, rec.rating * 10)))}%
                        </span>
                        <span>•</span>
                        <span>{rec.releaseYear}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 3: MORE DETAILS (Complete Metadata & TMDB Extended Specs) */}
          {resolvedTab === 'more-details' && showCastTab && (() => {
            const ext = currentItem.extendedDetails;
            const mergedGenres = Array.from(
              new Set([...(currentItem.genres || []), ...(ext?.genres || [])].filter(Boolean))
            );
            const totalEpCount = isSeries
              ? seasons.reduce((acc, s) => acc + (s.episodes?.length || 0), 0) || ext?.episodeCount || 0
              : 0;
            const totalSeasonCount = isSeries
              ? Math.max(seasons.length, currentItem.seasonsCount || 0, ext?.seasonCount || 0)
              : 0;
            const formatDisplay = isSeries
              ? `${totalSeasonCount || 1} Season${(totalSeasonCount || 1) > 1 ? 's' : ''}${totalEpCount > 0 ? ` • ${totalEpCount} Episodes` : ''}`
              : (currentItem.runtime || (ext?.runtimeMinutes ? `${Math.floor(ext.runtimeMinutes / 60)}h ${ext.runtimeMinutes % 60}m` : 'Feature Film'));
            const writersDisplay =
              (ext?.writers && ext.writers.length > 0 ? ext.writers.join(', ') : null) ||
              (currentItem as any).writer ||
              (currentItem as any).writers ||
              currentItem.director ||
              'Screenplay Team';
            const studiosDisplay =
              ext?.studios && ext.studios.length > 0 ? ext.studios.join(' • ') : 'FlopShow Library';
            const countriesDisplay =
              ext?.countries && ext.countries.length > 0 ? ext.countries.join(', ') : (currentItem.language === 'Hindi' || ['Tamil', 'Telugu', 'Malayalam', 'Kannada'].includes(currentItem.language) ? 'India' : 'International');
            const maturityBadge =
              currentItem.ageRating ||
              ext?.certification ||
              (currentItem.rating >= 8.5 ? 'U/A 16+' : 'U/A 13+');

            return (
              <div
                style={{
                  backgroundColor: 'rgba(22, 22, 34, 0.45)',
                  border: '1px solid rgba(255, 255, 255, 0.08)',
                  borderRadius: '16px',
                  padding: '24px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '24px'
                }}
              >
                {/* Full Synopsis & Tagline */}
                <div>
                  {currentItem.tagline && (
                    <p style={{ fontSize: '13.5px', fontWeight: 700, fontStyle: 'italic', color: 'var(--brand-gold, #F5C518)', margin: '0 0 6px' }}>
                      &ldquo;{currentItem.tagline}&rdquo;
                    </p>
                  )}
                  <h4 style={{ fontSize: '12px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase', letterSpacing: '0.08em', margin: '0 0 8px' }}>
                    Synopsis
                  </h4>
                  <p style={{ fontSize: '14.5px', color: '#E5E7EB', margin: 0, lineHeight: 1.65 }}>
                    {currentItem.about || currentItem.description || 'Complete story details unavailable.'}
                  </p>
                </div>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
                    gap: '28px',
                    borderTop: '1px solid rgba(255, 255, 255, 0.08)',
                    paddingTop: '20px'
                  }}
                >
                  {/* Left Column: Creators, Writers, Cast, Genres */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
                    <div>
                      <h4 style={{ fontSize: '11.5px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase', letterSpacing: '0.08em', margin: '0 0 5px' }}>
                        {isSeries ? 'Creator(s) & Director(s)' : 'Director(s)'}
                      </h4>
                      <p style={{ fontSize: '15px', color: '#FFFFFF', fontWeight: 600, margin: 0 }}>
                        {currentItem.director || 'Original Production'}
                      </p>
                    </div>

                    <div>
                      <h4 style={{ fontSize: '11.5px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase', letterSpacing: '0.08em', margin: '0 0 5px' }}>
                        Writer(s)
                      </h4>
                      <p style={{ fontSize: '14.5px', color: '#FFFFFF', fontWeight: 600, margin: 0 }}>
                        {writersDisplay}
                      </p>
                    </div>

                    <div>
                      <h4 style={{ fontSize: '11.5px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase', letterSpacing: '0.08em', margin: '0 0 8px' }}>
                        Full Cast
                      </h4>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                        {ext?.castDetailed && ext.castDetailed.length > 0 ? (
                          ext.castDetailed.map(member => (
                            <span
                              key={member.name}
                              style={{
                                padding: '5px 11px',
                                borderRadius: '6px',
                                backgroundColor: 'rgba(255, 255, 255, 0.06)',
                                border: '1px solid rgba(255, 255, 255, 0.1)',
                                fontSize: '12.5px',
                                color: '#FFFFFF',
                                fontWeight: 600
                              }}
                            >
                              {member.name}
                              {member.character ? <span style={{ color: '#9CA3AF', fontWeight: 400 }}> as {member.character}</span> : null}
                            </span>
                          ))
                        ) : currentItem.cast && currentItem.cast.length > 0 ? (
                          currentItem.cast.map(actor => (
                            <span
                              key={actor}
                              style={{
                                padding: '5px 12px',
                                borderRadius: '6px',
                                backgroundColor: 'rgba(255, 255, 255, 0.06)',
                                border: '1px solid rgba(255, 255, 255, 0.1)',
                                fontSize: '13px',
                                color: '#FFFFFF',
                                fontWeight: 600
                              }}
                            >
                              {actor}
                            </span>
                          ))
                        ) : (
                          <span style={{ fontSize: '14px', color: '#D1D5DB' }}>Ensemble Cast</span>
                        )}
                      </div>
                    </div>

                    <div>
                      <h4 style={{ fontSize: '11.5px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase', letterSpacing: '0.08em', margin: '0 0 8px' }}>
                        Categorized Genres
                      </h4>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                        {(mergedGenres.length > 0 ? mergedGenres : ['Drama']).map(genre => (
                          <span
                            key={genre}
                            style={{
                              padding: '4px 10px',
                              borderRadius: '4px',
                              backgroundColor: 'rgba(245, 197, 24, 0.12)',
                              border: '1px solid rgba(245, 197, 24, 0.3)',
                              color: 'var(--brand-gold, #F5C518)',
                              fontSize: '12px',
                              fontWeight: 700
                            }}
                          >
                            {genre}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Right Column: Release, Format, Studios, Country, Rating, Audio & Subtitles */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
                      <div>
                        <h4 style={{ fontSize: '11.5px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase', letterSpacing: '0.08em', margin: '0 0 4px' }}>
                          Release Date
                        </h4>
                        <p style={{ fontSize: '14px', color: '#FFFFFF', fontWeight: 700, margin: 0 }}>
                          {ext?.releaseDate || String(currentItem.releaseYear)}
                        </p>
                      </div>
                      <div>
                        <h4 style={{ fontSize: '11.5px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase', letterSpacing: '0.08em', margin: '0 0 4px' }}>
                          {isSeries ? 'Seasons & Episodes' : 'Runtime'}
                        </h4>
                        <p style={{ fontSize: '14px', color: '#FFFFFF', fontWeight: 700, margin: 0 }}>
                          {formatDisplay}
                        </p>
                      </div>
                      <div>
                        <h4 style={{ fontSize: '11.5px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase', letterSpacing: '0.08em', margin: '0 0 4px' }}>
                          IMDb / TMDB Rating
                        </h4>
                        <p style={{ fontSize: '14px', color: '#F5C518', fontWeight: 800, margin: 0 }}>
                          ★ {currentItem.rating.toFixed(1)} / 10
                          {ext?.voteCount ? <span style={{ color: '#9CA3AF', fontWeight: 500, fontSize: '12px' }}> ({ext.voteCount.toLocaleString()} votes)</span> : null}
                        </p>
                      </div>
                      <div>
                        <h4 style={{ fontSize: '11.5px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase', letterSpacing: '0.08em', margin: '0 0 4px' }}>
                          Country & Language
                        </h4>
                        <p style={{ fontSize: '14px', color: '#FFFFFF', fontWeight: 600, margin: 0 }}>
                          {countriesDisplay} • {currentItem.language || 'Hindi'}
                        </p>
                      </div>
                    </div>

                    <div>
                      <h4 style={{ fontSize: '11.5px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase', letterSpacing: '0.08em', margin: '0 0 5px' }}>
                        {isSeries ? 'Networks & Studios' : 'Production Studios'}
                      </h4>
                      <p style={{ fontSize: '14px', color: '#E5E7EB', fontWeight: 600, margin: 0 }}>
                        {studiosDisplay}
                      </p>
                    </div>

                    <div>
                      <h4 style={{ fontSize: '11.5px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase', letterSpacing: '0.08em', margin: '0 0 6px' }}>
                        This {isSeries ? 'Series' : 'Movie'} Is:
                      </h4>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                        {toneTags.map(tag => (
                          <span
                            key={tag}
                            style={{
                              padding: '5px 12px',
                              borderRadius: '9999px',
                              backgroundColor: 'rgba(56, 189, 248, 0.12)',
                              border: '1px solid rgba(56, 189, 248, 0.3)',
                              color: '#38BDF8',
                              fontSize: '12.5px',
                              fontWeight: 700
                            }}
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div>
                      <h4 style={{ fontSize: '11.5px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase', letterSpacing: '0.08em', margin: '0 0 6px' }}>
                        Maturity Rating & Content Descriptors
                      </h4>
                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
                        <span
                          style={{
                            padding: '3px 8px',
                            borderRadius: '4px',
                            backgroundColor: 'rgba(255, 255, 255, 0.12)',
                            border: '1px solid rgba(255, 255, 255, 0.25)',
                            color: '#FFFFFF',
                            fontSize: '12px',
                            fontWeight: 800,
                            flexShrink: 0
                          }}
                        >
                          {maturityBadge}
                        </span>
                        <p style={{ fontSize: '13px', color: '#D1D5DB', margin: 0, lineHeight: 1.5 }}>
                          Suitable for {maturityBadge}. {currentItem.language || 'Original'} audio ({availableLanguages.slice(0, 5).join(', ')}) with English &amp; Hindi subtitles.
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}
        </div>
          );
        })()}
          </div>
        );
      })()}

      <style>{`
        @media (max-width: 640px) {
          .details-actions-row {
            width: 100% !important;
            gap: 10px !important;
          }
          .details-actions-row .btn {
            flex: 1 1 auto !important;
            min-width: 0 !important;
            padding: 12px 14px !important;
            font-size: 13.5px !important;
          }
        }
      `}</style>
    </div>
  );
};
