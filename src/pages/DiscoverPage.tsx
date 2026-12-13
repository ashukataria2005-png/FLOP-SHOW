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
  updatedAt: string;
}

interface HomeCurationState {
  rows: Record<string, HomeCurationRowState>;
  heroAutoRotate24h?: boolean;
  heroShuffleMode?: 'imdb_top_100' | 'random';
  heroLastRotatedAt?: string | null;
  updatedAt: string;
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

  useEffect(() => {
    const loadCuration = () => {
      api.content.getHomeCuration().then(res => {
        if (res) setHomeCuration(res);
      }).catch(() => {});
    };
    loadCuration();
    window.addEventListener('flopshow_home_curation_updated', loadCuration);
    return () => window.removeEventListener('flopshow_home_curation_updated', loadCuration);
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
    const recentCatalog = activeCatalog.filter(
      c => (c.releaseYear || 0) >= 2024 && Boolean(c.backdropUrl || c.posterUrl)
    );
    const fallbackPool = recentCatalog.length >= 6
      ? recentCatalog
      : activeCatalog.filter(c => (c.releaseYear || 0) >= 2020 && Boolean(c.backdropUrl || c.posterUrl));

    const curationHeroRow = homeCuration?.rows?.hero;
    if (curationHeroRow && Array.isArray(curationHeroRow.pinnedIds) && curationHeroRow.pinnedIds.length > 0) {
      const selectedList: ContentItem[] = [];
      const seen = new Set<string>();
      for (const id of curationHeroRow.pinnedIds) {
        const found = activeCatalog.find(c => c.id === id);
        if (found && !seen.has(found.id)) {
          seen.add(found.id);
          selectedList.push(found);
          if (selectedList.length >= 6) break;
        }
      }
      if (selectedList.length > 0) {
        return selectedList.slice(0, 6);
      }
    }

    // Manual admin overrides (only include recent >= 2020 titles, strictly max 6)
    if (carouselIds.length > 0) {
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
        return selectedList.slice(0, 6);
      }
    }

    const useImdbTop100Pool = homeCuration?.heroShuffleMode === 'imdb_top_100';
    const sortedPool = useImdbTop100Pool
      ? [...activeCatalog]
          .filter(c => Boolean(c.backdropUrl || c.posterUrl))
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

    const sortedRecent = curationHeroRow?.shuffleSeed
      ? deterministicShuffle(sortedPool.slice(0, useImdbTop100Pool ? 100 : 30), curationHeroRow.shuffleSeed)
      : sortedPool;

    const pool = sortedRecent.slice(0, useImdbTop100Pool ? 100 : 30);
    if (pool.length === 0) return [];

    const slideCount = Math.min(6, pool.length);
    const startOffset = curationHeroRow?.shuffleSeed ? 0 : (sixHourBucket * slideCount) % pool.length;
    const rotated: ContentItem[] = [];
    for (let i = 0; i < slideCount; i++) {
      rotated.push(pool[(startOffset + i) % pool.length]);
    }
    return rotated.slice(0, 6);
  }, [activeCatalog, carouselIds, sixHourBucket, homeCuration]);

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
    const indianLanguages = ['hindi', 'telugu', 'tamil', 'malayalam', 'marathi', 'punjabi', 'kannada', 'bengali'];
    const isIndianItem = (c: ContentItem) => indianLanguages.includes((c.language || '').toLowerCase());

    // Keep Home feeds focused on modern cinema (>= 2000) so pre-2000 titles don't clutter carousels
    const homeCatalog = activeCatalog.filter(c => (c.releaseYear || 0) >= 2000);
    const prioritizedHome = [...homeCatalog].sort((a, b) => {
      const aRecentIndian = ((a.releaseYear || 0) >= 2022 && isIndianItem(a)) ? 1 : 0;
      const bRecentIndian = ((b.releaseYear || 0) >= 2022 && isIndianItem(b)) ? 1 : 0;
      if (bRecentIndian !== aRecentIndian) return bRecentIndian - aRecentIndian;
      if ((b.releaseYear || 0) !== (a.releaseYear || 0)) return (b.releaseYear || 0) - (a.releaseYear || 0);
      return (b.rating || 0) - (a.rating || 0);
    });

    const trending1 = prioritizedHome.find(c => c.trendingPosition === 1);
    const trending = [
      ...(trending1 ? [trending1] : []),
      ...prioritizedHome.filter(c => c.id !== trending1?.id).slice(0, 20)
    ];

    const rated = [...prioritizedHome]
      .filter(c => typeof c.rating === 'number' && c.rating >= 7.8)
      .sort((a, b) => (b.rating || 0) - (a.rating || 0));

    const indian = prioritizedHome.filter(isIndianItem);
    const recentIndianSeries = indian.filter(c => c.type === 'series' && (c.releaseYear || 0) >= 2022);
    const recentIndianMovies = indian.filter(c => c.type === 'movie' && (c.releaseYear || 0) >= 2022);

    const intl = prioritizedHome.filter(c => {
      const lang = (c.language || '').toLowerCase();
      return !indianLanguages.includes(lang) && lang !== 'english' && lang !== '';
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

    const top10RowCfg = homeCuration?.rows?.top10;
    const curatedTop10Override =
      top10RowCfg && (top10RowCfg.pinnedIds?.length > 0 || top10RowCfg.shuffleSeed > 0)
        ? applyRowCuration('top10', prioritizedHome.slice(0, 20)).slice(0, 10)
        : undefined;

    return {
      top10CuratedOverride: curatedTop10Override,
      trendingItems: applyRowCuration('trending', trending),
      latestIndianSeries: applyRowCuration('latest_indian_series', recentIndianSeries.length > 0 ? recentIndianSeries : indian.filter(c => c.type === 'series')),
      latestIndianMovies: applyRowCuration('latest_indian_movies', recentIndianMovies.length > 0 ? recentIndianMovies : indian.filter(c => c.type === 'movie')),
      topRated: applyRowCuration('top_rated', rated),
      actionItems: byGenre(prioritizedHome, 'Action'),
      comedyItems: byGenre(prioritizedHome, 'Comedy'),
      thrillerItems: byGenre(prioritizedHome, 'Thriller'),
      crimeItems: byGenre(prioritizedHome, 'Crime'),
      dramaItems: byGenre(prioritizedHome, 'Drama'),
      sciFiItems: byGenre(prioritizedHome, 'Sci-Fi', 'Science Fiction', 'Sci Fi'),
      romanceItems: byGenre(prioritizedHome, 'Romance'),
      horrorItems: byGenre(prioritizedHome, 'Horror'),
      fantasyItems: byGenre(prioritizedHome, 'Fantasy', 'Adventure'),
      mysteryItems: byGenre(prioritizedHome, 'Mystery'),
      movieItems: applyRowCuration('movies_all', prioritizedHome.filter(c => c.type === 'movie')),
      seriesItems: applyRowCuration('series_all', prioritizedHome.filter(c => c.type === 'series')),
      spidermanItems: byGenre(prioritizedHome, 'Spider-Man'),
      marvelItems: byGenre(prioritizedHome, 'Marvel'),
      dcItems: byGenre(prioritizedHome, 'DC'),
      hboItems: byGenre(prioritizedHome, 'HBO'),
      warnerBrosItems: byGenre(prioritizedHome, 'Warner Bros.'),
      universalItems: byGenre(prioritizedHome, 'Universal Pictures'),
      sonyItems: byGenre(prioritizedHome, 'Sony Pictures'),
      paramountItems: byGenre(prioritizedHome, 'Paramount Pictures'),
      disneyItems: byGenre(prioritizedHome, 'Disney'),
      newReleases: applyRowCuration(
        'new_releases',
        [...prioritizedHome]
          .filter(c => (c.releaseYear || 0) >= 2024)
          .sort((a, b) => (b.releaseYear || 0) - (a.releaseYear || 0))
      ),
      indianItems: indian,
      intlItems: intl,
      freeItems: applyRowCuration('free', prioritizedHome.filter(c => c.isFree || c.price === 0))
    };
  }, [activeCatalog, homeCuration]);

  // Collect all active catalog content rows in order (Latest Indian Content prioritized at top)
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

  if (latestIndianSeries.length > 0) {
    contentRows.push(
      <ContentSection
        key="latest-indian-series"
        categoryLabel="TRENDING IN INDIA • 2022–2026"
        title="Latest Indian Web Series"
        items={latestIndianSeries}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('series')}
      />
    );
  }

  if (latestIndianMovies.length > 0) {
    contentRows.push(
      <ContentSection
        key="latest-indian-movies"
        categoryLabel="NEW BOLLYWOOD & REGIONAL • 2022–2026"
        title="New Indian Releases"
        items={latestIndianMovies}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('movies')}
      />
    );
  }

  if (freeItems.length > 0) {
    contentRows.push(
      <ContentSection
        key="free-content"
        categoryLabel="100% FREE • WATCH WITHOUT SUBSCRIPTION"
        title="Free Movies & Series"
        items={freeItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search', 'free')}
      />
    );
  }

  if (trendingItems.length > 0) {
    contentRows.push(
      <ContentSection
        key="trending"
        categoryLabel="WHAT EVERYONE IS WATCHING"
        title="Trending Right Now"
        items={trendingItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search')}
      />
    );
  }

  if (topRated.length > 0) {
    contentRows.push(
      <ContentSection
        key="top-rated"
        categoryLabel="HIGHEST RATED"
        title="Top Rated Titles"
        items={topRated}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search')}
      />
    );
  }

  if (newReleases.length > 0) {
    contentRows.push(
      <ContentSection
        key="new-releases"
        categoryLabel="FRESH OFF THE LENS"
        title="New & Recently Added"
        items={newReleases}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search')}
      />
    );
  }

  if (movieItems.length > 0) {
    contentRows.push(
      <ContentSection
        key="popular-movies"
        categoryLabel="BLOCKBUSTER FILMS"
        title="Popular Movies"
        items={movieItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search')}
      />
    );
  }

  // ── Studio 1: Spider-Man Collection ─────────────────────────────────────────
  if (spidermanItems.length > 0) {
    contentRows.push(
      <ContentSection
        key="collection-spiderman"
        categoryLabel="SPIDER-MAN FRANCHISE • ALL ERAS & MULTIVERSE"
        title="Spider-Man Collection"
        items={spidermanItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search', 'Spider-Man')}
      />
    );
  }

  // ── Genre 1: Action ─────────────────────────────────────────────────────────
  if (actionItems.length > 0) {
    contentRows.push(
      <ContentSection
        key="genre-action"
        categoryLabel="GENRE"
        title="Action & Adrenaline"
        items={actionItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search', 'Action')}
      />
    );
  }

  if (seriesItems.length > 0) {
    contentRows.push(
      <ContentSection
        key="popular-series"
        categoryLabel="BINGE-WORTHY"
        title="Popular Series"
        items={seriesItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search')}
      />
    );
  }

  // ── Studio 2: Marvel Universe ───────────────────────────────────────────────
  if (marvelItems.length > 0) {
    contentRows.push(
      <ContentSection
        key="collection-marvel"
        categoryLabel="MARVEL STUDIOS • MCU & HEROES"
        title="Marvel Universe Collection"
        items={marvelItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search', 'Marvel')}
      />
    );
  }

  // ── Genre 2: Thriller ───────────────────────────────────────────────────────
  if (thrillerItems.length > 0) {
    contentRows.push(
      <ContentSection
        key="genre-thriller"
        categoryLabel="GENRE"
        title="Gripping Thrillers"
        items={thrillerItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search', 'Thriller')}
      />
    );
  }

  // ── Studio 3: DC Universe ───────────────────────────────────────────────────
  if (dcItems.length > 0) {
    contentRows.push(
      <ContentSection
        key="collection-dc"
        categoryLabel="DC STUDIOS • DARK KNIGHT & METAHUMANS"
        title="DC Universe Collection"
        items={dcItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search', 'DC')}
      />
    );
  }

  // ── Genre 3: Comedy ─────────────────────────────────────────────────────────
  if (comedyItems.length > 0) {
    contentRows.push(
      <ContentSection
        key="genre-comedy"
        categoryLabel="GENRE"
        title="Comedy & Laughs"
        items={comedyItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search', 'Comedy')}
      />
    );
  }

  // ── Genre 4: Crime ──────────────────────────────────────────────────────────
  if (crimeItems.length > 0) {
    contentRows.push(
      <ContentSection
        key="genre-crime"
        categoryLabel="GENRE"
        title="Crime & Underworld"
        items={crimeItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search', 'Crime')}
      />
    );
  }

  // ── Studio 4: Warner Bros. ──────────────────────────────────────────────────
  if (warnerBrosItems.length > 0) {
    contentRows.push(
      <ContentSection
        key="collection-warner"
        categoryLabel="WARNER BROS. • TIMELESS BLOCKBUSTERS & LEGENDS"
        title="Warner Bros. Collection"
        items={warnerBrosItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search', 'Warner Bros.')}
      />
    );
  }

  // ── Genre 5: Sci-Fi ─────────────────────────────────────────────────────────
  if (sciFiItems.length > 0) {
    contentRows.push(
      <ContentSection
        key="genre-scifi"
        categoryLabel="GENRE"
        title="Sci-Fi & Future Worlds"
        items={sciFiItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search', 'Sci-Fi')}
      />
    );
  }

  // ── Genre 6: Drama ──────────────────────────────────────────────────────────
  if (dramaItems.length > 0) {
    contentRows.push(
      <ContentSection
        key="genre-drama"
        categoryLabel="GENRE"
        title="Drama"
        items={dramaItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search', 'Drama')}
      />
    );
  }

  // ── "Only on FlopShow" Tall Poster Row (5-7 genre sections down) ────────────
  contentRows.push(
    <OnlyOnFlopshowRow
      key="only-on-flopshow-tall-posters"
      catalog={activeCatalog}
      onSelect={onSelectItem}
    />
  );

  // ── Studio 5: HBO ───────────────────────────────────────────────────────────
  if (hboItems.length > 0) {
    contentRows.push(
      <ContentSection
        key="collection-hbo"
        categoryLabel="HBO ORIGINALS • PRESTIGE TELEVISION & CINEMA"
        title="HBO Collection"
        items={hboItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search', 'HBO')}
      />
    );
  }

  // ── Studio 6: Universal Pictures ───────────────────────────────────────────
  if (universalItems.length > 0) {
    contentRows.push(
      <ContentSection
        key="collection-universal"
        categoryLabel="UNIVERSAL PICTURES • ICONIC CINEMA & TELEVISION"
        title="Universal Pictures Collection"
        items={universalItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search', 'Universal Pictures')}
      />
    );
  }

  // ── Genre 7: Fantasy & Adventure ────────────────────────────────────────────
  if (fantasyItems.length > 0) {
    contentRows.push(
      <ContentSection
        key="genre-fantasy"
        categoryLabel="GENRE"
        title="Fantasy & Adventure"
        items={fantasyItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search', 'Fantasy')}
      />
    );
  }

  // ── Genre 8: Romance ────────────────────────────────────────────────────────
  if (romanceItems.length > 0) {
    contentRows.push(
      <ContentSection
        key="genre-romance"
        categoryLabel="GENRE"
        title="Romance & Heartfelt"
        items={romanceItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search', 'Romance')}
      />
    );
  }

  // ── Studio 7: Sony Pictures ─────────────────────────────────────────────────
  if (sonyItems.length > 0) {
    contentRows.push(
      <ContentSection
        key="collection-sony"
        categoryLabel="SONY PICTURES • COLUMBIA & TRISTAR CLASSICS"
        title="Sony Pictures Collection"
        items={sonyItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search', 'Sony Pictures')}
      />
    );
  }

  // ── Genre 9: Mystery ────────────────────────────────────────────────────────
  if (mysteryItems.length > 0) {
    contentRows.push(
      <ContentSection
        key="genre-mystery"
        categoryLabel="GENRE"
        title="Mystery & Suspense"
        items={mysteryItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search', 'Mystery')}
      />
    );
  }

  // ── Genre 10: Horror ────────────────────────────────────────────────────────
  if (horrorItems.length > 0) {
    contentRows.push(
      <ContentSection
        key="genre-horror"
        categoryLabel="GENRE"
        title="Horror & Supernatural"
        items={horrorItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search', 'Horror')}
      />
    );
  }

  // ── Studio 8: Paramount Pictures ───────────────────────────────────────────
  if (paramountItems.length > 0) {
    contentRows.push(
      <ContentSection
        key="collection-paramount"
        categoryLabel="PARAMOUNT PICTURES • TIMELESS HOLLYWOOD"
        title="Paramount Pictures Collection"
        items={paramountItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search', 'Paramount Pictures')}
      />
    );
  }

  // ── Studio 9: Disney ────────────────────────────────────────────────────────
  if (disneyItems.length > 0) {
    contentRows.push(
      <ContentSection
        key="collection-disney"
        categoryLabel="DISNEY • ANIMATION, MAGIC & SAGA"
        title="Disney Collection"
        items={disneyItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search', 'Disney')}
      />
    );
  }

  if (indianItems.length > 0) {
    contentRows.push(
      <ContentSection
        key="desi-indian"
        categoryLabel="DESI STORIES"
        title="Indian Cinema"
        items={indianItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search')}
      />
    );
  }

  if (intlItems.length > 0) {
    contentRows.push(
      <ContentSection
        key="world-cinema"
        categoryLabel="WORLD CINEMA"
        title="International Movies & Series"
        items={intlItems}
        onSelect={onSelectItem}
        onSeeAll={() => onNavigate('search')}
      />
    );
  }

  // ── Dynamic Placement of Top 10 Row based on Admin Configured Position ───
  const safeTop10Index = Math.min(Math.max(0, top10PositionIndex), contentRows.length);
  contentRows.splice(
    safeTop10Index,
    0,
    <Top10Row key="top10-daily-row" catalog={activeCatalog} onSelect={onSelectItem} overrideItems={top10CuratedOverride} />
  );

  // ── Elevated Telegram Promo Card directly after Top 10 Row ─────────────────
  const safeTelegramIndex = Math.min(safeTop10Index + 1, contentRows.length);
  contentRows.splice(
    safeTelegramIndex,
    0,
    <TelegramPromoCard key="telegram-channel-promo-card" />
  );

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
