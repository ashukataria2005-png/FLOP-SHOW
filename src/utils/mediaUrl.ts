/**
 * Utility functions for parsing, validating, classifying, and converting media URLs
 * (YouTube, direct native video/HLS streams, internal proxies, and dynamic auto-embed templates)
 */

export interface ParsedYouTube {
  isYouTube: boolean;
  videoId?: string;
  embedUrl?: string;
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

export interface PlayerServerOption {
  id: string;
  shortLabel?: string;
  label: string;
  provider: string;
  url: string;
  mode: 'native' | 'embed';
  format?: 'hls' | 'mp4' | 'embed' | 'dash';
  sandbox?: boolean;
}

export const EMBED_TEMPLATES_STORAGE_KEY = 'flopshow_embed_server_templates';
export const AUDIO_BOOST_STORAGE_KEY = 'flopshow_audio_boost_level';

export const DEFAULT_EMBED_SERVER_TEMPLATES: EmbedServerTemplate[] = [
  {
    id: 'server2',
    shortLabel: 'S2',
    name: 'Server 2 • VidSrc',
    movieTemplate: 'https://vidsrc.mov/v2/embed/movie/{tmdbId}',
    tvTemplate: 'https://vidsrc.mov/v2/embed/tv/{tmdbId}/{season}/{episode}',
    sandbox: true,
    enabled: true,
  },
  {
    id: 'server3',
    shortLabel: 'S3',
    name: 'Server 3 • VidLink',
    movieTemplate: 'https://vidlink.pro/movie/{tmdbId}?primaryColor=f59e0b&autoplay=true',
    tvTemplate: 'https://vidlink.pro/tv/{tmdbId}/{season}/{episode}?primaryColor=f59e0b&autoplay=true',
    sandbox: false,
    enabled: true,
  },
  {
    id: 'server4',
    shortLabel: 'S4',
    name: 'Server 4 • VidFast',
    movieTemplate: 'https://vidfast.pro/movie/{tmdbId}?autoPlay=true',
    tvTemplate: 'https://vidfast.pro/tv/{tmdbId}/{season}/{episode}?autoPlay=true',
    sandbox: false,
    enabled: true,
  },
];

/**
 * Infers sandbox policy: vidsrc embeds are sandboxed; vidlink/vidfast can opt out
 */
export function inferServerSandboxDefault(urlOrName: string): boolean {
  const lower = (urlOrName || '').toLowerCase();
  if (lower.includes('vidlink.pro') || lower.includes('vidfast.pro')) {
    return false;
  }
  return true;
}

/**
 * Loads saved Embed Server Templates locked exclusively to vidsrc.mov
 */
export function getSavedEmbedTemplates(): EmbedServerTemplate[] {
  if (typeof window === 'undefined') return DEFAULT_EMBED_SERVER_TEMPLATES;
  try {
    const raw = localStorage.getItem(EMBED_TEMPLATES_STORAGE_KEY);
    if (!raw) return DEFAULT_EMBED_SERVER_TEMPLATES;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return normalizeEmbedTemplates(parsed);
    }
  } catch {
    // Fallback to default vidsrc.mov template
  }
  return DEFAULT_EMBED_SERVER_TEMPLATES;
}

export function saveEmbedTemplates(templates: EmbedServerTemplate[]): EmbedServerTemplate[] {
  const normalized = normalizeEmbedTemplates(templates);
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(EMBED_TEMPLATES_STORAGE_KEY, JSON.stringify(normalized));
      window.dispatchEvent(new CustomEvent('flopshow_embed_templates_updated', { detail: normalized }));
    } catch {
      // Ignore storage quota errors
    }
  }
  return normalized;
}

export function normalizeEmbedTemplates(rawList: any[]): EmbedServerTemplate[] {
  if (!Array.isArray(rawList) || rawList.length === 0) {
    return DEFAULT_EMBED_SERVER_TEMPLATES;
  }
  const valid = rawList.filter(item => {
    if (!item || (!item.movieTemplate && !item.tvTemplate)) return false;
    const combined = `${item.movieTemplate || ''} ${item.tvTemplate || ''}`.toLowerCase();
    // Migrate legacy single-server vidsrc.mov placeholder to the 3-server embed fallback list
    if (rawList.length === 1 && combined.includes('vidsrc.mov')) return false;
    return true;
  });

  if (valid.length === 0) {
    return DEFAULT_EMBED_SERVER_TEMPLATES;
  }

  return valid.map((item, idx) => ({
    id: String(item.id || `server${idx + 2}`).trim(),
    shortLabel: String(item.shortLabel || `S${idx + 2}`).trim(),
    name: String(item.name || `Server ${idx + 2}`).trim(),
    movieTemplate: String(item.movieTemplate || item.tvTemplate || '').trim(),
    tvTemplate: String(item.tvTemplate || item.movieTemplate || '').trim(),
    sandbox: typeof item.sandbox === 'boolean' ? item.sandbox : inferServerSandboxDefault(`${item.name || ''} ${item.movieTemplate || ''}`),
    enabled: item.enabled !== false,
  }));
}

