import { Router, Request, Response } from 'express';
import { requireAuth, AuthenticatedRequest } from '../middlewares/authMiddleware.js';
import { streamAuthorizeRateLimiter } from '../middlewares/rateLimitMiddleware.js';
import { issuePlaybackToken, verifyPlaybackToken } from '../services/playbackAuthService.js';
import { getPublicRemoteStreamConfig } from '../services/sourceEngineService.js';
import {
  MOONFLIX_PREFERRED_SERVERS,
  MoonflixAudioKind,
  moonflixTitleCache,
} from '../../../lib/sources/moonflixTitleCache.js';
import { buildMoonflixSubServerUrl } from '../../../lib/sources/adapters/MoonflixAdapter.js';

export const moonflixProxyRouter = Router();

const MOONFLIX_PRIMARY_STREAM_API = 'https://moon2377-001-site1.itempurl.com/api/stream';
const MOONFLIX_STREAM_REFERER = 'https://embed.filmu.in/';
const MOONFLIX_PLAYER_ORIGIN = 'https://player.moonflix.website';
const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const ALLOWED_MANIFEST_HOST_SUFFIXES = [
  'rousav.tech',
  'moon2377-001-site1.itempurl.com',
  'vidout.pages.dev',
  'rozgarlelo.modiplay.xyz',
  'nxsha.space',
  'player.moonflix.website',
  'peachify.net',
];

function isAllowedUpstreamUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    // Block internal/private hostnames strictly against SSRF
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return ALLOWED_MANIFEST_HOST_SUFFIXES.some(
      (suffix) => host === suffix || host.endsWith(`.${suffix}`)
    );
  } catch {
    return false;
  }
}

function toBase64Url(input: string): string {
  return Buffer.from(input, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function fromBase64Url(input: string): string {
  const clean = String(input || '').trim();
  const padded = clean.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((clean.length + 3) % 4);
  return Buffer.from(padded, 'base64').toString('utf8');
}

function isHindiTag(lang: string, name: string): boolean {
  const l = lang.toLowerCase().trim();
  const n = name.toLowerCase().trim();
  return (
    l === 'hi' ||
    l === 'hin' ||
    l.startsWith('hi-') ||
    /\bhindi\b/.test(n) ||
    n.includes('हिन्दी')
  );
}

interface ParsedM3u8AudioInfo {
  hasHindi: boolean;
  hasOriginal: boolean;
  audioLanguages: string[];
}

export function inspectM3u8AudioTracks(manifestText: string): ParsedM3u8AudioInfo {
  const langs: string[] = [];
  let hasHindi = false;
  let hasAnyAudioOrStream = false;

  for (const rawLine of manifestText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('#EXT-X-STREAM-INF:')) {
      hasAnyAudioOrStream = true;
      continue;
    }

    if (line.startsWith('#EXT-X-MEDIA:') && line.includes('TYPE=AUDIO')) {
      hasAnyAudioOrStream = true;
      const langMatch = line.match(/LANGUAGE="([^"]+)"/i);
      const nameMatch = line.match(/NAME="([^"]+)"/i);
      const lang = (langMatch?.[1] || '').trim();
      const name = (nameMatch?.[1] || '').trim();
      if (lang && !langs.includes(lang.toLowerCase())) {
        langs.push(lang.toLowerCase());
      } else if (name && !langs.includes(name.toLowerCase())) {
        langs.push(name.toLowerCase());
      }
      if (isHindiTag(lang, name)) {
        hasHindi = true;
      }
    }
  }

  return {
    hasHindi,
    hasOriginal: hasAnyAudioOrStream,
    audioLanguages: langs,
  };
}

function resolveUpstreamChildUrl(rawRef: string, parentUrl: URL): string {
  const trimmed = rawRef.trim();
  const resolved = new URL(trimmed, parentUrl);
  // Preserve upstream token query parameters (e.g. img.rousav.tech ?api_key=...) when child URI omitted them
  if (parentUrl.search) {
    const parentParams = new URLSearchParams(parentUrl.search);
    parentParams.forEach((val, key) => {
      if (!resolved.searchParams.has(key)) {
        resolved.searchParams.set(key, val);
      }
    });
  }
  return resolved.toString();
}

