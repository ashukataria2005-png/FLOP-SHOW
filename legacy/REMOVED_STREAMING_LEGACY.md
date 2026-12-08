# Removed Streaming Legacy (Source Engine v2 Teardown)

Removed during `feat/source-engine-v2` Phase 1 teardown because the previous architecture mixed third-party scrapers, hardcoded embed/ad-prone templates, MovieBox mobile/web token extractors, VCDN webhooks, and CinePro adapters that produced dead links, HEVC codec failures, and popup/ad risks.

## Deleted Backend Files
- `backend/src/services/cineproService.ts` — Legacy CinePro OMSS adapter and proxy builder
- `backend/src/services/movieBoxService.ts` — Legacy MovieBox-Tui API client, crypto signer, and codec probe
- `backend/src/services/vidlinkApiService.ts` — Legacy VidLink Go-WASM + XSalsa20 direct stream extractor
- `backend/src/services/streamExtractorService.ts` — Legacy multi-scraper hybrid extractor (`@movie-web/providers`, CinePro, MovieBox, VidLink)
- `backend/src/services/vcdnService.ts` — Legacy VCDN video upload & HLS transcode client
- `backend/src/routes/streamingRoutes.ts` — Legacy `/api/streaming/*` routes
- `backend/src/routes/streamRoutes.ts` — Legacy `/api/stream/*` and `/api/proxy/hls` routes
- `backend/src/routes/webhookRoutes.ts` — Legacy `/api/webhooks/vcdn` webhook handler
- `backend/src/repositories/contentProviderMappingRepository.ts` — Legacy `content_provider_mappings` repository (TMDB IDs migrated to `content.tmdb_id`)
- `backend/src/scripts/testLiveVcdn.ts`, `backend/src/scripts/diagPlayback.ts` — Legacy VCDN/MovieBox diagnostic scripts
- `backend/src/tests/testStreamingIntegration.ts`, `backend/src/tests/testVcdnIntegration.ts` — Legacy CinePro/VCDN integration tests

## Deleted Frontend & Worker Files
- `src/components/player/VideoPlayer.tsx` — Legacy redundant player wrapper
- `src/utils/movieBoxBrowser.ts` — Browser-side MovieBox resolver
- `src/utils/movieBoxCrypto.ts` — Browser-side MovieBox request signer
- `cloudflare-worker/moviebox-proxy.js` — Standalone MovieBox relay worker

## Removed Stale / Dead-Domain Providers (Live Diagnosis)
- `rivestream` (`rivestream.org` / `.live` / `.app`) — Removed after live diagnosis classified it `DEAD_DOMAIN` (all domains timed out).
- `vidcloud` (`vidcloud.pro`) — Removed after live diagnosis classified it `DEAD_DOMAIN` (DNS/fetch failure).
- `vidsrc.cc` — Replaced dead `.cc` host with working `https://vidsrc.pm`.

## Removed Env Vars & DB Schema Elements
- Removed `VCDN_API_KEY`, `VCDN_WEBHOOK_SECRET`, `CINEPRO_BASE_URL`, `CINEPRO_API_KEY`, `CINEPRO_TIMEOUT_MS` from config/env examples.
- Migration `022_drop_legacy_streaming_sources.sql`:
  - Backfilled `content.tmdb_id` from `content_provider_mappings` before dropping `content_provider_mappings` (preserving all TMDB metadata links).
  - Dropped `vcdn_video_id`, `vcdn_status`, `vcdn_playback_url`, `vcdn_embed_url`, `vcdn_thumbnail_url`, `media_provider` from `content`, `episodes`, and `media`.
  - Cleared legacy `moviebox_*`, `vidlink_api_domain`, `stream_proxy_url`, and `embed_server_templates` keys from `app_settings`.
  - Watch history, watch progress, watchlist (`my_list`), purchases, subscriptions, watch passes, and users were left completely untouched.
