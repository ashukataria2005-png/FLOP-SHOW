import { Router, Request, Response } from 'express';
import { contentService } from '../services/contentService.js';
import { adminService } from '../services/adminService.js';
import { homeCurationService } from '../services/homeCurationService.js';
import { sanitizePublicContentList, sanitizePublicContentRecord } from '../utils/contentSanitizer.js';
import { getConfigRevisionSync } from '../services/configRevisionService.js';
import { getOrLoadCached } from '../services/responseCacheService.js';

export const contentRouter = Router();

const PUBLIC_CACHE_HEADER = 'public, max-age=30, stale-while-revalidate=60';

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
  loader: () => Promise<T>
): Promise<void> {
  const initialRev = getConfigRevisionSync();
  const initialEtag = `W/"rev-${initialRev}-${routeKey}"`;

  if (matchesIfNoneMatch(req.headers['if-none-match'], initialEtag)) {
    res.setHeader('ETag', initialEtag);
    res.setHeader('Cache-Control', PUBLIC_CACHE_HEADER);
    res.status(304).end();
    return;
  }

  const payload = await getOrLoadCached(`http:${routeKey}`, loader);
  const finalRev = getConfigRevisionSync();
  const finalEtag = `W/"rev-${finalRev}-${routeKey}"`;

  res.setHeader('ETag', finalEtag);
  res.setHeader('Cache-Control', PUBLIC_CACHE_HEADER);
  res.json(payload);
}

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
    const limit = isAll ? 5000 : (req.query.limit ? parseInt(req.query.limit as string, 10) : 5000);
    const key = `movies:${genre || 'all'}:${limit}:${isAll ? 1 : 0}`;
    await sendWithEtagAndRamCache(req, res, key, async () => {
      const items = sanitizePublicContentList(await contentService.listPublished({
        type: 'MOVIE',
        genreSlug: genre,
        limit,
        all: isAll,
      }));
      return { count: items.length, items };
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
    const limit = isAll ? 5000 : (req.query.limit ? parseInt(req.query.limit as string, 10) : 5000);
    const key = `series:${genre || 'all'}:${limit}:${isAll ? 1 : 0}`;
    await sendWithEtagAndRamCache(req, res, key, async () => {
      const items = sanitizePublicContentList(await contentService.listPublished({
        type: 'SERIES',
        genreSlug: genre,
        limit,
        all: isAll,
      }));
      return { count: items.length, items };
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/content/search
contentRouter.get('/search', async (req, res, next) => {
  try {
    const q = (req.query.q as string) || '';
    const type = req.query.type as 'MOVIE' | 'SERIES' | undefined;
    const genre = req.query.genre as string | undefined;

    const items = sanitizePublicContentList(await contentService.search(q, { type, genreSlug: genre }));
    res.setHeader('Cache-Control', 'public, max-age=15');
    res.json({ query: q, count: items.length, items });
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
    const limit = isAll ? 5000 : (req.query.limit ? parseInt(req.query.limit as string, 10) : 5000);
    const offset = req.query.offset ? parseInt(req.query.offset as string, 10) : undefined;

    const routeKey = `catalog:${type || 'all'}:${genre || 'all'}:${featured ?? 'any'}:${limit}:${offset ?? 0}:${isAll ? 1 : 0}`;
    await sendWithEtagAndRamCache(req, res, routeKey, async () => {
      const items = sanitizePublicContentList(await contentService.listPublished({
        type,
        genreSlug: genre,
        featured,
        limit,
        offset,
        all: isAll,
      }));
      return { count: items.length, items };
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
contentRouter.get('/settings', async (req, res, next) => {
  try {
    await sendWithEtagAndRamCache(req, res, 'settings', async () => {
      const settings = await adminService.getSettings();
      const plansEnabled = settings.plans_enabled !== 'false';
      const rawApkUrl = (settings.apk_download_url || '').trim();
      const resolvedApkUrl =
        rawApkUrl && rawApkUrl !== '/app-release.apk' && /^https?:\/\//i.test(rawApkUrl)
          ? rawApkUrl
          : 'https://flop-show-1.onrender.com/api/app/download-apk';
      const defaultMoviePrice = parseInt(settings.per_movie_price || '30', 10);
      const defaultSeriesPrice = parseInt(settings.per_series_price || '35', 10);
      return {
        plansEnabled,
        plans_enabled: plansEnabled,
        app_theme: settings.app_theme || 'flopshow-gold',
        maintenance_mode: settings.maintenance_mode === 'true',
        allow_guest_browsing: settings.allow_guest_browsing !== 'false',
        apkDownloadUrl: resolvedApkUrl,
        defaultMoviePrice: isNaN(defaultMoviePrice) ? 30 : defaultMoviePrice,
        defaultSeriesPrice: isNaN(defaultSeriesPrice) ? 35 : defaultSeriesPrice,
        currencySymbol: settings.currency_symbol || '₹',
        supportEmail: (settings.support_email || 'support@flopshow.tv').trim(),
        supportPhone: (settings.support_phone || '+91 98120 00000').trim(),
        businessAddress: (settings.business_address || 'Rohtak, Haryana, India').trim(),
        cashfreeEnabled: settings.cashfree_enabled === 'true',
        cashfreeEnvironment: settings.cashfree_environment === 'sandbox' ? 'sandbox' : 'production',
      };
    });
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

    const finalRev = getConfigRevisionSync();
    res.setHeader('ETag', `W/"rev-${finalRev}-detail-${idOrSlug}"`);
    res.setHeader('Cache-Control', PUBLIC_CACHE_HEADER);
    res.json({ item: sanitizePublicContentRecord(item) });
  } catch (err) {
    next(err);
  }
});
