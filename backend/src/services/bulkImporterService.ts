import { getAdapter } from '../db/adapter.js';
import { config } from '../config/env.js';
import { bumpConfigRevision } from './configRevisionService.js';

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
  53: 'Thriller',
  10752: 'War',
  37: 'Western',
  10759: 'Action & Adventure',
  10762: 'Kids',
  10763: 'News',
  10764: 'Reality',
  10765: 'Sci-Fi & Fantasy',
  10766: 'Soap',
  10767: 'Talk',
  10768: 'War & Politics',
};

const SERIAL_CLUTTER_GENRE_IDS = new Set([10763, 10764, 10766, 10767]); // News, Reality, Soap, Talk

interface GenreRule {
  label: string;
  movieIds: number[];
  tvIds: number[];
  matchTokens: string[];
}

export const SUPPORTED_BATCH_GENRES: GenreRule[] = [
  { label: 'Action', movieIds: [28], tvIds: [10759], matchTokens: ['action', 'action & adventure'] },
  { label: 'Sci-Fi', movieIds: [878], tvIds: [10765], matchTokens: ['sci-fi', 'science fiction', 'sci-fi & fantasy'] },
  { label: 'Thriller', movieIds: [53], tvIds: [80, 9648], matchTokens: ['thriller', 'mystery', 'crime'] },
  { label: 'Crime', movieIds: [80], tvIds: [80], matchTokens: ['crime'] },
  { label: 'Drama', movieIds: [18], tvIds: [18], matchTokens: ['drama'] },
  { label: 'Comedy', movieIds: [35], tvIds: [35], matchTokens: ['comedy'] },
  { label: 'Horror', movieIds: [27], tvIds: [9648, 10765], matchTokens: ['horror'] },
  { label: 'Animation', movieIds: [16], tvIds: [16], matchTokens: ['animation'] },
  { label: 'Mystery', movieIds: [9648], tvIds: [9648], matchTokens: ['mystery'] },
  { label: 'Fantasy', movieIds: [14], tvIds: [10765], matchTokens: ['fantasy', 'sci-fi & fantasy'] },
  { label: 'Adventure', movieIds: [12], tvIds: [10759], matchTokens: ['adventure', 'action & adventure'] },
  { label: 'Documentaries', movieIds: [99], tvIds: [99], matchTokens: ['documentary', 'documentaries'] },
  { label: 'Romance', movieIds: [10749], tvIds: [10749, 18], matchTokens: ['romance'] },
  { label: 'Family', movieIds: [10751], tvIds: [10751, 10762], matchTokens: ['family', 'kids'] },
];

export type MediaTypeScope = 'MOVIE' | 'SERIES' | 'BOTH';
export type BulkJobKind = 'year_import' | 'smart_enrich' | 'imdb_top';

export interface PreviewCandidate {
  tmdbId: string;
  type: 'MOVIE' | 'SERIES';
  title: string;
  year: number;
  posterUrl: string;
  backdropUrl: string;
  rating: number;
  voteCount: number;
  popularity: number;
  language: string;
  originalLanguage: string;
  genres: string[];
  overview: string;
  alreadyInDb: boolean;
  existingContentId?: string;
}

export interface BulkImportJobStatus {
  kind: BulkJobKind;
  jobId: string | null;
  running: boolean;
  cancelRequested: boolean;
  state: 'idle' | 'running' | 'completed' | 'cancelled' | 'failed';
  mediaType: MediaTypeScope;
  targetCount: number;
  added: number;
  skippedDuplicates: number;
  failed: number;
  episodesHydrated: number;
  currentTitle: string | null;
  selectedGenres: string[];
  startedAt: string | null;
  completedAt: string | null;
  error: string | null;
  recentAddedTitles: Array<{ id: string; title: string; type: 'MOVIE' | 'SERIES'; year: number }>;
}

function makeIdleStatus(kind: BulkJobKind): BulkImportJobStatus {
  return {
    kind,
    jobId: null,
    running: false,
    cancelRequested: false,
    state: 'idle',
    mediaType: 'BOTH',
    targetCount: 0,
    added: 0,
    skippedDuplicates: 0,
    failed: 0,
    episodesHydrated: 0,
    currentTitle: null,
    selectedGenres: [],
    startedAt: null,
    completedAt: null,
    error: null,
    recentAddedTitles: [],
  };
}

const jobsByKind: Record<BulkJobKind, BulkImportJobStatus> = {
  year_import: makeIdleStatus('year_import'),
  smart_enrich: makeIdleStatus('smart_enrich'),
  imdb_top: makeIdleStatus('imdb_top'),
};

function slugify(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'title';
}

function normalizeTitleYear(title: string, year: number): string {
  return `${title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()}::${year || 0}`;
}

