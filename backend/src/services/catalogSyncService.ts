import { getAdapter } from '../db/adapter.js';
import { config } from '../config/env.js';
import { bumpConfigRevision } from './configRevisionService.js';
import { syncSeriesSeasonsAndEpisodesFromTmdb } from './contentService.js';
import type { ContentRecord } from '../repositories/contentRepository.js';

const TMDB_BASES = ['https://api.tmdb.org/3', 'https://api.themoviedb.org/3'];
const TMDB_IMG_POSTER = 'https://image.tmdb.org/t/p/w780';
const TMDB_IMG_BACKDROP = 'https://image.tmdb.org/t/p/original';
const TMDB_IMG_STILL = 'https://image.tmdb.org/t/p/w500';

const LANG_CODE_MAP: Record<string, string> = {
  hi: 'Hindi',
  ta: 'Tamil',
  te: 'Telugu',
  ml: 'Malayalam',
  kn: 'Kannada',
  bn: 'Bengali',
  mr: 'Marathi',
  pa: 'Punjabi',
  gu: 'Gujarati',
  en: 'English',
  ko: 'Korean',
  ja: 'Japanese',
  es: 'Spanish',
  fr: 'French',
  de: 'German',
  it: 'Italian',
  zh: 'Chinese',
  th: 'Thai',
  tr: 'Turkish',
};

const TMDB_GENRE_NAMES: Record<number, string> = {
  28: 'Action',
  12: 'Adventure',
  16: 'Animation',
  35: 'Comedy',
  80: 'Crime',
  99: 'Documentary',
  18: 'Drama',
  10751: 'Family',
  14: 'Fantasy',
  36: 'History',
  27: 'Horror',
  10402: 'Music',
  9648: 'Mystery',
  10749: 'Romance',
  878: 'Sci-Fi',
  10770: 'TV Movie',
  53: 'Thriller',
  10752: 'War',
  37: 'Western',
  10759: 'Action',
  10762: 'Kids',
  10763: 'News',
  10764: 'Reality',
  10765: 'Sci-Fi',
  10766: 'Soap',
  10767: 'Talk',
  10768: 'War',
};

function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72) || 'title';
}

export function formatRuntimeMinutes(minutes?: number | null): string | null {
  if (!minutes || !Number.isFinite(minutes) || minutes <= 0) return null;
  const hrs = Math.floor(minutes / 60);
  const mins = Math.round(minutes % 60);
  if (hrs <= 0) return `${mins}m`;
  if (mins === 0) return `${hrs}h`;
  return `${hrs}h ${mins}m`;
}

async function fetchTmdbJson<T = any>(pathWithQuery: string, retries = 2): Promise<T | null> {
  const apiKey = config.tmdbApiKey;
  if (!apiKey) return null;
  const sep = pathWithQuery.includes('?') ? '&' : '?';

  for (let attempt = 0; attempt <= retries; attempt++) {
    const base = TMDB_BASES[attempt % TMDB_BASES.length];
    const url = `${base}${pathWithQuery}${sep}api_key=${encodeURIComponent(apiKey)}`;
    try {
      const res = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(7000),
      });
      if (res.status === 429 && attempt < retries) {
        await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
        continue;
      }
      if (!res.ok) continue;
      return (await res.json()) as T;
    } catch {
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
      }
    }
  }
  return null;
}

async function assertTmdbReachable(): Promise<void> {
  const probe = await fetchTmdbJson<{ images?: unknown }>('/configuration', 0);
  if (!probe) {
    throw new Error('TMDB API (api.themoviedb.org) is unreachable from this network.');
  }
}

