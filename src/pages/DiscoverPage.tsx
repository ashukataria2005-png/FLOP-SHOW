import React, { useState, useEffect } from 'react';
import { HeroBanner } from '../components/home/HeroBanner';
import { CinematicSpotlight } from '../components/home/CinematicSpotlight';
import { ContentSection } from '../components/home/ContentSection';
import { BrandPromoCard } from '../components/home/BrandPromoCard';
import { TelegramPromoCard } from '../components/home/TelegramPromoCard';
import { Top10Row } from '../components/home/Top10Row';
import { OnlyOnFlopshowRow } from '../components/home/OnlyOnFlopshowRow';
import { ContentItem } from '../types/content';
import { useApp } from '../context/AppContext';
import { api } from '../services/api';
import { getResolvedTop10 } from '../utils/top10Rotation';
import {
  getFlagshipNetworkPriority,
  isAllowedInHomeAndSuggestions,
  isExcludedFromHomeRails,
  isHindiLanguageTitle,
  isIndianTvSerial,
  isBrandOrNetworkRowKey,
  matchesCategoryOrNetworkRow,
} from '../utils/contentFilters';

interface DiscoverPageProps {
  onSelectItem: (
    item: ContentItem,
    options?: { autoResume?: boolean; seasonNumber?: number; episodeNumber?: number }
  ) => void;
  onNavigate: (tab: string, param?: string) => void;
}

interface HomeCurationRowState {
  key: string;
  label: string;
  pinnedIds: string[];
  shuffleSeed: number;
  hidden?: boolean;
  updatedAt: string;
}

interface HomeCurationState {
  rows: Record<string, HomeCurationRowState>;
  rowOrder?: string[];
  mainHeroId?: string | null;
  heroCarouselIds?: string[];
  heroAutoRotate24h?: boolean;
  heroShuffleMode?: 'imdb_top_100' | 'random';
  heroLastRotatedAt?: string | null;
  heroRotationIstDate?: string | null;
  trendingTop3AutoRotate24h?: boolean;
  trendingTop3LastRotatedAt?: string | null;
  trendingTop3Ids?: string[];
  top10AutoRotate24h?: boolean;
  top10LastRotatedAt?: string | null;
  top10Ids?: string[];
  top10PositionIndex?: number;
  configRevision?: string;
  updatedAt: string;
}

// Indian TV serial & pre-2016 exclusion handled via shared filter helpers (`isIndianTvSerial`, `isExcludedFromHomeRails`)