function formatRuntime(mins?: number | null): string | null {
  if (!mins || !Number.isFinite(mins) || mins <= 0) return null;
  const h = Math.floor(mins / 60);
  const m = Math.round(mins % 60);
  if (h <= 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

async function fetchTmdbJson<T = any>(pathWithQuery: string, retries = 2): Promise<T | null> {
  const apiKey = (config.tmdbApiKey || process.env.TMDB_API_KEY || '').trim();
  if (!apiKey) throw new Error('TMDB_API_KEY is not configured in backend environment.');
  const sep = pathWithQuery.includes('?') ? '&' : '?';
  for (let attempt = 0; attempt <= retries; attempt++) {
    const base = TMDB_BASES[attempt % TMDB_BASES.length];
    try {
      const res = await fetch(`${base}${pathWithQuery}${sep}api_key=${encodeURIComponent(apiKey)}`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(10000),
      });
      if (res.status === 429 && attempt < retries) {
        await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
        continue;
      }
      if (res.status === 404) return null;
      if (!res.ok) continue;
      return (await res.json()) as T;
    } catch {
      if (attempt < retries) await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
    }
  }
  return null;
}

async function mapConcurrent<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T, idx: number) => Promise<R>
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(concurrency, Math.max(1, items.length)) }, async () => {
    while (true) {
      const idx = i++;
      if (idx >= items.length) break;
      out[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return out;
}

interface ExistingCatalogIndex {
  byTmdbKey: Map<string, string>;
  byTitleYear: Map<string, string>;
  usedSlugs: Set<string>;
  moviePricePaise: number;
  seriesPricePaise: number;
  genreMap: Map<string, string>;
}

async function loadExistingCatalogIndex(): Promise<ExistingCatalogIndex> {
  const db = getAdapter();
  const [contentRes, priceRes, genreRes] = await Promise.all([
    db.query(`SELECT id, type, title, slug, release_year, tmdb_id FROM content;`),
    db.query(`SELECT key, value FROM app_settings WHERE key IN ('per_movie_price', 'per_series_price');`),
    db.query(`SELECT id, name, slug FROM genres;`),
  ]);

  const byTmdbKey = new Map<string, string>();
  const byTitleYear = new Map<string, string>();
  const usedSlugs = new Set<string>();

  for (const r of (contentRes.rows || []) as any[]) {
    if (r.slug) usedSlugs.add(String(r.slug).toLowerCase());
    if (r.tmdb_id && /^\d+$/.test(String(r.tmdb_id).trim())) {
      byTmdbKey.set(`${r.type}:${String(r.tmdb_id).trim()}`, String(r.id));
    }
    if (r.title) {
      byTitleYear.set(
        `${r.type}::${normalizeTitleYear(String(r.title), Number(r.release_year || 0))}`,
        String(r.id)
      );
    }
  }

  let moviePricePaise = 3000;
  let seriesPricePaise = 3500;
  for (const pr of (priceRes.rows || []) as Array<{ key: string; value: string }>) {
    if (pr.key === 'per_movie_price') moviePricePaise = (parseInt(pr.value, 10) || 30) * 100;
    if (pr.key === 'per_series_price') seriesPricePaise = (parseInt(pr.value, 10) || 35) * 100;
  }

  const genreMap = new Map<string, string>();
  for (const g of (genreRes.rows || []) as any[]) {
    genreMap.set(String(g.name).toLowerCase(), String(g.id));
    genreMap.set(String(g.slug).toLowerCase(), String(g.id));
  }

  return { byTmdbKey, byTitleYear, usedSlugs, moviePricePaise, seriesPricePaise, genreMap };
}

function resolveMatchFromIndex(
  index: ExistingCatalogIndex,
  type: 'MOVIE' | 'SERIES',
  tmdbId: string,
  title: string,
  year: number
): string | undefined {
  return (
    index.byTmdbKey.get(`${type}:${tmdbId}`) ||
    index.byTitleYear.get(`${type}::${normalizeTitleYear(title, year)}`)
  );
}

function resolveSelectedGenreMatchTokens(selectedGenres: string[]): Set<string> {
  const tokens = new Set<string>();
  for (const raw of selectedGenres) {
    const clean = raw.trim().toLowerCase();
    if (!clean) continue;
    const rule = SUPPORTED_BATCH_GENRES.find(
      (g) => g.label.toLowerCase() === clean || g.matchTokens.includes(clean)
    );
    if (rule) {
      rule.matchTokens.forEach((t) => tokens.add(t));
    } else {
      tokens.add(clean);
    }
  }
  return tokens;
}

function candidateMatchesGenreTokens(genreNames: string[], tokens: Set<string>): boolean {
  if (tokens.size === 0) return true;
  return genreNames.some((g) => {
    const lower = g.trim().toLowerCase();
    if (tokens.has(lower)) return true;
    return Array.from(tokens).some((t) => lower.includes(t) || t.includes(lower));
  });
}

function mapRawTmdbItem(
  item: any,
  type: 'MOVIE' | 'SERIES',
  index: ExistingCatalogIndex
): PreviewCandidate | null {
  if (!item?.id || !item.poster_path) return null;
  const tmdbId = String(item.id);
  const title = String(item.title || item.name || '').trim();
  if (!title) return null;
  const dateStr = String(item.release_date || item.first_air_date || '2022-01-01');
  const year = parseInt(dateStr.split('-')[0], 10) || 2022;
  const gIds: number[] = Array.isArray(item.genre_ids) ? item.genre_ids : [];
  const genres = gIds.map((id) => TMDB_GENRE_NAMES[id]).filter(Boolean);
  const origLang = String(item.original_language || 'en').trim().toLowerCase();
  const existingId = resolveMatchFromIndex(index, type, tmdbId, title, year);

  return {
    tmdbId,
    type,
    title,
    year,
    posterUrl: `${TMDB_IMG_POSTER}${item.poster_path}`,
    backdropUrl: item.backdrop_path ? `${TMDB_IMG_BACKDROP}${item.backdrop_path}` : `${TMDB_IMG_POSTER}${item.poster_path}`,
    rating: typeof item.vote_average === 'number' && item.vote_average > 0 ? Number(item.vote_average.toFixed(1)) : 7.0,
    voteCount: Number(item.vote_count || 0),
    popularity: Number(item.popularity || 0),
    language: LANG_CODE_MAP[origLang] || (origLang ? origLang.toUpperCase() : 'English'),
    originalLanguage: origLang || 'en',
    genres: genres.length > 0 ? genres : ['Drama'],
    overview: String(item.overview || `${title} (${year})`).trim(),
    alreadyInDb: Boolean(existingId),
    existingContentId: existingId,
  };
}

/**
 * Hydrates a single TMDB movie or series (including all seasons & episodes) and inserts into Postgres.
 * Returns { added, skippedDuplicate, episodesHydrated, contentId, title, year }
 */
async function hydrateAndInsertSingleItem(
  tmdbId: string,
  type: 'MOVIE' | 'SERIES',
  index: ExistingCatalogIndex,
  options: { strictGenreTokens?: Set<string> } = {}
): Promise<{
  status: 'added' | 'duplicate' | 'skipped_filter' | 'failed';
  contentId?: string;
  title?: string;
  year?: number;
  episodesHydrated: number;
}> {
  const db = getAdapter();
  const detail = await fetchTmdbJson<any>(type === 'SERIES' ? `/tv/${tmdbId}` : `/movie/${tmdbId}`);
  if (!detail || !detail.id || !detail.poster_path) {
    return { status: 'failed', episodesHydrated: 0 };
  }

  const title = String(detail.title || detail.name || '').trim();
  if (!title) return { status: 'failed', episodesHydrated: 0 };
  const dateStr = String(detail.release_date || detail.first_air_date || '2022-01-01');
  const year = parseInt(dateStr.split('-')[0], 10) || 2022;

  const existingId = resolveMatchFromIndex(index, type, tmdbId, title, year);
  if (existingId) {
    return { status: 'duplicate', contentId: existingId, title, year, episodesHydrated: 0 };
  }

  const genreNames: string[] = Array.isArray(detail.genres)
    ? detail.genres.map((g: any) => String(g.name || '')).filter(Boolean)
    : ['Drama'];
  const genreIds: number[] = Array.isArray(detail.genres)
    ? detail.genres.map((g: any) => Number(g.id)).filter(Number.isFinite)
    : [];

  if (type === 'SERIES' && genreIds.some((id) => SERIAL_CLUTTER_GENRE_IDS.has(id))) {
    return { status: 'skipped_filter', title, year, episodesHydrated: 0 };
  }

  if (
    options.strictGenreTokens &&
    options.strictGenreTokens.size > 0 &&
    !candidateMatchesGenreTokens(genreNames, options.strictGenreTokens)
  ) {
    return { status: 'skipped_filter', title, year, episodesHydrated: 0 };
  }

  const contentId = `tmdb-${type === 'SERIES' ? 'tv' : 'movie'}-${tmdbId}`;
  const baseSlug = `${slugify(title)}-${year}`;
  let finalSlug = baseSlug;
  if (index.usedSlugs.has(finalSlug)) finalSlug = `${baseSlug}-${tmdbId}`;
  if (index.usedSlugs.has(finalSlug)) finalSlug = `${baseSlug}-${type.toLowerCase()}-${tmdbId}`;
  index.usedSlugs.add(finalSlug);

  const origLang = String(detail.original_language || 'en').trim().toLowerCase();
  const language = LANG_CODE_MAP[origLang] || 'English';
  const description = String(detail.overview || `${title} (${year})`).trim();
  const poster = `${TMDB_IMG_POSTER}${detail.poster_path}`;
  const backdrop = detail.backdrop_path ? `${TMDB_IMG_BACKDROP}${detail.backdrop_path}` : poster;
  const rating =
    typeof detail.vote_average === 'number' && detail.vote_average > 0
      ? Number(detail.vote_average.toFixed(1))
      : 7.4;

  const studios: string[] = [];
  if (Array.isArray(detail.networks)) {
    detail.networks.forEach((n: any) => n?.name && studios.push(String(n.name).trim()));
  }
  if (Array.isArray(detail.production_companies)) {
    detail.production_companies.forEach((pc: any) => pc?.name && studios.push(String(pc.name).trim()));
  }
  const countries: string[] = Array.isArray(detail.origin_country)
    ? detail.origin_country.map((c: any) => String(c).trim())
    : Array.isArray(detail.production_countries)
      ? detail.production_countries.map((c: any) => String(c.iso_3166_1 || c.name || '').trim()).filter(Boolean)
      : [];

  let duration: string | null = type === 'MOVIE' ? formatRuntime(detail.runtime) : null;
  const seasonsToInsert: Array<{ id: string; seasonNumber: number; title: string }> = [];
  const episodesToInsert: Array<{
    id: string;
    seasonId: string;
    episodeNumber: number;
    title: string;
    description: string | null;
    thumbnail: string | null;
    duration: string | null;
    durationSeconds: number;
  }> = [];

  if (type === 'SERIES') {
    const validSeasons = Array.isArray(detail.seasons)
      ? detail.seasons.filter((s: any) => Number(s.season_number) >= 1).slice(0, 20)
      : [];
    let epTotal = 0;
    await mapConcurrent(validSeasons, 3, async (s: any) => {
      const sNum = Number(s.season_number);
      const sData = await fetchTmdbJson<any>(`/tv/${tmdbId}/season/${sNum}`);
      const eps = Array.isArray(sData?.episodes) ? sData.episodes : [];
      const seasonId = `${contentId}-s${sNum}`;
      seasonsToInsert.push({
        id: seasonId,
        seasonNumber: sNum,
        title: String(s.name || sData?.name || `Season ${sNum}`).trim(),
      });
      for (const ep of eps) {
        const epNum = Number(ep.episode_number);
        if (!Number.isFinite(epNum) || epNum <= 0) continue;
        epTotal++;
        const epMins =
          typeof ep.runtime === 'number' && ep.runtime > 0
            ? ep.runtime
            : Array.isArray(detail.episode_run_time) && detail.episode_run_time[0] > 0
              ? Number(detail.episode_run_time[0])
              : null;
        episodesToInsert.push({
          id: `${seasonId}-e${epNum}`,
          seasonId,
          episodeNumber: epNum,
          title: String(ep.name || `Episode ${epNum}`).trim(),
          description: ep.overview ? String(ep.overview).trim() : null,
          thumbnail: ep.still_path ? `${TMDB_IMG_STILL}${ep.still_path}` : null,
          duration: formatRuntime(epMins),
          durationSeconds: epMins ? Math.round(epMins * 60) : 0,
        });
      }
    });
    const effectiveEps = epTotal > 0 ? epTotal : Number(detail.number_of_episodes) || 0;
    if (validSeasons.length > 0) {
      duration =
        effectiveEps > 0
          ? `${validSeasons.length} Season${validSeasons.length > 1 ? 's' : ''} • ${effectiveEps} Episodes`
          : `${validSeasons.length} Season${validSeasons.length > 1 ? 's' : ''}`;
    }
  }

  const now = new Date().toISOString();
  const pricePaise = type === 'SERIES' ? index.seriesPricePaise : index.moviePricePaise;
  const ageRating = type === 'SERIES' ? 'U/A 16+' : 'U/A 13+';

  await db.run(
    `INSERT INTO content (
       id, type, title, slug, description, poster, backdrop,
       trailer_url, video_url, price, custom_price, language, release_year,
       duration, age_rating, status, featured, category_label,
       tagline, about, rating, director, cast_json, tmdb_id,
       created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, NULL, ?, ?, ?, ?, 'PUBLISHED', ?, NULL, NULL, ?, ?, NULL, '[]', ?, ?, ?)
     ON CONFLICT (id) DO NOTHING;`,
    [
      contentId,
      type,
      title,
      finalSlug,
      description,
      poster,
      backdrop,
      pricePaise,
      language,
      year,
      duration,
      ageRating,
      rating >= 7.8 ? 1 : 0,
      description,
      rating,
      tmdbId,
      now,
      now,
    ]
  );

  // Genres
  for (const gName of genreNames.slice(0, 4)) {
    const k = gName.toLowerCase();
    const s = slugify(gName);
    let gid = index.genreMap.get(k) || index.genreMap.get(s);
    if (!gid) {
      gid = `genre-${s}`;
      index.genreMap.set(k, gid);
      index.genreMap.set(s, gid);
      await db.run(`INSERT INTO genres (id, name, slug) VALUES (?, ?, ?) ON CONFLICT DO NOTHING;`, [gid, gName, s]);
    }
    await db.run(`INSERT INTO content_genres (content_id, genre_id) VALUES (?, ?) ON CONFLICT DO NOTHING;`, [
      contentId,
      gid,
    ]);
  }

  // Metadata checklist record
  await db.run(
    `INSERT INTO metadata_enrichment_checklist (content_id, tmdb_id, status, checked_at, notes, extra_json)
     VALUES (?, ?, 'enriched', ?, 'bulk_importer', ?)
     ON CONFLICT (content_id) DO UPDATE SET extra_json = COALESCE(metadata_enrichment_checklist.extra_json, EXCLUDED.extra_json);`,
    [
      contentId,
      tmdbId,
      now,
      JSON.stringify({
        studios: Array.from(new Set(studios)),
        countries,
        originalLanguage: origLang,
        genres: genreNames,
      }),
    ]
  );

  if (seasonsToInsert.length > 0) {
    for (const s of seasonsToInsert) {
      await db.run(
        `INSERT INTO seasons (id, content_id, season_number, title, created_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (content_id, season_number) DO UPDATE SET title = EXCLUDED.title;`,
        [s.id, contentId, s.seasonNumber, s.title, now]
      );
    }
  }

  const epSeen = new Set<string>();
  const uniqueEpisodes = episodesToInsert.filter((e) => {
    const k = `${e.seasonId}:${e.episodeNumber}`;
    if (epSeen.has(k)) return false;
    epSeen.add(k);
    return true;
  });

  for (let i = 0; i < uniqueEpisodes.length; i += 100) {
    const chunk = uniqueEpisodes.slice(i, i + 100);
    const params: any[] = [];
    const valuesSql = chunk
      .map((e) => {
        params.push(
          e.id,
          e.seasonId,
          e.episodeNumber,
          e.title,
          e.description,
          e.thumbnail,
          e.duration,
          e.durationSeconds,
          now,
          now
        );
        return `(?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?)`;
      })
      .join(', ');
    await db.run(
      `INSERT INTO episodes (
         id, season_id, episode_number, title, description,
         thumbnail, duration, duration_seconds, video_url, created_at, updated_at
       ) VALUES ${valuesSql}
       ON CONFLICT (season_id, episode_number) DO UPDATE SET
         title = EXCLUDED.title,
         description = COALESCE(EXCLUDED.description, episodes.description),
         thumbnail = COALESCE(EXCLUDED.thumbnail, episodes.thumbnail),
         duration = COALESCE(EXCLUDED.duration, episodes.duration),
         duration_seconds = CASE WHEN EXCLUDED.duration_seconds > 0 THEN EXCLUDED.duration_seconds ELSE episodes.duration_seconds END,
         updated_at = EXCLUDED.updated_at;`,
      params
    );
  }

  index.byTmdbKey.set(`${type}:${tmdbId}`, contentId);
  index.byTitleYear.set(`${type}::${normalizeTitleYear(title, year)}`, contentId);

  return {
    status: 'added',
    contentId,
    title,
    year,
    episodesHydrated: uniqueEpisodes.length,
  };
}

function resolveYearRange(input: {
  years?: number[];
  timeRangePreset?: '1Y' | '3Y' | '5Y' | 'CUSTOM';
}): { minYear: number; maxYear: number; explicitYears: number[] } {
  const currentYear = new Date().getFullYear();
  if (Array.isArray(input.years) && input.years.length > 0 && input.timeRangePreset !== '1Y' && input.timeRangePreset !== '3Y' && input.timeRangePreset !== '5Y') {
    const clean = Array.from(new Set(input.years.map((y) => Math.round(Number(y))).filter((y) => y >= 1950 && y <= 2030))).sort((a, b) => b - a);
    if (clean.length > 0) {
      return { minYear: Math.min(...clean), maxYear: Math.max(...clean), explicitYears: clean };
    }
  }
  if (input.timeRangePreset === '1Y') {
    return { minYear: currentYear - 1, maxYear: currentYear, explicitYears: [currentYear, currentYear - 1] };
  }
  if (input.timeRangePreset === '3Y') {
    return {
      minYear: currentYear - 2,
      maxYear: currentYear,
      explicitYears: [currentYear, currentYear - 1, currentYear - 2],
    };
  }
  if (input.timeRangePreset === '5Y') {
    return {
      minYear: currentYear - 4,
      maxYear: currentYear,
      explicitYears: [currentYear, currentYear - 1, currentYear - 2, currentYear - 3, currentYear - 4],
    };
  }
  return { minYear: currentYear - 1, maxYear: currentYear, explicitYears: [currentYear, currentYear - 1] };
}

export const bulkImporterService = {
  getAllJobStatuses(): Record<BulkJobKind, BulkImportJobStatus> {
    return {
      year_import: { ...jobsByKind.year_import },
      smart_enrich: { ...jobsByKind.smart_enrich },
      imdb_top: { ...jobsByKind.imdb_top },
    };
  },

  getJobStatus(kind: BulkJobKind): BulkImportJobStatus {
    return { ...jobsByKind[kind] };
  },

  stopJob(kind: BulkJobKind): BulkImportJobStatus {
    const job = jobsByKind[kind];
    if (job.running) {
      job.cancelRequested = true;
      job.state = 'cancelled';
    }
    return { ...job };
  },

  async previewByYearRange(input: {
    type?: MediaTypeScope;
    years?: number[];
    timeRangePreset?: '1Y' | '3Y' | '5Y' | 'CUSTOM';
    language?: string;
    minRating?: number;
    minVotes?: number;
    excludeSerials?: boolean;
    maxPagesPerType?: number;
  }): Promise<{
    items: PreviewCandidate[];
    totalMatched: number;
    newCount: number;
    existingCount: number;
    yearWindow: { minYear: number; maxYear: number; explicitYears: number[] };
  }> {
    const scope: MediaTypeScope = input.type || 'BOTH';
    const yearWindow = resolveYearRange(input);
    const language = (input.language || 'ALL').trim().toLowerCase();
    const minRating = Math.max(0, Number(input.minRating ?? 5.5) || 0);
    const minVotes = Math.max(0, Number(input.minVotes ?? 40) || 0);
    const excludeSerials = input.excludeSerials !== false;
    const maxPages = Math.min(8, Math.max(2, Number(input.maxPagesPerType || 4)));

    const index = await loadExistingCatalogIndex();
    const collected = new Map<string, PreviewCandidate>();

    const fetchTypePages = async (mediaType: 'MOVIE' | 'SERIES') => {
      const endpoint = mediaType === 'SERIES' ? '/discover/tv' : '/discover/movie';
      const dateFieldGte = mediaType === 'SERIES' ? 'first_air_date.gte' : 'primary_release_date.gte';
      const dateFieldLte = mediaType === 'SERIES' ? 'first_air_date.lte' : 'primary_release_date.lte';
      const gteDate = `${yearWindow.minYear}-01-01`;
      const lteDate = `${yearWindow.maxYear}-12-31`;

      const qsParts = [
        `${dateFieldGte}=${gteDate}`,
        `${dateFieldLte}=${lteDate}`,
        `sort_by=popularity.desc`,
        `vote_count.gte=${minVotes}`,
        `vote_average.gte=${minRating}`,
      ];
      if (language && language !== 'all') {
        qsParts.push(`with_original_language=${encodeURIComponent(language)}`);
      }
      if (excludeSerials && mediaType === 'SERIES') {
        qsParts.push(`without_genres=10763,10764,10766,10767`);
      }

      const pages = Array.from({ length: maxPages }, (_, idx) => idx + 1);
      const responses = await mapConcurrent(pages, 3, async (p) => {
        const res = await fetchTmdbJson<{ results?: any[] }>(`${endpoint}?${qsParts.join('&')}&page=${p}`);
        return Array.isArray(res?.results) ? res.results : [];
      });

      const explicitSet = new Set(yearWindow.explicitYears);
      for (const rows of responses) {
        for (const raw of rows) {
          const cand = mapRawTmdbItem(raw, mediaType, index);
          if (!cand) continue;
          if (explicitSet.size > 0 && input.timeRangePreset === 'CUSTOM' && !explicitSet.has(cand.year)) {
            continue;
          }
          if (excludeSerials && mediaType === 'SERIES') {
            const gIds: number[] = Array.isArray(raw.genre_ids) ? raw.genre_ids : [];
            if (gIds.some((id) => SERIAL_CLUTTER_GENRE_IDS.has(id))) continue;
          }
          const key = `${mediaType}:${cand.tmdbId}`;
          if (!collected.has(key)) collected.set(key, cand);
        }
      }
    };

    if (scope === 'MOVIE' || scope === 'BOTH') await fetchTypePages('MOVIE');
    if (scope === 'SERIES' || scope === 'BOTH') await fetchTypePages('SERIES');

    const items = Array.from(collected.values()).sort((a, b) => {
      if (a.alreadyInDb !== b.alreadyInDb) return a.alreadyInDb ? 1 : -1;
      if (b.year !== a.year) return b.year - a.year;
      return b.popularity - a.popularity;
    });

    const newCount = items.filter((i) => !i.alreadyInDb).length;
    return {
      items,
      totalMatched: items.length,
      newCount,
      existingCount: items.length - newCount,
      yearWindow,
    };
  },

  startYearImportJob(items: Array<{ tmdbId: string; type: 'MOVIE' | 'SERIES' }>): BulkImportJobStatus {
    if (jobsByKind.year_import.running) {
      throw new Error('A Year/Time-Range import job is already running.');
    }
    const cleanItems = items.filter(
      (i) => i && /^\d+$/.test(String(i.tmdbId).trim()) && (i.type === 'MOVIE' || i.type === 'SERIES')
    );
    const jobId = `year-${Date.now()}`;
    const job: BulkImportJobStatus = {
      kind: 'year_import',
      jobId,
      running: true,
      cancelRequested: false,
      state: 'running',
      mediaType: 'BOTH',
      targetCount: cleanItems.length,
      added: 0,
      skippedDuplicates: 0,
      failed: 0,
      episodesHydrated: 0,
      currentTitle: cleanItems.length > 0 ? 'Initializing batch import...' : null,
      selectedGenres: [],
      startedAt: new Date().toISOString(),
      completedAt: null,
      error: null,
      recentAddedTitles: [],
    };
    jobsByKind.year_import = job;

    void (async () => {
      try {
        const index = await loadExistingCatalogIndex();
        let batchAdded = 0;

        await mapConcurrent(cleanItems, 3, async (entry) => {
          if (job.cancelRequested) return;
          job.currentTitle = `TMDB #${entry.tmdbId} (${entry.type})`;
          const res = await hydrateAndInsertSingleItem(String(entry.tmdbId), entry.type, index);
          if (res.status === 'added') {
            job.added++;
            batchAdded++;
            job.episodesHydrated += res.episodesHydrated;
            job.recentAddedTitles = [
              { id: res.contentId!, title: res.title!, type: entry.type, year: res.year || 2024 },
              ...job.recentAddedTitles,
            ].slice(0, 12);
            if (batchAdded % 10 === 0) {
              await bumpConfigRevision().catch(() => {});
            }
          } else if (res.status === 'duplicate' || res.status === 'skipped_filter') {
            job.skippedDuplicates++;
          } else {
            job.failed++;
          }
        });

        await bumpConfigRevision().catch(() => {});
        job.running = false;
        job.state = job.cancelRequested ? 'cancelled' : 'completed';
        job.currentTitle = null;
        job.completedAt = new Date().toISOString();
      } catch (err: any) {
        job.running = false;
        job.state = 'failed';
        job.error = err?.message || 'Year import job failed.';
        job.completedAt = new Date().toISOString();
      }
    })();

    return { ...job };
  },

  startSmartBatchEnricher(input: {
    type?: MediaTypeScope;
    targetCount: number;
    genres: string[];
    excludeSerials?: boolean;
  }): BulkImportJobStatus {
    if (jobsByKind.smart_enrich.running) {
      throw new Error('Smart Batch Enricher is already running.');
    }

    const mediaType: MediaTypeScope = input.type || 'BOTH';
    const targetCount = Math.max(1, Math.min(1000, Math.round(Number(input.targetCount) || 25)));
    const selectedGenres = Array.isArray(input.genres)
      ? input.genres.map((g) => String(g).trim()).filter(Boolean)
      : [];
    const excludeSerials = input.excludeSerials !== false;

    const jobId = `enrich-${Date.now()}`;
    const job: BulkImportJobStatus = {
      kind: 'smart_enrich',
      jobId,
      running: true,
      cancelRequested: false,
      state: 'running',
      mediaType,
      targetCount,
      added: 0,
      skippedDuplicates: 0,
      failed: 0,
      episodesHydrated: 0,
      currentTitle: 'Scanning TMDB matching genres...',
      selectedGenres,
      startedAt: new Date().toISOString(),
      completedAt: null,
      error: null,
      recentAddedTitles: [],
    };
    jobsByKind.smart_enrich = job;

    void (async () => {
      try {
        const index = await loadExistingCatalogIndex();
        const strictGenreTokens = resolveSelectedGenreMatchTokens(selectedGenres);

        // Build exact TMDB genre ID filters per media type
        const movieGenreIds: number[] = [];
        const tvGenreIds: number[] = [];
        for (const gLabel of selectedGenres) {
          const rule = SUPPORTED_BATCH_GENRES.find(
            (r) => r.label.toLowerCase() === gLabel.toLowerCase() || r.matchTokens.includes(gLabel.toLowerCase())
          );
          if (rule) {
            movieGenreIds.push(...rule.movieIds);
            tvGenreIds.push(...rule.tvIds);
          }
        }
        const uniqMovieGids = Array.from(new Set(movieGenreIds));
        const uniqTvGids = Array.from(new Set(tvGenreIds));

        const sorts = ['popularity.desc', 'vote_count.desc', 'vote_average.desc'];
        let batchAddedSinceRevBump = 0;

        for (const sortBy of sorts) {
          if (job.cancelRequested || job.added >= targetCount) break;
          for (let page = 1; page <= 25; page++) {
            if (job.cancelRequested || job.added >= targetCount) break;

            const batchQueue: Array<{ tmdbId: string; type: 'MOVIE' | 'SERIES'; title: string }> = [];

            if (mediaType === 'MOVIE' || mediaType === 'BOTH') {
              const gParam = uniqMovieGids.length > 0 ? `&with_genres=${uniqMovieGids.join('|')}` : '';
              const minVotes = sortBy === 'vote_average.desc' ? 400 : 80;
              const d = await fetchTmdbJson<{ results?: any[] }>(
                `/discover/movie?sort_by=${sortBy}&vote_count.gte=${minVotes}${gParam}&page=${page}`
              );
              for (const raw of d?.results || []) {
                const cand = mapRawTmdbItem(raw, 'MOVIE', index);
                if (!cand || cand.alreadyInDb) {
                  if (cand?.alreadyInDb) job.skippedDuplicates++;
                  continue;
                }
                if (strictGenreTokens.size > 0 && !candidateMatchesGenreTokens(cand.genres, strictGenreTokens)) {
                  continue;
                }
                batchQueue.push({ tmdbId: cand.tmdbId, type: 'MOVIE', title: cand.title });
              }
            }

            if (mediaType === 'SERIES' || mediaType === 'BOTH') {
              const gParam = uniqTvGids.length > 0 ? `&with_genres=${uniqTvGids.join('|')}` : '';
              const minVotes = sortBy === 'vote_average.desc' ? 200 : 40;
              const excl = excludeSerials ? `&without_genres=10763,10764,10766,10767` : '';
              const d = await fetchTmdbJson<{ results?: any[] }>(
                `/discover/tv?sort_by=${sortBy}&vote_count.gte=${minVotes}${gParam}${excl}&page=${page}`
              );
              for (const raw of d?.results || []) {
                if (excludeSerials && Array.isArray(raw.genre_ids)) {
                  if (raw.genre_ids.some((id: number) => SERIAL_CLUTTER_GENRE_IDS.has(id))) continue;
                }
                const cand = mapRawTmdbItem(raw, 'SERIES', index);
                if (!cand || cand.alreadyInDb) {
                  if (cand?.alreadyInDb) job.skippedDuplicates++;
                  continue;
                }
                if (strictGenreTokens.size > 0 && !candidateMatchesGenreTokens(cand.genres, strictGenreTokens)) {
                  continue;
                }
                batchQueue.push({ tmdbId: cand.tmdbId, type: 'SERIES', title: cand.title });
              }
            }

            if (batchQueue.length === 0) continue;

            await mapConcurrent(batchQueue, 3, async (entry) => {
              if (job.cancelRequested || job.added >= targetCount) return;
              job.currentTitle = entry.title;
              const res = await hydrateAndInsertSingleItem(entry.tmdbId, entry.type, index, {
                strictGenreTokens,
              });
              if (job.added >= targetCount) return;
              if (res.status === 'added') {
                job.added++;
                batchAddedSinceRevBump++;
                job.episodesHydrated += res.episodesHydrated;
                job.recentAddedTitles = [
                  { id: res.contentId!, title: res.title!, type: entry.type, year: res.year || 2024 },
                  ...job.recentAddedTitles,
                ].slice(0, 12);
                if (batchAddedSinceRevBump >= 10) {
                  batchAddedSinceRevBump = 0;
                  await bumpConfigRevision().catch(() => {});
                }
              } else if (res.status === 'duplicate') {
                job.skippedDuplicates++;
              } else if (res.status === 'failed') {
                job.failed++;
              }
            });
          }
        }

        await bumpConfigRevision().catch(() => {});
        job.running = false;
        job.state = job.cancelRequested ? 'cancelled' : 'completed';
        job.currentTitle = null;
        job.completedAt = new Date().toISOString();
      } catch (err: any) {
        job.running = false;
        job.state = 'failed';
        job.error = err?.message || 'Smart Batch Enricher failed.';
        job.completedAt = new Date().toISOString();
      }
    })();

    return { ...job };
  },

  async previewImdbTop(input: {
    type?: MediaTypeScope;
    tier: 100 | 200 | 500;
  }): Promise<{
    items: PreviewCandidate[];
    totalMatched: number;
    newCount: number;
    existingCount: number;
    tier: number;
  }> {
    const scope: MediaTypeScope = input.type || 'BOTH';
    const tier = input.tier === 500 ? 500 : input.tier === 200 ? 200 : 100;
    const index = await loadExistingCatalogIndex();
    const collected = new Map<string, PreviewCandidate>();

    const fetchTopForMedia = async (mediaType: 'MOVIE' | 'SERIES', targetLimit: number) => {
      const endpoint = mediaType === 'SERIES' ? '/tv/top_rated' : '/movie/top_rated';
      const discoverEndpoint = mediaType === 'SERIES' ? '/discover/tv' : '/discover/movie';
      const minVotes = mediaType === 'SERIES' ? 600 : 1500;
      const neededPages = Math.min(25, Math.ceil(targetLimit / 20));
      const pages = Array.from({ length: neededPages }, (_, i) => i + 1);

      const topRatedRes = await mapConcurrent(pages, 3, async (p) => {
        const res = await fetchTmdbJson<{ results?: any[] }>(`${endpoint}?page=${p}`);
        return Array.isArray(res?.results) ? res.results : [];
      });

      let countAdded = 0;
      for (const rows of topRatedRes) {
        for (const raw of rows) {
          if (countAdded >= targetLimit) break;
          if (mediaType === 'SERIES' && Array.isArray(raw.genre_ids)) {
            if (raw.genre_ids.some((id: number) => SERIAL_CLUTTER_GENRE_IDS.has(id))) continue;
          }
          const cand = mapRawTmdbItem(raw, mediaType, index);
          if (!cand) continue;
          const k = `${mediaType}:${cand.tmdbId}`;
          if (!collected.has(k)) {
            collected.set(k, cand);
            countAdded++;
          }
        }
      }

      if (countAdded < targetLimit) {
        const extraPages = Array.from({ length: Math.min(12, Math.ceil((targetLimit - countAdded) / 20) + 2) }, (_, i) => i + 1);
        const discRes = await mapConcurrent(extraPages, 3, async (p) => {
          const excl = mediaType === 'SERIES' ? '&without_genres=10763,10764,10766,10767' : '';
          const res = await fetchTmdbJson<{ results?: any[] }>(
            `${discoverEndpoint}?sort_by=vote_average.desc&vote_count.gte=${minVotes}${excl}&page=${p}`
          );
          return Array.isArray(res?.results) ? res.results : [];
        });
        for (const rows of discRes) {
          for (const raw of rows) {
            if (countAdded >= targetLimit) break;
            const cand = mapRawTmdbItem(raw, mediaType, index);
            if (!cand) continue;
            const k = `${mediaType}:${cand.tmdbId}`;
            if (!collected.has(k)) {
              collected.set(k, cand);
              countAdded++;
            }
          }
        }
      }
    };

    if (scope === 'MOVIE') {
      await fetchTopForMedia('MOVIE', tier);
    } else if (scope === 'SERIES') {
      await fetchTopForMedia('SERIES', tier);
    } else {
      const half = Math.ceil(tier / 2);
      await fetchTopForMedia('MOVIE', half);
      await fetchTopForMedia('SERIES', tier - half);
    }

    const items = Array.from(collected.values()).sort((a, b) => b.rating - a.rating || b.voteCount - a.voteCount);
    const newCount = items.filter((i) => !i.alreadyInDb).length;
    return {
      items,
      totalMatched: items.length,
      newCount,
      existingCount: items.length - newCount,
      tier,
    };
  },

  async startImdbTopImport(input: {
    type?: MediaTypeScope;
    tier: 100 | 200 | 500;
  }): Promise<BulkImportJobStatus> {
    if (jobsByKind.imdb_top.running) {
      throw new Error('IMDb Top Lists Importer is already running.');
    }
    const scope: MediaTypeScope = input.type || 'BOTH';
    const tier = input.tier === 500 ? 500 : input.tier === 200 ? 200 : 100;

    const jobId = `imdb-top-${tier}-${Date.now()}`;
    const job: BulkImportJobStatus = {
      kind: 'imdb_top',
      jobId,
      running: true,
      cancelRequested: false,
      state: 'running',
      mediaType: scope,
      targetCount: tier,
      added: 0,
      skippedDuplicates: 0,
      failed: 0,
      episodesHydrated: 0,
      currentTitle: `Resolving IMDb / Top ${tier} rankings...`,
      selectedGenres: [`Top ${tier}`],
      startedAt: new Date().toISOString(),
      completedAt: null,
      error: null,
      recentAddedTitles: [],
    };
    jobsByKind.imdb_top = job;

    void (async () => {
      try {
        const preview = await this.previewImdbTop({ type: scope, tier });
        const missing = preview.items.filter((i) => !i.alreadyInDb);
        job.skippedDuplicates = preview.existingCount;
        job.targetCount = missing.length;

        const index = await loadExistingCatalogIndex();
        let batchAdded = 0;

        await mapConcurrent(missing, 3, async (item) => {
          if (job.cancelRequested) return;
          job.currentTitle = item.title;
          const res = await hydrateAndInsertSingleItem(item.tmdbId, item.type, index);
          if (res.status === 'added') {
            job.added++;
            batchAdded++;
            job.episodesHydrated += res.episodesHydrated;
            job.recentAddedTitles = [
              { id: res.contentId!, title: res.title!, type: item.type, year: res.year || item.year },
              ...job.recentAddedTitles,
            ].slice(0, 12);
            if (batchAdded % 10 === 0) {
              await bumpConfigRevision().catch(() => {});
            }
          } else if (res.status === 'duplicate' || res.status === 'skipped_filter') {
            job.skippedDuplicates++;
          } else {
            job.failed++;
          }
        });

        await bumpConfigRevision().catch(() => {});
        job.running = false;
        job.state = job.cancelRequested ? 'cancelled' : 'completed';
        job.currentTitle = null;
        job.completedAt = new Date().toISOString();
      } catch (err: any) {
        job.running = false;
        job.state = 'failed';
        job.error = err?.message || 'IMDb Top import failed.';
        job.completedAt = new Date().toISOString();
      }
    })();

    return { ...job };
  },
};