function setAttrInExtMedia(line: string, key: string, value: 'YES' | 'NO'): string {
  const re = new RegExp(`(${key}=)(YES|NO|"[^"]*")`, 'i');
  if (re.test(line)) {
    return line.replace(re, `${key}=${value}`);
  }
  return `${line},${key}=${value}`;
}

export function rewriteMoonflixM3u8Manifest(
  manifestText: string,
  upstreamUrl: string,
  options: { preferHindiDefault: boolean }
): string {
  const parentUrl = new URL(upstreamUrl);
  const audioInfo = inspectM3u8AudioTracks(manifestText);
  const flipToHindi = options.preferHindiDefault && audioInfo.hasHindi;

  return manifestText
    .split(/\r?\n/)
    .map((rawLine) => {
      const line = rawLine.trimEnd();
      if (!line) return line;

      if (line.startsWith('#EXT-X-MEDIA:')) {
        let updated = line;

        if (flipToHindi && line.includes('TYPE=AUDIO')) {
          const langMatch = line.match(/LANGUAGE="([^"]+)"/i);
          const nameMatch = line.match(/NAME="([^"]+)"/i);
          const hindiLine = isHindiTag(langMatch?.[1] || '', nameMatch?.[1] || '');
          updated = setAttrInExtMedia(updated, 'DEFAULT', hindiLine ? 'YES' : 'NO');
          if (hindiLine) {
            updated = setAttrInExtMedia(updated, 'AUTOSELECT', 'YES');
          }
        }

        updated = updated.replace(/URI="([^"]+)"/i, (_match, uriVal: string) => {
          try {
            const abs = resolveUpstreamChildUrl(uriVal, parentUrl);
            return `URI="${abs}"`;
          } catch {
            return `URI="${uriVal}"`;
          }
        });

        return updated;
      }

      if (line.startsWith('#')) {
        return line.replace(/URI="([^"]+)"/i, (_match, uriVal: string) => {
          try {
            const abs = resolveUpstreamChildUrl(uriVal, parentUrl);
            return `URI="${abs}"`;
          } catch {
            return `URI="${uriVal}"`;
          }
        });
      }

      try {
        return resolveUpstreamChildUrl(line, parentUrl);
      } catch {
        return line;
      }
    })
    .join('\n');
}

export interface MoonflixServerAvailability {
  id: 'nitno' | 'ranger' | 'hexon';
  url: string;
  ok: boolean;
}

export interface MoonflixResolveResult {
  tmdbId: string;
  mediaType: 'movie' | 'tv';
  season?: number;
  episode?: number;
  available: boolean;
  hasHindi: boolean;
  hasOriginal: boolean;
  audioLanguages: string[];
  selectedAudio: MoonflixAudioKind;
  serverUsed: string;
  hlsUrl: string | null;
  embedUrl: string | null;
  servers: MoonflixServerAvailability[];
  cached: boolean;
  upstreamError: boolean;
}

async function probeServerPage(url: string, timeoutMs = 3500): Promise<boolean> {
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'User-Agent': BROWSER_USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });
    try {
      await res.body?.cancel();
    } catch {
      // ignore cancel errors
    }
    return res.status >= 200 && res.status < 300;
  } catch {
    return false;
  }
}

