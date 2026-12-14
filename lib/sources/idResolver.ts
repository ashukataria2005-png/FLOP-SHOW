import { StreamMediaRequest } from './StreamSource.js';

export interface LegacyIdInput {
  contentId?: string | null;
  id?: string | null;
  type?: 'movie' | 'series' | 'tv' | string | null;
  tmdbId?: string | number | null;
  tmdb_id?: string | number | null;
  imdbId?: string | null;
  imdb_id?: string | null;
  vidprimeId?: string | number | null;
  videoUrl?: string | null;
  extendedDetails?: {
    imdbId?: string | null;
    tmdbId?: string | number | null;
  } | null;
}

export interface CanonicalMediaIds {
  tmdbId: string | null;
  imdbId: string | null;
  isValidTmdb: boolean;
  isValidImdb: boolean;
}

const NUMERIC_ID_REGEX = /^\d{1,12}$/;
const IMDB_ID_REGEX = /^tt\d{5,12}$/i;
const EMBED_URL_NUMERIC_ID_REGEX = /\/(?:embed\/)?(?:movie|tv|series)\/(\d{1,12})(?:\/|$|\?)/i;
const URL_IMDB_ID_REGEX = /\b(tt\d{5,12})\b/i;

export function extractNumericTmdbId(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;
  if (NUMERIC_ID_REGEX.test(trimmed)) return trimmed;
  const urlMatch = trimmed.match(EMBED_URL_NUMERIC_ID_REGEX);
  if (urlMatch?.[1] && NUMERIC_ID_REGEX.test(urlMatch[1])) {
    return urlMatch[1];
  }
  return null;
}

export function extractImdbId(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;
  if (IMDB_ID_REGEX.test(trimmed)) return trimmed.toLowerCase();
  const match = trimmed.match(URL_IMDB_ID_REGEX);
  if (match?.[1] && IMDB_ID_REGEX.test(match[1])) {
    return match[1].toLowerCase();
  }
  return null;
}

/**
 * Normalizes legacy VidPrime IDs, internal DB/catalog IDs, extendedDetails, and embed URLs
 * into canonical numeric `tmdbId` + optional `imdbId` (`tt...`) before adapter resolution.
 */
export function resolveCanonicalIds(input: LegacyIdInput): CanonicalMediaIds {
  const tmdbCandidates: unknown[] = [
    input.tmdbId,
    input.tmdb_id,
    input.extendedDetails?.tmdbId,
    input.vidprimeId,
    input.videoUrl,
    input.contentId,
    input.id,
  ];

  let tmdbId: string | null = null;
  for (const candidate of tmdbCandidates) {
    const parsed = extractNumericTmdbId(candidate);
    if (parsed) {
      tmdbId = parsed;
      break;
    }
  }

  const imdbCandidates: unknown[] = [
    input.imdbId,
    input.imdb_id,
    input.extendedDetails?.imdbId,
    input.vidprimeId,
    input.videoUrl,
    input.contentId,
    input.id,
  ];

  let imdbId: string | null = null;
  for (const candidate of imdbCandidates) {
    const parsed = extractImdbId(candidate);
    if (parsed) {
      imdbId = parsed;
      break;
    }
  }

  return {
    tmdbId,
    imdbId,
    isValidTmdb: Boolean(tmdbId && NUMERIC_ID_REGEX.test(tmdbId)),
    isValidImdb: Boolean(imdbId && IMDB_ID_REGEX.test(imdbId)),
  };
}

export function toStreamMediaRequest(
  input: LegacyIdInput,
  options?: {
    season?: number;
    episode?: number;
    resumeSeconds?: number;
    subLang?: string;
    themeColor?: string;
    preferredSubServer?: string;
  }
): StreamMediaRequest {
  const canonical = resolveCanonicalIds(input);
  const rawType = String(input.type || '').trim().toLowerCase();
  const mediaType: 'movie' | 'tv' = rawType === 'series' || rawType === 'tv' ? 'tv' : 'movie';

  return {
    contentId: String(input.contentId || input.id || canonical.tmdbId || canonical.imdbId || ''),
    mediaType,
    tmdbId: canonical.tmdbId,
    imdbId: canonical.imdbId,
    season: mediaType === 'tv' ? Math.max(1, Math.floor(Number(options?.season) || 1)) : undefined,
    episode: mediaType === 'tv' ? Math.max(1, Math.floor(Number(options?.episode) || 1)) : undefined,
    resumeSeconds:
      typeof options?.resumeSeconds === 'number' && Number.isFinite(options.resumeSeconds) && options.resumeSeconds > 0
        ? Math.floor(options.resumeSeconds)
        : undefined,
    subLang: options?.subLang,
    themeColor: options?.themeColor,
    preferredSubServer: options?.preferredSubServer,
  };
}
