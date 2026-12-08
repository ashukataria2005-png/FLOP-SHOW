import { NormalizedSourceItem, SandboxProfile, SourceKind } from '../../lib/sources/providers';

export interface ParsedYouTube {
  isYouTube: boolean;
  videoId?: string;
  embedUrl?: string;
}

export interface PlayerServerOption {
  id: string;
  label: string;
  provider: string;
  quality: string;
  kind: SourceKind;
  url: string;
  headers?: Record<string, string>;
  isFallback?: boolean;
  sandboxProfile?: SandboxProfile;
}

export function sourceItemToServerOption(item: NormalizedSourceItem): PlayerServerOption {
  return {
    id: item.id,
    label: item.label,
    provider: item.provider,
    quality: item.quality,
    kind: item.kind,
    url: item.url,
    ...(item.headers ? { headers: item.headers } : {}),
    ...(item.isFallback ? { isFallback: true } : {}),
    ...(item.sandboxProfile ? { sandboxProfile: item.sandboxProfile } : {}),
  };
}

export const AUDIO_BOOST_STORAGE_KEY = 'flopshow_audio_boost_level';

export function parseYouTubeUrl(rawUrl: string): ParsedYouTube {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { isYouTube: false };
  }

  const trimmed = rawUrl.trim();
  const patterns = [
    /(?:youtube\.com\/(?:watch\?.*v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/,
    /^([a-zA-Z0-9_-]{11})$/,
  ];

  for (const pattern of patterns) {
    const match = trimmed.match(pattern);
    if (match && match[1]) {
      const videoId = match[1];
      return {
        isYouTube: true,
        videoId,
        embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0&modestbranding=1`,
      };
    }
  }

  return { isYouTube: false };
}

export function extractIframeSrc(input: string): string | null {
  if (!input || typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (trimmed.includes('<iframe')) {
    const match = trimmed.match(/<iframe[^>]*\ssrc=["']([^"']+)["']/i);
    if (match && match[1]) return match[1].trim();
    const matchUnquoted = trimmed.match(/<iframe[^>]*\ssrc=([^ >]+)/i);
    if (matchUnquoted && matchUnquoted[1]) return matchUnquoted[1].trim();
  }
  return null;
}

export function isDirectMediaStreamUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.includes('<iframe')) return false;

  let pathname = trimmed;
  try {
    const parsed = new URL(trimmed, 'https://flopshow.local');
    pathname = parsed.pathname || trimmed;
    const proxiedInner = parsed.searchParams.get('url');
    if (proxiedInner && /\.(mp4|webm|mkv|m3u8|mov|ogg|m4v)(\?|$)/i.test(proxiedInner)) {
      return true;
    }
  } catch {
    pathname = trimmed.split('?')[0].split('#')[0];
  }

  const lowerPath = pathname.toLowerCase();
  const lowerFull = trimmed.toLowerCase();

  if (/\.(mp4|webm|mkv|m3u8|mov|ogg|m4v)$/i.test(lowerPath)) {
    return true;
  }

  if (lowerPath.startsWith('/uploads/') || lowerFull.includes('/uploads/videos/')) {
    return true;
  }

  if (lowerFull.includes('res.cloudinary.com') && lowerFull.includes('/video/upload/')) {
    return true;
  }

  return false;
}

export function isHlsStreamUrl(rawUrl: string, mimeType?: string, kind?: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  if (kind === 'hls') return true;
  if (kind === 'mp4' || kind === 'iframe') return false;

  const lower = rawUrl.toLowerCase();
  return (
    lower.includes('.m3u8') ||
    lower.includes('/master.m3u8') ||
    Boolean(mimeType && (mimeType.toLowerCase().includes('mpegurl') || mimeType.toLowerCase().includes('m3u8')))
  );
}

export interface ParsedEmbedUrl {
  isEmbed: boolean;
  embedUrl: string;
}

export function parseEmbedUrl(rawUrl: string, explicitKind?: SourceKind): ParsedEmbedUrl {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { isEmbed: false, embedUrl: '' };
  }

  const trimmed = rawUrl.trim();
  const iframeSrc = extractIframeSrc(trimmed);
  if (iframeSrc) {
    return { isEmbed: true, embedUrl: iframeSrc };
  }

  if (parseYouTubeUrl(trimmed).isYouTube) {
    return { isEmbed: false, embedUrl: trimmed };
  }

  if (explicitKind === 'iframe') {
    return { isEmbed: true, embedUrl: trimmed };
  }
  if (explicitKind === 'hls' || explicitKind === 'mp4') {
    return { isEmbed: false, embedUrl: trimmed };
  }

  if (isDirectMediaStreamUrl(trimmed)) {
    return { isEmbed: false, embedUrl: trimmed };
  }

  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('//')) {
    const normalized = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
    return { isEmbed: true, embedUrl: normalized };
  }

  return { isEmbed: false, embedUrl: trimmed };
}

export function isValidMediaUrl(urlString: string): boolean {
  if (!urlString || typeof urlString !== 'string') return false;
  const trimmed = urlString.trim();
  if (trimmed.includes('<iframe')) {
    const src = extractIframeSrc(trimmed);
    return Boolean(src && (src.startsWith('http://') || src.startsWith('https://')));
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function detectSourceType(urlString: string): 'YOUTUBE' | 'EMBED' | 'DIRECT_URL' {
  if (parseYouTubeUrl(urlString).isYouTube) return 'YOUTUBE';
  if (parseEmbedUrl(urlString).isEmbed) return 'EMBED';
  return 'DIRECT_URL';
}

export function isDirectPlayableStreamUrl(rawUrl?: string | null): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const lower = rawUrl.trim().toLowerCase();
  return (
    lower.includes('.m3u8') ||
    lower.includes('.mp4') ||
    lower.includes('.webm') ||
    lower.includes('.mkv') ||
    lower.includes('/uploads/')
  );
}

export function isLegacyOrInvalidPlaybackUrl(rawUrl?: string | null): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();

  if (
    lower.includes('t.me/') ||
    lower.includes('telegram.me/') ||
    lower.includes('telegram.org') ||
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

  return !isDirectPlayableStreamUrl(trimmed);
}

export function resolveMediaUrl(rawUrl?: string | null, apiBaseUrl?: string): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();

  if (trimmed.includes('<iframe')) {
    const extracted = extractIframeSrc(trimmed);
    if (extracted) return extracted;
  }

  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }

  if (trimmed.startsWith('/uploads/') || trimmed.startsWith('uploads/') || trimmed.startsWith('/api/')) {
    const cleanPath = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
    if (apiBaseUrl && (apiBaseUrl.startsWith('http://') || apiBaseUrl.startsWith('https://'))) {
      try {
        const origin = new URL(apiBaseUrl).origin;
        return `${origin}${cleanPath}`;
      } catch {
        // fall through
      }
    }
    if (typeof window !== 'undefined' && window.location?.origin) {
      return `${window.location.origin}${cleanPath}`;
    }
    return cleanPath;
  }

  return trimmed;
}