export async function resolveMoonflixStream(params: {
  tmdbId: string;
  mediaType: 'movie' | 'tv';
  season?: number;
  episode?: number;
  bypassCache?: boolean;
}): Promise<MoonflixResolveResult> {
  const cleanId = String(params.tmdbId || '').trim();
  const s = params.mediaType === 'tv' ? Math.max(1, Math.floor(Number(params.season) || 1)) : undefined;
  const e = params.mediaType === 'tv' ? Math.max(1, Math.floor(Number(params.episode) || 1)) : undefined;

  if (!/^\d+$/.test(cleanId)) {
    return {
      tmdbId: cleanId,
      mediaType: params.mediaType,
      season: s,
      episode: e,
      available: false,
      hasHindi: false,
      hasOriginal: false,
      audioLanguages: [],
      selectedAudio: 'none',
      serverUsed: 'none',
      hlsUrl: null,
      embedUrl: null,
      servers: [],
      cached: false,
      upstreamError: false,
    };
  }

  if (!params.bypassCache) {
    const hit = moonflixTitleCache.get({
      tmdbId: cleanId,
      mediaType: params.mediaType,
      season: s,
      episode: e,
    });
    if (hit) {
      return {
        tmdbId: hit.tmdbId,
        mediaType: hit.mediaType,
        season: hit.season,
        episode: hit.episode,
        available: hit.available,
        hasHindi: hit.hasHindi,
        hasOriginal: hit.hasOriginal,
        audioLanguages: hit.audioLanguages,
        selectedAudio: hit.selectedAudio,
        serverUsed: hit.serverUsed,
        hlsUrl: hit.hlsUrl ?? null,
        embedUrl: hit.embedUrl ?? null,
        servers: [],
        cached: true,
        upstreamError: false,
      };
    }
  }

  const apiUrl = new URL(MOONFLIX_PRIMARY_STREAM_API);
  apiUrl.searchParams.set('tmdb', cleanId);
  apiUrl.searchParams.set('type', params.mediaType);
  if (params.mediaType === 'tv') {
    apiUrl.searchParams.set('s', String(s ?? 1));
    apiUrl.searchParams.set('e', String(e ?? 1));
  }

  let upstreamError = false;
  let apiDefinitiveNotFound = false;
  let extractedHlsUrl: string | null = null;
  let serverUsed = 'nitno';
  let hasHindi = false;
  let hasOriginal = false;
  let audioLanguages: string[] = [];

  try {
    const apiRes = await fetch(apiUrl.toString(), {
      method: 'GET',
      headers: {
        'User-Agent': BROWSER_USER_AGENT,
        Accept: 'application/json',
        Referer: MOONFLIX_STREAM_REFERER,
        Origin: MOONFLIX_PLAYER_ORIGIN,
      },
      signal: AbortSignal.timeout(5500),
    });

    if (apiRes.status === 404) {
      apiDefinitiveNotFound = true;
    } else if (apiRes.status >= 500 || apiRes.status === 429 || apiRes.status === 403) {
      upstreamError = true;
    } else if (apiRes.ok) {
      const json = (await apiRes.json().catch(() => null)) as {
        available?: boolean;
        server?: string;
        sources?: Array<{ url?: string; quality?: string }>;
      } | null;

      if (json && json.available === false) {
        apiDefinitiveNotFound = true;
      } else if (json && Array.isArray(json.sources) && json.sources.length > 0) {
        const candidateUrl = String(json.sources[0]?.url || '').trim();
        if (candidateUrl && isAllowedUpstreamUrl(candidateUrl)) {
          extractedHlsUrl = candidateUrl;
          serverUsed = json.server ? `orion` : 'orion';
          hasOriginal = true;

          // Inspect master m3u8 audio tracks for Hindi availability
          try {
            const m3u8Res = await fetch(candidateUrl, {
              method: 'GET',
              headers: {
                'User-Agent': BROWSER_USER_AGENT,
                Referer: MOONFLIX_STREAM_REFERER,
                Origin: MOONFLIX_PLAYER_ORIGIN,
              },
              signal: AbortSignal.timeout(4500),
            });
            if (m3u8Res.ok) {
              const m3u8Text = await m3u8Res.text();
              const info = inspectM3u8AudioTracks(m3u8Text);
              hasHindi = info.hasHindi;
              hasOriginal = info.hasOriginal || true;
              audioLanguages = info.audioLanguages;
            }
          } catch {
            // Keep candidate HLS stream usable even if master inspection timed out
          }
        }
      } else {
        apiDefinitiveNotFound = true;
      }
    }
  } catch {
    upstreamError = true;
  }

  // Build ordered server URLs: Nitno -> Ranger -> Hexon (excluding Filem)
  const preferredServers: MoonflixServerAvailability[] = MOONFLIX_PREFERRED_SERVERS.filter(
    (srv): srv is 'nitno' | 'ranger' | 'hexon' => srv === 'nitno' || srv === 'ranger' || srv === 'hexon'
  ).map((srv) => ({
    id: srv,
    url: buildMoonflixSubServerUrl({
      server: srv,
      tmdbId: cleanId,
      mediaType: params.mediaType,
      season: s,
      episode: e,
    }),
    ok: Boolean(extractedHlsUrl && srv === 'nitno'),
  }));

  // If direct HLS failed/timed out AND API didn't explicitly return 404 not_found, probe Nitno -> Ranger -> Hexon
  let fallbackEmbedUrl: string | null = preferredServers[0]?.url ?? null;
  if (!extractedHlsUrl && !apiDefinitiveNotFound) {
    const probed = await Promise.all(
      preferredServers.map(async (entry) => ({
        ...entry,
        ok: await probeServerPage(entry.url, 3200),
      }))
    );
    const winning = probed.find((srv) => srv.ok);
    if (winning) {
      fallbackEmbedUrl = winning.url;
      serverUsed = winning.id;
      hasOriginal = true;
      upstreamError = false; // Sub-server verified live
    } else {
      fallbackEmbedUrl = null;
      upstreamError = true;
    }
    preferredServers.splice(0, preferredServers.length, ...probed);
  }

  const available = Boolean(extractedHlsUrl || (!apiDefinitiveNotFound && !upstreamError && fallbackEmbedUrl));
  const selectedAudio: MoonflixAudioKind = available
    ? hasHindi
      ? 'hindi'
      : 'original'
    : 'none';

  // Only persist 24h capability cache when Moonflix gave a definitive non-error result!
  if (!upstreamError) {
    moonflixTitleCache.recordValidResult({
      tmdbId: cleanId,
      mediaType: params.mediaType,
      season: s,
      episode: e,
      available,
      hasHindi,
      hasOriginal,
      audioLanguages,
      selectedAudio,
      serverUsed,
      hlsUrl: extractedHlsUrl,
      embedUrl: fallbackEmbedUrl,
      upstreamError: false,
    });
  }

  return {
    tmdbId: cleanId,
    mediaType: params.mediaType,
    season: s,
    episode: e,
    available,
    hasHindi,
    hasOriginal,
    audioLanguages,
    selectedAudio,
    serverUsed,
    hlsUrl: extractedHlsUrl,
    embedUrl: fallbackEmbedUrl,
    servers: preferredServers,
    cached: false,
    upstreamError,
  };
}

