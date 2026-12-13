# FLOPSHOW Backend Map (`backend/src/`)

## Server & Middleware
- `backend/src/index.ts` — Runs `runMigrationsAsync()`, `seedDatabase()`, starts Express server, invokes `telegramService.initDefaultTelegramSettings()`, `metadataCron.start()`, **`startMetadataEnricherWorker()`** (24/7 1-minute TMDB enricher), and **`startHeroAutoRotationScheduler()`** (hourly 24-hour hero, Trending #1–#3, & per-slot spotlight rotation checker)
- `backend/src/server.ts` — Configures CORS (`https://mystakeindia.com`, `https://www.mystakeindia.com`, `https://flop-show.onrender.com`, `*.mystakeindia.com`, `*.onrender.com`, `*.netlify.app`, `localhost` with `X-Client-Platform`, `Cache-Control`, & `Pragma` headers allowed, `optionsSuccessStatus: 204` preflight & `credentials: true`), `compression()`, static `/uploads` range streaming, public `/api/settings` (`/api/settings/public`), `/api/ads/active`, `/api/spotlights`, **`GET /api/app/version`** (with `Cache-Control: no-store, no-cache, must-revalidate, proxy-revalidate` + `Pragma: no-cache`), & direct streaming **`GET/HEAD /api/app/download-apk`** (resolving `public/downloads/MyStakeIndia.apk` and `backend/public/downloads/MyStakeIndia.apk` across `cwd()`/`__dirname` with `> 100KB` validation, or authenticated dynamic GitHub Release `apk-latest` fallback with `Cache-Control: no-store` & internal `error_log` diagnostics), unauthenticated `/api/telegram/webhook`, silent `POST /api/logs/client-error`, and mounts all `/api/*` routers
- `backend/src/middlewares/authMiddleware.ts` — `requireAuth`, `optionalAuth`
- `backend/src/middlewares/adminMiddleware.ts` — `requireAdmin`, `requireSuperAdmin`, `requirePermission`, `requireAnyPermission`

## Route Modules (`backend/src/routes/`)
- `authRoutes.ts` (`/api/auth`, `/api/admin/login`) — Login, register, `/me`, token refresh
- `contentRoutes.ts` (`/api/content`, `/api/catalog`, `/api/settings`, `/api/spotlights`) — Public catalog, genres, spotlights, `hero`, `GET /home-curation`, theme, ads config, public settings (`plansEnabled`, `apkDownloadUrl`) all enforced with **`Cache-Control: no-store, no-cache, must-revalidate, proxy-revalidate`** & **`Pragma: no-cache`**
- `mediaRoutes.ts` (`/api/media`) — Playable media resolution & entitlement gating (respects `plans_enabled === 'false'`)
- `sourcesRoutes.ts` (`/api/sources`) — `GET /` resolved sources, public `GET /public-config` (cached **`VidPrime` (`https://vidprime.top`)** sole default embed config, served with **`Cache-Control: no-store, no-cache, must-revalidate, proxy-revalidate`** & **`Pragma: no-cache`**), admin `GET/PUT /config`, `GET /health`, `GET /test`
- `libraryRoutes.ts` (`/api/library`) — Purchases, My List, `GET/POST /progress` (Continue Watching `LIMIT 10`), Watch History
- `paymentRoutes.ts` (`/api/payments`, `/api/telegram/webhook`) — UPI config, payment request submission, `telegramWebhookHandler` (`approve_pay:` / `reject_pay:` + `/start`)
- `subscriptionRoutes.ts` (`/api/subscriptions`) — VIP subscription plans, status, request submission
- `watchPassRoutes.ts` (`/api/watch-passes`) — Time-based Watch Pass plans, status, request submission
- `monetizationRoutes.ts` (`/api/monetization`) — Public & admin monetization config
- `adminRoutes.ts` (`/api/admin`) — Settings, paginated split catalog `GET /content` (`page`, `limit`, `totalCount`, `type`, `search`), `GET /tmdb-directory`, `POST /import-catalog`, `GET/PUT /home-curation`, `POST /home-curation/shuffle`, `POST /home-curation/hero-shuffle`, `POST /home-curation/trending-top3-rotate`, `GET/PUT /spotlights`, `PATCH /spotlights/:index/auto-rotate`, `POST /spotlights/:index/rotate-now`, `POST /reset-financials` (financial tables only), `GET /enrichment-status`, `POST /enrichment-reset`, `POST /sync-tmdb-metadata`, ads library, `/api/admin/telegram/*` (`GET/POST/DELETE /config`, `POST /test`)
- `webhookRoutes.ts` (`/api/webhooks`) — VCDN async transcoding webhook

## Services (`backend/src/services/`)
- `vidlinkApiService.ts` — Ad-free VidLink direct JSON `/api/b/` resolver (`xsalsa20Poly1305Easy` + Go WASM token generator) extracting unlocked 1080p/2160p H.264 MP4/HLS streams & captions (no iframes, no ads)
- `movieBoxService.ts` — TypeScript port of `mesamirh/MovieBox-Tui`'s `moviebox` HTTP API + HMAC-MD5 request signing engine reading dynamic Admin-configured domain pools & CDN Referer from `app_settings`
- `streamExtractorService.ts` — Ad-free live stream resolver running `vidlinkApiService.ts` + `movieBoxService.ts` in parallel, strictly prioritizing H.264/HLS streams over HEVC and returning direct CDN URLs cleanly
- `paymentRequestService.ts` — Unified transactional UPI approval (`approvePayment`, `rejectPayment`) across `MOVIE`, `SERIES`, `WATCH_PASS`, `SUBSCRIPTION` with stackable expiry extension onto active subscriptions/passes
- `telegramService.ts` — DB-first Telegram credentials (`app_settings`), default startup seeding, `setWebhook`, `sendPaymentAlert`, `answerCallbackQuery`, `updateMessageStatus`
- `metadataEnricherWorker.ts` — Autonomous 24/7 1-minute scheduler enriching 1 unchecked title per minute via TMDB (`append_to_response=credits,videos,release_dates/content_ratings`), syncing seasons/episodes, storing rich `extra_json` and tracking status in `metadata_enrichment_checklist`
- `homeCurationService.ts` — Persists curated Home row order, category `hidden` visibility flags, `mainHeroId` (`home_hero_id` / `is_hero` without clobbering Main Hero on unrelated row saves), strictly 6-item Hero Banner pinned IDs, `heroAutoRotate24h`, `heroShuffleMode` (`'imdb_top_100' | 'random'`), `trendingTop3AutoRotate24h` / `trendingTop3Ids` (#1–#3 IMDb Top 3 modern `>= 2016` non-serial rotation), lazy/scheduled 24h auto-rotation, and shuffle seeds in `app_settings` (`home_curation_config`)
- `catalogSyncService.ts` — TMDB-driven `expandCatalogTo2000`, `importCustomCatalog` (configurable type/count/years/region), `expandLatestIndianCatalog` (2022–2026 Indian Web Series & Bollywood/Regional movies), `syncAllTmdbMetadata`, and `getTmdbDirectory`
- `errorLogService.ts` — Private developer-only internal error logger writing server & player/client failures to `backend/logs/error_log.log` and root `error_log` (never exposed publicly)
- `mediaService.ts`, `contentService.ts`, `adminService.ts`, `subscriptionService.ts`, `watchPassService.ts`, `libraryService.ts`
