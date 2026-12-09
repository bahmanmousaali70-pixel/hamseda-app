CREATE TABLE IF NOT EXISTS sponsor_ads (
  id VARCHAR(80) PRIMARY KEY,
  title VARCHAR(120) NOT NULL,
  description VARCHAR(300) NOT NULL,
  image_url VARCHAR(1000) NOT NULL DEFAULT '',
  link_url VARCHAR(1000) NOT NULL,
  reward_coins INT UNSIGNED NOT NULL DEFAULT 0,
  duration_seconds SMALLINT UNSIGNED NOT NULL DEFAULT 10,
  active TINYINT(1) NOT NULL DEFAULT 1,
  package_tier ENUM('starter','standard','featured','exclusive') NOT NULL DEFAULT 'standard',
  placement ENUM('today','footer','both') NOT NULL DEFAULT 'today',
  priority TINYINT UNSIGNED NOT NULL DEFAULT 5,
  duration_days SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  expires_at BIGINT UNSIGNED NOT NULL DEFAULT 0,
  brand_label VARCHAR(60) NOT NULL DEFAULT '',
  banner_width TINYINT UNSIGNED NOT NULL DEFAULT 100,
  banner_height SMALLINT UNSIGNED NOT NULL DEFAULT 160,
  impressions BIGINT UNSIGNED NOT NULL DEFAULT 0,
  clicks BIGINT UNSIGNED NOT NULL DEFAULT 0,
  created_by VARCHAR(190) NOT NULL DEFAULT 'php-admin',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_sponsor_live (active, expires_at, priority),
  INDEX idx_sponsor_updated (updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sponsor_settings (
  setting_key VARCHAR(40) PRIMARY KEY,
  setting_value JSON NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sponsor_pricing (
  tier ENUM('starter','standard','featured','exclusive') PRIMARY KEY,
  price BIGINT UNSIGNED NOT NULL,
  duration_days SMALLINT UNSIGNED NOT NULL,
  display_title VARCHAR(60) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sponsor_ad_metrics (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  ad_id VARCHAR(80) NOT NULL,
  metric ENUM('impression','click') NOT NULL,
  visitor_key CHAR(64) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_metric_cooldown (ad_id, metric, visitor_key, created_at),
  CONSTRAINT fk_metric_ad FOREIGN KEY (ad_id) REFERENCES sponsor_ads(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS myket_campaign_orders (
  id VARCHAR(128) PRIMARY KEY,
  order_id VARCHAR(128) NOT NULL,
  uid VARCHAR(128) NOT NULL DEFAULT '',
  sku VARCHAR(128) NOT NULL DEFAULT '',
  campaign_id VARCHAR(40) NOT NULL DEFAULT '',
  title VARCHAR(160) NOT NULL DEFAULT '',
  price_label VARCHAR(80) NOT NULL DEFAULT '',
  duration_days SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  package_tier VARCHAR(20) NOT NULL DEFAULT 'standard',
  brand_name VARCHAR(100) NOT NULL DEFAULT '',
  ad_title VARCHAR(120) NOT NULL DEFAULT '',
  description VARCHAR(1500) NOT NULL DEFAULT '',
  target_url VARCHAR(1000) NOT NULL DEFAULT '',
  image_url VARCHAR(1000) NOT NULL DEFAULT '',
  contact_name VARCHAR(100) NOT NULL DEFAULT '',
  contact_phone VARCHAR(40) NOT NULL DEFAULT '',
  status ENUM('awaiting_admin_review','in_progress','completed','rejected') NOT NULL DEFAULT 'awaiting_admin_review',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NULL DEFAULT NULL,
  INDEX idx_orders_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO sponsor_pricing (tier, price, duration_days, display_title) VALUES
('starter',149000,1,'طرح شروع'),
('standard',590000,7,'طرح استاندارد'),
('featured',990000,14,'طرح ویژه'),
('exclusive',1790000,30,'اسپانسر انحصاری');

INSERT IGNORE INTO sponsor_settings (setting_key, setting_value) VALUES
('placements', JSON_OBJECT('today', TRUE, 'footer', TRUE, 'bannerWidth', 100, 'bannerHeight', 176));