function deterministicShuffle<T>(arr: T[], seed: number): T[] {
  if (!seed || arr.length <= 1) return arr;
  const copy = [...arr];
  let s = seed >>> 0;
  for (let i = copy.length - 1; i > 0; i--) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const j = s % (i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Returns items from catalog that include ANY of the given genre strings (case-insensitive).
 * Skips items that don't have matching genres.
 */
function byGenre(catalog: ContentItem[], ...genres: string[]): ContentItem[] {
  const lower = genres.map(g => g.toLowerCase());
  return catalog.filter(item =>
    Array.isArray(item.genres) &&
    item.genres.some(g => lower.includes(g.toLowerCase()))
  );
}

const SPOTLIGHTS_CACHE_KEY = 'flopshow_spotlights_cache_v1';
const HOME_CURATION_CACHE_KEY = 'flopshow_home_curation_cache_v1';
const MAIN_HERO_CACHE_KEY = 'flopshow_main_hero_cache_v1';

function readCachedSpotlights(): ContentItem[] {
  try {
    const raw = localStorage.getItem(SPOTLIGHTS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function readCachedHomeCuration(): HomeCurationState | null {
  try {
    const raw = localStorage.getItem(HOME_CURATION_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as HomeCurationState) : null;
  } catch {
    return null;
  }
}

function readCachedMainHero(): ContentItem | null {
  try {
    const raw = localStorage.getItem(MAIN_HERO_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && parsed.id ? (parsed as ContentItem) : null;
  } catch {
    return null;
  }
}

function writeCachedSpotlights(items: ContentItem[]): void {
  try {
    localStorage.setItem(SPOTLIGHTS_CACHE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

// Fast in-memory cache seeded synchronously from localStorage for <100ms render
let cachedSpotlights: ContentItem[] = typeof window !== 'undefined' ? readCachedSpotlights() : [];

export const DiscoverPage: React.FC<DiscoverPageProps> = ({ onSelectItem, onNavigate }) => {
  const { watchProgress, catalog, homeRowItemIds, catalogLoading } = useApp();
  const activeCatalog = catalog || [];
  const [spotlights, setSpotlights] = useState<ContentItem[]>(() => cachedSpotlights);
  const [homeCuration, setHomeCuration] = useState<HomeCurationState | null>(() =>
    typeof window !== 'undefined' ? readCachedHomeCuration() : null
  );
  const [mainHero, setMainHero] = useState<ContentItem | null>(() =>
    typeof window !== 'undefined' ? readCachedMainHero() : null
  );

  useEffect(() => {
    const loadCuration = () => {
      api.content.getHomeCuration().then(res => {
        if (res) {
          setHomeCuration(res);
          try {
            localStorage.setItem(HOME_CURATION_CACHE_KEY, JSON.stringify(res));
            localStorage.setItem(
              'flopshow_hero_carousel_ids',
              JSON.stringify((res.heroCarouselIds ?? res.rows?.hero?.pinnedIds ?? []).slice(0, 6))
            );
          } catch {
            // ignore storage errors
          }
        }
      }).catch(() => { });
    };
    const loadMainHero = () => {
      api.content.getHero().then(hero => {
        setMainHero(hero || null);
        try {
          if (hero) {
            localStorage.setItem(MAIN_HERO_CACHE_KEY, JSON.stringify(hero));
          } else {
            localStorage.removeItem(MAIN_HERO_CACHE_KEY);
          }
        } catch {
          // ignore storage errors
        }
      }).catch(() => { });
    };
    loadCuration();
    loadMainHero();

    // Auto-refresh hero slides when an open session crosses 12:00 AM IST midnight
    let lastIstKey = new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);
    const midnightTimer = window.setInterval(() => {
      const currentIstKey = new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);
      if (currentIstKey !== lastIstKey) {
        lastIstKey = currentIstKey;
        loadCuration();
        loadMainHero();
      }
    }, 60_000);

    window.addEventListener('flopshow_home_curation_updated', loadCuration);
    window.addEventListener('flopshow_hero_updated', loadMainHero);
    return () => {
      window.clearInterval(midnightTimer);
      window.removeEventListener('flopshow_home_curation_updated', loadCuration);
      window.removeEventListener('flopshow_hero_updated', loadMainHero);
    };
  }, []);

  // Hero Carousel multi-selection IDs persisted in localStorage and synced via events
  const [carouselIds, setCarouselIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('flopshow_hero_carousel_ids');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  // Top 10 row position index preference from Admin (0 = top, 1 = after 1st row, etc.)
  const [top10PositionIndex, setTop10PositionIndex] = useState<number>(() => {
    try {
      const val = localStorage.getItem('flopshow_top10_position_index');
      return val !== null ? parseInt(val, 10) : 1;
    } catch {
      return 1;
    }
  });

  useEffect(() => {
    const handleUpdate = () => {
      try {
        const raw = localStorage.getItem('flopshow_hero_carousel_ids');
        setCarouselIds(raw ? JSON.parse(raw) : []);
      } catch {
        setCarouselIds([]);
      }
    };
    const handlePosUpdate = (e: any) => {
      if (typeof e.detail === 'number') {
        setTop10PositionIndex(e.detail);
      } else {
        try {
          const val = localStorage.getItem('flopshow_top10_position_index');
          setTop10PositionIndex(val !== null ? parseInt(val, 10) : 1);
        } catch { }
      }
    };
    window.addEventListener('flopshow_hero_carousel_updated', handleUpdate);
    window.addEventListener('flopshow_top10_position_updated', handlePosUpdate);
    window.addEventListener('storage', handleUpdate);
    window.addEventListener('storage', handlePosUpdate);
    return () => {
      window.removeEventListener('flopshow_hero_carousel_updated', handleUpdate);
      window.removeEventListener('flopshow_top10_position_updated', handlePosUpdate);
      window.removeEventListener('storage', handleUpdate);
      window.removeEventListener('storage', handlePosUpdate);
    };
  }, []);

  useEffect(() => {
    let mounted = true;
    const loadSpotlights = () => {
      api.content.getSpotlights()
        .then(async items => {
          if (!mounted) return;
          const cleanItems = (items || []).filter(s => isAllowedInHomeAndSuggestions(s));
          if (cleanItems.length > 0) {
            cachedSpotlights = cleanItems;
            writeCachedSpotlights(cleanItems);
            setSpotlights(cleanItems);
          } else {
            try {
              const s = await api.content.getSpotlight();
              if (mounted && s && isAllowedInHomeAndSuggestions(s)) {
                cachedSpotlights = [s];
                writeCachedSpotlights([s]);
                setSpotlights([s]);
              }
            } catch {
              // Ignore
            }
          }
        })
        .catch(async () => {
          try {
            const s = await api.content.getSpotlight();
            if (mounted && s && isAllowedInHomeAndSuggestions(s)) {
              cachedSpotlights = [s];
              writeCachedSpotlights([s]);
              setSpotlights([s]);
            }
          } catch {
            // Ignore
          }
        });
    };
    loadSpotlights();
    window.addEventListener('flopshow_spotlights_updated', loadSpotlights);
    window.addEventListener('flopshow_home_curation_updated', loadSpotlights);
    return () => {
      mounted = false;
      window.removeEventListener('flopshow_spotlights_updated', loadSpotlights);
      window.removeEventListener('flopshow_home_curation_updated', loadSpotlights);
    };
  }, []);

  // Unified deterministic Hero Carousel (strictly identical slides 1–6 across Website & Android APK)
  const heroCarouselItems = React.useMemo(() => {
    const modernMediaWithArt = activeCatalog
      .filter(c => !isExcludedFromHomeRails(c) && Boolean(c.backdropUrl || c.posterUrl))
      .sort(
        (a, b) =>
          (Number(b.rating) || 0) - (Number(a.rating) || 0) ||
          (Number(b.releaseYear) || 0) - (Number(a.releaseYear) || 0) ||
          String(a.id).localeCompare(String(b.id))
      );

    const explicitMainHero: ContentItem | null = (() => {
      const curationHeroId = homeCuration?.mainHeroId;
      if (curationHeroId) {
        const fromCat = activeCatalog.find(c => c.id === curationHeroId);
        if (fromCat && isAllowedInHomeAndSuggestions(fromCat)) return fromCat;
      }
      if (mainHero) {
        const candidate = activeCatalog.find(c => c.id === mainHero.id) || mainHero;
        if (isAllowedInHomeAndSuggestions(candidate)) return candidate;
      }
      return activeCatalog.find(c => c.isHero && isAllowedInHomeAndSuggestions(c)) || null;
    })();

    const configuredIdsRaw = homeCuration
      ? (homeCuration.heroCarouselIds ?? homeCuration.rows?.hero?.pinnedIds ?? [])
      : carouselIds;

    const result: ContentItem[] = [];
    const seen = new Set<string>();

    // Slide 1: Admin-designated Main Hero always at index 0
    if (explicitMainHero && Boolean(explicitMainHero.backdropUrl || explicitMainHero.posterUrl)) {
      seen.add(explicitMainHero.id);
      result.push(explicitMainHero);
    }

    // Slides 2–6: Admin-configured heroCarouselIds in exact order
    for (const id of configuredIdsRaw) {
      if (result.length >= 6) break;
      const found = activeCatalog.find(c => c.id === id);
      if (found && !isExcludedFromHomeRails(found) && !seen.has(found.id) && Boolean(found.backdropUrl || found.posterUrl)) {
        seen.add(found.id);
        result.push(found);
      }
    }

    // Deterministic backfill strictly up to 6 slides only if Admin configured fewer than 6
    if (result.length < 6) {
      for (const cand of modernMediaWithArt) {
        if (result.length >= 6) break;
        if (!seen.has(cand.id)) {
          seen.add(cand.id);
          result.push(cand);
        }
      }
    }

    return result.slice(0, 6);
  }, [activeCatalog, carouselIds, homeCuration, mainHero]);

  // ── In-progress: latest 10 items sorted strictly by updatedAt DESC ─────────
  const inProgressItems = React.useMemo(() => {
    const activeProgress = [...watchProgress]
      .filter(wp => {
        const isCompleted = Boolean(wp.completed || (typeof wp.percent === 'number' && wp.percent >= 90));
        const hasStarted =
          (typeof wp.currentTime === 'number' && wp.currentTime > 2) ||
          (typeof wp.percent === 'number' && wp.percent >= 5);
        return !isCompleted && hasStarted;
      })
      .sort((a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime());

    const seenContentIds = new Set<string>();
    const result: ContentItem[] = [];
    for (const wp of activeProgress) {
      if (!seenContentIds.has(wp.contentId)) {
        seenContentIds.add(wp.contentId);
        const item = activeCatalog.find(c => c.id === wp.contentId);
        if (item) {
          result.push(item);
          if (result.length >= 10) break;
        }
      }
    }
    return result;
  }, [watchProgress, activeCatalog]);

  const handleResumeContinueWatching = (item: ContentItem) => {
    const wp = [...watchProgress]
      .filter(p => p.contentId === item.id)
      .sort((a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime())[0];
    let savedEp = undefined;
    if (item.type === 'series' && wp?.episodeId && Array.isArray(item.seasons)) {
      savedEp = item.seasons.flatMap(s => s.episodes).find(e => e.id === wp.episodeId);
    }
    onSelectItem(item, {
      autoResume: true,
      seasonNumber: savedEp?.seasonNumber,
      episodeNumber: savedEp?.episodeNumber,
    });
  };

  // Memoize all Home slices (excluding pre-2000 clutter & prioritizing 2022-2026 Indian content first)
  const {
    modernHomeCatalog,
    top10CuratedOverride,
    trendingItems,
    latestIndianSeries,
    latestIndianMovies,
    topRated,
    actionItems,
    comedyItems,
    thrillerItems,
    crimeItems,
    dramaItems,
    sciFiItems,
    romanceItems,
    horrorItems,
    fantasyItems,
    mysteryItems,
    movieItems,
    seriesItems,
    spidermanItems,
    marvelItems,
    dcItems,
    hboItems,
    warnerBrosItems,
    universalItems,
    sonyItems,
    paramountItems,
    disneyItems,
    newReleases,
    indianItems,
    intlItems,
    freeItems
  } = React.useMemo(() => {
    const indianLanguages = new Set([
      'hi', 'ta', 'te', 'ml', 'kn', 'bn', 'mr', 'pa', 'gu', 'or', 'as', 'ur',
      'hindi', 'telugu', 'tamil', 'malayalam', 'marathi', 'punjabi', 'kannada', 'bengali', 'gujarati',
    ]);
    const foreignCountries = new Set([
      'jp', 'japan', 'kr', 'korea', 'south korea', 'us', 'usa', 'united states',
      'united states of america', 'uk', 'gb', 'united kingdom', 'cn', 'china',
      'tw', 'taiwan', 'hk', 'hong kong', 'fr', 'france', 'es', 'spain', 'de', 'germany',
    ]);

    const isStrictlyIndianOrigin = (c: ContentItem): boolean => {
      const genresLower = (c.genres || []).map(g => g.toLowerCase());
      const countries = [
        ...(Array.isArray(c.originCountries) ? c.originCountries : []),
        ...(Array.isArray(c.extendedDetails?.countries) ? c.extendedDetails.countries : []),
      ]
        .map(x => String(x).trim().toLowerCase())
        .filter(Boolean);

      const hasIndiaCountry = countries.some(x => x === 'in' || x === 'india');
      const hasForeignCountry = countries.some(x => foreignCountries.has(x));
      if (countries.length > 0 && !hasIndiaCountry && hasForeignCountry) {
        return false;
      }

      // Strictly exclude all Anime & foreign Animation shows
      const isAnimeTag = genresLower.some(g => g === 'anime');
      const isNonIndianAnimation =
        genresLower.some(g => g === 'animation' || g === 'anime') && !hasIndiaCountry;
      if (isAnimeTag || isNonIndianAnimation) {
        return false;
      }

      const origLang = (c.originalLanguage || '').trim().toLowerCase();
      const mainLang = (c.language || '').trim().toLowerCase();
      if (origLang && !indianLanguages.has(origLang) && !hasIndiaCountry) {
        return false;
      }

      const catLabel = (c.categoryLabel || '').toLowerCase();
      const hasIndianLang =
        indianLanguages.has(origLang) ||
        indianLanguages.has(mainLang) ||
        catLabel.includes('indian') ||
        catLabel.includes('bollywood') ||
        catLabel.includes('tollywood');

      return hasIndiaCountry || hasIndianLang;
    };

      const isNewHindiRelease = (c: ContentItem): boolean =>
        isStrictlyIndianOrigin(c) && isHindiLanguageTitle(c) && (c.releaseYear || 0) >= 2020;

    // Keep Home feeds focused on new Hindi (>=2020, 2023-2026 prioritized) & modern International OTT (>=2016) while excluding Soap/Reality/Talk/News & all regional/pre-2020 Indian titles (still 100% searchable).
    const nonSerialCatalog = activeCatalog.filter(c => isAllowedInHomeAndSuggestions(c));
    const prioritizedCollectionsPool = [...nonSerialCatalog].sort((a, b) => {
      if ((b.rating || 0) !== (a.rating || 0)) return (b.rating || 0) - (a.rating || 0);
      return (b.releaseYear || 0) - (a.releaseYear || 0);
    });
    const homeCatalog = nonSerialCatalog.filter(c => !isExcludedFromHomeRails(c));
    const prioritizedHome = [...homeCatalog].sort((a, b) => {
      const a2023Hindi = (isNewHindiRelease(a) && (a.releaseYear || 0) >= 2023) ? 1 : 0;
      const b2023Hindi = (isNewHindiRelease(b) && (b.releaseYear || 0) >= 2023) ? 1 : 0;
      if (b2023Hindi !== a2023Hindi) return b2023Hindi - a2023Hindi;
      const aModernOtt = (a.releaseYear || 0) >= 2018 ? 1 : 0;
      const bModernOtt = (b.releaseYear || 0) >= 2018 ? 1 : 0;
      if (bModernOtt !== aModernOtt) return bModernOtt - aModernOtt;
      const aRecentIndian = ((a.releaseYear || 0) >= 2020 && isNewHindiRelease(a)) ? 1 : 0;
      const bRecentIndian = ((b.releaseYear || 0) >= 2020 && isNewHindiRelease(b)) ? 1 : 0;
      if (bRecentIndian !== aRecentIndian) return bRecentIndian - aRecentIndian;
      if ((b.releaseYear || 0) !== (a.releaseYear || 0)) return (b.releaseYear || 0) - (a.releaseYear || 0);
      return (b.rating || 0) - (a.rating || 0);
    });

    const rated = [...prioritizedHome]
      .filter(c => typeof c.rating === 'number' && c.rating >= 7.8)
      .sort((a, b) => (b.rating || 0) - (a.rating || 0));

    const indian = prioritizedHome.filter(isNewHindiRelease);
    const recentIndianReleasesPool = indian.filter(c => (c.releaseYear || 0) >= 2023);
    const indianSeriesOnlyPool = indian.filter(c => c.type === 'series');
    const recentIndianSeriesPool = indianSeriesOnlyPool.filter(c => (c.releaseYear || 0) >= 2023);

    const intl = prioritizedHome.filter(c => {
      const lang = (c.language || '').toLowerCase();
      return !isStrictlyIndianOrigin(c) && lang !== 'english' && lang !== '';
    });

    const STRICT_CATEGORY_PIN_ROWS = new Set([
      'latest_indian_series',
      'latest_indian_movies',
      'free',
      'desi_indian',
      'world_cinema',
      'genre_action',
      'genre_comedy',
      'genre_thriller',
      'genre_crime',
      'genre_drama',
      'genre_scifi',
      'genre_romance',
      'genre_horror',
      'genre_fantasy',
      'genre_mystery',
      'collection_spiderman',
      'collection_marvel',
      'collection_dc',
      'collection_hbo',
      'collection_warner',
      'collection_universal',
      'collection_sony',
      'collection_paramount',
      'collection_disney',
    ]);

    const applyRowCuration = (rowKey: string, list: ContentItem[]): ContentItem[] => {
      const rowCfg = homeCuration?.rows?.[rowKey];
      if (!rowCfg) return list;
      let ordered = list;
      if (rowCfg.shuffleSeed) {
        ordered = deterministicShuffle(ordered, rowCfg.shuffleSeed);
      }
      if (Array.isArray(rowCfg.pinnedIds) && rowCfg.pinnedIds.length > 0) {
        const enforceCategoryMatch = STRICT_CATEGORY_PIN_ROWS.has(rowKey);
        const pinned: ContentItem[] = [];
        const pinnedSet = new Set<string>();
        for (const pid of rowCfg.pinnedIds) {
          const found = activeCatalog.find(c => c.id === pid);
          if (
            found &&
            isAllowedInHomeAndSuggestions(found) &&
            !pinnedSet.has(found.id) &&
            (!enforceCategoryMatch || matchesCategoryOrNetworkRow(found, rowKey))
          ) {
            pinnedSet.add(found.id);
            pinned.push(found);
          }
        }
        return [...pinned, ...ordered.filter(i => !pinnedSet.has(i.id))];
      }
      return ordered;
    };

    // Build "New Indian Releases" first (Hindi >= 2020, 2023-2026 prioritized), then exclude its visible IDs from "Latest Indian Web Series"
    const curatedNewIndianRaw = applyRowCuration(
      'latest_indian_movies',
      recentIndianReleasesPool.length > 0 ? recentIndianReleasesPool : indian
    ).filter(isNewHindiRelease);
    const newIndianReleaseIds = new Set(curatedNewIndianRaw.slice(0, 24).map(item => item.id));

    const curatedIndianSeriesRaw = applyRowCuration(
      'latest_indian_series',
      recentIndianSeriesPool.length > 0 ? recentIndianSeriesPool : indianSeriesOnlyPool
    ).filter(
      item =>
        item.type === 'series' &&
        isNewHindiRelease(item) &&
        !newIndianReleaseIds.has(item.id)
    );

    // Trending #1 / #2 / #3 placement strictly at the very front of the Trending rail
    const top3IdsFromCuration = Array.isArray(homeCuration?.trendingTop3Ids) ? homeCuration!.trendingTop3Ids! : [];
    const findByTrendSlot = (slotNum: number): ContentItem | undefined => {
      const byField = activeCatalog.find(c => c.trendingPosition === slotNum);
      if (byField) return byField;
      const fallbackId = top3IdsFromCuration[slotNum - 1];
      return fallbackId ? activeCatalog.find(c => c.id === fallbackId) : undefined;
    };
    const trendingTop3Ordered: ContentItem[] = [];
    const trendingTop3Set = new Set<string>();
    for (const slot of [1, 2, 3]) {
      const hit = findByTrendSlot(slot);
      if (hit && !isExcludedFromHomeRails(hit) && !trendingTop3Set.has(hit.id)) {
        trendingTop3Set.add(hit.id);
        trendingTop3Ordered.push(
          hit.trendingPosition === slot ? hit : { ...hit, trendingPosition: slot }
        );
      }
    }
    const baseTrendingRest = applyRowCuration(
      'trending',
      prioritizedHome.filter(c => !trendingTop3Set.has(c.id))
    )
      .filter(c => !trendingTop3Set.has(c.id))
      .map(c => (c.trendingPosition ? { ...c, trendingPosition: undefined } : c));
    const trending = [...trendingTop3Ordered, ...baseTrendingRest];

    const top10IdsFromServer = Array.isArray(homeCuration?.top10Ids) && homeCuration!.top10Ids!.length > 0
      ? homeCuration!.top10Ids!
      : homeCuration?.rows?.top10?.pinnedIds || [];

    const top10RowCfg = homeCuration?.rows?.top10;
    const curatedTop10Override = (() => {
      if (top10IdsFromServer.length > 0) {
        const picked: ContentItem[] = [];
        const seen = new Set<string>();
        for (const id of top10IdsFromServer) {
          const found = activeCatalog.find(c => c.id === id);
          if (found && !isExcludedFromHomeRails(found) && !seen.has(found.id)) {
            seen.add(found.id);
            picked.push(found);
          }
        }
        return picked.length > 0 ? [...picked, ...prioritizedHome] : undefined;
      }
      if (top10RowCfg && top10RowCfg.shuffleSeed > 0) {
        return applyRowCuration('top10', prioritizedHome.slice(0, 40));
      }
      return undefined;
    })();

    return {
      modernHomeCatalog: prioritizedHome,
      top10CuratedOverride: curatedTop10Override,
      trendingItems: trending,
      latestIndianSeries: curatedIndianSeriesRaw,
      latestIndianMovies: curatedNewIndianRaw,
      topRated: applyRowCuration('top_rated', rated),
      actionItems: applyRowCuration('genre_action', byGenre(prioritizedHome, 'Action')),
      comedyItems: applyRowCuration('genre_comedy', byGenre(prioritizedHome, 'Comedy')),
      thrillerItems: applyRowCuration('genre_thriller', byGenre(prioritizedHome, 'Thriller')),
      crimeItems: applyRowCuration('genre_crime', byGenre(prioritizedHome, 'Crime')),
      dramaItems: applyRowCuration('genre_drama', byGenre(prioritizedHome, 'Drama')),
      sciFiItems: applyRowCuration('genre_scifi', byGenre(prioritizedHome, 'Sci-Fi', 'Science Fiction', 'Sci Fi')),
      romanceItems: applyRowCuration('genre_romance', byGenre(prioritizedHome, 'Romance')),
      horrorItems: applyRowCuration('genre_horror', byGenre(prioritizedHome, 'Horror')),
      fantasyItems: applyRowCuration('genre_fantasy', byGenre(prioritizedHome, 'Fantasy', 'Adventure')),
      mysteryItems: applyRowCuration('genre_mystery', byGenre(prioritizedHome, 'Mystery')),
      movieItems: applyRowCuration('movies_all', prioritizedHome.filter(c => c.type === 'movie')),
      seriesItems: applyRowCuration('series_all', prioritizedHome.filter(c => c.type === 'series')),
      spidermanItems: applyRowCuration(
        'collection_spiderman',
        prioritizedCollectionsPool.filter(c => matchesCategoryOrNetworkRow(c, 'collection_spiderman'))
      ),
      marvelItems: applyRowCuration(
        'collection_marvel',
        prioritizedCollectionsPool.filter(c => matchesCategoryOrNetworkRow(c, 'collection_marvel'))
      ),
      dcItems: applyRowCuration(
        'collection_dc',
        prioritizedCollectionsPool.filter(c => matchesCategoryOrNetworkRow(c, 'collection_dc'))
      ),
      hboItems: applyRowCuration(
        'collection_hbo',
        prioritizedCollectionsPool.filter(c => matchesCategoryOrNetworkRow(c, 'collection_hbo'))
      ),
      warnerBrosItems: applyRowCuration(
        'collection_warner',
        prioritizedCollectionsPool.filter(c => matchesCategoryOrNetworkRow(c, 'collection_warner'))
      ),
      universalItems: applyRowCuration(
        'collection_universal',
        prioritizedCollectionsPool.filter(c => matchesCategoryOrNetworkRow(c, 'collection_universal'))
      ),
      sonyItems: applyRowCuration(
        'collection_sony',
        prioritizedCollectionsPool.filter(c => matchesCategoryOrNetworkRow(c, 'collection_sony'))
      ),
      paramountItems: applyRowCuration(
        'collection_paramount',
        prioritizedCollectionsPool.filter(c => matchesCategoryOrNetworkRow(c, 'collection_paramount'))
      ),
      disneyItems: applyRowCuration(
        'collection_disney',
        prioritizedCollectionsPool.filter(c => matchesCategoryOrNetworkRow(c, 'collection_disney'))
      ),
      newReleases: applyRowCuration(
        'new_releases',
        [...prioritizedHome]
          .filter(c => (c.releaseYear || 0) >= 2024)
          .sort((a, b) => (b.releaseYear || 0) - (a.releaseYear || 0))
      ),
      indianItems: applyRowCuration('desi_indian', indian),
      intlItems: applyRowCuration('world_cinema', intl),
      freeItems: applyRowCuration('free', prioritizedHome.filter(c => c.isFree || c.price === 0))
    };
  }, [activeCatalog, homeCuration]);

  // Build Home category rows strictly top-to-bottom with global cross-row deduplication (1 movie = max 1 row)
  const DEFAULT_HOME_ROW_ORDER = [
    'latest_indian_series',
    'latest_indian_movies',
    'free',
    'trending',
    'top_rated',
    'new_releases',
    'movies_all',
    'collection_spiderman',
    'genre_action',
    'series_all',
    'collection_marvel',
    'genre_thriller',
    'collection_dc',
    'genre_comedy',
    'genre_crime',
    'collection_warner',
    'genre_scifi',
    'genre_drama',
    'collection_hbo',
    'collection_universal',
    'genre_fantasy',
    'genre_romance',
    'collection_sony',
    'genre_mystery',
    'genre_horror',
    'collection_paramount',
    'collection_disney',
    'desi_indian',
    'world_cinema',
  ];

  const rowMetaByKey: Record<string, { categoryLabel: string; defaultTitle: string; seeAllParam?: string; route?: string }> = {
    latest_indian_series: { categoryLabel: 'NEW HINDI WEB SERIES • 2020–2026', defaultTitle: 'Latest Indian Web Series', route: 'series' },
    latest_indian_movies: { categoryLabel: 'NEW HINDI RELEASES • 2020–2026', defaultTitle: 'New Indian Releases', route: 'movies' },
    free: { categoryLabel: '100% FREE • WATCH WITHOUT SUBSCRIPTION', defaultTitle: 'Free Movies & Series', route: 'search', seeAllParam: 'free' },
    trending: { categoryLabel: 'WHAT EVERYONE IS WATCHING', defaultTitle: 'Trending Right Now', route: 'search' },
    top_rated: { categoryLabel: 'HIGHEST RATED', defaultTitle: 'Top Rated Titles', route: 'search' },
    new_releases: { categoryLabel: 'FRESH OFF THE LENS', defaultTitle: 'New & Recently Added', route: 'search' },
    movies_all: { categoryLabel: 'BLOCKBUSTER FILMS', defaultTitle: 'Popular Movies', route: 'search' },
    collection_spiderman: { categoryLabel: 'SPIDER-MAN FRANCHISE • ALL ERAS & MULTIVERSE', defaultTitle: 'Spider-Man Collection', route: 'search', seeAllParam: 'Spider-Man' },
    genre_action: { categoryLabel: 'GENRE', defaultTitle: 'Action & Adrenaline', route: 'search', seeAllParam: 'Action' },
    series_all: { categoryLabel: 'BINGE-WORTHY', defaultTitle: 'Popular Series', route: 'search' },
    collection_marvel: { categoryLabel: 'MARVEL STUDIOS • MCU & HEROES', defaultTitle: 'Marvel Universe Collection', route: 'search', seeAllParam: 'Marvel' },
    genre_thriller: { categoryLabel: 'GENRE', defaultTitle: 'Gripping Thrillers', route: 'search', seeAllParam: 'Thriller' },
    collection_dc: { categoryLabel: 'DC STUDIOS • DARK KNIGHT & METAHUMANS', defaultTitle: 'DC Universe Collection', route: 'search', seeAllParam: 'DC' },
    genre_comedy: { categoryLabel: 'GENRE', defaultTitle: 'Comedy & Laughs', route: 'search', seeAllParam: 'Comedy' },
    genre_crime: { categoryLabel: 'GENRE', defaultTitle: 'Crime & Underworld', route: 'search', seeAllParam: 'Crime' },
    collection_warner: { categoryLabel: 'WARNER BROS. • TIMELESS BLOCKBUSTERS & LEGENDS', defaultTitle: 'Warner Bros. Collection', route: 'search', seeAllParam: 'Warner Bros.' },
    genre_scifi: { categoryLabel: 'GENRE', defaultTitle: 'Sci-Fi & Future Worlds', route: 'search', seeAllParam: 'Sci-Fi' },
    genre_drama: { categoryLabel: 'GENRE', defaultTitle: 'Drama', route: 'search', seeAllParam: 'Drama' },
    collection_hbo: { categoryLabel: 'HBO ORIGINALS • PRESTIGE TELEVISION & CINEMA', defaultTitle: 'HBO Collection', route: 'search', seeAllParam: 'HBO' },
    collection_universal: { categoryLabel: 'UNIVERSAL PICTURES • ICONIC CINEMA & TELEVISION', defaultTitle: 'Universal Pictures Collection', route: 'search', seeAllParam: 'Universal Pictures' },
    genre_fantasy: { categoryLabel: 'GENRE', defaultTitle: 'Fantasy & Adventure', route: 'search', seeAllParam: 'Fantasy' },
    genre_romance: { categoryLabel: 'GENRE', defaultTitle: 'Romance & Heartfelt', route: 'search', seeAllParam: 'Romance' },
    collection_sony: { categoryLabel: 'SONY PICTURES • COLUMBIA & TRISTAR CLASSICS', defaultTitle: 'Sony Pictures Collection', route: 'search', seeAllParam: 'Sony Pictures' },
    genre_mystery: { categoryLabel: 'GENRE', defaultTitle: 'Mystery & Suspense', route: 'search', seeAllParam: 'Mystery' },
    genre_horror: { categoryLabel: 'GENRE', defaultTitle: 'Horror & Supernatural', route: 'search', seeAllParam: 'Horror' },
    collection_paramount: { categoryLabel: 'PARAMOUNT PICTURES • TIMELESS HOLLYWOOD', defaultTitle: 'Paramount Pictures Collection', route: 'search', seeAllParam: 'Paramount Pictures' },
    collection_disney: { categoryLabel: 'DISNEY • ANIMATION, MAGIC & SAGA', defaultTitle: 'Disney Collection', route: 'search', seeAllParam: 'Disney' },
    desi_indian: { categoryLabel: 'DESI STORIES', defaultTitle: 'Indian Cinema', route: 'search' },
    world_cinema: { categoryLabel: 'WORLD CINEMA', defaultTitle: 'International Movies & Series', route: 'search' },
  };

  const candidatesByKey: Record<string, ContentItem[]> = React.useMemo(() => {
    const catalogById = new Map<string, ContentItem>();
    for (const c of activeCatalog) {
      if (c && c.id) catalogById.set(c.id, c);
    }

    const baseMap: Record<string, ContentItem[]> = {
      latest_indian_series: latestIndianSeries,
      latest_indian_movies: latestIndianMovies,
      free: freeItems,
      trending: trendingItems,
      top_rated: topRated,
      new_releases: newReleases,
      movies_all: movieItems,
      collection_spiderman: spidermanItems,
      genre_action: actionItems,
      series_all: seriesItems,
      collection_marvel: marvelItems,
      genre_thriller: thrillerItems,
      collection_dc: dcItems,
      genre_comedy: comedyItems,
      genre_crime: crimeItems,
      collection_warner: warnerBrosItems,
      genre_scifi: sciFiItems,
      genre_drama: dramaItems,
      collection_hbo: hboItems,
      collection_universal: universalItems,
      genre_fantasy: fantasyItems,
      genre_romance: romanceItems,
      collection_sony: sonyItems,
      genre_mystery: mysteryItems,
      genre_horror: horrorItems,
      collection_paramount: paramountItems,
      collection_disney: disneyItems,
      desi_indian: indianItems,
      world_cinema: intlItems,
    };

    const allRowKeys = Array.from(
      new Set([...Object.keys(baseMap), ...Object.keys(homeRowItemIds || {}), ...(homeCuration?.rowOrder || [])])
    );

    const out: Record<string, ContentItem[]> = {};
    for (const key of allRowKeys) {
      const serverIds = Array.isArray(homeRowItemIds?.[key]) ? homeRowItemIds[key] : [];
      const serverItems = serverIds
        .map(id => catalogById.get(id))
        .filter((it): it is ContentItem => Boolean(it && isAllowedInHomeAndSuggestions(it)));
      const localList = (baseMap[key] || []).filter(it => Boolean(it && isAllowedInHomeAndSuggestions(it)));

      // Preserve Admin row shuffle / pins cleanly while hydrating full up to 24 server-matched items
      const rowCfg = homeCuration?.rows?.[key];
      const mergedMap = new Map<string, ContentItem>();
      const primarySource = rowCfg?.shuffleSeed || (rowCfg?.pinnedIds?.length ?? 0) > 0
        ? [...localList, ...serverItems]
        : [...serverItems, ...localList];

      for (const it of primarySource) {
        if (!mergedMap.has(it.id)) mergedMap.set(it.id, it);
      }

      let finalList = Array.from(mergedMap.values());
      if (key === 'collection_hbo' || key === 'collection_paramount') {
        const pinnedCount = Array.isArray(rowCfg?.pinnedIds) ? rowCfg!.pinnedIds.length : 0;
        const head = pinnedCount > 0 ? finalList.slice(0, pinnedCount) : [];
        const rest = pinnedCount > 0 ? finalList.slice(pinnedCount) : finalList;
        rest.sort((a, b) => {
          const pa = getFlagshipNetworkPriority(a, key);
          const pb = getFlagshipNetworkPriority(b, key);
          if (pb !== pa) return pb - pa;
          return (Number(b.rating) || 0) - (Number(a.rating) || 0);
        });
        finalList = [...head, ...rest];
      }
      out[key] = finalList;
    }

    return out;
  }, [
    activeCatalog,
    homeRowItemIds,
    homeCuration,
    latestIndianSeries,
    latestIndianMovies,
    freeItems,
    trendingItems,
    topRated,
    newReleases,
    movieItems,
    seriesItems,
    spidermanItems,
    marvelItems,
    dcItems,
    warnerBrosItems,
    hboItems,
    universalItems,
    sonyItems,
    paramountItems,
    disneyItems,
    actionItems,
    comedyItems,
    thrillerItems,
    crimeItems,
    dramaItems,
    sciFiItems,
    romanceItems,
    horrorItems,
    fantasyItems,
    mysteryItems,
    indianItems,
    intlItems,
  ]);

  // Memoize final ordered & interleaved Home sections so unrelated state updates never re-run layout loops
  const interleavedSections = React.useMemo(() => {
    const isRowHidden = (rowKey: string): boolean => Boolean(homeCuration?.rows?.[rowKey]?.hidden);
    const getRowTitle = (rowKey: string, defaultTitle: string): string => {
      const custom = homeCuration?.rows?.[rowKey]?.label;
      return custom && custom.trim() ? custom.trim() : defaultTitle;
    };

    const effectiveRowOrder = Array.from(
      new Set([
        ...(homeCuration?.rowOrder || []),
        ...DEFAULT_HOME_ROW_ORDER,
        ...Object.keys(homeCuration?.rows || {}),
      ])
    ).filter(k => k !== 'hero' && k !== 'top10' && !isRowHidden(k));

    const resolvedTop10Pos =
      typeof homeCuration?.top10PositionIndex === 'number' && homeCuration.top10PositionIndex >= 0
        ? homeCuration.top10PositionIndex
        : top10PositionIndex;

    const orderedSlots: string[] = [...effectiveRowOrder];
    orderedSlots.splice(Math.min(8, orderedSlots.length), 0, '__only_on_flopshow__');
    if (!isRowHidden('top10')) {
      const hasContinue = inProgressItems.length > 0 ? 1 : 0;
      const rawTarget = Math.max(0, resolvedTop10Pos - hasContinue);
      const safeTop10Idx = Math.min(rawTarget, orderedSlots.length);
      orderedSlots.splice(safeTop10Idx, 0, '__top10__');
      orderedSlots.splice(Math.min(safeTop10Idx + 1, orderedSlots.length), 0, '__telegram__');
    } else {
      orderedSlots.splice(Math.min(1, orderedSlots.length), 0, '__telegram__');
    }

    const reservedBrandIds = new Set<string>();
    for (const key of effectiveRowOrder) {
      if (!isBrandOrNetworkRowKey(key)) continue;
      const pool = candidatesByKey[key] || [];
      let added = 0;
      for (const item of pool) {
        if (!item || !item.id || reservedBrandIds.has(item.id)) continue;
        reservedBrandIds.add(item.id);
        added++;
        if (added >= 24) break;
      }
    }

    const usedHomeRowIds = new Set<string>();
    const takeUniqueForRow = (
      pool: ContentItem[],
      maxDisplay: number,
      deferBrandReserved = false
    ): ContentItem[] => {
      const picked: ContentItem[] = [];
      const localSeen = new Set<string>();
      for (const item of pool) {
        if (!item || !item.id || localSeen.has(item.id) || usedHomeRowIds.has(item.id)) continue;
        if (deferBrandReserved && reservedBrandIds.has(item.id)) continue;
        localSeen.add(item.id);
        picked.push(item);
        if (picked.length >= maxDisplay) break;
      }
      if (deferBrandReserved && picked.length < Math.min(12, maxDisplay)) {
        for (const item of pool) {
          if (!item || !item.id || localSeen.has(item.id) || usedHomeRowIds.has(item.id)) continue;
          localSeen.add(item.id);
          picked.push(item);
          if (picked.length >= maxDisplay) break;
        }
      }
      for (const item of picked) {
        usedHomeRowIds.add(item.id);
      }
      return picked;
    };

    const contentRows: React.ReactNode[] = [];

    const uniqueContinue = takeUniqueForRow(inProgressItems, 10);
    if (uniqueContinue.length > 0) {
      contentRows.push(
        <ContentSection
          key="continue-watching"
          categoryLabel="IN PROGRESS"
          title="Continue Watching"
          items={uniqueContinue}
          onSelect={handleResumeContinueWatching}
          onSeeAll={() => onNavigate('library')}
        />
      );
    }

    for (const slotKey of orderedSlots) {
      if (slotKey === '__telegram__') {
        contentRows.push(<TelegramPromoCard key="telegram-channel-promo-card" />);
        continue;
      }

      if (slotKey === '__only_on_flopshow__') {
        const exclusiveCandidates = modernHomeCatalog.filter(
          c =>
            c.isFeatured ||
            c.isHero ||
            (c.rating || 0) >= 8.4 ||
            (c.genres && c.genres.some(g => ['Thriller', 'Crime', 'Drama', 'Action'].includes(g)))
        );
        const uniqueExclusive = takeUniqueForRow(
          exclusiveCandidates.length > 0 ? exclusiveCandidates : modernHomeCatalog,
          15
        );
        if (uniqueExclusive.length > 0) {
          contentRows.push(
            <OnlyOnFlopshowRow
              key="only-on-flopshow-tall-posters"
              catalog={uniqueExclusive}
              onSelect={onSelectItem}
            />
          );
        }
        continue;
      }

      if (slotKey === '__top10__') {
        const baseTop10Pool = top10CuratedOverride
          ? top10CuratedOverride
          : [...getResolvedTop10(modernHomeCatalog).items, ...modernHomeCatalog];
        const uniqueTop10 = takeUniqueForRow(baseTop10Pool, 10);
        if (uniqueTop10.length > 0) {
          contentRows.push(
            <Top10Row
              key="top10-daily-row"
              catalog={modernHomeCatalog}
              onSelect={onSelectItem}
              overrideItems={uniqueTop10}
            />
          );
        }
        continue;
      }

      const rowCfg = homeCuration?.rows?.[slotKey];
      const meta =
        rowMetaByKey[slotKey] ||
        (rowCfg
          ? {
              categoryLabel: 'CURATED COLLECTION',
              defaultTitle: rowCfg.label || slotKey,
              route: 'search',
              seeAllParam: rowCfg.label || slotKey,
            }
          : null);
      if (!meta) continue;
      const isBrandRow = isBrandOrNetworkRowKey(slotKey);
      const deferBrandReserved =
        !isBrandRow &&
        slotKey !== 'latest_indian_series' &&
        slotKey !== 'latest_indian_movies' &&
        slotKey !== 'free' &&
        slotKey !== 'trending';
      const rowItems = takeUniqueForRow(
        candidatesByKey[slotKey] || [],
        24,
        deferBrandReserved
      );
      if (rowItems.length === 0) continue;

      contentRows.push(
        <ContentSection
          key={slotKey}
          categoryLabel={meta.categoryLabel}
          title={getRowTitle(slotKey, meta.defaultTitle)}
          items={rowItems}
          onSelect={onSelectItem}
          onSeeAll={() => onNavigate(meta.route || 'search', meta.seeAllParam)}
        />
      );
    }

    const out: React.ReactNode[] = [];
    let spotlightIndex = 0;
    const visibleSpotlights = spotlights.filter(s => !isIndianTvSerial(s));

    for (let rowIndex = 0; rowIndex < contentRows.length; rowIndex++) {
      out.push(contentRows[rowIndex]);
      if (spotlightIndex < visibleSpotlights.length && rowIndex === 2 + spotlightIndex * 2) {
        const spot = visibleSpotlights[spotlightIndex];
        out.push(
          <CinematicSpotlight
            key={`cinematic-spotlight-${spot.id}-${spotlightIndex}`}
            item={spot}
            onViewDetails={onSelectItem}
          />
        );
        spotlightIndex++;
      }
    }

    while (spotlightIndex < visibleSpotlights.length) {
      const spot = visibleSpotlights[spotlightIndex];
      out.push(
        <CinematicSpotlight
          key={`cinematic-spotlight-overflow-${spot.id}-${spotlightIndex}`}
          item={spot}
          onViewDetails={onSelectItem}
        />
      );
      spotlightIndex++;
    }

    return out;
  }, [
    homeCuration,
    homeRowItemIds,
    candidatesByKey,
    top10PositionIndex,
    inProgressItems,
    modernHomeCatalog,
    top10CuratedOverride,
    spotlights,
    onSelectItem,
    onNavigate,
  ]);

  // Progressive below-the-fold row hydration: render first 5 rows immediately (<50ms initial paint),
  // then progressively mount remaining rows as the user scrolls or when the main thread is idle.
  const [visibleSectionCount, setVisibleSectionCount] = useState<number>(5);
  const loadMoreSentinelRef = React.useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (visibleSectionCount >= interleavedSections.length) return;
    const target = loadMoreSentinelRef.current;

    const expandBatch = () => {
      setVisibleSectionCount(prev => Math.min(interleavedSections.length, prev + 5));
    };

    let observer: IntersectionObserver | null = null;
    if (target && typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        entries => {
          if (entries.some(e => e.isIntersecting)) {
            expandBatch();
          }
        },
        { rootMargin: '500px 0px' }
      );
      observer.observe(target);
    }

    const idleTimer = window.setTimeout(expandBatch, 180);
    return () => {
      if (observer) observer.disconnect();
      window.clearTimeout(idleTimer);
    };
  }, [visibleSectionCount, interleavedSections.length]);

  const visibleSections = React.useMemo(
    () => interleavedSections.slice(0, visibleSectionCount),
    [interleavedSections, visibleSectionCount]
  );

  // Render clean dark #0a0a0c shimmer placeholder only when initial catalog is empty and still loading
  if (catalogLoading && activeCatalog.length === 0) {
    return (
      <div
        className="discover-page-container"
        style={{
          backgroundColor: '#0a0a0c',
          minHeight: '100vh',
          paddingBottom: '48px',
        }}
        aria-busy="true"
        aria-label="Loading live catalog"
      >
        <style>{`
          @keyframes flopshowShimmer {
            0% { background-position: -200% 0; }
            100% { background-position: 200% 0; }
          }
          @keyframes flopshowFadeIn {
            from { opacity: 0; }
            to { opacity: 1; }
          }
          .flopshow-skel-bar {
            background: linear-gradient(90deg, #121218 25%, #1c1c26 50%, #121218 75%);
            background-size: 200% 100%;
            animation: flopshowShimmer 1.5s infinite linear;
          }
        `}</style>

        {/* Hero Skeleton */}
        <div
          className="flopshow-skel-bar"
          style={{
            width: '100%',
            height: '480px',
            backgroundColor: '#121218',
            marginBottom: '28px',
          }}
        />

        {/* Row Skeletons */}
        {[0, 1, 2].map(rowIdx => (
          <div key={rowIdx} style={{ padding: '0 20px', maxWidth: '1400px', margin: '0 auto 30px' }}>
            <div
              className="flopshow-skel-bar"
              style={{
                width: '180px',
                height: '20px',
                borderRadius: '6px',
                marginBottom: '14px',
              }}
            />
            <div style={{ display: 'flex', gap: '12px', overflow: 'hidden' }}>
              {[0, 1, 2, 3, 4, 5].map(cardIdx => (
                <div
                  key={cardIdx}
                  className="flopshow-skel-bar"
                  style={{
                    flex: '0 0 155px',
                    height: '230px',
                    borderRadius: '10px',
                  }}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div
      className="discover-page-container"
      style={{ animation: 'flopshowFadeIn 90ms cubic-bezier(0.2, 0, 0, 1)' }}
    >
      <style>{`
        @keyframes flopshowFadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
      `}</style>
      {/* Multi-Banner Hero Carousel — Always visible on mobile & desktop above Continue Watching */}
      {heroCarouselItems.length > 0 && (
        <div
          data-testid="home-hero-carousel"
          style={{ display: 'block', width: '100%', position: 'relative' }}
        >
          <HeroBanner items={heroCarouselItems} onViewDetails={onSelectItem} />
        </div>
      )}

      {/* Dynamic Interleaved Rows and Unlimited Spotlights (Progressively Mounted) */}
      {visibleSections}
      {visibleSectionCount < interleavedSections.length && (
        <div ref={loadMoreSentinelRef} style={{ height: '16px', width: '100%' }} aria-hidden="true" />
      )}

      {/* FLOPSHOW Brand Promo Card */}
      <BrandPromoCard />
    </div>
  );
};
