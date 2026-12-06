/**
 * Utility functions for parsing, validating, classifying, and converting media URLs
 * (YouTube, direct native video/HLS streams, internal proxies, and universal embed URLs)
 */

export interface ParsedYouTube {
  isYouTube: boolean;
  videoId?: string;
  embedUrl?: string;
}

export interface PlayerServerOption {
  id: 'direct' | 'server1' | 'server2';
  label: string;
  provider: string;
  url: string;
  mode: 'native' | 'embed';
  format?: 'hls' | 'mp4' | 'embed' | 'dash';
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

  // Check path without query/hash for direct video extensions (.mp4, .webm, .mkv, .m3u8, etc.)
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

  // Internal HLS proxy & streaming endpoints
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

  // Cloudinary direct video uploads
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
 * - Streamtape, vidfast.pro, vidsrc.pm, vidsrc.mov, vidlink.pro, 2embed, /embed/,
 *   and ALL other HTTP/HTTPS URLs -> Secured Embed Iframe Player (isEmbed = true)
 */
export function parseEmbedUrl(rawUrl: string): ParsedEmbedUrl {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { isEmbed: false, embedUrl: '' };
  }

  const trimmed = rawUrl.trim();

  // 1. Full <iframe> HTML string -> extract src
  const iframeSrc = extractIframeSrc(trimmed);
  if (iframeSrc) {
    return { isEmbed: true, embedUrl: iframeSrc };
  }

  // 2. Streamtape links serve HTML pages even when ending in .mp4
  if (isStreamtapeUrl(trimmed)) {
    let cleanUrl = trimmed;
    if (cleanUrl.includes('/v/')) {
      cleanUrl = cleanUrl.replace('/v/', '/e/');
    }
    return { isEmbed: true, embedUrl: cleanUrl };
  }

  // 3. YouTube is handled by its own dedicated YouTube embed branch
  if (parseYouTubeUrl(trimmed).isYouTube) {
    return { isEmbed: false, embedUrl: trimmed };
  }

  // 4. Native direct video files & internal HLS proxy URLs
  if (isDirectMediaStreamUrl(trimmed)) {
    return { isEmbed: false, embedUrl: trimmed };
  }

  // 5. ALL other HTTP/HTTPS URLs (vidfast.pro, vidlink.pro, vidsrc.pm, vidsrc.mov, 2embed, /embed/, etc.)
  // automatically render inside the Secured Embed Iframe Player
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('//')) {
    const normalized = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
    return { isEmbed: true, embedUrl: normalized };
  }

  // Fallback for known embed keywords without scheme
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
 * Builds Priority 3 fallback embed servers (VidFast & VidSrc) using TMDB ID
 */
export function buildFallbackEmbedServers(
  tmdbId?: string | number | null,
  contentType: 'movie' | 'series' | 'tv' = 'movie',
  season = 1,
  episode = 1
): PlayerServerOption[] {
  const cleanId = tmdbId !== undefined && tmdbId !== null ? String(tmdbId).trim() : '';
  if (!cleanId || !/^\d+$/.test(cleanId)) {
    return [];
  }

  const isSeries = contentType === 'series' || contentType === 'tv';
  const s = Math.max(1, Number(season) || 1);
  const e = Math.max(1, Number(episode) || 1);

  if (isSeries) {
    return [
      {
        id: 'server1',
        label: 'Server 1',
        provider: 'VidFast',
        url: `https://vidfast.pro/tv/${cleanId}/${s}/${e}`,
        mode: 'embed',
        format: 'embed',
      },
      {
        id: 'server2',
        label: 'Server 2',
        provider: 'VidSrc',
        url: `https://vidsrc.pm/embed/tv/${cleanId}/${s}/${e}`,
        mode: 'embed',
        format: 'embed',
      },
    ];
  }

  return [
    {
      id: 'server1',
      label: 'Server 1',
      provider: 'VidFast',
      url: `https://vidfast.pro/movie/${cleanId}`,
      mode: 'embed',
      format: 'embed',
    },
    {
      id: 'server2',
      label: 'Server 2',
      provider: 'VidSrc',
      url: `https://vidsrc.pm/embed/movie/${cleanId}`,
      mode: 'embed',
      format: 'embed',
    },
  ];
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
