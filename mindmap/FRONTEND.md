# FLOPSHOW Frontend Map (`src/`)

## Global State & API Client
- `src/context/AppContext.tsx` — Central `useApp()` provider:
  - Auth session (`user`, `isAuthenticated`, `login`, `signup`, `logout`)
  - Catalog & stale-while-revalidate cache (`flopshow_catalog_cache_v1`)
  - First-party Admin Ads config (`adsConfig`, `flopshow_ads_config_v1`)
  - **Silent Background Auto-Sync** (`25s` interval + `visibilitychange`) refreshing `/settings`, `/content/ads`, `/content/home-curation`, `/sources/public-config`, and `/content` cleanly without spinners, scroll resets, or playback interruption
  - Watch progress & Continue Watching cache (`flopshow_continue_watching_v1`)
  - Monetization & Plans master switch (`plansEnabled`, `canWatch`, `monetizationMode`, `activeSubscription`, `userWatchPasses`)
  - Player orchestration (`startPlaying`, `playTrailer`, `closePlayer`, `activeMediaSource`)
- `src/services/api.ts` — Typed REST client routing production directly to `https://flop-show-1.onrender.com/api` (avoiding static-site `/api` rewrite failures, `/api/api` deduplication, `credentials: 'omit'` with JWT Bearer tokens, HTML fallback detection, exact HTTP error surfacing) (`api.auth`, `api.content`, `api.media`, `api.stream`, `api.library`, `api.payments`, `api.subscriptions`, `api.watchPasses`, `api.admin.*`, `api.admin.telegram.*`)

## Viewer Pages (`src/pages/`)
- `src/pages/DiscoverPage.tsx` — Homepage with deterministic **6-hour bucket hero rotation** (`releaseYear >= 2024` only) visible on mobile & desktop above Continue Watching, strictly **capped to 6 Hero posters** (honoring Admin **24H Auto-Rotation** + **IMDb Top 100 / Random Shuffle** overrides via `/api/content/home-curation`), **strictly Indian origin filtering** (`isStrictlyIndianOrigin` excluding anime/foreign titles from `"New Indian Releases"` and `"Latest Indian Web Series"` with **zero overlap** between them), **Trending #1 → #2 → #3 front placement**, **Admin Hide/Unhide category rail gating** (`hidden`), and **Continue Watching capped to latest 10 items** sorted by `updatedAt DESC` whose card click opens **`DetailsPage`**
- `src/pages/DetailsPage.tsx` — Movie/Series details, clean `"Back"` button (`z-index: 50`), **click-to-play gating (`hasStartedPlayback` defaulting `false`)** rendering backdrop/poster + centered Play icon button until explicit tap on Center Play, Watch now/Resume CTA, or Episode card (zero auto-play/prefetch/ads on page load), **First-party `AdPreroll`** scoped inside the player box (`position: absolute; inset: 0; z-index: 40`), **`VidLink` sole default embed + optional Priority 0 direct stream override** (no server switcher UI or slow-server banners), **Portrait-first → Fullscreen Landscape → Hardware Back/Exit-Fullscreen restores Portrait & stops playback back to banner**, 15s live watch-progress tracking, full rich **`More Details`** tab, and Indian-first More Like This recommendations
- `src/pages/SearchPage.tsx` — Search bar (supports `?q=` / drawer `q:` prefill + `tmdb_id` match), filters, and unified catalog suggestions (purchased & Continue Watching prioritized first)
- `src/pages/PlansPage.tsx` — 3 **single-open collapsible dropdown accordions** (`Single Title`, `Watch Pass`, `VIP Plans` — all start collapsed by default and expanding one automatically collapses any other) with compact cards
- `src/pages/LibraryPage.tsx` — My Library (`All`, `My Purchases`, `My Passes`) with `Renew` actions and clean live remaining-time pills (`2d 14h left`, `5h 25m left`, `42m left`) with final-hours red alert (`<= 6h` for 24H, `<= 24h` for 3D, `<= 48h` for 7D+/VIP, pulsing when `<= 1h`)
- `src/pages/ProfilePage.tsx` — Account profile, **compact episode-style My Saved List / Watchlist rows** (thumbnail + title/year + Watch/Remove buttons), `Promo Codes` shortcut (`bonus`), Preferences & Password Settings
- `src/pages/BonusHubPage.tsx` — Promo Codes & Rewards (`Active`, `Expired`, `Used` tabs, compact Claimable Welcome Offers, Plan/Movie-Series selector → `Continue` → UPI Payment)

