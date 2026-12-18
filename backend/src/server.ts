import express, { Express, Request, Response } from 'express';
import cors from 'cors';
import compression from 'compression';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { execSync } from 'child_process';
import { authRouter, handleAdminLogin } from './routes/authRoutes.js';
import { contentRouter } from './routes/contentRoutes.js';
import { purchaseRouter } from './routes/purchaseRoutes.js';
import { walletRouter } from './routes/walletRoutes.js';
import { libraryRouter } from './routes/libraryRoutes.js';
import { requireAuth, AuthenticatedRequest } from './middlewares/authMiddleware.js';
import { adminRouter } from './routes/adminRoutes.js';
import { mediaRouter } from './routes/mediaRoutes.js';
import { paymentRouter, telegramWebhookHandler } from './routes/paymentRoutes.js';
import { monetizationRouter } from './routes/monetizationRoutes.js';
import { subscriptionRouter } from './routes/subscriptionRoutes.js';
import { watchPassRouter } from './routes/watchPassRoutes.js';
import { sourcesRouter } from './routes/sourcesRoutes.js';
import { moonflixProxyRouter } from './routes/moonflixProxyRoutes.js';
import { promoRouter } from './routes/promoRoutes.js';
import { contentRequestsRouter } from './routes/contentRequestsRoutes.js';
import { planCatalogService } from './services/planCatalogService.js';
import { errorHandler } from './middlewares/errorHandler.js';
import { authRateLimiter } from './middlewares/rateLimitMiddleware.js';
import {
  malformedPayloadErrorHandler,
  sanitizeRequestMiddleware,
  securityHeadersMiddleware,
} from './middlewares/securityMiddleware.js';
import { writeInternalErrorLog } from './services/errorLogService.js';

import { config, isSourceEngineConfigured } from './config/env.js';
import { adminService } from './services/adminService.js';
import { subscriptionService } from './services/subscriptionService.js';
import { watchPassService } from './services/watchPassService.js';
import { getOrLoadCached } from './services/responseCacheService.js';
import { getConfigRevision, getConfigRevisionSync } from './services/configRevisionService.js';
import { customizationConfigService } from './services/customizationConfigService.js';
import { appInstallService, normalizeRequestIp } from './services/appInstallService.js';
import { authService } from './services/authService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let cachedGitHubRepoSlug: string | null = null;
function resolveGitHubRepoSlug(): string {
  if (cachedGitHubRepoSlug) return cachedGitHubRepoSlug;
  const fromEnv = (process.env.GITHUB_REPO || '').trim().replace(/^\/+|\/+$/g, '');
  if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(fromEnv)) {
    cachedGitHubRepoSlug = fromEnv;
    return cachedGitHubRepoSlug;
  }
  try {
    const remoteUrl = execSync('git remote get-url origin', {
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 2000,
    }).trim();
    const match = remoteUrl.match(/github\.com[:/]([^/]+\/[^/.]+?)(?:\.git)?$/i);
    if (match?.[1]) {
      cachedGitHubRepoSlug = match[1];
      return cachedGitHubRepoSlug;
    }
  } catch {
    // Ignore git command errors in environments without .git metadata
  }
  cachedGitHubRepoSlug = 'ashukataria2005-png/FLOP-SHOW';
  return cachedGitHubRepoSlug;
}

