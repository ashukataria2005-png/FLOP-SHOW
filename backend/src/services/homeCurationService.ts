import { getAdapter } from '../db/adapter.js';
import { contentRepository } from '../repositories/contentRepository.js';

export type HeroShuffleMode = 'imdb_top_100' | 'random';

export const MAX_HERO_ITEMS = 6;
const ROTATION_INTERVAL_MS = 24 * 60 * 60 * 1000;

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
  mainHeroId?: string | null;
  heroAutoRotate24h: boolean;
  heroShuffleMode: HeroShuffleMode;
  heroLastRotatedAt: string | null;
  trendingTop3AutoRotate24h: boolean;
  trendingTop3LastRotatedAt: string | null;
  trendingTop3Ids: string[];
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
    mainHeroId: null,
    heroAutoRotate24h: false,
    heroShuffleMode: 'imdb_top_100',
    heroLastRotatedAt: null,
    trendingTop3AutoRotate24h: false,
    trendingTop3LastRotatedAt: null,
    trendingTop3Ids: [],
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
  // Also check explicit setting keys (including home_hero_id for Main Hero sync)
  const { rows: settingsRows } = await db.query(
    `SELECT key, value FROM app_settings WHERE key IN (?, 'hero_auto_rotate_24h', 'hero_shuffle_mode', 'hero_last_rotated_at', 'trending_top3_auto_rotate_24h', 'trending_top3_last_rotated_at', 'home_hero_id');`,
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
      if (typeof parsed.heroAutoRotate24h === 'boolean') {
        base.heroAutoRotate24h = parsed.heroAutoRotate24h;
      }
      if (parsed.heroShuffleMode === 'imdb_top_100' || parsed.heroShuffleMode === 'random') {
        base.heroShuffleMode = parsed.heroShuffleMode;
      }
      if (parsed.heroLastRotatedAt) {
        base.heroLastRotatedAt = parsed.heroLastRotatedAt;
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
  if (map.has('trending_top3_auto_rotate_24h')) {
    base.trendingTop3AutoRotate24h = map.get('trending_top3_auto_rotate_24h') === 'true';
  }
  const tLast = map.get('trending_top3_last_rotated_at');
  if (tLast) {
    base.trendingTop3LastRotatedAt = tLast;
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

  return base;
}

async function pickHeroPoolIds(
  mode: HeroShuffleMode,
  excludeIds: string[] = []
): Promise<string[]> {
  const db = getAdapter();
  const { rows } = await db.query(`
    SELECT id, rating, release_year
    FROM content
    WHERE (status = 'PUBLISHED' OR status IS NULL OR status = 'ACTIVE' OR LOWER(status) = 'published' OR status = '')
      AND COALESCE(release_year, 0) >= 2016
      AND LOWER(COALESCE(category_label, '') || ' ' || COALESCE(genres_json, '')) NOT LIKE '%soap%'
      AND LOWER(COALESCE(category_label, '') || ' ' || COALESCE(genres_json, '')) NOT LIKE '%serial%'
      AND ((backdrop IS NOT NULL AND backdrop != '') OR (poster IS NOT NULL AND poster != ''))
    ORDER BY COALESCE(rating, 0) DESC, COALESCE(release_year, 0) DESC, created_at DESC
    LIMIT 600;
  `);

  const allItems = rows as Array<{ id: string; rating: number | null; release_year: number | null }>;
  if (allItems.length === 0) return [];

  const pool = mode === 'imdb_top_100' ? allItems.slice(0, 100) : allItems;
  const excludeSet = new Set(excludeIds);
  const nonRepeatPool = pool.filter(i => !excludeSet.has(i.id));
  const sourcePool = nonRepeatPool.length >= MAX_HERO_ITEMS ? nonRepeatPool : pool;

  const picked = fisherYatesShuffle(sourcePool).slice(0, MAX_HERO_ITEMS);
  return picked.map(i => i.id);
}

let rotationInFlight: Promise<HomeCurationConfig> | null = null;
let trendingRotationInFlight: Promise<HomeCurationConfig> | null = null;
let heroRotationInterval: NodeJS.Timeout | null = null;

export const homeCurationService = {
  async getConfig(options: { skipAutoRotateCheck?: boolean } = {}): Promise<HomeCurationConfig> {
    let cfg = await readStoredConfigRaw();
    if (options.skipAutoRotateCheck) {
      return cfg;
    }

    if (cfg.heroAutoRotate24h) {
      const lastMs = cfg.heroLastRotatedAt ? Date.parse(cfg.heroLastRotatedAt) : 0;
      const isDue = !lastMs || Number.isNaN(lastMs) || (Date.now() - lastMs >= ROTATION_INTERVAL_MS);
      if (isDue) {
        if (!rotationInFlight) {
          rotationInFlight = this.rotateHeroNow(cfg.heroShuffleMode).finally(() => {
            rotationInFlight = null;
          });
        }
        cfg = await rotationInFlight;
      }
    }

    if (cfg.trendingTop3AutoRotate24h) {
      const tLastMs = cfg.trendingTop3LastRotatedAt ? Date.parse(cfg.trendingTop3LastRotatedAt) : 0;
      const tDue = !tLastMs || Number.isNaN(tLastMs) || (Date.now() - tLastMs >= ROTATION_INTERVAL_MS);
      if (tDue) {
        if (!trendingRotationInFlight) {
          trendingRotationInFlight = this.rotateTrendingTop3Now().finally(() => {
            trendingRotationInFlight = null;
          });
        }
        cfg = await trendingRotationInFlight;
      }
    }

    return cfg;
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

    const nextConfig: HomeCurationConfig = {
      rows: mergedRows,
      mainHeroId: current.mainHeroId ?? null,
      heroAutoRotate24h: nextAutoRotate,
      heroShuffleMode: nextMode,
      heroLastRotatedAt: nextLastRotated,
      trendingTop3AutoRotate24h: nextTrendingAuto,
      trendingTop3LastRotatedAt: nextTrendingLast,
      trendingTop3Ids: nextTrendingIds,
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

    // Mirror strictly max 6 hero pinnedIds into legacy hero_carousel_ids setting without clobbering Admin Main Hero
    const heroPins = (nextConfig.rows.hero?.pinnedIds || []).slice(0, MAX_HERO_ITEMS);
    if (heroPins.length > 0 && input.rows?.hero) {
      await db.run(
        `INSERT INTO app_settings (key, value, updated_at)
         VALUES ('hero_carousel_ids', ?, ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
        [JSON.stringify(heroPins), now]
      );
      if (!current.mainHeroId) {
        await contentRepository.setHero(heroPins[0]).catch(() => {});
      }
    }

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

    const currentHeroPins = current.rows.hero?.pinnedIds || [];
    const pickedIds = await pickHeroPoolIds(effectiveMode, currentHeroPins);
    const now = new Date().toISOString();

    return this.saveConfig({
      heroShuffleMode: effectiveMode,
      heroAutoRotate24h:
        typeof autoRotateOverride === 'boolean' ? autoRotateOverride : current.heroAutoRotate24h,
      heroLastRotatedAt: now,
      rows: {
        hero: {
          key: 'hero',
          label: current.rows.hero?.label || 'Hero Slider',
          pinnedIds: pickedIds.slice(0, MAX_HERO_ITEMS),
          shuffleSeed: Date.now(),
          updatedAt: now,
        },
      },
    });
  },

  async rotateTrendingTop3Now(autoRotateOverride?: boolean): Promise<HomeCurationConfig> {
    const db = getAdapter();
    const current = await readStoredConfigRaw();
    const prevIds = new Set(current.trendingTop3Ids || []);

    const { rows } = await db.query(`
      SELECT id, rating, display_priority, release_year
      FROM content
      WHERE (status = 'PUBLISHED' OR status IS NULL OR status = 'ACTIVE' OR LOWER(status) = 'published' OR status = '')
        AND COALESCE(release_year, 0) >= 2016
        AND LOWER(COALESCE(category_label, '') || ' ' || COALESCE(genres_json, '')) NOT LIKE '%soap%'
        AND LOWER(COALESCE(category_label, '') || ' ' || COALESCE(genres_json, '')) NOT LIKE '%serial%'
        AND ((poster IS NOT NULL AND poster != '') OR (backdrop IS NOT NULL AND backdrop != ''))
      ORDER BY COALESCE(rating, 0) DESC, COALESCE(display_priority, 0) DESC, COALESCE(release_year, 0) DESC
      LIMIT 30;
    `);

    const allTop = rows as Array<{ id: string }>;
    const freshTop = allTop.filter(r => !prevIds.has(r.id));
    const chosenPool = freshTop.length >= 3 ? freshTop : allTop;
    const picked3 = chosenPool.slice(0, 3).map(r => r.id);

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

    const pool = Array.isArray(row.pinnedIds) && row.pinnedIds.length > 1
      ? [...row.pinnedIds]
      : (Array.isArray(candidateIds) && candidateIds.length > 1 ? [...candidateIds] : []);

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
};

export function startHeroAutoRotationScheduler(): void {
  if (heroRotationInterval) return;
  heroRotationInterval = setInterval(() => {
    homeCurationService.getConfig().catch(() => {});
    contentRepository.checkAndRotateDueSpotlights().catch(() => {});
  }, 60 * 60 * 1000);
}

export function stopHeroAutoRotationScheduler(): void {
  if (heroRotationInterval) {
    clearInterval(heroRotationInterval);
    heroRotationInterval = null;
  }
}
