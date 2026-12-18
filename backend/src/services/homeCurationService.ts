import { getAdapter } from '../db/adapter.js';
import { contentRepository } from '../repositories/contentRepository.js';
import { bumpConfigRevision, getConfigRevision } from './configRevisionService.js';
import { getOrLoadCached } from './responseCacheService.js';
import {
  fetchEligibleNonSerialCandidates,
  isIndianTvSerialRecord,
  matchesHomeRowKeyRecord,
} from '../utils/contentFilters.js';

export type HeroShuffleMode = 'imdb_top_100' | 'random';

export const MAX_HERO_ITEMS = 6;
const ROTATION_INTERVAL_MS = 24 * 60 * 60 * 1000;
const HERO_SCHEDULER_INTERVAL_MS = 5 * 60 * 1000;

/**
 * Returns today's calendar date string (YYYY-MM-DD) in Asia/Kolkata (IST, UTC+05:30).
 * Used to trigger daily hero banner rotation strictly at 12:00 AM IST midnight.
 */
export function getIstDateKey(date = new Date()): string {
  const istMs = date.getTime() + 330 * 60 * 1000;
  return new Date(istMs).toISOString().slice(0, 10);
}

export interface HomeRowCurationEntry {
  key: string;
  label: string;
  pinnedIds: string[];
  shuffleSeed: number;
  hidden?: boolean;
  updatedAt: string;
}

export interface HomeCurationConfig {
  rows: Record<string, HomeRowCurationEntry>;
  rowOrder?: string[];
  mainHeroId?: string | null;
  heroCarouselIds?: string[];
  heroBannerRotationFlags?: Record<string, boolean>;
  heroAutoRotate24h: boolean;
  heroShuffleMode: HeroShuffleMode;
  heroLastRotatedAt: string | null;
  heroRotationIstDate?: string | null;
  heroHistoryIds?: string[];
  trendingTop3AutoRotate24h: boolean;
  trendingTop3LastRotatedAt: string | null;
  trendingTop3Ids: string[];
  trendingHistoryIds?: string[];
  top10AutoRotate24h: boolean;
  top10LastRotatedAt: string | null;
  top10Ids: string[];
  top10PositionIndex: number;
  configRevision?: string;
  updatedAt: string;
}

export const HOME_CURATION_ROW_DEFS: Array<{ key: string; label: string; description: string }> = [
  { key: 'hero', label: 'Hero Slider', description: 'Top spotlight banner carousel (strictly max 6 items) above Continue Playing' },
  { key: 'top10', label: 'Top 10 in FlopShow Today', description: 'Numbered Top 10 daily leaderboard rail' },
  { key: 'latest_indian_series', label: 'Latest Indian Web Series', description: 'Strictly Indian OTT & Hindi web series (excludes anime/foreign & overlaps)' },
  { key: 'latest_indian_movies', label: 'New Indian Releases', description: 'Strictly Indian Hindi & Regional recent movies & shows' },
  { key: 'free', label: 'Free Movies & Series', description: 'Free-to-stream titles on FlopShow' },
  { key: 'trending', label: 'Trending Right Now', description: 'Main Trending rail (#1/#2/#3 prioritized at front)' },
  { key: 'top_rated', label: 'Top Rated Titles', description: 'Highest rated titles on FlopShow' },
  { key: 'new_releases', label: 'New & Recently Added', description: 'Recent global and Indian releases' },
  { key: 'movies_all', label: 'Popular Movies', description: 'Movies showcase rail' },
  { key: 'series_all', label: 'Popular Series', description: 'Web series showcase rail' },
  { key: 'genre_action', label: 'Action & Adrenaline', description: 'Action genre row on Home' },
  { key: 'genre_thriller', label: 'Gripping Thrillers', description: 'Thriller genre row on Home' },
  { key: 'genre_comedy', label: 'Comedy & Laughs', description: 'Comedy genre row on Home' },
  { key: 'genre_crime', label: 'Crime & Underworld', description: 'Crime genre row on Home' },
  { key: 'genre_scifi', label: 'Sci-Fi & Future Worlds', description: 'Sci-Fi genre row on Home' },
  { key: 'genre_drama', label: 'Drama', description: 'Drama genre row on Home' },
  { key: 'genre_fantasy', label: 'Fantasy & Adventure', description: 'Fantasy & Adventure genre row on Home' },
  { key: 'genre_romance', label: 'Romance & Heartfelt', description: 'Romance genre row on Home' },
  { key: 'genre_mystery', label: 'Mystery & Suspense', description: 'Mystery genre row on Home' },
  { key: 'genre_horror', label: 'Horror & Supernatural', description: 'Horror genre row on Home' },
  { key: 'collection_spiderman', label: 'Spider-Man Collection', description: 'Spider-Man studio collection row' },
  { key: 'collection_marvel', label: 'Marvel Universe Collection', description: 'Marvel Studios collection row' },
  { key: 'collection_dc', label: 'DC Universe Collection', description: 'DC Studios collection row' },
  { key: 'collection_warner', label: 'Warner Bros. Collection', description: 'Warner Bros. collection row' },
  { key: 'collection_hbo', label: 'HBO Collection', description: 'HBO Originals collection row' },
  { key: 'collection_universal', label: 'Universal Pictures Collection', description: 'Universal Pictures collection row' },
  { key: 'collection_sony', label: 'Sony Pictures Collection', description: 'Sony Pictures collection row' },
  { key: 'collection_paramount', label: 'Paramount Pictures Collection', description: 'Paramount Pictures collection row' },
  { key: 'collection_disney', label: 'Disney Collection', description: 'Disney collection row' },
  { key: 'desi_indian', label: 'Indian Cinema', description: 'All Indian Cinema rail on Home' },
  { key: 'world_cinema', label: 'International Movies & Series', description: 'World Cinema rail on Home' },
];

