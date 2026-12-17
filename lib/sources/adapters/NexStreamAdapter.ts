import {
  BuiltEmbedSource,
  ProviderRemoteConfig,
  StreamMediaRequest,
  StreamSource,
} from '../StreamSource.js';
import { resolveCanonicalIds } from '../idResolver.js';

const DEFAULT_NEXSTREAM_BASE_URL = 'https://api.codespecters.com';
const DEFAULT_TIMEOUT_MS = 12000;

function normalizeBaseUrl(raw?: string): string {
  const trimmed = (raw || '').trim().replace(/\/+$/, '');
  return /^https?:\/\//i.test(trimmed) ? trimmed : DEFAULT_NEXSTREAM_BASE_URL;
}

function collectAllowedHosts(baseUrl: string, configuredHosts?: readonly string[]): string[] {
  const hosts = new Set<string>();
  try {
    hosts.add(new URL(baseUrl).hostname.toLowerCase());
  } catch {
    hosts.add('api.codespecters.com');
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
 * NexStream (Codespecters) StreamSource Adapter.
 * Builds direct /embed/movie/{tmdbId} and /embed/tv/{tmdbId}/{season}/{episode}
 * iframe URLs with apikey and saved watch progress in seconds.
 */
export class NexStreamAdapter implements StreamSource {
  readonly id = 'nexstream' as const;
  readonly name = 'NexStream';
  readonly supportsPostMessage = false;

  canResolve(req: StreamMediaRequest): boolean {
    if (req.mediaType !== 'movie' && req.mediaType !== 'tv') return false;
    const ids = resolveCanonicalIds({
      contentId: req.contentId,
      tmdbId: req.tmdbId,
      imdbId: req.imdbId,
    });
    return ids.isValidTmdb && Boolean(ids.tmdbId);
  }

  buildEmbedUrl(req: StreamMediaRequest, config: ProviderRemoteConfig): BuiltEmbedSource {
    const ids = resolveCanonicalIds({
      contentId: req.contentId,
      tmdbId: req.tmdbId,
      imdbId: req.imdbId,
    });
    if (!ids.isValidTmdb || !ids.tmdbId) {
      throw new Error('[NexStreamAdapter] Cannot build URL without valid numeric TMDB ID.');
    }

    const apiKey = String(config?.apiKey || config?.defaultParams?.apikey || '').trim();
    const origin = normalizeBaseUrl(config?.baseUrl);
    const cleanId = encodeURIComponent(ids.tmdbId);
    const season = Math.max(1, Math.floor(Number(req.season) || 1));
    const episode = Math.max(1, Math.floor(Number(req.episode) || 1));
    const startSeconds =
      typeof req.resumeSeconds === 'number' && Number.isFinite(req.resumeSeconds) && req.resumeSeconds > 0
        ? Math.floor(req.resumeSeconds)
        : 0;

    if (!apiKey) {
      return {
        providerId: this.id,
        providerName: config?.name || this.name,
        url: '',
        allowedHosts: collectAllowedHosts(origin, config?.allowedHosts),
        supportsPostMessage: this.supportsPostMessage,
        timeoutMs: config?.timeoutMs || DEFAULT_TIMEOUT_MS,
      };
    }

    const basePath =
      req.mediaType === 'tv'
        ? `${origin}/embed/tv/${cleanId}/${season}/${episode}`
        : `${origin}/embed/movie/${cleanId}`;

    const progressParam = startSeconds > 0 ? `&progress=${startSeconds}` : '';
    const url = `${basePath}?apikey=${encodeURIComponent(apiKey)}${progressParam}`;

    return {
      providerId: this.id,
      providerName: config?.name || this.name,
      url,
      allowedHosts: collectAllowedHosts(origin, config?.allowedHosts),
      supportsPostMessage: this.supportsPostMessage,
      timeoutMs: config?.timeoutMs || DEFAULT_TIMEOUT_MS,
    };
  }
}
