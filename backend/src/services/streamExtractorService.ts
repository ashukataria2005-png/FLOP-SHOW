import { getAdapter } from '../db/adapter.js';
import { config, isCineproConfigured } from '../config/env.js';
import { contentProviderMappingRepository } from '../repositories/contentProviderMappingRepository.js';
import { contentRepository } from '../repositories/contentRepository.js';
import { cineproService } from './cineproService.js';
import {
  resolveMovieBoxStream,
  getLastMovieBoxDiagnostic,
  getDynamicMovieBoxConfig,
  DynamicMovieBoxDomainConfig,
} from './movieBoxService.js';
import { resolveVidlinkApiStream } from './vidlinkApiService.js';
import {
  makeProviders,
  makeStandardFetcher,
  targets,
  ScrapeMedia,
  HlsBasedStream,
} from '@movie-web/providers';

export interface ExtractedAudioTrack {
  index: number;
  label: string;
  language: string;
  name?: string;
  groupId?: string;
  isDefault?: boolean;
  url?: string;
}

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
  format?: 'hls' | 'mp4';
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

export const DEFAULT_EMBED_SERVER_TEMPLATES: EmbedServerTemplate[] = [];

export function normalizeEmbedTemplates(_rawList: any[]): EmbedServerTemplate[] {
  return [];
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
        id: tpl.id || `server${idx + 2}`,
        shortLabel: tpl.shortLabel || `S${idx + 2}`,
        name: tpl.name || `Server ${idx + 2}`,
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
  } catch { }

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
      try { await res.body?.cancel(); } catch { }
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
      try { await reader.cancel(); } catch { }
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
 * in priority order (Server 1 vidsrc.mov first).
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
  mode: 'hls' | 'embed';
  tmdbId: string | null;
  mediaType: 'movie' | 'tv';
  season?: number;
  episode?: number;
  streamUrl?: string;
  rawStreamUrl?: string;
  embedUrl?: string;
  fallbackEmbedUrl?: string;
  format?: 'hls' | 'mp4';
  quality?: string;
  providerName?: string;
  audioTracks?: ExtractedAudioTrack[];
  subtitles?: ExtractedSubtitle[];
  servers: EmbedServerOption[];
  reason?: string;
}

const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const EXTRACTION_TIMEOUT_MS = 25000;

const LANGUAGE_NAME_MAP: Record<string, string> = {
  hi: 'Hindi',
  hin: 'Hindi',
  hindi: 'Hindi',
  en: 'English',
  eng: 'English',
  english: 'English',
  ta: 'Tamil',
  tam: 'Tamil',
  tamil: 'Tamil',
  te: 'Telugu',
  tel: 'Telugu',
  telugu: 'Telugu',
  ml: 'Malayalam',
  mal: 'Malayalam',
  kn: 'Kannada',
  kan: 'Kannada',
  bn: 'Bengali',
  ben: 'Bengali',
  mr: 'Marathi',
  mar: 'Marathi',
  pa: 'Punjabi',
  pan: 'Punjabi',
  gu: 'Gujarati',
  guj: 'Gujarati',
  ur: 'Urdu',
  urd: 'Urdu',
  ja: 'Japanese',
  jpn: 'Japanese',
  japanese: 'Japanese',
  ko: 'Korean',
  kor: 'Korean',
  korean: 'Korean',
  zh: 'Chinese',
  chi: 'Chinese',
  zho: 'Chinese',
  es: 'Spanish',
  spa: 'Spanish',
  fr: 'French',
  fre: 'French',
  fra: 'French',
  de: 'German',
  ger: 'German',
  deu: 'German',
  it: 'Italian',
  ita: 'Italian',
  pt: 'Portuguese',
  por: 'Portuguese',
  ru: 'Russian',
  rus: 'Russian',
  ar: 'Arabic',
  ara: 'Arabic',
  tr: 'Turkish',
  tur: 'Turkish',
  th: 'Thai',
  tha: 'Thai',
  id: 'Indonesian',
  ind: 'Indonesian',
  und: 'Original',
};

