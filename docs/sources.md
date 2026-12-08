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
   - **Health Check Path**: `/api/health`
4. Add environment variables on the **TMDB-Embed-API** Render service:
   - `ENABLE_PROXY=true` (ensures streams are returned pre-proxied with required upstream headers intact)
   - `PORT=3000` (match your container's expected port if not hardcoded in Dockerfile)
   - `TMDB_API_KEY=<your-tmdb-v3-api-key>` (if required by your TMDB-Embed-API container)
5. Deploy and copy the resulting Render URL, e.g. `https://flopshow-api.onrender.com`.

> **Public API Note**: `https://flopshow-api.onrender.com` exposes public unauthenticated `/api/streams/*` and `/api/health` endpoints. Dead `SOURCE_API_KEY` env/header code has been removed.

---

## 3. Required Environment Variables on FLOPSHOW

Set these environment variables on your **FLOPSHOW Backend** service in Render (and locally in `.env` based on `.env.example`):

| Variable | Required | Description |
| --- | --- | --- |
| `SOURCE_API_URL` | Optional (Defaults to `https://flopshow-api.onrender.com`) | Base URL of your Render TMDB-Embed-API Docker service (no trailing slash). Hardcoded default in `backend/src/config/env.ts` so Render works out-of-the-box. |
| `TMDB_API_KEY` | Recommended | Used by FLOPSHOW backend catalog/metadata services. |
| `DATABASE_URL` | Prod Yes | PostgreSQL connection URL (migration `022_drop_legacy_streaming_sources` drops old `content_provider_mappings` and `vcdn_*` columns automatically on boot). |
| `VITE_API_BASE_URL` | Frontend | Static site env var pointing to FLOPSHOW backend URL (configured in `render.yaml`). |

> Note: Source Engine v2 always passes `ENABLE_PROXY=true` when requesting `/api/streams/movie/{tmdbId}` or `/api/streams/series/{tmdbId}` from `SOURCE_API_URL`.

---

## 4. Cron Keep-Alive Ping (Prevent Render Spin-Down)

Render Free web services sleep after 15 minutes of inactivity, causing 30–60s cold starts on the first playback request.

### Option A — Render Cron Job (Recommended if using Render paid cron)

Create a Render **Cron Job** with schedule `*/10 * * * *` and command:

```bash
curl -fsS https://flopshow-api.onrender.com/api/health && curl -fsS https://flop-show-4a14.onrender.com/api/health
```

### Option B — External Free Pinger (e.g., cron-job.org / UptimeRobot)

Configure two HTTP `GET` monitors every **10 minutes** (timeout `10s`):

1. `https://flopshow-api.onrender.com/api/health`
2. `https://flop-show-4a14.onrender.com/api/health`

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
   - Restore legacy `VCDN_*` variables in Render Dashboard if reverting to pre-v2 code, and optionally remove `SOURCE_API_URL`.

---

## 7. Live Provider Self-Test (`npm run sources:check`)

Run the live check script at any time to verify actual stream playability across TMDB `278` (movie), `1399` (`tv` S1E1), and `27205` (movie), and persist fresh `lib/sources/last-known-good.json` entries:

```bash
npm run sources:check
```

The command grades real media payloads (`PLAYS` / `PAGE_ONLY` / `BLOCKED` / `DEAD`) and exits non-zero if `4khdhub` / direct API providers fail or guaranteed fallback iframes (`vixsrc`, `vidlink`) are missing.

---

## 8. Playability Table & Final Chain Order

### Live Playability Table (`scripts/diagnose-sources.ts`)

| Provider | Type | Movie 278 | TV 1399 s1e1 | Movie 27205 | Overall | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `4khdhub` | API Direct | `PLAYS` | `BLOCKED` | `PLAYS` | `PLAYS` | Returns playable `206 video/x-matroska` streams (`HubCloud` / `Pixeldrain`) |
| `vidlink` (API) | API Direct | `BLOCKED` | `BLOCKED` | `BLOCKED` | `BLOCKED` | Returned HTTP `500`/`429` on upstream proxy |
| `streamflix` | API Direct | `PAGE_ONLY` | `PAGE_ONLY` | `PAGE_ONLY` | `PAGE_ONLY` | `count: 0, streams: []` |
| `dahmermovies` | API Direct | `PAGE_ONLY` | `PAGE_ONLY` | `PAGE_ONLY` | `PAGE_ONLY` | `count: 0, streams: []` |
| `vaplayer` | API Direct | `PAGE_ONLY` | `PAGE_ONLY` | `PAGE_ONLY` | `PAGE_ONLY` | `count: 0, streams: []` |
| `vixsrc` | Browser Iframe | `DEAD` (Node) | `DEAD` (Node) | `BLOCKED` (CF) | Browser `PLAYS` | Cloudflare blocks server calls; removed from server list and built locally as browser iframe |
| `vidlink` (Iframe) | Browser Iframe | `PAGE_ONLY` | `PAGE_ONLY` | `PAGE_ONLY` | Browser `PLAYS` (ads) | Plays in browser with banner ads -> strictly last position |
| `vidsrc` (`vidsrc.pm`) | Browser Iframe | `PAGE_ONLY` | `PAGE_ONLY` | `PAGE_ONLY` | `PAGE_ONLY` | HTTP 200 HTML shell |
| `2embed` | Browser Iframe | `PAGE_ONLY` | `PAGE_ONLY` | `PAGE_ONLY` | `PAGE_ONLY` | HTTP 200 HTML shell |
| `videasy` | Dropped | — | — | — | `DEAD` | Browser testing showed dead playback; dropped completely |

### Final Playback Chain Order
1. **Direct `hls`/`mp4`** from server-side `PLAYS` providers (`4khdhub` via `${SOURCE_API_URL}`) — zero ads.
2. **`vixsrc` local iframe** (`https://vixsrc.to/movie/{tmdbId}` / `/tv/{tmdbId}/{season}/{episode}`) — built locally in `lib/sources/providers.ts` (`isFallback: true`, `credentialless`, `sandbox="allow-scripts allow-same-origin allow-presentation allow-forms"`).
3. **`vidlink` local iframe** (`https://vidlink.pro/movie/{tmdbId}` / `/tv/{tmdbId}/{season}/{episode}`) — strictly **last position** (`isFallback: true`, tagged with `"ads"` + `"Fallback server"` chips in `ServerSwitcherBar`).

`buildGuaranteedFallbackIframes` reads `lib/sources/last-known-good.json` and only emits players verified within the last 24 hours.

---

## 9. Bandwidth & Proxy Cost Guide (Render Free Tier)

- **Render Free Tier Bandwidth Cap**: **100 GB / month** outbound per web service.
- **When `ENABLE_PROXY=true` is enabled** on `flopshow-api.onrender.com`, every video segment (`/m3u8-proxy` and `/ts-proxy`) flows through the Render service:
  - **Estimated Bandwidth per 1,000 Movie Views**:
    - At 720p (~1.5 GB/movie): **~1,500 GB per 1,000 views**
    - At 1080p (~2.5–3.5 GB/movie): **~2,500 – 3,500 GB per 1,000 views**
    - At 100 GB/month free tier, ~30–40 full 1080p proxied views will exhaust the monthly quota.
- **When to turn the proxy off**:
  - Set `ENABLE_PROXY=false` (or switch to iframe-first / `direct-only` with unproxied CDN URLs) once traffic approaches **70–80% of Render's 100 GB monthly limit**, or after placing a dedicated edge worker/CDN proxy in front.
- **How to put Cloudflare in front to rate-limit**:
  1. In Cloudflare DNS, add a proxied **CNAME** record (orange cloud ON), e.g., `api.yourdomain.com -> flopshow-api.onrender.com`, and point `SOURCE_API_URL` to `https://api.yourdomain.com`.
  2. Under **Security -> WAF -> Rate limiting rules**, create a rule matching `/api/streams/*`, `/m3u8-proxy*`, and `/ts-proxy*` (e.g., threshold `60 requests / 10 seconds` per IP, action: `Block` or `Managed Challenge`) to prevent scraping/hotlinking.
  3. Under **Caching -> Cache Rules**, cache `/api/streams/*` JSON responses for **5–10 minutes** at the edge to cut upstream provider scrapes and Render CPU load.

