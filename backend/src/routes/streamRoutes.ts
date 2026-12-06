import { Router, Request, Response } from 'express';
import { Readable } from 'node:stream';
import { optionalAuth, AuthenticatedRequest } from '../middlewares/authMiddleware.js';
import { purchaseRepository } from '../repositories/purchaseRepository.js';
import { watchPassService } from '../services/watchPassService.js';
import { subscriptionService } from '../services/subscriptionService.js';
import { monetizationService } from '../services/monetizationService.js';
import {
  resolveHybridStream,
  findContentForEntitlement,
  isSafeExternalUrl,
  buildHlsProxyUrl,
} from '../services/streamExtractorService.js';

export const streamRouter = Router();
export const proxyRouter = Router();

const PROXY_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

async function checkEntitlementIfPaidContent(
  idOrTmdbId: string,
  userId?: string,
  userRole?: string
): Promise<void> {
  const content = await findContentForEntitlement(idOrTmdbId);
  if (!content) return;

  const isAdmin = userRole === 'ADMIN';
  const isFree = Number(content.price) === 0;
  if (isAdmin || isFree) return;

  const isOwned = userId ? await purchaseRepository.isOwned(userId, content.id) : false;
  if (isOwned) return;

  const hasActivePass = userId ? await watchPassService.hasActivePass(userId) : false;
  if (hasActivePass) return;

  const hasActiveSub = userId ? await subscriptionService.hasActiveSubscription(userId) : false;
  if (hasActiveSub) return;

  const monetizationMode = await monetizationService.getMonetizationMode();
  const err = new Error(
    monetizationMode === 'SUBSCRIPTION'
      ? 'Active subscription or Watch Pass required to watch this title.'
      : 'Purchase or Watch Pass required to watch this title.'
  );
  (err as any).statusCode = 403;
  (err as any).code = monetizationMode === 'SUBSCRIPTION' ? 'SUBSCRIPTION_REQUIRED' : 'PURCHASE_REQUIRED';
  throw err;
}

/**
 * GET /api/stream/movie/:tmdbId
 * Extracts raw .m3u8 playlist & .vtt subtitles server-side (4s timeout)
 * and returns Priority 3 embed servers for instant fallback.
 */
streamRouter.get('/movie/:tmdbId', optionalAuth, async (req: AuthenticatedRequest, res: Response, next) => {
  try {
    const rawId = Array.isArray(req.params.tmdbId) ? req.params.tmdbId[0] : req.params.tmdbId;
    const tmdbId = (rawId || '').trim();
    if (!tmdbId) {
      res.status(400).json({ error: { code: 'INVALID_ID', message: 'Movie TMDB ID is required.' } });
      return;
    }

    await checkEntitlementIfPaidContent(tmdbId, req.user?.id, req.user?.role);

    const result = await resolveHybridStream({
      idOrTmdbId: tmdbId,
      mediaType: 'movie',
    });

    res.json(result);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/stream/tv/:tmdbId/:season/:episode
 * Extracts raw .m3u8 playlist & .vtt subtitles for TV episodes (4s timeout)
 * and returns Priority 3 embed servers for instant fallback.
 */
streamRouter.get('/tv/:tmdbId/:season/:episode', optionalAuth, async (req: AuthenticatedRequest, res: Response, next) => {
  try {
    const rawId = Array.isArray(req.params.tmdbId) ? req.params.tmdbId[0] : req.params.tmdbId;
    const rawSeason = Array.isArray(req.params.season) ? req.params.season[0] : req.params.season;
    const rawEpisode = Array.isArray(req.params.episode) ? req.params.episode[0] : req.params.episode;

    const tmdbId = (rawId || '').trim();
    const season = Math.max(1, parseInt(rawSeason || '1', 10) || 1);
    const episode = Math.max(1, parseInt(rawEpisode || '1', 10) || 1);

    if (!tmdbId) {
      res.status(400).json({ error: { code: 'INVALID_ID', message: 'TV TMDB ID is required.' } });
      return;
    }

    await checkEntitlementIfPaidContent(tmdbId, req.user?.id, req.user?.role);

    const result = await resolveHybridStream({
      idOrTmdbId: tmdbId,
      mediaType: 'tv',
      season,
      episode,
    });

    res.json(result);
  } catch (err) {
    next(err);
  }
});

/**
 * OPTIONS /api/proxy/hls
 * CORS preflight for HLS playlist, segment, key, and VTT requests
 */
proxyRouter.options('/hls', (_req: Request, res: Response) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Max-Age', '86400');
  res.sendStatus(204);
});

/**
 * Rewrite an .m3u8 playlist so relative and absolute segment/playlist/key/audio URIs
 * route cleanly through /api/proxy/hls with the proper Referer and Origin headers.
 */
function rewriteHlsManifest(
  manifestText: string,
  baseUrl: string,
  referer?: string,
  origin?: string
): string {
  const lines = manifestText.split(/\r?\n/);

  return lines
    .map(line => {
      const trimmed = line.trim();
      if (!trimmed) return line;

      // Rewrite URI="..." inside #EXT-X-KEY, #EXT-X-MEDIA, #EXT-X-MAP, #EXT-X-I-FRAME-STREAM-INF, etc.
      if (trimmed.startsWith('#')) {
        if (trimmed.includes('URI="')) {
          return line.replace(/URI="([^"]+)"/g, (_match, rawUri: string) => {
            try {
              const resolved = new URL(rawUri, baseUrl).href;
              if (!isSafeExternalUrl(resolved)) return `URI="${rawUri}"`;
              return `URI="${buildHlsProxyUrl(resolved, referer, origin)}"`;
            } catch {
              return `URI="${rawUri}"`;
            }
          });
        }
        return line;
      }

      // Already proxied
      if (trimmed.startsWith('/api/proxy/hls')) {
        return trimmed;
      }

      // Segment or variant playlist URL line
      try {
        const resolved = new URL(trimmed, baseUrl).href;
        if (!isSafeExternalUrl(resolved)) return line;
        return buildHlsProxyUrl(resolved, referer, origin);
      } catch {
        return line;
      }
    })
    .join('\n');
}

