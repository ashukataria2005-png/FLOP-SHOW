import {
  BuiltEmbedSource,
  ProviderRemoteConfig,
  StreamMediaRequest,
  StreamSource,
} from '../StreamSource.js';
import { resolveCanonicalIds } from '../idResolver.js';

const DEFAULT_EMBEDWAVE_BASE_URL = 'https://embedwave.cc';
const DEFAULT_TIMEOUT_MS = 12000;

export const EMBEDWAVE_SUB_SERVERS = ['nxsha', 'cinesrc', 'videasy'] as const;
export type EmbedWaveSubServer = (typeof EMBEDWAVE_SUB_SERVERS)[number];

function normalizeBaseUrl(raw?: string): string {
  const trimmed = (raw || '').trim().replace(/\/+$/, '');
  return /^https?:\/\//i.test(trimmed) ? trimmed : DEFAULT_EMBEDWAVE_BASE_URL;
}

function collectAllowedHosts(baseUrl: string, configuredHosts?: readonly string[]): string[] {
  const hosts = new Set<string>();
  try {
    hosts.add(new URL(baseUrl).hostname.toLowerCase());
  } catch {
    hosts.add('embedwave.cc');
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
 * EmbedWave StreamSource Adapter (Fallback).
 * Strictly requires numeric TMDB ID. Does not support documented postMessage playback events;
 * relies strictly on iframe `onLoad` settlement and load-timeout failure detection.
 */
export class EmbedWaveAdapter implements StreamSource {
  readonly id = 'embedwave' as const;
  readonly name = 'EmbedWave';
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
      throw new Error('[EmbedWaveAdapter] Numeric TMDB ID is required for EmbedWave.');
    }

    const origin = normalizeBaseUrl(config?.baseUrl);
    const cleanId = encodeURIComponent(ids.tmdbId);
    const season = Math.max(1, Math.floor(Number(req.season) || 1));
    const episode = Math.max(1, Math.floor(Number(req.episode) || 1));

    const basePath =
      req.mediaType === 'tv'
        ? `${origin}/embed/tv/${cleanId}/${season}/${episode}`
        : `${origin}/embed/movie/${cleanId}`;

    const qs = new URLSearchParams();
    const defaults: Record<string, string> = {
      nobrand: '1',
      autoplay: '0',
      ...(config?.defaultParams || {}),
    };

    for (const [key, val] of Object.entries(defaults)) {
      if (val !== undefined && val !== null && String(val).trim() !== '') {
        qs.set(key, String(val));
      }
    }

    if (req.preferredSubServer && req.preferredSubServer.trim()) {
      const normalizedServer = req.preferredSubServer.trim().toLowerCase();
      if ((EMBEDWAVE_SUB_SERVERS as readonly string[]).includes(normalizedServer)) {
        qs.set('server', normalizedServer);
      }
    }

    const finalUrl = `${basePath}?${qs.toString()}`;
    if (
      (req.mediaType === 'movie' && finalUrl.includes('/embed/tv/')) ||
      (req.mediaType === 'tv' && finalUrl.includes('/embed/movie/'))
    ) {
      throw new Error(`[EmbedWaveAdapter] Media type mismatch generated incompatible URL: ${finalUrl}`);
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