/**
 * Interpolates a template string with {tmdbId}, {season}, {episode}
 */
export function interpolateEmbedTemplate(
  template: string,
  tmdbId: string,
  season = 1,
  episode = 1
): string {
  return template
    .replace(/\{tmdbId\}|\$\{tmdbId\}/gi, encodeURIComponent(tmdbId))
    .replace(/\{season\}|\$\{season\}/gi, String(Math.max(1, Number(season) || 1)))
    .replace(/\{episode\}|\$\{episode\}/gi, String(Math.max(1, Number(episode) || 1)));
}

/**
 * Appends autoplay=1 and volume=100 query params cleanly on supported embed URLs
 */
export function withMaxVolumeEmbedParams(rawUrl: string): string {
  if (!rawUrl || typeof rawUrl !== 'string') return rawUrl;
  const trimmed = rawUrl.trim();
  if (!/^https?:\/\//i.test(trimmed)) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (!parsed.searchParams.has('autoplay')) {
      parsed.searchParams.set('autoplay', '1');
    }
    if (!parsed.searchParams.has('volume')) {
      parsed.searchParams.set('volume', '100');
    }
    return parsed.toString();
  } catch {
    const sep = trimmed.includes('?') ? '&' : '?';
    return `${trimmed}${sep}autoplay=1&volume=100`;
  }
}

/**
 * Parses a YouTube URL and extracts video ID + generates standard embed URL
 */
