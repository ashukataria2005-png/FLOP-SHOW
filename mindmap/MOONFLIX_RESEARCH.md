# Moonflix / Peachify Streaming Architecture Research (`/mindmap/MOONFLIX_RESEARCH.md`)

Researched live on 2026-12-15 against `https://peachify.net`, `https://player.moonflix.website`, Moonflix internal stream APIs, and secondary embed servers (`Nitno`, `Ranger`, `Hexon`, `Filem`).

---

## 1. Wrapper vs Standalone Player Discovery

- **`peachify.net`** (`peachify-v5.9`) is a thin HTML wrapper shell (`6,461` bytes) around **`https://player.moonflix.website`**:
  - Wrapper routes: `https://peachify.net/embed/movie/{tmdbId}` and `https://peachify.net/embed/tv/{tmdbId}/{season}/{episode}`.
  - Inside `peachify.net`: renders `<iframe id="player" src="https://player.moonflix.website/tv/{tmdbId}/{season}/{episode}" sandbox="allow-scripts allow-same-origin" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="no-referrer">` with transparent anti-hijack shield overlays.
- **`player.moonflix.website`** standalone probes across 3 header profiles (`NO_REFERER`, `Referer: https://peachify.net/`, `Origin: https://mystakeindia.com`):
  - **All 3 returned `HTTP 200`** (`4,561` bytes), `X-Frame-Options: null`, `Content-Security-Policy: frame-ancestors *`.
  - Conclusion: `player.moonflix.website` loads cleanly **standalone** without needing `peachify.net` as a wrapper, though `peachify.net` proves stripping `allow-popups` via `sandbox="allow-scripts allow-same-origin allow-presentation"` blocks Moonflix's `<script src="https://llvpn.com/tag.min.js">` popup script when rendered as an iframe.

---

## 2. Exact URL Patterns & Query Parameters (`player/core.js`)

Supported URL formats parsed by `resolveAndPlay()` in `core.js:1562-1607`:
1. Movie: `https://player.moonflix.website/movie/{tmdbId}`
2. TV Show: `https://player.moonflix.website/tv/{tmdbId}/{season}/{episode}` or `/tv/{tmdbId}/S{season}/E{episode}`
3. Query fallback: `https://player.moonflix.website/?tmdb={tmdbId}&type=movie|tv&s={season}&e={episode}`
4. Audio language query overrides in downstream/sub-players: `player/core.js` runs Cloudflare `/cdn-cgi/trace` country detection (`COUNTRY_AUDIO_PREFERENCES.IN = ['hi', 'en']`) and selects Hindi audio tracks automatically via `applyLocationBasedAudio(hls)`.

---

## 3. Upstream Stream API & Server Map (`player/media.js` & `player/servers.js`)

| Role | Host / Endpoint | Movie Route | TV Route | Live Probe Result | Required Headers / Notes |
| --- | --- | --- | --- | --- | --- |
| **Primary Stream API** | `https://moon2377-001-site1.itempurl.com/api/stream` | `?tmdb={id}&type=movie` | `?tmdb={id}&type=tv&s={s}&e={e}` | `200 OK` JSON (returns `.m3u8` master playlist on `orion` CDN); `404` `{available:false, reason:"no_source"}` when missing | `User-Agent` (optional `Referer: https://embed.filmu.in/`). Returns `acao: https://player.moonflix.website` when `Referer: https://embed.filmu.in/` sent; browser direct fetches from custom origins must use backend proxy or server extraction. |
| **Backup Stream API** | `https://vidzy-0aej.onrender.com/api/stream` | `?type=movie&tmdb={id}` | `?type=tv&tmdb={id}&s={s}&e={e}` | `403 Forbidden` directly without warm origin/Cloudflare | `Referer: https://player.vidzee.wtf/` |
| **HLS CDN (`rousav.tech`)** | `gzip.rousav.tech` / `img.rousav.tech` | Direct `.m3u8` URL returned by Stream API | Direct `.m3u8` URL returned by Stream API | `200 OK` with **`Access-Control-Allow-Origin: *`** on manifests & `.js`/`.png` MPEG-TS segments | **Important**: `img.rousav.tech` appends `?api_key=...` query token on master playlist and requires `?api_key=...` preserved on `track_hindi.m3u8` and segment URLs! In master playlists, English is often `DEFAULT=YES` and Hindi (`LANGUAGE="hin"`) is `DEFAULT=NO`, so backend manifest rewriting flips Hindi `DEFAULT=YES,AUTOSELECT=YES`. |
| **Nitno (Clean HLS Iframe)** | `https://vidout.pages.dev` | `/movie/{tmdbId}` | `/tv/{tmdbId}/S{s}/E{e}` | `200 OK`, `Access-Control-Allow-Origin: *`, `XFO: null`, zero popup ad scripts | Uses `cdn-cgi/trace` Hindi auto-select (`IN -> ['hi', 'en']`). Rejects top-level window (redirects to `google.com` if `window.top === window.self`). Designed strictly for `<iframe>`. |
| **Ranger** | `https://rozgarlelo.modiplay.xyz` | `/embed/tmdb/movie?id={tmdbId}` | `/embed/tmdb/tv?id={tmdbId}&s={s}&e={e}` | `200 OK`, `XFO: null`, zero `<script src>` popup tags | Wraps secondary mirrors (`multimoviesshg.com`, `vidara.to`, `minochinos.com`). |
| **Hexon** | `https://nxsha.space` | `/embed/movie/{tmdbId}` | `/embed/tv/{tmdbId}/{s}/{e}` | `200 OK`, `XFO: null`, Next.js embed shell | Clean secondary server when Nitno/Ranger unavailable. |
| **Filem (SKIP / Last Resort)** | `https://embed.filmu.in` | `/movie/{tmdbId}` | `/tv/{tmdbId}/{s}/{e}` | `301` redirect -> `https://vidly.pro/...` | Excluded from primary Hindi rotation; keep disabled/last-resort only. |
| **Moonflix CF Proxy** | `https://player.moonflix.info/proxy/any` | — | — | `429` Cloudflare rate-limit HTML under automated fetches | Do NOT rely on `player.moonflix.info` in backend; implement first-party FLOPSHOW manifest/proxy endpoints `/api/sources/moonflix/*` instead. |

