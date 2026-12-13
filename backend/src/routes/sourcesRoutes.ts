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
  getSourceEngineConfig,
  resolveCanonicalTmdbId,
  resolveSourcesForTitle,
  saveSourceEngineConfig,
} from '../services/sourceEngineService.js';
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
 * Public read-only server chain (strategy + enabled/reordered provider baseUrls) for instant player init.
 */
sourcesRouter.get(
  '/public-config',
  async (_req: AuthenticatedRequest, res: Response, next) => {
    try {
      const cfg = await getSourceEngineConfig();
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.json({
        success: true,
        config: {
          strategy: cfg.strategy,
          providers: cfg.providers,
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
        strategy?: SourceStrategy;
        providers?: Partial<ProviderConfig>[];
        testTmdbId?: string;
      };
      const updated = await saveSourceEngineConfig({
        strategy: body?.strategy,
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