export function parseYouTubeUrl(rawUrl: string): ParsedYouTube {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { isYouTube: false };
  }

  const trimmed = rawUrl.trim();

  const patterns = [
    /(?:youtube\.com\/(?:watch\?.*v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/,
    /^([a-zA-Z0-9_-]{11})$/
  ];

  for (const pattern of patterns) {
    const match = trimmed.match(pattern);
    if (match && match[1]) {
      const videoId = match[1];
      return {
        isYouTube: true,
        videoId,
        embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0&modestbranding=1`
      };
    }
  }

  return { isYouTube: false };
}

/**
 * Extracts src URL from an iframe string if present
 */
export function extractIframeSrc(input: string): string | null {
  if (!input || typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (trimmed.includes('<iframe')) {
    const match = trimmed.match(/<iframe[^>]*\ssrc=["']([^"']+)["']/i);
    if (match && match[1]) {
      return match[1].trim();
    }
    const matchUnquoted = trimmed.match(/<iframe[^>]*\ssrc=([^ >]+)/i);
    if (matchUnquoted && matchUnquoted[1]) {
      return matchUnquoted[1].trim();
    }
  }
  return null;
}

/**
 * Checks whether a URL is a Streamtape HTML player link (even if ending in .mp4)
 */
function isStreamtapeUrl(url: string): boolean {
  const lower = url.toLowerCase();
  return (
    lower.includes('streamtape.com') ||
    lower.includes('streamta.pe') ||
    lower.includes('streamtape.net') ||
    lower.includes('streamtape.to')
  );
}

/**
 * Checks whether a URL points to a native playable video stream (.mp4, .webm, .mkv, .m3u8)
 * or comes from our internal HLS proxy / upload / VCDN streaming endpoints.
 */
export function isDirectMediaStreamUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.includes('<iframe')) return false;
  if (isStreamtapeUrl(trimmed)) return false;

  let pathname = trimmed;
  try {
    const parsed = new URL(trimmed, 'https://flopshow.local');
    pathname = parsed.pathname || trimmed;
  } catch {
    pathname = trimmed.split('?')[0].split('#')[0];
  }

  const lowerPath = pathname.toLowerCase();
  const lowerFull = trimmed.toLowerCase();

  if (/\.(mp4|webm|mkv|m3u8|mpd|mov|ogg|m4v)$/i.test(lowerPath)) {
    return true;
  }

  if (
    lowerFull.includes('/api/proxy/hls') ||
    lowerFull.includes('/api/stream/hls') ||
    lowerFull.includes('/api/streaming/cinepro/proxy') ||
    lowerFull.includes('/v1/proxy') ||
    lowerFull.includes('stream.vcdn.me') ||
    lowerPath.startsWith('/uploads/') ||
    lowerFull.includes('/uploads/videos/')
  ) {
    return true;
  }

  if (lowerFull.includes('res.cloudinary.com') && lowerFull.includes('/video/upload/')) {
    return true;
  }

  return false;
}

/**
 * Checks whether a URL should be played using hls.js / native HLS
 */
export function isHlsStreamUrl(rawUrl: string, mimeType?: string, format?: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const lower = rawUrl.toLowerCase();
  return (
    format === 'hls' ||
    lower.includes('.m3u8') ||
    lower.includes('/api/proxy/hls') ||
    lower.includes('stream.vcdn.me') ||
    lower.includes('/master.m3u8') ||
    Boolean(mimeType && (mimeType.toLowerCase().includes('mpegurl') || mimeType.toLowerCase().includes('m3u8')))
  );
}

export interface ParsedEmbedUrl {
  isEmbed: boolean;
  embedUrl: string;
}

/**
 * Universal media source classifier:
 * - Direct video files (.mp4, .webm, .mkv, .m3u8) and internal HLS proxies -> Native Player (isEmbed = false)
 * - YouTube URLs -> YouTube Player (handled separately via parseYouTubeUrl)
 * - Streamtape, vidsrc.mov, vidsrc.mov, vidsrc.xyz, vidfast.pro, vidlink.pro, 2embed, /embed/,
 *   and ALL other HTTP/HTTPS URLs -> Secured Embed Iframe Player (isEmbed = true)
 */
export function parseEmbedUrl(rawUrl: string): ParsedEmbedUrl {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { isEmbed: false, embedUrl: '' };
  }

  const trimmed = rawUrl.trim();

  const iframeSrc = extractIframeSrc(trimmed);
  if (iframeSrc) {
    return { isEmbed: true, embedUrl: iframeSrc };
  }

  if (isStreamtapeUrl(trimmed)) {
    let cleanUrl = trimmed;
    if (cleanUrl.includes('/v/')) {
      cleanUrl = cleanUrl.replace('/v/', '/e/');
    }
    return { isEmbed: true, embedUrl: cleanUrl };
  }

  if (parseYouTubeUrl(trimmed).isYouTube) {
    return { isEmbed: false, embedUrl: trimmed };
  }

  if (isDirectMediaStreamUrl(trimmed)) {
    return { isEmbed: false, embedUrl: trimmed };
  }

  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('//')) {
    const normalized = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
    return { isEmbed: true, embedUrl: normalized };
  }

  const lower = trimmed.toLowerCase();
  if (
    lower.includes('/e/') ||
    lower.includes('/embed/') ||
    lower.includes('/iframe/') ||
    lower.includes('vidfast') ||
    lower.includes('vidlink') ||
    lower.includes('vidsrc') ||
    lower.includes('2embed')
  ) {
    return { isEmbed: true, embedUrl: trimmed };
  }

  return { isEmbed: false, embedUrl: trimmed };
}

/**
 * Builds ordered fallback embed servers using configured Base URL templates & TMDB ID
 */
export function buildFallbackEmbedServers(
  tmdbId?: string | number | null,
  contentType: 'movie' | 'series' | 'tv' = 'movie',
  season = 1,
  episode = 1,
  templatesOverride?: EmbedServerTemplate[]
): PlayerServerOption[] {
  const cleanId = tmdbId !== undefined && tmdbId !== null ? String(tmdbId).trim() : '';
  if (!cleanId || !/^\d+$/.test(cleanId)) {
    return [];
  }

  const isSeries = contentType === 'series' || contentType === 'tv';
  const s = Math.max(1, Number(season) || 1);
  const e = Math.max(1, Number(episode) || 1);
  const templates = (templatesOverride && templatesOverride.length > 0 ? templatesOverride : getSavedEmbedTemplates())
    .filter(t => t.enabled !== false);

  return templates.map((tpl, idx) => {
    const rawTpl = isSeries ? (tpl.tvTemplate || tpl.movieTemplate) : (tpl.movieTemplate || tpl.tvTemplate);
    const interpolated = interpolateEmbedTemplate(rawTpl, cleanId, s, e);
    return {
      id: tpl.id || `server${idx + 2}`,
      shortLabel: tpl.shortLabel || `S${idx + 2}`,
      label: tpl.name || `Server ${idx + 2}`,
      provider: tpl.name,
      url: interpolated,
      mode: 'embed' as const,
      format: 'embed' as const,
      sandbox: tpl.sandbox,
    };
  });
}

/**
 * Validates whether an input URL is safe and valid (http, https, or iframe string)
 */
export function isValidMediaUrl(urlString: string): boolean {
  if (!urlString || typeof urlString !== 'string') return false;
  const trimmed = urlString.trim();
  if (trimmed.includes('<iframe')) {
    const src = extractIframeSrc(trimmed);
    return !!src && (src.startsWith('http://') || src.startsWith('https://'));
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Detects the source type from URL
 */
export function detectSourceType(urlString: string): 'YOUTUBE' | 'EMBED' | 'DIRECT_URL' {
  const yt = parseYouTubeUrl(urlString);
  if (yt.isYouTube) {
    return 'YOUTUBE';
  }
  const embed = parseEmbedUrl(urlString);
  if (embed.isEmbed) {
    return 'EMBED';
  }
  return 'DIRECT_URL';
}

/**
 * Detects legacy, broken, Telegram, local download, sample, or third-party non-vidsrc.mov URLs
 * that must be bypassed in favor of unified vidsrc.mov TMDB playback.
 */
export function isLegacyOrInvalidPlaybackUrl(rawUrl?: string | null): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();

  if (lower.includes('t.me/') || lower.includes('telegram.me/') || lower.includes('telegram.org')) {
    return true;
  }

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

  if (
    lower.includes('commondatastorage.googleapis.com') ||
    lower.includes('test-streams.mux.dev') ||
    lower.includes('vjs.zencdn.net') ||
    lower.includes('filesamples.com') ||
    lower.includes('media.w3.org')
  ) {
    return true;
  }

  if (
    lower.includes('vidsrc.mov') ||
    lower.includes('vidsrc.mov') ||
    lower.includes('vidlink.pro') ||
    lower.includes('vidfast.pro')
  ) {
    return false;
  }

  const legacyHosts = [
    'voe.sx',
    'voe.',
    'streamtape',
    'dood',
    'mixdrop',
    'filemoon',
    'vidsrc.xyz',
    'vidsrc.me',
    'vidsrc.to',
    'vidsrc.in',
    '2embed',
    'superembed',
    '/embed/',
  ];
  if (legacyHosts.some(h => lower.includes(h))) {
    return true;
  }

  return !isDirectPlayableStreamUrl(trimmed);
}

/**
 * Checks whether a URL is a genuine direct playable video/HLS stream (.mp4, .m3u8, .webm, .mkv, or HLS proxy)
 */
export function isDirectPlayableStreamUrl(rawUrl?: string | null): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const lower = rawUrl.trim().toLowerCase();
  return (
    lower.includes('.m3u8') ||
    lower.includes('.mp4') ||
    lower.includes('.webm') ||
    lower.includes('.mkv') ||
    lower.includes('/api/proxy/hls') ||
    lower.includes('/api/stream/')
  );
}

/**
 * Resolves a media URL to an absolute URL if it is a relative upload/API proxy path.
 */
export function resolveMediaUrl(rawUrl?: string | null, apiBaseUrl?: string): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();

  if (trimmed.includes('<iframe')) {
    const extracted = extractIframeSrc(trimmed);
    if (extracted) {
      return extracted;
    }
  }

  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }

  if (
    trimmed.startsWith('/uploads/') || trimmed.startsWith('uploads/') ||
    trimmed.startsWith('/api/') || trimmed.startsWith('api/') ||
    trimmed.startsWith('/streaming/') || trimmed.startsWith('streaming/') ||
    trimmed.startsWith('/v1/') || trimmed.startsWith('v1/')
  ) {
    const cleanPath = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;

    if (apiBaseUrl && (apiBaseUrl.startsWith('http://') || apiBaseUrl.startsWith('https://'))) {
      try {
        const origin = new URL(apiBaseUrl).origin;
        return `${origin}${cleanPath}`;
      } catch {
        // fall through
      }
    }

    const isRemote = typeof window !== 'undefined' &&
      window.location.hostname !== 'localhost' &&
      window.location.hostname !== '127.0.0.1';

    if (isRemote) {
      return `https://flop-show-4a14.onrender.com${cleanPath}`;
    }

    if (typeof window !== 'undefined' && window.location?.origin) {
      return `${window.location.origin}${cleanPath}`;
    }

    return cleanPath;
  }

  return trimmed;
}
