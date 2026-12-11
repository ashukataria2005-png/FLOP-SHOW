# FLOPSHOW Frontend Map (`src/`)

## Global State & API Client
- `src/context/AppContext.tsx` — Central `useApp()` provider:
  - Auth session (`user`, `isAuthenticated`, `login`, `signup`, `logout`)
  - Catalog & stale-while-revalidate cache (`flopshow_catalog_cache_v1`)
  - Watch progress & Continue Watching cache (`flopshow_continue_watching_v1`)
  - Monetization & Plans master switch (`plansEnabled`, `canWatch`, `monetizationMode`, `activeSubscription`, `userWatchPasses`)
  - Player orchestration (`startPlaying`, `playTrailer`, `closePlayer`, `activeMediaSource`)
- `src/services/api.ts` — Typed REST client routing production directly to `https://flop-show-1.onrender.com/api` (avoiding static-site `/api` rewrite failures, `/api/api` deduplication, `credentials: 'omit'` with JWT Bearer tokens, HTML fallback detection, exact HTTP error surfacing) (`api.auth`, `api.content`, `api.media`, `api.stream`, `api.library`, `api.payments`, `api.subscriptions`, `api.watchPasses`, `api.admin.*`, `api.admin.telegram.*`)

## Viewer Pages (`src/pages/`)
- `src/pages/DiscoverPage.tsx` — Homepage with deterministic **6-hour bucket hero rotation** (`releaseYear >= 2024` only) visible on mobile & desktop above Continue Watching, pre-2000 clutter filtered out of Home feeds, prioritizing **Latest Indian Web Series & New Bollywood Movies (`2022–2026`)**, Top 10 row, Spotlights, Telegram promo card
- `src/pages/DetailsPage.tsx` — Movie/Series details, clean `"Back"` button, zero visible provider branding, 1-line network retry notice + silent `api.logs.reportClientError`, full real synced Seasons/Episodes list & movie runtimes, `>= 2000` Indian-first More Like This recommendations
- `src/pages/SearchPage.tsx` — Search bar (supports `?q=` / drawer `q:` prefill + `tmdb_id` match), filters, and unified catalog suggestions (purchased & Continue Watching prioritized first)
- `src/pages/PlansPage.tsx` — 3 exclusive accordions (`Single Title` split Movies/Series, `Watch Pass`, `VIP Plans`) with compact cards
- `src/pages/LibraryPage.tsx` — My Library (`All`, `My Purchases`, `My Passes`) with `Renew` actions and clean live remaining-time pills (`2d 14h left`, `5h 25m left`, `42m left`) with final-hours red alert (`<= 6h` for 24H, `<= 24h` for 3D, `<= 48h` for 7D+/VIP, pulsing when `<= 1h`)
- `src/pages/ProfilePage.tsx` — Account profile, Saved List, `Promo Codes` shortcut (`bonus`), Preferences & Password Settings
- `src/pages/BonusHubPage.tsx` — Promo Codes & Rewards (`Active`, `Expired`, `Used` tabs, compact Claimable Welcome Offers, Plan/Movie-Series selector → `Continue` → UPI Payment)

## Navigation & Home Components
- `src/components/common/Logo.tsx` — Always-active clickable brand logo (`z-index: 1200`, `pointer-events: auto !important`, animated sub-layers `pointer-events: none`), instantly dismisses open drawers/modals/player and jumps to `/` Home top
- `src/components/common/ApkDownloadFab.tsx` — Draggable circular Official App APK Download button (`localStorage` persisted position, confirmation modal, automatically hidden when Video Player, Checkout/Payment, WatchPass, or VIP Plans pages/modals are open)
- `src/components/home/ContentSection.tsx` & `src/components/cards/ContentCard.tsx` — Memoized (`React.memo`) horizontal rail capped at `24` cards/row for instant `<16ms` Home/Back rendering
- `src/components/navigation/Header.tsx` — Clean top bar (`z-index: 1100`) with always-active `Logo` on the left, desktop nav links, mobile search button, plan pill, and profile avatar (hamburger removed from top header)
- `src/components/navigation/BottomNav.tsx` — Mobile bottom nav with **leftmost Hamburger `Menu` toggle** (`toggleMobileMenu`), followed by `Discover`, `All Plans`, `My Library`, `Profile` (`Search` removed; `touch-action: manipulation`, safe-area padding)
- `src/components/navigation/MobileMenu.tsx` — Slide-out mobile drawer (`90ms`–`110ms` GPU `transform`/`opacity` transitions) with full background body/html scroll & touch lock and **Search Bar** between Account/Gmail card and Navigation links
- `src/index.css` — Global `touch-action: manipulation;` on `html, body, button, a, [role="button"]`, snappy `90ms`/`110ms` `--transition-fast` / `--transition-normal` (`cubic-bezier(0.2, 0, 0, 1)`)
- `src/components/cards/ContentCard.tsx` — Catalog poster card with hover/touchstart `prefetchItemDetails(item.id)` and `110ms` GPU transform
- `src/components/home/HeroBanner.tsx` — Multi-slide hero banner
- `src/components/home/Top10Row.tsx` — Top 10 ranked poster carousel
- `src/components/home/TelegramPromoCard.tsx` — Compact community Telegram banner
- `src/components/cards/ContentCard.tsx` — Catalog poster card with badges

## Video Player (`src/components/player/`)
- `src/components/player/MediaPlayer.tsx` — Primary full-screen player (MovieBox MP4 + HLS + Multi-Audio + VTT Subtitles + Pre-roll Ads + Orientation + Zoom + Cast; no VidSrc/embed server switcher)
- `src/components/player/VideoPlayer.tsx` — Context-bound player overlay
- `src/components/player/AdPreroll.tsx` — Pre-roll ad countdown & sponsor fallback
- `src/components/player/core/MediaPlayerContainer.tsx` & `PlayerControls.tsx` — Core player container & control bar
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
- `src/pages/admin/AdminSettingsPage.tsx` — General settings, **Plans & Monetization System (ON/OFF)** toggle, Theme, and **MovieBox & Stream Domains (Dynamic Control)**
- `src/pages/admin/AdminPlansPricingPage.tsx`, `AdminWatchPassPage.tsx`, `AdminMonetizationPage.tsx` — Pricing & pass management
- `src/pages/admin/AdminContentPage.tsx` — Catalog table + dedicated searchable/filterable **`TMDB ID Directory`** view + **`Import 2000+ Catalog`** & **`Sync Real TMDB Metadata`** triggers (`AdminContentEditorPage.tsx`, `AdminQuickAddPage.tsx`, `AdminIngestionPage.tsx`, `AdminAdsPage.tsx`)
