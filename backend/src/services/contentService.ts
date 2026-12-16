import { contentRepository, ContentRecord, GenreRecord, SeasonRecord } from '../repositories/contentRepository.js';
import { config } from '../config/env.js';
import { getAdapter } from '../db/adapter.js';
import { bumpConfigRevision } from './configRevisionService.js';
import { getOrLoadCached, invalidateResponseCache } from './responseCacheService.js';

export interface ContentDetailsResponse extends ContentRecord {
  seasons?: SeasonRecord[];
  seasonsCount?: number;
  episodesCount?: number;
  extendedDetails?: Record<string, any> | null;
}

const TMDB_BASES = ['https://api.tmdb.org/3', 'https://api.themoviedb.org/3'];
const TMDB_IMG_STILL = 'https://image.tmdb.org/t/p/w500';
const episodeSyncLocks = new Map<string, Promise<SeasonRecord[]>>();

async function fetchTmdbResilientJson<T = any>(pathWithQuery: string, timeoutMs = 6000): Promise<T | null> {
  const apiKey = config.tmdbApiKey;
  if (!apiKey) return null;
  const sep = pathWithQuery.includes('?') ? '&' : '?';
  for (const base of TMDB_BASES) {
    try {
      const res = await fetch(`${base}${pathWithQuery}${sep}api_key=${encodeURIComponent(apiKey)}`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok) {
        return (await res.json()) as T;
      }
      if (res.status === 404) return null;
    } catch {
      // Fall back cleanly to secondary TMDB API hostname
    }
  }
  return null;
}

function formatEpRuntime(minutes?: number | null): string | null {
  if (!minutes || !Number.isFinite(minutes) || minutes <= 0) return null;
  const hrs = Math.floor(minutes / 60);
  const mins = Math.round(minutes % 60);
  if (hrs <= 0) return `${mins}m`;
  if (mins === 0) return `${hrs}h`;
  return `${hrs}h ${mins}m`;
}

/**
 * Fetches real TMDB seasons & episodes for a TV series and persists them into Postgres.
 * Deduplicates concurrent requests per series ID to prevent redundant TMDB calls.
 */
