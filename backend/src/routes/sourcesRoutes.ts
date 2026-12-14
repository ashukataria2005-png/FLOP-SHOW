import { Router, Response } from 'express';
import { optionalAuth, requireAuth, AuthenticatedRequest } from '../middlewares/authMiddleware.js';
import { requireAdmin, requirePermission } from '../middlewares/adminMiddleware.js';
import { contentRepository } from '../repositories/contentRepository.js';
import { purchaseRepository } from '../repositories/purchaseRepository.js';
import { watchPassService } from '../services/watchPassService.js';
import { subscriptionService } from '../services/subscriptionService.js';
import { monetizationService } from '../services/monetizationService.js';
import { adminService } from '../services/adminService.js';
import { isSourceEngineConfigured } from '../config/env.js';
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
import { RemoteStreamConfig, StreamFeatureFlags } from '../../../lib/sources/remoteStreamConfig.js';
import { ProviderConfig, SourceStrategy } from '../../../lib/sources/providers.js';

export const sourcesRouter = Router();

async function enforceCatalogEntitlementIfApplicable(
  rawId: string,
  userId?: string,
  userRole?: string
): Promise<void> {
  const content = await contentRepository.findByIdOrSlug(rawId);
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

/**
 * GET /api/sources?tmdbId=...&type=movie|tv&season=&episode=
 * Server-side Source Engine v2 endpoint returning normalized zero-ad stream sources.
 */
sourcesRouter.get('/', optionalAuth, async (req: AuthenticatedRequest, res: Response, next) => {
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
 * Public read-only server chain & remote streaming config (no-store) for instant player init.
 */
sourcesRouter.get(
  '/public-config',
  async (_req: AuthenticatedRequest, res: Response, next) => {
    try {
      const [cfg, remoteConfig]: [Awaited<ReturnType<typeof getSourceEngineConfig>>, RemoteStreamConfig] = await Promise.all([
        getSourceEngineConfig(),
        getPublicRemoteStreamConfig(),
      ]);
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.json({
        success: true,
        configVersion: remoteConfig.configVersion,
        featureFlags: remoteConfig.featureFlags,
        providers: remoteConfig.providers,
        config: {
          strategy: cfg.strategy,
          providers: cfg.providers,
          remoteConfig,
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
  optionalAuth,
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
