import { getAdapter } from '../db/adapter.js';
import { config, isCineproConfigured } from '../config/env.js';
import { contentProviderMappingRepository } from '../repositories/contentProviderMappingRepository.js';
import { contentRepository } from '../repositories/contentRepository.js';
import { cineproService } from './cineproService.js';

export interface ExtractedSubtitle {
  id?: string;
  label: string;
  language: string;
  url: string;
  format?: string;
}

export interface EmbedServerOption {
  id: 'server1' | 'server2';
  name: string;
  provider: string;
  embedUrl: string;
}

export interface StreamExtractionResult {
  success: boolean;
  fallback: boolean;
  tmdbId: string | null;
  mediaType: 'movie' | 'tv';
  season?: number;
  episode?: number;
  streamUrl?: string;
  rawStreamUrl?: string;
  format?: 'hls' | 'mp4';
  quality?: string;
  providerName?: string;
  subtitles?: ExtractedSubtitle[];
  servers: EmbedServerOption[];
  reason?: string;
}

const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const EXTRACTION_TIMEOUT_MS = 4000;

/**
 * Builds Priority 3 fallback embed servers from a TMDB ID
 */
export function buildEmbedServers(
  tmdbId: string | null,
  mediaType: 'movie' | 'tv',
  season = 1,
  episode = 1
): EmbedServerOption[] {
  if (!tmdbId || !/^\d+$/.test(tmdbId.trim())) {
    return [];
  }
  const cleanId = tmdbId.trim();
  const s = Math.max(1, Number(season) || 1);
  const e = Math.max(1, Number(episode) || 1);

  if (mediaType === 'tv') {
    return [
      {
        id: 'server1',
        name: 'Server 1',
        provider: 'VidFast',
        embedUrl: `https://vidfast.pro/tv/${cleanId}/${s}/${e}`,
      },
      {
        id: 'server2',
        name: 'Server 2',
        provider: 'VidSrc',
        embedUrl: `https://vidsrc.pm/embed/tv/${cleanId}/${s}/${e}`,
      },
    ];
  }

  return [
    {
      id: 'server1',
      name: 'Server 1',
      provider: 'VidFast',
      embedUrl: `https://vidfast.pro/movie/${cleanId}`,
    },
    {
      id: 'server2',
      name: 'Server 2',
      provider: 'VidSrc',
      embedUrl: `https://vidsrc.pm/embed/movie/${cleanId}`,
    },
  ];
}

/**
 * Wraps a raw upstream .m3u8 or .vtt URL in the FLOPSHOW HLS proxy so
 * required Referer/Origin headers and CORS headers are injected cleanly.
 */
export function buildHlsProxyUrl(rawUrl: string, referer?: string, origin?: string): string {
  const params = new URLSearchParams();
  params.set('url', rawUrl);
  if (referer) params.set('referer', referer);
  if (origin) params.set('origin', origin);
  return `/api/proxy/hls?${params.toString()}`;
}

/**
 * Checks whether an extracted URL is blocked or invalid for SSRF safety.
 */
export function isSafeExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Resolves a numeric TMDB ID from either a raw TMDB ID or a FLOPSHOW contentId/slug.
 * Falls back to TMDB search API by title/year if not yet mapped in DB.
 */
export async function resolveTmdbIdForStream(
  idOrTmdbId: string,
  mediaType: 'movie' | 'tv'
): Promise<string | null> {
  const clean = (idOrTmdbId || '').trim();
  if (!clean) return null;

  // Already a numeric TMDB ID
  if (/^\d{1,12}$/.test(clean)) {
    return clean;
  }

  // Check content_provider_mappings + canonical catalog mappings
  const mapped = await contentProviderMappingRepository.resolveExternalId(clean, mediaType);
  if (mapped && /^\d+$/.test(mapped)) {
    return mapped;
  }

  // Look up content title/year in DB and query TMDB search API
  const content = await contentRepository.findByIdOrSlug(clean);
  if (!content) return null;

  // Check mapping by content.id & title again
  const byTitle = await contentProviderMappingRepository.resolveExternalId(
    content.id,
    content.type === 'SERIES' ? 'tv' : 'movie',
    content.title
  );
  if (byTitle && /^\d+$/.test(byTitle)) {
    return byTitle;
  }

  // Dynamic TMDB search lookup (2s timeout) if API key exists
  const apiKey = (config.tmdbApiKey || '').trim();
  if (!apiKey) return null;

  try {
    const searchType = content.type === 'SERIES' ? 'tv' : 'movie';
    const url = new URL(`https://api.themoviedb.org/3/search/${searchType}`);
    url.searchParams.set('api_key', apiKey);
    url.searchParams.set('query', content.title);
    if (content.release_year) {
      url.searchParams.set(searchType === 'tv' ? 'first_air_date_year' : 'year', String(content.release_year));
    }

    const res = await fetch(url.toString(), {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(1800),
    });
    if (!res.ok) return null;
    const data: any = await res.json();
    const first = Array.isArray(data?.results) && data.results.length > 0 ? data.results[0] : null;
    if (first?.id) {
      const resolvedId = String(first.id);
      // Persist mapping asynchronously for instant subsequent plays
      contentProviderMappingRepository
        .setMapping(content.id, resolvedId, searchType, 'CINEPRO')
        .catch(() => {});
      return resolvedId;
    }
  } catch {
    // Ignore TMDB search timeout/failure
  }

  return null;
}