export async function syncSeriesSeasonsAndEpisodesFromTmdb(
  item: ContentRecord,
  options: { skipRevisionBump?: boolean; maxConcurrency?: number } = {}
): Promise<SeasonRecord[]> {
  const existingLock = episodeSyncLocks.get(item.id);
  if (existingLock) return existingLock;

  const runSync = (async (): Promise<SeasonRecord[]> => {
    const tmdbId = item.tmdb_id ? String(item.tmdb_id).trim() : '';
    const apiKey = config.tmdbApiKey;
    if (!apiKey || !/^\d+$/.test(tmdbId)) {
      return contentRepository.getSeasonsWithEpisodes(item.id);
    }

    try {
      const tmdbTv = await fetchTmdbResilientJson<any>(`/tv/${encodeURIComponent(tmdbId)}`, 6000);
      if (!tmdbTv) {
        return contentRepository.getSeasonsWithEpisodes(item.id);
      }
      const validSeasons = Array.isArray(tmdbTv?.seasons)
        ? tmdbTv.seasons.filter((s: any) => Number(s.season_number) >= 1)
        : [];

      if (validSeasons.length === 0) {
        return contentRepository.getSeasonsWithEpisodes(item.id);
      }

      const db = getAdapter();
      const now = new Date().toISOString();
      const maxRealSeason = validSeasons.reduce(
        (max: number, s: any) => Math.max(max, Number(s.season_number) || 0),
        0
      );
      if (maxRealSeason > 0) {
        await db.run(`DELETE FROM seasons WHERE content_id = ? AND season_number > ?;`, [
          item.id,
          maxRealSeason,
        ]);
      }

      let totalSyncedEpisodes = 0;
      const concurrency = Math.max(1, Math.min(6, options.maxConcurrency ?? 4));
      let nextIdx = 0;

      const processSeason = async (s: any) => {
        const sNum = Number(s.season_number);
        const seasonData = await fetchTmdbResilientJson<any>(
          `/tv/${encodeURIComponent(tmdbId)}/season/${sNum}`,
          6000
        );
        const seasonEps = Array.isArray(seasonData?.episodes) ? seasonData.episodes : [];
        const sTitle = String(s.name || seasonData?.name || `Season ${sNum}`).trim();
        const candidateSeasonId = `${item.id}-s${sNum}`;

        await db.run(
          `INSERT INTO seasons (id, content_id, season_number, title, created_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (content_id, season_number) DO UPDATE SET title = EXCLUDED.title;`,
          [candidateSeasonId, item.id, sNum, sTitle, now]
        );

        const { rows: sRows } = await db.query(
          `SELECT id FROM seasons WHERE content_id = ? AND season_number = ? LIMIT 1;`,
          [item.id, sNum]
        );
        const actualSeasonId = String((sRows[0] as any)?.id || candidateSeasonId);

        const maxRealEp = seasonEps.reduce(
          (max: number, ep: any) => Math.max(max, Number(ep.episode_number) || 0),
          0
        );
        if (maxRealEp > 0) {
          await db.run(`DELETE FROM episodes WHERE season_id = ? AND episode_number > ?;`, [
            actualSeasonId,
            maxRealEp,
          ]);
        }

        for (const ep of seasonEps) {
          const epNum = Number(ep.episode_number);
          if (!Number.isFinite(epNum) || epNum <= 0) continue;
          totalSyncedEpisodes += 1;

          const epMins =
            typeof ep.runtime === 'number' && ep.runtime > 0
              ? ep.runtime
              : Array.isArray(tmdbTv.episode_run_time) && tmdbTv.episode_run_time[0] > 0
                ? Number(tmdbTv.episode_run_time[0])
                : null;
          const epDurStr = formatEpRuntime(epMins);
          const epDurSecs = epMins ? Math.round(epMins * 60) : 0;
          const epId = `${actualSeasonId}-e${epNum}`;
          const epTitle = String(ep.name || `Episode ${epNum}`).trim();
          const epOverview = ep.overview ? String(ep.overview).trim() : null;
          const epThumb = ep.still_path ? `${TMDB_IMG_STILL}${ep.still_path}` : null;

          await db.run(
            `INSERT INTO episodes (
               id, season_id, episode_number, title, description,
               thumbnail, duration, duration_seconds, video_url, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?)
             ON CONFLICT (season_id, episode_number) DO UPDATE SET
               title = EXCLUDED.title,
               description = COALESCE(EXCLUDED.description, episodes.description),
               thumbnail = COALESCE(EXCLUDED.thumbnail, episodes.thumbnail),
               duration = COALESCE(EXCLUDED.duration, episodes.duration),
               duration_seconds = CASE WHEN EXCLUDED.duration_seconds > 0 THEN EXCLUDED.duration_seconds ELSE episodes.duration_seconds END,
               updated_at = EXCLUDED.updated_at;`,
            [epId, actualSeasonId, epNum, epTitle, epOverview, epThumb, epDurStr, epDurSecs, now, now]
          );
        }
      };

      const workers = Array.from(
        { length: Math.min(concurrency, validSeasons.length) },
        async () => {
          while (true) {
            const idx = nextIdx++;
            if (idx >= validSeasons.length) break;
            await processSeason(validSeasons[idx]);
          }
        }
      );
      await Promise.all(workers);

      const finalEpCount =
        totalSyncedEpisodes > 0 ? totalSyncedEpisodes : Number(tmdbTv.number_of_episodes) || 0;
      const realDuration =
        finalEpCount > 0
          ? `${validSeasons.length} Season${validSeasons.length > 1 ? 's' : ''} • ${finalEpCount} Episodes`
          : `${validSeasons.length} Season${validSeasons.length > 1 ? 's' : ''}`;

      await db.run(
        `UPDATE content SET duration = ?, updated_at = ? WHERE id = ?;`,
        [realDuration, now, item.id]
      );

      if (options.skipRevisionBump) {
        invalidateResponseCache();
      } else {
        await bumpConfigRevision().catch(() => {});
      }
    } catch (err) {
      console.warn(
        `[contentService] On-demand episode sync failed for "${item.id}":`,
        (err as Error)?.message || err
      );
    } finally {
      episodeSyncLocks.delete(item.id);
    }

    return contentRepository.getSeasonsWithEpisodes(item.id);
  })();

  episodeSyncLocks.set(item.id, runSync);
  return runSync;
}

/**
 * Resolves and persists content.tmdb_id once via TMDB search if it is NULL/non-numeric.
 * Keeps DB as the single source of truth so playback never searches by title/year.
 */
async function resolveAndPersistTmdbId(item: ContentRecord): Promise<ContentRecord> {
  const existing = item.tmdb_id ? String(item.tmdb_id).trim() : '';
  if (/^\d+$/.test(existing)) {
    return item;
  }

  const apiKey = config.tmdbApiKey;
  if (!apiKey || !item.title) {
    return item;
  }

  const searchType = item.type === 'SERIES' ? 'tv' : 'movie';
  const yearParam = item.type === 'SERIES' ? 'first_air_date_year' : 'year';

  const queryTmdb = async (withYear: boolean): Promise<string | null> => {
    const qs = new URLSearchParams({
      query: item.title,
      include_adult: 'false',
    });
    if (withYear && item.release_year) {
      qs.set(yearParam, String(item.release_year));
    }
    const data = await fetchTmdbResilientJson<{ results?: Array<{ id?: number }> }>(
      `/search/${searchType}?${qs.toString()}`,
      5000
    );
    const firstId = data?.results?.[0]?.id;
    return typeof firstId === 'number' && Number.isFinite(firstId) ? String(firstId) : null;
  };

  try {
    const resolvedId = (await queryTmdb(true)) || (await queryTmdb(false));
    if (resolvedId && /^\d+$/.test(resolvedId)) {
      await contentRepository.updateContent(item.id, { tmdb_id: resolvedId });
      return { ...item, tmdb_id: resolvedId };
    }
  } catch (err) {
    console.warn(`[contentService] TMDB backfill failed for "${item.id}":`, (err as Error)?.message || err);
  }

  return item;
}

