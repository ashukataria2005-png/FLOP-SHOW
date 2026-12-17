import { Router, Response } from 'express';
import { optionalAuth, requireAuth, AuthenticatedRequest } from '../middlewares/authMiddleware.js';
import { requireAdmin, requirePermission } from '../middlewares/adminMiddleware.js';
import { streamAuthorizeRateLimiter } from '../middlewares/rateLimitMiddleware.js';
import { recordAdminAuditLog } from '../services/auditLogService.js';
import { issuePlaybackToken } from '../services/playbackAuthService.js';
import { contentRepository, ContentRecord } from '../repositories/contentRepository.js';
import { purchaseRepository } from '../repositories/purchaseRepository.js';
import { watchPassService } from '../services/watchPassService.js';
import { subscriptionService } from '../services/subscriptionService.js';
import { monetizationService } from '../services/monetizationService.js';
import { adminService } from '../services/adminService.js';
import { isSourceEngineConfigured } from '../config/env.js';
import { getAdapter } from '../db/adapter.js';
import {
  checkProvidersHealth,
  getPublicRemoteStreamConfig,
  getSourceEngineConfig,
  recordBrokenStreamReport,
  recordPlayerAnalyticsEvent,
  resolveCanonicalTmdbId,
  resolveSourcesForTitle,
  saveSourceEngineConfig,
} from '../services/sourceEngineService.js';
import { streamingServersService } from '../services/streamingServersService.js';
import { customizationConfigService } from '../services/customizationConfigService.js';
import {
  RemoteStreamConfig,
  StreamFeatureFlags,
  extractAllowedHostsFromConfig,
} from '../../../lib/sources/remoteStreamConfig.js';
import { ProviderConfig, SourceStrategy, buildProviderChain } from '../../../lib/sources/providers.js';

export const sourcesRouter = Router();

async function enforceCatalogEntitlementIfApplicable(
  rawId: string,
  userId?: string,
  userRole?: string,
  episodeMeta?: { season?: number; episode?: number; episodeId?: string }
): Promise<ContentRecord | null> {
  const content = await contentRepository.findByIdOrSlug(rawId);
  if (!content) return null;

  const settings = await adminService.getSettings().catch(() => ({} as Record<string, string>));
  const plansDisabled = settings.plans_enabled === 'false';
  const isAdmin = userRole === 'ADMIN';
  const isFree = Number(content.price) === 0 || plansDisabled;
  if (isAdmin || isFree) return content;

  // Check Admin-configured Free Episodes rule cleanly before paying checks
  if (
    content.type === 'SERIES' &&
    episodeMeta &&
    (await customizationConfigService.isEpisodeUnlockedForFree(
      content,
      Math.max(1, Math.trunc(Number(episodeMeta.season) || 1)),
      Math.max(1, Math.trunc(Number(episodeMeta.episode) || 1)),
      episodeMeta.episodeId
    ))
  ) {
    return content;
  }

  const isOwned = userId ? await purchaseRepository.isOwned(userId, content.id) : false;
  if (isOwned) return content;

  const hasActivePass = userId ? await watchPassService.hasActivePass(userId) : false;
  if (hasActivePass) return content;

  const hasActiveSub = userId ? await subscriptionService.hasActiveSubscription(userId) : false;
  if (hasActiveSub) return content;

  const mode = await monetizationService.getMonetizationMode();
  const err = new Error(
    mode === 'SUBSCRIPTION'
      ? 'Active subscription or Watch Pass required to watch this title.'
      : 'Purchase or Watch Pass required to watch this title.'
  ) as Error & { statusCode?: number; code?: string };
  err.statusCode = 403;
  err.code = mode === 'SUBSCRIPTION' ? 'SUBSCRIPTION_REQUIRED' : 'PURCHASE_REQUIRED';
  throw err;
}

function isDirectStreamUrl(url: string): boolean {
  const clean = url.trim().toLowerCase();
  if (!clean) return false;
  return (
    /\.(m3u8|mp4|webm|m4v)(\?|$)/i.test(clean) ||
    clean.startsWith('/uploads/') ||
    clean.includes('cloudinary.com')
  );
}

/**
 * POST /api/sources/authorize-stream
 * Authenticated + rate-limited playback gate issuing a 60s HMAC-SHA256 playbackToken
 * alongside resolved stream/embed URLs only at explicit Play click time.
 */