export function normalizeLanguageLabel(lang?: string, name?: string): string {
  const cleanName = (name || '').trim();
  const cleanLang = (lang || '').trim().toLowerCase().split(/[-_]/)[0];
  if (cleanLang && LANGUAGE_NAME_MAP[cleanLang]) {
    const mapped = LANGUAGE_NAME_MAP[cleanLang];
    if (cleanName && cleanName.toLowerCase() !== cleanLang && !cleanName.toLowerCase().includes(mapped.toLowerCase())) {
      return `${mapped} (${cleanName})`;
    }
    return mapped;
  }
  if (cleanName) return cleanName;
  if (cleanLang) return cleanLang.toUpperCase();
  return 'Original';
}

function parseHlsAttributeList(rawAttrs: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const rx = /([A-Z0-9-]+)=("([^"]*)"|([^,]*))/g;
  let match: RegExpExecArray | null;
  while ((match = rx.exec(rawAttrs)) !== null) {
    const key = match[1].toUpperCase();
    const val = match[3] !== undefined ? match[3] : (match[4] ?? '');
    attrs[key] = val;
  }
  return attrs;
}

export function parseTracksFromM3u8Manifest(
  manifestText: string,
  baseUrl: string,
  referer?: string,
  origin?: string
): { audioTracks: ExtractedAudioTrack[]; subtitles: ExtractedSubtitle[] } {
  const audioTracks: ExtractedAudioTrack[] = [];
  const subtitles: ExtractedSubtitle[] = [];
  const lines = manifestText.split(/\r?\n/);

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('#EXT-X-MEDIA:')) continue;
    const attrs = parseHlsAttributeList(trimmed.slice('#EXT-X-MEDIA:'.length));
    const mediaType = (attrs['TYPE'] || '').toUpperCase();
    const rawUri = attrs['URI'];
    let proxiedUri: string | undefined;
    if (rawUri) {
      try {
        const resolved = new URL(rawUri, baseUrl).href;
        proxiedUri = isSafeExternalUrl(resolved)
          ? buildHlsProxyUrl(resolved, referer, origin)
          : rawUri;
      } catch {
        proxiedUri = rawUri;
      }
    }

    if (mediaType === 'AUDIO') {
      const lang = (attrs['LANGUAGE'] || '').trim().toLowerCase() || 'und';
      const rawName = attrs['NAME'] || '';
      const label = normalizeLanguageLabel(lang, rawName);
      audioTracks.push({
        index: audioTracks.length,
        label,
        language: lang,
        name: rawName || label,
        groupId: attrs['GROUP-ID'],
        isDefault: attrs['DEFAULT'] === 'YES',
        url: proxiedUri,
      });
    } else if (mediaType === 'SUBTITLES' && proxiedUri) {
      const lang = (attrs['LANGUAGE'] || 'en').trim().toLowerCase();
      const rawName = attrs['NAME'] || '';
      subtitles.push({
        id: `hls-sub-${subtitles.length}`,
        label: normalizeLanguageLabel(lang, rawName),
        language: lang.slice(0, 2) || 'en',
        url: proxiedUri,
        format: proxiedUri.includes('.vtt') ? 'vtt' : 'vtt',
      });
    }
  }

  return { audioTracks, subtitles };
}

/**
 * Wraps a raw upstream .m3u8 or .vtt URL in the FLOPSHOW HLS proxy so
 * required Referer/Origin headers and CORS headers are injected cleanly.
 */
export function buildHlsProxyUrl(
  rawUrl: string,
  referer?: string,
  origin?: string,
  userAgent?: string,
  cookie?: string,
  convertVtt?: boolean
): string {
  const params = new URLSearchParams();
  params.set('url', rawUrl);
  if (referer) params.set('referer', referer);
  if (origin) params.set('origin', origin);
  if (userAgent) params.set('ua', userAgent);
  if (cookie) params.set('cookie', cookie);
  if (convertVtt) params.set('convert', 'vtt');
  return `/api/proxy/hls?${params.toString()}`;
}

