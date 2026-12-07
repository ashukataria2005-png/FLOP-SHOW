import { Router, Request, Response } from 'express';
import { Readable } from 'node:stream';
import { optionalAuth, AuthenticatedRequest } from '../middlewares/authMiddleware.js';
import { purchaseRepository } from '../repositories/purchaseRepository.js';
import { watchPassService } from '../services/watchPassService.js';
import { subscriptionService } from '../services/subscriptionService.js';
import { monetizationService } from '../services/monetizationService.js';
import { adminService } from '../services/adminService.js';
import {
  resolveHybridStream,
  findContentForEntitlement,
  isSafeExternalUrl,
  buildHlsProxyUrl,
  getConfiguredEmbedTemplates,
  getPublicStreamDomainConfig,
  buildEmbedServers,
  probeEmbedServerChain,
  resolveTmdbIdForStream,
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

  const settings = await adminService.getSettings().catch(() => ({} as Record<string, string>));
  const plansDisabled = settings.plans_enabled === 'false';
  const isAdmin = userRole === 'ADMIN';
  const isFree = Number(content.price) === 0 || plansDisabled;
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

    const titleHint = typeof req.query.title === 'string' ? req.query.title.trim() : undefined;
    const yearHint = typeof req.query.year === 'string' ? parseInt(req.query.year, 10) || undefined : undefined;
    const allowHevc = req.query.allowHevc === '1' || req.query.allowHevc === 'true';

    const result = await resolveHybridStream({
      idOrTmdbId: tmdbId,
      mediaType: 'movie',
      titleHint,
      yearHint,
      allowHevc,
    });

    res.json(result);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/stream/config
 * Public endpoint returning Admin-configured MovieBox domains, CDN referer,
 * optional stream relay proxy URL, and fallback H.264 player templates.
 */
streamRouter.get('/config', async (_req: Request, res: Response, next) => {
  try {
    const cfg = await getPublicStreamDomainConfig();
    res.json({ success: true, ...cfg });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/stream/embed-config
 * Public endpoint returning Admin-configured Embed Base URL Templates.
 */
streamRouter.get('/embed-config', async (_req: Request, res: Response, next) => {
  try {
    const templates = await getConfiguredEmbedTemplates();
    res.json({ success: true, templates });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/stream/probe
 * Probes candidate embed URLs concurrently (2.5s timeout + non-parked HTML check)
 * and selects the first healthy server in priority order.
 */
streamRouter.post('/probe', async (req: Request, res: Response, next) => {
  try {
    const body = req.body || {};
    let candidates: Array<{ id: string; url: string }> = [];
    let resolvedTmdbId: string | null = null;
    let builtServers: ReturnType<typeof buildEmbedServers> = [];

    if (Array.isArray(body.candidates) && body.candidates.length > 0) {
      candidates = body.candidates
        .filter((c: any) => c && typeof c.url === 'string' && c.url.trim())
        .map((c: any, idx: number) => ({
          id: String(c.id || `server${idx + 1}`),
          url: String(c.url).trim(),
        }));
    } else if (Array.isArray(body.urls) && body.urls.length > 0) {
      candidates = body.urls
        .filter((u: any) => typeof u === 'string' && u.trim())
        .map((u: string, idx: number) => ({
          id: `server${idx + 1}`,
          url: u.trim(),
        }));
    } else if (body.tmdbId) {
      const mediaType: 'movie' | 'tv' = body.mediaType === 'tv' || body.mediaType === 'series' ? 'tv' : 'movie';
      const season = Math.max(1, parseInt(String(body.season || '1'), 10) || 1);
      const episode = Math.max(1, parseInt(String(body.episode || '1'), 10) || 1);
      resolvedTmdbId = await resolveTmdbIdForStream(String(body.tmdbId), mediaType);
      const templates = await getConfiguredEmbedTemplates();
      builtServers = buildEmbedServers(resolvedTmdbId, mediaType, season, episode, templates);
      candidates = builtServers.map(s => ({ id: s.id, url: s.embedUrl }));
    }

    if (candidates.length === 0) {
      res.status(400).json({
        error: { code: 'INVALID_PROBE_INPUT', message: 'Provide candidates, urls, or tmdbId to probe.' },
      });
      return;
    }

    const probeResult = await probeEmbedServerChain(candidates);
    res.json({
      success: true,
      tmdbId: resolvedTmdbId,
      servers: builtServers,
      ...probeResult,
    });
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

    const titleHint = typeof req.query.title === 'string' ? req.query.title.trim() : undefined;
    const yearHint = typeof req.query.year === 'string' ? parseInt(req.query.year, 10) || undefined : undefined;
    const allowHevc = req.query.allowHevc === '1' || req.query.allowHevc === 'true';

    const result = await resolveHybridStream({
      idOrTmdbId: tmdbId,
      mediaType: 'tv',
      season,
      episode,
      titleHint,
      yearHint,
      allowHevc,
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

      // Rewrite URI="..." or URI='...' inside #EXT-X-KEY, #EXT-X-MEDIA (AUDIO/SUBTITLES), #EXT-X-MAP, #EXT-X-I-FRAME-STREAM-INF, etc.
      if (trimmed.startsWith('#')) {
        if (/URI=(["'])/i.test(trimmed)) {
          return line.replace(/URI=(["'])([^"']+)\1/gi, (_match, quote: string, rawUri: string) => {
            if (rawUri.startsWith('/api/proxy/hls')) return `URI=${quote}${rawUri}${quote}`;
            try {
              const resolved = new URL(rawUri, baseUrl).href;
              if (!isSafeExternalUrl(resolved)) return `URI=${quote}${rawUri}${quote}`;
              return `URI=${quote}${buildHlsProxyUrl(resolved, referer, origin)}${quote}`;
            } catch {
              return `URI=${quote}${rawUri}${quote}`;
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

function convertSrtToVtt(srtText: string): string {
  const normalized = srtText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  const converted = normalized.replace(
    /(\d{2}:\d{2}:\d{2}),(\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}),(\d{3})/g,
    '$1.$2.$3'
  );
  return converted.startsWith('WEBVTT') ? converted : `WEBVTT\n\n${converted}\n`;
}

/**
 * GET / HEAD /api/proxy/hls?url=...
 * Injects required Referer, Origin, User-Agent, and Cookie headers, sets permissive CORS headers,
 * supports byte-range requests (206 Partial Content for MP4 seeking), rewrites .m3u8 manifests,
 * and converts .srt subtitles to .vtt for HTML5 <track> playback.
 */
async function handleHlsOrMediaProxy(req: Request, res: Response, next: any) {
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
      : '';
    const customOrigin = typeof req.query.origin === 'string' && req.query.origin.trim()
      ? req.query.origin.trim()
      : '';
    const customUa = typeof req.query.ua === 'string' && req.query.ua.trim()
      ? req.query.ua.trim()
      : PROXY_USER_AGENT;
    const customCookie = typeof req.query.cookie === 'string' && req.query.cookie.trim()
      ? req.query.cookie.trim()
      : '';
    const convertVtt = req.query.convert === 'vtt' || parsedTarget.pathname.toLowerCase().endsWith('.srt');

    // Set permissive CORS headers for HLS.js and HTML5 <video>/<track>
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', '*');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Content-Type, Accept-Ranges');

    const upstreamHeaders: Record<string, string> = {
      'User-Agent': customUa,
      Accept: '*/*',
    };
    if (customReferer) {
      upstreamHeaders['Referer'] = customReferer;
    }
    if (customOrigin) {
      upstreamHeaders['Origin'] = customOrigin;
    }
    if (customCookie) {
      upstreamHeaders['Cookie'] = customCookie;
    }

    if (req.headers.range) {
      upstreamHeaders['Range'] = String(req.headers.range);
    }

    let upstreamRes: globalThis.Response;
    try {
      upstreamRes = await fetch(rawTargetUrl, {
        method: req.method === 'HEAD' ? 'HEAD' : 'GET',
        headers: upstreamHeaders,
        redirect: 'follow',
        signal: AbortSignal.timeout(25000),
      });
    } catch (err: any) {
      res.status(502).json({
        error: {
          code: 'PROXY_FETCH_FAILED',
          message: `Upstream media fetch failed: ${err?.message || 'network error'}`,
        },
      });
      return;
    }

    const contentType = upstreamRes.headers.get('content-type') || 'application/octet-stream';
    const contentRange = upstreamRes.headers.get('content-range');
    const contentLength = upstreamRes.headers.get('content-length');
    const acceptRanges = upstreamRes.headers.get('accept-ranges') || 'bytes';
    const finalUrl = upstreamRes.url || rawTargetUrl;

    if (req.method === 'HEAD') {
      res.status(upstreamRes.status);
      res.setHeader('Content-Type', convertVtt ? 'text/vtt; charset=utf-8' : contentType);
      res.setHeader('Accept-Ranges', acceptRanges);
      if (contentRange) res.setHeader('Content-Range', contentRange);
      if (contentLength) res.setHeader('Content-Length', contentLength);
      res.end();
      return;
    }

    if (convertVtt && upstreamRes.ok) {
      const subText = await upstreamRes.text();
      const vttText = convertSrtToVtt(subText);
      res.status(200);
      res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.setHeader('Content-Length', Buffer.byteLength(vttText, 'utf8'));
      res.send(vttText);
      return;
    }

    const looksLikeM3u8 =
      contentType.toLowerCase().includes('mpegurl') ||
      contentType.toLowerCase().includes('m3u8') ||
      contentType.toLowerCase().includes('text/plain') ||
      parsedTarget.pathname.toLowerCase().includes('.m3u8') ||
      finalUrl.toLowerCase().includes('.m3u8');

    if (looksLikeM3u8 && upstreamRes.ok && !parsedTarget.pathname.toLowerCase().includes('.mp4')) {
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

    // Stream binary video (.mp4, .ts, .m4s, .key) or .vtt subtitles directly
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
}

proxyRouter.get('/hls', handleHlsOrMediaProxy);
proxyRouter.head('/hls', handleHlsOrMediaProxy);
