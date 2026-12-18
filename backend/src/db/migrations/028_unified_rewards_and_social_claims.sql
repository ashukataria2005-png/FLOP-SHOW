-- ==============================================================================
-- 028_unified_rewards_and_social_claims.sql
-- Permanent Social Media Reward Claims (anti-unfollow/re-follow abuse)
-- and 2-Step OTP Verification Challenges
-- ==============================================================================

CREATE TABLE IF NOT EXISTS social_reward_claims (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  platform TEXT NOT NULL,
  handle_or_id TEXT NOT NULL,
  normalized_handle TEXT NOT NULL,
  pass_type TEXT NOT NULL DEFAULT 'PASS_24H',
  ip_address TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'granted',
  claimed_at TEXT NOT NULL,
  expires_at TEXT DEFAULT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_social_reward_claims_platform_handle
  ON social_reward_claims(platform, normalized_handle);

CREATE INDEX IF NOT EXISTS idx_social_reward_claims_user_platform
  ON social_reward_claims(user_id, platform);

CREATE TABLE IF NOT EXISTS user_otp_challenges (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  purpose TEXT NOT NULL,
  channel TEXT NOT NULL,
  target TEXT NOT NULL,
  otp_hash TEXT NOT NULL,
  verification_token TEXT DEFAULT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL,
  verified_at TEXT DEFAULT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_user_otp_challenges_user_purpose
  ON user_otp_challenges(user_id, purpose, created_at DESC);