## Navigation & Home Components
- `src/components/common/Logo.tsx` — Always-active clickable brand logo (`z-index: 1200`, `pointer-events: auto !important`, animated sub-layers `pointer-events: none`), instantly dismisses open drawers/modals/player and jumps to `/` Home top
- `src/components/common/ApkDownloadFab.tsx` — Exports `HeaderApkDownloadButton` rendered via single click at the **far right end of `Header` (next to Profile avatar)** opening a `z-index: 9999` portal confirmation modal with **2-Step Install Trust Guide** ("Install unknown apps" + Play Protect "More details → Install anyway") and downloading `MyStakeIndia.apk` directly via `/api/app/download-apk` without opening GitHub
- `src/components/home/ContentSection.tsx` & `src/components/cards/ContentCard.tsx` — Memoized (`React.memo`) horizontal rail capped at `24` cards/row for instant `<16ms` Home/Back rendering
- `src/components/navigation/Header.tsx` — Clean top bar (`z-index: 1100`) with always-active `Logo` on the left, compact desktop nav links (`13.5px`), mobile search button, plan pill, profile avatar, and `HeaderApkDownloadButton` on the far right end
- `src/components/navigation/BottomNav.tsx` — Mobile bottom nav with **leftmost Hamburger `Menu` toggle** (`toggleMobileMenu`), followed by `Discover`, `All Plans`, `My Library`, `Profile` (`Search` removed; `touch-action: manipulation`, safe-area padding)
- `src/components/navigation/MobileMenu.tsx` — Slide-out mobile drawer (`90ms`–`110ms` GPU `transform`/`opacity` transitions) with full background body/html scroll & touch lock, compact navigation links (`13.5px`), Search Bar (`15px`) with clear `X` toggle, and **Live Instant Search Suggestions** (automatically hides navigation links, upgrade banner & Community footer while typing and opens clicked match directly in `DetailsPage`)
- `src/index.css` — Global `touch-action: manipulation;` on `html, body, button, a, [role="button"]`, snappy `90ms`/`110ms` `--transition-fast` / `--transition-normal` (`cubic-bezier(0.2, 0, 0, 1)`)
- `src/components/cards/ContentCard.tsx` — Catalog poster card with hover/touchstart `prefetchItemDetails(item.id)` and `110ms` GPU transform
- `src/components/home/HeroBanner.tsx` — Multi-slide hero banner strictly capped at **6 slides** (`.slice(0, 6)`)
- `src/components/home/Top10Row.tsx` — Top 10 ranked poster carousel
- `src/components/home/TelegramPromoCard.tsx` — Compact community Telegram banner
- `src/components/cards/ContentCard.tsx` — Catalog poster card with badges

## Video Player (`src/components/player/`)
- `src/components/player/MediaPlayer.tsx` — Primary full-screen player launching in Portrait mode (entering Landscape only on Fullscreen click, restoring Portrait & stopping on fullscreen exit), MovieBox MP4 + HLS + Multi-Audio + VTT Subtitles + First-party Admin `AdPreroll` + Orientation + Zoom + Cast (no server switcher UI)
- `src/components/player/VideoPlayer.tsx` — Context-bound player overlay
- `src/components/player/AdPreroll.tsx` — Pre-roll ad countdown & sponsor fallback
- `src/components/player/core/MediaPlayerContainer.tsx` & `PlayerControls.tsx` — Core player container & control bar (`ServerSwitcherBar.tsx` intentionally returns `null`)
- `src/components/player/hooks/useHlsPlayer.ts` — `hls.js` + audio/quality track switching
- `src/components/player/hooks/usePopupBlocker.ts` — Anti-popup guard + `togglePlayerOrientation` / `enterLandscapeFullscreen`
- `src/utils/audioTracks.ts` — `formatAudioTrackLabel`, `mapHlsAudioTracks`, `mapNativeVideoAudioTracks`
- `src/utils/mediaUrl.ts` — URL classification (`isHlsStreamUrl`, `isDirectMediaStreamUrl` supporting worker-proxied MP4/HLS, `parseEmbedUrl`, `canBrowserPlayHevc`, dynamic domain/fallback config storage)
- `src/utils/movieBoxCrypto.ts` & `src/utils/movieBoxBrowser.ts` — Pure-TS MD5/HMAC signing & direct browser CORS MovieBox H5 + Mobile resolver using dynamic Admin-configured domains and optional Cloudflare Worker relay (`cloudflare-worker/moviebox-proxy.js`) with zero ads

