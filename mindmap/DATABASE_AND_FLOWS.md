# FLOPSHOW Database & Core Flows

## Core Tables (`backend/src/db/migrator.ts`)
- `app_settings` (`key`, `value`) — Central runtime config:
  - `plans_enabled` (`'true' | 'false'`) — Master monetization toggle
  - `app_theme` (`'flopshow-gold' | 'netflix-red'`)
  - `ad_enabled`, `ad_type`, `ad_media_url`, `ad_duration_seconds`, `ad_skip_enabled`, `ad_skip_after_seconds`, `ad_title`, `ad_click_url`
  - `telegram_bot_token`, `telegram_admin_chat_id`, `telegram_webhook_url`, `telegram_bot_disabled`
  - `payment_upi_id`, `payment_upi_enabled`, `payment_upi_merchant_name`, `payment_approval_mode`
  - `moviebox_web_domains`, `moviebox_mobile_domains`, `moviebox_stream_referer`, `stream_proxy_url`, `embed_server_templates` — Dynamic streaming domain pools, relay proxy URL, and fallback H.264 player templates configurable in Admin Settings
- `users` — Accounts, hashed passwords, roles (`USER` / `ADMIN`), `is_super_admin`, `permissions`
- `content`, `seasons`, `episodes`, `media_assets` — Catalog metadata, TMDB IDs, direct/HLS URLs, subtitles
- `payment_requests` — Unified manual UPI requests (`MOVIE`, `SERIES`, `WATCH_PASS`, `SUBSCRIPTION`, `DEPOSIT`), `utr`, `status` (`PENDING` / `APPROVED` / `REJECTED`)
- `subscriptions`, `watch_passes`, `purchases` — Active user entitlements
- `watch_progress` — Per-user/per-episode timestamp & completion percent

## Key Runtime Flows
1. **Startup & Caching**: `AppContext` hydrates `catalog` (`flopshow_catalog_cache_v1`) and `watchProgress` (`flopshow_continue_watching_v1`) from `localStorage` immediately, while `Promise.allSettled` refreshes `/api/content`, `/api/settings`, `/api/monetization/config`, and `/api/auth/me` in parallel.
2. **Pre-Roll Ads & Playback**: Player checks `api.content.getAdsConfig()` while holding `<video>`/`<iframe>` behind `adChecking`; if `enabled`, `AdPreroll` runs its full 1s countdown before mounting the stream.
3. **Hybrid Streaming**: `AppContext.startPlaying` prefers Priority 1 direct media URLs, otherwise queries `/api/stream/*` + syncs live config from `/api/stream/config`; on datacenter IP blocks it runs browser-side `resolveMovieBoxInBrowser` (H5 H.264 via optional `stream_proxy_url` relay + Mobile `bcdn` when browser supports HEVC) and falls back cleanly to Admin-configured H.264 player templates (`VidLink`/`VidFast`/`AutoEmbed`/`VidSrc`) if the browser cannot natively decode HEVC.
4. **Telegram 1-Click Payment Approval & Stackable Expiry**: Payment submission → `telegramService.sendPaymentAlert` (`approve_pay:<id>` / `reject_pay:<id>`) → `POST /api/telegram/webhook` → `paymentRequestService.approvePayment` (stacks new duration onto active `end_date` / `expires_at` if unexpired) / `rejectPayment` → `answerCallbackQuery` + `updateMessageStatus`.