/**
 * Provider 1: Lightweight VidLink JSON/HLS Extractor
 */
async function extractFromVidLink(
  tmdbId: string,
  mediaType: 'movie' | 'tv',
  season: number,
  episode: number,
  signal: AbortSignal
): Promise<{ streamUrl: string; subtitles: ExtractedSubtitle[]; referer: string; origin: string; quality?: string } | null> {
  const referer = 'https://vidlink.pro/';
  const origin = 'https://vidlink.pro';
  const endpoints =
    mediaType === 'tv'
      ? [
          `https://vidlink.pro/api/b/tv/${tmdbId}/${season}/${episode}`,
          `https://vidlink.pro/api/tv/${tmdbId}/${season}/${episode}`,
        ]
      : [
          `https://vidlink.pro/api/b/movie/${tmdbId}`,
          `https://vidlink.pro/api/movie/${tmdbId}`,
        ];

  for (const endpoint of endpoints) {
    try {
      const res = await fetch(endpoint, {
        headers: {
          'User-Agent': DEFAULT_USER_AGENT,
          Accept: 'application/json, text/plain, */*',
          Referer: referer,
          Origin: origin,
        },
        signal,
      });

      if (!res.ok) continue;
      const text = await res.text();
      if (!text || text.trim().startsWith('<')) continue;

      let json: any = null;
      try {
        json = JSON.parse(text);
      } catch {
        continue;
      }

      const rawPlaylist: string | undefined =
        json?.stream?.playlist ||
        json?.stream?.url ||
        json?.url ||
        json?.source ||
        (Array.isArray(json?.sources) ? json.sources.find((s: any) => s?.url || s?.file)?.url || json.sources[0]?.file : undefined);

      if (rawPlaylist && typeof rawPlaylist === 'string' && rawPlaylist.startsWith('http')) {
        const rawSubs = Array.isArray(json?.stream?.captions)
          ? json.stream.captions
          : Array.isArray(json?.subtitles)
          ? json.subtitles
          : Array.isArray(json?.tracks)
          ? json.tracks
          : [];

        const subtitles: ExtractedSubtitle[] = rawSubs
          .filter((s: any) => s && (s.url || s.file))
          .map((s: any, idx: number) => {
            const subUrl = String(s.url || s.file).trim();
            return {
              id: s.id || `vl-sub-${idx}`,
              label: s.label || s.language || 'English',
              language: String(s.language || s.lang || 'en').toLowerCase().slice(0, 2),
              url: isSafeExternalUrl(subUrl) ? buildHlsProxyUrl(subUrl, referer, origin) : subUrl,
              format: subUrl.includes('.srt') ? 'srt' : 'vtt',
            };
          });

        return {
          streamUrl: rawPlaylist,
          subtitles,
          referer,
          origin,
          quality: json?.stream?.quality || '1080p',
        };
      }
    } catch {
      if (signal.aborted) return null;
    }
  }

  return null;
}

/**
 * Provider 2: Lightweight VidSrc HTML/Iframe HLS Extractor
 */
