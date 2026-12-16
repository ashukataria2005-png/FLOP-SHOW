import { getAdapter } from '../db/adapter.js';
import { bumpConfigRevision } from '../services/configRevisionService.js';
import { getOrLoadCached } from '../services/responseCacheService.js';
import {
  fetchEligibleNonSerialCandidates,
  FLAGSHIP_NETWORK_TITLES,
  getFlagshipNetworkRank,
  isEligibleForBackendHomeSuggestions,
  SQL_EXCLUDE_INDIAN_TV_SERIAL,
} from '../utils/contentFilters.js';
import { CANONICAL_TMDB_MAPPINGS } from '../utils/tmdbCatalogMap.js';

export interface ContentRecord {
  id: string;
  type: 'MOVIE' | 'SERIES';
  title: string;
  slug: string;
  description: string;
  poster: string;
  backdrop: string;
  trailer_url: string | null;
  video_url: string | null;
  price: number;
  custom_price?: number | null;
  priceRupees?: number;
  customPriceRupees?: number | null;
  language: string;
  release_year: number;
  duration: string | null;
  age_rating: string;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  featured: number;
  trending_position: number | null;
  display_priority: number;
  category_label: string | null;
  tagline: string | null;
  about: string | null;
  rating: number;
  director: string | null;
  cast_json: string;
  created_at: string;
  updated_at: string;
  is_hero?: number;
  tmdb_id?: string | null;
  genres?: string[]; // array of genre names
  studios?: string[];
  networks?: string[];
  productionCompanies?: string[];
  tags?: string[];
  collections?: string[];
  network?: string | null;
  studio?: string | null;
  platform?: string | null;
  ottPlatform?: string | null;
  originCountries?: string[];
  originalLanguage?: string | null;
  seasonsCount?: number;
  episodesCount?: number;
}

export async function getDefaultPrices(): Promise<{ defaultMoviePrice: number; defaultSeriesPrice: number }> {
  return getOrLoadCached('content:default_prices', async () => {
    try {
      const db = getAdapter();
      const { rows } = await db.query(
        "SELECT key, value FROM app_settings WHERE key IN ('per_movie_price', 'per_series_price');"
      );
      let defaultMoviePrice = 30;
      let defaultSeriesPrice = 35;
      for (const r of rows as { key: string; value: string }[]) {
        if (r.key === 'per_movie_price') defaultMoviePrice = parseInt(r.value, 10) || 30;
        if (r.key === 'per_series_price') defaultSeriesPrice = parseInt(r.value, 10) || 35;
      }
      return { defaultMoviePrice, defaultSeriesPrice };
    } catch {
      return { defaultMoviePrice: 30, defaultSeriesPrice: 35 };
    }
  });
}

export function resolveContentPricing(
  r: ContentRecord,
  defaults: { defaultMoviePrice: number; defaultSeriesPrice: number }
): ContentRecord & { priceRupees: number; customPriceRupees: number | null } {
  // Free content (price === 0)
  if (r.price === 0) {
    return {
      ...r,
      price: 0,
      priceRupees: 0,
      custom_price: null,
      customPriceRupees: null
    };
  }

  // Individual/Custom Override Price (> 0)
  if (r.custom_price !== null && r.custom_price !== undefined && Number(r.custom_price) > 0) {
    const cpPaise = Number(r.custom_price);
    const cpRupees = Math.round(cpPaise / 100);
    return {
      ...r,
      price: cpPaise,
      priceRupees: cpRupees,
      custom_price: cpPaise,
      customPriceRupees: cpRupees
    };
  }

  // Fallback to central system defaults
  const defaultRupees = r.type === 'SERIES' ? defaults.defaultSeriesPrice : defaults.defaultMoviePrice;
  const defaultPaise = defaultRupees * 100;
  return {
    ...r,
    price: defaultPaise,
    priceRupees: defaultRupees,
    custom_price: null,
    customPriceRupees: null
  };
}

export interface GenreRecord {
  id: string;
  name: string;
  slug: string;
}

export interface SeasonRecord {
  id: string;
  content_id: string;
  season_number: number;
  title: string;
  created_at: string;
  episodes?: EpisodeRecord[];
}

export interface EpisodeRecord {
  id: string;
  season_id: string;
  episode_number: number;
  title: string;
  description: string | null;
  thumbnail: string | null;
  duration: string | null;
  duration_seconds: number;
  video_url: string;
  created_at: string;
  updated_at: string;
}

export async function hydrateContentRecords(
  records: ContentRecord[],
  options: { includeEpisodeCounts?: boolean } = {}
): Promise<ContentRecord[]> {
  if (records.length === 0) return [];
  const db = getAdapter();
  const contentIds = records.map(r => r.id);
  const placeholders = contentIds.map(() => '?').join(', ');
  const seriesIds = options.includeEpisodeCounts
    ? records.filter(r => r.type === 'SERIES').map(r => r.id)
    : [];

  const genresPromise = db.query(
    `SELECT cg.content_id, g.name
     FROM genres g
     JOIN content_genres cg ON g.id = cg.genre_id
     WHERE cg.content_id IN (${placeholders})
     ORDER BY g.name ASC;`,
    contentIds
  );

  const epCountsPromise =
    seriesIds.length > 0
      ? db
          .query(
            `SELECT s.content_id,
                    COUNT(DISTINCT s.id) as seasons_count,
                    COUNT(e.id) as episodes_count
             FROM seasons s
             LEFT JOIN episodes e ON e.season_id = s.id
             WHERE s.content_id IN (${seriesIds.map(() => '?').join(', ')})
             GROUP BY s.content_id;`,
            seriesIds
          )
          .catch(() => ({ rows: [] as any[] }))
      : Promise.resolve({ rows: [] as any[] });

  const [{ rows: genreRows }, { rows: epCountRows }, defaultPrices] = await Promise.all([
    genresPromise,
    epCountsPromise,
    getDefaultPrices(),
  ]);

  const genresByContentId = new Map<string, string[]>();
  for (const gr of genreRows as { content_id: string; name: string }[]) {
    if (!genresByContentId.has(gr.content_id)) {
      genresByContentId.set(gr.content_id, []);
    }
    genresByContentId.get(gr.content_id)!.push(gr.name);
  }

  const seriesCountsMap = new Map<string, { seasonsCount: number; episodesCount: number }>();
  for (const ec of epCountRows as Array<{
    content_id: string;
    seasons_count?: number | string;
    episodes_count?: number | string;
  }>) {
    seriesCountsMap.set(ec.content_id, {
      seasonsCount: Number(ec.seasons_count || 0),
      episodesCount: Number(ec.episodes_count || 0),
    });
  }

  return records.map(r => {
    const slugKey = (r.slug || '').toLowerCase();
    const idKey = (r.id || '').toLowerCase();
    const tmdbId =
      r.tmdb_id ||
      CANONICAL_TMDB_MAPPINGS[slugKey]?.externalId ||
      CANONICAL_TMDB_MAPPINGS[idKey]?.externalId ||
      null;

    let originCountries: string[] | undefined;
    let originalLanguage: string | null = null;
    let studios: string[] | undefined;
    let networks: string[] | undefined;
    let productionCompanies: string[] | undefined;
    let tags: string[] | undefined;
    let collections: string[] | undefined;
    let network: string | null = null;
    let studio: string | null = null;
    let platform: string | null = null;
    let ottPlatform: string | null = null;
    let metaSeasonCount: number | undefined;
    let metaEpisodeCount: number | undefined;

    const rawExtra = (r as any).mec_extra_json;
    if (typeof rawExtra === 'string' && rawExtra.trim()) {
      try {
        const parsedExtra = JSON.parse(rawExtra) as Record<string, unknown>;
        if (Array.isArray(parsedExtra.countries)) {
          originCountries = parsedExtra.countries.map(c => String(c).trim()).filter(Boolean);
        }
        if (typeof parsedExtra.originalLanguage === 'string' && parsedExtra.originalLanguage.trim()) {
          originalLanguage = parsedExtra.originalLanguage.trim();
        }
        if (Array.isArray(parsedExtra.studios)) {
          studios = parsedExtra.studios.map(s => String(s).trim()).filter(Boolean);
        }
        if (Array.isArray(parsedExtra.networks)) {
          networks = parsedExtra.networks.map(s => String(s).trim()).filter(Boolean);
        } else if (studios && r.type === 'SERIES') {
          networks = studios;
        }
        if (Array.isArray(parsedExtra.productionCompanies)) {
          productionCompanies = parsedExtra.productionCompanies.map(s => String(s).trim()).filter(Boolean);
        } else if (studios && r.type === 'MOVIE') {
          productionCompanies = studios;
        }
        if (Array.isArray(parsedExtra.tags)) {
          tags = parsedExtra.tags.map(s => String(s).trim()).filter(Boolean);
        }
        if (Array.isArray(parsedExtra.collections)) {
          collections = parsedExtra.collections.map(s => String(s).trim()).filter(Boolean);
        }
        if (typeof parsedExtra.network === 'string' && parsedExtra.network.trim()) {
          network = parsedExtra.network.trim();
        }
        if (typeof parsedExtra.studio === 'string' && parsedExtra.studio.trim()) {
          studio = parsedExtra.studio.trim();
        }
        if (typeof parsedExtra.platform === 'string' && parsedExtra.platform.trim()) {
          platform = parsedExtra.platform.trim();
        }
        if (typeof parsedExtra.ottPlatform === 'string' && parsedExtra.ottPlatform.trim()) {
          ottPlatform = parsedExtra.ottPlatform.trim();
        }
        if (typeof parsedExtra.seasonCount === 'number' && parsedExtra.seasonCount > 0) {
          metaSeasonCount = parsedExtra.seasonCount;
        }
        if (typeof parsedExtra.episodeCount === 'number' && parsedExtra.episodeCount > 0) {
          metaEpisodeCount = parsedExtra.episodeCount;
        }
      } catch {
        // ignore malformed metadata extra_json
      }
    }

    const dbCounts = r.type === 'SERIES' ? seriesCountsMap.get(r.id) : undefined;
    const resolvedSeasonsCount =
      r.type === 'SERIES'
        ? (dbCounts && dbCounts.seasonsCount > 0 ? dbCounts.seasonsCount : metaSeasonCount)
        : undefined;
    const resolvedEpisodesCount =
      r.type === 'SERIES'
        ? (dbCounts && dbCounts.episodesCount > 0 ? dbCounts.episodesCount : metaEpisodeCount)
        : undefined;

    const priced = resolveContentPricing(
      {
        ...r,
        tmdb_id: tmdbId,
        genres: genresByContentId.get(r.id) || [],
      },
      defaultPrices
    );

    return {
      ...priced,
      ...(resolvedSeasonsCount ? { seasonsCount: resolvedSeasonsCount } : {}),
      ...(resolvedEpisodesCount !== undefined ? { episodesCount: resolvedEpisodesCount } : {}),
      ...(originCountries ? { originCountries } : {}),
      ...(originalLanguage ? { originalLanguage } : {}),
      ...(studios && studios.length > 0 ? { studios } : {}),
      ...(networks && networks.length > 0 ? { networks } : {}),
      ...(productionCompanies && productionCompanies.length > 0 ? { productionCompanies } : {}),
      ...(tags && tags.length > 0 ? { tags } : {}),
      ...(collections && collections.length > 0 ? { collections } : {}),
      ...(network ? { network } : {}),
      ...(studio ? { studio } : {}),
      ...(platform ? { platform } : {}),
      ...(ottPlatform ? { ottPlatform } : {}),
    };
  });
}

