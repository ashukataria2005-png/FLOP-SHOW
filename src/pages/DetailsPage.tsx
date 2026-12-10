import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { ContentItem, Episode } from '../types/content';
import { useApp } from '../context/AppContext';
import { EpisodeCard } from '../components/cards/EpisodeCard';
import { api } from '../services/api';
import {
  DEFAULT_ACCENT_HEX,
  buildProviderChain,
  sendVidnestCommand,
} from '../../lib/sources/providers';
import { recordTtffMeasurement } from '../utils/ttff';
import {
  ArrowLeft,
  Play,
  Plus,
  Check,
  Star,
  Video,
  Clock,
  Zap,
  Download,
  Loader2,
  Volume2,
  Maximize2,
  Server,
  AlertCircle,
  RotateCcw
} from 'lucide-react';

interface DetailsPageProps {
  item: ContentItem;
  onBack: () => void;
  onSelectItem: (item: ContentItem) => void;
  initialSeasonNumber?: number;
  onSeasonChange?: (seasonNumber: number) => void;
}

type TabType = 'episodes' | 'more-like-this' | 'more-details';

export const DetailsPage: React.FC<DetailsPageProps> = ({
  item,
  onBack,
  onSelectItem,
  initialSeasonNumber,
  onSeasonChange,
}) => {
  const {
    isOwned,
    openPlanSelector,
    startPlaying,
    playTrailer,
    inMyList,
    toggleMyList,
    activeEpisode,
    catalog,
    getProgress,
    hasActiveSubscription,
    hasActiveWatchPass,
    entitlementLoading,
    plansEnabled,
    openWatchPassModal,
    isAuthenticated,
    showToast,
    theme
  } = useApp();

  const [details, setDetails] = useState<ContentItem>(item);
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

  // Inline prefetch + reveal state (stays inside .details-hero-container; never position:fixed)
  const heroBoxRef = useRef<HTMLDivElement | null>(null);
  const inlineIframeRef = useRef<HTMLIFrameElement | null>(null);
  const iframeLoadedRef = useRef<boolean>(false);
  const iframeErroredRef = useRef<boolean>(false);
  const ttffRecordedRef = useRef<boolean>(false);
  const playStartPerfRef = useRef<number | null>(null);

  const [isInlineRevealed, setIsInlineRevealed] = useState<boolean>(false);
  const [inlineEpisode, setInlineEpisode] = useState<Episode | undefined>(undefined);
  const [inlineEmbedUrl, setInlineEmbedUrl] = useState<string>('');
  const [providerIndex, setProviderIndex] = useState<number>(0);
  const [allProvidersFailed, setAllProvidersFailed] = useState<boolean>(false);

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
    api.content.getDetails(item.id)
      .then(full => {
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
      .catch(() => {});

    // Check user pass status for this specific item without flashing Subscribe button
    if (isAuthenticated) {
      setPassStatusLoading(true);
      api.watchPasses.getContentStatus(item.id)
        .then(res => {
          if (res) {
            setPassStatus({
              hasActivePass: Boolean(res.hasActivePass),
              activePass: res.activePass || null,
              pendingPass: res.pendingPass || null,
              isExpired: Boolean(res.isExpired)
            });
          }
        })
        .catch(() => {})
        .finally(() => {
          setPassStatusLoading(false);
        });
    } else {
      setPassStatusLoading(false);
    }
  }, [item.id, isAuthenticated]);

  const currentItem = details || item;
  const isSeries = currentItem.type === 'series';
  const seasons = currentItem.seasons || [];
  const activeSeason = seasons.find(s => s.seasonNumber === selectedSeasonNumber) || seasons[0];
  const episodes = activeSeason?.episodes || [];
  const owned = isOwned(currentItem.id);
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

  // Related titles (More Like This) in same genre or category
  const relatedTitles = useMemo(() => {
    return (catalog || []).filter(
      c => c.id !== currentItem.id && c.genres.some(g => currentItem.genres.includes(g))
    ).slice(0, 12);
  }, [catalog, currentItem]);

  const isFreeItem = Boolean(currentItem.isFree || currentItem.price === 0);
  const hasPass = Boolean(passStatus.hasActivePass || hasActiveWatchPass);
  // Any active subscription (Monthly / 3-Months / Yearly / Weekly) OR active Watch Pass OR ownership OR plansEnabled=false grants watch access
  const canWatch = !plansEnabled || isFreeItem || owned || hasPass || hasActiveSubscription;
  const checkingAccess = Boolean(isAuthenticated && !canWatch && (entitlementLoading || passStatusLoading));

  const resolvedTmdbId = useMemo(() => {
    const raw = currentItem.tmdbId || currentItem.tmdb_id;
    if (raw && /^\d+$/.test(String(raw).trim())) return String(raw).trim();
    if (/^\d+$/.test(String(currentItem.id).trim())) return String(currentItem.id).trim();
    return '';
  }, [currentItem.tmdbId, currentItem.tmdb_id, currentItem.id]);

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

  const activeProviderChain = useMemo(() => {
    if (!resolvedTmdbId) return [];
    const mediaType: 'movie' | 'tv' = currentItem.type === 'series' ? 'tv' : 'movie';
    const ep = inlineEpisode || defaultSeriesEpisode;
    const saved = getProgress(currentItem.id, ep?.id);
    const resumeSec =
      saved && !saved.completed && (saved.percent || 0) < 90 ? saved.currentTime || 0 : 0;
    return buildProviderChain(
      resolvedTmdbId,
      mediaType,
      ep?.seasonNumber || 1,
      ep?.episodeNumber || 1,
      { themeHex: accentHex, startAt: resumeSec }
    );
  }, [resolvedTmdbId, currentItem.type, currentItem.id, inlineEpisode, defaultSeriesEpisode, accentHex, getProgress]);

  const activeProvider = activeProviderChain[providerIndex] || activeProviderChain[0];
  const prefetchUrl = activeProviderChain[0]?.url || '';
  const finalResolvedIframeSrc = inlineEmbedUrl || prefetchUrl || '';

  useEffect(() => {
    const routeParam =
      typeof window !== 'undefined' ? window.location.pathname : currentItem.id;
    const dbMatchLabel = currentItem?.id ? `matched(${currentItem.id})` : 'none';
    const rawTmdb = currentItem.tmdbId || currentItem.tmdb_id || 'NULL';
    const mediaTypeLabel = currentItem.type === 'series' ? 'tv' : 'movie';
    console.log(`[id-trace] route param: ${routeParam}`);
    console.log(`[id-trace] DB lookup: ${dbMatchLabel}`);
    console.log(`[id-trace] content.id: ${currentItem.id}`);
    console.log(`[id-trace] content.tmdb_id: ${rawTmdb}`);
    console.log(`[id-trace] content.media_type: ${mediaTypeLabel}`);
    console.log(`[id-trace] final iframe src: ${finalResolvedIframeSrc}`);
  }, [currentItem.id, currentItem.tmdbId, currentItem.tmdb_id, currentItem.type, finalResolvedIframeSrc]);

  const advanceToNextProvider = useCallback(() => {
    const nextIdx = providerIndex + 1;
    if (nextIdx < activeProviderChain.length) {
      const nextProvider = activeProviderChain[nextIdx];
      console.warn(
        `[id-trace] advancing provider (${providerIndex} -> ${nextIdx}: ${nextProvider.provider})`
      );
      setProviderIndex(nextIdx);
      setInlineEmbedUrl(nextProvider.url);
      iframeLoadedRef.current = false;
      iframeErroredRef.current = false;
      if (inlineIframeRef.current) {
        inlineIframeRef.current.src = nextProvider.url;
      }
    } else {
      setAllProvidersFailed(true);
    }
  }, [providerIndex, activeProviderChain]);

  // Reset inline player state when navigating to a different title
  useEffect(() => {
    setIsInlineRevealed(false);
    setInlineEpisode(undefined);
    setInlineEmbedUrl('');
    setProviderIndex(0);
    setAllProvidersFailed(false);
    iframeLoadedRef.current = false;
    iframeErroredRef.current = false;
    ttffRecordedRef.current = false;
    playStartPerfRef.current = null;
  }, [item.id]);

  const emitInlineTtff = useCallback(
    (modeLabel: string) => {
      if (ttffRecordedRef.current || playStartPerfRef.current === null) return;
      ttffRecordedRef.current = true;
      const elapsed = Math.max(1, Math.round(performance.now() - playStartPerfRef.current));
      recordTtffMeasurement({
        tmdbId: resolvedTmdbId || currentItem.id,
        title: currentItem.title,
        ms: elapsed,
        mode: modeLabel,
      });
    },
    [resolvedTmdbId, currentItem.id, currentItem.title]
  );

  // Silent 15s auto-advance through the 5 providers (vidprime -> vidnest -> vixsrc -> vidfast -> vidlink)
  useEffect(() => {
    if (!isInlineRevealed || allProvidersFailed || activeProviderChain.length === 0) {
      return;
    }
    if (iframeLoadedRef.current && !iframeErroredRef.current) {
      return;
    }
    const timer = window.setTimeout(() => {
      if (iframeLoadedRef.current && !iframeErroredRef.current) return;
      const nextIdx = providerIndex + 1;
      if (nextIdx < activeProviderChain.length) {
        const nextProvider = activeProviderChain[nextIdx];
        iframeLoadedRef.current = false;
        iframeErroredRef.current = false;
        setProviderIndex(nextIdx);
        setInlineEmbedUrl(nextProvider.url);
        if (inlineIframeRef.current) {
          inlineIframeRef.current.src = nextProvider.url;
        }
      } else {
        setAllProvidersFailed(true);
      }
    }, 15000);
    return () => window.clearTimeout(timer);
  }, [isInlineRevealed, providerIndex, allProvidersFailed, activeProviderChain]);

  const revealInlineEmbed = (episode?: Episode, resetIndex = false) => {
    if (!resolvedTmdbId || !/^\d+$/.test(resolvedTmdbId)) {
      console.warn(`[id-trace] guard blocked playback: non-numeric resolvedTmdbId="${resolvedTmdbId}"`);
      return false;
    }
    const mediaType: 'movie' | 'tv' = currentItem.type === 'series' ? 'tv' : 'movie';
    const targetEp = episode || defaultSeriesEpisode;
    const saved = getProgress(currentItem.id, targetEp?.id);
    const resumeSec =
      saved && !saved.completed && (saved.percent || 0) < 90 ? saved.currentTime || 0 : 0;
    const chain = buildProviderChain(
      resolvedTmdbId,
      mediaType,
      targetEp?.seasonNumber || 1,
      targetEp?.episodeNumber || 1,
      { themeHex: accentHex, startAt: resumeSec }
    );
    const startIdx = resetIndex ? 0 : providerIndex;
    let chosenIdx = startIdx;
    let chosen = chain[chosenIdx] || chain[0];
    while (chosen) {
      const urlMismatch =
        (mediaType === 'movie' && chosen.url.includes('/tv/')) ||
        (mediaType === 'tv' && chosen.url.includes('/movie/'));
      if (!urlMismatch && chosen.url) break;
      console.warn(`[id-trace] guard skipping mismatched provider ${chosen.provider}: ${chosen.url}`);
      chosenIdx += 1;
      chosen = chain[chosenIdx];
    }
    if (!chosen) return false;

    playStartPerfRef.current = typeof performance !== 'undefined' ? performance.now() : 0;
    ttffRecordedRef.current = false;
    setAllProvidersFailed(false);
    if (resetIndex || chosenIdx !== providerIndex) setProviderIndex(chosenIdx);
    setInlineEpisode(targetEp);
    setInlineEmbedUrl(chosen.url);
    setIsInlineRevealed(true);

    const el = inlineIframeRef.current;
    if (el) {
      const currentAttrSrc = el.getAttribute('src') || '';
      if (!currentAttrSrc || iframeErroredRef.current || currentAttrSrc !== chosen.url) {
        iframeLoadedRef.current = false;
        iframeErroredRef.current = false;
        el.src = chosen.url;
      } else if (iframeLoadedRef.current) {
        emitInlineTtff(`${chosen.provider}-prefetched`);
        if (chosen.provider === 'vidnest') {
          sendVidnestCommand(el, 'play');
        }
      }
    }

    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    return true;
  };

  const handlePrimaryAction = async () => {
    if (launchingPlay || checkingAccess) return;
    if (canWatch) {
      const targetEp = currentItem.type === 'series' ? defaultSeriesEpisode : undefined;
      const directUrl = (targetEp?.videoUrl || currentItem.videoUrl || '').trim();
      const hasDirect =
        Boolean(directUrl) &&
        directUrl !== currentItem.trailerUrl &&
        /\.(m3u8|mp4|webm|mkv)(\?|$)/i.test(directUrl);

      if (!hasDirect && revealInlineEmbed(targetEp)) {
        return;
      }

      setLaunchingPlay(true);
      try {
        if (currentItem.type === 'series' && targetEp) {
          await startPlaying(currentItem, targetEp);
        } else {
          await startPlaying(currentItem);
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
    if (canWatch) {
      const directUrl = (episode.videoUrl || '').trim();
      const hasDirect =
        Boolean(directUrl) && /\.(m3u8|mp4|webm|mkv)(\?|$)/i.test(directUrl);

      if (!hasDirect && revealInlineEmbed(episode)) {
        return;
      }

      setLaunchingPlay(true);
      try {
        await startPlaying(currentItem, episode);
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
      {/* Floating Back Navigation Button on top left */}
      <div
        style={{
          position: 'absolute',
          top: '16px',
          left: '20px',
          zIndex: 30
        }}
      >
        <button
          onClick={onBack}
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
            transition: 'all 0.2s ease',
            boxShadow: '0 4px 16px rgba(0, 0, 0, 0.6)'
          }}
          onMouseEnter={e => (e.currentTarget.style.backgroundColor = 'rgba(245, 197, 24, 0.25)')}
          onMouseLeave={e => (e.currentTarget.style.backgroundColor = 'rgba(10, 10, 15, 0.75)')}
        >
          <ArrowLeft size={16} />
          <span>Back to browse</span>
        </button>
      </div>

      {/* TASK 2: CLEAN DETAILS HERO / INLINE PREFETCH PLAYER BOX */}
      <div
        ref={heroBoxRef}
        className="details-hero-container"
        style={{
          position: 'relative',
          width: '100%',
          height: 'clamp(280px, 42vw, 500px)',
          overflow: 'hidden',
          backgroundColor: '#0A0A10'
        }}
      >
        {/* Permanent inline prefetch iframe sized strictly to the hero box (sandbox blocks popups/ads) */}
        {(inlineEmbedUrl || prefetchUrl) && (
          <iframe
            key="vidsrc-inline-frame"
            ref={inlineIframeRef}
            src={inlineEmbedUrl || prefetchUrl}
            title={currentItem.title}
            sandbox="allow-scripts allow-same-origin allow-presentation allow-forms"
            allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
            allowFullScreen
            referrerPolicy="origin"
            loading="eager"
            onLoad={() => {
              iframeLoadedRef.current = true;
              iframeErroredRef.current = false;
              const pName = activeProvider?.provider || 'vidprime';
              emitInlineTtff(pName);
              if (pName === 'vidnest') {
                sendVidnestCommand(inlineIframeRef.current, 'play');
              }
            }}
            onError={() => {
              iframeErroredRef.current = true;
              advanceToNextProvider();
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

        {/* Quick manual server switcher pill when player is revealed */}
        {isInlineRevealed && !allProvidersFailed && activeProviderChain.length > 1 && (
          <button
            type="button"
            data-testid="switch-server-btn"
            onClick={() => {
              const nextIdx = (providerIndex + 1) % activeProviderChain.length;
              const nextProvider = activeProviderChain[nextIdx];
              if (!nextProvider) return;
              setProviderIndex(nextIdx);
              setInlineEmbedUrl(nextProvider.url);
              iframeLoadedRef.current = false;
              iframeErroredRef.current = false;
              if (inlineIframeRef.current) {
                inlineIframeRef.current.src = nextProvider.url;
              }
              showToast(`Switched server to ${nextProvider.label}`, 'info');
            }}
            style={{
              position: 'absolute',
              top: 12,
              right: 12,
              zIndex: 5,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 12px',
              borderRadius: '9999px',
              backgroundColor: 'rgba(10, 10, 15, 0.78)',
              border: '1px solid rgba(255, 255, 255, 0.18)',
              color: '#FFFFFF',
              fontSize: '12px',
              fontWeight: 700,
              cursor: 'pointer',
              backdropFilter: 'blur(8px)',
            }}
          >
            <Server size={13} />
            <span>{activeProvider?.label || 'server'} • Switch</span>
          </button>
        )}

        {/* Retry panel if all 5 providers fail */}
        {isInlineRevealed && allProvidersFailed && (
          <div
            data-testid="retry-panel"
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 6,
              backgroundColor: 'rgba(10, 10, 16, 0.94)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '12px',
              padding: '20px',
              textAlign: 'center',
            }}
          >
            <AlertCircle size={36} color="#EF4444" />
            <div style={{ fontSize: '16px', fontWeight: 700, color: '#FFFFFF' }}>
              All 5 playback servers timed out
            </div>
            <div style={{ fontSize: '12px', color: '#9CA3AF', fontFamily: 'monospace' }}>
              TMDB ID: {resolvedTmdbId || currentItem.id}
            </div>
            <button
              type="button"
              onClick={() => revealInlineEmbed(inlineEpisode, true)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '10px 20px',
                borderRadius: '8px',
                backgroundColor: 'var(--brand-gold, #F5A623)',
                color: '#07070A',
                fontWeight: 700,
                fontSize: '13px',
                cursor: 'pointer',
              }}
            >
              <RotateCcw size={14} />
              <span>Retry Playback</span>
            </button>
          </div>
        )}

        {/* Poster overlay removed from DOM entirely once revealed */}
        {!isInlineRevealed && (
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

            {/* Clean bottom gradient vignette fading into body background black */}
            <div
              style={{
                position: 'absolute',
                inset: 0,
                background: 'linear-gradient(to top, #07070A 0%, rgba(7, 7, 10, 0.5) 35%, transparent 70%)',
                pointerEvents: 'none',
              }}
            />
          </div>
        )}

        {/* Revealed player top-right controls (single collapsed vidsrc pill + fullscreen) */}
        {isInlineRevealed && (
          <div
            style={{
              position: 'absolute',
              top: '16px',
              right: '20px',
              zIndex: 5,
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '5px 10px',
                borderRadius: '10px',
                backgroundColor: 'rgba(12, 12, 18, 0.78)',
                border: '1px solid rgba(255, 255, 255, 0.14)',
                color: '#D1D5DB',
                fontSize: '11px',
                fontWeight: 700,
              }}
            >
              <Server size={12} style={{ color: '#F5C518' }} />
              <span>{activeProvider?.label || 'vidprime'}</span>
            </span>
            <button
              type="button"
              onClick={() => {
                void heroBoxRef.current?.requestFullscreen?.().catch(() => {});
              }}
              aria-label="Fullscreen"
              style={{
                padding: '6px',
                borderRadius: '8px',
                backgroundColor: 'rgba(12, 12, 18, 0.78)',
                border: '1px solid rgba(255, 255, 255, 0.14)',
                color: '#FFFFFF',
                cursor: 'pointer',
              }}
            >
              <Maximize2 size={14} />
            </button>
          </div>
        )}
      </div>

      {/* CONTENT BODY BELOW HERO: Title, Metadata, Language Slider, Actions, Synopsis, and 3-Tab Section */}
      <div
        style={{
          maxWidth: 'var(--max-width, 1400px)',
          margin: '0 auto',
          padding: '24px 20px 60px',
          boxSizing: 'border-box'
        }}
      >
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

        {/* Action CTAs: Play / Download / Watch Pass / Trailer / My List */}
        <div
          className="details-actions-row"
          style={{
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
                ? 'Watch now'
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
                  onClick={() => openWatchPassModal(currentItem)}
                  className="btn btn-secondary btn-lg"
                  style={{
                    minWidth: '160px',
                    borderColor: 'rgba(245, 197, 24, 0.4)',
                    backgroundColor: 'rgba(245, 197, 24, 0.1)',
                    color: 'var(--brand-gold, #F5C518)'
                  }}
                >
                  <Zap size={17} />
                  <span>{passStatus.isExpired ? 'Renew Watch Pass' : 'Get Watch Pass (From ₹19)'}</span>
                </button>
              )}
            </>
          )}

          {/* Watch Trailer CTA */}
          {Boolean(currentItem.trailerUrl) && (
            <button
              onClick={() => playTrailer(currentItem)}
              className="btn btn-secondary btn-lg"
              style={{ minWidth: '150px' }}
            >
              <Video size={18} color="var(--brand-gold, #F5C518)" />
              <span>Watch Trailer</span>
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

        {/* Synopsis & About Summary */}
        <p
          style={{
            fontSize: 'clamp(14.5px, 2vw, 16px)',
            color: 'rgba(255, 255, 255, 0.88)',
            lineHeight: 1.65,
            maxWidth: '840px',
            margin: '0 0 36px'
          }}
        >
          {currentItem.description || currentItem.about}
        </p>

        {/* TASK 4 & 5: THREE-TAB SECTION: [EPISODES] | [MORE LIKE THIS] | [MORE DETAILS] */}
        <div style={{ marginTop: '20px' }}>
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
            {isSeries && (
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
                  color: activeTab === 'episodes' ? '#FFFFFF' : '#9CA3AF',
                  cursor: 'pointer',
                  letterSpacing: '0.01em',
                  transition: 'color 0.2s ease',
                  whiteSpace: 'nowrap'
                }}
              >
                <span>Episodes</span>
                {activeTab === 'episodes' && (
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
                color: activeTab === 'more-like-this' ? '#FFFFFF' : '#9CA3AF',
                cursor: 'pointer',
                letterSpacing: '0.01em',
                transition: 'color 0.2s ease',
                whiteSpace: 'nowrap'
              }}
            >
              <span>More Like This</span>
              {activeTab === 'more-like-this' && (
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

            {/* Tab 3: More Details */}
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
                color: activeTab === 'more-details' ? '#FFFFFF' : '#9CA3AF',
                cursor: 'pointer',
                letterSpacing: '0.01em',
                transition: 'color 0.2s ease',
                whiteSpace: 'nowrap'
              }}
            >
              <span>More Details</span>
              {activeTab === 'more-details' && (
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
          </div>

          {/* TAB 1: EPISODES LISTING */}
          {activeTab === 'episodes' && isSeries && (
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
                    {episodes.length} {episodes.length === 1 ? 'Episode' : 'Episodes'}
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
              {episodes.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  {episodes.map(ep => (
                    <EpisodeCard
                      key={ep.id}
                      episode={ep}
                      seriesPosterUrl={currentItem.posterUrl}
                      isCurrent={activeEpisode?.id === ep.id}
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
          {activeTab === 'more-like-this' && (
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

          {/* TAB 3: MORE DETAILS (Structured Table & Metadata Specs) */}
          {activeTab === 'more-details' && (
            <div
              style={{
                backgroundColor: 'rgba(22, 22, 34, 0.4)',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                borderRadius: '16px',
                padding: '28px',
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
                gap: '32px'
              }}
            >
              {/* Left Column: Creators, Cast, Genres */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                <div>
                  <h4 style={{ fontSize: '12px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase', letterSpacing: '0.08em', margin: '0 0 6px' }}>
                    Director(s)
                  </h4>
                  <p style={{ fontSize: '15px', color: '#FFFFFF', fontWeight: 600, margin: 0 }}>
                    {currentItem.director || 'FlopShow Direction Team'}
                  </p>
                </div>

                <div>
                  <h4 style={{ fontSize: '12px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase', letterSpacing: '0.08em', margin: '0 0 6px' }}>
                    Writer(s)
                  </h4>
                  <p style={{ fontSize: '15px', color: '#FFFFFF', fontWeight: 600, margin: 0 }}>
                    {(currentItem as any).writer || (currentItem as any).writers || currentItem.director || 'Original Screenplay'}
                  </p>
                </div>

                <div>
                  <h4 style={{ fontSize: '12px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase', letterSpacing: '0.08em', margin: '0 0 8px' }}>
                    Full Cast
                  </h4>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                    {currentItem.cast && currentItem.cast.length > 0 ? (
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
                      <span style={{ fontSize: '14px', color: '#9CA3AF' }}>Ensemble Cast</span>
                    )}
                  </div>
                </div>

                <div>
                  <h4 style={{ fontSize: '12px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase', letterSpacing: '0.08em', margin: '0 0 8px' }}>
                    Categorized Genres
                  </h4>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                    {currentItem.genres?.map(genre => (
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

              {/* Right Column: Tone Tags, Maturity Details, Audio & Subtitles */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                <div>
                  <h4 style={{ fontSize: '12px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase', letterSpacing: '0.08em', margin: '0 0 8px' }}>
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
                  <h4 style={{ fontSize: '12px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase', letterSpacing: '0.08em', margin: '0 0 6px' }}>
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
                      {currentItem.rating >= 8.5 ? 'U/A 16+' : 'U/A 13+'}
                    </span>
                    <p style={{ fontSize: '13px', color: '#D1D5DB', margin: 0, lineHeight: 1.5 }}>
                      Recommended for ages {currentItem.rating >= 8.5 ? '16' : '13'} and up. May contain graphic violence, mature language, intense psychological sequences, and substance use.
                    </p>
                  </div>
                </div>

                <div>
                  <h4 style={{ fontSize: '12px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase', letterSpacing: '0.08em', margin: '0 0 6px' }}>
                    Available Audio
                  </h4>
                  <p style={{ fontSize: '14px', color: '#FFFFFF', fontWeight: 600, margin: 0 }}>
                    {availableLanguages.join(', ')} [Original]
                  </p>
                </div>

                <div>
                  <h4 style={{ fontSize: '12px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase', letterSpacing: '0.08em', margin: '0 0 6px' }}>
                    Subtitles
                  </h4>
                  <p style={{ fontSize: '14px', color: '#FFFFFF', fontWeight: 600, margin: 0 }}>
                    English [CC], Hindi, Tamil, Telugu, Spanish
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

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
