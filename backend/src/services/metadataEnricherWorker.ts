import { getAdapter } from '../db/adapter.js';
import { config } from '../config/env.js';
import { bumpConfigRevision } from './configRevisionService.js';

const TMDB_BASES = ['https://api.tmdb.org/3', 'https://api.themoviedb.org/3'];
const TMDB_IMG_POSTER = 'https://image.tmdb.org/t/p/w780';
const TMDB_IMG_BACKDROP = 'https://image.tmdb.org/t/p/original';
const TMDB_IMG_STILL = 'https://image.tmdb.org/t/p/w500';
const TMDB_IMG_PROFILE = 'https://image.tmdb.org/t/p/w185';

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

let intervalHandle: NodeJS.Timeout | null = null;
let initialTimerHandle: NodeJS.Timeout | null = null;
let isTickRunning = false;
let lastCheckedAt: string | null = null;
let lastTitle: string | null = null;
let lastStatus: string | null = null;

async function ensureChecklistTable(): Promise<void> {
  const db = getAdapter();
  await db.run(`
    CREATE TABLE IF NOT EXISTS metadata_enrichment_checklist (
      content_id TEXT PRIMARY KEY,
      tmdb_id TEXT DEFAULT NULL,
      status TEXT NOT NULL DEFAULT 'checked',
      checked_at TEXT NOT NULL,
      notes TEXT DEFAULT NULL,
      extra_json TEXT DEFAULT NULL
    );
  `);
}

function formatRuntime(minutes?: number | null): string | null {
  if (!minutes || !Number.isFinite(minutes) || minutes <= 0) return null;
  const hrs = Math.floor(minutes / 60);
  const mins = Math.round(minutes % 60);
  if (hrs <= 0) return `${mins}m`;
  if (mins === 0) return `${hrs}h`;
  return `${hrs}h ${mins}m`;
}

function slugifyGenre(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'drama';
}

type FetchOutcome<T> =
  | { ok: true; data: T }
  | { ok: false; notFound: boolean; networkError: boolean; reason: string };

async function tmdbGet<T = any>(pathWithQuery: string): Promise<FetchOutcome<T>> {
  const apiKey = config.tmdbApiKey;
  if (!apiKey) {
    return { ok: false, notFound: false, networkError: true, reason: 'missing_tmdb_api_key' };
  }
  const sep = pathWithQuery.includes('?') ? '&' : '?';
  let lastReason = 'network_error';
  for (const base of TMDB_BASES) {
    const url = `${base}${pathWithQuery}${sep}api_key=${encodeURIComponent(apiKey)}`;
    try {
      const res = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(6500),
      });
      if (res.status === 404) {
        return { ok: false, notFound: true, networkError: false, reason: 'tmdb_404' };
      }
      if (res.ok) {
        const data = (await res.json()) as T;
        return { ok: true, data };
      }
      lastReason = `http_${res.status}`;
    } catch (err: any) {
      lastReason = err?.message || 'network_error';
    }
  }
  return { ok: false, notFound: false, networkError: true, reason: lastReason };
}

function extractMovieCertification(releaseDates: any): string | null {
  const results = Array.isArray(releaseDates?.results) ? releaseDates.results : [];
  const inEntry = results.find((r: any) => r.iso_3166_1 === 'IN');
  const usEntry = results.find((r: any) => r.iso_3166_1 === 'US');
  for (const entry of [inEntry, usEntry, ...results]) {
    const rels = Array.isArray(entry?.release_dates) ? entry.release_dates : [];
    const cert = rels.find((x: any) => typeof x.certification === 'string' && x.certification.trim() !== '');
    if (cert?.certification) return String(cert.certification).trim();
  }
  return null;
}

function extractTvCertification(contentRatings: any): string | null {
  const results = Array.isArray(contentRatings?.results) ? contentRatings.results : [];
  const inEntry = results.find((r: any) => r.iso_3166_1 === 'IN');
  const usEntry = results.find((r: any) => r.iso_3166_1 === 'US');
  for (const entry of [inEntry, usEntry, ...results]) {
    if (typeof entry?.rating === 'string' && entry.rating.trim() !== '') {
      return entry.rating.trim();
    }
  }
  return null;
}