const SETTINGS_KEY = 'home_curation_config';

function buildDefaultConfig(): HomeCurationConfig {
  const now = new Date().toISOString();
  const rows: Record<string, HomeRowCurationEntry> = {};
  for (const def of HOME_CURATION_ROW_DEFS) {
    rows[def.key] = {
      key: def.key,
      label: def.label,
      pinnedIds: [],
      shuffleSeed: 0,
      hidden: false,
      updatedAt: now,
    };
  }
  return {
    rows,
    rowOrder: HOME_CURATION_ROW_DEFS.filter(d => d.key !== 'hero').map(d => d.key),
    mainHeroId: null,
    heroCarouselIds: [],
    heroBannerRotationFlags: {},
    heroAutoRotate24h: true,
    heroShuffleMode: 'imdb_top_100',
    heroLastRotatedAt: null,
    heroRotationIstDate: null,
    heroHistoryIds: [],
    trendingTop3AutoRotate24h: false,
    trendingTop3LastRotatedAt: null,
    trendingTop3Ids: [],
    trendingHistoryIds: [],
    top10AutoRotate24h: false,
    top10LastRotatedAt: null,
    top10Ids: [],
    top10PositionIndex: 1,
    updatedAt: now,
  };
}

function fisherYatesShuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

async function readStoredConfigRaw(): Promise<HomeCurationConfig> {
  const db = getAdapter();
  // Also check explicit setting keys (including home_hero_id and Top 10 / IST rotation keys)
  const { rows: settingsRows } = await db.query(
    `SELECT key, value FROM app_settings WHERE key IN (
      ?, 'hero_auto_rotate_24h', 'hero_shuffle_mode', 'hero_last_rotated_at',
      'hero_rotation_ist_date', 'hero_history_ids',
      'trending_top3_auto_rotate_24h', 'trending_top3_last_rotated_at', 'trending_history_ids', 'home_hero_id',
      'hero_carousel_ids', 'top10_auto_rotate_24h', 'top10_last_rotated_at', 'top10_ids', 'top10_position_index'
    );`,
    [SETTINGS_KEY]
  );
  const map = new Map<string, string>();
  for (const r of settingsRows as Array<{ key: string; value: string }>) {
    map.set(r.key, r.value);
  }

  const base = buildDefaultConfig();
  const rawJson = map.get(SETTINGS_KEY);
  if (rawJson && typeof rawJson === 'string') {
    try {
      const parsed = JSON.parse(rawJson) as Partial<HomeCurationConfig>;
      if (parsed && parsed.rows && typeof parsed.rows === 'object') {
        for (const def of HOME_CURATION_ROW_DEFS) {
          const incoming = parsed.rows[def.key];
          if (incoming && typeof incoming === 'object') {
            const rawPins = Array.isArray(incoming.pinnedIds)
              ? incoming.pinnedIds.filter((id): id is string => typeof id === 'string' && id.trim() !== '')
              : [];
            base.rows[def.key] = {
              key: def.key,
              label: incoming.label || def.label,
              pinnedIds: def.key === 'hero' ? rawPins.slice(0, MAX_HERO_ITEMS) : rawPins,
              shuffleSeed: typeof incoming.shuffleSeed === 'number' ? incoming.shuffleSeed : 0,
              hidden: Boolean(incoming.hidden),
              updatedAt: incoming.updatedAt || base.updatedAt,
            };
          }
        }
      }
      if (Array.isArray(parsed.rowOrder) && parsed.rowOrder.length > 0) {
        const cleanOrder = Array.from(
          new Set(parsed.rowOrder.filter((k): k is string => typeof k === 'string' && k !== 'hero' && k.trim() !== ''))
        );
        for (const def of HOME_CURATION_ROW_DEFS) {
          if (def.key !== 'hero' && !cleanOrder.includes(def.key)) {
            cleanOrder.push(def.key);
          }
        }
        base.rowOrder = cleanOrder;
      }
      if (Array.isArray(parsed.heroCarouselIds)) {
        base.heroCarouselIds = parsed.heroCarouselIds
          .filter((id): id is string => typeof id === 'string' && id.trim() !== '')
          .slice(0, MAX_HERO_ITEMS);
      }
      if (parsed.heroBannerRotationFlags && typeof parsed.heroBannerRotationFlags === 'object') {
        const cleanFlags: Record<string, boolean> = {};
        for (const [k, v] of Object.entries(parsed.heroBannerRotationFlags)) {
          if (k && typeof v === 'boolean') cleanFlags[k] = v;
        }
        base.heroBannerRotationFlags = cleanFlags;
      }
      if (typeof parsed.heroAutoRotate24h === 'boolean') {
        base.heroAutoRotate24h = parsed.heroAutoRotate24h;
      }
      if (parsed.heroShuffleMode === 'imdb_top_100' || parsed.heroShuffleMode === 'random') {
        base.heroShuffleMode = parsed.heroShuffleMode;
      }
      if (parsed.heroLastRotatedAt) {
        base.heroLastRotatedAt = parsed.heroLastRotatedAt;
      }
      if (parsed.heroRotationIstDate) {
        base.heroRotationIstDate = parsed.heroRotationIstDate;
      }
      if (Array.isArray(parsed.heroHistoryIds)) {
        base.heroHistoryIds = parsed.heroHistoryIds
          .filter((id): id is string => typeof id === 'string' && id.trim() !== '')
          .slice(-90);
      }
      if (typeof parsed.trendingTop3AutoRotate24h === 'boolean') {
        base.trendingTop3AutoRotate24h = parsed.trendingTop3AutoRotate24h;
      }
      if (parsed.trendingTop3LastRotatedAt) {
        base.trendingTop3LastRotatedAt = parsed.trendingTop3LastRotatedAt;
      }
      if (Array.isArray(parsed.trendingTop3Ids)) {
        base.trendingTop3Ids = parsed.trendingTop3Ids
          .filter((id): id is string => typeof id === 'string' && id.trim() !== '')
          .slice(0, 3);
      }
      if (Array.isArray(parsed.trendingHistoryIds)) {
        base.trendingHistoryIds = parsed.trendingHistoryIds
          .filter((id): id is string => typeof id === 'string' && id.trim() !== '')
          .slice(-120);
      }
      if (typeof parsed.top10AutoRotate24h === 'boolean') {
        base.top10AutoRotate24h = parsed.top10AutoRotate24h;
      }
      if (parsed.top10LastRotatedAt) {
        base.top10LastRotatedAt = parsed.top10LastRotatedAt;
      }
      if (Array.isArray(parsed.top10Ids)) {
        base.top10Ids = parsed.top10Ids
          .filter((id): id is string => typeof id === 'string' && id.trim() !== '')
          .slice(0, 10);
      }
      if (typeof parsed.top10PositionIndex === 'number' && Number.isFinite(parsed.top10PositionIndex)) {
        base.top10PositionIndex = parsed.top10PositionIndex;
      }
      if (parsed.updatedAt) {
        base.updatedAt = parsed.updatedAt;
      }
    } catch {
      // Return default config on invalid JSON
    }
  }

  // Merge top-level setting overrides if set
  if (map.has('hero_auto_rotate_24h')) {
    base.heroAutoRotate24h = map.get('hero_auto_rotate_24h') === 'true';
  }
  const sMode = map.get('hero_shuffle_mode');
  if (sMode === 'imdb_top_100' || sMode === 'random') {
    base.heroShuffleMode = sMode;
  }
  const sLast = map.get('hero_last_rotated_at');
  if (sLast) {
    base.heroLastRotatedAt = sLast;
  }
  const sIstDate = map.get('hero_rotation_ist_date');
  if (sIstDate) {
    base.heroRotationIstDate = sIstDate;
  }
  const rawHistory = map.get('hero_history_ids');
  if (rawHistory) {
    try {
      const arr = JSON.parse(rawHistory);
      if (Array.isArray(arr)) {
        base.heroHistoryIds = arr
          .filter((id): id is string => typeof id === 'string' && id.trim() !== '')
          .slice(-90);
      }
    } catch {
      // ignore invalid JSON
    }
  }
  if (map.has('trending_top3_auto_rotate_24h')) {
    base.trendingTop3AutoRotate24h = map.get('trending_top3_auto_rotate_24h') === 'true';
  }
  const tLast = map.get('trending_top3_last_rotated_at');
  if (tLast) {
    base.trendingTop3LastRotatedAt = tLast;
  }
  const rawTrendingHist = map.get('trending_history_ids');
  if (rawTrendingHist) {
    try {
      const arr = JSON.parse(rawTrendingHist);
      if (Array.isArray(arr)) {
        base.trendingHistoryIds = arr
          .filter((id): id is string => typeof id === 'string' && id.trim() !== '')
          .slice(-120);
      }
    } catch {
      // ignore invalid JSON
    }
  }
  const explicitHeroId = map.get('home_hero_id')?.trim() || '';
  if (explicitHeroId) {
    base.mainHeroId = explicitHeroId;
  } else {
    try {
      const { rows: heroColRows } = await db.query(
        `SELECT id FROM content WHERE is_hero = 1 LIMIT 1;`
      );
      const fallbackHeroRow = (heroColRows as Array<{ id?: string }>)[0];
      base.mainHeroId = fallbackHeroRow?.id || null;
    } catch {
      base.mainHeroId = null;
    }
  }

  // Keep unified Hero Carousel IDs in sync with rows.hero.pinnedIds or explicit hero_carousel_ids
  const rawHeroCarousel = map.get('hero_carousel_ids');
  if ((!base.heroCarouselIds || base.heroCarouselIds.length === 0) && base.rows.hero?.pinnedIds?.length) {
    base.heroCarouselIds = base.rows.hero.pinnedIds.slice(0, MAX_HERO_ITEMS);
  } else if ((!base.heroCarouselIds || base.heroCarouselIds.length === 0) && rawHeroCarousel) {
    try {
      const arr = JSON.parse(rawHeroCarousel);
      if (Array.isArray(arr)) {
        base.heroCarouselIds = arr.filter((id): id is string => typeof id === 'string' && id.trim() !== '').slice(0, MAX_HERO_ITEMS);
        if (base.rows.hero && base.heroCarouselIds.length > 0) {
          base.rows.hero.pinnedIds = [...base.heroCarouselIds];
        }
      }
    } catch {
      // ignore invalid JSON
    }
  }

  // Merge explicit Top 10 overrides
  if (map.has('top10_auto_rotate_24h')) {
    base.top10AutoRotate24h = map.get('top10_auto_rotate_24h') === 'true';
  }
  const top10Last = map.get('top10_last_rotated_at');
  if (top10Last) {
    base.top10LastRotatedAt = top10Last;
  }
  const rawTop10Ids = map.get('top10_ids');
  if (rawTop10Ids) {
    try {
      const arr = JSON.parse(rawTop10Ids);
      if (Array.isArray(arr)) {
        base.top10Ids = arr.filter((id): id is string => typeof id === 'string' && id.trim() !== '').slice(0, 10);
      }
    } catch {
      // ignore invalid JSON
    }
  }
  if (map.has('top10_position_index')) {
    const parsedPos = parseInt(map.get('top10_position_index') || '1', 10);
    if (Number.isFinite(parsedPos) && parsedPos >= 0) {
      base.top10PositionIndex = parsedPos;
    }
  }

  base.configRevision = await getConfigRevision();
  return base;
}