export const contentService = {
  async listPublished(
    filters: {
      type?: 'MOVIE' | 'SERIES';
      genreSlug?: string;
      featured?: boolean;
      limit?: number;
      offset?: number;
      all?: boolean;
    } = {}
  ): Promise<ContentRecord[]> {
    return contentRepository.list({
      ...filters,
      status: 'PUBLISHED',
      includeEpisodeCounts: false,
    });
  },

  async listHomeBootstrapWithRows(
    curation: Parameters<typeof contentRepository.listHomeBootstrapWithRows>[0],
    explicitIds: string[] = [],
    options: { bypassCache?: boolean } = {}
  ): Promise<{ items: ContentRecord[]; rowItemIds: Record<string, string[]> }> {
    return contentRepository.listHomeBootstrapWithRows(curation, explicitIds, options);
  },

  async listHomeBootstrapPool(explicitIds: string[] = []): Promise<ContentRecord[]> {
    return contentRepository.listHomeBootstrapPool(explicitIds);
  },

  async searchPaginated(
    query: string,
    options: { type?: 'MOVIE' | 'SERIES'; genreSlug?: string; price?: 'all' | 'free' | 'paid'; page?: number; limit?: number } = {}
  ) {
    return contentRepository.searchPaginated(query, options);
  },

  async countPublished(filters: { type?: 'MOVIE' | 'SERIES'; genreSlug?: string; featured?: boolean } = {}): Promise<number> {
    return getOrLoadCached(
      `content:count:${filters.type ?? 'all'}:${filters.genreSlug ?? 'all'}:${filters.featured ?? 'any'}`,
      () => contentRepository.count({ ...filters, status: 'PUBLISHED' })
    );
  },

  async getFeatured(): Promise<ContentRecord[]> {
    return contentRepository.list({
      status: 'PUBLISHED',
      featured: true,
      limit: 5,
    });
  },

  async getDetails(idOrSlug: string): Promise<ContentDetailsResponse | null> {
    return getOrLoadCached(`content:details:${idOrSlug}`, async () => {
      const rawItem = await contentRepository.findByIdOrSlug(idOrSlug);
      if (!rawItem) return null;

      const item = await resolveAndPersistTmdbId(rawItem);

      let extendedDetails: Record<string, any> | null = null;
      try {
        const db = getAdapter();
        const { rows } = await db.query(
          `SELECT extra_json FROM metadata_enrichment_checklist WHERE content_id = ? LIMIT 1;`,
          [item.id]
        );
        const rawExtra = (rows[0] as any)?.extra_json;
        if (rawExtra && typeof rawExtra === 'string') {
          extendedDetails = JSON.parse(rawExtra);
        }
      } catch {
        // Table may not exist before migration 023 or parse failure
      }

      if (item.type === 'SERIES') {
        let seasons = await contentRepository.getSeasonsWithEpisodes(item.id);
        let totalEpisodes = seasons.reduce(
          (sum, s) => sum + (Array.isArray(s.episodes) ? s.episodes.length : 0),
          0
        );

        // Auto-hydrate missing TMDB seasons & episodes on-demand if series has 0 episodes in DB
        if (totalEpisodes === 0 && item.tmdb_id && /^\d+$/.test(String(item.tmdb_id).trim())) {
          seasons = await syncSeriesSeasonsAndEpisodesFromTmdb(item);
          totalEpisodes = seasons.reduce(
            (sum, s) => sum + (Array.isArray(s.episodes) ? s.episodes.length : 0),
            0
          );
        }

        const seasonsCount = seasons.length > 0 ? seasons.length : (item.seasonsCount || 1);
        return {
          ...item,
          seasons,
          seasonsCount,
          episodesCount: totalEpisodes,
          extendedDetails,
        };
      }

      return { ...item, extendedDetails };
    });
  },

  async search(
    query: string,
    options: { type?: 'MOVIE' | 'SERIES'; genreSlug?: string } = {}
  ): Promise<ContentRecord[]> {
    return contentRepository.search(query, options);
  },

  async getGenres(): Promise<GenreRecord[]> {
    return contentRepository.getAllGenres();
  },

  async getHero(): Promise<ContentRecord | null> {
    return contentRepository.getHero();
  },

  async getSpotlight(): Promise<ContentRecord | null> {
    return contentRepository.getSpotlight();
  },

  async getSpotlights(): Promise<ContentRecord[]> {
    return contentRepository.getSpotlights();
  },
};
