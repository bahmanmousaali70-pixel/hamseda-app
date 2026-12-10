-- Refigho reward system: additive MariaDB migration.
-- Safe to run after the existing schema.sql on MariaDB 10.6+.
-- Does not drop or rewrite existing sponsor, pricing, settings, or Myket order data.

ALTER TABLE sponsor_ads
  ADD COLUMN IF NOT EXISTS mediaType ENUM('image','video') NOT NULL DEFAULT 'image' AFTER imageUrl,
  ADD COLUMN IF NOT EXISTS mediaUrl VARCHAR(1000) NOT NULL DEFAULT '' AFTER mediaType,
  ADD COLUMN IF NOT EXISTS rewarded TINYINT(1) NOT NULL DEFAULT 0 AFTER rewardCoins;

-- Server-issued, one-time viewing sessions. The client never chooses the reward amount.
CREATE TABLE IF NOT EXISTS sponsor_reward_sessions (
  id CHAR(36) NOT NULL PRIMARY KEY,
  uid VARCHAR(128) NOT NULL,
  ad_id VARCHAR(100) NOT NULL,
  media_type ENUM('image','video') NOT NULL,
  reward_coins INT UNSIGNED NOT NULL,
  required_seconds TINYINT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL,
  status ENUM('started','completed','expired','rejected') NOT NULL DEFAULT 'started',
  started_at DATETIME NOT NULL,
  min_complete_at DATETIME NOT NULL,
  expires_at DATETIME NOT NULL,
  last_progress_seconds TINYINT UNSIGNED NOT NULL DEFAULT 0,
  last_heartbeat_at DATETIME NULL,
  completed_at DATETIME NULL,
  created_at DATETIME NOT NULL,
  UNIQUE KEY uq_reward_session_token (token_hash),
  KEY idx_reward_user_started (uid, started_at),
  KEY idx_reward_session_expiry (status, expires_at),
  KEY idx_reward_ad (ad_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Idempotency ledger: each completed session can create at most one credit.
CREATE TABLE IF NOT EXISTS reward_coin_ledger (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  uid VARCHAR(128) NOT NULL,
  source_type ENUM('rewarded_ad','social_mission','prize_wheel') NOT NULL,
  source_id VARCHAR(128) NOT NULL,
  coins INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL,
  UNIQUE KEY uq_reward_credit_source (source_type, source_id),
  KEY idx_reward_ledger_user_date (uid, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Stores the completion record separately for reporting and rolling quotas.
CREATE TABLE IF NOT EXISTS sponsor_reward_completions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  uid VARCHAR(128) NOT NULL,
  session_id CHAR(36) NOT NULL,
  ad_id VARCHAR(100) NOT NULL,
  media_type ENUM('image','video') NOT NULL,
  coins INT UNSIGNED NOT NULL,
  completed_at DATETIME NOT NULL,
  UNIQUE KEY uq_reward_completion_session (session_id),
  KEY idx_reward_completion_user_time (uid, completed_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Two separate one-time missions per account. A return-to-app check is not proof of follow/join.
CREATE TABLE IF NOT EXISTS social_sponsor_missions (
  mission_id ENUM('bale_tapnfc','instagram_tapnfc') NOT NULL PRIMARY KEY,
  target_url VARCHAR(1000) NOT NULL,
  reward_coins SMALLINT UNSIGNED NOT NULL DEFAULT 150,
  active TINYINT(1) NOT NULL DEFAULT 1,
  updated_at DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS social_sponsor_claims (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  uid VARCHAR(128) NOT NULL,
  mission_id ENUM('bale_tapnfc','instagram_tapnfc') NOT NULL,
  attempt_token_hash CHAR(64) NOT NULL,
  opened_at DATETIME NOT NULL,
  returned_at DATETIME NULL,
  claimed_at DATETIME NULL,
  status ENUM('opened','returned','claimed','expired') NOT NULL DEFAULT 'opened',
  UNIQUE KEY uq_social_claim_per_user (uid, mission_id),
  UNIQUE KEY uq_social_attempt_token (attempt_token_hash),
  KEY idx_social_claim_status (status, opened_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Configurable prize weights; the seeded values total exactly 100%.
CREATE TABLE IF NOT EXISTS prize_wheel_config (
  config_id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  prizes_json JSON NOT NULL,
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  updated_at DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One row per successful spin; rolling 24h limit must be checked under a per-user DB lock.
CREATE TABLE IF NOT EXISTS prize_wheel_spins (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  uid VARCHAR(128) NOT NULL,
  request_key CHAR(36) NOT NULL,
  prize_coins SMALLINT UNSIGNED NOT NULL,
  spun_at DATETIME NOT NULL,
  UNIQUE KEY uq_wheel_request (request_key),
  KEY idx_wheel_user_time (uid, spun_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO social_sponsor_missions
  (mission_id, target_url, reward_coins, active, updated_at)
VALUES
  ('bale_tapnfc', 'https://ble.ir/join/3FruE362Hv', 150, 1, NOW()),
  ('instagram_tapnfc', 'https://instagram.com/tapnfc.ir', 150, 1, NOW());

INSERT IGNORE INTO prize_wheel_config (config_id, prizes_json, enabled, updated_at)
VALUES (
  1,
  JSON_ARRAY(
    JSON_OBJECT('coins',50,'probability',30),
    JSON_OBJECT('coins',100,'probability',25),
    JSON_OBJECT('coins',150,'probability',18),
    JSON_OBJECT('coins',250,'probability',12),
    JSON_OBJECT('coins',500,'probability',8),
    JSON_OBJECT('coins',750,'probability',5),
    JSON_OBJECT('coins',1000,'probability',2)
  ),
  1,
  NOW()
);

-- Required server policy (enforced by API transactions, not by client-side timers):
-- * Image reward: 10 seconds; maximum 5 completed ads in rolling 24h; >=3h between completions.
-- * Video reward: actual media progress heartbeats; duration 10..20 seconds; no early completion.
-- * Social missions: one claim per uid per mission, after open + app return; do not claim follow/join verified.
-- * Wheel: one successful spin per uid in rolling 24h; draw from prize_wheel_config on server.
-- * Every credit must insert reward_coin_ledger with a unique source before updating the
--   authoritative wallet in the existing wallet service. Never trust a client-supplied coin amount.
