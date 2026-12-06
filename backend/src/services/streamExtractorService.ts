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

export interface EmbedServerTemplate {
  id: string;
  shortLabel: string;
  name: string;
  movieTemplate: string;
  tvTemplate: string;
  sandbox: boolean;
  enabled: boolean;
}

export interface EmbedServerOption {
  id: string;
  shortLabel?: string;
  name: string;
  provider: string;
  embedUrl: string;
  sandbox: boolean;
}

export interface ProbeResult {
  id: string;
  url: string;
  healthy: boolean;
  status: number;
  latencyMs: number;
  reason?: string;
}

export const DEFAULT_EMBED_SERVER_TEMPLATES: EmbedServerTemplate[] = [
  {
    id: 'server1',
    shortLabel: 'S1',
    name: 'vidsrc.pm',
    movieTemplate: 'https://vidsrc.pm/embed/movie/{tmdbId}',
    tvTemplate: 'https://vidsrc.pm/embed/tv/{tmdbId}/{season}/{episode}',
    sandbox: true,
    enabled: true,
  },
];

export function normalizeEmbedTemplates(rawList: any[]): EmbedServerTemplate[] {
  if (!Array.isArray(rawList) || rawList.length === 0) {
    return DEFAULT_EMBED_SERVER_TEMPLATES;
  }
  const vidsrcOnly = rawList.filter(item => {
    if (!item || (!item.movieTemplate && !item.tvTemplate)) return false;
    const combined = `${item.name || ''} ${item.movieTemplate || ''} ${item.tvTemplate || ''}`.toLowerCase();
    return combined.includes('vidsrc.pm');
  });
  if (vidsrcOnly.length === 0) {
    return DEFAULT_EMBED_SERVER_TEMPLATES;
  }
  const primary = vidsrcOnly[0];
  return [
    {
      id: 'server1',
      shortLabel: 'S1',
      name: String(primary.name || 'vidsrc.pm').trim() || 'vidsrc.pm',
      movieTemplate: String(primary.movieTemplate || DEFAULT_EMBED_SERVER_TEMPLATES[0].movieTemplate).trim(),
      tvTemplate: String(primary.tvTemplate || DEFAULT_EMBED_SERVER_TEMPLATES[0].tvTemplate).trim(),
      sandbox: true,
      enabled: true,
    },
  ];
}

export async function getConfiguredEmbedTemplates(): Promise<EmbedServerTemplate[]> {
  try {
    const db = getAdapter();
    const { rows } = await db.query(
      `SELECT value FROM app_settings WHERE key = 'embed_server_templates' LIMIT 1;`
    );
    const raw = (rows?.[0] as any)?.value;
    if (raw) {
      const parsed = JSON.parse(raw);
      return normalizeEmbedTemplates(parsed);
    }
  } catch {
    // Table or setting might not exist yet
  }
  return DEFAULT_EMBED_SERVER_TEMPLATES;
}

function interpolateTemplate(tpl: string, tmdbId: string, season = 1, episode = 1): string {
  return tpl
    .replace(/\{tmdbId\}|\$\{tmdbId\}/gi, encodeURIComponent(tmdbId))
    .replace(/\{season\}|\$\{season\}/gi, String(Math.max(1, Number(season) || 1)))
    .replace(/\{episode\}|\$\{episode\}/gi, String(Math.max(1, Number(episode) || 1)));
}

/**
 * Builds Priority 3 fallback embed servers from configured Base URL templates & TMDB ID
 */
export function buildEmbedServers(
  tmdbId: string | null,
  mediaType: 'movie' | 'tv',
  season = 1,
  episode = 1,
  templates: EmbedServerTemplate[] = DEFAULT_EMBED_SERVER_TEMPLATES
): EmbedServerOption[] {
  if (!tmdbId || !/^\d+$/.test(tmdbId.trim())) {
    return [];
  }
  const cleanId = tmdbId.trim();
  const s = Math.max(1, Number(season) || 1);
  const e = Math.max(1, Number(episode) || 1);

  return templates
    .filter(t => t.enabled !== false)
    .map((tpl, idx) => {
      const rawTpl = mediaType === 'tv' ? (tpl.tvTemplate || tpl.movieTemplate) : (tpl.movieTemplate || tpl.tvTemplate);
      return {
        id: tpl.id || `server${idx + 1}`,
        shortLabel: tpl.shortLabel || `S${idx + 1}`,
        name: `Server ${idx + 1}`,
        provider: tpl.name,
        embedUrl: interpolateTemplate(rawTpl, cleanId, s, e),
        sandbox: tpl.sandbox,
      };
    });
}