async function pickDailyBalancedHeroSlides(
  mode: HeroShuffleMode,
  historyIds: string[] = [],
  yesterdayIds: string[] = [],
  rotationFlags: Record<string, boolean> = {}
): Promise<{ pickedIds: string[]; nextHistoryIds: string[] }> {
  const db = getAdapter();
  const poolLimit = mode === 'imdb_top_100' ? 100 : 300;
  const orderBySql = 'COALESCE(c.rating, 0) DESC, COALESCE(c.release_year, 0) DESC, c.id ASC';

  const [movieCandidates, seriesCandidates] = await Promise.all([
    fetchEligibleNonSerialCandidates(db, {
      minReleaseYear: 2016,
      mediaType: 'movie',
      limit: poolLimit,
      orderBySql,
    }),
    fetchEligibleNonSerialCandidates(db, {
      minReleaseYear: 2016,
      mediaType: 'series',
      limit: poolLimit,
      orderBySql,
    }),
  ]);

  const topMovies = movieCandidates
    .map((r) => r.id)
    .filter((id) => rotationFlags[id] !== false);
  const topSeries = seriesCandidates
    .map((r) => r.id)
    .filter((id) => rotationFlags[id] !== false);

  const historySet = new Set(historyIds);
  const yesterdaySet = new Set(yesterdayIds);
  let historyReset = false;

  const selectDistinct3 = (pool: string[]): string[] => {
    if (pool.length === 0) return [];
    const fresh = pool.filter((id) => !historySet.has(id) && !yesterdaySet.has(id));
    if (fresh.length >= 3) {
      return fisherYatesShuffle(fresh).slice(0, 3);
    }
    // Reset history keeping only yesterday's IDs excluded so titles never repeat back-to-back
    historyReset = true;
    const withoutYesterday = pool.filter((id) => !yesterdaySet.has(id));
    const source = withoutYesterday.length >= 3 ? withoutYesterday : pool;
    return fisherYatesShuffle(source).slice(0, 3);
  };

  const pickedMovies = selectDistinct3(topMovies);
  const pickedSeries = selectDistinct3(topSeries);

  // Interleave cleanly: Movie 1 (Main Hero), Series 1, Movie 2, Series 2, Movie 3, Series 3
  const interleaved: string[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < 3; i++) {
    if (pickedMovies[i] && !seen.has(pickedMovies[i])) {
      seen.add(pickedMovies[i]);
      interleaved.push(pickedMovies[i]);
    }
    if (pickedSeries[i] && !seen.has(pickedSeries[i])) {
      seen.add(pickedSeries[i]);
      interleaved.push(pickedSeries[i]);
    }
  }

  // Backfill if one catalog category has fewer than 3 titles
  if (interleaved.length < MAX_HERO_ITEMS) {
    for (const id of [...pickedMovies, ...pickedSeries, ...topMovies, ...topSeries]) {
      if (interleaved.length >= MAX_HERO_ITEMS) break;
      if (id && !seen.has(id)) {
        seen.add(id);
        interleaved.push(id);
      }
    }
  }

  const final6 = interleaved.slice(0, MAX_HERO_ITEMS);
  const baseHistory = historyReset ? yesterdayIds : historyIds;
  const nextHistoryIds = Array.from(new Set([...baseHistory, ...final6])).slice(-90);
  return { pickedIds: final6, nextHistoryIds };
}