/**
 * GET /api/proxy/hls?url=...
 * Injects required Referer and Origin headers, sets permissive CORS headers,
 * supports byte-range requests, and rewrites relative .m3u8 segment paths.
 */
proxyRouter.get('/hls', async (req: Request, res: Response, next) => {
  try {
    const rawTargetUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawTargetUrl) {
      res.status(400).json({ error: { code: 'MISSING_URL', message: 'Query parameter "url" is required.' } });
      return;
    }

    if (!isSafeExternalUrl(rawTargetUrl)) {
      res.status(400).json({ error: { code: 'INVALID_URL', message: 'Invalid or disallowed target URL.' } });
      return;
    }

    const parsedTarget = new URL(rawTargetUrl);
    const customReferer = typeof req.query.referer === 'string' && req.query.referer.trim()
      ? req.query.referer.trim()
      : `${parsedTarget.origin}/`;
    const customOrigin = typeof req.query.origin === 'string' && req.query.origin.trim()
      ? req.query.origin.trim()
      : parsedTarget.origin;

    // Set permissive CORS headers for HLS.js and HTML5 <video>/<track>
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', '*');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Content-Type, Accept-Ranges');

    const upstreamHeaders: Record<string, string> = {
      'User-Agent': PROXY_USER_AGENT,
      Accept: '*/*',
      Referer: customReferer,
      Origin: customOrigin,
    };

    if (req.headers.range) {
      upstreamHeaders['Range'] = String(req.headers.range);
    }

    let upstreamRes: globalThis.Response;
    try {
      upstreamRes = await fetch(rawTargetUrl, {
        method: 'GET',
        headers: upstreamHeaders,
        redirect: 'follow',
        signal: AbortSignal.timeout(15000),
      });
    } catch (err: any) {
      res.status(502).json({
        error: {
          code: 'PROXY_FETCH_FAILED',
          message: `Upstream HLS fetch failed: ${err?.message || 'network error'}`,
        },
      });
      return;
    }

    const contentType = upstreamRes.headers.get('content-type') || 'application/octet-stream';
    const contentRange = upstreamRes.headers.get('content-range');
    const contentLength = upstreamRes.headers.get('content-length');
    const acceptRanges = upstreamRes.headers.get('accept-ranges') || 'bytes';
    const finalUrl = upstreamRes.url || rawTargetUrl;

    const looksLikeM3u8 =
      contentType.toLowerCase().includes('mpegurl') ||
      contentType.toLowerCase().includes('m3u8') ||
      parsedTarget.pathname.toLowerCase().endsWith('.m3u8') ||
      finalUrl.toLowerCase().includes('.m3u8');

    if (looksLikeM3u8 && upstreamRes.ok) {
      const text = await upstreamRes.text();
      if (text.trimStart().startsWith('#EXTM3U')) {
        const rewritten = rewriteHlsManifest(text, finalUrl, customReferer, customOrigin);
        res.status(200);
        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Content-Length', Buffer.byteLength(rewritten, 'utf8'));
        res.send(rewritten);
        return;
      }

      // Not actually an M3U8 manifest (e.g. HTML error or plain text)
      res.status(upstreamRes.status);
      res.setHeader('Content-Type', contentType);
      res.send(text);
      return;
    }

    // Stream binary segments (.ts, .m4s, .mp4, .key) or .vtt subtitles directly
    res.status(upstreamRes.status);
    res.setHeader('Content-Type', contentType);
    res.setHeader('Accept-Ranges', acceptRanges);
    if (contentRange) res.setHeader('Content-Range', contentRange);
    if (contentLength && !contentRange) res.setHeader('Content-Length', contentLength);
    res.setHeader('Cache-Control', upstreamRes.headers.get('cache-control') || 'public, max-age=3600');

    if (upstreamRes.body) {
      Readable.fromWeb(upstreamRes.body as any).pipe(res);
    } else {
      res.end();
    }
  } catch (err) {
    next(err);
  }
});
