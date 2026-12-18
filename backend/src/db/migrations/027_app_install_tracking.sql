-- 027_app_install_tracking.sql
-- Tracks APK download attribution (popup vs direct) and automatic 24h Watchpass install rewards (max 2 per IP).

CREATE TABLE IF NOT EXISTS app_download_events (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL DEFAULT 'direct',
  user_id TEXT DEFAULT NULL,
  ip_address TEXT NOT NULL,
  user_agent TEXT DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_app_download_events_created ON app_download_events(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_app_download_events_source_ip ON app_download_events(source, ip_address);

CREATE TABLE IF NOT EXISTS app_install_rewards (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  ip_address TEXT NOT NULL,
  pass_type TEXT NOT NULL DEFAULT 'PASS_24H',
  granted_at TEXT NOT NULL,
  expires_at TEXT DEFAULT NULL,
  status TEXT NOT NULL DEFAULT 'granted'
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_app_install_rewards_user ON app_install_rewards(user_id);
CREATE INDEX IF NOT EXISTS idx_app_install_rewards_ip_status ON app_install_rewards(ip_address, status);
