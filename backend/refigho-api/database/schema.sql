CREATE TABLE IF NOT EXISTS sponsor_ads (
  id VARCHAR(100) PRIMARY KEY,
  title VARCHAR(120) NOT NULL,
  description VARCHAR(300) NOT NULL,
  imageUrl VARCHAR(1000) NOT NULL DEFAULT '',
  mediaType ENUM('image','video') NOT NULL DEFAULT 'image',
  mediaUrl VARCHAR(1000) NOT NULL DEFAULT '',
  rewarded TINYINT(1) NOT NULL DEFAULT 0,
  linkUrl VARCHAR(1000) NOT NULL DEFAULT '',
  rewardCoins INT NOT NULL DEFAULT 0,
  durationSeconds INT NOT NULL DEFAULT 10,
  active TINYINT(1) NOT NULL DEFAULT 1,
  packageTier ENUM('starter','standard','featured','exclusive') NOT NULL DEFAULT 'standard',
  placement ENUM('today','footer','both') NOT NULL DEFAULT 'today',
  priority TINYINT UNSIGNED NOT NULL DEFAULT 5,
  durationDays SMALLINT UNSIGNED NOT NULL DEFAULT 7,
  expiresAt BIGINT UNSIGNED NOT NULL DEFAULT 0,
  brandLabel VARCHAR(60) NOT NULL DEFAULT '',
  bannerWidth TINYINT UNSIGNED NOT NULL DEFAULT 100,
  bannerHeight SMALLINT UNSIGNED NOT NULL DEFAULT 160,
  impressions BIGINT UNSIGNED NOT NULL DEFAULT 0,
  clicks BIGINT UNSIGNED NOT NULL DEFAULT 0,
  createdByUid VARCHAR(128) NOT NULL DEFAULT 'php-admin',
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  INDEX idx_sponsor_active_expiry (active, expiresAt),
  INDEX idx_sponsor_updated (updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sponsor_settings (
  setting_key VARCHAR(80) PRIMARY KEY,
  setting_value JSON NOT NULL,
  updated_at DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sponsor_pricing (
  tier ENUM('starter','standard','featured','exclusive') PRIMARY KEY,
  price BIGINT UNSIGNED NOT NULL,
  durationDays SMALLINT UNSIGNED NOT NULL,
  displayTitle VARCHAR(60) NOT NULL,
  updated_at DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;


CREATE TABLE IF NOT EXISTS myket_campaign_orders (
  id VARCHAR(128) PRIMARY KEY,
  orderId VARCHAR(128) NOT NULL,
  uid VARCHAR(128) NOT NULL,
  sku VARCHAR(160) NOT NULL,
  campaignId VARCHAR(80) NOT NULL,
  title VARCHAR(160) NOT NULL,
  priceLabel VARCHAR(80) NOT NULL DEFAULT '',
  durationDays SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  packageTier ENUM('starter','standard','featured','exclusive') NOT NULL DEFAULT 'standard',
  brandName VARCHAR(100) NOT NULL DEFAULT '',
  adTitle VARCHAR(120) NOT NULL DEFAULT '',
  description VARCHAR(1500) NOT NULL DEFAULT '',
  targetUrl VARCHAR(1000) NOT NULL DEFAULT '',
  imageUrl VARCHAR(1000) NOT NULL DEFAULT '',
  contactName VARCHAR(100) NOT NULL DEFAULT '',
  contactPhone VARCHAR(40) NOT NULL DEFAULT '',
  status ENUM('awaiting_admin_review','in_progress','completed','rejected') NOT NULL DEFAULT 'awaiting_admin_review',
  created_at DATETIME NOT NULL,
  updated_at DATETIME NULL,
  INDEX idx_myket_orders_created (created_at),
  INDEX idx_myket_orders_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sponsor_metric_cooldowns (
  ad_id VARCHAR(100) NOT NULL,
  visitor_hash CHAR(64) NOT NULL,
  metric_type ENUM('impression','click') NOT NULL,
  last_at DATETIME NOT NULL,
  PRIMARY KEY (ad_id, visitor_hash, metric_type),
  INDEX idx_metric_last (last_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sponsor_audit_log (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  action_name VARCHAR(60) NOT NULL,
  ad_id VARCHAR(128) NULL,
  ip_address VARCHAR(45) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL,
  INDEX idx_audit_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Preserves the four default reference tariffs from the current app.
INSERT IGNORE INTO sponsor_pricing(tier,price,durationDays,displayTitle,updated_at) VALUES
('starter',149000,1,'طرح شروع',NOW()),
('standard',590000,7,'طرح استاندارد',NOW()),
('featured',990000,14,'طرح ویژه',NOW()),
('exclusive',1790000,30,'اسپانسر انحصاری',NOW());

INSERT IGNORE INTO sponsor_settings(setting_key,setting_value,updated_at)
VALUES('placements',JSON_OBJECT('today',true,'footer',true,'bannerWidth',100,'bannerHeight',176),NOW());

