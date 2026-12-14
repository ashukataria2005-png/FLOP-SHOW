import {
  BuiltEmbedSource,
  ProviderRemoteConfig,
  StreamMediaRequest,
  StreamSource,
} from '../StreamSource.js';
import { resolveCanonicalIds } from '../idResolver.js';

const DEFAULT_BINGE_BASE_URL = 'https://bingeapi.st';
const DEFAULT_TIMEOUT_MS = 12000;

function normalizeBaseUrl(raw?: string): string {
  const trimmed = (raw || '').trim().replace(/\/+$/, '');
  return /^https?:\/\//i.test(trimmed) ? trimmed : DEFAULT_BINGE_BASE_URL;
}

function collectAllowedHosts(baseUrl: string, configuredHosts?: readonly string[]): string[] {
  const hosts = new Set<string>();
  try {
    hosts.add(new URL(baseUrl).hostname.toLowerCase());
  } catch {
    hosts.add('bingeapi.st');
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
 * BingeAPI StreamSource Adapter (Primary).
 * Accepts numeric TMDB ID or `tt...` IMDb ID and exposes bidirectional `postMessage` playback state.
 * Note: BingeAPI manages failover across its 13 internal servers automatically inside the iframe;
 * app-level failover triggers only on explicit `error` postMessage events or load timeout.
 */
export class BingeApiAdapter implements StreamSource {
  readonly id = 'bingeapi' as const;
  readonly name = 'BingeAPI';
  readonly supportsPostMessage = true;

  canResolve(req: StreamMediaRequest): boolean {
    if (req.mediaType !== 'movie' && req.mediaType !== 'tv') return false;
    const ids = resolveCanonicalIds({
      contentId: req.contentId,
      tmdbId: req.tmdbId,
      imdbId: req.imdbId,
    });
    return ids.isValidTmdb || ids.isValidImdb;
  }

  buildEmbedUrl(req: StreamMediaRequest, config: ProviderRemoteConfig): BuiltEmbedSource {
    const ids = resolveCanonicalIds({
      contentId: req.contentId,
      tmdbId: req.tmdbId,
      imdbId: req.imdbId,
    });
    const resolvedId = ids.tmdbId || ids.imdbId;
    if (!resolvedId) {
      throw new Error('[BingeApiAdapter] Cannot build URL without valid numeric TMDB ID or IMDb ID.');
    }

    const origin = normalizeBaseUrl(config?.baseUrl);
    const cleanId = encodeURIComponent(resolvedId);
    const season = Math.max(1, Math.floor(Number(req.season) || 1));
    const episode = Math.max(1, Math.floor(Number(req.episode) || 1));

    const basePath =
      req.mediaType === 'tv'
        ? `${origin}/embed/tv/${cleanId}/${season}/${episode}`
        : `${origin}/embed/movie/${cleanId}`;

    const qs = new URLSearchParams();
    const defaults: Record<string, string> = {
      theme: 'dark',
      autoplay: '0',
      welcome: '1',
      episodes: '0',
      title: '0',
      ...(config?.defaultParams || {}),
    };

    for (const [key, val] of Object.entries(defaults)) {
      if (val !== undefined && val !== null && String(val).trim() !== '') {
        qs.set(key, String(val));
      }
    }

    if (req.subLang && req.subLang.trim()) {
      qs.set('sub_lang', req.subLang.trim());
    }
    if (req.themeColor && req.themeColor.trim()) {
      qs.set('color', req.themeColor.trim().replace(/^#/, ''));
    }
    if (req.preferredSubServer && req.preferredSubServer.trim()) {
      qs.set('servers', req.preferredSubServer.trim());
    }

    const finalUrl = `${basePath}?${qs.toString()}`;
    if (
      (req.mediaType === 'movie' && finalUrl.includes('/embed/tv/')) ||
      (req.mediaType === 'tv' && finalUrl.includes('/embed/movie/'))
    ) {
      throw new Error(`[BingeApiAdapter] Media type mismatch generated incompatible URL: ${finalUrl}`);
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