const PARKED_OR_ERROR_PATTERNS = [
  /this domain is for sale/i,
  /domain is parked/i,
  /buy this domain/i,
  /cf-error-details/i,
  /sorry,\s*you have been blocked/i,
  /error 1020/i,
  /attention required!\s*\|\s*cloudflare/i,
  /<title>\s*404\b/i,
  /page not found/i,
];

/**
 * Probes a single embed URL using HEAD/GET with a 2.5s timeout and non-parked HTML validation.
 */
export async function probeUrlHealth(
  url: string,
  id = 'probe',
  timeoutMs = 2500
): Promise<ProbeResult> {
  const startedAt = Date.now();
  if (!url || !isSafeExternalUrl(url)) {
    return {
      id,
      url,
      healthy: false,
      status: 0,
      latencyMs: Date.now() - startedAt,
      reason: 'Invalid or unsafe URL',
    };
  }

  let parsedOrigin = '';
  try {
    parsedOrigin = new URL(url).origin;
  } catch {}

  const headers: Record<string, string> = {
    'User-Agent': DEFAULT_USER_AGENT,
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    Referer: `${parsedOrigin}/`,
  };

  try {
    // Fast GET probe reading only the first chunk (more reliable than HEAD for embed servers)
    const res = await fetch(url, {
      method: 'GET',
      headers,
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
    });

    const latencyMs = Date.now() - startedAt;

    if (res.status >= 400) {
      try { await res.body?.cancel(); } catch {}
      return {
        id,
        url,
        healthy: false,
        status: res.status,
        latencyMs,
        reason: `HTTP ${res.status}`,
      };
    }

    // Read up to ~8KB to detect parked domains / Cloudflare block pages / empty bodies
    let snippet = '';
    if (res.body) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let total = 0;
      while (total < 8192) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          snippet += decoder.decode(value, { stream: true });
          total += value.byteLength;
        }
      }
      try { await reader.cancel(); } catch {}
    }

    const trimmed = snippet.trim();
    if (!trimmed) {
      return {
        id,
        url,
        healthy: false,
        status: res.status,
        latencyMs,
        reason: 'Empty response body',
      };
    }

    const matchedBlocked = PARKED_OR_ERROR_PATTERNS.find(rx => rx.test(trimmed));
    if (matchedBlocked) {
      return {
        id,
        url,
        healthy: false,
        status: res.status,
        latencyMs,
        reason: 'Blocked or parked page detected',
      };
    }

    return {
      id,
      url,
      healthy: true,
      status: res.status,
      latencyMs,
    };
  } catch (err: any) {
    return {
      id,
      url,
      healthy: false,
      status: 0,
      latencyMs: Date.now() - startedAt,
      reason: err?.name === 'TimeoutError' || err?.name === 'AbortError'
        ? 'Timed out (>2.5s)'
        : (err?.message || 'Connection failed'),
    };
  }
}

/**
 * Concurrently probes candidate embed servers and selects the FIRST healthy server
 * in priority order (Server 1 vidsrc.pm first).
 */
