# FLOPSHOW Source Engine v2 — Deployment & Operations Guide

Source Engine v2 replaces all legacy direct scrapers, VCDN uploaders, and ad-laden third-party embeds with a clean, server-side stream resolver backed by your self-hosted **TMDB-Embed-API** Docker service.

---

## 1. Architecture Overview

1. **Central Provider Config (`lib/sources/providers.ts`)**: Holds provider metadata, base URLs, default priorities, strategy (`direct-only` | `direct-then-iframe` | `iframe-only`), and shared TypeScript contracts (`NormalizedSourceItem`, `SourceEngineConfig`, `ProviderConfig`). No provider URLs are hardcoded elsewhere.
2. **Server-Side Resolver (`backend/src/routes/sourcesRoutes.ts` & `backend/src/services/sourceEngineService.ts`)**:
   - Exposes `GET /api/sources?tmdbId=&type=movie|tv&season=&episode=`
   - Enforces catalog watch/entitlement rules before resolving streams.
   - Calls `${SOURCE_API_URL}/api/streams/{type}/{tmdbId}?season=&episode=&ENABLE_PROXY=true` with server-side `SOURCE_API_KEY` headers (`Authorization: Bearer ...` and `x-api-key`). The key is never returned to the browser.
   - Filters disabled providers and streams below `720p`, de-duplicates by URL, sorts by Admin-configured priority and strategy, drops dead URLs via `HEAD` (with `Range: bytes=0-0` fallback on `405`/`501`) using a 4-second timeout, and caches results in memory for **10 minutes**.
3. **Player Wiring (`src/components/player/MediaPlayer.tsx` & `src/context/AppContext.tsx`)**:
   - Plays `hls` via dynamically imported `hls.js` and `mp4` directly in `<video>`.
   - Renders `iframe` fallbacks only with strict popup-blocking attributes:
     `sandbox="allow-scripts allow-same-origin allow-presentation allow-forms"` (no `allow-popups`), `allow="autoplay; fullscreen; encrypted-media; picture-in-picture"`, `allowFullScreen`, `referrerPolicy="origin"`, `loading="lazy"`.
   - Includes `<ServerSwitcherBar>` above the player and auto-advances on fatal error or 5-second frame stall with `"Server badal raha hai…"`.

---

## 2. Deploying TMDB-Embed-API on Render (Docker Service)

1. Fork or connect your `TMDB-Embed-API` repository to **Render**.
2. In the Render Dashboard, click **New + -> Web Service**.
3. Configure the service:
   - **Name**: `flopshow-source-api` (or any unique service name)
   - **Runtime**: `Docker` (uses the repository's `Dockerfile` and `Dockerfile` `EXPOSE` port)
   - **Instance Type**: Starter or Free (pair Free with the keep-alive cron below)
   - **Health Check Path**: `/health`
4. Add environment variables on the **TMDB-Embed-API** Render service:
   - `ENABLE_PROXY=true` (ensures streams are returned pre-proxied with required upstream headers intact)
   - `PORT=3000` (match your container's expected port if not hardcoded in Dockerfile)
   - `API_KEY=<strong-random-secret>` (optional, if your TMDB-Embed-API build enforces auth; must match `SOURCE_API_KEY` on FLOPSHOW backend)
   - `TMDB_API_KEY=<your-tmdb-v3-api-key>` (if required by your TMDB-Embed-API container)
5. Deploy and copy the resulting Render URL, e.g. `https://flopshow-source-api.onrender.com`.

---

## 3. Required Environment Variables on FLOPSHOW

Set these environment variables on your **FLOPSHOW Backend** service in Render (and locally in `.env` based on `.env.example`):

| Variable | Required | Description |
| --- | --- | --- |
| `SOURCE_API_URL` | Yes | Base URL of your Render TMDB-Embed-API Docker service (no trailing slash), e.g. `https://flopshow-source-api.onrender.com` |
| `SOURCE_API_KEY` | Optional | Shared secret sent server-side to `${SOURCE_API_URL}` (`x-api-key` and `Authorization: Bearer ...`). Never exposed to frontend. |
| `TMDB_API_KEY` | Recommended | Used by FLOPSHOW backend catalog/metadata services. |
| `DATABASE_URL` | Prod Yes | PostgreSQL connection URL (migration `022_drop_legacy_streaming_sources` drops old `content_provider_mappings` and `vcdn_*` columns automatically on boot). |
| `VITE_API_BASE_URL` | Frontend | Static site env var pointing to FLOPSHOW backend URL (configured in `render.yaml`). |

> Note: Source Engine v2 always passes `ENABLE_PROXY=true` when requesting `/api/streams/{type}/{tmdbId}` from `SOURCE_API_URL`.

---

## 4. Cron Keep-Alive Ping (Prevent Render Spin-Down)

Render Free web services sleep after 15 minutes of inactivity, causing 30–60s cold starts on the first playback request.

### Option A — Render Cron Job (Recommended if using Render paid cron)

Create a Render **Cron Job** with schedule `*/10 * * * *` and command:

```bash
curl -fsS https://flopshow-source-api.onrender.com/health && curl -fsS https://flop-show-1.onrender.com/api/health
```

### Option B — External Free Pinger (e.g., cron-job.org / UptimeRobot)

Configure two HTTP `GET` monitors every **10 minutes** (timeout `10s`):

1. `https://flopshow-source-api.onrender.com/health`
2. `https://<your-flopshow-backend>.onrender.com/api/health`

---

## 5. Admin Configuration & Live Verification

1. Log in to the FLOPSHOW **Admin Panel** -> **System Settings** -> **Source Engine v2 — Providers & Strategy**.
2. Choose **Default Source Strategy**:
   - `direct-only`: Plays only `hls` / `mp4` streams (zero iframes).
   - `direct-then-iframe`: Prefers `hls` / `mp4`, falls back to sandboxed `iframe` only if no direct source works.
   - `iframe-only`: Forces sandboxed `iframe` sources.
3. Drag providers (or use Up/Down arrows) to adjust resolution priority, toggle individual providers on/off, and click **Save Source Config**.
4. Click **Check Health** to inspect upstream status dots, and click **Test** on any provider to verify playback against the configured test TMDB ID (default `27205`) inside the Admin modal.

---

## 6. Exact Rollback Steps

If you ever need to revert Source Engine v2 back to `main`:

1. **Revert Code Deploy on Render**:
   - In Render Dashboard -> both Frontend (`flop-show-frontend`) and Backend services -> **Manual Deploy** -> select the last known good commit on `main` (before `feat/source-engine-v2` was merged), or switch the tracked branch back to `main`.
2. **Revert Git Branch Locally** (if `feat/source-engine-v2` was already merged to `main`):
   ```bash
   git checkout main
   git revert -m 1 <merge-commit-sha>
   git push origin main
   ```
   If `feat/source-engine-v2` has NOT been merged yet, simply keep `main` untouched:
   ```bash
   git checkout main
   ```
3. **Database Rollback Note**:
   - Migration `022_drop_legacy_streaming_sources` preserves all user accounts, purchases, subscriptions, `watch_history`, and `watch_progress`.
   - Before rolling back code that queries dropped `vcdn_*` or `content_provider_mappings` schema, restore your pre-deployment PostgreSQL/SQLite snapshot taken prior to deploying `feat/source-engine-v2`.
4. **Environment Variable Restore**:
   - Restore legacy `VCDN_*` variables in Render Dashboard if reverting to pre-v2 code, and optionally remove `SOURCE_API_URL` / `SOURCE_API_KEY`.