async function extractFromVidSrc(
  tmdbId: string,
  mediaType: 'movie' | 'tv',
  season: number,
  episode: number,
  signal: AbortSignal
): Promise<{ streamUrl: string; subtitles: ExtractedSubtitle[]; referer: string; origin: string; quality?: string } | null> {
  const hosts = ['https://vidsrc.pm', 'https://vidsrc.xyz'];

  for (const host of hosts) {
    try {
      const embedUrl =
        mediaType === 'tv'
          ? `${host}/embed/tv/${tmdbId}/${season}/${episode}`
          : `${host}/embed/movie/${tmdbId}`;

      const res = await fetch(embedUrl, {
        headers: {
          'User-Agent': DEFAULT_USER_AGENT,
          Referer: `${host}/`,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        },
        signal,
      });
      if (!res.ok) continue;
      const html = await res.text();

      // Direct .m3u8 match inside embed page if available
      const directM3u8 = html.match(/https?:\/\/[^"'\s<>]+\.m3u8[^"'\s<>]*/i);
      if (directM3u8 && isSafeExternalUrl(directM3u8[0])) {
        const subs = extractVttFromHtml(html, host);
        return {
          streamUrl: directM3u8[0],
          subtitles: subs,
          referer: embedUrl,
          origin: host,
          quality: '1080p',
        };
      }

      // Follow inner player iframe src (e.g. cloudnestra / rcp)
      const iframeMatch = html.match(/<iframe[^>]*src=["']([^"']+)["']/i);
      if (iframeMatch && iframeMatch[1]) {
        let rcpUrl = iframeMatch[1].trim();
        if (rcpUrl.startsWith('//')) rcpUrl = `https:${rcpUrl}`;
        else if (rcpUrl.startsWith('/')) rcpUrl = `${host}${rcpUrl}`;

        if (!isSafeExternalUrl(rcpUrl)) continue;
        const rcpOrigin = new URL(rcpUrl).origin;
        const rcpRes = await fetch(rcpUrl, {
          headers: {
            'User-Agent': DEFAULT_USER_AGENT,
            Referer: embedUrl,
          },
          signal,
        });
        if (!rcpRes.ok) continue;
        const rcpHtml = await rcpRes.text();

        const rcpM3u8 = rcpHtml.match(/https?:\/\/[^"'\s<>]+\.m3u8[^"'\s<>]*/i);
        if (rcpM3u8 && isSafeExternalUrl(rcpM3u8[0])) {
          const subs = extractVttFromHtml(rcpHtml, rcpOrigin);
          return {
            streamUrl: rcpM3u8[0],
            subtitles: subs,
            referer: rcpUrl,
            origin: rcpOrigin,
            quality: '1080p',
          };
        }
      }
    } catch {
      if (signal.aborted) return null;
    }
  }

  return null;
}

function extractVttFromHtml(html: string, baseOrigin: string): ExtractedSubtitle[] {
  const matches = html.match(/https?:\/\/[^"'\s<>]+\.vtt[^"'\s<>]*/gi) || [];
  const seen = new Set<string>();
  const subs: ExtractedSubtitle[] = [];

  for (const raw of matches) {
    if (seen.has(raw) || !isSafeExternalUrl(raw)) continue;
    seen.add(raw);
    subs.push({
      id: `vs-sub-${subs.length}`,
      label: subs.length === 0 ? 'English' : `Subtitle ${subs.length + 1}`,
      language: 'en',
      url: buildHlsProxyUrl(raw, `${baseOrigin}/`, baseOrigin),
      format: 'vtt',
    });
  }
  return subs;
}

/**
 * Provider 3: CinePro OMSS Core Extractor (if configured)
 */
async function extractFromCinepro(
  tmdbId: string,
  mediaType: 'movie' | 'tv',
  season: number,
  episode: number
): Promise<{ streamUrl: string; subtitles: ExtractedSubtitle[]; referer: string; origin: string; quality?: string } | null> {
  if (!isCineproConfigured()) return null;

  try {
    const source =
      mediaType === 'tv'
        ? await cineproService.getEpisodeStream(tmdbId, `ep-${tmdbId}-${season}-${episode}`, {
            seasonNumber: season,
            episodeNumber: episode,
          })
        : await cineproService.getMovieStream(tmdbId);

    if (source?.streamUrl && (source.format === 'hls' || source.streamUrl.includes('.m3u8'))) {
      return {
        streamUrl: source.streamUrl,
        subtitles: source.subtitles || [],
        referer: cineproService.getBaseUrl(),
        origin: cineproService.getBaseUrl(),
        quality: source.quality,
      };
    }
  } catch {
    // Ignore CinePro unavailable
  }

  return null;
}

/**
 * Unified Hybrid Stream Resolver:
 * - Resolves raw .m3u8 + .vtt tracks within a strict 4-second timeout.
 * - Proxies extracted .m3u8 through /api/proxy/hls so CORS and Referer never fail.
 * - Gracefully returns Priority 3 fallback servers (VidFast + VidSrc) on timeout or failure.
 */
export async function resolveHybridStream(params: {
  idOrTmdbId: string;
  mediaType: 'movie' | 'tv';
  season?: number;
  episode?: number;
}): Promise<StreamExtractionResult> {
  const { mediaType, season = 1, episode = 1 } = params;
  const tmdbId = await resolveTmdbIdForStream(params.idOrTmdbId, mediaType);
  const servers = buildEmbedServers(tmdbId, mediaType, season, episode);

  if (!tmdbId) {
    return {
      success: false,
      fallback: true,
      tmdbId: null,
      mediaType,
      season: mediaType === 'tv' ? season : undefined,
      episode: mediaType === 'tv' ? episode : undefined,
      servers: [],
      reason: 'TMDB ID could not be resolved for this title.',
    };
  }

  const controller = new AbortController();
  const timeoutTimer = setTimeout(() => controller.abort(), EXTRACTION_TIMEOUT_MS);

  try {
    const extractionPromise = Promise.any([
      extractFromVidLink(tmdbId, mediaType, season, episode, controller.signal).then(res => {
        if (!res) throw new Error('No VidLink stream');
        return { ...res, providerName: 'VidLink HLS' };
      }),
      extractFromVidSrc(tmdbId, mediaType, season, episode, controller.signal).then(res => {
        if (!res) throw new Error('No VidSrc stream');
        return { ...res, providerName: 'VidSrc HLS' };
      }),
      extractFromCinepro(tmdbId, mediaType, season, episode).then(res => {
        if (!res) throw new Error('No CinePro stream');
        return { ...res, providerName: 'CinePro HLS' };
      }),
    ]);

    const timeoutPromise = new Promise<null>(resolve => {
      setTimeout(() => resolve(null), EXTRACTION_TIMEOUT_MS);
    });

    const winner = await Promise.race([
      extractionPromise.catch(() => null),
      timeoutPromise,
    ]);

    if (winner && winner.streamUrl) {
      // Ensure external HLS manifests go through our /api/proxy/hls endpoint
      const isAlreadyProxied =
        winner.streamUrl.startsWith('/api/proxy/hls') ||
        winner.streamUrl.startsWith('/api/streaming/cinepro/proxy');

      const proxiedStreamUrl = isAlreadyProxied
        ? winner.streamUrl
        : buildHlsProxyUrl(winner.streamUrl, winner.referer, winner.origin);

      return {
        success: true,
        fallback: false,
        tmdbId,
        mediaType,
        season: mediaType === 'tv' ? season : undefined,
        episode: mediaType === 'tv' ? episode : undefined,
        streamUrl: proxiedStreamUrl,
        rawStreamUrl: winner.streamUrl,
        format: 'hls',
        quality: winner.quality || '1080p',
        providerName: winner.providerName,
        subtitles: winner.subtitles,
        servers,
      };
    }

    return {
      success: false,
      fallback: true,
      tmdbId,
      mediaType,
      season: mediaType === 'tv' ? season : undefined,
      episode: mediaType === 'tv' ? episode : undefined,
      servers,
      reason: 'Stream extraction timed out or returned no direct HLS stream. Falling back to embed servers.',
    };
  } finally {
    clearTimeout(timeoutTimer);
    controller.abort();
  }
}

/**
 * Helper to look up DB content's price/entitlement info if idOrTmdbId is a FLOPSHOW content ID
 */
export async function findContentForEntitlement(idOrTmdbId: string): Promise<any | null> {
  const clean = (idOrTmdbId || '').trim();
  if (!clean) return null;

  const direct = await contentRepository.findByIdOrSlug(clean);
  if (direct) return direct;

  if (/^\d+$/.test(clean)) {
    const db = getAdapter();
    const { rows } = await db.query(
      `SELECT c.* FROM content c
       JOIN content_provider_mappings cpm ON c.id = cpm.content_id
       WHERE cpm.external_id = ? LIMIT 1`,
      [clean]
    );
    if (rows && rows.length > 0) return rows[0];
  }
  return null;
}
