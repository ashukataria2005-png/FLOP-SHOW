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

function isClassicOrSerialForHome(c: ContentItem): boolean {
  if ((c.releaseYear || 0) < 2016) {
    return true;
  }
  const genresLower = (c.genres || []).map(g => g.trim().toLowerCase());
  const catLower = (c.categoryLabel || '').toLowerCase();
  const titleLower = (c.title || '').toLowerCase();
  const descLower = (c.description || '').toLowerCase();

  if (
    genresLower.some(g =>
      g.includes('soap') ||
      g === 'tv serial' ||
      g === 'daily soap' ||
      g === 'serial' ||
      g.includes('classic serial') ||
      g.includes('natak')
    )
  ) {
    return true;
  }

  if (/\b(soap|soap opera|daily soap|tv serial|serial|classic serial|natak|doordarshan)\b/i.test(catLower)) {
    return true;
  }

  if (/\b(daily soap|tv serial|soap opera|classic serial|doordarshan)\b/i.test(`${titleLower} ${descLower}`)) {
    return true;
  }

  return false;
}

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
  const { watchProgress, catalog, catalogLoading } = useApp();
  const activeCatalog = catalog || [];
  const [spotlights, setSpotlights] = useState<ContentItem[]>(() => cachedSpotlights);
  const [homeCuration, setHomeCuration] = useState<HomeCurationState | null>(null);
  const [mainHero, setMainHero] = useState<ContentItem | null>(null);

  useEffect(() => {
    const loadCuration = () => {
      api.content.getHomeCuration().then(res => {
        if (res) setHomeCuration(res);
      }).catch(() => {});
    };
    const loadMainHero = () => {
      api.content.getHero().then(hero => {
        setMainHero(hero || null);
      }).catch(() => {});
    };
    loadCuration();
    loadMainHero();
    window.addEventListener('flopshow_home_curation_updated', loadCuration);
    window.addEventListener('flopshow_hero_updated', loadMainHero);
    return () => {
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
        } catch {}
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
    api.content.getSpotlights()
      .then(async items => {
        if (!mounted) return;
        if (items && items.length > 0) {
          cachedSpotlights = items;
          writeCachedSpotlights(items);
          setSpotlights(items);
        } else {
          try {
            const s = await api.content.getSpotlight();
            if (mounted && s) {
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
          if (mounted && s) {
            cachedSpotlights = [s];
            writeCachedSpotlights([s]);
            setSpotlights([s]);
          }
        } catch {
          // Ignore
        }
      });
    return () => { mounted = false; };
  }, []);

  // Hero Carousel: Deterministic 6-hour bucket rotation strictly across latest releases (year >= 2024)
  // Excludes pre-2024 / 1900s titles and always stays visible at the top of Home on mobile & desktop
  const sixHourBucket = Math.floor(Date.now() / (6 * 60 * 60 * 1000));

  const heroCarouselItems = React.useMemo(() => {
    const indianLangs = new Set(['hindi', 'telugu', 'tamil', 'malayalam', 'kannada', 'marathi', 'bengali', 'punjabi']);
    const modernMediaWithArt = activeCatalog.filter(
      c => !isClassicOrSerialForHome(c) && Boolean(c.backdropUrl || c.posterUrl)
    );
    const recentCatalog = modernMediaWithArt.filter(c => (c.releaseYear || 0) >= 2024);
    const fallbackPool = recentCatalog.length >= 6
      ? recentCatalog
      : modernMediaWithArt.filter(c => (c.releaseYear || 0) >= 2018).length >= 6
        ? modernMediaWithArt.filter(c => (c.releaseYear || 0) >= 2018)
        : modernMediaWithArt;

    const explicitMainHero: ContentItem | null = (() => {
      const curationHeroId = homeCuration?.mainHeroId;
      if (curationHeroId) {
        const fromCat = activeCatalog.find(c => c.id === curationHeroId);
        if (fromCat) return fromCat;
      }
      if (mainHero) {
        return activeCatalog.find(c => c.id === mainHero.id) || mainHero;
      }
      return activeCatalog.find(c => c.isHero) || null;
    })();

    const prependMainHeroAndCap = (slides: ContentItem[]): ContentItem[] => {
      const out: ContentItem[] = [];
      const seen = new Set<string>();
      if (explicitMainHero && Boolean(explicitMainHero.backdropUrl || explicitMainHero.posterUrl)) {
        seen.add(explicitMainHero.id);
        out.push(explicitMainHero);
      }
      for (const s of slides) {
        if (!s || seen.has(s.id)) continue;
        seen.add(s.id);
        out.push(s);
        if (out.length >= 6) break;
      }
      return out.slice(0, 6);
    };

    const backendCarouselIds =
      Array.isArray(homeCuration?.heroCarouselIds) && homeCuration.heroCarouselIds.length > 0
        ? homeCuration.heroCarouselIds
        : homeCuration?.rows?.hero?.pinnedIds;

    if (backendCarouselIds && backendCarouselIds.length > 0) {
      const selectedList: ContentItem[] = [];
      const seen = new Set<string>();
      for (const id of backendCarouselIds) {
        const found = activeCatalog.find(c => c.id === id);
        if (found && !seen.has(found.id)) {
          seen.add(found.id);
          selectedList.push(found);
          if (selectedList.length >= 6) break;
        }
      }
      if (selectedList.length > 0) {
        return prependMainHeroAndCap(selectedList);
      }
    }

    // Fallback to localStorage carouselIds only before live backend curation loads
    if (!homeCuration && carouselIds.length > 0) {
      const selectedList: ContentItem[] = [];
      const seen = new Set<string>();
      for (const id of carouselIds) {
        const found = activeCatalog.find(c => c.id === id && (c.releaseYear || 0) >= 2020);
        if (found && !seen.has(found.id)) {
          seen.add(found.id);
          selectedList.push(found);
          if (selectedList.length >= 6) break;
        }
      }
      if (selectedList.length > 0) {
        return prependMainHeroAndCap(selectedList);
      }
    }

    const useImdbTop100Pool = homeCuration?.heroShuffleMode === 'imdb_top_100';
    const sortedPool = useImdbTop100Pool
      ? [...modernMediaWithArt]
          .sort((a, b) => (b.rating || 0) - (a.rating || 0) || (b.releaseYear || 0) - (a.releaseYear || 0))
          .slice(0, 100)
      : [...fallbackPool].sort((a, b) => {
          if ((b.releaseYear || 0) !== (a.releaseYear || 0)) {
            return (b.releaseYear || 0) - (a.releaseYear || 0);
          }
          const aIndian = indianLangs.has((a.language || '').toLowerCase()) ? 1 : 0;
          const bIndian = indianLangs.has((b.language || '').toLowerCase()) ? 1 : 0;
          if (bIndian !== aIndian) return bIndian - aIndian;
          return (b.rating || 0) - (a.rating || 0);
        });

    const sortedRecent = homeCuration?.rows?.hero?.shuffleSeed
      ? deterministicShuffle(sortedPool.slice(0, useImdbTop100Pool ? 100 : 30), homeCuration.rows.hero.shuffleSeed)
      : sortedPool;

    const pool = sortedRecent.slice(0, useImdbTop100Pool ? 100 : 30);
    if (pool.length === 0) {
      return explicitMainHero ? [explicitMainHero] : [];
    }

    const slideCount = Math.min(6, pool.length);
    const startOffset = homeCuration?.rows?.hero?.shuffleSeed ? 0 : (sixHourBucket * slideCount) % pool.length;
    const rotated: ContentItem[] = [];
    for (let i = 0; i < slideCount; i++) {
      rotated.push(pool[(startOffset + i) % pool.length]);
    }
    return prependMainHeroAndCap(rotated);
  }, [activeCatalog, carouselIds, sixHourBucket, homeCuration, mainHero]);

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

    // Keep Home feeds focused on modern OTT/cinema (>= 2016) & exclude classic Indian TV serials/soaps (still 100% searchable)
    const homeCatalog = activeCatalog.filter(c => !isClassicOrSerialForHome(c));
    const prioritizedHome = [...homeCatalog].sort((a, b) => {
      const aModernOtt = (a.releaseYear || 0) >= 2018 ? 1 : 0;
      const bModernOtt = (b.releaseYear || 0) >= 2018 ? 1 : 0;
      if (bModernOtt !== aModernOtt) return bModernOtt - aModernOtt;
      const aRecentIndian = ((a.releaseYear || 0) >= 2022 && isStrictlyIndianOrigin(a)) ? 1 : 0;
      const bRecentIndian = ((b.releaseYear || 0) >= 2022 && isStrictlyIndianOrigin(b)) ? 1 : 0;
      if (bRecentIndian !== aRecentIndian) return bRecentIndian - aRecentIndian;
      if ((b.releaseYear || 0) !== (a.releaseYear || 0)) return (b.releaseYear || 0) - (a.releaseYear || 0);
      return (b.rating || 0) - (a.rating || 0);
    });

    const rated = [...prioritizedHome]
      .filter(c => typeof c.rating === 'number' && c.rating >= 7.8)
      .sort((a, b) => (b.rating || 0) - (a.rating || 0));

    const indian = prioritizedHome.filter(isStrictlyIndianOrigin);
    const recentIndianReleasesPool = indian.filter(c => (c.releaseYear || 0) >= 2022);
    const indianSeriesOnlyPool = indian.filter(c => c.type === 'series');
    const recentIndianSeriesPool = indianSeriesOnlyPool.filter(c => (c.releaseYear || 0) >= 2022);

    const intl = prioritizedHome.filter(c => {
      const lang = (c.language || '').toLowerCase();
      return !isStrictlyIndianOrigin(c) && lang !== 'english' && lang !== '';
    });

    const applyRowCuration = (rowKey: string, list: ContentItem[]): ContentItem[] => {
      const rowCfg = homeCuration?.rows?.[rowKey];
      if (!rowCfg) return list;
      let ordered = list;
      if (rowCfg.shuffleSeed) {
        ordered = deterministicShuffle(ordered, rowCfg.shuffleSeed);
      }
      if (Array.isArray(rowCfg.pinnedIds) && rowCfg.pinnedIds.length > 0) {
        const pinned: ContentItem[] = [];
        const pinnedSet = new Set<string>();
        for (const pid of rowCfg.pinnedIds) {
          const found = activeCatalog.find(c => c.id === pid);
          if (found && !pinnedSet.has(found.id)) {
            pinnedSet.add(found.id);
            pinned.push(found);
          }
        }
        return [...pinned, ...ordered.filter(i => !pinnedSet.has(i.id))];
      }
      return ordered;
    };

    // Build "New Indian Releases" first (strictly Indian origin), then exclude its visible IDs from "Latest Indian Web Series"
    const curatedNewIndianRaw = applyRowCuration(
      'latest_indian_movies',
      recentIndianReleasesPool.length > 0 ? recentIndianReleasesPool : indian
    ).filter(isStrictlyIndianOrigin);
    const newIndianReleaseIds = new Set(curatedNewIndianRaw.slice(0, 24).map(item => item.id));

    const curatedIndianSeriesRaw = applyRowCuration(
      'latest_indian_series',
      recentIndianSeriesPool.length > 0 ? recentIndianSeriesPool : indianSeriesOnlyPool
    ).filter(
      item =>
        item.type === 'series' &&
        isStrictlyIndianOrigin(item) &&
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
      if (hit && !trendingTop3Set.has(hit.id)) {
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
    const trending = [...trendingTop3Ordered, ...baseTrendingRest].slice(0, 24);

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
          if (found && !seen.has(found.id)) {
            seen.add(found.id);
            picked.push(found);
          }
        }
        if (picked.length > 0) {
          if (picked.length < 10) {
            for (const c of prioritizedHome) {
              if (picked.length >= 10) break;
              if (!seen.has(c.id)) {
                seen.add(c.id);
                picked.push(c);
              }
            }
          }
          return picked.slice(0, 10);
        }
      }
      if (top10RowCfg && top10RowCfg.shuffleSeed > 0) {
        return applyRowCuration('top10', prioritizedHome.slice(0, 20)).slice(0, 10);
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
      spidermanItems: applyRowCuration('collection_spiderman', byGenre(prioritizedHome, 'Spider-Man')),
      marvelItems: applyRowCuration('collection_marvel', byGenre(prioritizedHome, 'Marvel')),
      dcItems: applyRowCuration('collection_dc', byGenre(prioritizedHome, 'DC')),
      hboItems: applyRowCuration('collection_hbo', byGenre(prioritizedHome, 'HBO')),
      warnerBrosItems: applyRowCuration('collection_warner', byGenre(prioritizedHome, 'Warner Bros.')),
      universalItems: applyRowCuration('collection_universal', byGenre(prioritizedHome, 'Universal Pictures')),
      sonyItems: applyRowCuration('collection_sony', byGenre(prioritizedHome, 'Sony Pictures')),
      paramountItems: applyRowCuration('collection_paramount', byGenre(prioritizedHome, 'Paramount Pictures')),
      disneyItems: applyRowCuration('collection_disney', byGenre(prioritizedHome, 'Disney')),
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

  const isRowHidden = (rowKey: string): boolean => Boolean(homeCuration?.rows?.[rowKey]?.hidden);
  const getRowTitle = (rowKey: string, defaultTitle: string): string => {
    const custom = homeCuration?.rows?.[rowKey]?.label;
    return custom && custom.trim() ? custom.trim() : defaultTitle;
  };

  // Build Home category rows in Admin-curated order (default fallback order preserved)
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

  const rowSectionMap: Record<string, React.ReactNode> = {};

  if (!isRowHidden('latest_indian_series') && latestIndianSeries.length > 0) {
    rowSectionMap.latest_indian_series = (
      <ContentSection
        key="latest-indian-series"
        categoryLabel="TRENDING IN INDIA • 2022–2026"
        title={getRowTitle('latest_indian_series', 'Latest Indian Web Series')}
        items={latestIndianSeries}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('series')}
      />
    );
  }

  if (!isRowHidden('latest_indian_movies') && latestIndianMovies.length > 0) {
    rowSectionMap.latest_indian_movies = (
      <ContentSection
        key="latest-indian-movies"
        categoryLabel="NEW BOLLYWOOD & REGIONAL • 2022–2026"
        title={getRowTitle('latest_indian_movies', 'New Indian Releases')}
        items={latestIndianMovies}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('movies')}
      />
    );
  }

  if (!isRowHidden('free') && freeItems.length > 0) {
    rowSectionMap.free = (
      <ContentSection
        key="free-content"
        categoryLabel="100% FREE • WATCH WITHOUT SUBSCRIPTION"
        title={getRowTitle('free', 'Free Movies & Series')}
        items={freeItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search', 'free')}
      />
    );
  }

  if (!isRowHidden('trending') && trendingItems.length > 0) {
    rowSectionMap.trending = (
      <ContentSection
        key="trending"
        categoryLabel="WHAT EVERYONE IS WATCHING"
        title={getRowTitle('trending', 'Trending Right Now')}
        items={trendingItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search')}
      />
    );
  }

  if (!isRowHidden('top_rated') && topRated.length > 0) {
    rowSectionMap.top_rated = (
      <ContentSection
        key="top-rated"
        categoryLabel="HIGHEST RATED"
        title={getRowTitle('top_rated', 'Top Rated Titles')}
        items={topRated}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search')}
      />
    );
  }

  if (!isRowHidden('new_releases') && newReleases.length > 0) {
    rowSectionMap.new_releases = (
      <ContentSection
        key="new-releases"
        categoryLabel="FRESH OFF THE LENS"
        title={getRowTitle('new_releases', 'New & Recently Added')}
        items={newReleases}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search')}
      />
    );
  }

  if (!isRowHidden('movies_all') && movieItems.length > 0) {
    rowSectionMap.movies_all = (
      <ContentSection
        key="popular-movies"
        categoryLabel="BLOCKBUSTER FILMS"
        title={getRowTitle('movies_all', 'Popular Movies')}
        items={movieItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search')}
      />
    );
  }

  if (!isRowHidden('collection_spiderman') && spidermanItems.length > 0) {
    rowSectionMap.collection_spiderman = (
      <ContentSection
        key="collection-spiderman"
        categoryLabel="SPIDER-MAN FRANCHISE • ALL ERAS & MULTIVERSE"
        title={getRowTitle('collection_spiderman', 'Spider-Man Collection')}
        items={spidermanItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search', 'Spider-Man')}
      />
    );
  }

  if (!isRowHidden('genre_action') && actionItems.length > 0) {
    rowSectionMap.genre_action = (
      <ContentSection
        key="genre-action"
        categoryLabel="GENRE"
        title={getRowTitle('genre_action', 'Action & Adrenaline')}
        items={actionItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search', 'Action')}
      />
    );
  }

  if (!isRowHidden('series_all') && seriesItems.length > 0) {
    rowSectionMap.series_all = (
      <ContentSection
        key="popular-series"
        categoryLabel="BINGE-WORTHY"
        title={getRowTitle('series_all', 'Popular Series')}
        items={seriesItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search')}
      />
    );
  }

  if (!isRowHidden('collection_marvel') && marvelItems.length > 0) {
    rowSectionMap.collection_marvel = (
      <ContentSection
        key="collection-marvel"
        categoryLabel="MARVEL STUDIOS • MCU & HEROES"
        title={getRowTitle('collection_marvel', 'Marvel Universe Collection')}
        items={marvelItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search', 'Marvel')}
      />
    );
  }

  if (!isRowHidden('genre_thriller') && thrillerItems.length > 0) {
    rowSectionMap.genre_thriller = (
      <ContentSection
        key="genre-thriller"
        categoryLabel="GENRE"
        title={getRowTitle('genre_thriller', 'Gripping Thrillers')}
        items={thrillerItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search', 'Thriller')}
      />
    );
  }

  if (!isRowHidden('collection_dc') && dcItems.length > 0) {
    rowSectionMap.collection_dc = (
      <ContentSection
        key="collection-dc"
        categoryLabel="DC STUDIOS • DARK KNIGHT & METAHUMANS"
        title={getRowTitle('collection_dc', 'DC Universe Collection')}
        items={dcItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search', 'DC')}
      />
    );
  }

  if (!isRowHidden('genre_comedy') && comedyItems.length > 0) {
    rowSectionMap.genre_comedy = (
      <ContentSection
        key="genre-comedy"
        categoryLabel="GENRE"
        title={getRowTitle('genre_comedy', 'Comedy & Laughs')}
        items={comedyItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search', 'Comedy')}
      />
    );
  }

  if (!isRowHidden('genre_crime') && crimeItems.length > 0) {
    rowSectionMap.genre_crime = (
      <ContentSection
        key="genre-crime"
        categoryLabel="GENRE"
        title={getRowTitle('genre_crime', 'Crime & Underworld')}
        items={crimeItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search', 'Crime')}
      />
    );
  }

  if (!isRowHidden('collection_warner') && warnerBrosItems.length > 0) {
    rowSectionMap.collection_warner = (
      <ContentSection
        key="collection-warner"
        categoryLabel="WARNER BROS. • TIMELESS BLOCKBUSTERS & LEGENDS"
        title={getRowTitle('collection_warner', 'Warner Bros. Collection')}
        items={warnerBrosItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search', 'Warner Bros.')}
      />
    );
  }

  if (!isRowHidden('genre_scifi') && sciFiItems.length > 0) {
    rowSectionMap.genre_scifi = (
      <ContentSection
        key="genre-scifi"
        categoryLabel="GENRE"
        title={getRowTitle('genre_scifi', 'Sci-Fi & Future Worlds')}
        items={sciFiItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search', 'Sci-Fi')}
      />
    );
  }

  if (!isRowHidden('genre_drama') && dramaItems.length > 0) {
    rowSectionMap.genre_drama = (
      <ContentSection
        key="genre-drama"
        categoryLabel="GENRE"
        title={getRowTitle('genre_drama', 'Drama')}
        items={dramaItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search', 'Drama')}
      />
    );
  }

  if (!isRowHidden('collection_hbo') && hboItems.length > 0) {
    rowSectionMap.collection_hbo = (
      <ContentSection
        key="collection-hbo"
        categoryLabel="HBO ORIGINALS • PRESTIGE TELEVISION & CINEMA"
        title={getRowTitle('collection_hbo', 'HBO Collection')}
        items={hboItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search', 'HBO')}
      />
    );
  }

  if (!isRowHidden('collection_universal') && universalItems.length > 0) {
    rowSectionMap.collection_universal = (
      <ContentSection
        key="collection-universal"
        categoryLabel="UNIVERSAL PICTURES • ICONIC CINEMA & TELEVISION"
        title={getRowTitle('collection_universal', 'Universal Pictures Collection')}
        items={universalItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search', 'Universal Pictures')}
      />
    );
  }

  if (!isRowHidden('genre_fantasy') && fantasyItems.length > 0) {
    rowSectionMap.genre_fantasy = (
      <ContentSection
        key="genre-fantasy"
        categoryLabel="GENRE"
        title={getRowTitle('genre_fantasy', 'Fantasy & Adventure')}
        items={fantasyItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search', 'Fantasy')}
      />
    );
  }

  if (!isRowHidden('genre_romance') && romanceItems.length > 0) {
    rowSectionMap.genre_romance = (
      <ContentSection
        key="genre-romance"
        categoryLabel="GENRE"
        title={getRowTitle('genre_romance', 'Romance & Heartfelt')}
        items={romanceItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search', 'Romance')}
      />
    );
  }

  if (!isRowHidden('collection_sony') && sonyItems.length > 0) {
    rowSectionMap.collection_sony = (
      <ContentSection
        key="collection-sony"
        categoryLabel="SONY PICTURES • COLUMBIA & TRISTAR CLASSICS"
        title={getRowTitle('collection_sony', 'Sony Pictures Collection')}
        items={sonyItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search', 'Sony Pictures')}
      />
    );
  }

  if (!isRowHidden('genre_mystery') && mysteryItems.length > 0) {
    rowSectionMap.genre_mystery = (
      <ContentSection
        key="genre-mystery"
        categoryLabel="GENRE"
        title={getRowTitle('genre_mystery', 'Mystery & Suspense')}
        items={mysteryItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search', 'Mystery')}
      />
    );
  }

  if (!isRowHidden('genre_horror') && horrorItems.length > 0) {
    rowSectionMap.genre_horror = (
      <ContentSection
        key="genre-horror"
        categoryLabel="GENRE"
        title={getRowTitle('genre_horror', 'Horror & Supernatural')}
        items={horrorItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search', 'Horror')}
      />
    );
  }

  if (!isRowHidden('collection_paramount') && paramountItems.length > 0) {
    rowSectionMap.collection_paramount = (
      <ContentSection
        key="collection-paramount"
        categoryLabel="PARAMOUNT PICTURES • TIMELESS HOLLYWOOD"
        title={getRowTitle('collection_paramount', 'Paramount Pictures Collection')}
        items={paramountItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search', 'Paramount Pictures')}
      />
    );
  }

  if (!isRowHidden('collection_disney') && disneyItems.length > 0) {
    rowSectionMap.collection_disney = (
      <ContentSection
        key="collection-disney"
        categoryLabel="DISNEY • ANIMATION, MAGIC & SAGA"
        title={getRowTitle('collection_disney', 'Disney Collection')}
        items={disneyItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search', 'Disney')}
      />
    );
  }

  if (!isRowHidden('desi_indian') && indianItems.length > 0) {
    rowSectionMap.desi_indian = (
      <ContentSection
        key="desi-indian"
        categoryLabel="DESI STORIES"
        title={getRowTitle('desi_indian', 'Indian Cinema')}
        items={indianItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search')}
      />
    );
  }

  if (!isRowHidden('world_cinema') && intlItems.length > 0) {
    rowSectionMap.world_cinema = (
      <ContentSection
        key="world-cinema"
        categoryLabel="WORLD CINEMA"
        title={getRowTitle('world_cinema', 'International Movies & Series')}
        items={intlItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search')}
      />
    );
  }

  const effectiveRowOrder = Array.from(
    new Set([...(homeCuration?.rowOrder || []), ...DEFAULT_HOME_ROW_ORDER])
  );

  const contentRows: React.ReactNode[] = [];
  if (inProgressItems.length > 0) {
    contentRows.push(
      <ContentSection
        key="continue-watching"
        categoryLabel="IN PROGRESS"
        title="Continue Watching"
        items={inProgressItems}
        onSelect={handleResumeContinueWatching}
        onSeeAll={() => onNavigate('library')}
      />
    );
  }

  for (const rowKey of effectiveRowOrder) {
    if (rowSectionMap[rowKey]) {
      contentRows.push(rowSectionMap[rowKey]);
    }
  }

  // Insert "Only on FlopShow" Tall Poster Row midway cleanly
  const tallInsertIdx = Math.min(8, contentRows.length);
  contentRows.splice(
    tallInsertIdx,
    0,
    <OnlyOnFlopshowRow
      key="only-on-flopshow-tall-posters"
      catalog={modernHomeCatalog}
      onSelect={onSelectItem}
    />
  );

  // ── Dynamic Placement of Top 10 Row based on Admin Configured Position ───
  const resolvedTop10Pos =
    typeof homeCuration?.top10PositionIndex === 'number' && homeCuration.top10PositionIndex >= 0
      ? homeCuration.top10PositionIndex
      : top10PositionIndex;
  if (!isRowHidden('top10')) {
    const safeTop10Index = Math.min(Math.max(0, resolvedTop10Pos), contentRows.length);
    contentRows.splice(
      safeTop10Index,
      0,
      <Top10Row key="top10-daily-row" catalog={modernHomeCatalog} onSelect={onSelectItem} overrideItems={top10CuratedOverride} />
    );

    // ── Elevated Telegram Promo Card directly after Top 10 Row ─────────────────
    const safeTelegramIndex = Math.min(safeTop10Index + 1, contentRows.length);
    contentRows.splice(
      safeTelegramIndex,
      0,
      <TelegramPromoCard key="telegram-channel-promo-card" />
    );
  } else {
    contentRows.splice(
      Math.min(1, contentRows.length),
      0,
      <TelegramPromoCard key="telegram-channel-promo-card" />
    );
  }

  // Interleave Spotlights with exact rule:
  // - Spotlight #1 appears after the 3rd normal row (rowIndex === 2)
  // - Every subsequent spotlight appears with two normal rows between consecutive spotlights
  // (Spotlight #1 -> 2 rows -> Spotlight #2 -> 2 rows -> Spotlight #3 -> ...)
  // - Any remaining spotlights placed naturally after available rows without losing them.
  const interleavedSections: React.ReactNode[] = [];
  let spotlightIndex = 0;

  for (let rowIndex = 0; rowIndex < contentRows.length; rowIndex++) {
    interleavedSections.push(contentRows[rowIndex]);

    // Check if a spotlight should be inserted after this row
    if (
      spotlightIndex < spotlights.length &&
      rowIndex === 2 + spotlightIndex * 2
    ) {
      const spot = spotlights[spotlightIndex];
      interleavedSections.push(
        <CinematicSpotlight
          key={`cinematic-spotlight-${spot.id}-${spotlightIndex}`}
          item={spot}
          onViewDetails={onSelectItem}
        />
      );
      spotlightIndex++;
    }
  }

  // If there are more Spotlights than available row insertion points,
  // place remaining Spotlights naturally after the available rows without losing them.
  while (spotlightIndex < spotlights.length) {
    const spot = spotlights[spotlightIndex];
    interleavedSections.push(
      <CinematicSpotlight
        key={`cinematic-spotlight-overflow-${spot.id}-${spotlightIndex}`}
        item={spot}
        onViewDetails={onSelectItem}
      />
    );
    spotlightIndex++;
  }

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

      {/* Dynamic Interleaved Rows and Unlimited Spotlights */}
      {interleavedSections}

      {/* FLOPSHOW Brand Promo Card */}
      <BrandPromoCard />
    </div>
  );
};
