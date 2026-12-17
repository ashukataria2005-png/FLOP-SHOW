-- 026_revenue_customization_features.sql
-- Adds promo campaign metadata columns and user movie/series request queue table cleanly & idempotently.

ALTER TABLE promo_codes ADD COLUMN IF NOT EXISTS campaign_type TEXT DEFAULT 'general';
ALTER TABLE promo_codes ADD COLUMN IF NOT EXISTS active_days TEXT DEFAULT NULL;
ALTER TABLE promo_codes ADD COLUMN IF NOT EXISTS badge_label TEXT DEFAULT NULL;
ALTER TABLE promo_codes ADD COLUMN IF NOT EXISTS min_plan_category TEXT DEFAULT 'all';

CREATE TABLE IF NOT EXISTS content_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'movie',
  language TEXT NOT NULL DEFAULT 'Hindi',
  year_or_note TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  admin_note TEXT DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_content_requests_user_created ON content_requests(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_content_requests_status_created ON content_requests(status, created_at);