export const contentRepository = {
  getDefaultPrices,
  resolveContentPricing,

  async list(
    filters: {
      status?: 'PUBLISHED' | 'DRAFT' | 'ARCHIVED' | 'ALL';
      type?: 'MOVIE' | 'SERIES';
      genreSlug?: string;
      featured?: boolean;
      trendingOnly?: boolean;
      search?: string;
      sortBy?: 'newest' | 'oldest' | 'title' | 'price_asc' | 'price_desc' | 'featured' | 'priority';
      limit?: number;
      offset?: number;
      all?: boolean;
      includeEpisodeCounts?: boolean;
    } = {}
  ): Promise<ContentRecord[]> {
    const executeQuery = async (): Promise<ContentRecord[]> => {
      const db = getAdapter();
      const joinParams: (string | number)[] = [];
      const whereConditions: string[] = [];
      const whereParams: (string | number)[] = [];

      let genreJoin = '';
      if (filters.genreSlug && filters.genreSlug.toLowerCase() !== 'all') {
        genreJoin = `
          JOIN content_genres cg ON c.id = cg.content_id
          JOIN genres g ON cg.genre_id = g.id AND (g.slug = ? OR g.name = ?)
        `;
        joinParams.push(filters.genreSlug.toLowerCase(), filters.genreSlug);
      }

      if (filters.status && filters.status !== 'ALL') {
        whereConditions.push('(c.status = ? OR (c.status IS NULL AND ? = \'PUBLISHED\'))');
        whereParams.push(filters.status, filters.status);
      } else if (!filters.status) {
        whereConditions.push("(c.status = 'PUBLISHED' OR c.status IS NULL OR c.status = 'ACTIVE' OR LOWER(c.status) = 'published' OR c.status = '')");
      }

      if (filters.type) {
        whereConditions.push('c.type = ?');
        whereParams.push(filters.type);
      }

      if (filters.featured !== undefined) {
        whereConditions.push('c.featured = ?');
        whereParams.push(filters.featured ? 1 : 0);
      }

      if (filters.trendingOnly) {
        whereConditions.push('c.trending_position IS NOT NULL');
      }

      if (filters.search && filters.search.trim() !== '') {
        whereConditions.push('(LOWER(c.title) LIKE ? OR LOWER(c.description) LIKE ? OR LOWER(c.director) LIKE ? OR LOWER(c.slug) LIKE ? OR c.tmdb_id LIKE ?)');
        const term = `%${filters.search.trim().toLowerCase()}%`;
        whereParams.push(term, term, term, term, term);
      }

      const SORT_COLUMN_MAP: Record<string, string> = {
        newest: 'c.created_at DESC, c.release_year DESC',
        oldest: 'c.created_at ASC, c.release_year ASC',
        title: 'c.title ASC',
        price_asc: 'c.price ASC',
        price_desc: 'c.price DESC',
        priority: 'c.display_priority DESC, c.created_at DESC',
        featured: 'c.featured DESC, c.release_year DESC, c.created_at DESC',
      };
      const orderBy =
        (filters.sortBy && SORT_COLUMN_MAP[filters.sortBy]) ||
        'c.featured DESC, c.release_year DESC, c.created_at DESC';

      const whereClause = whereConditions.length > 0 ? `WHERE ${whereConditions.join(' AND ')}` : '';
      const limit = filters.all
        ? 10000
        : Math.min(10000, Math.max(1, Math.trunc(Number(filters.limit ?? 1000) || 1000)));
      const offset = Math.max(0, Math.trunc(Number(filters.offset ?? 0) || 0));

      const sql = `
        SELECT DISTINCT c.*,
               mec.extra_json as mec_extra_json,
               COALESCE((SELECT url FROM media WHERE content_id = c.id AND media_type = 'MAIN' AND is_active = 1 ORDER BY created_at DESC LIMIT 1), c.video_url) as video_url,
               COALESCE((SELECT url FROM media WHERE content_id = c.id AND media_type = 'TRAILER' AND is_active = 1 ORDER BY created_at DESC LIMIT 1), c.trailer_url) as trailer_url
        FROM content c
        LEFT JOIN metadata_enrichment_checklist mec ON mec.content_id = c.id
        ${genreJoin}
        ${whereClause}
        ORDER BY ${orderBy}
        LIMIT ? OFFSET ?;
      `;

      const allParams = [...joinParams, ...whereParams, limit, offset];
      let rows: any[] = [];
      try {
        const result = await db.query(sql, allParams);
        rows = result.rows as any[];
      } catch {
        const fallbackSql = `
          SELECT DISTINCT c.*,
                 COALESCE((SELECT url FROM media WHERE content_id = c.id AND media_type = 'MAIN' AND is_active = 1 ORDER BY created_at DESC LIMIT 1), c.video_url) as video_url,
                 COALESCE((SELECT url FROM media WHERE content_id = c.id AND media_type = 'TRAILER' AND is_active = 1 ORDER BY created_at DESC LIMIT 1), c.trailer_url) as trailer_url
          FROM content c
          ${genreJoin}
          ${whereClause}
          ORDER BY ${orderBy}
          LIMIT ? OFFSET ?;
        `;
        const result = await db.query(fallbackSql, allParams);
        rows = result.rows as any[];
      }

      return hydrateContentRecords(rows as ContentRecord[], {
        includeEpisodeCounts: Boolean(filters.includeEpisodeCounts),
      });
    };

    if (filters.search && filters.search.trim() !== '') {
      return executeQuery();
    }

    const cacheKey = `content:list:${JSON.stringify({
      status: filters.status ?? 'PUBLISHED',
      type: filters.type ?? null,
      genreSlug: filters.genreSlug ?? null,
      featured: filters.featured ?? null,
      trendingOnly: filters.trendingOnly ?? null,
      sortBy: filters.sortBy ?? null,
      limit: filters.all ? 'all' : (filters.limit ?? 1000),
      offset: filters.offset ?? 0,
      epCounts: Boolean(filters.includeEpisodeCounts),
    })}`;
    return getOrLoadCached(cacheKey, executeQuery);
  },

  /**
   * Builds a lightweight Home Page bootstrap pool AND per-row ID lists (up to 24 titles
   * per enabled Admin "Rows & Shuffles" category) so every visible row stays populated
   * with flagship series first and zero Indian TV serials.
   */
  async listHomeBootstrapWithRows(
    curation: {
      rowOrder?: string[];
      rows?: Record<string, { key: string; label?: string; pinnedIds?: string[]; hidden?: boolean; shuffleSeed?: number }>;
      mainHeroId?: string | null;
      heroCarouselIds?: string[];
      top10Ids?: string[];
      trendingTop3Ids?: string[];
    } | null,
    explicitIds: string[] = [],
    options: { bypassCache?: boolean } = {}
  ): Promise<{ items: ContentRecord[]; rowItemIds: Record<string, string[]> }> {
    const enabledRowKeys = Array.from(
      new Set([
        ...(Array.isArray(curation?.rowOrder) ? curation!.rowOrder! : []),
        ...Object.keys(curation?.rows || {}),
      ])
    ).filter((k) => {
      if (!k || k === 'hero') return false;
      const cfg = curation?.rows?.[k];
      return !cfg?.hidden;
    });

    const cleanExplicit = Array.from(new Set(explicitIds.map(id => String(id || '').trim()).filter(Boolean)));
    const cacheKey = `content:home_with_rows:${enabledRowKeys.join(',')}:${cleanExplicit.slice(0, 40).join(',')}`;

    const runQuery = async (): Promise<{ items: ContentRecord[]; rowItemIds: Record<string, string[]> }> => {
      const db = getAdapter();
      const publishedCond = `(c.status = 'PUBLISHED' OR c.status IS NULL OR c.status = 'ACTIVE' OR LOWER(c.status) = 'published' OR c.status = '')`;
      const nonSerialSql = `(${publishedCond}) AND ${SQL_EXCLUDE_INDIAN_TV_SERIAL.replace(/\bcontent\.id\b/g, 'c.id').replace(/\bcategory_label\b/g, 'c.category_label')}
        AND NOT EXISTS (
          SELECT 1 FROM content_genres cg JOIN genres g ON cg.genre_id = g.id
          WHERE cg.content_id = c.id AND LOWER(g.name) IN ('soap', 'reality', 'talk', 'news')
        )
        AND NOT (
          c.type = 'SERIES'
          AND (SELECT COUNT(*) FROM seasons s JOIN episodes e ON e.season_id = s.id WHERE s.content_id = c.id) > 60
          AND (
            LOWER(COALESCE(c.language, '')) IN ('hi','hindi','ta','tamil','te','telugu','ml','malayalam','kn','kannada','bn','bengali','mr','marathi','pa','punjabi','gu','gujarati')
            OR LOWER(COALESCE(mec.extra_json, '')) LIKE '%"in"%'
            OR LOWER(COALESCE(mec.extra_json, '')) LIKE '%"india"%'
          )
        )`;
      const baseCols = `
        c.id, c.type, c.title, c.slug, c.poster, c.backdrop, c.price, c.custom_price,
        c.language, c.release_year, c.status, c.featured, c.trending_position, c.display_priority,
        c.category_label, c.tagline, c.description, c.rating, c.is_hero, c.tmdb_id,
        mec.extra_json as mec_extra_json
      `;
      const fameOrderSql = `(CASE WHEN COALESCE(c.release_year, 0) <= 2026 THEN 1 ELSE 0 END) DESC, (CASE WHEN c.backdrop IS NOT NULL AND c.backdrop != '' THEN 1 ELSE 0 END) DESC, (CASE WHEN COALESCE(c.featured, 0) = 1 THEN 20 ELSE 0 END + (CASE WHEN COALESCE(c.rating, 0) > 9.6 THEN 6.5 ELSE COALESCE(c.rating, 7.0) END) * 15) DESC, c.release_year DESC`;

      const rowRegexMap: Record<string, string> = {
        collection_hbo: '(hbo|hbo max|home box office)',
        collection_paramount: '(paramount|101 studios|mtv entertainment studios|cbs studios)',
        collection_marvel: '(marvel|mcu)',
        collection_dc: '(dc studios|dc entertainment|dc comics|dc universe)',
        collection_warner: '(warner|new line cinema)',
        collection_universal: '(universal pictures|universal studios|universal television)',
        collection_sony: '(sony pictures|columbia pictures|tristar)',
        collection_disney: '(disney|pixar|20th century)',
        collection_spiderman: '(spider-man|spider-verse|spiderman)',
        netflix: 'netflix',
        'amazon prime': '(amazon|prime video)',
        'prime video': '(amazon|prime video)',
        'apple tv+': '(apple tv|apple original|apple studios)',
        'apple tv': '(apple tv|apple original|apple studios)',
      };

      const genreMap: Record<string, string[]> = {
        genre_action: ['action'],
        genre_thriller: ['thriller'],
        genre_comedy: ['comedy'],
        genre_crime: ['crime'],
        genre_scifi: ['sci-fi', 'science fiction', 'sci fi'],
        genre_drama: ['drama'],
        genre_fantasy: ['fantasy', 'adventure'],
        genre_romance: ['romance'],
        genre_mystery: ['mystery'],
        genre_horror: ['horror'],
      };

      const queryForRow = async (rowKey: string): Promise<ContentRecord[]> => {
        const keyLower = rowKey.toLowerCase();
        const pinned = Array.isArray(curation?.rows?.[rowKey]?.pinnedIds) ? curation!.rows![rowKey].pinnedIds : [];

        let sql = '';
        let params: any[] = [];

        if (keyLower === 'latest_indian_series') {
          sql = `SELECT ${baseCols} FROM content c LEFT JOIN metadata_enrichment_checklist mec ON mec.content_id = c.id
                 WHERE ${nonSerialSql} AND c.type = 'SERIES'
                   AND (c.release_year >= 2020 OR LOWER(c.title) IN ('mirzapur', 'sacred games', 'the family man', 'kota factory', 'delhi crime', 'gullak'))
                   AND (LOWER(COALESCE(c.language, '')) IN ('hi','hindi') OR LOWER(COALESCE(mec.extra_json, '')) LIKE '%"originallanguage":"hi"%')
                 ORDER BY c.release_year DESC, ${fameOrderSql} LIMIT 64;`;
        } else if (keyLower === 'latest_indian_movies' || keyLower === 'desi_indian') {
          sql = `SELECT ${baseCols} FROM content c LEFT JOIN metadata_enrichment_checklist mec ON mec.content_id = c.id
                 WHERE ${nonSerialSql} AND c.release_year >= 2020
                   AND (LOWER(COALESCE(c.language, '')) IN ('hi','hindi') OR LOWER(COALESCE(mec.extra_json, '')) LIKE '%"originallanguage":"hi"%')
                 ORDER BY c.release_year DESC, ${fameOrderSql} LIMIT 64;`;
        } else if (keyLower === 'free') {
          sql = `SELECT ${baseCols} FROM content c LEFT JOIN metadata_enrichment_checklist mec ON mec.content_id = c.id
                 WHERE ${nonSerialSql} AND c.price = 0
                 ORDER BY ${fameOrderSql} LIMIT 36;`;
        } else if (keyLower === 'trending') {
          sql = `SELECT ${baseCols} FROM content c LEFT JOIN metadata_enrichment_checklist mec ON mec.content_id = c.id
                 WHERE ${nonSerialSql} AND (c.trending_position IS NOT NULL OR c.release_year >= 2018)
                 ORDER BY CASE WHEN c.trending_position IS NOT NULL THEN c.trending_position ELSE 99 END ASC, ${fameOrderSql} LIMIT 64;`;
        } else if (keyLower === 'top_rated') {
          sql = `SELECT ${baseCols} FROM content c LEFT JOIN metadata_enrichment_checklist mec ON mec.content_id = c.id
                 WHERE ${nonSerialSql} AND COALESCE(c.rating, 0) >= 7.8 AND COALESCE(c.rating, 0) <= 9.6 AND c.release_year >= 2016
                 ORDER BY c.rating DESC, c.release_year DESC LIMIT 64;`;
        } else if (keyLower === 'new_releases') {
          sql = `SELECT ${baseCols} FROM content c LEFT JOIN metadata_enrichment_checklist mec ON mec.content_id = c.id
                 WHERE ${nonSerialSql} AND c.release_year >= 2024
                 ORDER BY c.release_year DESC, ${fameOrderSql} LIMIT 64;`;
        } else if (keyLower === 'movies_all') {
          sql = `SELECT ${baseCols} FROM content c LEFT JOIN metadata_enrichment_checklist mec ON mec.content_id = c.id
                 WHERE ${nonSerialSql} AND c.type = 'MOVIE' AND c.release_year >= 2016
                 ORDER BY ${fameOrderSql} LIMIT 64;`;
        } else if (keyLower === 'series_all') {
          sql = `SELECT ${baseCols} FROM content c LEFT JOIN metadata_enrichment_checklist mec ON mec.content_id = c.id
                 WHERE ${nonSerialSql} AND c.type = 'SERIES' AND c.release_year >= 2016
                 ORDER BY ${fameOrderSql} LIMIT 64;`;
        } else if (keyLower === 'world_cinema') {
          sql = `SELECT ${baseCols} FROM content c LEFT JOIN metadata_enrichment_checklist mec ON mec.content_id = c.id
                 WHERE ${nonSerialSql} AND c.release_year >= 2016
                   AND LOWER(COALESCE(c.language, '')) NOT IN ('english', 'en', 'hindi', 'hi', '')
                 ORDER BY ${fameOrderSql} LIMIT 64;`;
        } else if (keyLower === 'top10') {
          sql = `SELECT ${baseCols} FROM content c LEFT JOIN metadata_enrichment_checklist mec ON mec.content_id = c.id
                 WHERE ${nonSerialSql} AND c.release_year >= 2018
                 ORDER BY ${fameOrderSql} LIMIT 48;`;
        } else if (genreMap[keyLower]) {
          const gNames = genreMap[keyLower];
          sql = `SELECT ${baseCols} FROM content c LEFT JOIN metadata_enrichment_checklist mec ON mec.content_id = c.id
                 WHERE ${nonSerialSql} AND c.release_year >= 2016
                   AND EXISTS (
                     SELECT 1 FROM content_genres cg JOIN genres g ON cg.genre_id = g.id
                     WHERE cg.content_id = c.id AND LOWER(g.name) IN (${gNames.map(() => '?').join(', ')})
                   )
                 ORDER BY ${fameOrderSql} LIMIT 64;`;
          params = [...gNames];
        } else {
          const flagshipList = FLAGSHIP_NETWORK_TITLES[keyLower] || [];
          const regexPattern = rowRegexMap[keyLower];
          const labelKeyword = (curation?.rows?.[rowKey]?.label || rowKey)
            .replace(/^collection_/i, '')
            .replace(/[_-]+/g, ' ')
            .replace(/\bcollection\b/gi, '')
            .trim()
            .toLowerCase();

          const matchConds: string[] = [];
          const condParams: any[] = [];
          if (regexPattern) {
            matchConds.push(`LOWER(COALESCE(mec.extra_json, '')) ~ ?`);
            condParams.push(regexPattern);
          } else if (labelKeyword) {
            const kw = `%${labelKeyword}%`;
            matchConds.push(`(LOWER(COALESCE(mec.extra_json, '')) LIKE ? OR LOWER(c.title) LIKE ?)`);
            condParams.push(kw, kw);
          }
          if (keyLower === 'collection_spiderman') {
            matchConds.push(`LOWER(c.title) LIKE '%spider-man%' OR LOWER(c.title) LIKE '%spider man%'`);
          }
          if (flagshipList.length > 0) {
            matchConds.push(`LOWER(c.title) IN (${flagshipList.map(() => '?').join(', ')})`);
            condParams.push(...flagshipList);
          }
          if (keyLower === 'korean' || keyLower === 'k-drama' || keyLower === 'kdrama') {
            matchConds.push(`LOWER(COALESCE(c.language, '')) IN ('ko','korean') OR LOWER(COALESCE(mec.extra_json, '')) LIKE '%"kr"%'`);
          }
          if (keyLower === 'anime') {
            matchConds.push(`EXISTS (SELECT 1 FROM content_genres cg JOIN genres g ON cg.genre_id = g.id WHERE cg.content_id = c.id AND LOWER(g.name) = 'anime')`);
          }

          if (matchConds.length === 0) return [];
          sql = `SELECT ${baseCols} FROM content c LEFT JOIN metadata_enrichment_checklist mec ON mec.content_id = c.id
                 WHERE ${nonSerialSql} AND (${matchConds.join(' OR ')})
                 ORDER BY ${fameOrderSql} LIMIT 48;`;
          params = condParams;
        }

        const res = await db.query(sql, params).catch(() => ({ rows: [] as any[] }));
        let rows = (res.rows || []) as ContentRecord[];

        if (pinned.length > 0) {
          const pinRes = await db
            .query(
              `SELECT ${baseCols} FROM content c LEFT JOIN metadata_enrichment_checklist mec ON mec.content_id = c.id
               WHERE ${publishedCond} AND c.id IN (${pinned.map(() => '?').join(', ')});`,
              pinned
            )
            .catch(() => ({ rows: [] as any[] }));
          const pinnedRows = (pinRes.rows || []) as ContentRecord[];
          const pinMap = new Map(pinnedRows.map(r => [r.id, r]));
          const orderedPinned = pinned.map(id => pinMap.get(id)).filter((r): r is ContentRecord => Boolean(r));
          const seenPin = new Set(orderedPinned.map(r => r.id));
          rows = [...orderedPinned, ...rows.filter(r => !seenPin.has(r.id))];
        }

        // Rank flagship network titles (Game of Thrones, House of the Dragon, Yellowstone, etc.) first
        if (FLAGSHIP_NETWORK_TITLES[keyLower]) {
          rows.sort((a, b) => {
            const rankA = getFlagshipNetworkRank(a.title, keyLower);
            const rankB = getFlagshipNetworkRank(b.title, keyLower);
            if (rankB !== rankA) return rankB - rankA;
            return (Number(b.rating || 0) - Number(a.rating || 0)) || (Number(b.release_year || 0) - Number(a.release_year || 0));
          });
        }

        return rows;
      };

      const explicitBucketPromise = cleanExplicit.length > 0
        ? db.query(
            `SELECT ${baseCols} FROM content c
             LEFT JOIN metadata_enrichment_checklist mec ON mec.content_id = c.id
             WHERE ${publishedCond}
               AND (c.id IN (${cleanExplicit.map(() => '?').join(', ')}) OR c.is_hero = 1 OR c.trending_position IS NOT NULL OR c.featured = 1)
             LIMIT 140;`,
            cleanExplicit
          ).catch(() => ({ rows: [] as any[] }))
        : db.query(
            `SELECT ${baseCols} FROM content c
             LEFT JOIN metadata_enrichment_checklist mec ON mec.content_id = c.id
             WHERE ${publishedCond}
               AND (c.is_hero = 1 OR c.trending_position IS NOT NULL OR c.featured = 1)
             LIMIT 60;`
          ).catch(() => ({ rows: [] as any[] }));

      // Run targeted per-row queries cleanly in parallel batches
      const rowResultsEntries: Array<[string, ContentRecord[]]> = [];
      const rowBatchSize = 8;
      for (let i = 0; i < enabledRowKeys.length; i += rowBatchSize) {
        const slice = enabledRowKeys.slice(i, i + rowBatchSize);
        const batchOut = await Promise.all(
          slice.map(async (rk): Promise<[string, ContentRecord[]]> => [rk, await queryForRow(rk)])
        );
        rowResultsEntries.push(...batchOut);
      }

      const explicitBucket = await explicitBucketPromise;
      const candidateMap = new Map<string, ContentRecord>();
      for (const r of (explicitBucket.rows || []) as ContentRecord[]) {
        if (r && r.id && !candidateMap.has(r.id)) candidateMap.set(r.id, r);
      }
      for (const [, rows] of rowResultsEntries) {
        for (const r of rows) {
          if (r && r.id && !candidateMap.has(r.id)) candidateMap.set(r.id, r);
        }
      }

      // Check episode counts ONLY for SERIES candidates in this small pool to exclude Indian daily soaps >60 eps
      const seriesIds = Array.from(candidateMap.values())
        .filter(r => r.type === 'SERIES')
        .map(r => r.id);
      const epCountMap = new Map<string, number>();
      if (seriesIds.length > 0) {
        const epRes = await db
          .query(
            `SELECT s.content_id, COUNT(e.id) AS episode_count
             FROM seasons s
             LEFT JOIN episodes e ON e.season_id = s.id
             WHERE s.content_id IN (${seriesIds.map(() => '?').join(', ')})
             GROUP BY s.content_id;`,
            seriesIds
          )
          .catch(() => ({ rows: [] as any[] }));
        for (const row of (epRes.rows || []) as Array<{ content_id: string; episode_count: number | string }>) {
          epCountMap.set(String(row.content_id), Number(row.episode_count || 0));
        }
      }

      const hydratedAll = await hydrateContentRecords(Array.from(candidateMap.values()), {
        includeEpisodeCounts: false,
      });
      const hydratedById = new Map(hydratedAll.map(item => [item.id, item]));

      const isRecordEligible = (rec: ContentRecord): boolean =>
        isEligibleForBackendHomeSuggestions({
          id: rec.id,
          title: rec.title,
          type: rec.type,
          description: rec.description,
          tagline: rec.tagline,
          category_label: rec.category_label,
          language: rec.language,
          original_language: rec.originalLanguage,
          origin_countries: rec.originCountries,
          release_year: rec.release_year,
          extra_json: (candidateMap.get(rec.id) as any)?.mec_extra_json || (rec as any).mec_extra_json || null,
          genres: rec.genres,
          episode_count: epCountMap.get(rec.id) ?? rec.episodesCount ?? 0,
        });

      const finalPoolMap = new Map<string, ContentRecord>();
      for (const r of (explicitBucket.rows || []) as ContentRecord[]) {
        const h = hydratedById.get(r.id);
        if (h && isRecordEligible(h)) {
          finalPoolMap.set(h.id, h);
        }
      }

      const rowItemIds: Record<string, string[]> = {};
      for (const [rk, rawRows] of rowResultsEntries) {
        const pickedIds: string[] = [];
        const seen = new Set<string>();
        for (const rawRow of rawRows) {
          if (seen.has(rawRow.id)) continue;
          const h = hydratedById.get(rawRow.id);
          if (!h || !isRecordEligible(h)) continue;
          seen.add(h.id);
          pickedIds.push(h.id);
          if (!finalPoolMap.has(h.id)) finalPoolMap.set(h.id, h);
          if (pickedIds.length >= 24) break;
        }
        rowItemIds[rk] = pickedIds;
      }

      return {
        items: Array.from(finalPoolMap.values()),
        rowItemIds,
      };
    };

    return options.bypassCache ? runQuery() : getOrLoadCached(cacheKey, runQuery);
  },

  async listHomeBootstrapPool(explicitIds: string[] = []): Promise<ContentRecord[]> {
    const res = await this.listHomeBootstrapWithRows(null, explicitIds);
    return res.items;
  },

  async count(
    filters: {
      status?: 'PUBLISHED' | 'DRAFT' | 'ARCHIVED' | 'ALL';
      type?: 'MOVIE' | 'SERIES';
      genreSlug?: string;
      featured?: boolean;
      trendingOnly?: boolean;
      search?: string;
    } = {}
  ): Promise<number> {
    const db = getAdapter();
    const joinParams: (string | number)[] = [];
    const whereConditions: string[] = [];
    const whereParams: (string | number)[] = [];

    let genreJoin = '';
    if (filters.genreSlug && filters.genreSlug.toLowerCase() !== 'all') {
      genreJoin = `
        JOIN content_genres cg ON c.id = cg.content_id
        JOIN genres g ON cg.genre_id = g.id AND (g.slug = ? OR g.name = ?)
      `;
      joinParams.push(filters.genreSlug.toLowerCase(), filters.genreSlug);
    }

    if (filters.status && filters.status !== 'ALL') {
      whereConditions.push("(c.status = ? OR (c.status IS NULL AND ? = 'PUBLISHED'))");
      whereParams.push(filters.status, filters.status);
    } else if (!filters.status) {
      whereConditions.push("(c.status = 'PUBLISHED' OR c.status IS NULL OR c.status = 'ACTIVE' OR LOWER(c.status) = 'published' OR c.status = '')");
    }

    if (filters.type) {
      whereConditions.push('c.type = ?');
      whereParams.push(filters.type);
    }

    if (filters.featured !== undefined) {
      whereConditions.push('c.featured = ?');
      whereParams.push(filters.featured ? 1 : 0);
    }

    if (filters.trendingOnly) {
      whereConditions.push('c.trending_position IS NOT NULL');
    }

    if (filters.search && filters.search.trim() !== '') {
      whereConditions.push('(LOWER(c.title) LIKE ? OR LOWER(c.description) LIKE ? OR LOWER(c.director) LIKE ? OR LOWER(c.slug) LIKE ? OR c.tmdb_id LIKE ?)');
      const term = `%${filters.search.trim().toLowerCase()}%`;
      whereParams.push(term, term, term, term, term);
    }

    const whereClause = whereConditions.length > 0 ? `WHERE ${whereConditions.join(' AND ')}` : '';
    const { rows } = await db.query(
      `SELECT COUNT(DISTINCT c.id) as cnt FROM content c ${genreJoin} ${whereClause};`,
      [...joinParams, ...whereParams]
    );
    return Number((rows[0] as any)?.cnt || 0);
  },

  async findByIdOrSlug(idOrSlug: string): Promise<ContentRecord | null> {
    const db = getAdapter();
    const { rows } = await db.query(
      `SELECT c.*,
              COALESCE((SELECT url FROM media WHERE content_id = c.id AND media_type = 'MAIN' AND is_active = 1 ORDER BY created_at DESC LIMIT 1), c.video_url) as video_url,
              COALESCE((SELECT url FROM media WHERE content_id = c.id AND media_type = 'TRAILER' AND is_active = 1 ORDER BY created_at DESC LIMIT 1), c.trailer_url) as trailer_url
       FROM content c WHERE c.id = ? OR c.slug = ?;`,
      [idOrSlug, idOrSlug]
    );
    if (!rows[0]) return null;
    const row = rows[0] as ContentRecord;
    const tmdbId =
      row.tmdb_id ||
      CANONICAL_TMDB_MAPPINGS[(row.slug || '').toLowerCase()]?.externalId ||
      CANONICAL_TMDB_MAPPINGS[(row.id || '').toLowerCase()]?.externalId ||
      null;

    const defaultPrices = await getDefaultPrices();
    return resolveContentPricing({
      ...row,
      tmdb_id: tmdbId,
      genres: await contentRepository.getGenresForContent(row.id),
    }, defaultPrices);
  },

  async search(
    query: string,
    options: { type?: 'MOVIE' | 'SERIES'; genreSlug?: string; price?: 'all' | 'free' | 'paid'; page?: number; limit?: number } = {}
  ): Promise<ContentRecord[]> {
    const result = await this.searchPaginated(query, options);
    return result.items;
  },

  async searchPaginated(
    query: string,
    options: { type?: 'MOVIE' | 'SERIES'; genreSlug?: string; price?: 'all' | 'free' | 'paid'; page?: number; limit?: number } = {}
  ): Promise<{ items: ContentRecord[]; total: number; page: number; limit: number; hasMore: boolean; freeCount: number }> {
    const db = getAdapter();
    const joinParams: (string | number)[] = [];
    const whereConditions: string[] = [
      "(c.status = 'PUBLISHED' OR c.status IS NULL OR c.status = 'ACTIVE' OR LOWER(c.status) = 'published' OR c.status = '')",
    ];
    const whereParams: (string | number)[] = [];

    const BRAND_OR_NETWORK_SLUGS = new Set([
      'marvel', 'dc', 'hbo', 'spider-man', 'spiderman',
      'warner bros.', 'warner bros', 'universal pictures', 'universal',
      'sony pictures', 'sony', 'paramount pictures', 'paramount', 'disney',
    ]);

    let genreWhere = '';
    const cleanGenre = (options.genreSlug || '').trim();
    if (cleanGenre && cleanGenre.toLowerCase() !== 'all') {
      if (BRAND_OR_NETWORK_SLUGS.has(cleanGenre.toLowerCase())) {
        const kw = `%${cleanGenre.toLowerCase().replace(/\./g, '')}%`;
        whereConditions.push(
          `(LOWER(c.title) LIKE ? OR LOWER(COALESCE(c.description, '')) LIKE ? OR LOWER(COALESCE(mec.extra_json, '')) LIKE ?)`
        );
        whereParams.push(kw, kw, kw);
      } else {
        genreWhere = `EXISTS (
          SELECT 1 FROM content_genres cg
          JOIN genres g ON cg.genre_id = g.id
          WHERE cg.content_id = c.id AND (LOWER(g.slug) = ? OR LOWER(g.name) = ?)
        )`;
        whereConditions.push(genreWhere);
        whereParams.push(cleanGenre.toLowerCase(), cleanGenre.toLowerCase());
      }
    }

    const cleanQuery = query.trim().toLowerCase();
    if (cleanQuery !== '') {
      whereConditions.push(`(
        LOWER(c.title) LIKE ? OR
        LOWER(COALESCE(c.description, '')) LIKE ? OR
        LOWER(COALESCE(c.director, '')) LIKE ? OR
        LOWER(COALESCE(c.cast_json, '')) LIKE ? OR
        LOWER(COALESCE(c.slug, '')) LIKE ? OR
        CAST(COALESCE(c.tmdb_id, '') AS TEXT) LIKE ?
      )`);
      const term = `%${cleanQuery}%`;
      whereParams.push(term, term, term, term, term, term);
    }

    if (options.type) {
      whereConditions.push('c.type = ?');
      whereParams.push(options.type);
    }

    if (options.price === 'free') {
      whereConditions.push('c.price = 0');
    } else if (options.price === 'paid') {
      whereConditions.push('c.price > 0');
    }

    const limit = Math.min(100, Math.max(1, Math.trunc(Number(options.limit ?? 30) || 30)));
    const page = Math.max(1, Math.trunc(Number(options.page ?? 1) || 1));
    const offset = (page - 1) * limit;

    const whereClause = `WHERE ${whereConditions.join(' AND ')}`;
    const prefixTerm = cleanQuery ? `${cleanQuery}%` : '';

    const countSql = `
      SELECT COUNT(*) AS total,
             SUM(CASE WHEN c.price = 0 THEN 1 ELSE 0 END) AS free_count
      FROM content c
      LEFT JOIN metadata_enrichment_checklist mec ON mec.content_id = c.id
      ${whereClause};
    `;

    const orderExpr = cleanQuery
      ? `CASE WHEN LOWER(c.title) LIKE ? THEN 0 ELSE 1 END, c.featured DESC, c.rating DESC, c.release_year DESC`
      : `c.featured DESC, c.rating DESC, c.release_year DESC`;

    const dataSql = `
      SELECT c.*, mec.extra_json AS mec_extra_json
      FROM content c
      LEFT JOIN metadata_enrichment_checklist mec ON mec.content_id = c.id
      ${whereClause}
      ORDER BY ${orderExpr}
      LIMIT ? OFFSET ?;
    `;

    const baseParams = [...joinParams, ...whereParams];
    const dataParams = cleanQuery ? [...baseParams, prefixTerm, limit, offset] : [...baseParams, limit, offset];

    const [{ rows: countRows }, { rows: dataRows }] = await Promise.all([
      db.query(countSql, baseParams),
      db.query(dataSql, dataParams),
    ]);

    const total = Number((countRows[0] as any)?.total || 0);
    const freeCount = Number((countRows[0] as any)?.free_count || 0);
    const items = await hydrateContentRecords(dataRows as ContentRecord[], { includeEpisodeCounts: false });

    return {
      items,
      total,
      page,
      limit,
      hasMore: offset + items.length < total,
      freeCount,
    };
  },

  async getGenresForContent(contentId: string): Promise<string[]> {
    const db = getAdapter();
    const { rows } = await db.query(
      `SELECT g.name
       FROM genres g
       JOIN content_genres cg ON g.id = cg.genre_id
       WHERE cg.content_id = ?
       ORDER BY g.name ASC;`,
      [contentId]
    );
    return (rows as { name: string }[]).map(r => r.name);
  },

  async getAllGenres(): Promise<GenreRecord[]> {
    return getOrLoadCached('content:genres_all', async () => {
      const db = getAdapter();
      const { rows } = await db.query(`SELECT * FROM genres ORDER BY name ASC;`);
      return rows as GenreRecord[];
    });
  },

  async getSeasonsWithEpisodes(contentId: string): Promise<SeasonRecord[]> {
    return getOrLoadCached(`content:seasons:${contentId}`, async () => {
      const db = getAdapter();
      const { rows: seasonRows } = await db.query(
        `SELECT * FROM seasons WHERE content_id = ? ORDER BY season_number ASC;`,
        [contentId]
      );
      const seasons = (seasonRows as any[]).map((s) => ({
        ...s,
        season_number: Number(s.season_number || 1),
        episodes: [] as EpisodeRecord[],
      })) as SeasonRecord[];

      if (seasons.length === 0) return seasons;

      const seasonIds = seasons.map((s) => s.id);
      const placeholders = seasonIds.map(() => '?').join(', ');
      const { rows: episodeRows } = await db.query(
        `SELECT e.*,
                COALESCE((SELECT url FROM media WHERE episode_id = e.id AND media_type = 'MAIN' AND is_active = 1 ORDER BY created_at DESC LIMIT 1), e.video_url) as video_url
         FROM episodes e WHERE season_id IN (${placeholders}) ORDER BY episode_number ASC;`,
        seasonIds
      );

      const epsBySeason = new Map<string, EpisodeRecord[]>();
      for (const rawEp of episodeRows as any[]) {
        const sid = String(rawEp.season_id || '');
        if (!epsBySeason.has(sid)) epsBySeason.set(sid, []);
        epsBySeason.get(sid)!.push({
          ...rawEp,
          episode_number: Number(rawEp.episode_number || 1),
          duration_seconds: Number(rawEp.duration_seconds || 0),
        });
      }

      for (const s of seasons) {
        s.episodes = epsBySeason.get(s.id) || [];
      }

      return seasons;
    });
  },

  async createContent(
    item: Omit<ContentRecord, 'created_at' | 'updated_at'>,
    genreIds: string[] = []
  ): Promise<void> {
    const db = getAdapter();
    const now = new Date().toISOString();
    await db.run(
      `INSERT INTO content (
         id, type, title, slug, description, poster, backdrop,
         trailer_url, video_url, price, custom_price, language, release_year,
         duration, age_rating, status, featured, category_label,
         tagline, about, rating, director, cast_json, tmdb_id,
         created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        item.id,
        item.type,
        item.title,
        item.slug,
        item.description,
        item.poster,
        item.backdrop,
        item.trailer_url || null,
        item.video_url || null,
        item.price,
        item.custom_price ?? null,
        item.language || 'Hindi',
        item.release_year,
        item.duration || null,
        item.age_rating || 'U/A 13+',
        item.status || 'PUBLISHED',
        item.featured || 0,
        item.category_label || null,
        item.tagline || null,
        item.about || null,
        item.rating || 8.0,
        item.director || null,
        item.cast_json || '[]',
        item.tmdb_id || null,
        now,
        now,
      ]
    );

    for (const gid of genreIds) {
      await db.run(
        `INSERT INTO content_genres (content_id, genre_id) VALUES (?, ?) ON CONFLICT DO NOTHING;`,
        [item.id, gid]
      );
    }
    await bumpConfigRevision().catch(() => {});
  },

  async updateContent(id: string, updates: Partial<ContentRecord> & Record<string, any>): Promise<void> {
    const db = getAdapter();

    // Fallback normalisation for poster/backdrop artwork
    if (updates.poster === undefined) {
      if (updates.posterUrl !== undefined) updates.poster = updates.posterUrl;
      else if (updates.poster_url !== undefined) updates.poster = updates.poster_url;
    }
    if (updates.backdrop === undefined) {
      if (updates.backdropUrl !== undefined) updates.backdrop = updates.backdropUrl;
      else if (updates.backdrop_url !== undefined) updates.backdrop = updates.backdrop_url;
    }

    const allowedKeys: (keyof ContentRecord)[] = [
      'title', 'slug', 'description', 'poster', 'backdrop',
      'trailer_url', 'video_url', 'price', 'custom_price', 'language', 'release_year',
      'duration', 'age_rating', 'status', 'featured', 'category_label',
      'tagline', 'about', 'rating', 'director', 'cast_json', 'tmdb_id'
    ];

    const setClauses: string[] = [];
    const params: (string | number | null)[] = [];

    for (const key of allowedKeys) {
      if (updates[key] !== undefined) {
        setClauses.push(`${key} = ?`);
        params.push(updates[key] as string | number | null);
      }
    }

    if (setClauses.length === 0) return;

    setClauses.push('updated_at = ?');
    params.push(new Date().toISOString(), id);

    await db.run(`UPDATE content SET ${setClauses.join(', ')} WHERE id = ?;`, params);
    await bumpConfigRevision().catch(() => {});
  },

  async updateStatus(id: string, status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED'): Promise<void> {
    const db = getAdapter();
    await db.run(
      `UPDATE content SET status = ?, updated_at = ? WHERE id = ?;`,
      [status, new Date().toISOString(), id]
    );
    await bumpConfigRevision().catch(() => {});
  },

  async updatePrice(id: string, pricePaise: number, customPricePaise?: number | null): Promise<void> {
    const db = getAdapter();
    if (customPricePaise !== undefined) {
      await db.run(
        `UPDATE content SET price = ?, custom_price = ?, updated_at = ? WHERE id = ?;`,
        [pricePaise, customPricePaise, new Date().toISOString(), id]
      );
    } else {
      await db.run(
        `UPDATE content SET price = ?, updated_at = ? WHERE id = ?;`,
        [pricePaise, new Date().toISOString(), id]
      );
    }
    await bumpConfigRevision().catch(() => {});
  },

  async createGenre(id: string, name: string, slug: string): Promise<void> {
    const db = getAdapter();
    await db.run(
      `INSERT INTO genres (id, name, slug) VALUES (?, ?, ?) ON CONFLICT DO NOTHING;`,
      [id, name, slug]
    );
    await bumpConfigRevision().catch(() => {});
  },

  async getGenresWithCounts(): Promise<Array<GenreRecord & { contentCount: number }>> {
    const db = getAdapter();
    const { rows } = await db.query(
      `SELECT g.id, g.name, g.slug, COUNT(cg.content_id) as contentCount
       FROM genres g
       LEFT JOIN content_genres cg ON g.id = cg.genre_id
       GROUP BY g.id, g.name, g.slug
       ORDER BY g.name ASC;`
    );
    return (rows as any[]).map(r => ({
      id: r.id,
      name: r.name,
      slug: r.slug,
      contentCount: Number(r.contentcount ?? r.contentCount ?? 0),
    }));
  },

  async updateGenre(id: string, name: string, slug?: string): Promise<void> {
    const db = getAdapter();
    const cleanName = name.trim();
    const cleanSlug = (slug || cleanName)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    await db.run(
      `UPDATE genres SET name = ?, slug = ? WHERE id = ?;`,
      [cleanName, cleanSlug, id]
    );
    await bumpConfigRevision().catch(() => {});
  },

  async deleteGenre(id: string): Promise<void> {
    const db = getAdapter();
    await db.run(`DELETE FROM content_genres WHERE genre_id = ?;`, [id]);
    await db.run(`DELETE FROM genres WHERE id = ?;`, [id]);
    await bumpConfigRevision().catch(() => {});
  },

  async createSeason(season: {
    id: string;
    contentId: string;
    seasonNumber: number;
    title: string;
  }): Promise<void> {
    const db = getAdapter();
    await db.run(
      `INSERT INTO seasons (id, content_id, season_number, title, created_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title;`,
      [season.id, season.contentId, season.seasonNumber, season.title, new Date().toISOString()]
    );
    await bumpConfigRevision().catch(() => {});
  },

  async createEpisode(ep: {
    id: string;
    seasonId: string;
    episodeNumber: number;
    title: string;
    description?: string;
    thumbnail?: string;
    duration?: string;
    durationSeconds?: number;
    videoUrl: string;
  }): Promise<void> {
    const db = getAdapter();
    const now = new Date().toISOString();
    await db.run(
      `INSERT INTO episodes
         (id, season_id, episode_number, title, description,
          thumbnail, duration, duration_seconds, video_url,
          created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET
         title = EXCLUDED.title,
         description = EXCLUDED.description,
         thumbnail = EXCLUDED.thumbnail,
         duration = EXCLUDED.duration,
         duration_seconds = EXCLUDED.duration_seconds,
         video_url = EXCLUDED.video_url,
         updated_at = EXCLUDED.updated_at;`,
      [
        ep.id,
        ep.seasonId,
        ep.episodeNumber,
        ep.title,
        ep.description || null,
        ep.thumbnail || null,
        ep.duration || null,
        ep.durationSeconds || 0,
        ep.videoUrl,
        now,
        now,
      ]
    );
    await bumpConfigRevision().catch(() => {});
  },

  async setTrendingPosition(contentId: string, position: number | null): Promise<void> {
    const db = getAdapter();
    const now = new Date().toISOString();

    if (position === 1 || position === 2 || position === 3) {
      await db.run(
        `UPDATE content SET trending_position = NULL WHERE trending_position = ?;`,
        [position]
      );
    }

    await db.run(
      `UPDATE content SET trending_position = ?, updated_at = ? WHERE id = ?;`,
      [position, now, contentId]
    );
    await bumpConfigRevision().catch(() => {});
  },

  async deleteContent(id: string): Promise<void> {
    const db = getAdapter();
    await db.run(`DELETE FROM content WHERE id = ?;`, [id]);
    await bumpConfigRevision().catch(() => {});
  },

  async deleteSeason(seasonId: string): Promise<void> {
    const db = getAdapter();
    await db.run(`DELETE FROM seasons WHERE id = ?;`, [seasonId]);
    await bumpConfigRevision().catch(() => {});
  },

  async deleteEpisode(episodeId: string): Promise<void> {
    const db = getAdapter();
    await db.run(`DELETE FROM episodes WHERE id = ?;`, [episodeId]);
    await bumpConfigRevision().catch(() => {});
  },

  async updateSeason(seasonId: string, title: string, seasonNumber?: number): Promise<void> {
    const db = getAdapter();
    if (seasonNumber !== undefined) {
      await db.run(
        `UPDATE seasons SET title = ?, season_number = ? WHERE id = ?;`,
        [title, seasonNumber, seasonId]
      );
    } else {
      await db.run(`UPDATE seasons SET title = ? WHERE id = ?;`, [title, seasonId]);
    }
    await bumpConfigRevision().catch(() => {});
  },

  async updateEpisode(episodeId: string, updates: Partial<EpisodeRecord>): Promise<void> {
    const db = getAdapter();
    const allowedKeys: (keyof EpisodeRecord)[] = [
      'title', 'description', 'thumbnail', 'duration', 'duration_seconds', 'video_url', 'episode_number'
    ];
    const setClauses: string[] = [];
    const params: (string | number | null)[] = [];

    for (const key of allowedKeys) {
      if (updates[key] !== undefined) {
        setClauses.push(`${key} = ?`);
        params.push(updates[key] as string | number | null);
      }
    }

    if (setClauses.length === 0) return;
    setClauses.push('updated_at = ?');
    params.push(new Date().toISOString(), episodeId);

    await db.run(
      `UPDATE episodes SET ${setClauses.join(', ')} WHERE id = ?;`,
      params
    );
    await bumpConfigRevision().catch(() => {});
  },

  async syncGenres(contentId: string, genreIds: string[]): Promise<void> {
    const db = getAdapter();
    await db.run(`DELETE FROM content_genres WHERE content_id = ?;`, [contentId]);
    for (const gid of genreIds) {
      await db.run(
        `INSERT INTO content_genres (content_id, genre_id) VALUES (?, ?) ON CONFLICT DO NOTHING;`,
        [contentId, gid]
      );
    }
    await bumpConfigRevision().catch(() => {});
  },

  async getHero(): Promise<ContentRecord | null> {
    return getOrLoadCached('content:hero_main', async () => {
      const db = getAdapter();
      try {
        const { rows: settingRows } = await db.query(
          `SELECT value FROM app_settings WHERE key = 'home_hero_id';`
        );
        const heroId = (settingRows[0] as { value: string } | undefined)?.value?.trim();
        if (heroId) {
          const item = await contentRepository.findByIdOrSlug(heroId);
          if (item && (!item.status || item.status.toUpperCase() === 'PUBLISHED' || item.status.toUpperCase() === 'ACTIVE')) {
            return item;
          }
        }

        // Fallback: is_hero = 1
        const { rows } = await db.query(
          `SELECT * FROM content 
           WHERE is_hero = 1 AND (status = 'PUBLISHED' OR status IS NULL OR status = 'ACTIVE' OR LOWER(status) = 'published' OR status = '') 
           LIMIT 1;`
        );
        if (rows[0]) {
          const row = rows[0] as ContentRecord;
          const defaultPrices = await getDefaultPrices();
          return resolveContentPricing({
            ...row,
            genres: await contentRepository.getGenresForContent(row.id),
          }, defaultPrices);
        }

        // Further fallback: Return top featured or highest priority published title
        const { rows: fallbackRows } = await db.query(
          `SELECT * FROM content 
           WHERE (status = 'PUBLISHED' OR status IS NULL OR status = 'ACTIVE' OR LOWER(status) = 'published' OR status = '')
           ORDER BY featured DESC, display_priority DESC, created_at DESC 
           LIMIT 1;`
        );
        if (fallbackRows[0]) {
          const row = fallbackRows[0] as ContentRecord;
          const defaultPrices = await getDefaultPrices();
          return resolveContentPricing({
            ...row,
            genres: await contentRepository.getGenresForContent(row.id),
          }, defaultPrices);
        }
      } catch {
        // Return null on missing tables or columns
      }

      return null;
    });
  },

  async setHero(contentId: string | null): Promise<void> {
    const db = getAdapter();
    const now = new Date().toISOString();

    await db.transaction(async txAdapter => {
      await txAdapter.run(
        `UPDATE content SET is_hero = 0 WHERE is_hero = 1;`
      );

      if (contentId && contentId.trim() !== '') {
        const cleanId = contentId.trim();
        await txAdapter.run(
          `UPDATE content SET is_hero = 1, updated_at = ? WHERE id = ? OR slug = ?;`,
          [now, cleanId, cleanId]
        );
        await txAdapter.run(
          `INSERT INTO app_settings (key, value, updated_at)
           VALUES ('home_hero_id', ?, ?)
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at;`,
          [cleanId, now]
        );
      } else {
        await txAdapter.run(
          `INSERT INTO app_settings (key, value, updated_at)
           VALUES ('home_hero_id', '', ?)
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at;`,
          [now]
        );
      }
    });
    await bumpConfigRevision();
  },

  async getSpotlightSlotConfigs(): Promise<Array<{ contentId: string; autoRotate24h: boolean; lastRotatedAt: string | null }>> {
    const db = getAdapter();
    try {
      const { rows: settingRows } = await db.query(
        `SELECT key, value FROM app_settings WHERE key IN ('cinematic_spotlight_slots', 'cinematic_spotlight_ids', 'cinematic_spotlight_id');`
      );
      const rowsMap = new Map((settingRows as { key: string; value: string }[]).map(r => [r.key, r.value]));

      const slotsRaw = rowsMap.get('cinematic_spotlight_slots');
      let slots: Array<{ contentId: string; autoRotate24h: boolean; lastRotatedAt: string | null }> = [];
      if (slotsRaw) {
        try {
          const parsed = JSON.parse(slotsRaw);
          if (Array.isArray(parsed)) {
            const seen = new Set<string>();
            for (const entry of parsed) {
              const cid = typeof entry?.contentId === 'string' ? entry.contentId.trim() : '';
              if (!cid || seen.has(cid)) continue;
              seen.add(cid);
              slots.push({
                contentId: cid,
                autoRotate24h: Boolean(entry?.autoRotate24h),
                lastRotatedAt: typeof entry?.lastRotatedAt === 'string' ? entry.lastRotatedAt : null,
              });
            }
          }
        } catch {
          slots = [];
        }
      }

      if (slots.length === 0) {
        let ids: string[] = [];
        const multiVal = rowsMap.get('cinematic_spotlight_ids');
        if (multiVal) {
          try {
            const parsed = JSON.parse(multiVal);
            if (Array.isArray(parsed)) {
              ids = parsed.map(id => String(id).trim()).filter(Boolean);
            }
          } catch {
            ids = multiVal.split(',').map(s => s.trim()).filter(Boolean);
          }
        }
        if (ids.length === 0) {
          const singleId = rowsMap.get('cinematic_spotlight_id')?.trim();
          if (singleId) ids = [singleId];
        }
        const uniqueIds = Array.from(new Set(ids));
        slots = uniqueIds.map(cid => ({
          contentId: cid,
          autoRotate24h: false,
          lastRotatedAt: null,
        }));
      }

      return slots;
    } catch {
      return [];
    }
  },

  async setSpotlightSlotConfigs(
    slots: Array<{ contentId: string; autoRotate24h?: boolean; lastRotatedAt?: string | null }>
  ): Promise<Array<{ contentId: string; autoRotate24h: boolean; lastRotatedAt: string | null }>> {
    const db = getAdapter();
    const now = new Date().toISOString();

    const seen = new Set<string>();
    const normalized: Array<{ contentId: string; autoRotate24h: boolean; lastRotatedAt: string | null }> = [];
    for (const s of slots) {
      const cid = String(s.contentId || '').trim();
      if (!cid || seen.has(cid)) continue;
      seen.add(cid);
      normalized.push({
        contentId: cid,
        autoRotate24h: Boolean(s.autoRotate24h),
        lastRotatedAt: s.lastRotatedAt ?? (s.autoRotate24h ? now : null),
      });
    }

    const uniqueIds = normalized.map(s => s.contentId);
    const primaryId = uniqueIds[0] || '';

    await db.run(
      `INSERT INTO app_settings (key, value, updated_at)
       VALUES ('cinematic_spotlight_slots', ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at;`,
      [JSON.stringify(normalized), now]
    );
    await db.run(
      `INSERT INTO app_settings (key, value, updated_at)
       VALUES ('cinematic_spotlight_ids', ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at;`,
      [JSON.stringify(uniqueIds), now]
    );
    await db.run(
      `INSERT INTO app_settings (key, value, updated_at)
       VALUES ('cinematic_spotlight_id', ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at;`,
      [primaryId, now]
    );
    await bumpConfigRevision().catch(() => {});

    return normalized;
  },

  async getSpotlightGlobalConfig(): Promise<{
    spotlightImdbTop200Auto: boolean;
    spotlightRotationIstDate: string | null;
    spotlightLastRotatedAt: string | null;
    spotlightHistoryIds: string[];
  }> {
    const db = getAdapter();
    try {
      const { rows } = await db.query(
        `SELECT key, value FROM app_settings WHERE key IN (
          'spotlight_imdb_top200_auto',
          'spotlight_rotation_ist_date',
          'spotlight_last_rotated_at',
          'spotlight_history_ids'
        );`
      );
      const map = new Map((rows as { key: string; value: string }[]).map((r) => [r.key, r.value]));
      const autoRaw = map.get('spotlight_imdb_top200_auto');
      const spotlightImdbTop200Auto = autoRaw !== undefined ? autoRaw === 'true' : true;
      const spotlightRotationIstDate = map.get('spotlight_rotation_ist_date') || null;
      const spotlightLastRotatedAt = map.get('spotlight_last_rotated_at') || null;
      let spotlightHistoryIds: string[] = [];
      const rawHist = map.get('spotlight_history_ids');
      if (rawHist) {
        try {
          const parsed = JSON.parse(rawHist);
          if (Array.isArray(parsed)) {
            spotlightHistoryIds = parsed.filter((id): id is string => typeof id === 'string' && id.trim() !== '').slice(-180);
          }
        } catch {
          spotlightHistoryIds = [];
        }
      }
      return {
        spotlightImdbTop200Auto,
        spotlightRotationIstDate,
        spotlightLastRotatedAt,
        spotlightHistoryIds,
      };
    } catch {
      return {
        spotlightImdbTop200Auto: true,
        spotlightRotationIstDate: null,
        spotlightLastRotatedAt: null,
        spotlightHistoryIds: [],
      };
    }
  },

  async setSpotlightImdbTop200Auto(enabled: boolean) {
    const db = getAdapter();
    const now = new Date().toISOString();
    await db.run(
      `INSERT INTO app_settings (key, value, updated_at)
       VALUES ('spotlight_imdb_top200_auto', ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at;`,
      [String(Boolean(enabled)), now]
    );
    await bumpConfigRevision().catch(() => {});
    return this.getSpotlightGlobalConfig();
  },

  async shuffleAutoSpotlightsImdbTop200Now(): Promise<{
    slots: Array<{ contentId: string; autoRotate24h: boolean; lastRotatedAt: string | null }>;
    rotatedCount: number;
    globalConfig: {
      spotlightImdbTop200Auto: boolean;
      spotlightRotationIstDate: string | null;
      spotlightLastRotatedAt: string | null;
      spotlightHistoryIds: string[];
    };
  }> {
    const db = getAdapter();
    const [slots, globalConfig] = await Promise.all([
      this.getSpotlightSlotConfigs(),
      this.getSpotlightGlobalConfig(),
    ]);

    const todayIst = new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);
    const nowIso = new Date().toISOString();

    const targetIndices: number[] = [];
    const untouchedIds = new Set<string>();
    const currentTargetedIds = new Set<string>();

    slots.forEach((s, idx) => {
      if (s.autoRotate24h) {
        targetIndices.push(idx);
        if (s.contentId) currentTargetedIds.add(s.contentId);
      } else if (s.contentId) {
        untouchedIds.add(s.contentId);
      }
    });

    if (targetIndices.length === 0) {
      await db.run(
        `INSERT INTO app_settings (key, value, updated_at)
         VALUES ('spotlight_rotation_ist_date', ?, ?)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at;`,
        [todayIst, nowIso]
      );
      return { slots, rotatedCount: 0, globalConfig: { ...globalConfig, spotlightRotationIstDate: todayIst } };
    }

    const top200 = await fetchEligibleNonSerialCandidates(db, {
      limit: 200,
      orderBySql: 'COALESCE(c.rating, 0) DESC, COALESCE(c.release_year, 0) DESC, c.id ASC',
    });

    const topMovies = top200.filter((c) => c.type === 'movie').map((c) => c.id);
    const topSeries = top200.filter((c) => c.type === 'series').map((c) => c.id);

    const shuffleIds = (arr: string[]): string[] => {
      const copy = [...arr];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    };

    const historySet = new Set(globalConfig.spotlightHistoryIds || []);
    const usedThisRun = new Set<string>();
    const newlyPicked: string[] = [];
    let historyWasReset = false;

    const pickFromPool = (pool: string[]): string | null => {
      if (pool.length === 0) return null;
      const fresh = pool.filter(
        (id) => !historySet.has(id) && !untouchedIds.has(id) && !currentTargetedIds.has(id) && !usedThisRun.has(id)
      );
      if (fresh.length > 0) {
        return shuffleIds(fresh)[0];
      }
      historyWasReset = true;
      const withoutCurrent = pool.filter(
        (id) => !untouchedIds.has(id) && !currentTargetedIds.has(id) && !usedThisRun.has(id)
      );
      if (withoutCurrent.length > 0) {
        return shuffleIds(withoutCurrent)[0];
      }
      const fallback = pool.filter((id) => !untouchedIds.has(id) && !usedThisRun.has(id));
      return fallback.length > 0 ? shuffleIds(fallback)[0] : null;
    };

    const nextSlots = slots.map((s) => ({ ...s }));
    let rotatedCount = 0;

    for (let k = 0; k < targetIndices.length; k++) {
      const slotIdx = targetIndices[k];
      // Strictly alternating order: Movie -> Series -> Movie -> Series...
      const wantMovie = k % 2 === 0;
      let chosenId = wantMovie ? pickFromPool(topMovies) : pickFromPool(topSeries);
      if (!chosenId) {
        chosenId = wantMovie ? pickFromPool(topSeries) : pickFromPool(topMovies);
      }
      if (chosenId) {
        usedThisRun.add(chosenId);
        newlyPicked.push(chosenId);
        nextSlots[slotIdx] = {
          ...nextSlots[slotIdx],
          contentId: chosenId,
          lastRotatedAt: nowIso,
        };
        rotatedCount++;
      }
    }

    const nextHistory = historyWasReset
      ? Array.from(new Set([...Array.from(currentTargetedIds), ...newlyPicked])).slice(-180)
      : Array.from(new Set([...(globalConfig.spotlightHistoryIds || []), ...Array.from(currentTargetedIds), ...newlyPicked])).slice(-180);

    await db.run(
      `INSERT INTO app_settings (key, value, updated_at)
       VALUES ('spotlight_rotation_ist_date', ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at;`,
      [todayIst, nowIso]
    );
    await db.run(
      `INSERT INTO app_settings (key, value, updated_at)
       VALUES ('spotlight_last_rotated_at', ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at;`,
      [nowIso, nowIso]
    );
    await db.run(
      `INSERT INTO app_settings (key, value, updated_at)
       VALUES ('spotlight_history_ids', ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at;`,
      [JSON.stringify(nextHistory), nowIso]
    );

    const savedSlots = rotatedCount > 0 ? await this.setSpotlightSlotConfigs(nextSlots) : nextSlots;
    return {
      slots: savedSlots,
      rotatedCount,
      globalConfig: {
        spotlightImdbTop200Auto: globalConfig.spotlightImdbTop200Auto,
        spotlightRotationIstDate: todayIst,
        spotlightLastRotatedAt: nowIso,
        spotlightHistoryIds: nextHistory,
      },
    };
  },

  async pickReplacementSpotlightId(excludedIds: Set<string>): Promise<string | null> {
    const db = getAdapter();
    const candidates = await fetchEligibleNonSerialCandidates(db, {
      limit: 200,
      orderBySql: 'COALESCE(c.rating, 0) DESC, COALESCE(c.display_priority, 0) DESC, COALESCE(c.release_year, 0) DESC, c.id ASC',
    });
    const fresh = candidates.filter((r) => !excludedIds.has(r.id));
    if (fresh.length === 0) return null;
    const pool = fresh.slice(0, Math.min(80, fresh.length));
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    return chosen?.id || null;
  },

  async checkAndRotateDueSpotlights(): Promise<Array<{ contentId: string; autoRotate24h: boolean; lastRotatedAt: string | null }>> {
    const [slots, globalConfig] = await Promise.all([
      this.getSpotlightSlotConfigs(),
      this.getSpotlightGlobalConfig(),
    ]);
    if (slots.length === 0) return slots;

    if (globalConfig.spotlightImdbTop200Auto) {
      const todayIst = new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);
      if (globalConfig.spotlightRotationIstDate !== todayIst) {
        const res = await this.shuffleAutoSpotlightsImdbTop200Now();
        return res.slots;
      }
      return slots;
    }

    const ROTATE_MS = 24 * 60 * 60 * 1000;
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    let changed = false;

    const excludedIds = new Set(slots.map(s => s.contentId));
    const nextSlots = slots.map(s => ({ ...s }));

    for (let i = 0; i < nextSlots.length; i++) {
      const slot = nextSlots[i];
      if (!slot.autoRotate24h) continue;
      const lastMs = slot.lastRotatedAt ? Date.parse(slot.lastRotatedAt) : 0;
      const due = !lastMs || Number.isNaN(lastMs) || (nowMs - lastMs >= ROTATE_MS);
      if (!due) continue;

      const replacementId = await this.pickReplacementSpotlightId(excludedIds);
      if (replacementId) {
        nextSlots[i] = {
          ...slot,
          contentId: replacementId,
          lastRotatedAt: nowIso,
        };
        excludedIds.add(replacementId);
        changed = true;
      }
    }

    if (changed) {
      return this.setSpotlightSlotConfigs(nextSlots);
    }
    return slots;
  },

  async rotateSpotlightSlotNow(slotIndex: number): Promise<Array<{ contentId: string; autoRotate24h: boolean; lastRotatedAt: string | null }>> {
    const slots = await this.getSpotlightSlotConfigs();
    if (slotIndex < 0 || slotIndex >= slots.length) return slots;
    const excludedIds = new Set(slots.map(s => s.contentId));
    const replacementId = await this.pickReplacementSpotlightId(excludedIds);
    if (!replacementId) return slots;

    const nowIso = new Date().toISOString();
    const nextSlots = slots.map((s, idx) =>
      idx === slotIndex
        ? { ...s, contentId: replacementId, lastRotatedAt: nowIso }
        : s
    );
    return this.setSpotlightSlotConfigs(nextSlots);
  },

  async setSpotlightSlotAutoRotate(
    slotIndex: number,
    autoRotate24h: boolean
  ): Promise<Array<{ contentId: string; autoRotate24h: boolean; lastRotatedAt: string | null }>> {
    const slots = await this.getSpotlightSlotConfigs();
    if (slotIndex < 0 || slotIndex >= slots.length) return slots;
    const nowIso = new Date().toISOString();
    const nextSlots = slots.map((s, idx) =>
      idx === slotIndex
        ? {
            ...s,
            autoRotate24h,
            lastRotatedAt: s.lastRotatedAt || (autoRotate24h ? nowIso : null),
          }
        : s
    );
    return this.setSpotlightSlotConfigs(nextSlots);
  },

  async getSpotlights(): Promise<ContentRecord[]> {
    const db = getAdapter();
    try {
      const slots = await this.checkAndRotateDueSpotlights();
      const uniqueIds = Array.from(new Set(slots.map(s => s.contentId).filter(Boolean)));
      const items: ContentRecord[] = [];

      for (const id of uniqueIds) {
        const item = await contentRepository.findByIdOrSlug(id);
        if (item && (!item.status || item.status.toUpperCase() === 'PUBLISHED' || item.status.toUpperCase() === 'ACTIVE')) {
          if (!item.genres || item.genres.length === 0) {
            item.genres = await contentRepository.getGenresForContent(item.id);
          }
          items.push(item);
        }
      }

      // If no valid spotlights configured, fallback to top featured/priority titles
      if (items.length === 0) {
        const { rows: fallbackRows } = await db.query(
          `SELECT * FROM content 
           WHERE (status = 'PUBLISHED' OR status IS NULL OR status = 'ACTIVE' OR LOWER(status) = 'published' OR status = '')
           ORDER BY featured DESC, display_priority DESC, created_at DESC 
           LIMIT 4;`
        );
        const defaultPrices = await getDefaultPrices();
        for (const row of (fallbackRows as ContentRecord[])) {
          items.push(await resolveContentPricing({
            ...row,
            genres: await contentRepository.getGenresForContent(row.id),
          }, defaultPrices));
        }
      }

      return items;
    } catch {
      return [];
    }
  },

  async setSpotlights(contentIds: string[]): Promise<void> {
    const existing = await this.getSpotlightSlotConfigs();
    const existingById = new Map(existing.map(s => [s.contentId, s]));
    const slots = contentIds
      .map(id => String(id).trim())
      .filter(Boolean)
      .map(cid => {
        const prev = existingById.get(cid);
        return {
          contentId: cid,
          autoRotate24h: prev ? prev.autoRotate24h : false,
          lastRotatedAt: prev ? prev.lastRotatedAt : null,
        };
      });
    await this.setSpotlightSlotConfigs(slots);
  },

  async getSpotlight(): Promise<ContentRecord | null> {
    const spotlights = await this.getSpotlights();
    return spotlights[0] || null;
  },

  async setSpotlight(contentId: string | null): Promise<void> {
    if (contentId && contentId.trim() !== '') {
      await this.setSpotlights([contentId.trim()]);
    } else {
      await this.setSpotlights([]);
    }
  },
};