async function syncGenresForTitle(contentId: string, genreNames: string[]): Promise<void> {
  if (genreNames.length === 0) return;
  const db = getAdapter();
  for (const rawName of genreNames.slice(0, 6)) {
    const name = rawName.trim();
    if (!name) continue;
    const slug = slugifyGenre(name);
    const gid = `genre-${slug}`;
    await db.run(
      `INSERT INTO genres (id, name, slug) VALUES (?, ?, ?) ON CONFLICT (slug) DO NOTHING;`,
      [gid, name, slug]
    );
    const { rows } = await db.query(`SELECT id FROM genres WHERE slug = ? LIMIT 1;`, [slug]);
    const resolvedGid = (rows[0] as any)?.id || gid;
    await db.run(
      `INSERT INTO content_genres (content_id, genre_id) VALUES (?, ?) ON CONFLICT DO NOTHING;`,
      [contentId, resolvedGid]
    );
  }
}

export async function runSingleEnrichmentTick(): Promise<{
  processed: boolean;
  contentId?: string;
  title?: string;
  status: string;
  notes?: string;
}> {
  if (isTickRunning) {
    return { processed: false, status: 'busy' };
  }
  isTickRunning = true;
  try {
    await ensureChecklistTable();
    if (!config.tmdbApiKey) {
      return { processed: false, status: 'skipped_no_api_key' };
    }

    const db = getAdapter();
    // Pick 1 title not yet in metadata_enrichment_checklist, prioritizing titles missing fields
    const { rows } = await db.query(`
      SELECT c.id, c.type, c.title, c.release_year, c.tmdb_id, c.description, c.about,
             c.tagline, c.duration, c.director, c.cast_json, c.poster, c.backdrop,
             c.trailer_url, c.age_rating, c.language, c.rating
      FROM content c
      LEFT JOIN metadata_enrichment_checklist m ON m.content_id = c.id
      WHERE m.content_id IS NULL
      ORDER BY
        CASE WHEN c.tmdb_id IS NULL OR c.tmdb_id = '' THEN 0 ELSE 1 END,
        CASE WHEN c.cast_json IS NULL OR c.cast_json = '[]' OR c.duration IS NULL OR c.description IS NULL THEN 0 ELSE 1 END,
        c.release_year DESC,
        c.created_at DESC
      LIMIT 1;
    `);

    const item = rows[0] as any;
    if (!item) {
      return { processed: false, status: 'all_checked' };
    }

    const now = new Date().toISOString();
    let tmdbId = item.tmdb_id && /^\d+$/.test(String(item.tmdb_id).trim()) ? String(item.tmdb_id).trim() : '';
    const isSeries = item.type === 'SERIES';
    const tmdbType = isSeries ? 'tv' : 'movie';
    const yearParam = isSeries ? 'first_air_date_year' : 'year';

    if (!tmdbId && item.title) {
      const searchRes = await tmdbGet<{ results?: Array<{ id?: number }> }>(
        `/search/${tmdbType}?query=${encodeURIComponent(item.title)}&include_adult=false${item.release_year ? `&${yearParam}=${item.release_year}` : ''}`
      );
      if (!searchRes.ok && searchRes.networkError) {
        return { processed: false, status: 'network_retry', notes: searchRes.reason };
      }
      let firstId = searchRes.ok ? searchRes.data?.results?.[0]?.id : undefined;
      if (!firstId) {
        const broad = await tmdbGet<{ results?: Array<{ id?: number }> }>(
          `/search/${tmdbType}?query=${encodeURIComponent(item.title)}&include_adult=false`
        );
        if (!broad.ok && broad.networkError) {
          return { processed: false, status: 'network_retry', notes: broad.reason };
        }
        firstId = broad.ok ? broad.data?.results?.[0]?.id : undefined;
      }
      if (typeof firstId === 'number' && Number.isFinite(firstId)) {
        tmdbId = String(firstId);
      }
    }

    if (!tmdbId) {
      await db.run(
        `INSERT INTO metadata_enrichment_checklist (content_id, tmdb_id, status, checked_at, notes)
         VALUES (?, NULL, 'failed', ?, 'No TMDB match found')
         ON CONFLICT (content_id) DO UPDATE SET status = EXCLUDED.status, checked_at = EXCLUDED.checked_at, notes = EXCLUDED.notes;`,
        [item.id, now]
      );
      lastCheckedAt = now;
      lastTitle = item.title;
      lastStatus = 'failed';
      return { processed: true, contentId: item.id, title: item.title, status: 'failed', notes: 'No TMDB match' };
    }

    const appendFields = isSeries ? 'videos,credits,content_ratings,external_ids' : 'videos,credits,release_dates,external_ids';
    const detailRes = await tmdbGet<any>(`/${tmdbType}/${tmdbId}?append_to_response=${appendFields}`);

    if (!detailRes.ok) {
      if (detailRes.networkError) {
        return { processed: false, status: 'network_retry', notes: detailRes.reason };
      }
      await db.run(
        `INSERT INTO metadata_enrichment_checklist (content_id, tmdb_id, status, checked_at, notes)
         VALUES (?, ?, 'failed', ?, ?)
         ON CONFLICT (content_id) DO UPDATE SET status = EXCLUDED.status, checked_at = EXCLUDED.checked_at, notes = EXCLUDED.notes;`,
        [item.id, tmdbId, now, detailRes.reason]
      );
      lastCheckedAt = now;
      lastTitle = item.title;
      lastStatus = 'failed';
      return { processed: true, contentId: item.id, title: item.title, status: 'failed', notes: detailRes.reason };
    }

    const tmdb = detailRes.data;
    const overview = typeof tmdb.overview === 'string' && tmdb.overview.trim() ? tmdb.overview.trim() : null;
    const tagline = typeof tmdb.tagline === 'string' && tmdb.tagline.trim() ? tmdb.tagline.trim() : null;
    const rating = typeof tmdb.vote_average === 'number' && tmdb.vote_average > 0 ? Number(tmdb.vote_average.toFixed(1)) : null;
    const langCode = String(tmdb.original_language || '').toLowerCase();
    const mappedLang = LANG_CODE_MAP[langCode] || null;

    const crew = Array.isArray(tmdb.credits?.crew) ? tmdb.credits.crew : [];
    const castRaw = Array.isArray(tmdb.credits?.cast) ? tmdb.credits.cast : [];
    const castNames = castRaw.slice(0, 12).map((c: any) => c.name).filter(Boolean);
    const castDetailed = castRaw.slice(0, 12).map((c: any) => ({
      name: String(c.name || ''),
      character: c.character ? String(c.character) : undefined,
      profileUrl: c.profile_path ? `${TMDB_IMG_PROFILE}${c.profile_path}` : undefined,
    })).filter((c: any) => c.name);

    const writers = Array.from(
      new Set<string>(
        crew
          .filter((c: any) => ['Writer', 'Screenplay', 'Story', 'Creator'].includes(c.job))
          .map((c: any) => String(c.name || ''))
          .filter(Boolean)
      )
    ).slice(0, 5);

    const directorName = isSeries
      ? (Array.isArray(tmdb.created_by) && tmdb.created_by.length > 0
          ? tmdb.created_by.map((c: any) => c.name).filter(Boolean).join(', ')
          : crew.find((c: any) => c.job === 'Director')?.name || null)
      : (crew.find((c: any) => c.job === 'Director')?.name || null);

    const yt = Array.isArray(tmdb.videos?.results)
      ? (tmdb.videos.results.find((v: any) => v.site === 'YouTube' && v.type === 'Trailer') ||
         tmdb.videos.results.find((v: any) => v.site === 'YouTube'))
      : null;

    const genreNames: string[] = Array.isArray(tmdb.genres)
      ? tmdb.genres.map((g: any) => String(g.name || '')).filter(Boolean)
      : [];

    const countries: string[] = Array.isArray(tmdb.production_countries) && tmdb.production_countries.length > 0
      ? tmdb.production_countries.map((c: any) => String(c.name || c.iso_3166_1 || '')).filter(Boolean)
      : (Array.isArray(tmdb.origin_country) ? tmdb.origin_country.map(String) : []);

    const studios: string[] = isSeries
      ? (Array.isArray(tmdb.networks) && tmdb.networks.length > 0
          ? tmdb.networks.map((n: any) => String(n.name || '')).filter(Boolean)
          : Array.isArray(tmdb.production_companies)
          ? tmdb.production_companies.map((p: any) => String(p.name || '')).filter(Boolean)
          : [])
      : (Array.isArray(tmdb.production_companies)
          ? tmdb.production_companies.map((p: any) => String(p.name || '')).filter(Boolean)
          : []);

    const certification = isSeries
      ? extractTvCertification(tmdb.content_ratings)
      : extractMovieCertification(tmdb.release_dates);

    const nextPoster = (!item.poster || !String(item.poster).trim()) && tmdb.poster_path
      ? `${TMDB_IMG_POSTER}${tmdb.poster_path}`
      : null;
    const nextBackdrop = (!item.backdrop || !String(item.backdrop).trim()) && tmdb.backdrop_path
      ? `${TMDB_IMG_BACKDROP}${tmdb.backdrop_path}`
      : null;

    let finalDuration: string | null = isSeries ? null : formatRuntime(tmdb.runtime);
    let seasonCount = 0;
    let episodeCount = 0;

    if (isSeries) {
      const validSeasons = Array.isArray(tmdb.seasons)
        ? tmdb.seasons.filter((s: any) => Number(s.season_number) >= 1)
        : [];
      seasonCount = validSeasons.length;
      const maxRealSeason = validSeasons.reduce((m: number, s: any) => Math.max(m, Number(s.season_number) || 0), 0);
      if (maxRealSeason > 0) {
        await db.run(`DELETE FROM seasons WHERE content_id = ? AND season_number > ?;`, [item.id, maxRealSeason]);
      }

      for (const s of validSeasons) {
        const sNum = Number(s.season_number);
        const sRes = await tmdbGet<any>(`/tv/${tmdbId}/season/${sNum}`);
        const seasonEps = sRes.ok && Array.isArray(sRes.data?.episodes) ? sRes.data.episodes : [];
        const sTitle = s.name || (sRes.ok ? sRes.data?.name : null) || `Season ${sNum}`;
        const candSeasonId = `${item.id}-s${sNum}`;

        await db.run(
          `INSERT INTO seasons (id, content_id, season_number, title, created_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (content_id, season_number) DO UPDATE SET title = EXCLUDED.title;`,
          [candSeasonId, item.id, sNum, sTitle, now]
        );
        const { rows: sRows } = await db.query(
          `SELECT id FROM seasons WHERE content_id = ? AND season_number = ? LIMIT 1;`,
          [item.id, sNum]
        );
        const actualSeasonId = (sRows[0] as any)?.id || candSeasonId;

        const maxEp = seasonEps.reduce((m: number, ep: any) => Math.max(m, Number(ep.episode_number) || 0), 0);
        if (maxEp > 0) {
          await db.run(`DELETE FROM episodes WHERE season_id = ? AND episode_number > ?;`, [actualSeasonId, maxEp]);
        }

        for (const ep of seasonEps) {
          const epNum = Number(ep.episode_number);
          if (!Number.isFinite(epNum) || epNum <= 0) continue;
          episodeCount++;
          const epMins =
            typeof ep.runtime === 'number' && ep.runtime > 0
              ? ep.runtime
              : Array.isArray(tmdb.episode_run_time) && tmdb.episode_run_time[0] > 0
              ? Number(tmdb.episode_run_time[0])
              : null;
          const epDurStr = formatRuntime(epMins);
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
      }

      const totalEpResolved = episodeCount > 0 ? episodeCount : Number(tmdb.number_of_episodes) || 0;
      episodeCount = totalEpResolved;
      if (seasonCount > 0) {
        finalDuration = totalEpResolved > 0
          ? `${seasonCount} Season${seasonCount > 1 ? 's' : ''} • ${totalEpResolved} Episodes`
          : `${seasonCount} Season${seasonCount > 1 ? 's' : ''}`;
      }
    }

    const nextCastJson = castNames.length > 0 ? JSON.stringify(castNames) : null;
    const releaseDateStr = String(tmdb.release_date || tmdb.first_air_date || '');
    const releaseYearParsed = releaseDateStr ? parseInt(releaseDateStr.split('-')[0], 10) : 0;
    const validReleaseYear = Number.isFinite(releaseYearParsed) && releaseYearParsed > 1900 ? releaseYearParsed : null;

    await db.run(
      `UPDATE content
       SET tmdb_id = ?,
           description = COALESCE(?, description),
           about = COALESCE(?, about),
           tagline = COALESCE(?, tagline),
           duration = COALESCE(?, duration),
           rating = COALESCE(?, rating),
           director = COALESCE(?, director),
           cast_json = COALESCE(?, cast_json),
           trailer_url = COALESCE(?, trailer_url),
           poster = COALESCE(?, poster),
           backdrop = COALESCE(?, backdrop),
           age_rating = COALESCE(?, age_rating),
           language = COALESCE(?, language),
           release_year = COALESCE(?, release_year),
           updated_at = ?
       WHERE id = ?;`,
      [
        tmdbId,
        overview,
        overview,
        tagline,
        finalDuration,
        rating,
        directorName,
        nextCastJson,
        yt?.key ? `https://www.youtube.com/watch?v=${yt.key}` : null,
        nextPoster,
        nextBackdrop,
        certification,
        mappedLang,
        validReleaseYear,
        now,
        item.id,
      ]
    );

    await syncGenresForTitle(item.id, genreNames);

    const extraJson = JSON.stringify({
      genres: genreNames,
      countries: countries.slice(0, 4),
      studios: studios.slice(0, 5),
      writers,
      castDetailed,
      imdbId: tmdb.external_ids?.imdb_id || tmdb.imdb_id || null,
      releaseDate: releaseDateStr || null,
      runtimeMinutes: isSeries ? (Array.isArray(tmdb.episode_run_time) ? tmdb.episode_run_time[0] || null : null) : (tmdb.runtime || null),
      seasonCount: isSeries ? (seasonCount || tmdb.number_of_seasons || 1) : 0,
      episodeCount: isSeries ? (episodeCount || tmdb.number_of_episodes || 0) : 0,
      status: tmdb.status || null,
      certification: certification || item.age_rating || null,
      originalTitle: tmdb.original_title || tmdb.original_name || null,
      voteCount: typeof tmdb.vote_count === 'number' ? tmdb.vote_count : null,
    });

    await db.run(
      `INSERT INTO metadata_enrichment_checklist (content_id, tmdb_id, status, checked_at, notes, extra_json)
       VALUES (?, ?, 'enriched', ?, 'Enriched via TMDB 24/7 worker', ?)
       ON CONFLICT (content_id) DO UPDATE SET
         tmdb_id = EXCLUDED.tmdb_id,
         status = EXCLUDED.status,
         checked_at = EXCLUDED.checked_at,
         notes = EXCLUDED.notes,
         extra_json = EXCLUDED.extra_json;`,
      [item.id, tmdbId, now, extraJson]
    );

    lastCheckedAt = now;
    lastTitle = item.title;
    lastStatus = 'enriched';
    await bumpConfigRevision().catch(() => {});

    return {
      processed: true,
      contentId: item.id,
      title: item.title,
      status: 'enriched',
      notes: isSeries ? `${seasonCount}S/${episodeCount}E` : (finalDuration || 'metadata'),
    };
  } catch (err: any) {
    return { processed: false, status: 'error', notes: err?.message || String(err) };
  } finally {
    isTickRunning = false;
  }
}

export async function getEnrichmentStatus(): Promise<{
  totalTitles: number;
  checkedCount: number;
  enrichedCount: number;
  failedCount: number;
  remainingCount: number;
  running: boolean;
  lastCheckedAt: string | null;
  lastTitle: string | null;
  lastStatus: string | null;
}> {
  await ensureChecklistTable();
  const db = getAdapter();
  const { rows: totalRows } = await db.query(`SELECT COUNT(*) as cnt FROM content;`);
  const { rows: statRows } = await db.query(`
    SELECT status, COUNT(*) as cnt FROM metadata_enrichment_checklist GROUP BY status;
  `);

  const totalTitles = Number((totalRows[0] as any)?.cnt || 0);
  let enrichedCount = 0;
  let failedCount = 0;
  let checkedCount = 0;

  for (const r of statRows as Array<{ status: string; cnt: string | number }>) {
    const cnt = Number(r.cnt || 0);
    checkedCount += cnt;
    if (r.status === 'enriched') enrichedCount += cnt;
    if (r.status === 'failed') failedCount += cnt;
  }

  return {
    totalTitles,
    checkedCount,
    enrichedCount,
    failedCount,
    remainingCount: Math.max(0, totalTitles - checkedCount),
    running: intervalHandle !== null,
    lastCheckedAt,
    lastTitle,
    lastStatus,
  };
}

export async function resetEnrichmentChecklist(): Promise<void> {
  await ensureChecklistTable();
  const db = getAdapter();
  await db.run(`DELETE FROM metadata_enrichment_checklist;`);
  lastCheckedAt = null;
  lastTitle = null;
  lastStatus = null;
}

export function startMetadataEnricherWorker(): void {
  if (intervalHandle) return;
  console.log('[EnricherWorker] Started 24/7 1-minute TMDB metadata enricher.');
  // Run first check cleanly after boot warmup (15s)
  initialTimerHandle = setTimeout(() => {
    runSingleEnrichmentTick().catch(() => {});
  }, 15_000);
  // Process 1 unchecked title every 60 seconds
  intervalHandle = setInterval(() => {
    runSingleEnrichmentTick().catch(() => {});
  }, 60_000);
}

export function stopMetadataEnricherWorker(): void {
  if (initialTimerHandle) {
    clearTimeout(initialTimerHandle);
    initialTimerHandle = null;
  }
  if (intervalHandle) {
    clearInterval(intervalHandle);
    intervalHandle = null;
  }
}
