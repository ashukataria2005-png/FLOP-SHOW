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
  onSelectItem: (item: ContentItem) => void;
  onNavigate: (tab: string, param?: string) => void;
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
  const { watchProgress, catalog, catalogLoading, startPlaying, getProgress } = useApp();
  const activeCatalog = catalog || [];
  const [spotlights, setSpotlights] = useState<ContentItem[]>(() => cachedSpotlights);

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

  // Hero Carousel: Admin manual selection first, then automatic featured/trending/top-rated fallback
  // Ensures Hero Poster Carousel is ALWAYS visible at top of Home (mobile & desktop) above Continue Watching
  const heroCarouselItems = React.useMemo(() => {
    const selectedList: ContentItem[] = [];
    const seen = new Set<string>();

    if (carouselIds.length > 0) {
      for (const id of carouselIds) {
        const found = activeCatalog.find(c => c.id === id);
        if (found && !seen.has(found.id)) {
          seen.add(found.id);
          selectedList.push(found);
        }
      }
      if (selectedList.length > 0) {
        return selectedList;
      }
    }

    const candidates = [
      ...activeCatalog.filter(c => c.isHero || c.isFeatured),
      ...activeCatalog.filter(c => typeof c.trendingPosition === 'number'),
      ...spotlights,
      ...activeCatalog.filter(c => Boolean(c.backdropUrl || c.posterUrl)),
    ];

    for (const item of candidates) {
      if (item && item.id && !seen.has(item.id) && (item.backdropUrl || item.posterUrl)) {
        seen.add(item.id);
        selectedList.push(item);
        if (selectedList.length >= 6) break;
      }
    }

    return selectedList;
  }, [activeCatalog, carouselIds, spotlights]);

  // ── In-progress: items currently being watched (with completion threshold & deduplication) ───
  const inProgressItems = React.useMemo(() => {
    const activeProgress = watchProgress.filter(wp => {
      const isCompleted = Boolean(wp.completed || (typeof wp.percent === 'number' && wp.percent >= 90));
      const hasStarted =
        (typeof wp.currentTime === 'number' && wp.currentTime > 2) ||
        (typeof wp.percent === 'number' && wp.percent >= 5);
      return !isCompleted && hasStarted;
    });

    const seenContentIds = new Set<string>();
    const result: ContentItem[] = [];
    for (const wp of activeProgress) {
      if (!seenContentIds.has(wp.contentId)) {
        seenContentIds.add(wp.contentId);
        const item = activeCatalog.find(c => c.id === wp.contentId);
        if (item) {
          result.push(item);
        }
      }
    }
    return result;
  }, [watchProgress, activeCatalog]);

  const handleResumeContinueWatching = (item: ContentItem) => {
    const wp = getProgress(item.id);
    let savedEp = undefined;
    if (item.type === 'series' && wp?.episodeId && Array.isArray(item.seasons)) {
      savedEp = item.seasons.flatMap(s => s.episodes).find(e => e.id === wp.episodeId);
    }
    startPlaying(item, savedEp);
  };

  // Memoize all category & genre slices for instant smooth rendering
  const {
    trendingItems,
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
    const trending1 = activeCatalog.find(c => c.trendingPosition === 1);
    const trending = [
      ...(trending1 ? [trending1] : []),
      ...activeCatalog.filter(c => c.id !== trending1?.id).slice(0, 7)
    ];

    const rated = [...activeCatalog]
      .filter(c => typeof c.rating === 'number' && c.rating >= 8.0)
      .sort((a, b) => (b.rating || 0) - (a.rating || 0));

    const indianLanguages = ['hindi', 'telugu', 'tamil', 'malayalam', 'marathi', 'punjabi', 'kannada', 'bengali'];
    const indian = activeCatalog.filter(c =>
      indianLanguages.includes((c.language || '').toLowerCase())
    );

    const intl = activeCatalog.filter(c => {
      const lang = (c.language || '').toLowerCase();
      return !indianLanguages.includes(lang) && lang !== 'english' && lang !== '';
    });

    return {
      trendingItems: trending,
      topRated: rated,
      actionItems: byGenre(activeCatalog, 'Action'),
      comedyItems: byGenre(activeCatalog, 'Comedy'),
      thrillerItems: byGenre(activeCatalog, 'Thriller'),
      crimeItems: byGenre(activeCatalog, 'Crime'),
      dramaItems: byGenre(activeCatalog, 'Drama'),
      sciFiItems: byGenre(activeCatalog, 'Sci-Fi', 'Science Fiction', 'Sci Fi'),
      romanceItems: byGenre(activeCatalog, 'Romance'),
      horrorItems: byGenre(activeCatalog, 'Horror'),
      fantasyItems: byGenre(activeCatalog, 'Fantasy', 'Adventure'),
      mysteryItems: byGenre(activeCatalog, 'Mystery'),
      movieItems: activeCatalog.filter(c => c.type === 'movie'),
      seriesItems: activeCatalog.filter(c => c.type === 'series'),
      spidermanItems: byGenre(activeCatalog, 'Spider-Man'),
      marvelItems: byGenre(activeCatalog, 'Marvel'),
      dcItems: byGenre(activeCatalog, 'DC'),
      hboItems: byGenre(activeCatalog, 'HBO'),
      warnerBrosItems: byGenre(activeCatalog, 'Warner Bros.'),
      universalItems: byGenre(activeCatalog, 'Universal Pictures'),
      sonyItems: byGenre(activeCatalog, 'Sony Pictures'),
      paramountItems: byGenre(activeCatalog, 'Paramount Pictures'),
      disneyItems: byGenre(activeCatalog, 'Disney'),
      newReleases: [...activeCatalog]
        .filter(c => (c.releaseYear || 0) >= 2024)
        .sort((a, b) => (b.releaseYear || 0) - (a.releaseYear || 0)),
      indianItems: indian,
      intlItems: intl,
      freeItems: activeCatalog.filter(c => c.isFree || c.price === 0)
    };
  }, [activeCatalog]);

  // Collect all active catalog content rows in order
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
    <Top10Row key="top10-daily-row" catalog={activeCatalog} onSelect={onSelectItem} />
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