let rotationInFlight: Promise<HomeCurationConfig> | null = null;
let trendingRotationInFlight: Promise<HomeCurationConfig> | null = null;
let top10RotationInFlight: Promise<HomeCurationConfig> | null = null;
let heroRotationInterval: NodeJS.Timeout | null = null;

export const homeCurationService = {
  async getConfig(options: { skipAutoRotateCheck?: boolean } = {}): Promise<HomeCurationConfig> {
    if (options.skipAutoRotateCheck) {
      return getOrLoadCached('home_curation:raw_config', () => readStoredConfigRaw());
    }

    const todayIst = getIstDateKey();
    return getOrLoadCached(`home_curation:config:${todayIst}`, async () => {
      let cfg = await readStoredConfigRaw();

      if (cfg.heroAutoRotate24h) {
        const isDue = cfg.heroRotationIstDate !== todayIst;
        if (isDue) {
          try {
            if (!rotationInFlight) {
              rotationInFlight = this.rotateHeroNow(cfg.heroShuffleMode, true).finally(() => {
                rotationInFlight = null;
              });
            }
            cfg = await rotationInFlight;
          } catch (err) {
            console.warn('[HomeCuration] hero auto-rotate skipped:', err);
          }
        }
      }

      if (cfg.trendingTop3AutoRotate24h) {
        const tLastMs = cfg.trendingTop3LastRotatedAt ? Date.parse(cfg.trendingTop3LastRotatedAt) : 0;
        const tDue = !tLastMs || Number.isNaN(tLastMs) || (Date.now() - tLastMs >= ROTATION_INTERVAL_MS);
        if (tDue) {
          try {
            if (!trendingRotationInFlight) {
              trendingRotationInFlight = this.rotateTrendingTop3Now().finally(() => {
                trendingRotationInFlight = null;
              });
            }
            cfg = await trendingRotationInFlight;
          } catch (err) {
            console.warn('[HomeCuration] trending top 3 auto-rotate skipped:', err);
          }
        }
      }

      if (cfg.top10AutoRotate24h) {
        const rLastMs = cfg.top10LastRotatedAt ? Date.parse(cfg.top10LastRotatedAt) : 0;
        const rDue = !rLastMs || Number.isNaN(rLastMs) || (Date.now() - rLastMs >= ROTATION_INTERVAL_MS);
        if (rDue) {
          try {
            if (!top10RotationInFlight) {
              top10RotationInFlight = this.reshuffleTop10Now(true).finally(() => {
                top10RotationInFlight = null;
              });
            }
            cfg = await top10RotationInFlight;
          } catch (err) {
            console.warn('[HomeCuration] top10 auto-rotate skipped:', err);
          }
        }
      }

      cfg.configRevision = await getConfigRevision();
      return cfg;
    });
  },

  async saveConfig(input: Partial<HomeCurationConfig>): Promise<HomeCurationConfig> {
    const current = await readStoredConfigRaw();
    const now = new Date().toISOString();
    const mergedRows: Record<string, HomeRowCurationEntry> = { ...current.rows };

    if (input.rows && typeof input.rows === 'object') {
      for (const [key, value] of Object.entries(input.rows)) {
        if (!value || typeof value !== 'object') continue;
        const def = HOME_CURATION_ROW_DEFS.find((d) => d.key === key);
        const dedupedPins = Array.isArray(value.pinnedIds)
          ? Array.from(new Set(value.pinnedIds.filter((id): id is string => typeof id === 'string' && id.trim() !== '')))
          : (current.rows[key]?.pinnedIds || []);
        const cappedPins = key === 'hero' ? dedupedPins.slice(0, MAX_HERO_ITEMS) : dedupedPins;

        mergedRows[key] = {
          key,
          label: value.label || def?.label || key,
          pinnedIds: cappedPins,
          shuffleSeed: typeof value.shuffleSeed === 'number' ? value.shuffleSeed : (current.rows[key]?.shuffleSeed || 0),
          hidden: typeof value.hidden === 'boolean' ? value.hidden : Boolean(current.rows[key]?.hidden),
          updatedAt: now,
        };
      }
    }

    const nextHeroCarouselIds = Array.isArray(input.heroCarouselIds)
      ? Array.from(new Set(input.heroCarouselIds.filter((id): id is string => typeof id === 'string' && id.trim() !== ''))).slice(0, MAX_HERO_ITEMS)
      : input.rows?.hero
        ? (mergedRows.hero?.pinnedIds || []).slice(0, MAX_HERO_ITEMS)
        : (current.heroCarouselIds || mergedRows.hero?.pinnedIds || []).slice(0, MAX_HERO_ITEMS);

    if (mergedRows.hero) {
      mergedRows.hero = {
        ...mergedRows.hero,
        pinnedIds: nextHeroCarouselIds,
      };
    }

    let nextMainHeroId = current.mainHeroId ?? null;
    if (input.mainHeroId !== undefined) {
      nextMainHeroId = input.mainHeroId && input.mainHeroId.trim() ? input.mainHeroId.trim() : null;
      await contentRepository.setHero(nextMainHeroId).catch(() => {});
    }

    const nextRowOrder = Array.isArray(input.rowOrder) && input.rowOrder.length > 0
      ? Array.from(new Set(input.rowOrder.filter((k): k is string => typeof k === 'string' && k !== 'hero' && k.trim() !== '')))
      : current.rowOrder;

    const nextTop10Auto =
      typeof input.top10AutoRotate24h === 'boolean'
        ? input.top10AutoRotate24h
        : current.top10AutoRotate24h;
    const nextTop10Last =
      input.top10LastRotatedAt !== undefined
        ? input.top10LastRotatedAt
        : current.top10LastRotatedAt;
    const nextTop10Ids = Array.isArray(input.top10Ids)
      ? Array.from(new Set(input.top10Ids.filter((id): id is string => typeof id === 'string' && id.trim() !== ''))).slice(0, 10)
      : current.top10Ids;
    const nextTop10Pos =
      typeof input.top10PositionIndex === 'number' && Number.isFinite(input.top10PositionIndex) && input.top10PositionIndex >= 0
        ? Math.floor(input.top10PositionIndex)
        : current.top10PositionIndex;

    if (Array.isArray(input.top10Ids) && mergedRows.top10) {
      mergedRows.top10 = {
        ...mergedRows.top10,
        pinnedIds: nextTop10Ids,
        updatedAt: now,
      };
    }

    const nextAutoRotate =
      typeof input.heroAutoRotate24h === 'boolean' ? input.heroAutoRotate24h : current.heroAutoRotate24h;
    const nextMode: HeroShuffleMode =
      input.heroShuffleMode === 'imdb_top_100' || input.heroShuffleMode === 'random'
        ? input.heroShuffleMode
        : current.heroShuffleMode;
    const nextLastRotated =
      input.heroLastRotatedAt !== undefined ? input.heroLastRotatedAt : current.heroLastRotatedAt;
    const nextTrendingAuto =
      typeof input.trendingTop3AutoRotate24h === 'boolean'
        ? input.trendingTop3AutoRotate24h
        : current.trendingTop3AutoRotate24h;
    const nextTrendingLast =
      input.trendingTop3LastRotatedAt !== undefined
        ? input.trendingTop3LastRotatedAt
        : current.trendingTop3LastRotatedAt;
    const nextTrendingIds = Array.isArray(input.trendingTop3Ids)
      ? Array.from(new Set(input.trendingTop3Ids.filter((id): id is string => typeof id === 'string' && id.trim() !== ''))).slice(0, 3)
      : current.trendingTop3Ids;
    const nextTrendingHistoryIds = Array.isArray(input.trendingHistoryIds)
      ? Array.from(new Set(input.trendingHistoryIds.filter((id): id is string => typeof id === 'string' && id.trim() !== ''))).slice(-120)
      : (current.trendingHistoryIds || []);

    const nextRotationIstDate =
      input.heroRotationIstDate !== undefined ? input.heroRotationIstDate : (current.heroRotationIstDate ?? null);
    const nextHeroHistoryIds = Array.isArray(input.heroHistoryIds)
      ? Array.from(new Set(input.heroHistoryIds.filter((id): id is string => typeof id === 'string' && id.trim() !== ''))).slice(-90)
      : (current.heroHistoryIds || []);

    const nextHeroBannerRotationFlags: Record<string, boolean> = {
      ...(current.heroBannerRotationFlags || {}),
    };
    if (input.heroBannerRotationFlags && typeof input.heroBannerRotationFlags === 'object') {
      for (const [k, v] of Object.entries(input.heroBannerRotationFlags)) {
        if (k && typeof v === 'boolean') {
          if (v) {
            delete nextHeroBannerRotationFlags[k];
          } else {
            nextHeroBannerRotationFlags[k] = false;
          }
        }
      }
    }

    const nextConfig: HomeCurationConfig = {
      rows: mergedRows,
      rowOrder: nextRowOrder,
      mainHeroId: nextMainHeroId,
      heroCarouselIds: nextHeroCarouselIds,
      heroBannerRotationFlags: nextHeroBannerRotationFlags,
      heroAutoRotate24h: nextAutoRotate,
      heroShuffleMode: nextMode,
      heroLastRotatedAt: nextLastRotated,
      heroRotationIstDate: nextRotationIstDate,
      heroHistoryIds: nextHeroHistoryIds,
      trendingTop3AutoRotate24h: nextTrendingAuto,
      trendingTop3LastRotatedAt: nextTrendingLast,
      trendingTop3Ids: nextTrendingIds,
      trendingHistoryIds: nextTrendingHistoryIds,
      top10AutoRotate24h: nextTop10Auto,
      top10LastRotatedAt: nextTop10Last,
      top10Ids: nextTop10Ids,
      top10PositionIndex: nextTop10Pos,
      updatedAt: now,
    };

    const db = getAdapter();
    await db.run(
      `INSERT INTO app_settings (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
      [SETTINGS_KEY, JSON.stringify(nextConfig), now]
    );
    await db.run(
      `INSERT INTO app_settings (key, value, updated_at)
       VALUES ('hero_auto_rotate_24h', ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
      [String(nextAutoRotate), now]
    );
    await db.run(
      `INSERT INTO app_settings (key, value, updated_at)
       VALUES ('hero_shuffle_mode', ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
      [nextMode, now]
    );
    if (nextLastRotated) {
      await db.run(
        `INSERT INTO app_settings (key, value, updated_at)
         VALUES ('hero_last_rotated_at', ?, ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
        [nextLastRotated, now]
      );
    }
    if (nextRotationIstDate) {
      await db.run(
        `INSERT INTO app_settings (key, value, updated_at)
         VALUES ('hero_rotation_ist_date', ?, ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
        [nextRotationIstDate, now]
      );
    }
    if (input.heroHistoryIds !== undefined) {
      await db.run(
        `INSERT INTO app_settings (key, value, updated_at)
         VALUES ('hero_history_ids', ?, ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
        [JSON.stringify(nextHeroHistoryIds), now]
      );
    }
    await db.run(
      `INSERT INTO app_settings (key, value, updated_at)
       VALUES ('trending_top3_auto_rotate_24h', ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
      [String(nextTrendingAuto), now]
    );
    if (nextTrendingLast) {
      await db.run(
        `INSERT INTO app_settings (key, value, updated_at)
         VALUES ('trending_top3_last_rotated_at', ?, ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
        [nextTrendingLast, now]
      );
    }
    if (input.trendingHistoryIds !== undefined) {
      await db.run(
        `INSERT INTO app_settings (key, value, updated_at)
         VALUES ('trending_history_ids', ?, ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
        [JSON.stringify(nextTrendingHistoryIds), now]
      );
    }
    await db.run(
      `INSERT INTO app_settings (key, value, updated_at)
       VALUES ('top10_auto_rotate_24h', ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
      [String(nextTop10Auto), now]
    );
    if (nextTop10Last) {
      await db.run(
        `INSERT INTO app_settings (key, value, updated_at)
         VALUES ('top10_last_rotated_at', ?, ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
        [nextTop10Last, now]
      );
    }
    if (input.top10Ids !== undefined) {
      await db.run(
        `INSERT INTO app_settings (key, value, updated_at)
         VALUES ('top10_ids', ?, ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
        [JSON.stringify(nextTop10Ids), now]
      );
    }
    if (input.top10PositionIndex !== undefined) {
      await db.run(
        `INSERT INTO app_settings (key, value, updated_at)
         VALUES ('top10_position_index', ?, ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
        [String(nextTop10Pos), now]
      );
    }

    // Mirror heroCarouselIds cleanly into hero_carousel_ids setting without overwriting Admin Main Hero
    if (input.heroCarouselIds !== undefined || input.rows?.hero) {
      await db.run(
        `INSERT INTO app_settings (key, value, updated_at)
         VALUES ('hero_carousel_ids', ?, ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
        [JSON.stringify(nextHeroCarouselIds), now]
      );
    }

    nextConfig.configRevision = await bumpConfigRevision();
    return nextConfig;
  },

  async rotateHeroNow(
    modeOverride?: HeroShuffleMode,
    autoRotateOverride?: boolean
  ): Promise<HomeCurationConfig> {
    const current = await readStoredConfigRaw();
    const effectiveMode: HeroShuffleMode =
      modeOverride === 'imdb_top_100' || modeOverride === 'random'
        ? modeOverride
        : current.heroShuffleMode;

    const yesterdayIds = Array.from(
      new Set(
        [
          current.mainHeroId || '',
          ...(current.heroCarouselIds || current.rows.hero?.pinnedIds || []),
        ].filter((id) => id.trim() !== '')
      )
    );
    const rotationFlags = current.heroBannerRotationFlags || {};
    const { pickedIds, nextHistoryIds } = await pickDailyBalancedHeroSlides(
      effectiveMode,
      current.heroHistoryIds || [],
      yesterdayIds,
      rotationFlags
    );
    const now = new Date().toISOString();
    const istDate = getIstDateKey();

    if (pickedIds.length === 0) {
      return this.saveConfig({
        heroShuffleMode: effectiveMode,
        heroAutoRotate24h:
          typeof autoRotateOverride === 'boolean' ? autoRotateOverride : current.heroAutoRotate24h,
        heroLastRotatedAt: now,
        heroRotationIstDate: istDate,
      });
    }

    const slide1MainId = pickedIds[0];
    const slides2To6Ids = pickedIds.slice(1, MAX_HERO_ITEMS);

    return this.saveConfig({
      mainHeroId: slide1MainId,
      heroCarouselIds: slides2To6Ids,
      heroShuffleMode: effectiveMode,
      heroAutoRotate24h:
        typeof autoRotateOverride === 'boolean' ? autoRotateOverride : current.heroAutoRotate24h,
      heroLastRotatedAt: now,
      heroRotationIstDate: istDate,
      heroHistoryIds: nextHistoryIds,
      rows: {
        hero: {
          key: 'hero',
          label: current.rows.hero?.label || 'Hero Slider',
          pinnedIds: slides2To6Ids,
          shuffleSeed: Date.now(),
          updatedAt: now,
        },
      },
    });
  },

  async rotateTrendingTop3Now(autoRotateOverride?: boolean): Promise<HomeCurationConfig> {
    const db = getAdapter();
    const current = await readStoredConfigRaw();

    const { rows: currentDbTrending } = await db.query(
      `SELECT id FROM content WHERE trending_position IN (1, 2, 3);`
    ).catch(() => ({ rows: [] as Array<{ id: string }> }));

    const currentIds = Array.from(
      new Set([
        ...(current.trendingTop3Ids || []),
        ...((currentDbTrending as Array<{ id: string }>).map((r) => String(r.id))),
      ].filter(Boolean))
    );
    const currentTop3Set = new Set(currentIds);
    const historySet = new Set(current.trendingHistoryIds || []);

    const candidates = await fetchEligibleNonSerialCandidates(db, {
      minReleaseYear: 2016,
      limit: 160,
      orderBySql: 'COALESCE(c.rating, 0) DESC, COALESCE(c.display_priority, 0) DESC, COALESCE(c.release_year, 0) DESC, c.id ASC',
    });

    const allIds = candidates.map((c) => c.id);
    const freshPool = allIds.filter((id) => !historySet.has(id) && !currentTop3Set.has(id));

    let picked3: string[] = [];
    let nextHistoryIds: string[] = [];

    if (freshPool.length >= 3) {
      picked3 = fisherYatesShuffle(freshPool).slice(0, 3);
      nextHistoryIds = Array.from(
        new Set([...(current.trendingHistoryIds || []), ...currentIds, ...picked3])
      ).slice(-120);
    } else {
      // Full eligible pool exhausted -> reset history while keeping the immediately previous 3 excluded
      const withoutPrev = allIds.filter((id) => !currentTop3Set.has(id));
      const restartedPool = withoutPrev.length >= 3 ? withoutPrev : allIds;
      picked3 = fisherYatesShuffle(restartedPool).slice(0, 3);
      nextHistoryIds = Array.from(new Set([...currentIds, ...picked3])).slice(-120);
    }

    const now = new Date().toISOString();
    if (picked3.length > 0) {
      await db.run(`UPDATE content SET trending_position = NULL WHERE trending_position IN (1, 2, 3);`);
      for (let idx = 0; idx < picked3.length; idx++) {
        await db.run(
          `UPDATE content SET trending_position = ?, updated_at = ? WHERE id = ?;`,
          [idx + 1, now, picked3[idx]]
        );
      }
    }

    return this.saveConfig({
      trendingTop3AutoRotate24h:
        typeof autoRotateOverride === 'boolean' ? autoRotateOverride : current.trendingTop3AutoRotate24h,
      trendingTop3LastRotatedAt: now,
      trendingTop3Ids: picked3,
      trendingHistoryIds: nextHistoryIds,
    });
  },

  async shuffleRow(rowKey: string, candidateIds?: string[]): Promise<HomeCurationConfig> {
    const current = await readStoredConfigRaw();
    if (rowKey === 'hero') {
      return this.rotateHeroNow(current.heroShuffleMode);
    }

    const row = current.rows[rowKey] || {
      key: rowKey,
      label: HOME_CURATION_ROW_DEFS.find((d) => d.key === rowKey)?.label || rowKey,
      pinnedIds: [],
      shuffleSeed: 0,
      hidden: false,
      updatedAt: new Date().toISOString(),
    };

    const allPublished = await contentRepository.list({ status: 'PUBLISHED', all: true });
    const rowMatched = allPublished.filter(
      (r) => !isIndianTvSerialRecord(r as any) && matchesHomeRowKeyRecord(r, rowKey)
    );
    const matchedIdSet = new Set(rowMatched.map((r) => r.id));

    let pool: string[] = [];
    if (matchedIdSet.size > 0) {
      const validExistingPins = (Array.isArray(row.pinnedIds) ? row.pinnedIds : []).filter((id) =>
        matchedIdSet.has(id)
      );
      const validPassed = (Array.isArray(candidateIds) ? candidateIds : []).filter((id) =>
        matchedIdSet.has(id)
      );
      pool =
        validExistingPins.length > 1
          ? validExistingPins
          : validPassed.length > 1
            ? validPassed
            : rowMatched.map((r) => r.id);
    } else {
      pool =
        Array.isArray(row.pinnedIds) && row.pinnedIds.length > 1
          ? [...row.pinnedIds]
          : Array.isArray(candidateIds) && candidateIds.length > 1
            ? [...candidateIds]
            : [];
    }

    const shuffled = fisherYatesShuffle(pool);

    return this.saveConfig({
      rows: {
        [rowKey]: {
          ...row,
          pinnedIds: shuffled.slice(0, 24),
          shuffleSeed: Date.now(),
          updatedAt: new Date().toISOString(),
        },
      },
    });
  },

  async getTop10Config(): Promise<{
    top10AutoRotate24h: boolean;
    top10LastRotatedAt: string | null;
    top10Ids: string[];
    top10PositionIndex: number;
    configRevision?: string;
  }> {
    const cfg = await this.getConfig();
    return {
      top10AutoRotate24h: cfg.top10AutoRotate24h,
      top10LastRotatedAt: cfg.top10LastRotatedAt,
      top10Ids: cfg.top10Ids,
      top10PositionIndex: cfg.top10PositionIndex,
      configRevision: cfg.configRevision,
    };
  },

  async saveTop10Config(input: {
    top10AutoRotate24h?: boolean;
    top10Ids?: string[];
    top10PositionIndex?: number;
  }) {
    const cfg = await this.saveConfig({
      top10AutoRotate24h: input.top10AutoRotate24h,
      top10Ids: input.top10Ids,
      top10PositionIndex: input.top10PositionIndex,
    });
    return {
      top10AutoRotate24h: cfg.top10AutoRotate24h,
      top10LastRotatedAt: cfg.top10LastRotatedAt,
      top10Ids: cfg.top10Ids,
      top10PositionIndex: cfg.top10PositionIndex,
      configRevision: cfg.configRevision,
    };
  },

  async reshuffleTop10Now(autoRotateOverride?: boolean): Promise<HomeCurationConfig> {
    const db = getAdapter();
    const current = await readStoredConfigRaw();
    const prevSet = new Set(current.top10Ids || []);

    const allTop = await fetchEligibleNonSerialCandidates(db, {
      minReleaseYear: 2016,
      limit: 80,
      orderBySql: 'COALESCE(c.rating, 0) DESC, COALESCE(c.release_year, 0) DESC, c.created_at DESC',
    });

    const freshPool = allTop.filter((r) => !prevSet.has(r.id));
    const sourcePool = freshPool.length >= 10 ? freshPool : allTop;
    const picked10 = fisherYatesShuffle(sourcePool)
      .slice(0, 10)
      .map((r) => r.id);

    const now = new Date().toISOString();
    return this.saveConfig({
      top10AutoRotate24h:
        typeof autoRotateOverride === 'boolean' ? autoRotateOverride : current.top10AutoRotate24h,
      top10LastRotatedAt: now,
      top10Ids: picked10,
    });
  },
};

export function startHeroAutoRotationScheduler(): void {
  if (heroRotationInterval) return;
  // Immediate startup check + 5-minute IST midnight rotation check
  homeCurationService.getConfig().catch(() => {});
  heroRotationInterval = setInterval(() => {
    homeCurationService.getConfig().catch(() => {});
    contentRepository.checkAndRotateDueSpotlights().catch(() => {});
  }, HERO_SCHEDULER_INTERVAL_MS);
}

export function stopHeroAutoRotationScheduler(): void {
  if (heroRotationInterval) {
    clearInterval(heroRotationInterval);
    heroRotationInterval = null;
  }
}
