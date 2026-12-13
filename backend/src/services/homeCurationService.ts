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
  updatedAt: string;
}

export interface HomeCurationConfig {
  rows: Record<string, HomeRowCurationEntry>;
  heroAutoRotate24h: boolean;
  heroShuffleMode: HeroShuffleMode;
  heroLastRotatedAt: string | null;
  updatedAt: string;
}

export const HOME_CURATION_ROW_DEFS: Array<{ key: string; label: string; description: string }> = [
  { key: 'hero', label: 'Hero Slider', description: 'Top spotlight banner carousel (strictly max 6 items) above Continue Playing' },
  { key: 'top10', label: 'Top 10 in FlopShow Today', description: 'Numbered Top 10 daily leaderboard rail' },
  { key: 'latest_indian_series', label: 'Latest Indian Web Series', description: 'Newest Indian OTT & Hindi web series (2022–2026)' },
  { key: 'latest_indian_movies', label: 'New Bollywood & Indian Releases', description: 'Recent Hindi & South Indian movies (2022–2026)' },
  { key: 'trending', label: 'Trending Now', description: 'Main Trending rail on the Home page' },
  { key: 'new_releases', label: 'New Releases', description: 'Recent global and Indian releases' },
  { key: 'free', label: 'Free to Watch', description: 'Free-to-stream titles on FlopShow' },
  { key: 'movies_all', label: 'Blockbuster Movies', description: 'Movies showcase rail' },
  { key: 'series_all', label: 'Binge-Worthy Series', description: 'Web series showcase rail' },
  { key: 'top_rated', label: 'Critically Acclaimed Classics', description: 'Highest rated titles on FlopShow' },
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
      updatedAt: now,
    };
  }
  return {
    rows,
    heroAutoRotate24h: false,
    heroShuffleMode: 'imdb_top_100',
    heroLastRotatedAt: null,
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
  const { rows } = await db.query(
    `SELECT value, updated_at FROM app_settings WHERE key IN (?, 'hero_auto_rotate_24h', 'hero_shuffle_mode', 'hero_last_rotated_at');`,
    [SETTINGS_KEY]
  );

  // Also check explicit setting keys
  const { rows: settingsRows } = await db.query(
    `SELECT key, value FROM app_settings WHERE key IN (?, 'hero_auto_rotate_24h', 'hero_shuffle_mode', 'hero_last_rotated_at');`,
    [SETTINGS_KEY]
  );
  const map = new Map<string, string>();
  for (const r of settingsRows as Array<{ key: string; value: string }>) {
    map.set(r.key, r.value);
  }
  void rows;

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
let heroRotationInterval: NodeJS.Timeout | null = null;

export const homeCurationService = {
  async getConfig(options: { skipAutoRotateCheck?: boolean } = {}): Promise<HomeCurationConfig> {
    const cfg = await readStoredConfigRaw();
    if (options.skipAutoRotateCheck || !cfg.heroAutoRotate24h) {
      return cfg;
    }

    const lastMs = cfg.heroLastRotatedAt ? Date.parse(cfg.heroLastRotatedAt) : 0;
    const isDue = !lastMs || Number.isNaN(lastMs) || (Date.now() - lastMs >= ROTATION_INTERVAL_MS);
    if (!isDue) {
      return cfg;
    }

    // Rotate 6 items automatically on 24h boundary without duplicating in concurrent requests
    if (!rotationInFlight) {
      rotationInFlight = this.rotateHeroNow(cfg.heroShuffleMode).finally(() => {
        rotationInFlight = null;
      });
    }
    return rotationInFlight;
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

    const nextConfig: HomeCurationConfig = {
      rows: mergedRows,
      heroAutoRotate24h: nextAutoRotate,
      heroShuffleMode: nextMode,
      heroLastRotatedAt: nextLastRotated,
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

    // Mirror strictly max 6 hero pinnedIds into legacy hero_carousel_ids setting
    const heroPins = (nextConfig.rows.hero?.pinnedIds || []).slice(0, MAX_HERO_ITEMS);
    if (heroPins.length > 0) {
      await db.run(
        `INSERT INTO app_settings (key, value, updated_at)
         VALUES ('hero_carousel_ids', ?, ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
        [JSON.stringify(heroPins), now]
      );
      await contentRepository.setHero(heroPins[0]).catch(() => {});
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
  }, 60 * 60 * 1000);
}

export function stopHeroAutoRotationScheduler(): void {
  if (heroRotationInterval) {
    clearInterval(heroRotationInterval);
    heroRotationInterval = null;
  }
}