export async function probeEmbedServerChain(
  candidates: Array<{ id: string; url: string }>
): Promise<{
  selectedId: string | null;
  selectedUrl: string | null;
  results: ProbeResult[];
}> {
  if (!Array.isArray(candidates) || candidates.length === 0) {
    return { selectedId: null, selectedUrl: null, results: [] };
  }

  const results = await Promise.all(
    candidates.map(c => probeUrlHealth(c.url, c.id, 2500))
  );

  const firstHealthy = results.find(r => r.healthy);
  return {
    selectedId: firstHealthy ? firstHealthy.id : candidates[0].id,
    selectedUrl: firstHealthy ? firstHealthy.url : candidates[0].url,
    results,
  };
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
 * Detects legacy, broken, Telegram, local download, sample, or third-party non-vidsrc.pm embed URLs
 * that must be bypassed in favor of unified vidsrc.pm TMDB playback.
 */
export function isLegacyOrInvalidPlaybackUrl(rawUrl?: string | null): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();

  // 1. Telegram links (t.me / telegram.me / telegram.org)
  if (lower.includes('t.me/') || lower.includes('telegram.me/') || lower.includes('telegram.org')) {
    return true;
  }

  // 2. Broken local /uploads/ downloads or loopback URLs
  if (
    lower.startsWith('/uploads/') ||
    lower.startsWith('uploads/') ||
    lower.includes('/uploads/videos/') ||
    lower.includes('blob:') ||
    lower.includes('localhost:') ||
    lower.includes('127.0.0.1:')
  ) {
    return true;
  }

  // 3. Demo / sample video hosts
  if (
    lower.includes('commondatastorage.googleapis.com') ||
    lower.includes('test-streams.mux.dev') ||
    lower.includes('vjs.zencdn.net') ||
    lower.includes('filesamples.com') ||
    lower.includes('media.w3.org')
  ) {
    return true;
  }

  // 4. Legacy / ad-heavy non-vidsrc.pm embed or filelocker hosts (e.g. voe.sx, vidfast, vidlink, etc.)
  if (lower.includes('vidsrc.pm')) {
    return false;
  }

  const legacyEmbedHosts = [
    'voe.sx',
    'voe.',
    'streamtape',
    'dood',
    'mixdrop',
    'filemoon',
    'vidfast',
    'vidlink',
    'vidsrc.cc',
    'vidsrc.xyz',
    'vidsrc.me',
    'vidsrc.to',
    'vidsrc.in',
    '2embed',
    'superembed',
    '/embed/',
  ];
  if (legacyEmbedHosts.some(h => lower.includes(h))) {
    return true;
  }

  // If URL does not look like a clean direct playable media stream (.mp4/.m3u8/.webm/.mkv or our HLS proxy),
  // ignore it so unified vidsrc.pm playback handles the title.
  const isDirectStream =
    lower.includes('.m3u8') ||
    lower.includes('.mp4') ||
    lower.includes('.webm') ||
    lower.includes('.mkv') ||
    lower.includes('/api/proxy/hls') ||
    lower.includes('/api/stream/');
  return !isDirectStream;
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

  // Dynamic TMDB search lookup (with fallback without year and multi-search)
  const apiKey = (config.tmdbApiKey || '').trim();
  if (!apiKey) return null;

  const searchType: 'movie' | 'tv' = content.type === 'SERIES' ? 'tv' : 'movie';
  const queryAttempts: Array<{ endpoint: string; useYear: boolean }> = [
    { endpoint: `https://api.themoviedb.org/3/search/${searchType}`, useYear: Boolean(content.release_year) },
    { endpoint: `https://api.themoviedb.org/3/search/${searchType}`, useYear: false },
    { endpoint: `https://api.themoviedb.org/3/search/multi`, useYear: false },
  ];

  for (const attempt of queryAttempts) {
    try {
      const url = new URL(attempt.endpoint);
      url.searchParams.set('api_key', apiKey);
      url.searchParams.set('query', content.title);
      if (attempt.useYear && content.release_year) {
        url.searchParams.set(searchType === 'tv' ? 'first_air_date_year' : 'year', String(content.release_year));
      }

      const res = await fetch(url.toString(), {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(2200),
      });
      if (!res.ok) continue;
      const data: any = await res.json();
      const results = Array.isArray(data?.results) ? data.results : [];
      const first = results.find((r: any) =>
        attempt.endpoint.endsWith('/multi')
          ? (r?.media_type === 'movie' || r?.media_type === 'tv') && r?.id
          : Boolean(r?.id)
      );
      if (first?.id) {
        const resolvedId = String(first.id);
        const mappedType: 'movie' | 'tv' =
          first.media_type === 'tv' || searchType === 'tv' ? 'tv' : 'movie';
        contentProviderMappingRepository
          .setMapping(content.id, resolvedId, mappedType, 'CINEPRO')
          .catch(() => {});
        return resolvedId;
      }
    } catch {
      // Try next fallback attempt
    }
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
  const [tmdbId, templates] = await Promise.all([
    resolveTmdbIdForStream(params.idOrTmdbId, mediaType),
    getConfiguredEmbedTemplates(),
  ]);
  const servers = buildEmbedServers(tmdbId, mediaType, season, episode, templates);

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
