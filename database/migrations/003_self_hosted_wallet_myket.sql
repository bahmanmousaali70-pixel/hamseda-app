-- Refigho self-hosted wallet and Myket persistence.
-- MariaDB 10.6+. Additive only: does not delete or rewrite existing Firestore data.
-- uid is the existing anonymous per-installation Firebase UID (not a user account
-- and not a visible sign-in). It is retained as a migration key until the app's
-- device-token bridge is implemented and existing balances are reconciled.

CREATE TABLE IF NOT EXISTS refigho_devices (
  uid VARCHAR(128) NOT NULL PRIMARY KEY,
  device_key_hash CHAR(64) NULL,
  auth_mode ENUM('legacy_anonymous','tapnfc_device') NOT NULL DEFAULT 'legacy_anonymous',
  active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  last_seen_at DATETIME NULL,
  revoked_at DATETIME NULL,
  legacy_myket_imported_at DATETIME NULL,
  UNIQUE KEY uq_refigho_device_key (device_key_hash),
  KEY idx_refigho_device_seen (last_seen_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS refigho_wallets (
  uid VARCHAR(128) NOT NULL PRIMARY KEY,
  coins INT UNSIGNED NOT NULL DEFAULT 0,
  last_daily_date DATE NULL,
  ads_watched INT UNSIGNED NOT NULL DEFAULT 0,
  last_rewarded_at DATETIME NULL,
  recent_ad_claims JSON NOT NULL,
  claimed_social_missions JSON NOT NULL,
  nonce CHAR(24) NOT NULL,
  version BIGINT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  CONSTRAINT fk_refigho_wallet_device FOREIGN KEY (uid)
    REFERENCES refigho_devices(uid) ON DELETE RESTRICT,
  KEY idx_refigho_wallet_updated (updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Idempotent additive guards for databases that applied an earlier draft
-- of this migration before the nonce/import-marker fields were introduced.
ALTER TABLE refigho_devices
  ADD COLUMN IF NOT EXISTS legacy_myket_imported_at DATETIME NULL;
ALTER TABLE refigho_wallets
  ADD COLUMN IF NOT EXISTS nonce CHAR(24) NOT NULL DEFAULT '000000000000000000000000';

-- Signed delta ledger for every coin movement. source_type + source_id is
-- globally unique so retries, payment restore and reward replay cannot double-credit.
CREATE TABLE IF NOT EXISTS refigho_wallet_ledger (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  uid VARCHAR(128) NOT NULL,
  source_type ENUM(
    'migration','myket_coin_purchase','rewarded_ad','social_mission',
    'prize_wheel','feature_spend','daily_bonus','admin_adjustment'
  ) NOT NULL,
  source_id VARCHAR(160) NOT NULL,
  delta_coins INT NOT NULL,
  balance_after INT UNSIGNED NOT NULL,
  metadata JSON NULL,
  created_at DATETIME NOT NULL,
  UNIQUE KEY uq_refigho_wallet_source (source_type, source_id),
  KEY idx_refigho_wallet_ledger_user_time (uid, created_at),
  CONSTRAINT fk_refigho_ledger_wallet FOREIGN KEY (uid)
    REFERENCES refigho_wallets(uid) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Store only hashes and verification metadata, never raw purchase tokens.
CREATE TABLE IF NOT EXISTS myket_coin_purchases (
  id CHAR(36) NOT NULL PRIMARY KEY,
  uid VARCHAR(128) NOT NULL,
  sku VARCHAR(160) NOT NULL,
  purchase_token_hash CHAR(64) NOT NULL,
  myket_order_id VARCHAR(128) NOT NULL DEFAULT '',
  coins INT UNSIGNED NOT NULL,
  purchase_time BIGINT UNSIGNED NOT NULL,
  receipt_sha256 CHAR(64) NOT NULL,
  credited_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL,
  UNIQUE KEY uq_myket_coin_purchase_token (purchase_token_hash),
  KEY idx_myket_coin_purchase_uid_time (uid, created_at),
  CONSTRAINT fk_myket_coin_purchase_wallet FOREIGN KEY (uid)
    REFERENCES refigho_wallets(uid) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- The existing PHP admin API already reads campaign orders from this SQL table.
-- Add a receipt-hash uniqueness key so the verified Myket callback can write here
-- idempotently instead of writing campaign orders to Firestore.
ALTER TABLE myket_campaign_orders
  ADD COLUMN IF NOT EXISTS purchase_token_hash CHAR(64) NULL,
  ADD COLUMN IF NOT EXISTS receipt_sha256 CHAR(64) NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_myket_campaign_purchase_token
  ON myket_campaign_orders (purchase_token_hash);

-- Reward sessions and reward_coin_ledger are created by migration 002.
-- Keep uid as the opaque installation identity and use the same wallet transaction
-- when implementing reward crediting; never create a second wallet balance.
