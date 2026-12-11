import { getAdapter } from '../db/adapter.js';
import { contentRepository } from '../repositories/contentRepository.js';

export interface HomeRowCurationEntry {
  key: string;
  label: string;
  pinnedIds: string[];
  shuffleSeed: number;
  updatedAt: string;
}

export interface HomeCurationConfig {
  rows: Record<string, HomeRowCurationEntry>;
  updatedAt: string;
}

export const HOME_CURATION_ROW_DEFS: Array<{ key: string; label: string; description: string }> = [
  { key: 'hero', label: 'Hero Slider', description: 'Top spotlight banner carousel above Continue Playing' },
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
  return { rows, updatedAt: now };
}

export const homeCurationService = {
  async getConfig(): Promise<HomeCurationConfig> {
    const db = getAdapter();
    const { rows } = await db.query(
      `SELECT value FROM app_settings WHERE key = ? LIMIT 1;`,
      [SETTINGS_KEY]
    );
    const raw = (rows[0] as any)?.value;
    const base = buildDefaultConfig();
    if (!raw || typeof raw !== 'string') return base;

    try {
      const parsed = JSON.parse(raw) as Partial<HomeCurationConfig>;
      if (parsed && parsed.rows && typeof parsed.rows === 'object') {
        for (const def of HOME_CURATION_ROW_DEFS) {
          const incoming = parsed.rows[def.key];
          if (incoming && typeof incoming === 'object') {
            base.rows[def.key] = {
              key: def.key,
              label: incoming.label || def.label,
              pinnedIds: Array.isArray(incoming.pinnedIds)
                ? incoming.pinnedIds.filter((id): id is string => typeof id === 'string' && id.trim() !== '')
                : [],
              shuffleSeed: typeof incoming.shuffleSeed === 'number' ? incoming.shuffleSeed : 0,
              updatedAt: incoming.updatedAt || base.updatedAt,
            };
          }
        }
        if (parsed.updatedAt) {
          base.updatedAt = parsed.updatedAt;
        }
      }
    } catch {
      // Return default config on invalid JSON
    }
    return base;
  },

  async saveConfig(input: Partial<HomeCurationConfig>): Promise<HomeCurationConfig> {
    const current = await this.getConfig();
    const now = new Date().toISOString();
    const mergedRows: Record<string, HomeRowCurationEntry> = { ...current.rows };

    if (input.rows && typeof input.rows === 'object') {
      for (const [key, value] of Object.entries(input.rows)) {
        if (!value || typeof value !== 'object') continue;
        const def = HOME_CURATION_ROW_DEFS.find((d) => d.key === key);
        mergedRows[key] = {
          key,
          label: value.label || def?.label || key,
          pinnedIds: Array.isArray(value.pinnedIds)
            ? Array.from(new Set(value.pinnedIds.filter((id): id is string => typeof id === 'string' && id.trim() !== '')))
            : (current.rows[key]?.pinnedIds || []),
          shuffleSeed: typeof value.shuffleSeed === 'number' ? value.shuffleSeed : (current.rows[key]?.shuffleSeed || 0),
          updatedAt: now,
        };
      }
    }

    const nextConfig: HomeCurationConfig = {
      rows: mergedRows,
      updatedAt: now,
    };

    const db = getAdapter();
    await db.run(
      `INSERT INTO app_settings (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
      [SETTINGS_KEY, JSON.stringify(nextConfig), now]
    );

    // Also mirror hero pinnedIds into legacy hero_carousel_ids setting so older readers stay synced
    const heroPins = nextConfig.rows.hero?.pinnedIds;
    if (Array.isArray(heroPins) && heroPins.length > 0) {
      await db.run(
        `INSERT INTO app_settings (key, value, updated_at)
         VALUES ('hero_carousel_ids', ?, ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
        [JSON.stringify(heroPins.slice(0, 12)), now]
      );
      await contentRepository.setHero(heroPins[0]).catch(() => {});
    }

    return nextConfig;
  },

  async shuffleRow(rowKey: string, candidateIds?: string[]): Promise<HomeCurationConfig> {
    const current = await this.getConfig();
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

    // Fisher-Yates shuffle
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }

    return this.saveConfig({
      rows: {
        [rowKey]: {
          ...row,
          pinnedIds: pool.slice(0, 24),
          shuffleSeed: Date.now(),
          updatedAt: new Date().toISOString(),
        },
      },
    });
  },
};
