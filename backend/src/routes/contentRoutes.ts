import { Router } from 'express';
import { contentService } from '../services/contentService.js';
import { adminService } from '../services/adminService.js';
import { homeCurationService } from '../services/homeCurationService.js';
import { sanitizePublicContentList, sanitizePublicContentRecord } from '../utils/contentSanitizer.js';

export const contentRouter = Router();

const PUBLIC_CACHE_HEADER = 'no-store, no-cache, must-revalidate, proxy-revalidate';

contentRouter.use((_req, res, next) => {
  res.setHeader('Cache-Control', PUBLIC_CACHE_HEADER);
  res.setHeader('Pragma', 'no-cache');
  next();
});

// GET /api/content/featured
contentRouter.get('/featured', async (_req, res, next) => {
  try {
    const items = sanitizePublicContentList(await contentService.getFeatured());
    res.setHeader('Cache-Control', PUBLIC_CACHE_HEADER);
    res.json({ items });
  } catch (err) {
    next(err);
  }
});

// GET /api/content/genres & /api/content/categories
const getGenresHandler = async (_req: any, res: any, next: any) => {
  try {
    const genres = await contentService.getGenres();
    res.setHeader('Cache-Control', PUBLIC_CACHE_HEADER);
    res.json({ genres, categories: genres });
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
    const items = sanitizePublicContentList(await contentService.listPublished({
      type: 'MOVIE',
      genreSlug: genre,
      limit,
      all: isAll,
    }));
    res.setHeader('Cache-Control', PUBLIC_CACHE_HEADER);
    res.json({ count: items.length, items });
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
    const items = sanitizePublicContentList(await contentService.listPublished({
      type: 'SERIES',
      genreSlug: genre,
      limit,
      all: isAll,
    }));
    res.setHeader('Cache-Control', PUBLIC_CACHE_HEADER);
    res.json({ count: items.length, items });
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

    const items = sanitizePublicContentList(await contentService.listPublished({
      type,
      genreSlug: genre,
      featured,
      limit,
      offset,
      all: isAll,
    }));

    res.setHeader('Cache-Control', PUBLIC_CACHE_HEADER);
    res.json({ count: items.length, items });
  } catch (err) {
    next(err);
  }
});

// GET /api/content/hero (Dedicated Main Hero + unified carousel slide IDs)
contentRouter.get('/hero', async (_req, res, next) => {
  try {
    const [hero, curation] = await Promise.all([
      contentService.getHero(),
      homeCurationService.getConfig().catch(() => null),
    ]);
    res.setHeader('Cache-Control', PUBLIC_CACHE_HEADER);
    res.setHeader('Pragma', 'no-cache');
    res.json({
      hero: sanitizePublicContentRecord(hero),
      mainHeroId: curation?.mainHeroId || hero?.id || null,
      heroCarouselIds: curation?.heroCarouselIds ?? curation?.rows?.hero?.pinnedIds ?? [],
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/content/spotlight (Dedicated Cinematic Spotlight)
contentRouter.get('/spotlight', async (_req, res, next) => {
  try {
    const spotlights = sanitizePublicContentList(await contentService.getSpotlights());
    res.setHeader('Cache-Control', PUBLIC_CACHE_HEADER);
    res.json({ spotlight: spotlights[0] || null, spotlights });
  } catch (err) {
    next(err);
  }
});

// GET /api/content/spotlights (Multiple Cinematic Spotlights)
contentRouter.get('/spotlights', async (_req, res, next) => {
  try {
    const spotlights = sanitizePublicContentList(await contentService.getSpotlights());
    res.setHeader('Cache-Control', PUBLIC_CACHE_HEADER);
    res.json({ spotlights });
  } catch (err) {
    next(err);
  }
});

// GET /api/content/ads (Public Pre-roll Advertisement Configuration)
contentRouter.get('/ads', async (_req, res, next) => {
  try {
    const ads = await adminService.getAdsConfig();
    res.json({ ads });
  } catch (err) {
    next(err);
  }
});

// GET /api/content/theme (Public App Theme Setting)
contentRouter.get('/theme', async (_req, res, next) => {
  try {
    const settings = await adminService.getSettings();
    const theme = settings.app_theme || 'flopshow-gold';
    res.setHeader('Cache-Control', PUBLIC_CACHE_HEADER);
    res.json({ theme });
  } catch (err) {
    next(err);
  }
});

// GET /api/content/home-curation (Public Admin-Curated Home Rows & Shuffle Overrides)
contentRouter.get('/home-curation', async (_req, res, next) => {
  try {
    const curation = await homeCurationService.getConfig();
    res.setHeader('Cache-Control', PUBLIC_CACHE_HEADER);
    res.setHeader('Pragma', 'no-cache');
    res.json({ curation });
  } catch (err) {
    next(err);
  }
});

// GET /api/content/settings (Public App Settings including Plans & Monetization master toggle)
contentRouter.get('/settings', async (_req, res, next) => {
  try {
    const settings = await adminService.getSettings();
    const plansEnabled = settings.plans_enabled !== 'false';
    const rawApkUrl = (settings.apk_download_url || '').trim();
    const resolvedApkUrl =
      rawApkUrl && rawApkUrl !== '/app-release.apk' && /^https?:\/\//i.test(rawApkUrl)
        ? rawApkUrl
        : 'https://flop-show-1.onrender.com/api/app/download-apk';
    const defaultMoviePrice = parseInt(settings.per_movie_price || '30', 10);
    const defaultSeriesPrice = parseInt(settings.per_series_price || '35', 10);
    res.setHeader('Cache-Control', PUBLIC_CACHE_HEADER);
    res.setHeader('Pragma', 'no-cache');
    res.json({
      plansEnabled,
      plans_enabled: plansEnabled,
      app_theme: settings.app_theme || 'flopshow-gold',
      maintenance_mode: settings.maintenance_mode === 'true',
      allow_guest_browsing: settings.allow_guest_browsing !== 'false',
      apkDownloadUrl: resolvedApkUrl,
      defaultMoviePrice: isNaN(defaultMoviePrice) ? 30 : defaultMoviePrice,
      defaultSeriesPrice: isNaN(defaultSeriesPrice) ? 35 : defaultSeriesPrice,
      currencySymbol: settings.currency_symbol || '₹',
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/content/:idOrSlug
contentRouter.get('/:idOrSlug', async (req, res, next) => {
  try {
    const item = await contentService.getDetails(req.params.idOrSlug);
    if (!item) {
      res.status(404).json({
        error: {
          code: 'NOT_FOUND',
          message: `Content "${req.params.idOrSlug}" not found.`,
        },
      });
      return;
    }
    res.json({ item: sanitizePublicContentRecord(item) });
  } catch (err) {
    next(err);
  }
});