/**
 * Detects legacy, broken, Telegram, local download, sample, or third-party non-vidsrc.mov embed URLs
 * that must be bypassed in favor of unified vidsrc.mov TMDB playback.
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

  // 4. Legacy / ad-heavy non-vidsrc.mov embed or filelocker hosts (e.g. voe.sx, vidfast, vidlink, etc.)
  if (lower.includes('vidsrc.mov')) {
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
    'vidsrc.mov',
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
  // ignore it so unified vidsrc.mov playback handles the title.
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
          .catch(() => { });
        return resolvedId;
      }
    } catch {
      // Try next fallback attempt
    }
  }

  return null;
}

/**
 * Helper to fetch M3U8 manifest text, validate #EXTM3U header, and extract multi-audio + subtitle tracks.
 */
async function inspectM3u8Manifest(
  streamUrl: string,
  referer: string,
  origin: string,
  signal: AbortSignal
): Promise<{ valid: boolean; audioTracks: ExtractedAudioTrack[]; subtitles: ExtractedSubtitle[] }> {
  if (!isSafeExternalUrl(streamUrl)) {
    return { valid: false, audioTracks: [], subtitles: [] };
  }
  try {
    const inspectSignal = AbortSignal.any([signal, AbortSignal.timeout(1800)]);
    const res = await fetch(streamUrl, {
      method: 'GET',
      headers: {
        'User-Agent': DEFAULT_USER_AGENT,
        Accept: 'application/vnd.apple.mpegurl, application/x-mpegurl, */*',
        Referer: referer,
        Origin: origin,
      },
      redirect: 'follow',
      signal: inspectSignal,
    });
    if (!res.ok) {
      return { valid: false, audioTracks: [], subtitles: [] };
    }
    const text = await res.text();
    if (!text || !text.trimStart().startsWith('#EXTM3U')) {
      return { valid: false, audioTracks: [], subtitles: [] };
    }
    const parsed = parseTracksFromM3u8Manifest(text, res.url || streamUrl, referer, origin);
    return { valid: true, ...parsed };
  } catch {
    return { valid: false, audioTracks: [], subtitles: [] };
  }
}

/**
 * Resolves title/year/imdbId metadata required by @movie-web/providers scrapers.
 */
async function resolveMediaMetadata(
  idOrTmdbId: string,
  tmdbId: string | null,
  mediaType: 'movie' | 'tv',
  season: number,
  episode: number,
  titleHint?: string,
  yearHint?: number
): Promise<{
  title: string;
  releaseYear: number;
  imdbId?: string;
  seasonTmdbId: string;
  episodeTmdbId: string;
}> {
  let title = (titleHint || '').trim();
  let releaseYear = yearHint || new Date().getFullYear();
  let imdbId: string | undefined;

  try {
    const content = await contentRepository.findByIdOrSlug(idOrTmdbId);
    if (content) {
      title = title || content.title || '';
      if (!yearHint && content.release_year) releaseYear = Number(content.release_year) || releaseYear;
    }
  } catch {
    // Continue to TMDB lookup
  }

  const apiKey = (config.tmdbApiKey || '').trim();
  if (tmdbId && apiKey && (!title || !imdbId)) {
    try {
      const tmdbUrl = `https://api.themoviedb.org/3/${mediaType}/${encodeURIComponent(tmdbId)}?api_key=${encodeURIComponent(apiKey)}&append_to_response=external_ids`;
      const res = await fetch(tmdbUrl, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(2500),
      });
      if (res.ok) {
        const data: any = await res.json();
        title = title || data?.title || data?.name || '';
        const dateStr = data?.release_date || data?.first_air_date || '';
        if (!yearHint && dateStr && /^\d{4}/.test(dateStr)) {
          releaseYear = parseInt(dateStr.slice(0, 4), 10) || releaseYear;
        }
        imdbId = data?.imdb_id || data?.external_ids?.imdb_id || undefined;
      }
    } catch {
      // Non-fatal
    }
  }

  let seasonTmdbId = `${tmdbId || idOrTmdbId}-${season}`;
  let episodeTmdbId = `${tmdbId || idOrTmdbId}-${season}-${episode}`;

  if (tmdbId && mediaType === 'tv' && apiKey) {
    try {
      const seasonUrl = `https://api.themoviedb.org/3/tv/${encodeURIComponent(tmdbId)}/season/${season}?api_key=${encodeURIComponent(apiKey)}`;
      const sRes = await fetch(seasonUrl, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(2000),
      });
      if (sRes.ok) {
        const sData: any = await resJsonSafe(sRes);
        if (sData?.id) seasonTmdbId = String(sData.id);
        const epObj = Array.isArray(sData?.episodes)
          ? sData.episodes.find((e: any) => Number(e.episode_number) === episode)
          : null;
        if (epObj?.id) episodeTmdbId = String(epObj.id);
      }
    } catch {
      // Use synthetic fallback IDs
    }
  }

  return {
    title: title || (tmdbId ? `TMDB ${tmdbId}` : ''),
    releaseYear,
    imdbId,
    seasonTmdbId,
    episodeTmdbId,
  };
}

