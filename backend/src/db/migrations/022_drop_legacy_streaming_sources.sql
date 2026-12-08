-- ==============================================================================
-- FLOPSHOW — 022_drop_legacy_streaming_sources.sql
-- Migrates TMDB IDs onto content.tmdb_id and removes legacy VCDN / CinePro
-- provider columns and tables without affecting watch_history or user data.
-- ==============================================================================

-- 1. Preserve TMDB mappings on content table
ALTER TABLE content ADD COLUMN IF NOT EXISTS tmdb_id TEXT DEFAULT NULL;

UPDATE content
SET tmdb_id = (
  SELECT external_id
  FROM content_provider_mappings
  WHERE content_provider_mappings.content_id = content.id
  LIMIT 1
)
WHERE tmdb_id IS NULL
  AND EXISTS (
    SELECT 1
    FROM content_provider_mappings
    WHERE content_provider_mappings.content_id = content.id
  );

-- 2. Drop legacy VCDN indexes before dropping columns
DROP INDEX IF EXISTS idx_media_vcdn_id;
DROP INDEX IF EXISTS idx_content_vcdn_id;
DROP INDEX IF EXISTS idx_episodes_vcdn_id;
DROP INDEX IF EXISTS idx_cpm_content;
DROP INDEX IF EXISTS idx_cpm_provider_ext;

-- 3. Drop legacy VCDN & media_provider columns (watch_history untouched)
ALTER TABLE media DROP COLUMN IF EXISTS vcdn_video_id;
ALTER TABLE media DROP COLUMN IF EXISTS vcdn_status;
ALTER TABLE media DROP COLUMN IF EXISTS vcdn_playback_url;
ALTER TABLE media DROP COLUMN IF EXISTS vcdn_embed_url;
ALTER TABLE media DROP COLUMN IF EXISTS vcdn_thumbnail_url;
ALTER TABLE media DROP COLUMN IF EXISTS media_provider;

ALTER TABLE content DROP COLUMN IF EXISTS vcdn_video_id;
ALTER TABLE content DROP COLUMN IF EXISTS vcdn_status;
ALTER TABLE content DROP COLUMN IF EXISTS vcdn_playback_url;
ALTER TABLE content DROP COLUMN IF EXISTS vcdn_embed_url;
ALTER TABLE content DROP COLUMN IF EXISTS vcdn_thumbnail_url;
ALTER TABLE content DROP COLUMN IF EXISTS media_provider;

ALTER TABLE episodes DROP COLUMN IF EXISTS vcdn_video_id;
ALTER TABLE episodes DROP COLUMN IF EXISTS vcdn_status;
ALTER TABLE episodes DROP COLUMN IF EXISTS vcdn_playback_url;
ALTER TABLE episodes DROP COLUMN IF EXISTS vcdn_embed_url;
ALTER TABLE episodes DROP COLUMN IF EXISTS vcdn_thumbnail_url;
ALTER TABLE episodes DROP COLUMN IF EXISTS media_provider;

-- 4. Drop legacy content_provider_mappings table
DROP TABLE IF EXISTS content_provider_mappings;

-- 5. Clean deprecated streaming keys from app_settings
DELETE FROM app_settings
WHERE key IN (
  'moviebox_web_domains',
  'moviebox_mobile_domains',
  'moviebox_stream_referer',
  'stream_proxy_url',
  'vidlink_api_domain',
  'embed_server_templates'
);