---

## 4. Verified Title Probes (2026-12-15)

- **TMDB `93405` (Squid Game S1E1, TV)**:
  - Stream API -> `200 OK`, `sources[0].url = https://gzip.rousav.tech/tvshows/5f0ec1be5db6ade6da17/index.m3u8` (`server: "orion"`, `quality: "1080p"`).
  - Audio tracks in master playlist: `#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aac",LANGUAGE="hin",NAME="9. Hindi",DEFAULT=NO,URI="track_hindi.m3u8"` + English (`DEFAULT=YES`), Tamil, Telugu, etc.
  - `track_hindi.m3u8` & segment `track_hindi/00000.js`: `200 OK`, `Access-Control-Allow-Origin: *`, `Content-Type: video/mp2t`.
- **TMDB `71446` (Money Heist S1E1, TV)**:
  - Stream API -> `200 OK`, `sources[0].url = https://gzip.rousav.tech/tvshows/ca8045e2c386fc1da241/index.m3u8`.
  - Audio tracks: `#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aac",LANGUAGE="hin",NAME="6. Hindi",DEFAULT=NO,URI="track_hindi.m3u8"`.
- **TMDB `27205` (Inception, Movie)**:
  - Stream API -> `200 OK`, `sources[0].url = https://img.rousav.tech/media/1cc3cc40a75d4052a788/index.m3u8?api_key=...`.
  - Audio tracks: `#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aac",LANGUAGE="hin",NAME="2. Hindi",DEFAULT=NO,URI="track_hindi.m3u8"`.
  - Preserving `?api_key=...` query params on `track_hindi.m3u8` & `track_hindi/00000.png` returns `200 OK`, `Access-Control-Allow-Origin: *`.
- **TMDB `1399` (Game of Thrones S1E1, TV)**:
  - Stream API -> `200 OK`, `sources[0].url = https://gzip.rousav.tech/tvshows/ee3c2a52662960708707/index.m3u8`.
  - Audio tracks: includes Hindi (`track_hindi.m3u8`), Telugu, English, Tamil, Kannada.
- **TMDB `99999999` (Non-existent Movie)**:
  - Stream API -> `404` `{ "available": false, "reason": "no_source", "sources": [] }`.

---

## 5. Production Proxy Architecture (No CORS Errors, No Popups, Zero SSRF)

### Express Backend Proxy (Recommended & Implemented in `backend/src/routes/moonflixProxyRoutes.ts`)
1. `POST /api/sources/moonflix/resolve` (`requireAuth`, `streamAuthorizeRateLimiter`):
   - Queries `moon2377-001-site1.itempurl.com/api/stream` (and parses master `.m3u8` `#EXT-X-MEDIA:TYPE=AUDIO`) + checks server priority (`Nitno` -> `Ranger` -> `Hexon`, skipping `Filem`).
   - Returns `{ available, hasHindi, hasOriginal, audioLanguages, selectedAudio, serverUsed, hlsUrl, proxiedManifestUrl, embedUrl, servers, checkedAt }`.
   - Distinguishes upstream failure/timeout (returns `upstreamError: true` -> triggers short cooldown, does **NOT** write `{ hasHindi: false }`) vs valid upstream check without Hindi.
2. `GET /api/sources/moonflix/manifest` (signed `token` / `playbackToken` HMAC verification + strict SSRF host allowlist):
   - Fetches upstream master/variant `.m3u8` with `Referer: https://embed.filmu.in/` & browser `User-Agent`.
   - Rewrites `#EXT-X-MEDIA:TYPE=AUDIO` so `hin`/`hi`/`hindi` becomes `DEFAULT=YES,AUTOSELECT=YES` (demoting `eng` to `DEFAULT=NO`).
   - Resolves every relative URI against the upstream `.m3u8` base URL preserving `?api_key=...` query tokens, routing non-CORS hosts or sub-playlists cleanly while emitting `Access-Control-Allow-Origin: *`.

### Optional Reference Cloudflare Worker Snippet (If Edge Offloading Needed)
```js
const ALLOWED_HOSTS = new Set(['gzip.rousav.tech', 'img.rousav.tech', 'moon2377-001-site1.itempurl.com']);
export default {
  async fetch(request) {
    const u = new URL(request.url).searchParams.get('url');
    if (!u) return new Response('Missing url', { status: 400 });
    const target = new URL(u);
    if (target.protocol !== 'https:' || !ALLOWED_HOSTS.has(target.hostname)) {
      return new Response('Forbidden host', { status: 403 });
    }
    const res = await fetch(target.toString(), {
      headers: {
        'User-Agent': 'Mozilla/5.0',
        'Referer': 'https://embed.filmu.in/',
        'Origin': 'https://player.moonflix.website',
      },
    });
    const headers = new Headers(res.headers);
    headers.set('Access-Control-Allow-Origin', '*');
    return new Response(res.body, { status: res.status, headers });
  },
};
```
