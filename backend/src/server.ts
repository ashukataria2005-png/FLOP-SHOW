import express, { Express, Request, Response } from 'express';
import cors from 'cors';
import compression from 'compression';
import fs from 'fs';
import path from 'path';
import { authRouter, handleAdminLogin } from './routes/authRoutes.js';
import { contentRouter } from './routes/contentRoutes.js';
import { purchaseRouter } from './routes/purchaseRoutes.js';
import { walletRouter } from './routes/walletRoutes.js';
import { libraryRouter } from './routes/libraryRoutes.js';
import { adminRouter } from './routes/adminRoutes.js';
import { mediaRouter } from './routes/mediaRoutes.js';
import { paymentRouter, telegramWebhookHandler } from './routes/paymentRoutes.js';
import { monetizationRouter } from './routes/monetizationRoutes.js';
import { subscriptionRouter } from './routes/subscriptionRoutes.js';
import { watchPassRouter } from './routes/watchPassRoutes.js';
import { sourcesRouter } from './routes/sourcesRoutes.js';
import { promoRouter } from './routes/promoRoutes.js';
import { errorHandler } from './middlewares/errorHandler.js';
import { writeInternalErrorLog } from './services/errorLogService.js';

import { config, isSourceEngineConfigured } from './config/env.js';
import { adminService } from './services/adminService.js';

