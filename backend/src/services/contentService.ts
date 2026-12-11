import { contentRepository, ContentRecord, GenreRecord, SeasonRecord } from '../repositories/contentRepository.js';
import { config } from '../config/env.js';
import { getAdapter } from '../db/adapter.js';

export interface ContentDetailsResponse extends ContentRecord {
  seasons?: SeasonRecord[];
  extendedDetails?: Record<string, any> | null;
}

const TMDB_BASE = 'https://api.themoviedb.org/3';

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
    const url = new URL(`${TMDB_BASE}/search/${searchType}`);
    url.searchParams.set('api_key', apiKey);
    url.searchParams.set('query', item.title);
    url.searchParams.set('include_adult', 'false');
    if (withYear && item.release_year) {
      url.searchParams.set(yearParam, String(item.release_year));
    }

    const res = await fetch(url.toString(), {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { results?: Array<{ id?: number }> };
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
    });
  },

  async getFeatured(): Promise<ContentRecord[]> {
    return contentRepository.list({
      status: 'PUBLISHED',
      featured: true,
      limit: 5,
    });
  },

  async getDetails(idOrSlug: string): Promise<ContentDetailsResponse | null> {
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
      const seasons = await contentRepository.getSeasonsWithEpisodes(item.id);
      return { ...item, seasons, extendedDetails };
    }

    return { ...item, extendedDetails };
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