/**
 * POST /api/sources/moonflix/resolve
 * Probes Moonflix upstream stream API + sub-servers, checks Hindi audio availability,
 * caches 24h capability on valid responses, and returns a signed manifest URL for zero-ad HLS playback.
 */
moonflixProxyRouter.post(
  '/resolve',
  requireAuth,
  streamAuthorizeRateLimiter,
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const remoteConfig = await getPublicRemoteStreamConfig();
      if (!remoteConfig.featureFlags.enableHindiPrimaryProvider) {
        res.setHeader('Cache-Control', 'no-store');
        res.json({
          success: true,
          enabled: false,
          skippedByFlag: true,
          available: false,
          hasHindi: false,
          hasOriginal: false,
          audioLanguages: [],
          selectedAudio: 'none',
          serverUsed: 'disabled',
          hlsUrl: null,
          proxiedManifestUrl: null,
          embedUrl: null,
          servers: [],
          cached: false,
          upstreamError: false,
        });
        return;
      }

      const body = (req.body || {}) as {
        contentId?: string;
        tmdbId?: string | number;
        type?: string;
        season?: number;
        episode?: number;
        bypassCache?: boolean;
      };

      const rawTmdb = body.tmdbId !== undefined && body.tmdbId !== null ? String(body.tmdbId).trim() : '';
      if (!/^\d+$/.test(rawTmdb)) {
        res.status(400).json({
          error: {
            code: 'INVALID_TMDB_ID',
            message: 'Moonflix requires a valid numeric TMDB ID.',
          },
        });
        return;
      }

      const mediaType: 'movie' | 'tv' =
        body.type === 'tv' || body.type === 'series' ? 'tv' : 'movie';
      const season = Math.max(1, Math.trunc(Number(body.season) || 1));
      const episode = Math.max(1, Math.trunc(Number(body.episode) || 1));

      // Enforce hard 10s overall cap on primary Hindi resolution
      const timeoutPromise = new Promise<MoonflixResolveResult>((resolve) => {
        setTimeout(() => {
          resolve({
            tmdbId: rawTmdb,
            mediaType,
            season: mediaType === 'tv' ? season : undefined,
            episode: mediaType === 'tv' ? episode : undefined,
            available: false,
            hasHindi: false,
            hasOriginal: false,
            audioLanguages: [],
            selectedAudio: 'none',
            serverUsed: 'timeout',
            hlsUrl: null,
            embedUrl: null,
            servers: [],
            cached: false,
            upstreamError: true,
          });
        }, 10_000);
      });

      const resolved = await Promise.race([
        resolveMoonflixStream({
          tmdbId: rawTmdb,
          mediaType,
          season,
          episode,
          bypassCache: Boolean(body.bypassCache),
        }),
        timeoutPromise,
      ]);

      let proxiedManifestUrl: string | null = null;
      if (resolved.available && resolved.hlsUrl) {
        const playbackAuth = issuePlaybackToken({
          userId: req.user!.id,
          contentId: String(body.contentId || rawTmdb),
          season,
          episode,
          providerId: 'moonflix',
          ttlSeconds: 300,
        });
        proxiedManifestUrl = `/api/sources/moonflix/manifest?u=${encodeURIComponent(
          toBase64Url(resolved.hlsUrl)
        )}&hindi=1&token=${encodeURIComponent(playbackAuth.token)}`;
      }

      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.json({
        success: true,
        enabled: true,
        skippedByFlag: false,
        ...resolved,
        proxiedManifestUrl,
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/sources/moonflix/manifest
 * Signed + SSRF-locked HLS manifest proxy that injects required upstream Referer headers,
 * preserves tokenized query parameters (?api_key=...), and promotes Hindi audio to DEFAULT=YES.
 */
moonflixProxyRouter.options('/manifest', (_req: Request, res: Response) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Range');
  res.status(204).end();
});

moonflixProxyRouter.get('/manifest', async (req: Request, res: Response) => {
  try {
    const token = typeof req.query.token === 'string' ? req.query.token.trim() : '';
    const encodedUrl = typeof req.query.u === 'string' ? req.query.u.trim() : '';
    const preferHindiDefault = req.query.hindi !== '0';

    if (!token || !encodedUrl) {
      res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'Missing token or manifest URL.' } });
      return;
    }

    verifyPlaybackToken(token);

    const targetUrl = fromBase64Url(encodedUrl);
    if (!isAllowedUpstreamUrl(targetUrl)) {
      res.status(403).json({ error: { code: 'FORBIDDEN_HOST', message: 'Upstream host is not allowlisted.' } });
      return;
    }

    const upstreamRes = await fetch(targetUrl, {
      method: 'GET',
      headers: {
        'User-Agent': BROWSER_USER_AGENT,
        Referer: MOONFLIX_STREAM_REFERER,
        Origin: MOONFLIX_PLAYER_ORIGIN,
      },
      signal: AbortSignal.timeout(7000),
    });

    if (!upstreamRes.ok) {
      res.status(502).json({
        error: {
          code: 'UPSTREAM_ERROR',
          message: `Upstream manifest responded HTTP ${upstreamRes.status}.`,
        },
      });
      return;
    }

    const rawManifest = await upstreamRes.text();
    const rewritten = rewriteMoonflixM3u8Manifest(rawManifest, targetUrl, { preferHindiDefault });

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.status(200).send(rewritten);
  } catch (err: any) {
    const status = typeof err?.statusCode === 'number' ? err.statusCode : 500;
    res.status(status).json({
      error: {
        code: status === 401 || status === 403 ? 'UNAUTHORIZED' : 'MANIFEST_PROXY_ERROR',
        message: err?.message || 'Unable to proxy manifest.',
      },
    });
  }
});
