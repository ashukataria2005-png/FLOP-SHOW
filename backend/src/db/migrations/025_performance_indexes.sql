-- Migration 025: Composite performance indexes for 5,500+ titles and 675,000+ episodes
-- Speeds up home catalog queries, search/slug/TMDB lookups, episode hydration, and entitlement checks.

CREATE INDEX IF NOT EXISTS idx_content_type_lang_year_rating
  ON content(type, language, release_year DESC, rating DESC);

CREATE INDEX IF NOT EXISTS idx_content_status_year_rating
  ON content(status, release_year DESC, rating DESC);

CREATE INDEX IF NOT EXISTS idx_content_tmdb_id
  ON content(tmdb_id);

CREATE INDEX IF NOT EXISTS idx_content_slug
  ON content(slug);

CREATE INDEX IF NOT EXISTS idx_seasons_content_season
  ON seasons(content_id, season_number);

CREATE INDEX IF NOT EXISTS idx_episodes_season_ep
  ON episodes(season_id, episode_number);

CREATE INDEX IF NOT EXISTS idx_purchases_user_status_exp
  ON purchases(user_id, status, expires_at);

CREATE INDEX IF NOT EXISTS idx_watch_passes_user_status_exp
  ON watch_passes(user_id, status, expires_at);