async function mapConcurrent<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIdx = 0;
  const runners = Array.from({ length: Math.min(concurrency, Math.max(1, items.length)) }, async () => {
    while (true) {
      const idx = nextIdx++;
      if (idx >= items.length) break;
      results[idx] = await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
  return results;
}

export interface ExpandCatalogResult {
  beforeCount: number;
  afterCount: number;
  addedCount: number;
  backfilledExistingTmdb: number;
  moviesTotal: number;
  seriesTotal: number;
}

export interface TmdbSyncResult {
  totalChecked: number;
  tmdbIdsBackfilled: number;
  moviesUpdated: number;
  seriesUpdated: number;
  seasonsSynced: number;
  episodesSynced: number;
  staleEpisodesRemoved: number;
}

export interface TmdbDirectoryEntry {
  id: string;
  title: string;
  slug: string;
  type: 'MOVIE' | 'SERIES';
  mediaType: 'movie' | 'tv';
  tmdbId: string | null;
  releaseYear: number;
  language: string;
  duration: string | null;
  status: string;
  seasonCount: number;
  episodeCount: number;
}

interface CandidateEntry {
  tmdbId: string;
  type: 'MOVIE' | 'SERIES';
  title: string;
  description: string;
  poster: string;
  backdrop: string;
  language: string;
  releaseYear: number;
  rating: number;
  genreNames: string[];
  featured: number;
}

async function ensureGenreMap(): Promise<Map<string, string>> {
  const db = getAdapter();
  const { rows } = await db.query(`SELECT id, name, slug FROM genres;`);
  const map = new Map<string, string>();
  for (const r of rows as Array<{ id: string; name: string; slug: string }>) {
    map.set(r.name.toLowerCase(), r.id);
    map.set(r.slug.toLowerCase(), r.id);
  }
  return map;
}

async function getOrCreateGenreId(name: string, genreMap: Map<string, string>): Promise<string> {
  const cleanName = name.trim();
  const key = cleanName.toLowerCase();
  const existing = genreMap.get(key);
  if (existing) return existing;

  const slug = slugify(cleanName);
  const bySlug = genreMap.get(slug);
  if (bySlug) return bySlug;

  const id = `genre-${slug}`;
  const db = getAdapter();
  await db.run(
    `INSERT INTO genres (id, name, slug) VALUES (?, ?, ?) ON CONFLICT DO NOTHING;`,
    [id, cleanName, slug]
  );
  genreMap.set(key, id);
  genreMap.set(slug, id);
  return id;
}

export async function expandCatalogTo2000(targetTotal = 2080): Promise<ExpandCatalogResult> {
  await assertTmdbReachable();
  const db = getAdapter();
  const { rows: countRows } = await db.query(`SELECT COUNT(*) as cnt FROM content;`);
  const beforeCount = Number((countRows[0] as any)?.cnt || 0);

  // Load existing index maps to deduplicate cleanly & backfill missing tmdb_id on matching rows
  const { rows: existingRows } = await db.query(
    `SELECT id, type, title, slug, release_year, tmdb_id FROM content;`
  );
  const existingTmdbKeys = new Set<string>();
  const existingSlugs = new Set<string>();
  const existingTitleYearToId = new Map<string, { id: string; tmdb_id: string | null }>();

  for (const r of existingRows as Array<{
    id: string;
    type: 'MOVIE' | 'SERIES';
    title: string;
    slug: string;
    release_year: number;
    tmdb_id: string | null;
  }>) {
    if (r.slug) existingSlugs.add(r.slug.toLowerCase());
    if (r.tmdb_id && /^\d+$/.test(String(r.tmdb_id).trim())) {
      existingTmdbKeys.add(`${r.type}:${String(r.tmdb_id).trim()}`);
    }
    const tyKey = `${r.type}:${(r.title || '').trim().toLowerCase()}:${Number(r.release_year) || 0}`;
    if (!existingTitleYearToId.has(tyKey)) {
      existingTitleYearToId.set(tyKey, { id: r.id, tmdb_id: r.tmdb_id });
    }
  }

  // Build strong Indian + Global TMDB endpoint list
  const endpoints: Array<{ type: 'MOVIE' | 'SERIES'; path: string }> = [];

  // 1. Priority Latest Indian Web Series & Bollywood / Regional Movies (2022–2026)
  for (let p = 1; p <= 12; p++) {
    endpoints.push({
      type: 'SERIES',
      path: `/discover/tv?with_origin_country=IN&first_air_date.gte=2022-01-01&sort_by=popularity.desc&page=${p}`,
    });
    endpoints.push({
      type: 'MOVIE',
      path: `/discover/movie?with_origin_country=IN&primary_release_date.gte=2022-01-01&sort_by=popularity.desc&vote_count.gte=5&page=${p}`,
    });
  }
  for (let p = 1; p <= 18; p++) {
    endpoints.push({
      type: 'MOVIE',
      path: `/discover/movie?with_original_language=hi&region=IN&sort_by=popularity.desc&vote_count.gte=10&page=${p}`,
    });
  }
  for (let p = 1; p <= 10; p++) {
    endpoints.push({
      type: 'MOVIE',
      path: `/discover/movie?with_original_language=hi&sort_by=vote_average.desc&vote_count.gte=50&page=${p}`,
    });
  }
  for (const lang of ['te', 'ta', 'ml', 'kn']) {
    for (let p = 1; p <= 8; p++) {
      endpoints.push({
        type: 'MOVIE',
        path: `/discover/movie?with_original_language=${lang}&sort_by=popularity.desc&vote_count.gte=5&page=${p}`,
      });
    }
  }
  for (let p = 1; p <= 16; p++) {
    endpoints.push({
      type: 'SERIES',
      path: `/discover/tv?with_origin_country=IN&sort_by=popularity.desc&page=${p}`,
    });
  }
  for (const lang of ['hi', 'ta', 'te']) {
    for (let p = 1; p <= 7; p++) {
      endpoints.push({
        type: 'SERIES',
        path: `/discover/tv?with_original_language=${lang}&sort_by=popularity.desc&page=${p}`,
      });
    }
  }

  // 2. Global Popular & Top-Rated Movies & Series
  for (let p = 1; p <= 20; p++) {
    endpoints.push({ type: 'MOVIE', path: `/movie/popular?language=en-US&page=${p}` });
    endpoints.push({ type: 'MOVIE', path: `/movie/top_rated?language=en-US&page=${p}` });
    endpoints.push({ type: 'SERIES', path: `/tv/popular?language=en-US&page=${p}` });
    endpoints.push({ type: 'SERIES', path: `/tv/top_rated?language=en-US&page=${p}` });
  }
  for (let p = 1; p <= 20; p++) {
    endpoints.push({
      type: 'MOVIE',
      path: `/discover/movie?sort_by=popularity.desc&vote_count.gte=500&page=${p}`,
    });
    endpoints.push({
      type: 'SERIES',
      path: `/discover/tv?sort_by=popularity.desc&vote_count.gte=250&page=${p}`,
    });
  }

  const candidates = new Map<string, CandidateEntry>();
  const pagesData = await mapConcurrent(endpoints, 8, async (ep) => {
    const json = await fetchTmdbJson<{ results?: any[] }>(ep.path);
    return { type: ep.type, results: json?.results || [] };
  });

  for (const page of pagesData) {
    for (const raw of page.results) {
      if (!raw || typeof raw.id !== 'number') continue;
      const title = String(raw.title || raw.name || '').trim();
      if (!title || (!raw.poster_path && !raw.backdrop_path)) continue;

      const tmdbId = String(raw.id);
      const tmdbKey = `${page.type}:${tmdbId}`;
      if (candidates.has(tmdbKey)) continue;

      const dateStr = String(raw.release_date || raw.first_air_date || '2024');
      const releaseYear = parseInt(dateStr.split('-')[0], 10) || 2024;
      const poster = raw.poster_path ? `${TMDB_IMG_POSTER}${raw.poster_path}` : `${TMDB_IMG_BACKDROP}${raw.backdrop_path}`;
      const backdrop = raw.backdrop_path ? `${TMDB_IMG_BACKDROP}${raw.backdrop_path}` : poster;
      const langCode = String(raw.original_language || 'en').toLowerCase();
      const language = LANG_CODE_MAP[langCode] || (langCode ? langCode.toUpperCase() : 'English');
      const rating =
        typeof raw.vote_average === 'number' && raw.vote_average > 0
          ? Number(raw.vote_average.toFixed(1))
          : 7.5;
      const genreNames: string[] = Array.isArray(raw.genre_ids)
        ? Array.from(
            new Set<string>(
              raw.genre_ids
                .map((gid: number) => TMDB_GENRE_NAMES[gid])
                .filter((g: string | undefined): g is string => Boolean(g))
            )
          )
        : ['Drama'];

      candidates.set(tmdbKey, {
        tmdbId,
        type: page.type,
        title,
        description: String(raw.overview || `${title} (${releaseYear})`).trim(),
        poster,
        backdrop,
        language,
        releaseYear,
        rating,
        genreNames: genreNames.length > 0 ? genreNames : ['Drama'],
        featured: rating >= 8.0 ? 1 : 0,
      });
    }
  }

  const genreMap = await ensureGenreMap();
  let addedCount = 0;
  let backfilledExistingTmdb = 0;
  let runningCount = beforeCount;

  const { rows: priceRows } = await db.query(
    `SELECT key, value FROM app_settings WHERE key IN ('per_movie_price', 'per_series_price');`
  );
  let moviePricePaise = 3000;
  let seriesPricePaise = 3500;
  for (const pr of priceRows as Array<{ key: string; value: string }>) {
    if (pr.key === 'per_movie_price') moviePricePaise = (parseInt(pr.value, 10) || 30) * 100;
    if (pr.key === 'per_series_price') seriesPricePaise = (parseInt(pr.value, 10) || 35) * 100;
  }

  const now = new Date().toISOString();

  for (const cand of candidates.values()) {
    const tmdbKey = `${cand.type}:${cand.tmdbId}`;
    if (existingTmdbKeys.has(tmdbKey)) continue;

    // Backfill tmdb_id onto matching existing row instead of duplicating
    const tyKey = `${cand.type}:${cand.title.toLowerCase()}:${cand.releaseYear}`;
    const existingMatch = existingTitleYearToId.get(tyKey);
    if (existingMatch) {
      if (!existingMatch.tmdb_id) {
        await db.run(`UPDATE content SET tmdb_id = ?, updated_at = ? WHERE id = ?;`, [
          cand.tmdbId,
          now,
          existingMatch.id,
        ]);
        existingMatch.tmdb_id = cand.tmdbId;
        existingTmdbKeys.add(tmdbKey);
        backfilledExistingTmdb++;
      }
      continue;
    }

    if (runningCount >= targetTotal) break;

    const baseSlug = `${slugify(cand.title)}-${cand.releaseYear}`;
    let finalSlug = baseSlug;
    if (existingSlugs.has(finalSlug)) {
      finalSlug = `${baseSlug}-${cand.tmdbId}`;
    }
    if (existingSlugs.has(finalSlug)) {
      finalSlug = `${baseSlug}-${cand.type.toLowerCase()}-${cand.tmdbId}`;
    }

    const contentId = `tmdb-${cand.type === 'SERIES' ? 'tv' : 'movie'}-${cand.tmdbId}`;
    const price = cand.type === 'SERIES' ? seriesPricePaise : moviePricePaise;

    try {
      await db.run(
        `INSERT INTO content (
           id, type, title, slug, description, poster, backdrop,
           trailer_url, video_url, price, custom_price, language, release_year,
           duration, age_rating, status, featured, category_label,
           tagline, about, rating, director, cast_json, tmdb_id,
           created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, NULL, ?, ?, NULL, ?, 'PUBLISHED', ?, NULL, NULL, ?, ?, NULL, '[]', ?, ?, ?)
         ON CONFLICT (id) DO NOTHING;`,
        [
          contentId,
          cand.type,
          cand.title,
          finalSlug,
          cand.description,
          cand.poster,
          cand.backdrop,
          price,
          cand.language,
          cand.releaseYear,
          cand.type === 'SERIES' ? 'U/A 16+' : 'U/A 13+',
          cand.featured,
          cand.description,
          cand.rating,
          cand.tmdbId,
          now,
          now,
        ]
      );

      for (const gName of cand.genreNames.slice(0, 3)) {
        const gid = await getOrCreateGenreId(gName, genreMap);
        await db.run(
          `INSERT INTO content_genres (content_id, genre_id) VALUES (?, ?) ON CONFLICT DO NOTHING;`,
          [contentId, gid]
        );
      }

      existingTmdbKeys.add(tmdbKey);
      existingSlugs.add(finalSlug);
      addedCount++;
      runningCount++;
    } catch {
      // Ignore slug/constraint race and continue cleanly
    }
  }

  const { rows: summaryRows } = await db.query(
    `SELECT type, COUNT(*) as cnt FROM content GROUP BY type;`
  );
  let moviesTotal = 0;
  let seriesTotal = 0;
  for (const r of summaryRows as Array<{ type: string; cnt: string | number }>) {
    if (r.type === 'MOVIE') moviesTotal = Number(r.cnt);
    if (r.type === 'SERIES') seriesTotal = Number(r.cnt);
  }

  if (addedCount > 0 || backfilledExistingTmdb > 0) {
    await bumpConfigRevision().catch(() => {});
  }

  return {
    beforeCount,
    afterCount: moviesTotal + seriesTotal,
    addedCount,
    backfilledExistingTmdb,
    moviesTotal,
    seriesTotal,
  };
}

export async function syncAllTmdbMetadata(
  options: { limit?: number; onlyIncomplete?: boolean; concurrency?: number } = {}
): Promise<TmdbSyncResult> {
  await assertTmdbReachable();
  const db = getAdapter();
  const concurrency = Math.max(1, Math.min(12, options.concurrency || 8));

  let whereSql = '';
  if (options.onlyIncomplete) {
    whereSql = `WHERE tmdb_id IS NULL OR duration IS NULL OR duration = '' OR (type = 'SERIES' AND id NOT IN (SELECT DISTINCT content_id FROM seasons))`;
  }
  const hasLimit = typeof options.limit === 'number' && Number.isFinite(options.limit) && options.limit > 0;
  const limitParams: number[] = hasLimit ? [Math.min(5000, Math.max(1, Math.trunc(options.limit!)))] : [];
  const limitSql = hasLimit ? 'LIMIT ?' : '';

  const { rows } = await db.query(
    `SELECT id, type, title, release_year, duration, tmdb_id, poster, backdrop, director, cast_json
     FROM content
     ${whereSql}
     ORDER BY CASE WHEN tmdb_id IS NULL THEN 0 ELSE 1 END, release_year DESC
     ${limitSql};`,
    limitParams
  );

  const items = rows as Array<{
    id: string;
    type: 'MOVIE' | 'SERIES';
    title: string;
    release_year: number;
    duration: string | null;
    tmdb_id: string | null;
    poster: string | null;
    backdrop: string | null;
    director: string | null;
    cast_json: string | null;
  }>;

  let tmdbIdsBackfilled = 0;
  let moviesUpdated = 0;
  let seriesUpdated = 0;
  let seasonsSynced = 0;
  let episodesSynced = 0;
  let staleEpisodesRemoved = 0;

  await mapConcurrent(items, concurrency, async (item) => {
    let tmdbId = item.tmdb_id && /^\d+$/.test(String(item.tmdb_id).trim()) ? String(item.tmdb_id).trim() : '';
    const tmdbType = item.type === 'SERIES' ? 'tv' : 'movie';
    const yearKey = item.type === 'SERIES' ? 'first_air_date_year' : 'year';

    // Step A: Backfill missing tmdb_id via TMDB Search once
    if (!tmdbId && item.title) {
      const searchWithYear = item.release_year
        ? await fetchTmdbJson<{ results?: Array<{ id?: number }> }>(
            `/search/${tmdbType}?query=${encodeURIComponent(item.title)}&include_adult=false&${yearKey}=${item.release_year}`
          )
        : null;
      const firstId =
        searchWithYear?.results?.[0]?.id ??
        (
          await fetchTmdbJson<{ results?: Array<{ id?: number }> }>(
            `/search/${tmdbType}?query=${encodeURIComponent(item.title)}&include_adult=false`
          )
        )?.results?.[0]?.id;

      if (typeof firstId === 'number' && Number.isFinite(firstId)) {
        tmdbId = String(firstId);
        await db.run(`UPDATE content SET tmdb_id = ?, updated_at = ? WHERE id = ?;`, [
          tmdbId,
          new Date().toISOString(),
          item.id,
        ]);
        tmdbIdsBackfilled++;
      }
    }

    if (!tmdbId) return;

    // Step B: Sync Movie Runtime + Metadata
    if (item.type === 'MOVIE') {
      const tmdb = await fetchTmdbJson<any>(`/${tmdbType}/${tmdbId}?append_to_response=videos,credits`);
      if (!tmdb) return;

      const realDuration = formatRuntimeMinutes(tmdb.runtime);
      const rating =
        typeof tmdb.vote_average === 'number' && tmdb.vote_average > 0
          ? Number(tmdb.vote_average.toFixed(1))
          : undefined;
      const directorCrew = Array.isArray(tmdb.credits?.crew)
        ? tmdb.credits.crew.find((c: any) => c.job === 'Director')
        : null;
      const castArr = Array.isArray(tmdb.credits?.cast)
        ? tmdb.credits.cast.slice(0, 8).map((c: any) => c.name).filter(Boolean)
        : [];
      const yt = Array.isArray(tmdb.videos?.results)
        ? tmdb.videos.results.find((v: any) => v.site === 'YouTube' && v.type === 'Trailer') ||
          tmdb.videos.results.find((v: any) => v.site === 'YouTube')
        : null;

      const nextCastJson = castArr.length > 0 ? JSON.stringify(castArr) : null;
      const nextPoster =
        (!item.poster || !item.poster.trim()) && tmdb.poster_path
          ? `${TMDB_IMG_POSTER}${tmdb.poster_path}`
          : null;
      const nextBackdrop =
        (!item.backdrop || !item.backdrop.trim()) && tmdb.backdrop_path
          ? `${TMDB_IMG_BACKDROP}${tmdb.backdrop_path}`
          : null;

      await db.run(
        `UPDATE content
         SET duration = COALESCE(?, duration),
             rating = COALESCE(?, rating),
             director = COALESCE(?, director),
             cast_json = COALESCE(?, cast_json),
             trailer_url = COALESCE(?, trailer_url),
             poster = COALESCE(?, poster),
             backdrop = COALESCE(?, backdrop),
             updated_at = ?
         WHERE id = ?;`,
        [
          realDuration,
          rating ?? null,
          directorCrew?.name || null,
          nextCastJson,
          yt?.key ? `https://www.youtube.com/watch?v=${yt.key}` : null,
          nextPoster,
          nextBackdrop,
          new Date().toISOString(),
          item.id,
        ]
      );
      moviesUpdated++;
      return;
    }

    // Step C: Sync Series Real Seasons & Episodes
    const tmdbTv = await fetchTmdbJson<any>(`/tv/${tmdbId}?append_to_response=videos,credits`);
    if (!tmdbTv) return;

    const validSeasons = Array.isArray(tmdbTv.seasons)
      ? tmdbTv.seasons.filter((s: any) => Number(s.season_number) >= 1)
      : [];

    const maxRealSeason = validSeasons.reduce(
      (max: number, s: any) => Math.max(max, Number(s.season_number) || 0),
      0
    );

    // Clean any fake seasons beyond TMDB's real season count
    if (maxRealSeason > 0) {
      await db.run(`DELETE FROM seasons WHERE content_id = ? AND season_number > ?;`, [
        item.id,
        maxRealSeason,
      ]);
    }

    let totalRealEpisodes = 0;

    for (const s of validSeasons) {
      const seasonNum = Number(s.season_number);
      const seasonData = await fetchTmdbJson<any>(`/tv/${tmdbId}/season/${seasonNum}`);
      const seasonEpisodes = Array.isArray(seasonData?.episodes) ? seasonData.episodes : [];

      const seasonTitle = s.name || seasonData?.name || `Season ${seasonNum}`;
      const candidateSeasonId = `${item.id}-s${seasonNum}`;
      const now = new Date().toISOString();

      await db.run(
        `INSERT INTO seasons (id, content_id, season_number, title, created_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (content_id, season_number) DO UPDATE SET title = EXCLUDED.title;`,
        [candidateSeasonId, item.id, seasonNum, seasonTitle, now]
      );

      const { rows: sRows } = await db.query(
        `SELECT id FROM seasons WHERE content_id = ? AND season_number = ? LIMIT 1;`,
        [item.id, seasonNum]
      );
      const actualSeasonId = (sRows[0] as any)?.id || candidateSeasonId;
      seasonsSynced++;

      const maxRealEpNum = seasonEpisodes.reduce(
        (max: number, ep: any) => Math.max(max, Number(ep.episode_number) || 0),
        0
      );

      // Delete fake/extra placeholder episodes (e.g. leftover 8-episode mock rows when real season has 6 eps)
      if (maxRealEpNum > 0) {
        const delCount = await db.run(
          `DELETE FROM episodes WHERE season_id = ? AND episode_number > ?;`,
          [actualSeasonId, maxRealEpNum]
        );
        staleEpisodesRemoved += Number(delCount || 0);
      }

      for (const ep of seasonEpisodes) {
        const epNum = Number(ep.episode_number);
        if (!Number.isFinite(epNum) || epNum <= 0) continue;
        totalRealEpisodes++;

        const epRuntimeMins =
          typeof ep.runtime === 'number' && ep.runtime > 0
            ? ep.runtime
            : Array.isArray(tmdbTv.episode_run_time) && tmdbTv.episode_run_time[0] > 0
            ? Number(tmdbTv.episode_run_time[0])
            : null;
        const epDurationStr = formatRuntimeMinutes(epRuntimeMins);
        const epDurationSecs = epRuntimeMins ? Math.round(epRuntimeMins * 60) : 0;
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
          [
            epId,
            actualSeasonId,
            epNum,
            epTitle,
            epOverview,
            epThumb,
            epDurationStr,
            epDurationSecs,
            now,
            now,
          ]
        );
        episodesSynced++;
      }
    }

    const epCountTotal =
      totalRealEpisodes > 0 ? totalRealEpisodes : Number(tmdbTv.number_of_episodes) || 0;
    const realSeriesDuration =
      validSeasons.length > 0
        ? epCountTotal > 0
          ? `${validSeasons.length} Season${validSeasons.length > 1 ? 's' : ''} • ${epCountTotal} Episodes`
          : `${validSeasons.length} Season${validSeasons.length > 1 ? 's' : ''}`
        : null;

    const rating =
      typeof tmdbTv.vote_average === 'number' && tmdbTv.vote_average > 0
        ? Number(tmdbTv.vote_average.toFixed(1))
        : undefined;
    const creator = Array.isArray(tmdbTv.created_by) && tmdbTv.created_by.length > 0
      ? tmdbTv.created_by.map((c: any) => c.name).filter(Boolean).join(', ')
      : null;

    await db.run(
      `UPDATE content
       SET duration = COALESCE(?, duration),
           rating = COALESCE(?, rating),
           director = COALESCE(?, director),
           updated_at = ?
       WHERE id = ?;`,
      [realSeriesDuration, rating ?? null, creator, new Date().toISOString(), item.id]
    );
    seriesUpdated++;
  });

  if (moviesUpdated > 0 || seriesUpdated > 0 || tmdbIdsBackfilled > 0 || episodesSynced > 0) {
    await bumpConfigRevision().catch(() => {});
  }

  return {
    totalChecked: items.length,
    tmdbIdsBackfilled,
    moviesUpdated,
    seriesUpdated,
    seasonsSynced,
    episodesSynced,
    staleEpisodesRemoved,
  };
}

export async function getTmdbDirectory(
  params: { search?: string; type?: 'MOVIE' | 'SERIES'; filter?: 'ALL' | 'MISSING_TMDB' } = {}
): Promise<TmdbDirectoryEntry[]> {
  const db = getAdapter();
  const where: string[] = [];
  const queryParams: Array<string> = [];

  if (params.type === 'MOVIE' || params.type === 'SERIES') {
    where.push('c.type = ?');
    queryParams.push(params.type);
  }
  if (params.filter === 'MISSING_TMDB') {
    where.push("(c.tmdb_id IS NULL OR c.tmdb_id = '')");
  }
  if (params.search && params.search.trim()) {
    const q = `%${params.search.trim()}%`;
    where.push('(c.title LIKE ? OR c.slug LIKE ? OR c.tmdb_id LIKE ? OR c.id LIKE ?)');
    queryParams.push(q, q, q, q);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const { rows } = await db.query(
    `SELECT c.id, c.title, c.slug, c.type, c.tmdb_id, c.release_year, c.language, c.duration, c.status,
            COUNT(DISTINCT s.id) as season_count,
            COUNT(DISTINCT e.id) as episode_count
     FROM content c
     LEFT JOIN seasons s ON s.content_id = c.id
     LEFT JOIN episodes e ON e.season_id = s.id
     ${whereSql}
     GROUP BY c.id, c.title, c.slug, c.type, c.tmdb_id, c.release_year, c.language, c.duration, c.status
     ORDER BY c.title ASC;`,
    queryParams
  );

  return (rows as any[]).map((r) => ({
    id: r.id,
    title: r.title,
    slug: r.slug,
    type: r.type,
    mediaType: r.type === 'SERIES' ? 'tv' : 'movie',
    tmdbId: r.tmdb_id || null,
    releaseYear: Number(r.release_year) || 0,
    language: r.language || 'Unknown',
    duration: r.duration || null,
    status: r.status || 'PUBLISHED',
    seasonCount: Number(r.season_count) || 0,
    episodeCount: Number(r.episode_count) || 0,
  }));
}

export async function importCustomCatalog(options: {
  type: 'MOVIE' | 'SERIES' | 'BOTH';
  count: number;
  yearFrom: number;
  yearTo: number;
  region: 'INDIAN' | 'HOLLYWOOD' | 'ALL';
}): Promise<{
  addedCount: number;
  moviesAdded: number;
  seriesAdded: number;
  skippedCount: number;
  beforeCount: number;
  afterCount: number;
}> {
  await assertTmdbReachable();
  const db = getAdapter();

  const desiredCount = Math.max(1, Math.min(500, Number(options.count) || 50));
  const yFrom = Math.max(1950, Math.min(2030, Number(options.yearFrom) || 2022));
  const yTo = Math.max(yFrom, Math.min(2030, Number(options.yearTo) || 2026));
  const dateFrom = `${yFrom}-01-01`;
  const dateTo = `${yTo}-12-31`;

  const { rows: existingRows } = await db.query(
    `SELECT id, type, title, release_year, slug, tmdb_id FROM content;`
  );
  const existingTmdbKeys = new Set<string>();
  const existingSlugs = new Set<string>();
  const beforeCount = existingRows.length;

  for (const r of existingRows as Array<{ type: string; slug: string; tmdb_id: string | null }>) {
    if (r.slug) existingSlugs.add(r.slug.toLowerCase());
    if (r.tmdb_id) existingTmdbKeys.add(`${r.type}:${String(r.tmdb_id).trim()}`);
  }

  const maxPages = Math.min(20, Math.max(4, Math.ceil(desiredCount / 15) + 2));
  const endpoints: Array<{ type: 'MOVIE' | 'SERIES'; path: string }> = [];

  const pushMovieEndpoints = () => {
    for (let p = 1; p <= maxPages; p++) {
      if (options.region === 'INDIAN') {
        endpoints.push({
          type: 'MOVIE',
          path: `/discover/movie?with_origin_country=IN&primary_release_date.gte=${dateFrom}&primary_release_date.lte=${dateTo}&sort_by=popularity.desc&page=${p}`,
        });
        endpoints.push({
          type: 'MOVIE',
          path: `/discover/movie?with_original_language=hi&primary_release_date.gte=${dateFrom}&primary_release_date.lte=${dateTo}&sort_by=popularity.desc&page=${p}`,
        });
      } else if (options.region === 'HOLLYWOOD') {
        endpoints.push({
          type: 'MOVIE',
          path: `/discover/movie?with_original_language=en&primary_release_date.gte=${dateFrom}&primary_release_date.lte=${dateTo}&sort_by=popularity.desc&vote_count.gte=25&page=${p}`,
        });
      } else {
        endpoints.push({
          type: 'MOVIE',
          path: `/discover/movie?primary_release_date.gte=${dateFrom}&primary_release_date.lte=${dateTo}&sort_by=popularity.desc&vote_count.gte=15&page=${p}`,
        });
      }
    }
  };

  const pushSeriesEndpoints = () => {
    for (let p = 1; p <= maxPages; p++) {
      if (options.region === 'INDIAN') {
        endpoints.push({
          type: 'SERIES',
          path: `/discover/tv?with_origin_country=IN&first_air_date.gte=${dateFrom}&first_air_date.lte=${dateTo}&sort_by=popularity.desc&page=${p}`,
        });
        endpoints.push({
          type: 'SERIES',
          path: `/discover/tv?with_original_language=hi&first_air_date.gte=${dateFrom}&first_air_date.lte=${dateTo}&sort_by=popularity.desc&page=${p}`,
        });
      } else if (options.region === 'HOLLYWOOD') {
        endpoints.push({
          type: 'SERIES',
          path: `/discover/tv?with_original_language=en&first_air_date.gte=${dateFrom}&first_air_date.lte=${dateTo}&sort_by=popularity.desc&vote_count.gte=15&page=${p}`,
        });
      } else {
        endpoints.push({
          type: 'SERIES',
          path: `/discover/tv?first_air_date.gte=${dateFrom}&first_air_date.lte=${dateTo}&sort_by=popularity.desc&vote_count.gte=10&page=${p}`,
        });
      }
    }
  };

  if (options.type === 'MOVIE' || options.type === 'BOTH') pushMovieEndpoints();
  if (options.type === 'SERIES' || options.type === 'BOTH') pushSeriesEndpoints();

  const pagesData = await mapConcurrent(endpoints, 6, async (ep) => {
    const json = await fetchTmdbJson<{ results?: any[] }>(ep.path);
    return { type: ep.type, results: json?.results || [] };
  });

  const candidates = new Map<string, CandidateEntry>();
  for (const page of pagesData) {
    for (const raw of page.results) {
      if (!raw || typeof raw.id !== 'number') continue;
      const title = String(raw.title || raw.name || '').trim();
      if (!title || (!raw.poster_path && !raw.backdrop_path)) continue;

      const tmdbId = String(raw.id);
      const tmdbKey = `${page.type}:${tmdbId}`;
      if (candidates.has(tmdbKey) || existingTmdbKeys.has(tmdbKey)) continue;

      const dateStr = String(raw.release_date || raw.first_air_date || String(yTo));
      const releaseYear = parseInt(dateStr.split('-')[0], 10) || yTo;
      if (releaseYear < yFrom || releaseYear > yTo) continue;

      const poster = raw.poster_path ? `${TMDB_IMG_POSTER}${raw.poster_path}` : `${TMDB_IMG_BACKDROP}${raw.backdrop_path}`;
      const backdrop = raw.backdrop_path ? `${TMDB_IMG_BACKDROP}${raw.backdrop_path}` : poster;
      const langCode = String(raw.original_language || 'en').toLowerCase();
      const language = LANG_CODE_MAP[langCode] || (langCode ? langCode.toUpperCase() : 'English');
      const rating = typeof raw.vote_average === 'number' && raw.vote_average > 0 ? Number(raw.vote_average.toFixed(1)) : 7.5;
      const genreNames: string[] = Array.isArray(raw.genre_ids)
        ? Array.from(new Set<string>(raw.genre_ids.map((gid: number) => TMDB_GENRE_NAMES[gid]).filter((g: string | undefined): g is string => Boolean(g))))
        : ['Drama'];

      candidates.set(tmdbKey, {
        tmdbId,
        type: page.type,
        title,
        description: String(raw.overview || `${title} (${releaseYear})`).trim(),
        poster,
        backdrop,
        language,
        releaseYear,
        rating,
        genreNames: genreNames.length > 0 ? genreNames : ['Drama'],
        featured: rating >= 8.0 ? 1 : 0,
      });
    }
  }

  const genreMap = await ensureGenreMap();
  const { rows: priceRows } = await db.query(
    `SELECT key, value FROM app_settings WHERE key IN ('per_movie_price', 'per_series_price');`
  );
  let moviePricePaise = 3000;
  let seriesPricePaise = 3500;
  for (const pr of priceRows as Array<{ key: string; value: string }>) {
    if (pr.key === 'per_movie_price') moviePricePaise = (parseInt(pr.value, 10) || 30) * 100;
    if (pr.key === 'per_series_price') seriesPricePaise = (parseInt(pr.value, 10) || 35) * 100;
  }

  let addedCount = 0;
  let moviesAdded = 0;
  let seriesAdded = 0;
  let skippedCount = 0;
  const now = new Date().toISOString();

  for (const cand of candidates.values()) {
    if (addedCount >= desiredCount) break;
    const tmdbKey = `${cand.type}:${cand.tmdbId}`;
    if (existingTmdbKeys.has(tmdbKey)) {
      skippedCount++;
      continue;
    }

    const baseSlug = `${slugify(cand.title)}-${cand.releaseYear}`;
    let finalSlug = baseSlug;
    if (existingSlugs.has(finalSlug)) finalSlug = `${baseSlug}-${cand.tmdbId}`;
    if (existingSlugs.has(finalSlug)) finalSlug = `${baseSlug}-${cand.type.toLowerCase()}-${cand.tmdbId}`;

    const contentId = `tmdb-${cand.type === 'SERIES' ? 'tv' : 'movie'}-${cand.tmdbId}`;
    const price = cand.type === 'SERIES' ? seriesPricePaise : moviePricePaise;

    try {
      await db.run(
        `INSERT INTO content (
           id, type, title, slug, description, poster, backdrop,
           trailer_url, video_url, price, custom_price, language, release_year,
           duration, age_rating, status, featured, category_label,
           tagline, about, rating, director, cast_json, tmdb_id,
           created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, NULL, ?, ?, NULL, ?, 'PUBLISHED', ?, NULL, NULL, ?, ?, NULL, '[]', ?, ?, ?)
         ON CONFLICT (id) DO NOTHING;`,
        [
          contentId,
          cand.type,
          cand.title,
          finalSlug,
          cand.description,
          cand.poster,
          cand.backdrop,
          price,
          cand.language,
          cand.releaseYear,
          cand.type === 'SERIES' ? 'U/A 16+' : 'U/A 13+',
          cand.featured,
          cand.description,
          cand.rating,
          cand.tmdbId,
          now,
          now,
        ]
      );

      for (const gName of cand.genreNames.slice(0, 3)) {
        const gid = await getOrCreateGenreId(gName, genreMap);
        await db.run(
          `INSERT INTO content_genres (content_id, genre_id) VALUES (?, ?) ON CONFLICT DO NOTHING;`,
          [contentId, gid]
        );
      }

      existingTmdbKeys.add(tmdbKey);
      existingSlugs.add(finalSlug);
      addedCount++;
      if (cand.type === 'SERIES') seriesAdded++;
      else moviesAdded++;
    } catch {
      skippedCount++;
    }
  }

  if (addedCount > 0) {
    await bumpConfigRevision().catch(() => {});
  }

  return {
    addedCount,
    moviesAdded,
    seriesAdded,
    skippedCount,
    beforeCount,
    afterCount: beforeCount + addedCount,
  };
}

let bootCatalogSyncStarted = false;

export interface SeriesEpisodeBackfillResult {
  checkedSeries: number;
  updatedSeries: number;
  episodesSynced: number;
  stillZeroEpisodes: number;
}

/**
 * Finds all SERIES with valid numeric tmdb_id that currently have 0 episodes in DB,
 * and populates real TMDB seasons + episodes in controlled batches.
 */
export async function backfillMissingSeriesEpisodes(
  options: { limit?: number; concurrency?: number } = {}
): Promise<SeriesEpisodeBackfillResult> {
  const db = getAdapter();
  const maxLimit = Math.max(1, Math.min(1000, Number(options.limit ?? 500) || 500));
  const concurrency = Math.max(1, Math.min(8, Number(options.concurrency ?? 4) || 4));

  const { rows } = await db.query(
    `SELECT c.*
     FROM content c
     WHERE c.type = 'SERIES'
       AND c.tmdb_id IS NOT NULL
       AND TRIM(c.tmdb_id) <> ''
       AND (
         SELECT COUNT(e.id)
         FROM seasons s
         JOIN episodes e ON e.season_id = s.id
         WHERE s.content_id = c.id
       ) = 0
     ORDER BY c.featured DESC, c.rating DESC, c.release_year DESC
     LIMIT ?;`,
    [maxLimit]
  );

  const candidates = rows as ContentRecord[];
  let updatedSeries = 0;
  let episodesSynced = 0;

  if (candidates.length > 0) {
    await mapConcurrent(candidates, concurrency, async (series) => {
      const seasons = await syncSeriesSeasonsAndEpisodesFromTmdb(series, {
        skipRevisionBump: true,
        maxConcurrency: 3,
      });
      const epCount = seasons.reduce(
        (acc, s) => acc + (Array.isArray(s.episodes) ? s.episodes.length : 0),
        0
      );
      if (epCount > 0) {
        updatedSeries += 1;
        episodesSynced += epCount;
      }
    });

    if (updatedSeries > 0) {
      await bumpConfigRevision().catch(() => {});
    }
  }

  const { rows: remRows } = await db.query(
    `SELECT COUNT(*) as cnt
     FROM content c
     WHERE c.type = 'SERIES'
       AND (
         SELECT COUNT(e.id)
         FROM seasons s
         JOIN episodes e ON e.season_id = s.id
         WHERE s.content_id = c.id
       ) = 0;`
  );
  const stillZeroEpisodes = Number((remRows[0] as any)?.cnt || 0);

  return {
    checkedSeries: candidates.length,
    updatedSeries,
    episodesSynced,
    stillZeroEpisodes,
  };
}

export async function expandLatestIndianCatalog(minAddedOrTarget = 240): Promise<ExpandCatalogResult> {
  const db = getAdapter();
  const { rows } = await db.query(`SELECT COUNT(*) as cnt FROM content;`);
  const currentTotal = Number((rows[0] as any)?.cnt || 0);
  return expandCatalogTo2000(currentTotal + Math.max(50, minAddedOrTarget));
}

export async function ensureMinimumCatalogOnBoot(): Promise<void> {
  if (bootCatalogSyncStarted) return;
  bootCatalogSyncStarted = true;
  try {
    const db = getAdapter();
    const { rows } = await db.query(`SELECT COUNT(*) as cnt FROM content;`);
    const total = Number((rows[0] as any)?.cnt || 0);
    if (total < 2000) {
      console.log(`[CatalogBoot] Content count (${total}) < 2000 — expanding catalog in background...`);
      const expanded = await expandCatalogTo2000(2080);
      console.log(`[CatalogBoot] Expanded catalog: ${expanded.afterCount} total (+${expanded.addedCount})`);
    }
    const { rows: incompleteRows } = await db.query(
      `SELECT COUNT(*) as cnt FROM content WHERE tmdb_id IS NULL OR duration IS NULL OR duration = '';`
    );
    const incomplete = Number((incompleteRows[0] as any)?.cnt || 0);
    if (incomplete > 0) {
      console.log(`[CatalogBoot] Syncing TMDB metadata for ${incomplete} incomplete items...`);
      const synced = await syncAllTmdbMetadata({ onlyIncomplete: true, limit: 250, concurrency: 6 });
      console.log(`[CatalogBoot] Synced ${synced.moviesUpdated} movies & ${synced.seriesUpdated} series.`);
    }
    const epBackfill = await backfillMissingSeriesEpisodes({ limit: 150, concurrency: 4 });
    if (epBackfill.updatedSeries > 0) {
      console.log(
        `[CatalogBoot] Backfilled ${epBackfill.episodesSynced} episodes across ${epBackfill.updatedSeries} zero-episode series (remaining: ${epBackfill.stillZeroEpisodes}).`
      );
    }
  } catch (err: any) {
    console.warn('[CatalogBoot] Auto-catalog check skipped:', err?.message || err);
  }
}