## Admin Pages (`src/pages/admin/`)
- `src/pages/admin/AdminLayout.tsx` — Admin sidebar / hamburger layout (`PURCHASES` includes `Verify Payments`, `UPI Settings`, `Telegram Bot`)
- `src/pages/admin/AdminDashboardPage.tsx` — Revenue & platform overview
- `src/pages/admin/AdminPaymentsPage.tsx` — Pending/approved UPI payment verification
- `src/pages/admin/AdminUpiSettingsPage.tsx` — UPI ID & approval mode config
- `src/pages/admin/AdminTelegramBotPage.tsx` — DB-driven Telegram Bot credentials, webhook health, test alert & disconnect
- `src/pages/admin/AdminSettingsPage.tsx` — Currency & platform settings, **Plans & Monetization System (ON/OFF)** toggle, Theme, **VidLink Source Engine Manager** (`SourceEnginePanel`), **Socials & Community** (containing social links + **Support Contact Email** only), **MovieBox & Stream Domains**, & link to financial-only **`AdminResetPage.tsx`** (all catalog titles 100% preserved — never deleted)
- `src/pages/admin/AdminPlansPricingPage.tsx`, `AdminWatchPassPage.tsx`, `AdminMonetizationPage.tsx` — Pricing & pass management
- `src/pages/admin/AdminContentPage.tsx` — **Split `Movies` vs `Web Series` tabs with 30-per-page server pagination**, 24/7 TMDB Enricher worker checklist bar, customizable **`Import Catalog` modal**, searchable **`TMDB ID Directory`**, **`Sync Real TMDB Metadata`**, & Priority 0 **`Custom Direct Stream URL (.m3u8 / .mp4 / Embed)`** input on Movie/Episode editor (`AdminContentEditorPage.tsx`, `AdminQuickAddPage.tsx`, `AdminIngestionPage.tsx`, `AdminAdsPage.tsx`)
- `src/pages/admin/AdminHomeCurationPage.tsx` — Standalone **`Home Rows & Shuffle`** curator (`/admin/home-curation`) & **`AdminHeroPage.tsx`** strictly capping Hero Banners to **6 posters**, adding **Hide/Visible toggle per Home category**, **Trending #1–#3 24H IMDb Top 3 Auto-Rotation**, **24-Hour Hero Auto-Rotation toggle**, **IMDb Top 100 vs Random Shuffle Pool mode**, and **`AdminSpotlightPage.tsx`** with **per-slot 24-Hour Auto-Rotation toggles** & non-duplicate replacement
- `src/components/player/AdPreroll.tsx` — First-party pre-roll ad component rendered with **`position: absolute; inset: 0; width: 100%; height: 100%; z-index: 40`** strictly inside the video player box (`DetailsPage` `.details-hero-container` or `MediaPlayer`), leaving the player Back button accessible at `z-index: 50` above it
- `src/components/player/hooks/usePopupBlocker.ts` — Intercepts `window.open`, click-hijack `_blank` anchors (preserving `data-first-party-ad="true"`), and iframe blur pop-under attempts in both `MediaPlayer` and `DetailsPage`
- `android-app/` (`MainActivity.kt`, `app/build.gradle`, `AndroidManifest.xml`, `res/xml/file_paths.xml`) & `.github/workflows/build-apk.yml` — Live full-screen Android WebView wrapper (`MyStakeIndia`) locked Portrait by default (`SCREEN_ORIENTATION_PORTRAIT`), switching to `SCREEN_ORIENTATION_SENSOR_LANDSCAPE` only on `onShowCustomView` fullscreen and restoring Portrait + dispatching `flopshow:exit-fullscreen-stop` on `onHideCustomView` / hardware Back, signed with permanent V1/V2/V3 release keystore (`android-app/keystore/mystakeindia-release.jks`), dark **`SwipeRefreshLayout`** pull-to-refresh (`customView == null && webView.scrollY == 0`), **Native In-App OTA Self-Updater** checking `/api/app/version` on launch and downloading/installing `updates/MyStakeIndia.apk` in-place via `FileProvider` (`ACTION_VIEW`), Chrome Mobile UA (`; wv` stripped), sub-frame embed allowance while blocking top-level ad hijacks & `onCreateWindow` popups; CI builds versioned release APK (`apk-version.json` + `MyStakeIndia.apk`) into `public/downloads/` & `backend/public/downloads/` (`[skip ci]`) and publishes to `apk-latest` Release
