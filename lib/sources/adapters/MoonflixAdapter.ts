import {
  BuiltEmbedSource,
  ProviderRemoteConfig,
  StreamMediaRequest,
  StreamSource,
} from '../StreamSource.js';
import { resolveCanonicalIds } from '../idResolver.js';
import {
  MOONFLIX_PREFERRED_SERVERS,
  MoonflixSubServer,
  moonflixTitleCache,
} from '../moonflixTitleCache.js';

export const MOONFLIX_SUB_SERVERS = MOONFLIX_PREFERRED_SERVERS;
export type { MoonflixSubServer };

const DEFAULT_MOONFLIX_NITNO_URL = 'https://vidout.pages.dev';
const DEFAULT_MOONFLIX_RANGER_URL = 'https://rozgarlelo.modiplay.xyz';
const DEFAULT_MOONFLIX_HEXON_URL = 'https://nxsha.space';
const DEFAULT_MOONFLIX_PLAYER_URL = 'https://player.moonflix.website';
const DEFAULT_TIMEOUT_MS = 10000;

export const MOONFLIX_DEFAULT_ALLOWED_HOSTS = [
  'vidout.pages.dev',
  'player.moonflix.website',
  'peachify.net',
  'rozgarlelo.modiplay.xyz',
  'nxsha.space',
  'gzip.rousav.tech',
  'img.rousav.tech',
  'moon2377-001-site1.itempurl.com',
];

function normalizeBaseUrl(raw?: string): string {
  const trimmed = (raw || '').trim().replace(/\/+$/, '');
  return /^https?:\/\//i.test(trimmed) ? trimmed : DEFAULT_MOONFLIX_NITNO_URL;
}

function collectAllowedHosts(baseUrl: string, configuredHosts?: readonly string[]): string[] {
  const hosts = new Set<string>(MOONFLIX_DEFAULT_ALLOWED_HOSTS);
  try {
    hosts.add(new URL(baseUrl).hostname.toLowerCase());
  } catch {
    // ignore invalid base url
  }
  if (Array.isArray(configuredHosts)) {
    for (const h of configuredHosts) {
      const clean = String(h || '').trim().toLowerCase();
      if (clean) hosts.add(clean);
    }
  }
  return Array.from(hosts);
}

/**
 * Build a verified standalone URL for a given Moonflix sub-server.
 * Excludes Filem (embed.filmu.in -> 301 vidly.pro).
 */
export function buildMoonflixSubServerUrl(params: {
  server?: MoonflixSubServer | string;
  tmdbId: string;
  mediaType: 'movie' | 'tv';
  season?: number;
  episode?: number;
  baseUrlOverride?: string;
}): string {
  const cleanId = encodeURIComponent(String(params.tmdbId || '').trim());
  const season = Math.max(1, Math.floor(Number(params.season) || 1));
  const episode = Math.max(1, Math.floor(Number(params.episode) || 1));
  const sub = String(params.server || 'nitno').trim().toLowerCase();

  if (sub === 'ranger') {
    return params.mediaType === 'tv'
      ? `${DEFAULT_MOONFLIX_RANGER_URL}/embed/tmdb/tv?id=${cleanId}&s=${season}&e=${episode}`
      : `${DEFAULT_MOONFLIX_RANGER_URL}/embed/tmdb/movie?id=${cleanId}`;
  }

  if (sub === 'hexon') {
    return params.mediaType === 'tv'
      ? `${DEFAULT_MOONFLIX_HEXON_URL}/embed/tv/${cleanId}/${season}/${episode}`
      : `${DEFAULT_MOONFLIX_HEXON_URL}/embed/movie/${cleanId}`;
  }

  if (sub === 'player') {
    return params.mediaType === 'tv'
      ? `${DEFAULT_MOONFLIX_PLAYER_URL}/tv/${cleanId}/${season}/${episode}`
      : `${DEFAULT_MOONFLIX_PLAYER_URL}/movie/${cleanId}`;
  }

  // Default & Primary verified ad-free multi-audio server: Nitno (vidout.pages.dev)
  // Uses /cdn-cgi/trace IN -> ['hi', 'en'] auto audio selection + rousav.tech HLS
  const origin =
    params.baseUrlOverride && /^https?:\/\//i.test(params.baseUrlOverride) && !params.baseUrlOverride.includes('embed.filmu.in')
      ? normalizeBaseUrl(params.baseUrlOverride)
      : DEFAULT_MOONFLIX_NITNO_URL;

  if (origin.includes('player.moonflix.website')) {
    return params.mediaType === 'tv'
      ? `${origin}/tv/${cleanId}/${season}/${episode}`
      : `${origin}/movie/${cleanId}`;
  }
  if (origin.includes('rozgarlelo.modiplay.xyz')) {
    return params.mediaType === 'tv'
      ? `${origin}/embed/tmdb/tv?id=${cleanId}&s=${season}&e=${episode}`
      : `${origin}/embed/tmdb/movie?id=${cleanId}`;
  }
  if (origin.includes('nxsha.space')) {
    return params.mediaType === 'tv'
      ? `${origin}/embed/tv/${cleanId}/${season}/${episode}`
      : `${origin}/embed/movie/${cleanId}`;
  }

  return params.mediaType === 'tv'
    ? `${origin}/tv/${cleanId}/S${season}/E${episode}`
    : `${origin}/movie/${cleanId}`;
}