sourcesRouter.post(
  '/authorize-stream',
  requireAuth,
  streamAuthorizeRateLimiter,
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const body = (req.body || {}) as {
        contentId?: string;
        season?: number;
        episode?: number;
        episodeId?: string;
        providerId?: string;
        progress?: number;
        resumeSeconds?: number;
      };

      const rawContentId = typeof body.contentId === 'string' ? body.contentId.trim() : '';
      if (!rawContentId) {
        res.status(400).json({
          error: { code: 'BAD_REQUEST', message: 'contentId is required.' },
        });
        return;
      }

      const content = await enforceCatalogEntitlementIfApplicable(
        rawContentId,
        req.user!.id,
        req.user!.role,
        {
          season: typeof body.season === 'number' || typeof body.season === 'string' ? Number(body.season) : undefined,
          episode: typeof body.episode === 'number' || typeof body.episode === 'string' ? Number(body.episode) : undefined,
          episodeId: typeof body.episodeId === 'string' ? body.episodeId : undefined,
        }
      );
      if (!content) {
        res.status(404).json({
          error: { code: 'NOT_FOUND', message: 'Title not found.' },
        });
        return;
      }

      const mediaType: 'movie' | 'tv' = content.type === 'SERIES' ? 'tv' : 'movie';
      const season = Math.max(1, Math.trunc(Number(body.season) || 1));
      const episode = Math.max(1, Math.trunc(Number(body.episode) || 1));
      const requestedProvider =
        typeof body.providerId === 'string' ? body.providerId.trim().toLowerCase() : undefined;

      // Resolve any Admin-configured Priority 0 direct stream URL (never exposed in catalog JSON)
      let directUrl = '';
      if (mediaType === 'tv') {
        try {
          const db = getAdapter();
          if (body.episodeId) {
            const { rows } = await db.query(
              `SELECT COALESCE((SELECT url FROM media WHERE episode_id = e.id AND media_type = 'MAIN' AND is_active = 1 ORDER BY created_at DESC LIMIT 1), e.video_url) as video_url
               FROM episodes e WHERE e.id = ? LIMIT 1;`,
              [String(body.episodeId)]
            );
            directUrl = String((rows[0] as any)?.video_url || '').trim();
          }
          if (!directUrl) {
            const { rows } = await db.query(
              `SELECT COALESCE((SELECT url FROM media WHERE episode_id = e.id AND media_type = 'MAIN' AND is_active = 1 ORDER BY created_at DESC LIMIT 1), e.video_url) as video_url
               FROM episodes e
               JOIN seasons s ON e.season_id = s.id
               WHERE s.content_id = ? AND s.season_number = ? AND e.episode_number = ?
               LIMIT 1;`,
              [content.id, season, episode]
            );
            directUrl = String((rows[0] as any)?.video_url || '').trim();
          }
        } catch {
          // Ignore episode lookup fallback
        }
      }
      if (!directUrl && content.video_url && content.video_url !== content.trailer_url) {
        directUrl = content.video_url.trim();
      }
      if (directUrl === content.trailer_url || /commondatastorage\.googleapis\.com/i.test(directUrl)) {
        directUrl = '';
      }

      const tmdbId =
        (content.tmdb_id && /^\d+$/.test(String(content.tmdb_id).trim())
          ? String(content.tmdb_id).trim()
          : null) || (await resolveCanonicalTmdbId(content.id, mediaType));

      let imdbId: string | undefined;
      try {
        const db = getAdapter();
        const { rows } = await db.query(
          `SELECT extra_json FROM metadata_enrichment_checklist WHERE content_id = ? LIMIT 1;`,
          [content.id]
        );
        const rawExtra = (rows[0] as any)?.extra_json;
        if (typeof rawExtra === 'string' && rawExtra.trim()) {
          const parsed = JSON.parse(rawExtra) as { imdbId?: unknown };
          if (typeof parsed.imdbId === 'string' && /^tt\d+$/i.test(parsed.imdbId.trim())) {
            imdbId = parsed.imdbId.trim();
          }
        }
      } catch {
        // Ignore optional IMDb enrichment lookup failure
      }

      const [engineCfg, remoteConfig] = await Promise.all([
        getSourceEngineConfig(),
        getPublicRemoteStreamConfig(),
      ]);
      const lookupId = tmdbId || imdbId || '';
      const startAt = Number(body.progress ?? body.resumeSeconds ?? 0) || 0;
      let sources = lookupId
        ? buildProviderChain(lookupId, mediaType, season, episode, {
            imdbId,
            startAt,
            customProviders: engineCfg.providers,
            forceLegacyVidPrime: remoteConfig.featureFlags.forceLegacyVidPrime,
            enableHindiPrimaryProvider: remoteConfig.featureFlags.enableHindiPrimaryProvider,
          })
        : [];

      if (requestedProvider) {
        sources = [
          ...sources.filter((s) => s.provider === requestedProvider),
          ...sources.filter((s) => s.provider !== requestedProvider),
        ];
      }

      const playbackAuth = issuePlaybackToken({
        userId: req.user!.id,
        contentId: content.id,
        season,
        episode,
        providerId: requestedProvider || sources[0]?.provider || 'direct',
        ttlSeconds: 60,
      });

      const directKind: 'hls' | 'mp4' | 'iframe' | null = directUrl
        ? directUrl.toLowerCase().includes('.m3u8')
          ? 'hls'
          : isDirectStreamUrl(directUrl)
            ? 'mp4'
            : 'iframe'
        : null;

      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.json({
        success: true,
        authorized: true,
        playbackToken: playbackAuth.token,
        expiresAt: playbackAuth.expiresAt,
        expiresInSeconds: playbackAuth.expiresInSeconds,
        contentId: content.id,
        tmdbId: tmdbId || null,
        imdbId: imdbId || null,
        mediaType,
        season,
        episode,
        directUrl: directUrl || null,
        directKind,
        primarySource: sources[0] || null,
        sources,
        fallbackSources: sources.slice(1),
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/sources?tmdbId=...&type=movie|tv&season=&episode=
 * Authenticated & rate-limited Source Engine v2 endpoint returning normalized stream sources.
 */
sourcesRouter.get('/', requireAuth, streamAuthorizeRateLimiter, async (req: AuthenticatedRequest, res: Response, next) => {
  try {
    const rawTmdb = typeof req.query.tmdbId === 'string' ? req.query.tmdbId.trim() : '';
    const rawType = typeof req.query.type === 'string' ? req.query.type.trim().toLowerCase() : 'movie';
    const mediaType: 'movie' | 'tv' = rawType === 'tv' || rawType === 'series' ? 'tv' : 'movie';

    if (!rawTmdb) {
      res.status(400).json({ error: { code: 'MISSING_TMDB_ID', message: 'Query parameter "tmdbId" is required.' } });
      return;
    }

    await enforceCatalogEntitlementIfApplicable(rawTmdb, req.user?.id, req.user?.role);

    const tmdbId = await resolveCanonicalTmdbId(rawTmdb, mediaType);
    if (!tmdbId) {
      res.status(404).json({ error: { code: 'TMDB_NOT_RESOLVED', message: 'Unable to resolve TMDB ID for this title.' } });
      return;
    }

    const season = typeof req.query.season === 'string' && req.query.season.trim()
      ? Math.max(1, parseInt(req.query.season, 10) || 1)
      : 1;
    const episode = typeof req.query.episode === 'string' && req.query.episode.trim()
      ? Math.max(1, parseInt(req.query.episode, 10) || 1)
      : 1;

    const fast = req.query.fast === '1' || req.query.fast === 'true';

    const result = await resolveSourcesForTitle({
      tmdbId,
      type: mediaType,
      season,
      episode,
      fast,
    });

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.json({
      tmdbId,
      type: mediaType,
      season: mediaType === 'tv' ? season : undefined,
      episode: mediaType === 'tv' ? episode : undefined,
      strategy: result.strategy,
      cached: result.cached,
      upstreamConfigured: result.upstreamConfigured,
      sources: result.sources,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/sources/public-config
 * Public read-only feature flags & allowed embed hostnames (no-store).
 * Raw upstream provider baseUrl/templates are omitted here to prevent public link scraping;
 * resolved streams are returned solely by POST /api/sources/authorize-stream.
 */
sourcesRouter.get(
  '/public-config',
  async (_req: AuthenticatedRequest, res: Response, next) => {
    try {
      const [cfg, remoteConfig, publicServers] = await Promise.all([
        getSourceEngineConfig(),
        getPublicRemoteStreamConfig(),
        streamingServersService.getPublicStreamingServers(),
      ]);
      const sanitizedProviders = remoteConfig.providers.map((p) => {
        const { apikey: _dropKey, ...safeParams } = p.defaultParams || {};
        return {
          id: p.id,
          label: p.name,
          name: p.name,
          enabled: p.enabled,
          priority: p.priority,
          allowedHosts: p.allowedHosts,
          timeoutMs: p.timeoutMs,
          maxAttempts: p.maxAttempts,
          cooldownMs: p.cooldownMs,
          defaultParams: safeParams,
          popupShield: Boolean(p.popupShield),
          configured: p.id !== 'nexstream' || Boolean(streamingServersService.resolveEffectiveNexStreamKey(p.apiKey)),
        };
      });
      const sanitizedRemote = {
        configVersion: remoteConfig.configVersion,
        featureFlags: remoteConfig.featureFlags,
        providers: sanitizedProviders,
      };

      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.json({
        success: true,
        configVersion: remoteConfig.configVersion,
        featureFlags: remoteConfig.featureFlags,
        allowedHosts: extractAllowedHostsFromConfig(remoteConfig),
        providers: sanitizedProviders,
        streamingServers: publicServers,
        config: {
          strategy: cfg.strategy,
          providers: sanitizedProviders,
          streamingServers: publicServers,
          remoteConfig: sanitizedRemote,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/sources/config
 * Admin-authenticated configuration read.
 */
sourcesRouter.get(
  '/config',
  requireAuth,
  requireAdmin,
  requirePermission('settings'),
  async (_req: AuthenticatedRequest, res: Response, next) => {
    try {
      const cfg = await getSourceEngineConfig();
      res.json({
        success: true,
        upstreamConfigured: isSourceEngineConfigured(),
        config: cfg,
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * PUT /api/sources/config
 * Admin-authenticated update of provider priorities, enabled toggles, and default strategy.
 */
sourcesRouter.put(
  '/config',
  requireAuth,
  requireAdmin,
  requirePermission('settings'),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const body = req.body as {
        configVersion?: number;
        strategy?: SourceStrategy;
        featureFlags?: Partial<StreamFeatureFlags>;
        providers?: Partial<ProviderConfig>[];
        testTmdbId?: string;
      };
      const updated = await saveSourceEngineConfig({
        configVersion: body?.configVersion,
        strategy: body?.strategy,
        featureFlags: body?.featureFlags,
        providers: Array.isArray(body?.providers) ? body.providers : undefined,
        testTmdbId: body?.testTmdbId,
      });
      void recordAdminAuditLog({
        adminId: req.user!.id,
        action: 'UPDATE_SOURCE_ENGINE_CONFIG',
        targetType: 'sources_config',
        targetId: 'source_engine_v2_config',
        details: {
          configVersion: body?.configVersion,
          strategy: updated.strategy,
          featureFlags: body?.featureFlags,
        },
        req,
      });
      res.json({
        success: true,
        upstreamConfigured: isSourceEngineConfigured(),
        config: updated,
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * POST /api/sources/analytics
 * Structured embed provider telemetry (provider_attempt, provider_failed, fallback_triggered, all_providers_failed).
 */
sourcesRouter.post(
  '/analytics',
  optionalAuth,
  (req: AuthenticatedRequest, res: Response) => {
    try {
      if (req.body && typeof req.body === 'object') {
        recordPlayerAnalyticsEvent(req.body as Record<string, unknown>);
      }
    } catch {
      // Never fail analytics writes
    }
    res.status(204).end();
  }
);

/**
 * POST /api/sources/report-broken
 * Structured user report for unplayable streams with explicit forced source metadata.
 */
sourcesRouter.post(
  '/report-broken',
  requireAuth,
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const body = (req.body || {}) as {
        contentId?: string;
        tmdbId?: string;
        imdbId?: string;
        mediaType?: 'movie' | 'tv';
        season?: number;
        episode?: number;
        providerId?: string;
        errorReason?: string;
      };

      if (!body.contentId && !body.tmdbId) {
        res.status(400).json({
          error: { code: 'BAD_REQUEST', message: 'contentId or tmdbId is required.' },
        });
        return;
      }

      await recordBrokenStreamReport({
        contentId: String(body.contentId || body.tmdbId || ''),
        tmdbId: body.tmdbId ? String(body.tmdbId) : undefined,
        imdbId: body.imdbId ? String(body.imdbId) : undefined,
        mediaType: body.mediaType === 'tv' ? 'tv' : 'movie',
        season: typeof body.season === 'number' ? body.season : undefined,
        episode: typeof body.episode === 'number' ? body.episode : undefined,
        providerId: String(body.providerId || 'bingeapi'),
        errorReason: body.errorReason ? String(body.errorReason) : undefined,
        userId: req.user?.id,
      });

      res.json({
        success: true,
        message: 'Broken stream report submitted. Thank you for helping us improve playback!',
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/sources/health
 * Public lightweight health & wakeup probe for upstream SOURCE_API_URL + providers.
 */
sourcesRouter.get(
  '/health',
  async (_req: AuthenticatedRequest, res: Response, next) => {
    try {
      const health = await checkProvidersHealth();
      res.json({ success: true, ...health });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/sources/test?providerId=...&tmdbId=27205
 * Admin-authenticated single-provider test lookup bypassing cache.
 */
sourcesRouter.get(
  '/test',
  requireAuth,
  requireAdmin,
  requirePermission('settings'),
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const providerId = typeof req.query.providerId === 'string' ? req.query.providerId.trim() : '';
      const cfg = await getSourceEngineConfig();
      const tmdbId =
        typeof req.query.tmdbId === 'string' && /^\d+$/.test(req.query.tmdbId.trim())
          ? req.query.tmdbId.trim()
          : cfg.testTmdbId;

      const result = await resolveSourcesForTitle({
        tmdbId,
        type: 'movie',
        bypassCache: true,
        onlyProviderId: providerId || undefined,
      });

      res.json({
        success: true,
        tmdbId,
        providerId: providerId || null,
        upstreamConfigured: result.upstreamConfigured,
        sources: result.sources,
      });
    } catch (err) {
      next(err);
    }
  }
);
