-- ==============================================================================
-- 029_reward_credits_and_v2_rules.sql
-- Adds Single Title Reward Credits table and customizable reward metadata columns
-- ==============================================================================

CREATE TABLE IF NOT EXISTS user_reward_credits (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  source_type TEXT NOT NULL DEFAULT 'admin_manual',
  source_ref_id TEXT DEFAULT NULL,
  status TEXT NOT NULL DEFAULT 'AVAILABLE',
  redeemed_content_id TEXT DEFAULT NULL,
  duration_value INTEGER NOT NULL DEFAULT 30,
  duration_unit TEXT NOT NULL DEFAULT 'days',
  expires_at TEXT DEFAULT NULL,
  created_at TEXT NOT NULL,
  redeemed_at TEXT DEFAULT NULL
);

CREATE INDEX IF NOT EXISTS idx_user_reward_credits_user_status
  ON user_reward_credits(user_id, status);

ALTER TABLE app_install_rewards ADD COLUMN IF NOT EXISTS reward_type TEXT NOT NULL DEFAULT 'watch_pass';
ALTER TABLE app_install_rewards ADD COLUMN IF NOT EXISTS duration_value INTEGER NOT NULL DEFAULT 24;
ALTER TABLE app_install_rewards ADD COLUMN IF NOT EXISTS duration_unit TEXT NOT NULL DEFAULT 'hours';
ALTER TABLE app_install_rewards ADD COLUMN IF NOT EXISTS grant_ref_id TEXT DEFAULT NULL;

ALTER TABLE social_reward_claims ADD COLUMN IF NOT EXISTS reward_type TEXT NOT NULL DEFAULT 'watch_pass';
ALTER TABLE social_reward_claims ADD COLUMN IF NOT EXISTS duration_value INTEGER NOT NULL DEFAULT 24;
ALTER TABLE social_reward_claims ADD COLUMN IF NOT EXISTS duration_unit TEXT NOT NULL DEFAULT 'hours';
ALTER TABLE social_reward_claims ADD COLUMN IF NOT EXISTS grant_ref_id TEXT DEFAULT NULL;
