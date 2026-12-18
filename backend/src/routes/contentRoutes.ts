import { Router, Request, Response } from 'express';
import { contentService } from '../services/contentService.js';
import { adminService } from '../services/adminService.js';
import { homeCurationService } from '../services/homeCurationService.js';
import {
  sanitizePublicContentList,
  sanitizePublicContentRecord,
  serializeSlimCardList,
  serializeSlimCardItem,
} from '../utils/contentSanitizer.js';
import { getConfigRevisionSync } from '../services/configRevisionService.js';
import { getOrLoadCached } from '../services/responseCacheService.js';
import { footerConfigService } from '../services/footerConfigService.js';
import { streamingServersService } from '../services/streamingServersService.js';
import { customizationConfigService } from '../services/customizationConfigService.js';
import { planCatalogService } from '../services/planCatalogService.js';
import { appInstallService } from '../services/appInstallService.js';

export const contentRouter = Router();

const PUBLIC_CACHE_HEADER = 'public, max-age=60, stale-while-revalidate=300';

function matchesIfNoneMatch(headerVal: string | string[] | undefined, etag: string): boolean {
  if (!headerVal) return false;
  const raw = Array.isArray(headerVal) ? headerVal.join(',') : headerVal;
  const normalizedTarget = etag.replace(/^W\//i, '').trim();
  return raw.split(',').some((candidate) => {
    const clean = candidate.trim();
    return clean === '*' || clean === etag || clean.replace(/^W\//i, '') === normalizedTarget;
  });
}

async function sendWithEtagAndRamCache<T>(
  req: Request,
  res: Response,
  routeKey: string,
  loader: () => Promise<T>,
  cacheHeader: string = PUBLIC_CACHE_HEADER
): Promise<void> {
  const initialRev = getConfigRevisionSync();
  const initialEtag = `W/"rev-${initialRev}-${routeKey}"`;

  if (matchesIfNoneMatch(req.headers['if-none-match'], initialEtag)) {
    res.setHeader('ETag', initialEtag);
    res.setHeader('Cache-Control', cacheHeader);
    res.status(304).end();
    return;
  }

  const payload = await getOrLoadCached(`http:${routeKey}`, loader);
  const finalRev = getConfigRevisionSync();
  const finalEtag = `W/"rev-${finalRev}-${routeKey}"`;

  res.setHeader('ETag', finalEtag);
  res.setHeader('Cache-Control', cacheHeader);
  res.json(payload);
}

// GET /api/content/home (Live direct-DB Home Bootstrap Payload: hero, spotlights, curation & fresh posters)
contentRouter.get('/home', async (_req, res, next) => {
  try {
    const [hero, spotlights, curation] = await Promise.all([
      contentService.getHero(),
      contentService.getSpotlights(),
      homeCurationService.getConfig().catch(() => null),
    ]);

    const explicitIds: string[] = [];
    if (hero?.id) explicitIds.push(hero.id);
    if (curation?.mainHeroId) explicitIds.push(curation.mainHeroId);
    for (const id of curation?.heroCarouselIds ?? []) explicitIds.push(id);
    for (const id of curation?.top10Ids ?? []) explicitIds.push(id);
    for (const id of curation?.trendingTop3Ids ?? []) explicitIds.push(id);
    if (curation?.rows) {
      for (const row of Object.values(curation.rows)) {
        if (Array.isArray((row as any)?.pinnedIds)) {
          for (const pid of (row as any).pinnedIds) explicitIds.push(String(pid));
        }
      }
    }

    const { items: rawPool, rowItemIds } = await contentService.listHomeBootstrapWithRows(
      curation,
      explicitIds,
      { bypassCache: true }
    );
    const slimItems = serializeSlimCardList(rawPool);
    const slimHero = serializeSlimCardItem(hero, { includeShortTagline: true, heroBackdrop: true });
    const slimSpotlights = serializeSlimCardList(spotlights, { includeShortTagline: true });

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    res.json({
      revision: getConfigRevisionSync(),
      hero: slimHero,
      mainHeroId: curation?.mainHeroId || hero?.id || null,
      heroCarouselIds: curation?.heroCarouselIds ?? curation?.rows?.hero?.pinnedIds ?? [],
      spotlights: slimSpotlights,
      curation,
      rowItemIds,
      count: slimItems.length,
      items: slimItems,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/content/featured
contentRouter.get('/featured', async (req, res, next) => {
  try {
    await sendWithEtagAndRamCache(req, res, 'featured', async () => ({
      items: sanitizePublicContentList(await contentService.getFeatured()),
    }));
  } catch (err) {
    next(err);
  }
});

// GET /api/content/genres & /api/content/categories
const getGenresHandler = async (req: Request, res: Response, next: any) => {
  try {
    await sendWithEtagAndRamCache(req, res, 'genres', async () => {
      const genres = await contentService.getGenres();
      return { genres, categories: genres };
    });
  } catch (err) {
    next(err);
  }
};
contentRouter.get('/genres', getGenresHandler);
contentRouter.get('/categories', getGenresHandler);

// GET /api/content/movies
contentRouter.get('/movies', async (req, res, next) => {
  try {
    const genre = req.query.genre as string | undefined;
    const isAll = req.query.all === 'true' || req.query.all === '1';
    const page = Math.max(1, parseInt((req.query.page as string) || '1', 10) || 1);
    const limit = isAll ? 6000 : Math.min(200, Math.max(1, parseInt((req.query.limit as string) || '30', 10) || 30));
    const offset = isAll ? 0 : (page - 1) * limit;
    const key = `movies:${genre || 'all'}:${page}:${limit}:${isAll ? 1 : 0}`;
    await sendWithEtagAndRamCache(req, res, key, async () => {
      const [rawItems, total] = await Promise.all([
        contentService.listPublished({
          type: 'MOVIE',
          genreSlug: genre,
          limit,
          offset,
          all: isAll,
        }),
        isAll ? Promise.resolve(0) : contentService.countPublished({ type: 'MOVIE', genreSlug: genre }),
      ]);
      const items = serializeSlimCardList(rawItems);
      return {
        count: items.length,
        total: isAll ? items.length : total,
        page,
        limit,
        hasMore: isAll ? false : offset + items.length < total,
        items,
      };
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/content/series
contentRouter.get('/series', async (req, res, next) => {
  try {
    const genre = req.query.genre as string | undefined;
    const isAll = req.query.all === 'true' || req.query.all === '1';
    const page = Math.max(1, parseInt((req.query.page as string) || '1', 10) || 1);
    const limit = isAll ? 6000 : Math.min(200, Math.max(1, parseInt((req.query.limit as string) || '30', 10) || 30));
    const offset = isAll ? 0 : (page - 1) * limit;
    const key = `series:${genre || 'all'}:${page}:${limit}:${isAll ? 1 : 0}`;
    await sendWithEtagAndRamCache(req, res, key, async () => {
      const [rawItems, total] = await Promise.all([
        contentService.listPublished({
          type: 'SERIES',
          genreSlug: genre,
          limit,
          offset,
          all: isAll,
        }),
        isAll ? Promise.resolve(0) : contentService.countPublished({ type: 'SERIES', genreSlug: genre }),
      ]);
      const items = serializeSlimCardList(rawItems);
      return {
        count: items.length,
        total: isAll ? items.length : total,
        page,
        limit,
        hasMore: isAll ? false : offset + items.length < total,
        items,
      };
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/content/search (Server-side paginated search across full 5,500+ catalog)
contentRouter.get('/search', async (req, res, next) => {
  try {
    const q = (req.query.q as string) || '';
    const type = req.query.type as 'MOVIE' | 'SERIES' | undefined;
    const genre = req.query.genre as string | undefined;
    const price = (req.query.price as 'all' | 'free' | 'paid' | undefined) || 'all';
    const page = Math.max(1, parseInt((req.query.page as string) || '1', 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt((req.query.limit as string) || '30', 10) || 30));

    const rev = getConfigRevisionSync();
    const cacheKey = `http:rev-${rev}:search:${q.toLowerCase()}:${type || 'all'}:${genre || 'all'}:${price}:${page}:${limit}`;
    const payload = await getOrLoadCached(cacheKey, async () => {
      const result = await contentService.searchPaginated(q, {
        type,
        genreSlug: genre,
        price,
        page,
        limit,
      });
      const items = serializeSlimCardList(result.items);
      return {
        query: q,
        page: result.page,
        limit: result.limit,
        total: result.total,
        freeCount: result.freeCount,
        hasMore: result.hasMore,
        count: items.length,
        items,
      };
    });

    res.setHeader('Cache-Control', 'public, max-age=30, stale-while-revalidate=60');
    res.json(payload);
  } catch (err) {
    next(err);
  }
});

// GET /api/content
contentRouter.get('/', async (req, res, next) => {
  try {
    const type = req.query.type as 'MOVIE' | 'SERIES' | undefined;
    const genre = req.query.genre as string | undefined;
    const isAll = req.query.all === 'true' || req.query.all === '1';
    const featured = req.query.featured !== undefined ? req.query.featured === 'true' : undefined;
    const page = Math.max(1, parseInt((req.query.page as string) || '1', 10) || 1);
    const limit = isAll
      ? 10000
      : Math.min(250, Math.max(1, parseInt((req.query.limit as string) || '30', 10) || 30));
    const offset = isAll
      ? 0
      : req.query.offset !== undefined
        ? Math.max(0, parseInt(req.query.offset as string, 10) || 0)
        : (page - 1) * limit;

    const routeKey = `catalog:${type || 'all'}:${genre || 'all'}:${featured ?? 'any'}:${page}:${limit}:${offset}:${isAll ? 1 : 0}`;
    await sendWithEtagAndRamCache(req, res, routeKey, async () => {
      const [rawItems, total] = await Promise.all([
        contentService.listPublished({
          type,
          genreSlug: genre,
          featured,
          limit,
          offset,
          all: isAll,
        }),
        isAll ? Promise.resolve(0) : contentService.countPublished({ type, genreSlug: genre, featured }),
      ]);
      const items = serializeSlimCardList(rawItems);
      return {
        count: items.length,
        total: isAll ? items.length : total,
        page,
        limit,
        hasMore: isAll ? false : offset + items.length < total,
        items,
      };
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/content/hero (Dedicated Main Hero + unified carousel slide IDs)
contentRouter.get('/hero', async (req, res, next) => {
  try {
    await sendWithEtagAndRamCache(req, res, 'hero', async () => {
      const [hero, curation] = await Promise.all([
        contentService.getHero(),
        homeCurationService.getConfig().catch(() => null),
      ]);
      return {
        hero: sanitizePublicContentRecord(hero),
        mainHeroId: curation?.mainHeroId || hero?.id || null,
        heroCarouselIds: curation?.heroCarouselIds ?? curation?.rows?.hero?.pinnedIds ?? [],
      };
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/content/spotlight (Dedicated Cinematic Spotlight)
contentRouter.get('/spotlight', async (req, res, next) => {
  try {
    await sendWithEtagAndRamCache(req, res, 'spotlight', async () => {
      const spotlights = sanitizePublicContentList(await contentService.getSpotlights());
      return { spotlight: spotlights[0] || null, spotlights };
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/content/spotlights (Multiple Cinematic Spotlights)
contentRouter.get('/spotlights', async (req, res, next) => {
  try {
    await sendWithEtagAndRamCache(req, res, 'spotlights', async () => {
      const spotlights = sanitizePublicContentList(await contentService.getSpotlights());
      return { spotlights };
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/content/ads (Public Pre-roll Advertisement Configuration)
contentRouter.get('/ads', async (req, res, next) => {
  try {
    await sendWithEtagAndRamCache(req, res, 'ads', async () => ({
      ads: await adminService.getAdsConfig(),
    }));
  } catch (err) {
    next(err);
  }
});

// GET /api/content/theme (Public App Theme Setting)
contentRouter.get('/theme', async (req, res, next) => {
  try {
    await sendWithEtagAndRamCache(req, res, 'theme', async () => {
      const settings = await adminService.getSettings();
      return { theme: settings.app_theme || 'flopshow-gold' };
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/content/home-curation (Public Admin-Curated Home Rows & Shuffle Overrides)
contentRouter.get('/home-curation', async (req, res, next) => {
  try {
    await sendWithEtagAndRamCache(req, res, 'home-curation', async () => ({
      curation: await homeCurationService.getConfig(),
    }));
  } catch (err) {
    next(err);
  }
});

// GET /api/content/settings (Public App Settings including Plans & Monetization master toggle)
contentRouter.get('/settings', async (_req, res, next) => {
  try {
    const payload = await getOrLoadCached('http:settings', async () => {
      const [
        settings,
        footerConfig,
        streamingServers,
        freeEpisodesConfig,
        detailsPageLayout,
        bottomNavConfig,
        startupSplashConfig,
        upgradeOfferConfig,
        plansCatalog,
        appBrandingIconUrl,
        rewardRules,
      ] = await Promise.all([
        adminService.getSettings(),
        footerConfigService.getFooterConfig(),
        streamingServersService.getPublicStreamingServers(),
        customizationConfigService.getFreeEpisodesConfig(),
        customizationConfigService.getDetailsLayout(),
        customizationConfigService.getBottomNavConfig(),
        customizationConfigService.getResolvedStartupSplash(),
        customizationConfigService.getUpgradeOfferConfig(),
        planCatalogService.getAllPlans({ includeInactive: false }),
        customizationConfigService.getAppBrandingIconUrl(),
        appInstallService.getRewardRules(),
      ]);
      const plansEnabled = settings.plans_enabled !== 'false';
      const rawApkUrl = (settings.apk_download_url || '').trim();
      const resolvedApkUrl =
        rawApkUrl && rawApkUrl !== '/app-release.apk' && /^https?:\/\//i.test(rawApkUrl)
          ? rawApkUrl
          : 'https://flop-show-29a2.onrender.com/api/app/download-apk';
      const defaultMoviePrice = parseInt(settings.per_movie_price || '30', 10);
      const defaultSeriesPrice = parseInt(settings.per_series_price || '35', 10);
      let socialLinks: Record<string, string> | undefined;
      if (settings.social_links_json) {
        try {
          const parsed = JSON.parse(settings.social_links_json);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            socialLinks = parsed;
          }
        } catch {
          // ignore malformed stored social links JSON
        }
      }
      return {
        plansEnabled,
        plans_enabled: plansEnabled,
        app_theme: settings.app_theme || 'flopshow-gold',
        platformName: settings.platform_name || 'FLOPSHOW',
        platformTagline: settings.platform_tagline || 'No noise. Just good stories.',
        maintenance_mode: settings.maintenance_mode === 'true',
        allow_guest_browsing: settings.allow_guest_browsing !== 'false',
        apkDownloadUrl: resolvedApkUrl,
        defaultMoviePrice: isNaN(defaultMoviePrice) ? 30 : defaultMoviePrice,
        defaultSeriesPrice: isNaN(defaultSeriesPrice) ? 35 : defaultSeriesPrice,
        currencySymbol: settings.currency_symbol || '₹',
        supportEmail: (settings.support_email || 'support@flopshow.tv').trim(),
        supportPhone: (settings.support_phone || '+91 98120 00000').trim(),
        businessAddress: (settings.business_address || 'Rohtak, Haryana, India').trim(),
        socialLinks,
        appBrandingIconUrl: appBrandingIconUrl || '',
        configRevision: getConfigRevisionSync(),
        cashfreeEnabled: settings.cashfree_enabled === 'true',
        cashfreeEnvironment: settings.cashfree_environment === 'sandbox' ? 'sandbox' : 'production',
        footerConfig,
        streamingServers,
        freeEpisodesConfig,
        detailsPageLayout,
        bottomNavConfig,
        startupSplashConfig,
        upgradeOfferConfig,
        plansCatalog,
        rewardPopupConfig: rewardRules.popupConfig,
      };
    });
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.json(payload);
  } catch (err) {
    next(err);
  }
});

// GET /api/content/:idOrSlug
contentRouter.get('/:idOrSlug', async (req, res, next) => {
  try {
    const idOrSlug = String(req.params.idOrSlug || '').trim();
    const initialRev = getConfigRevisionSync();
    const initialEtag = `W/"rev-${initialRev}-detail-${idOrSlug}"`;

    if (matchesIfNoneMatch(req.headers['if-none-match'], initialEtag)) {
      res.setHeader('ETag', initialEtag);
      res.setHeader('Cache-Control', PUBLIC_CACHE_HEADER);
      res.status(304).end();
      return;
    }

    const item = await contentService.getDetails(idOrSlug);
    if (!item) {
      res.status(404).json({
        error: {
          code: 'NOT_FOUND',
          message: `Content "${req.params.idOrSlug}" not found.`,
        },
      });
      return;
    }

    const freeEpisodesLimit = item.type === 'SERIES'
      ? await customizationConfigService.getFreeEpisodeLimitForContent(item)
      : 0;
    const finalRev = getConfigRevisionSync();
    res.setHeader('ETag', `W/"rev-${finalRev}-detail-${idOrSlug}"`);
    res.setHeader('Cache-Control', PUBLIC_CACHE_HEADER);
    res.json({
      item: {
        ...sanitizePublicContentRecord(item),
        freeEpisodesLimit,
      },
      freeEpisodesLimit,
    });
  } catch (err) {
    next(err);
  }
});