/**
 * Moonflix Primary Hindi StreamSource Adapter.
 * - Strictly requires numeric TMDB ID (`canResolve` returns false without valid numeric tmdbId).
 * - Honors 24h per-TMDB availability cache (skips immediately when confirmed unavailable).
 * - Uses verified ad-free Nitno / Ranger / Hexon server endpoints without Filem.
 */
export class MoonflixAdapter implements StreamSource {
  readonly id = 'moonflix' as const;
  readonly name = 'Moonflix';
  readonly supportsPostMessage = false;

  canResolve(req: StreamMediaRequest): boolean {
    if (req.mediaType !== 'movie' && req.mediaType !== 'tv') return false;
    const ids = resolveCanonicalIds({
      contentId: req.contentId,
      tmdbId: req.tmdbId,
      imdbId: req.imdbId,
    });
    if (!ids.isValidTmdb || !ids.tmdbId) {
      return false;
    }

    return moonflixTitleCache.shouldAttemptPrimary({
      tmdbId: ids.tmdbId,
      mediaType: req.mediaType,
      season: req.season,
      episode: req.episode,
    });
  }

  buildEmbedUrl(req: StreamMediaRequest, config: ProviderRemoteConfig): BuiltEmbedSource {
    const ids = resolveCanonicalIds({
      contentId: req.contentId,
      tmdbId: req.tmdbId,
      imdbId: req.imdbId,
    });
    if (!ids.isValidTmdb || !ids.tmdbId) {
      throw new Error('[MoonflixAdapter] Numeric TMDB ID is required for Moonflix.');
    }

    const origin = normalizeBaseUrl(config?.baseUrl);
    const season = Math.max(1, Math.floor(Number(req.season) || 1));
    const episode = Math.max(1, Math.floor(Number(req.episode) || 1));

    const preferredSub = String(req.preferredSubServer || '').trim().toLowerCase();
    const subServer: MoonflixSubServer =
      preferredSub === 'ranger' || preferredSub === 'hexon' || preferredSub === 'player'
        ? preferredSub
        : 'nitno';

    const finalUrl = buildMoonflixSubServerUrl({
      server: subServer,
      tmdbId: ids.tmdbId,
      mediaType: req.mediaType,
      season,
      episode,
      baseUrlOverride: origin,
    });

    if (
      (req.mediaType === 'movie' && (finalUrl.includes('/tv/') || finalUrl.includes('/embed/tmdb/tv'))) ||
      (req.mediaType === 'tv' && (finalUrl.includes('/movie/') || finalUrl.includes('/embed/tmdb/movie')))
    ) {
      throw new Error(
        `[MoonflixAdapter] Media-type URL mismatch prevented for ${req.mediaType} TMDB#${ids.tmdbId}`
      );
    }

    return {
      providerId: this.id,
      providerName: this.name,
      url: finalUrl,
      allowedHosts: collectAllowedHosts(origin, config?.allowedHosts),
      supportsPostMessage: this.supportsPostMessage,
      timeoutMs: config?.timeoutMs > 0 ? config.timeoutMs : DEFAULT_TIMEOUT_MS,
    };
  }
}