async function resJsonSafe(res: globalThis.Response): Promise<any> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

/**
 * Provider 0: Open-Source @movie-web/providers Multi-Source HLS Extractor
 */
async function extractFromMovieWebProviders(
  idOrTmdbId: string,
  tmdbId: string,
  mediaType: 'movie' | 'tv',
  season: number,
  episode: number,
  signal: AbortSignal
): Promise<{
  streamUrl: string;
  audioTracks: ExtractedAudioTrack[];
  subtitles: ExtractedSubtitle[];
  referer: string;
  origin: string;
  quality?: string;
  providerName?: string;
} | null> {
  try {
    const meta = await resolveMediaMetadata(idOrTmdbId, tmdbId, mediaType, season, episode);
    if (signal.aborted) return null;

    const abortAwareFetch = (url: string, ops?: any) => {
      const mergedSignal = ops?.signal
        ? AbortSignal.any([signal, ops.signal])
        : signal;
      return fetch(url, {
        method: ops?.method || 'GET',
        body: ops?.body,
        headers: {
          'User-Agent': DEFAULT_USER_AGENT,
          ...(ops?.headers || {}),
        },
        signal: mergedSignal,
      });
    };

    const providers = makeProviders({
      fetcher: makeStandardFetcher(abortAwareFetch as any),
      target: targets.ANY,
      consistentIpForRequests: true,
    });

    const media: ScrapeMedia =
      mediaType === 'tv'
        ? {
          type: 'show',
          title: meta.title,
          releaseYear: meta.releaseYear,
          tmdbId,
          imdbId: meta.imdbId,
          season: { number: season, tmdbId: meta.seasonTmdbId },
          episode: { number: episode, tmdbId: meta.episodeTmdbId },
        }
        : {
          type: 'movie',
          title: meta.title,
          releaseYear: meta.releaseYear,
          tmdbId,
          imdbId: meta.imdbId,
        };

    const output = await providers.runAll({ media });
    if (!output || !output.stream || output.stream.type !== 'hls') {
      return null;
    }

    const hlsStream = output.stream as HlsBasedStream;
    const rawPlaylist = hlsStream.playlist;
    if (!rawPlaylist || !isSafeExternalUrl(rawPlaylist)) return null;

    const headers = hlsStream.preferredHeaders || hlsStream.headers || {};
    const parsedUrl = new URL(rawPlaylist);
    const referer = headers.Referer || headers.referer || `${parsedUrl.origin}/`;
    const origin = headers.Origin || headers.origin || parsedUrl.origin;

    const inspected = await inspectM3u8Manifest(rawPlaylist, referer, origin, signal);
    if (!inspected.valid) return null;

    const captionSubs: ExtractedSubtitle[] = (hlsStream.captions || [])
      .filter(c => c && c.url)
      .map((c, idx) => ({
        id: c.id || `mw-sub-${idx}`,
        label: normalizeLanguageLabel(c.language),
        language: (c.language || 'en').toLowerCase().slice(0, 2),
        url: isSafeExternalUrl(c.url) ? buildHlsProxyUrl(c.url, referer, origin) : c.url,
        format: c.type || 'vtt',
      }));

    const mergedSubs = [...inspected.subtitles, ...captionSubs];

    return {
      streamUrl: rawPlaylist,
      audioTracks: inspected.audioTracks,
      subtitles: mergedSubs,
      referer,
      origin,
      quality: '1080p',
      providerName: `MovieWeb (${output.embedId || output.sourceId})`,
    };
  } catch {
    return null;
  }
}