export function createServer(): Express {
  if (!isSourceEngineConfigured()) {
    console.warn('[SourceEngine] SOURCE_API_URL is unset or invalid; running in iframe-only mode.');
  }

  const app = express();

  // Configured CORS origins (supporting Netlify frontend and local dev)
  const allowedOrigins = new Set<string>(config.allowedOrigins);

  app.use(cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (e.g. mobile, curl, server-to-server health checks)
      if (!origin) {
        return callback(null, true);
      }

      const cleanOrigin = origin.replace(/\/+$/, '');
      if (allowedOrigins.has(origin) || allowedOrigins.has(cleanOrigin)) {
        return callback(null, true);
      }

      // Allow mystakeindia.com and subdomains
      if (/^https:\/\/([a-z0-9-]+\.)?mystakeindia\.com$/i.test(cleanOrigin)) {
        return callback(null, true);
      }

      // Allow production Netlify frontend and previews (*.netlify.app)
      if (/^https:\/\/([a-zA-Z0-9_-]+\.)?netlify\.app$/.test(cleanOrigin)) {
        return callback(null, true);
      }

      // Allow production Render frontend and previews (*.onrender.com)
      if (/^https:\/\/([a-zA-Z0-9_-]+\.)?onrender\.com$/.test(cleanOrigin)) {
        return callback(null, true);
      }

      // Always allow local development origins (localhost / 127.0.0.1 on any port)
      if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
        return callback(null, true);
      }

      // Reject unauthorized origins safely without throwing or crashing
      return callback(null, false);
    },
    credentials: true,
    optionsSuccessStatus: 204,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Range', 'Accept', 'Origin'],
    exposedHeaders: ['Content-Range', 'Accept-Ranges', 'Content-Length', 'Content-Type']
  }));
  app.use(express.json());
  app.use(compression({
    threshold: 1024,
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

  // Mount API modules
  app.use('/api/auth', authRouter);

  // 100% Public Catalog & Media Browsing Endpoints (accessible to Guests, New Users, Old Users, Subscribers)
  app.use('/api/content', contentRouter);
  app.use('/api/catalog', contentRouter);
  app.use('/api/media', mediaRouter);

  // Direct public aliases for discovery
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
  app.post('/api/admin/login', handleAdminLogin);
  app.post('/api/admin-login', handleAdminLogin);
  app.post('/api/telegram/webhook', telegramWebhookHandler);

  app.use('/api/admin', adminRouter);
  app.use('/api/payments', paymentRouter);
  app.use('/api/monetization', monetizationRouter);
  app.use('/api/subscriptions', subscriptionRouter);
  app.use('/api/watch-passes', watchPassRouter);
  app.use('/api/sources', sourcesRouter);
  app.use('/api/promos', promoRouter);

  // Direct APK File Download endpoint: streams binary directly as attachment ("MyStakeIndia.apk")
  // Never redirects end-user browser tabs to a GitHub HTML web page.
  let cachedApkBuffer: { data: Buffer; fetchedAt: number } | null = null;
  app.get('/api/app/download-apk', async (req: Request, res: Response) => {
    const FALLBACK_RELEASE_APK =
      'https://github.com/ashukataria2005-png/FLOP-SHOW/releases/download/apk-latest/MyStakeIndia.apk';

    const sendApkBuffer = (buf: Buffer) => {
      res.setHeader('Content-Type', 'application/vnd.android.package-archive');
      res.setHeader('Content-Disposition', 'attachment; filename="MyStakeIndia.apk"');
      res.setHeader('Content-Length', String(buf.length));
      res.setHeader('Cache-Control', 'public, max-age=300');
      if (req.method === 'HEAD') {
        res.status(200).end();
        return;
      }
      res.send(buf);
    };

    try {
      const localCandidates = [
        path.resolve(process.cwd(), 'public', 'downloads', 'MyStakeIndia.apk'),
        path.resolve(process.cwd(), 'backend', 'public', 'downloads', 'MyStakeIndia.apk'),
        path.resolve(process.cwd(), '..', 'public', 'downloads', 'MyStakeIndia.apk'),
        path.resolve(process.cwd(), 'dist', 'downloads', 'MyStakeIndia.apk'),
        path.resolve(process.cwd(), '..', 'dist', 'downloads', 'MyStakeIndia.apk'),
        path.resolve(process.cwd(), 'assets', 'mystakeindia-latest.apk'),
        path.resolve(process.cwd(), 'public', 'mystakeindia-latest.apk'),
        path.resolve(process.cwd(), '..', 'public', 'mystakeindia-latest.apk'),
      ];
      for (const candidate of localCandidates) {
        if (fs.existsSync(candidate) && fs.statSync(candidate).size > 10_000) {
          const statSize = fs.statSync(candidate).size;
          res.setHeader('Content-Type', 'application/vnd.android.package-archive');
          res.setHeader('Content-Disposition', 'attachment; filename="MyStakeIndia.apk"');
          res.setHeader('Content-Length', String(statSize));
          res.setHeader('Cache-Control', 'public, max-age=300');
          if (req.method === 'HEAD') {
            res.status(200).end();
            return;
          }
          res.sendFile(candidate);
          return;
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
          : FALLBACK_RELEASE_APK;

      if (upstreamApkUrl === FALLBACK_RELEASE_APK) {
        for (const relEndpoint of [
          'https://api.github.com/repos/ashukataria2005-png/FLOP-SHOW/releases/tags/apk-latest',
          'https://api.github.com/repos/ashukataria2005-png/FLOP-SHOW/releases/latest',
        ]) {
          try {
            const ghRes = await fetch(relEndpoint, {
              headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'FlopShow-App' },
              signal: AbortSignal.timeout(4000),
            });
            if (ghRes.ok) {
              const release = (await ghRes.json()) as { assets?: Array<{ name?: string; browser_download_url?: string }> };
              const apkAsset = (release.assets || []).find((a) => String(a.name || '').toLowerCase().endsWith('.apk'));
              if (apkAsset?.browser_download_url) {
                upstreamApkUrl = apkAsset.browser_download_url;
                break;
              }
            }
          } catch {
            // Try next release endpoint
          }
        }
      }

      if (req.method === 'HEAD') {
        const headCheck = await fetch(upstreamApkUrl, {
          method: 'HEAD',
          headers: { 'User-Agent': 'FlopShow-App' },
          redirect: 'follow',
          signal: AbortSignal.timeout(5000),
        });
        if (headCheck.ok) {
          res.setHeader('Content-Type', 'application/vnd.android.package-archive');
          res.setHeader('Content-Disposition', 'attachment; filename="MyStakeIndia.apk"');
          const cl = headCheck.headers.get('content-length');
          if (cl) res.setHeader('Content-Length', cl);
          res.status(200).end();
          return;
        }
      } else {
        const upstreamRes = await fetch(upstreamApkUrl, {
          headers: { 'User-Agent': 'FlopShow-App' },
          redirect: 'follow',
          signal: AbortSignal.timeout(30_000),
        });
        if (upstreamRes.ok) {
          const ab = await upstreamRes.arrayBuffer();
          const buf = Buffer.from(ab);
          if (buf.length > 10_000) {
            cachedApkBuffer = { data: buf, fetchedAt: Date.now() };
            sendApkBuffer(buf);
            return;
          }
        }
      }
    } catch {
      // Return crisp 503 if APK binary cannot be retrieved
    }

    res.status(503).json({
      error: {
        code: 'APK_UNAVAILABLE',
        message: 'APK build is currently syncing, please retry in 1 minute',
      },
    });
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
