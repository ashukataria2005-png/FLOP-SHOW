# FLOPSHOW Database & Core Flows

## Core Tables (`backend/src/db/migrator.ts`)
- `app_settings` (`key`, `value`) — Central runtime config:
  - `plans_enabled` (`'true' | 'false'`) — Master monetization toggle
  - `app_theme` (`'flopshow-gold' | 'netflix-red'`)
  - `ad_enabled`, `ad_type`, `ad_media_url`, `ad_duration_seconds`, `ad_skip_enabled`, `ad_skip_after_seconds`, `ad_replay_on_reopen`, `ad_title`, `ad_click_url`
  - `telegram_bot_token`, `telegram_admin_chat_id`, `telegram_webhook_url`, `telegram_bot_disabled`
  - `payment_upi_id`, `payment_upi_enabled`, `payment_upi_merchant_name`, `payment_approval_mode`
  - `moviebox_web_domains`, `moviebox_mobile_domains`, `moviebox_stream_referer`, `stream_proxy_url`, `vidlink_api_domain` — Dynamic MovieBox domain pools, CDN Referer, optional Cloudflare Worker relay URL, and H.264 JSON API domain configurable in Admin Settings
- `users` — Accounts, hashed passwords, roles (`USER` / `ADMIN`), `is_super_admin`, `permissions`
- `content`, `seasons`, `episodes`, `media_assets` — `2,000+` catalog titles (prioritizing 2022–2026 Indian Web Series & Bollywood hits + Global), TMDB IDs, real synced runtimes, real season/episode rows (fake 8-episode placeholders purged on sync), direct/HLS URLs, subtitles
- `metadata_enrichment_checklist` (`content_id` PK, `tmdb_id`, `status`, `checked_at`, `notes`, `extra_json`) — Persistent checklist for the 24/7 1-minute TMDB enricher worker & extended `More Details` fields (writers, studios, countries, certification, detailed cast)
- `app_settings.home_curation_config` (plus `config_revision`, `home_hero_id`, `hero_carousel_ids`, `hero_auto_rotate_24h`, `hero_shuffle_mode`, `hero_last_rotated_at`, `hero_rotation_ist_date`, `hero_history_ids`, `trending_top3_auto_rotate_24h`, `trending_top3_last_rotated_at`, `top10_auto_rotate_24h`, `top10_last_rotated_at`, `top10_ids`, `top10_position_index`, `cinematic_spotlight_slots`) — Single unified source of truth for **Daily 12:00 AM IST Hero Banner rotation (3 IMDb Top Movies + 3 IMDb Top Web Series)**, Home Row visibility/labels/`rowOrder`, Top 10 Rankings & toggleable 24H auto-rotation, Trending #1–#3 24H auto-rotation, Spotlight 24H slots, and monotonic `config_revision` for real-time Web & Android APK sync
- `app_settings.source_engine_v2_config` — Persists Admin-editable **`VidPrime` (`https://vidprime.top`)** sole default embed config (automatically migrating legacy `vidlink` configs cleanly); synced to clients via `/api/sources/public-config`
- `backend/logs/error_log.log` & root `error_log` — Internal-only server & client/player error log (`POST /api/logs/client-error` + `errorHandler.ts`)
- `payment_requests` — Unified manual UPI requests (`MOVIE`, `SERIES`, `WATCH_PASS`, `SUBSCRIPTION`, `DEPOSIT`), `utr`, `status` (`PENDING` / `APPROVED` / `REJECTED`)
- `subscriptions`, `watch_passes`, `purchases` — Active user entitlements
- `watch_progress` — Per-user/per-episode timestamp & completion percent (`getAllProgressForUser` capped to latest 10 `ORDER BY updated_at DESC LIMIT 10`)

## Key Runtime Flows
1. **Startup & Caching**: `AppContext` hydrates `catalog` (`flopshow_catalog_cache_v1`), `homeCuration` (`flopshow_home_curation_cache_v1`), `mainHero` (`flopshow_main_hero_cache_v1`), and `watchProgress` (`flopshow_continue_watching_v1`) from `localStorage` immediately so Website & Android APK share identical cold-boot Hero slides `1–6`, while `Promise.allSettled` + `15s` `configRevision` heartbeat refresh `/api/content`, `/api/settings`, `/api/monetization/config`, `/api/content/home-curation`, and `/api/auth/me` with `Cache-Control: no-store`.
2. **First-Party Ad Playback & Replay Toggle**: Before main movie or series episode playback (in both `MediaPlayer` and `DetailsPage` inline embeds), `shouldPlayFirstPartyAd(adsConfig, contentId)` checks active Admin ads. When `replayAdOnReopen === true` (default), ads replay on every Back + re-open; when `false`, `adSessionTracker.ts` tracks played `contentId` values in `sessionStorage` so returning skips repeating the ad. First-party ads are never suppressed by third-party popup blockers or Direct HLS/MP4 playback.
3. **Hybrid Streaming**: `AppContext.startPlaying` prefers Priority 1 direct media URLs, otherwise queries `/api/stream/*` (which runs `vidlinkApiService` + `movieBoxService` in parallel for unlocked 1080p/2160p H.264 MP4s on `bcdn.hakunaymatata.com` with zero ads) + syncs live config from `/api/stream/config`; on datacenter/offline misses it runs browser-side `resolveMovieBoxInBrowser` (H5 H.264 via optional `stream_proxy_url` relay + Mobile `bcdn`).
4. **Telegram 1-Click Payment Approval & Stackable Expiry**: Payment submission → `telegramService.sendPaymentAlert` (`approve_pay:<id>` / `reject_pay:<id>`) → `POST /api/telegram/webhook` → `paymentRequestService.approvePayment` (stacks new duration onto active `end_date` / `expires_at` if unexpired) / `rejectPayment` → `answerCallbackQuery` + `updateMessageStatus`.