export function createServer(): Express {
  if (!isSourceEngineConfigured()) {
    console.warn('[SourceEngine] SOURCE_API_URL is unset or invalid; running in iframe-only mode.');
  }

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(securityHeadersMiddleware);

  // Strict CORS origin allowlist (trusted production domains + configured Capacitor/WebView origins)
  const allowedOrigins = new Set<string>(config.allowedOrigins);

  app.use(cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (e.g. mobile native calls, curl, health checks)
      if (!origin) {
        return callback(null, true);
      }

      const cleanOrigin = origin.replace(/\/+$/, '');
      if (allowedOrigins.has(origin) || allowedOrigins.has(cleanOrigin)) {
        return callback(null, true);
      }

      // Allow mystakeindia.com and subdomains strictly over HTTPS
      if (/^https:\/\/([a-z0-9-]+\.)?mystakeindia\.com$/i.test(cleanOrigin)) {
        return callback(null, true);
      }

      // Allow Capacitor / Ionic / Android WebView secure origins
      if (/^(capacitor|ionic):\/\/localhost$/i.test(cleanOrigin) || cleanOrigin === 'https://localhost') {
        return callback(null, true);
      }

      // Local development origins allowed in non-production environments
      if (!config.isProd && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(cleanOrigin)) {
        return callback(null, true);
      }

      // Reject unauthorized origins safely without throwing or crashing
      return callback(null, false);
    },
    credentials: true,
    optionsSuccessStatus: 204,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Range', 'Accept', 'Origin', 'X-Client-Platform', 'X-Flopshow-Platform', 'X-Refresh-Token', 'Cache-Control', 'Pragma'],
    exposedHeaders: ['Content-Range', 'Accept-Ranges', 'Content-Length', 'Content-Type', 'X-Refreshed-Token']
  }));
  app.use(express.json({
    limit: '2mb',
    verify: (req: any, _res, buf) => {
      req.rawBody = buf.toString('utf8');
    },
  }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));
  app.use(malformedPayloadErrorHandler);
  app.use(sanitizeRequestMiddleware);
  app.use(compression({
    threshold: 512,
    filter: (req, res) => {
      if (req.path.startsWith('/api/proxy')) return false;
      return compression.filter(req, res);
    },
  }));

  // Serve uploaded media files with full HTTP 206 Range, MIME type, and streaming support
  const uploadDir = config.uploadDir;
  for (const sub of ['', 'videos', 'images']) {
    const d = path.join(uploadDir, sub);
    if (!fs.existsSync(d)) {
      try {
        fs.mkdirSync(d, { recursive: true });
      } catch {
        // Ignore
      }
    }
  }

  const MEDIA_MIME_TYPES: Record<string, string> = {
    '.mp4': 'video/mp4',
    '.m4v': 'video/mp4',
    '.webm': 'video/webm',
    '.mov': 'video/mp4',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.avif': 'image/avif',
    '.gif': 'image/gif'
  };

  const serveMediaStream = (filePath: string, req: Request, res: Response): void => {
    let stat: fs.Stats;
    try {
      stat = fs.statSync(filePath);
      if (!stat.isFile()) {
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.status(404).send('Media file not found');
        return;
      }
    } catch {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.status(404).send('Media file not found');
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const mimeType = MEDIA_MIME_TYPES[ext] || 'application/octet-stream';
    const fileSize = stat.size;

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Range, Authorization, Content-Type, Accept, Origin');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Accept-Ranges, Content-Length, Content-Type');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    if (req.method === 'HEAD') {
      res.setHeader('Content-Type', mimeType);
      res.setHeader('Content-Length', fileSize);
      res.status(200).end();
      return;
    }

    const range = req.headers.range;
    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;

      if (isNaN(start) || start >= fileSize || (parts[1] && (isNaN(end) || end < start))) {
        res.setHeader('Content-Range', `bytes */${fileSize}`);
        res.status(416).end();
        return;
      }

      const clampedEnd = Math.min(end, fileSize - 1);
      const chunkSize = clampedEnd - start + 1;

      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${clampedEnd}/${fileSize}`);
      res.setHeader('Content-Length', chunkSize);
      res.setHeader('Content-Type', mimeType);

      const stream = fs.createReadStream(filePath, { start, end: clampedEnd });
      stream.on('error', () => {
        if (!res.headersSent) res.status(500).end();
      });
      stream.pipe(res);
    } else {
      res.status(200);
      res.setHeader('Content-Length', fileSize);
      res.setHeader('Content-Type', mimeType);

      const stream = fs.createReadStream(filePath);
      stream.on('error', () => {
        if (!res.headersSent) res.status(500).end();
      });
      stream.pipe(res);
    }
  };

  const uploadRouteHandler = (req: Request, res: Response) => {
    const relPath = req.path.replace(/^\//, '');
    const resolvedPath = path.resolve(uploadDir, relPath);

    if (resolvedPath.startsWith(uploadDir) && fs.existsSync(resolvedPath)) {
      serveMediaStream(resolvedPath, req, res);
      return;
    }

    // Secondary fallback directory search (e.g. backend/uploads vs root uploads)
    const altDir = uploadDir.includes('backend')
      ? uploadDir.replace(/backend[\\/]uploads/, 'uploads')
      : path.resolve(uploadDir, '..', 'backend', 'uploads');

    if (altDir !== uploadDir && fs.existsSync(altDir)) {
      const altResolved = path.resolve(altDir, relPath);
      if (altResolved.startsWith(altDir) && fs.existsSync(altResolved)) {
        serveMediaStream(altResolved, req, res);
        return;
      }
    }

    // Return text/plain 404 rather than JSON to prevent HTML5 video tag decode crashes
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.status(404).send('Media file not found');
  };

  app.use('/uploads', uploadRouteHandler);
  app.use('/api/uploads', uploadRouteHandler);

  // Health check endpoints (safe, no secrets or internal details exposed)
  const healthCheckHandler = (_req: Request, res: Response) => {
    res.status(200).json({
      status: 'ok',
      service: 'FLOPSHOW Backend',
      version: '1.0.0',
      database: config.databaseType,
      timestamp: new Date().toISOString()
    });
  };

  app.get('/api/health', healthCheckHandler);
  app.get('/health', healthCheckHandler);

  // Ultra-lightweight revision endpoint (0 DB queries, reads strictly from RAM)
  app.get('/api/config-revision', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.json({ revision: getConfigRevisionSync() });
  });

  // Mount API modules
  app.use('/api/auth', authRouter);

  // 100% Public Catalog & Media Browsing Endpoints (accessible to Guests, New Users, Old Users, Subscribers)
  app.use('/api/content', contentRouter);
  app.use('/api/catalog', contentRouter);
  app.use('/api/media', mediaRouter);

  // Direct public aliases for discovery
  app.get('/api/home', (req, res, next) => {
    req.url = '/home' + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '');
    contentRouter(req, res, next);
  });
  app.get('/api/plans', async (req, res, next) => {
    try {
      const rev = getConfigRevisionSync();
      const etag = `W/"rev-${rev}-public-plans"`;
      if (req.headers['if-none-match'] === etag) {
        res.setHeader('ETag', etag);
        res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
        res.status(304).end();
        return;
      }
      const payload = await getOrLoadCached(`http:rev-${rev}:public:plans`, async () => {
        const [plans, watchPassPlans, catalogPlans] = await Promise.all([
          subscriptionService.getPlans(),
          watchPassService.getPlans(),
          planCatalogService.getAllPlans({ includeInactive: false }),
        ]);
        const singleTitlePlans = catalogPlans.filter((p) => p.category === 'single_title');
        return { plans, vipPlans: plans, watchPassPlans, singleTitlePlans, plansCatalog: catalogPlans };
      });
      res.setHeader('ETag', etag);
      res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
      res.json(payload);
    } catch (err) {
      next(err);
    }
  });
  app.get('/api/movies', (req, res, next) => {
    req.url = '/movies' + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '');
    contentRouter(req, res, next);
  });
  app.get('/api/series', (req, res, next) => {
    req.url = '/series' + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '');
    contentRouter(req, res, next);
  });
  app.get('/api/categories', (req, res, next) => {
    req.url = '/categories' + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '');
    contentRouter(req, res, next);
  });
  app.get('/api/hero', (req, res, next) => {
    req.url = '/hero' + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '');
    contentRouter(req, res, next);
  });
  app.get('/api/spotlight', (req, res, next) => {
    req.url = '/spotlight' + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '');
    contentRouter(req, res, next);
  });
  app.get('/api/spotlights', (req, res, next) => {
    req.url = '/spotlights' + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '');
    contentRouter(req, res, next);
  });
  app.get('/api/settings', (req, res, next) => {
    req.url = '/settings' + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '');
    contentRouter(req, res, next);
  });
  app.get('/api/settings/public', (req, res, next) => {
    req.url = '/settings' + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '');
    contentRouter(req, res, next);
  });
  app.get('/api/ads/active', (req, res, next) => {
    req.url = '/ads' + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '');
    contentRouter(req, res, next);
  });

  app.use('/api/purchases', purchaseRouter);
  app.use('/api/wallet', walletRouter);
  app.use('/api/library', libraryRouter);
  // Direct endpoints for admin login & Telegram webhook (placed before authenticated routers)
  app.post('/api/admin/login', authRateLimiter, handleAdminLogin);
  app.post('/api/admin-login', authRateLimiter, handleAdminLogin);
  app.post('/api/telegram/webhook', telegramWebhookHandler);

  app.use('/api/admin', adminRouter);
  app.use('/api/payments', paymentRouter);
  app.use('/api/monetization', monetizationRouter);
  app.use('/api/subscriptions', subscriptionRouter);
  app.use('/api/watch-passes', watchPassRouter);
  app.use('/api/sources/moonflix', moonflixProxyRouter);
  app.use('/api/sources', sourcesRouter);
  app.use('/api/promos', promoRouter);
  app.use('/api/requests', contentRequestsRouter);

  // Native Android OTA version check endpoint (reads apk-version.json or falls back cleanly)
  app.get('/api/app/version', async (_req: Request, res: Response) => {
    const fallbackDownloadUrl = 'https://mystakeindia.com/api/app/download-apk';
    try {
      const versionCandidates = [
        path.resolve(process.cwd(), 'public/downloads/apk-version.json'),
        path.resolve(process.cwd(), '../public/downloads/apk-version.json'),
        path.resolve(process.cwd(), 'backend/public/downloads/apk-version.json'),
        path.resolve(__dirname, '../public/downloads/apk-version.json'),
        path.resolve(__dirname, '../../public/downloads/apk-version.json'),
        path.resolve(process.cwd(), 'dist/downloads/apk-version.json'),
        path.resolve(process.cwd(), '../dist/downloads/apk-version.json'),
      ];

      for (const candidate of versionCandidates) {
        if (fs.existsSync(candidate)) {
          try {
            const raw = fs.readFileSync(candidate, 'utf8');
            const parsed = JSON.parse(raw) as {
              versionCode?: unknown;
              versionName?: unknown;
              apkUrl?: unknown;
              downloadUrl?: unknown;
              updatedAt?: unknown;
            };
            const versionCode = Number(parsed.versionCode) || 1;
            const versionName =
              typeof parsed.versionName === 'string' && parsed.versionName.trim()
                ? parsed.versionName.trim()
                : `1.0.${versionCode}`;
            const downloadUrl =
              typeof parsed.downloadUrl === 'string' && /^https?:\/\//i.test(parsed.downloadUrl.trim())
                ? parsed.downloadUrl.trim()
                : typeof parsed.apkUrl === 'string' && /^https?:\/\//i.test(parsed.apkUrl.trim())
                  ? parsed.apkUrl.trim()
                  : fallbackDownloadUrl;
            const updatedAt =
              typeof parsed.updatedAt === 'string' && parsed.updatedAt.trim()
                ? parsed.updatedAt.trim()
                : new Date().toISOString();
            const configRevision = await getConfigRevision();

            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.json({ versionCode, versionName, downloadUrl, updatedAt, configRevision });
            return;
          } catch {
            // Try next candidate
          }
        }
      }

      const repoSlug = resolveGitHubRepoSlug();
      const ghToken = (process.env.GITHUB_TOKEN || '').trim();
      try {
        const ghRes = await fetch(`https://api.github.com/repos/${repoSlug}/releases/tags/apk-latest`, {
          headers: {
            Accept: 'application/vnd.github+json',
            'User-Agent': 'FlopShow-App',
            ...(ghToken ? { Authorization: `Bearer ${ghToken}` } : {}),
          },
          signal: AbortSignal.timeout(3500),
        });
        if (ghRes.ok) {
          const release = (await ghRes.json()) as {
            assets?: Array<{ name?: string; browser_download_url?: string }>;
          };
          const jsonAsset = (release.assets || []).find(
            (a) => String(a.name || '').toLowerCase() === 'apk-version.json'
          );
          if (jsonAsset?.browser_download_url) {
            const metaRes = await fetch(jsonAsset.browser_download_url, {
              headers: { 'User-Agent': 'FlopShow-App' },
              redirect: 'follow',
              signal: AbortSignal.timeout(3500),
            });
            if (metaRes.ok) {
              const meta = (await metaRes.json()) as {
                versionCode?: unknown;
                versionName?: unknown;
                apkUrl?: unknown;
                downloadUrl?: unknown;
                updatedAt?: unknown;
              };
              const versionCode = Number(meta.versionCode) || 1;
              const configRevision = await getConfigRevision();
              res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
              res.setHeader('Pragma', 'no-cache');
              res.json({
                versionCode,
                versionName:
                  typeof meta.versionName === 'string' ? meta.versionName : `1.0.${versionCode}`,
                downloadUrl: fallbackDownloadUrl,
                updatedAt:
                  typeof meta.updatedAt === 'string' ? meta.updatedAt : new Date().toISOString(),
                configRevision,
              });
              return;
            }
          }
        }
      } catch {
        // Fallback cleanly below
      }
    } catch {
      // Safe fallback
    }

    const configRevision = await getConfigRevision();
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.json({
      versionCode: 1,
      versionName: '1.0.0',
      downloadUrl: fallbackDownloadUrl,
      updatedAt: new Date().toISOString(),
      configRevision,
    });
  });

  // Direct APK File Download endpoint (GET & HEAD): streams binary directly as attachment ("MyStakeIndia.apk")
  // Resolves across Render / local runtime dirs first, with authenticated dynamic GitHub Release fallback.
  let cachedApkBuffer: { data: Buffer; fetchedAt: number } | null = null;
  const apkDownloadHandler = async (req: Request, res: Response) => {
    const repoSlug = resolveGitHubRepoSlug();
    const fallbackReleaseApk = `https://github.com/${repoSlug}/releases/download/apk-latest/MyStakeIndia.apk`;
    const ghToken = (process.env.GITHUB_TOKEN || '').trim();
    const buildGhHeaders = (accept = 'application/vnd.github+json'): Record<string, string> => ({
      Accept: accept,
      'User-Agent': 'FlopShow-App',
      ...(ghToken ? { Authorization: `Bearer ${ghToken}` } : {}),
    });

    const sendApkBuffer = (buf: Buffer) => {
      res.setHeader('Content-Type', 'application/vnd.android.package-archive');
      res.setHeader('Content-Disposition', 'attachment; filename="MyStakeIndia.apk"');
      res.setHeader('Content-Length', String(buf.length));
      res.setHeader('Cache-Control', 'no-store');
      if (req.method === 'HEAD') {
        res.status(200).end();
        return;
      }
      res.send(buf);
    };

    const failureReasons: string[] = [];

    try {
      const localCandidates = [
        path.resolve(process.cwd(), 'public/downloads/MyStakeIndia.apk'),
        path.resolve(process.cwd(), '../public/downloads/MyStakeIndia.apk'),
        path.resolve(process.cwd(), 'backend/public/downloads/MyStakeIndia.apk'),
        path.resolve(__dirname, '../public/downloads/MyStakeIndia.apk'),
        path.resolve(__dirname, '../../public/downloads/MyStakeIndia.apk'),
        path.resolve(process.cwd(), 'dist/downloads/MyStakeIndia.apk'),
        path.resolve(process.cwd(), '../dist/downloads/MyStakeIndia.apk'),
      ];

      for (const candidate of localCandidates) {
        if (fs.existsSync(candidate)) {
          const stat = fs.statSync(candidate);
          if (stat.size > 100_000) {
            res.setHeader('Content-Type', 'application/vnd.android.package-archive');
            res.setHeader('Content-Disposition', 'attachment; filename="MyStakeIndia.apk"');
            res.setHeader('Content-Length', String(stat.size));
            res.setHeader('Cache-Control', 'no-store');
            if (req.method === 'HEAD') {
              res.status(200).end();
              return;
            }
            res.sendFile(candidate);
            return;
          }
          failureReasons.push(`Local APK too small (${stat.size} bytes): ${candidate}`);
        }
      }

      if (cachedApkBuffer && Date.now() - cachedApkBuffer.fetchedAt < 10 * 60_000) {
        sendApkBuffer(cachedApkBuffer.data);
        return;
      }

      const settings = await adminService.getSettings().catch(() => ({} as Record<string, string>));
      const customUrl = (settings.apk_download_url || '').trim();
      let upstreamApkUrl =
        customUrl && /^https?:\/\//i.test(customUrl) && !customUrl.includes('/api/app/download-apk')
          ? customUrl
          : fallbackReleaseApk;
      let upstreamApiAssetUrl: string | null = null;

      if (upstreamApkUrl === fallbackReleaseApk) {
        for (const relEndpoint of [
          `https://api.github.com/repos/${repoSlug}/releases/tags/apk-latest`,
          `https://api.github.com/repos/${repoSlug}/releases/latest`,
        ]) {
          try {
            const ghRes = await fetch(relEndpoint, {
              headers: buildGhHeaders('application/vnd.github+json'),
              signal: AbortSignal.timeout(4000),
            });
            if (ghRes.ok) {
              const release = (await ghRes.json()) as {
                assets?: Array<{ name?: string; url?: string; browser_download_url?: string }>;
              };
              const apkAsset = (release.assets || []).find((a) => String(a.name || '').toLowerCase().endsWith('.apk'));
              if (apkAsset?.browser_download_url) {
                upstreamApkUrl = apkAsset.browser_download_url;
                upstreamApiAssetUrl = apkAsset.url || null;
                break;
              }
              failureReasons.push(`No .apk asset in GitHub release ${relEndpoint}`);
            } else {
              failureReasons.push(`GitHub API ${relEndpoint} -> HTTP ${ghRes.status}`);
            }
          } catch (ghErr: any) {
            failureReasons.push(`GitHub API ${relEndpoint} error: ${ghErr?.message || ghErr}`);
          }
        }
      }

      const fetchUrl = ghToken && upstreamApiAssetUrl ? upstreamApiAssetUrl : upstreamApkUrl;
      const fetchAccept = ghToken && upstreamApiAssetUrl ? 'application/octet-stream' : '*/*';

      if (req.method === 'HEAD') {
        const headCheck = await fetch(fetchUrl, {
          method: 'HEAD',
          headers: buildGhHeaders(fetchAccept),
          redirect: 'follow',
          signal: AbortSignal.timeout(5000),
        });
        if (headCheck.ok) {
          const cl = headCheck.headers.get('content-length');
          const clNum = cl ? parseInt(cl, 10) : 0;
          if (!cl || clNum > 100_000) {
            res.setHeader('Content-Type', 'application/vnd.android.package-archive');
            res.setHeader('Content-Disposition', 'attachment; filename="MyStakeIndia.apk"');
            if (cl) res.setHeader('Content-Length', cl);
            res.setHeader('Cache-Control', 'no-store');
            res.status(200).end();
            return;
          }
          failureReasons.push(`Upstream HEAD Content-Length too small: ${cl}`);
        } else {
          failureReasons.push(`Upstream HEAD ${fetchUrl} -> HTTP ${headCheck.status}`);
        }
      } else {
        const upstreamRes = await fetch(fetchUrl, {
          headers: buildGhHeaders(fetchAccept),
          redirect: 'follow',
          signal: AbortSignal.timeout(30_000),
        });
        if (upstreamRes.ok) {
          const ab = await upstreamRes.arrayBuffer();
          const buf = Buffer.from(ab);
          if (buf.length > 100_000) {
            cachedApkBuffer = { data: buf, fetchedAt: Date.now() };
            sendApkBuffer(buf);
            return;
          }
          failureReasons.push(`Upstream GET body too small (${buf.length} bytes): ${fetchUrl}`);
        } else {
          failureReasons.push(`Upstream GET ${fetchUrl} -> HTTP ${upstreamRes.status}`);
        }
      }
    } catch (err: any) {
      failureReasons.push(`Unexpected exception: ${err?.message || err}`);
    }

    const diagSummary = failureReasons.join(' | ') || `No APK binary available for repo ${repoSlug}`;
    console.error(`[APK Download] HTTP 503 for ${req.method} /api/app/download-apk: ${diagSummary}`);
    writeInternalErrorLog({
      source: 'server',
      context: 'ApkDownloadUnavailable',
      route: '/api/app/download-apk',
      httpStatus: 503,
      message: diagSummary,
    });

    res.status(503).json({
      error: {
        code: 'APK_UNAVAILABLE',
        message: 'APK build is currently syncing, please retry in 1 minute',
      },
    });
  };
  app.get('/api/app/download-apk', apkDownloadHandler);
  app.head('/api/app/download-apk', apkDownloadHandler);

  // Public APK Download Telemetry (download click NEVER grants free Watchpass)
  app.post('/api/app/track-download', async (req: Request, res: Response) => {
    try {
      const ipAddress = normalizeRequestIp(req);
      let userId: string | null = null;
      const authHeader = req.headers.authorization;
      if (authHeader && authHeader.startsWith('Bearer ')) {
        try {
          const payload = authService.verifyToken(authHeader.slice(7).trim());
          if (payload?.id) userId = payload.id;
        } catch {
          // Optional auth only; ignore expired/invalid bearer tokens silently
        }
      }
      await appInstallService.trackDownload({
        source: 'unified',
        userId,
        ipAddress,
        userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : '',
      });
      res.status(200).json({ success: true });
    } catch {
      res.status(200).json({ success: false });
    }
  });

  // Social Media Rewards Endpoints (permanent handle anti-abuse protection)
  app.get('/api/rewards/social-status', requireAuth, async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const data = await appInstallService.getSocialRewardStatus(req.user!.id);
      res.json({ success: true, ...data });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/rewards/claim-social', requireAuth, async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const platform = String(req.body?.platform || '').trim().toLowerCase() as any;
      const handleOrId = String(req.body?.handleOrId ?? req.body?.handle ?? '').trim();
      const result = await appInstallService.claimSocialReward({
        req,
        userId: req.user!.id,
        platform,
        handleOrId,
      });
      res.json({ success: true, ...result });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/rewards/redeem-credit', requireAuth, async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const contentId = String(req.body?.contentId || '').trim();
      if (!contentId) {
        res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'contentId is required.' } });
        return;
      }
      const result = await appInstallService.redeemSingleTitleCredit({
        userId: req.user!.id,
        contentId,
      });
      res.json({ success: true, ...result });
    } catch (err) {
      next(err);
    }
  });

  // Dynamic Web Favicon / PWA App Icon endpoint (reflects Admin uploaded icon immediately)
  const DEFAULT_APP_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="#F5A623"/><rect x="96" y="96" width="320" height="320" rx="48" fill="#121212"/><rect x="128" y="128" width="64" height="48" rx="12" fill="#F5A623"/><rect x="128" y="232" width="64" height="48" rx="12" fill="#F5A623"/><rect x="128" y="336" width="64" height="48" rx="12" fill="#F5A623"/><rect x="320" y="128" width="64" height="48" rx="12" fill="#F5A623"/><rect x="320" y="232" width="64" height="48" rx="12" fill="#F5A623"/><rect x="320" y="336" width="64" height="48" rx="12" fill="#F5A623"/><rect x="208" y="160" width="96" height="192" rx="16" fill="#F5A623"/></svg>`;

  app.get('/api/app/icon', async (_req: Request, res: Response) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    try {
      const iconUrl = await customizationConfigService.getAppBrandingIconUrl();
      if (iconUrl) {
        const dataMatch = iconUrl.match(/^data:(image\/[a-z0-9+.-]+);base64,([\s\S]+)$/i);
        if (dataMatch) {
          const buf = Buffer.from(dataMatch[2].replace(/\s+/g, ''), 'base64');
          res.setHeader('Content-Type', dataMatch[1]);
          res.setHeader('Content-Length', String(buf.length));
          res.status(200).send(buf);
          return;
        }
        if (/^https?:\/\//i.test(iconUrl)) {
          try {
            const upstream = await fetch(iconUrl, { signal: AbortSignal.timeout(4500) });
            if (upstream.ok) {
              const contentType = upstream.headers.get('content-type') || 'image/png';
              const ab = await upstream.arrayBuffer();
              const buf = Buffer.from(ab);
              res.setHeader('Content-Type', contentType);
              res.setHeader('Content-Length', String(buf.length));
              res.status(200).send(buf);
              return;
            }
          } catch {
            res.redirect(302, iconUrl);
            return;
          }
        }
        if (iconUrl.startsWith('/uploads/')) {
          const rel = iconUrl.replace(/^\/uploads\//, '');
          const candidate = path.resolve(uploadDir, rel);
          if (candidate.startsWith(uploadDir) && fs.existsSync(candidate)) {
            res.sendFile(candidate);
            return;
          }
        }
      }
    } catch {
      // Fallback to default SVG icon cleanly
    }
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.status(200).send(DEFAULT_APP_ICON_SVG);
  });

  // Dynamic Web App Manifest for PWA Home Screen Install
  app.get('/api/app/manifest.webmanifest', async (req: Request, res: Response) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    try {
      const [settings, iconUrl, rev] = await Promise.all([
        adminService.getSettings().catch(() => ({} as Record<string, string>)),
        customizationConfigService.getAppBrandingIconUrl(),
        getConfigRevision().catch(() => 1),
      ]);
      const name = (settings.platform_name || 'FLOPSHOW').trim() || 'FLOPSHOW';
      const proto = req.headers['x-forwarded-proto']?.toString().split(',')[0] || req.protocol || 'https';
      const host = req.get('host') || 'flop-show-1.onrender.com';
      const iconHash = iconUrl ? crypto.createHash('sha1').update(iconUrl).digest('hex').slice(0, 10) : String(rev);
      const iconEndpoint = `${proto}://${host}/api/app/icon?v=${encodeURIComponent(iconHash)}`;
      const lowerIcon = iconUrl.toLowerCase();
      const mimeType =
        lowerIcon.startsWith('data:image/webp') || /\.webp(\?|$)/i.test(lowerIcon)
          ? 'image/webp'
          : lowerIcon.startsWith('data:image/jpeg') ||
              lowerIcon.startsWith('data:image/jpg') ||
              /\.jpe?g(\?|$)/i.test(lowerIcon)
            ? 'image/jpeg'
            : iconUrl
              ? 'image/png'
              : 'image/svg+xml';

      res.json({
        name,
        short_name: name.slice(0, 14),
        description: settings.platform_tagline || 'No noise. Just good stories.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#07070A',
        theme_color: '#07070A',
        icons: [
          { src: iconEndpoint, sizes: '192x192', type: mimeType, purpose: 'any' },
          { src: iconEndpoint, sizes: '512x512', type: mimeType, purpose: 'any' },
          { src: iconEndpoint, sizes: '512x512', type: mimeType, purpose: 'maskable' },
        ],
      });
    } catch {
      res.json({
        name: 'FLOPSHOW',
        short_name: 'FLOPSHOW',
        start_url: '/',
        display: 'standalone',
        background_color: '#07070A',
        theme_color: '#07070A',
      });
    }
  });

  // Silent internal client/player error logger (writes exclusively to server error_log)
  app.post('/api/logs/client-error', (req: Request, res: Response) => {
    try {
      const body = req.body || {};
      writeInternalErrorLog({
        source: body.source === 'player' ? 'player' : 'client',
        context: typeof body.context === 'string' ? body.context.slice(0, 120) : undefined,
        route: typeof body.route === 'string' ? body.route.slice(0, 240) : undefined,
        tmdbId: typeof body.tmdbId === 'string' || typeof body.tmdbId === 'number' ? String(body.tmdbId) : undefined,
        provider: typeof body.provider === 'string' ? body.provider.slice(0, 64) : undefined,
        httpStatus: typeof body.httpStatus === 'number' ? body.httpStatus : undefined,
        message: typeof body.message === 'string' ? body.message.slice(0, 600) : 'Unknown client error',
        stack: typeof body.stack === 'string' ? body.stack.slice(0, 1200) : undefined,
        meta: body.meta && typeof body.meta === 'object' ? body.meta : undefined,
      });
    } catch {
      // Never fail response on log write
    }
    res.status(204).end();
  });

  // 404 Not Found Handler for unknown API routes
  app.use((req: Request, res: Response) => {
    res.status(404).json({
      error: {
        code: 'NOT_FOUND',
        message: `Endpoint ${req.method} ${req.originalUrl} not found.`
      }
    });
  });

  // Central Error Handler
  app.use(errorHandler);

  return app;
}
