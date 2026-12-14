import {
  BuiltEmbedSource,
  ProviderRemoteConfig,
  StreamMediaRequest,
  StreamSource,
} from '../StreamSource.js';
import { resolveCanonicalIds } from '../idResolver.js';

const DEFAULT_VIDPRIME_BASE_URL = 'https://vidprime.top';
const DEFAULT_TIMEOUT_MS = 12000;
const DEFAULT_THEME_HEX = 'F5A623';

function normalizeBaseUrl(raw?: string): string {
  const trimmed = (raw || '').trim().replace(/\/+$/, '');
  return /^https?:\/\//i.test(trimmed) ? trimmed : DEFAULT_VIDPRIME_BASE_URL;
}

function collectAllowedHosts(baseUrl: string, configuredHosts?: readonly string[]): string[] {
  const hosts = new Set<string>();
  try {
    hosts.add(new URL(baseUrl).hostname.toLowerCase());
  } catch {
    hosts.add('vidprime.top');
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
 * VidPrime Legacy Rollback Adapter.
 * Preserved behind the `StreamSource` interface so toggling `forceLegacyVidPrime: true`
 * instantaneously rolls playback back to VidPrime via remote config without a code deploy.
 */
export class VidPrimeAdapter implements StreamSource {
  readonly id = 'vidprime' as const;
  readonly name = 'VidPrime (Legacy)';
  readonly supportsPostMessage = false;

  canResolve(req: StreamMediaRequest): boolean {
    if (req.mediaType !== 'movie' && req.mediaType !== 'tv') return false;
    const ids = resolveCanonicalIds({
      contentId: req.contentId,
      tmdbId: req.tmdbId,
      imdbId: req.imdbId,
    });
    return ids.isValidTmdb;
  }

  buildEmbedUrl(req: StreamMediaRequest, config: ProviderRemoteConfig): BuiltEmbedSource {
    const ids = resolveCanonicalIds({
      contentId: req.contentId,
      tmdbId: req.tmdbId,
      imdbId: req.imdbId,
    });
    if (!ids.isValidTmdb || !ids.tmdbId) {
      throw new Error('[VidPrimeAdapter] Numeric TMDB ID is required for VidPrime.');
    }

    const origin = normalizeBaseUrl(config?.baseUrl);
    const cleanId = encodeURIComponent(ids.tmdbId);
    const season = Math.max(1, Math.floor(Number(req.season) || 1));
    const episode = Math.max(1, Math.floor(Number(req.episode) || 1));
    const themeHex = (req.themeColor || DEFAULT_THEME_HEX).replace(/^#/, '');

    const basePath =
      req.mediaType === 'tv'
        ? `${origin}/tv/${cleanId}/${season}/${episode}`
        : `${origin}/movie/${cleanId}`;

    const qs = new URLSearchParams({
      autoplay: '1',
      theme: themeHex,
    });

    if (req.mediaType === 'tv') {
      qs.set('episodes', '1');
      qs.set('autonext', '1');
    }

    if (config?.defaultParams) {
      for (const [key, val] of Object.entries(config.defaultParams)) {
        if (val !== undefined && val !== null && String(val).trim() !== '') {
          qs.set(key, String(val));
        }
      }
    }

    const finalUrl = `${basePath}?${qs.toString()}`;
    if (
      (req.mediaType === 'movie' && finalUrl.includes('/tv/')) ||
      (req.mediaType === 'tv' && finalUrl.includes('/movie/'))
    ) {
      throw new Error(`[VidPrimeAdapter] Media type mismatch generated incompatible URL: ${finalUrl}`);
    }

    return {
      providerId: this.id,
      providerName: config?.name || this.name,
      url: finalUrl,
      allowedHosts: collectAllowedHosts(origin, config?.allowedHosts),
      supportsPostMessage: this.supportsPostMessage,
      timeoutMs: Number(config?.timeoutMs) > 0 ? Number(config.timeoutMs) : DEFAULT_TIMEOUT_MS,
    };
  }
}