/**
 * Provider 2: CinePro OMSS Core Extractor (if configured)
 */
async function extractFromCinepro(
  tmdbId: string,
  mediaType: 'movie' | 'tv',
  season: number,
  episode: number
): Promise<{
  streamUrl: string;
  audioTracks: ExtractedAudioTrack[];
  subtitles: ExtractedSubtitle[];
  referer: string;
  origin: string;
  quality?: string;
} | null> {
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
      const audioTracks: ExtractedAudioTrack[] = Array.isArray(source.audioTracks)
        ? source.audioTracks.map((a, idx) => ({
          index: idx,
          label: normalizeLanguageLabel(a.language, a.label),
          language: a.language || 'und',
          name: a.label,
          isDefault: idx === 0,
        }))
        : [];
      return {
        streamUrl: source.streamUrl,
        audioTracks,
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

export async function getPublicStreamDomainConfig(): Promise<DynamicMovieBoxDomainConfig & { templates: EmbedServerTemplate[] }> {
  const [dynConfig, templates] = await Promise.all([
    getDynamicMovieBoxConfig(),
    getConfiguredEmbedTemplates(),
  ]);
  return {
    ...dynConfig,
    templates,
  };
}

function buildStreamProxyOrWorkerUrl(
  rawUrl: string,
  proxyBaseUrl: string,
  referer?: string,
  origin?: string,
  userAgent?: string,
  cookie?: string,
  convertVtt?: boolean
): string {
  const cleanProxy = (proxyBaseUrl || '').trim();
  if (cleanProxy) {
    const encodedUrl = encodeURIComponent(rawUrl);
    const encodedRef = encodeURIComponent(referer || '');
    if (cleanProxy.includes('{url}')) {
      return cleanProxy
        .replace(/\{url\}/gi, encodedUrl)
        .replace(/\{referer\}/gi, encodedRef) + (convertVtt ? '&convert=vtt' : '');
    }
    const base = cleanProxy.replace(/\/+$/, '');
    const sep = base.includes('?') ? '&' : '?';
    const params = new URLSearchParams();
    params.set('url', rawUrl);
    if (referer) params.set('referer', referer);
    if (convertVtt) params.set('convert', 'vtt');
    return `${base}${sep}${params.toString()}`;
  }
  return buildHlsProxyUrl(rawUrl, referer, origin, userAgent, cookie, convertVtt);
}

function buildDirectOrProxyUrl(
  rawUrl: string,
  proxyBaseUrl: string,
  referer?: string,
  origin?: string,
  userAgent?: string,
  cookie?: string,
  convertVtt?: boolean
): string {
  const cleanProxy = (proxyBaseUrl || '').trim();
  if (cleanProxy) {
    return buildStreamProxyOrWorkerUrl(rawUrl, cleanProxy, referer, origin, userAgent, cookie, convertVtt);
  }
  const lowerUrl = rawUrl.toLowerCase();
  const isHakunaDirect =
    lowerUrl.includes('hakunaymatata.com') &&
    !lowerUrl.includes('bcdnxw.hakunaymatata.com');
  const needsCustomProxy =
    Boolean(convertVtt) ||
    lowerUrl.includes('bcdnxw.hakunaymatata.com') ||
    lowerUrl.includes('sbcdn') ||
    (!isHakunaDirect && Boolean(referer || origin || cookie));
  if (needsCustomProxy) {
    return buildHlsProxyUrl(rawUrl, referer, origin, userAgent, cookie, convertVtt);
  }
  return rawUrl;
}

/**
 * Unified Live Stream Resolver:
 * - Resolves movie/episode metadata and races MovieBox-Tui + Ad-Free VidLink JSON H.264 API.
 * - Strictly prioritizes H.264 / HLS streams over HEVC and serves direct CDN URLs cleanly.
 */
export async function resolveHybridStream(params: {
  idOrTmdbId: string;
  mediaType: 'movie' | 'tv';
  season?: number;
  episode?: number;
  titleHint?: string;
  yearHint?: number;
  allowHevc?: boolean;
}): Promise<StreamExtractionResult> {
  const { mediaType, season = 1, episode = 1 } = params;
  const tmdbId = await resolveTmdbIdForStream(params.idOrTmdbId, mediaType);
  const [meta, streamDomainCfg] = await Promise.all([
    resolveMediaMetadata(
      params.idOrTmdbId,
      tmdbId,
      mediaType,
      season,
      episode,
      params.titleHint,
      params.yearHint
    ),
    getPublicStreamDomainConfig().catch(() => ({
      movieboxWebDomains: [] as string[],
      movieboxMobileDomains: [] as string[],
      movieboxStreamReferer: 'https://123movienow.cc/',
      streamProxyUrl: '',
      vidlinkApiDomain: 'https://vidlink.pro',
      templates: DEFAULT_EMBED_SERVER_TEMPLATES,
    })),
  ]);

  if (!tmdbId && !meta.title) {
    return {
      success: false,
      fallback: false,
      mode: 'embed',
      tmdbId: null,
      mediaType,
      season: mediaType === 'tv' ? season : undefined,
      episode: mediaType === 'tv' ? episode : undefined,
      servers: [],
      reason: 'Could not resolve title metadata for live streaming.',
    };
  }

  const controller = new AbortController();
  const timeoutSignal = AbortSignal.timeout(EXTRACTION_TIMEOUT_MS);
  const combinedSignal =
    typeof (AbortSignal as any).any === 'function'
      ? (AbortSignal as any).any([controller.signal, timeoutSignal])
      : controller.signal;
  const timeoutTimer = setTimeout(() => controller.abort(), EXTRACTION_TIMEOUT_MS);

  try {
    let mbDiagnostic = '';

    // 1. Run fast VidLink JSON H.264 API first (~350ms, zero iframes, zero ads).
    // Only fall back to MovieBox-Tui HTTP API (capped at 5.5s) if VidLink returned null or HEVC-only.
    let vlResult: Awaited<ReturnType<typeof resolveVidlinkApiStream>> = null;
    if (tmdbId) {
      try {
        vlResult = await resolveVidlinkApiStream({
          tmdbId,
          mediaType,
          season,
          episode,
          baseUrl: streamDomainCfg.vidlinkApiDomain,
          signal: combinedSignal,
        });
      } catch {
        vlResult = null;
      }
    }

    let mbResult: Awaited<ReturnType<typeof resolveMovieBoxStream>> = null;
    if ((!vlResult || !vlResult.stream?.isH264) && meta.title && !combinedSignal.aborted) {
      try {
        const mbTimeout = AbortSignal.timeout(5500);
        const mbSignal =
          typeof (AbortSignal as any).any === 'function'
            ? (AbortSignal as any).any([combinedSignal, mbTimeout])
            : mbTimeout;
        mbResult = await Promise.race([
          resolveMovieBoxStream({
            title: meta.title,
            releaseYear: meta.releaseYear,
            mediaType,
            season,
            episode,
            signal: mbSignal,
          }),
          new Promise<null>(resolve => setTimeout(() => resolve(null), 5500)),
        ]);
      } catch (err: any) {
        mbDiagnostic = err?.message || String(err);
      }
      if (!mbResult && !mbDiagnostic) {
        mbDiagnostic = getLastMovieBoxDiagnostic() || 'MovieBox returned null';
      }
    }

    interface UnifiedCand {
      url: string;
      rawUrl: string;
      format: 'hls' | 'mp4';
      quality: string;
      isH264: boolean;
      provider: string;
    }

    const unifiedCands: UnifiedCand[] = [];
    const seenUrls = new Set<string>();

    const pushCand = (
      rawUrl: string,
      format: 'hls' | 'mp4',
      quality: string,
      isH264: boolean,
      provider: string,
      headers?: { referer?: string; origin?: string; userAgent?: string; cookie?: string }
    ) => {
      if (!rawUrl || /\s/.test(rawUrl) || /\.html(?:\/|$)/i.test(rawUrl)) return;
      const dedupKey = rawUrl.split('?')[0];
      if (!dedupKey || seenUrls.has(dedupKey)) return;
      seenUrls.add(dedupKey);
      const finalUrl = buildDirectOrProxyUrl(
        rawUrl,
        streamDomainCfg.streamProxyUrl,
        headers?.referer,
        headers?.origin,
        headers?.userAgent,
        headers?.cookie
      );
      unifiedCands.push({ url: finalUrl, rawUrl, format, quality, isH264, provider });
    };

    if (vlResult?.alternatives?.length) {
      const cleanVlBase = (streamDomainCfg.vidlinkApiDomain || 'https://vidlink.pro').replace(/\/+$/, '');
      for (const cand of vlResult.alternatives) {
        const ref =
          cand.headers?.Referer ||
          cand.headers?.referer ||
          (cand.requiresProxy ? `${cleanVlBase}/` : undefined);
        const orig =
          cand.headers?.Origin ||
          cand.headers?.origin ||
          (cand.requiresProxy ? cleanVlBase : undefined);
        pushCand(cand.url, cand.format, cand.quality, cand.isH264, 'MovieBox H.264', {
          referer: ref,
          origin: orig,
        });
      }
    }

    if (mbResult?.alternatives?.length) {
      const hasWorkerProxy = Boolean(streamDomainCfg.streamProxyUrl && streamDomainCfg.streamProxyUrl.trim());
      for (const alt of mbResult.alternatives) {
        if (alt.renderProxyBlocked && !hasWorkerProxy) continue;
        const hevcUrlOrCodec =
          alt.isH264 === false ||
          (alt.codec ? /hevc|265/i.test(alt.codec) : false) ||
          alt.url.toLowerCase().includes('/h265/') ||
          alt.url.toLowerCase().includes('/265/');
        pushCand(
          alt.url,
          alt.format === 'hls' ? 'hls' : 'mp4',
          alt.quality || '1080p',
          alt.format === 'hls' ? true : !hevcUrlOrCodec,
          'MovieBox',
          alt.headers
        );
      }
    }

    // Prioritize browser-universal H.264 / direct CDN streams strictly before Render-proxied or HEVC streams
    unifiedCands.sort((a, b) => {
      if (a.isH264 !== b.isH264) return a.isH264 ? -1 : 1;
      const aDirect = a.url.startsWith('/api/proxy/hls') ? 0 : 1;
      const bDirect = b.url.startsWith('/api/proxy/hls') ? 0 : 1;
      if (aDirect !== bDirect) return bDirect - aDirect;
      if (a.format !== b.format) return a.format === 'hls' ? -1 : 1;
      return 0;
    });

    const playableCands = params.allowHevc
      ? unifiedCands
      : unifiedCands.filter(c => c.isH264 !== false);

    if (playableCands.length > 0) {
      const primary = playableCands[0];
      const subsRaw = [
        ...(vlResult?.subtitles || []).map(sub => ({
          id: sub.id,
          label: sub.label,
          language: sub.language,
          url: buildDirectOrProxyUrl(
            sub.url,
            streamDomainCfg.streamProxyUrl,
            undefined,
            undefined,
            undefined,
            undefined,
            sub.format === 'srt'
          ),
          format: 'vtt',
        })),
        ...(mbResult?.subtitles || []).map(sub => ({
          id: sub.id,
          label: sub.label,
          language: sub.language,
          url: buildDirectOrProxyUrl(
            sub.url,
            streamDomainCfg.streamProxyUrl,
            mbResult?.stream?.headers?.referer,
            mbResult?.stream?.headers?.origin,
            mbResult?.stream?.headers?.userAgent,
            undefined,
            sub.format === 'srt'
          ),
          format: 'vtt',
        })),
      ];

      const dedupSubs = new Map<string, ExtractedSubtitle>();
      for (const s of subsRaw) {
        if (!dedupSubs.has(s.label)) dedupSubs.set(s.label, s);
      }

      const backupServers: EmbedServerOption[] = playableCands.slice(0, 6).map((c, idx) => ({
        id: idx === 0 ? 'direct' : `mb-${idx}`,
        shortLabel: c.quality,
        name: `${c.provider} (${c.quality})`,
        provider: c.provider,
        embedUrl: c.url,
        format: c.format,
        sandbox: false,
      }));

      return {
        success: true,
        fallback: false,
        mode: 'hls',
        tmdbId,
        mediaType,
        season: mediaType === 'tv' ? season : undefined,
        episode: mediaType === 'tv' ? episode : undefined,
        streamUrl: primary.url,
        rawStreamUrl: primary.rawUrl,
        format: primary.format,
        quality: primary.quality || '1080p',
        providerName: primary.provider,
        audioTracks: [],
        subtitles: Array.from(dedupSubs.values()),
        servers: backupServers,
      };
    }

    // 2. Secondary Direct-Stream Fallback (CinePro OMSS only if configured)
    if (tmdbId && !combinedSignal.aborted && isCineproConfigured()) {
      const winner = await Promise.race([
        extractFromCinepro(tmdbId, mediaType, season, episode).then(res => {
          if (!res) return null;
          return { ...res, providerName: 'CinePro HLS', format: 'hls' as const };
        }),
        new Promise<null>(resolve => setTimeout(() => resolve(null), 5000)),
      ]);

      if (winner && winner.streamUrl) {
        const isAlreadyProxied =
          winner.streamUrl.startsWith('/api/proxy/hls') ||
          winner.streamUrl.startsWith('/api/streaming/cinepro/proxy');

        const proxiedStreamUrl = isAlreadyProxied
          ? winner.streamUrl
          : buildHlsProxyUrl(winner.streamUrl, winner.referer, winner.origin);

        return {
          success: true,
          fallback: false,
          mode: 'hls',
          tmdbId,
          mediaType,
          season: mediaType === 'tv' ? season : undefined,
          episode: mediaType === 'tv' ? episode : undefined,
          streamUrl: proxiedStreamUrl,
          rawStreamUrl: winner.streamUrl,
          format: winner.format,
          quality: winner.quality || '1080p',
          providerName: winner.providerName,
          audioTracks: winner.audioTracks || [],
          subtitles: winner.subtitles || [],
          servers: [],
        };
      }
    }

    return {
      success: false,
      fallback: false,
      mode: 'embed',
      tmdbId,
      mediaType,
      season: mediaType === 'tv' ? season : undefined,
      episode: mediaType === 'tv' ? episode : undefined,
      servers: [],
      reason: `No direct stream resolved (${mbDiagnostic || 'MovieBox unavailable'}).`,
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
