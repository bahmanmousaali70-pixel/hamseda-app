<?php
declare(strict_types=1);

/**
 * Refigho Sponsor Ads API
 * PHP 8.1+ / PDO MySQL
 *
 * Configure all REF... environment variables in the hosting panel.
 * Never place passwords or database credentials in this file or in Git.
 */

const API_VERSION = '1.9.0';

/**
 * Cross-origin access for the Refigho web app and Capacitor Android app.
 * Origins are matched exactly; credentials are never allowed with wildcard origins.
 */
function apply_cors(): void {
    $allowedOrigins = [
'https://refigho.ai.studio',
'capacitor://localhost',
'https://localhost',
'http://localhost',
'http://localhost:3000',
    ];
    $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
    header('Vary: Origin');

    if ($origin !== '') {
        if (!in_array($origin, $allowedOrigins, true)) {
            http_response_code(403);
            header('Content-Type: application/json; charset=utf-8');
            header('Cache-Control: no-store');
            echo json_encode(['error' => 'مبدأ درخواست مجاز نیست.'], JSON_UNESCAPED_UNICODE);
            exit;
        }
        header('Access-Control-Allow-Origin: ' . $origin);
        header('Access-Control-Allow-Credentials: true');
        header('Access-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE, OPTIONS');
        header('Access-Control-Allow-Headers: Content-Type, X-CSRF-Token, Accept, Authorization, X-Wallet-Token, X-Coin-Receipt');
        header('Access-Control-Max-Age: 86400');
    }

    if (strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') {
        http_response_code(204);
        exit;
    }
}

header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: no-referrer');
apply_cors();

function envv(string $key, ?string $default = null): ?string {
    static $cfg = null;
    if ($cfg === null) { $f = __DIR__ . '/config.php'; $cfg = is_file($f) ? (include $f) : []; if (!is_array($cfg)) $cfg = []; }
    if (isset($cfg[$key]) && is_string($cfg[$key]) && $cfg[$key] !== '') return $cfg[$key];
    $v = getenv($key);
    if ($v === false || $v === '') $v = $_SERVER[$key] ?? $_ENV[$key] ?? false;
    return ($v === false || $v === '' || !is_string($v)) ? $default : $v;
}
register_shutdown_function(function (): void {
    $e = error_get_last();
    if ($e && in_array($e['type'], [E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR], true)) {
        http_response_code(500);
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode(['error'=>'خطای سرور','detail'=>$e['message'],'line'=>$e['line']], JSON_UNESCAPED_UNICODE);
    }
});
set_exception_handler(function (Throwable $e): void {
    http_response_code(500);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['error'=>'خطای سرور','detail'=>$e->getMessage()], JSON_UNESCAPED_UNICODE);
});
function json_out(array $data, int $status = 200): never {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}
function raw_body(): string {
    static $raw = null;
    if ($raw === null) $raw = file_get_contents('php://input') ?: '';
    return $raw;
}
function body_json(): array {
    $raw = raw_body();
    if (strlen($raw) > 256_000) json_out(['error'=>'درخواست بیش از حد بزرگ است.'], 413);
    $data = json_decode($raw, true);
    if (!is_array($data)) json_out(['error'=>'بدنه درخواست JSON معتبر نیست.'], 400);
    return $data;
}
function db(): PDO {
    static $pdo = null;
    if ($pdo instanceof PDO) return $pdo;
    $file = envv('REF_ADS_DB_FILE', __DIR__ . '/refigho.sqlite');
    $pdo = new PDO('sqlite:' . $file, null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);
    $pdo->exec('PRAGMA journal_mode=WAL');
    $pdo->exec('PRAGMA foreign_keys=ON');
    ensure_schema($pdo);
    return $pdo;
}
function method(): string { return strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET'); }

function path_info(): string {
    $path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
    $script = str_replace('\\', '/', $_SERVER['SCRIPT_NAME'] ?? '');

    if ($script !== '') {
        $base = rtrim(dirname($script), '/');

        if ($path === $script) {
            $path = '/';
        } elseif ($base !== '' && $base !== '/' && str_starts_with($path, $base . '/')) {
            $path = substr($path, strlen($base));
        }
    }

    return '/' . trim($path, '/');
}


function sqlite_sql(string $sql): string {
    $sql = preg_replace("/ENUM\([^)]*\)/i", "TEXT", $sql);
    $sql = preg_replace("/\b(BIGINT|SMALLINT|TINYINT|INT)(\(\d+\))?(\s+UNSIGNED)?/i", "INTEGER", $sql);
    $sql = preg_replace("/INTEGER(\s+NOT NULL)?\s+AUTO_INCREMENT\s+PRIMARY KEY/i", "INTEGER PRIMARY KEY AUTOINCREMENT", $sql);
    $sql = preg_replace("/\bVARCHAR\(\d+\)/i", "TEXT", $sql);
    $sql = preg_replace("/\bJSON\b/i", "TEXT", $sql);
    $sql = preg_replace("/\bDATETIME\b/i", "TEXT", $sql);
    $sql = preg_replace("/\s+AFTER\s+\w+/i", "", $sql);
    $sql = preg_replace("/ADD COLUMN IF NOT EXISTS/i", "ADD COLUMN", $sql);
    $sql = str_ireplace("INSERT OR IGNORE INTO", "INSERT OR IGNORE INTO", $sql);
    $sql = str_ireplace("CURRENT_TIMESTAMP", "CURRENT_TIMESTAMP", $sql);
    $sql = preg_replace("/,\s*UNIQUE KEY\s+\w+\s*(\([^)]*\))/i", ", UNIQUE $1", $sql);
    $sql = preg_replace("/,\s*KEY\s+\w+\s*\([^)]*\)/i", "", $sql);
    $sql = preg_replace("/,\s*INDEX\s+\w+\s*\([^)]*\)/i", "", $sql);
    $sql = preg_replace("/\)\s*ENGINE=.*$/is", ")", $sql);
    $sql = preg_replace("/\bCHAR\(\d+\)/i", "TEXT", $sql);
    return $sql;
}
function ensure_schema(?PDO $conn = null): void {
    static $done=false; if ($done) return; $done=true;
    $stmts = [
        <<<'SQL'
CREATE TABLE IF NOT EXISTS sponsor_ads (
  id VARCHAR(100) PRIMARY KEY,
  title VARCHAR(120) NOT NULL,
  description VARCHAR(300) NOT NULL,
  imageUrl VARCHAR(1000) NOT NULL DEFAULT '',
  linkUrl VARCHAR(1000) NOT NULL,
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
SQL,
        <<<'SQL'
CREATE TABLE IF NOT EXISTS sponsor_settings (
  setting_key VARCHAR(80) PRIMARY KEY,
  setting_value JSON NOT NULL,
  updated_at DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
SQL,
        <<<'SQL'
CREATE TABLE IF NOT EXISTS sponsor_pricing (
  tier ENUM('starter','standard','featured','exclusive') PRIMARY KEY,
  price BIGINT UNSIGNED NOT NULL,
  durationDays SMALLINT UNSIGNED NOT NULL,
  displayTitle VARCHAR(60) NOT NULL,
  updated_at DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
SQL,
        <<<'SQL'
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
SQL,
        <<<'SQL'
CREATE TABLE IF NOT EXISTS sponsor_metric_cooldowns (
  ad_id VARCHAR(100) NOT NULL,
  visitor_hash CHAR(64) NOT NULL,
  metric_type ENUM('impression','click') NOT NULL,
  last_at DATETIME NOT NULL,
  PRIMARY KEY (ad_id, visitor_hash, metric_type),
  INDEX idx_metric_last (last_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
SQL,
        <<<'SQL'
CREATE TABLE IF NOT EXISTS sponsor_audit_log (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  action_name VARCHAR(60) NOT NULL,
  ad_id VARCHAR(128) NULL,
  ip_address VARCHAR(45) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL,
  INDEX idx_audit_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
SQL,
        <<<'SQL'
INSERT OR IGNORE INTO sponsor_pricing(tier,price,durationDays,displayTitle,updated_at) VALUES
('starter',149000,1,'طرح شروع',CURRENT_TIMESTAMP),
('standard',590000,7,'طرح استاندارد',CURRENT_TIMESTAMP),
('featured',990000,14,'طرح ویژه',CURRENT_TIMESTAMP),
('exclusive',1790000,30,'اسپانسر انحصاری',CURRENT_TIMESTAMP)
SQL,
        <<<'SQL'
INSERT OR IGNORE INTO sponsor_settings(setting_key,setting_value,updated_at)
VALUES('placements',JSON_OBJECT('today',true,'footer',true,'bannerWidth',100,'bannerHeight',176),CURRENT_TIMESTAMP)
SQL,
        <<<'SQL'
ALTER TABLE sponsor_ads
  ADD COLUMN IF NOT EXISTS mediaType ENUM('image','video') NOT NULL DEFAULT 'image' AFTER imageUrl,
  ADD COLUMN IF NOT EXISTS mediaUrl VARCHAR(1000) NOT NULL DEFAULT '' AFTER mediaType,
  ADD COLUMN IF NOT EXISTS rewarded TINYINT(1) NOT NULL DEFAULT 0 AFTER rewardCoins
SQL,
        <<<'SQL'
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
SQL,
        <<<'SQL'
CREATE TABLE IF NOT EXISTS reward_coin_ledger (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  uid VARCHAR(128) NOT NULL,
  source_type ENUM('rewarded_ad','social_mission','prize_wheel') NOT NULL,
  source_id VARCHAR(128) NOT NULL,
  coins INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL,
  UNIQUE KEY uq_reward_credit_source (source_type, source_id),
  KEY idx_reward_ledger_user_date (uid, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
SQL,
        <<<'SQL'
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
SQL,
        <<<'SQL'
CREATE TABLE IF NOT EXISTS social_sponsor_missions (
  mission_id ENUM('bale_tapnfc','instagram_tapnfc') NOT NULL PRIMARY KEY,
  target_url VARCHAR(1000) NOT NULL,
  reward_coins SMALLINT UNSIGNED NOT NULL DEFAULT 150,
  active TINYINT(1) NOT NULL DEFAULT 1,
  updated_at DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
SQL,
        <<<'SQL'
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
SQL,
        <<<'SQL'
CREATE TABLE IF NOT EXISTS prize_wheel_config (
  config_id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  prizes_json JSON NOT NULL,
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  updated_at DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
SQL,
        <<<'SQL'
CREATE TABLE IF NOT EXISTS prize_wheel_spins (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  uid VARCHAR(128) NOT NULL,
  request_key CHAR(36) NOT NULL,
  prize_coins SMALLINT UNSIGNED NOT NULL,
  spun_at DATETIME NOT NULL,
  UNIQUE KEY uq_wheel_request (request_key),
  KEY idx_wheel_user_time (uid, spun_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
SQL,
        <<<'SQL'
INSERT OR IGNORE INTO social_sponsor_missions
  (mission_id, target_url, reward_coins, active, updated_at)
VALUES
  ('bale_tapnfc', 'https://ble.ir/join/3FruE362Hv', 150, 1, CURRENT_TIMESTAMP),
  ('instagram_tapnfc', 'https://instagram.com/tapnfc.ir', 150, 1, CURRENT_TIMESTAMP)
SQL,
        <<<'SQL'
INSERT OR IGNORE INTO prize_wheel_config (config_id, prizes_json, enabled, updated_at)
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
  CURRENT_TIMESTAMP
)
SQL,
        <<<'SQL'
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
SQL,
        <<<'SQL'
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
SQL,
        <<<'SQL'
ALTER TABLE refigho_devices
  ADD COLUMN IF NOT EXISTS legacy_myket_imported_at DATETIME NULL
SQL,
        <<<'SQL'
ALTER TABLE refigho_wallets
  ADD COLUMN IF NOT EXISTS nonce CHAR(24) NOT NULL DEFAULT '000000000000000000000000'
SQL,
        <<<'SQL'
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
SQL,
        <<<'SQL'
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
SQL,
        <<<'SQL'
ALTER TABLE myket_campaign_orders
  ADD COLUMN IF NOT EXISTS purchase_token_hash CHAR(64) NULL,
  ADD COLUMN IF NOT EXISTS receipt_sha256 CHAR(64) NULL
SQL,
        <<<'SQL'
CREATE UNIQUE INDEX IF NOT EXISTS uq_myket_campaign_purchase_token
  ON myket_campaign_orders (purchase_token_hash)
SQL,
    ];
    foreach ($stmts as $st) {
        $parts = [$st];
        if (preg_match('/^\s*ALTER TABLE\s+(\w+)\s+(.*)$/is', $st, $m) && substr_count(strtoupper($m[2]), 'ADD COLUMN') > 1) {
            $parts = [];
            foreach (preg_split('/,\s*(?=ADD COLUMN)/i', trim($m[2])) as $col) $parts[] = 'ALTER TABLE ' . $m[1] . ' ' . trim($col);
        }
        foreach ($parts as $one) { try { ($conn ?? db())->exec(sqlite_sql($one)); } catch (Throwable $e) { /* existing table/column: keep going */ } }
    }
}

function secure_session(): void {
    if (session_status() === PHP_SESSION_ACTIVE) return;
    ini_set('session.use_strict_mode', '1');
    ini_set('session.use_only_cookies', '1');
    session_name('refigho_ads_admin');
    session_set_cookie_params([
        // Required for credentialed requests from refigho.ai.studio to tapnfc.ir.
        'lifetime'=>0, 'path'=>'/', 'secure'=>true, 'httponly'=>true, 'samesite'=>'None'
    ]);
    session_start();
}
function require_admin(): void {
    secure_session();
    if (empty($_SESSION['refigho_admin'])) json_out(['error'=>'ابتدا وارد پنل مدیریت شوید.'], 401);
    $token = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
    if (!is_string($token) || empty($_SESSION['csrf']) || !hash_equals($_SESSION['csrf'], $token)) {
        json_out(['error'=>'اعتبارسنجی امنیتی درخواست ناموفق بود.'], 403);
    }
}
function require_server_signature(): void {
    $secret = envv('REF_ADS_SERVER_SECRET');
    $timestamp = $_SERVER['HTTP_X_REFIGHO_TIMESTAMP'] ?? '';
    $signature = $_SERVER['HTTP_X_REFIGHO_SIGNATURE'] ?? '';
    if (!$secret || strlen($secret) < 32 || !preg_match('/^\d{10}$/', (string)$timestamp) || abs(time() - (int)$timestamp) > 300
        || !preg_match('/^[a-f0-9]{64}$/', (string)$signature)) {
        json_out(['error'=>'امضای سرویس داخلی معتبر نیست.'], 401);
    }
    $expected = hash_hmac('sha256', $timestamp . '.' . raw_body(), $secret);
    if (!hash_equals($expected, $signature)) json_out(['error'=>'امضای سرویس داخلی معتبر نیست.'], 401);
}
function clean_text(mixed $v, int $max, string $field, bool $required=false): string {
    if (!is_string($v)) $v = '';
    $v = trim($v);
    if ($required && mb_strlen($v) < 2) json_out(['error'=>"فیلد {$field} الزامی است."], 422);
    if (mb_strlen($v) > $max) json_out(['error'=>"فیلد {$field} بیش از حد طولانی است."], 422);
    return $v;
}
function http_url(mixed $v, string $field, bool $required=false): string {
    $v = is_string($v) ? trim($v) : '';
    if ($v === '' && !$required) return '';
    if (!filter_var($v, FILTER_VALIDATE_URL)) json_out(['error'=>"آدرس {$field} معتبر نیست."], 422);
    $scheme = strtolower((string)parse_url($v, PHP_URL_SCHEME));
    if (!in_array($scheme, ['http','https'], true) || parse_url($v, PHP_URL_USER) !== null) {
        json_out(['error'=>"آدرس {$field} فقط می‌تواند HTTP یا HTTPS باشد."], 422);
    }
    return $v;
}
function tier(mixed $v): string {
    $v = is_string($v) ? $v : 'standard';
    if (!in_array($v, ['starter','standard','featured','exclusive'], true)) json_out(['error'=>'تعرفه نامعتبر است.'], 422);
    return $v;
}
function placement(mixed $v): string {
    $v = is_string($v) ? $v : 'today';
    if (!in_array($v, ['today','footer','both'], true)) json_out(['error'=>'جایگاه تبلیغ نامعتبر است.'], 422);
    return $v;
}
function int_range(mixed $v, int $min, int $max, int $default): int {
    if (!is_numeric($v)) return $default;
    return max($min, min($max, (int)round((float)$v)));
}
function ad_row(array $r): array {
    foreach (['active'] as $k) $r[$k] = (bool)$r[$k];
    foreach (['rewardCoins','durationSeconds','priority','durationDays','expiresAt','bannerWidth','bannerHeight','impressions','clicks'] as $k) $r[$k] = (int)$r[$k];
    $r['rewarded'] = (bool)($r['rewarded'] ?? false);
    $r['mediaType'] = in_array(($r['mediaType'] ?? 'image'), ['image','video'], true) ? $r['mediaType'] : 'image';
    $r['mediaUrl'] = (string)($r['mediaUrl'] ?? '');
    $hasMedia = $r['mediaUrl'] !== '' || $r['imageUrl'] !== '';
    $hasDestination = $r['linkUrl'] !== '';
    $r['live'] = $r['active'] && (!$r['expiresAt'] || $r['expiresAt'] >= (int)(microtime(true)*1000))
        && ($r['rewarded'] ? $hasMedia : ($hasMedia && $hasDestination));
    return $r;
}
function ad_input(array $in, bool $create=false): array {
    $tier = tier($in['packageTier'] ?? 'standard');
    $mediaType = (($in['mediaType'] ?? 'image') === 'video') ? 'video' : 'image';
    $rewarded = !empty($in['rewarded']);
    if ($mediaType === 'video' && !$rewarded) json_out(['error'=>'تبلیغ ویدئویی باید از نوع پاداشی باشد.'],422);
    $mediaUrl = http_url($in['mediaUrl'] ?? '', 'رسانه');
    $imageUrl = http_url($in['imageUrl'] ?? '', 'تصویر');
    $linkUrl = http_url($in['linkUrl'] ?? '', 'مقصد', !$rewarded);
    if ($rewarded && $mediaUrl === '' && $imageUrl === '') json_out(['error'=>'برای تبلیغ پاداشی، فایل تصویر یا ویدئو الزامی است.'], 422);
    if ($rewarded && $mediaType === 'video' && $mediaUrl === '') json_out(['error'=>'برای تبلیغ ویدئویی، فایل ویدئو الزامی است.'],422);
    if ($rewarded && $mediaType === 'image' && $imageUrl === '' && $mediaUrl !== '') $imageUrl = $mediaUrl;
    $duration = $rewarded ? ($mediaType === 'image' ? 10 : int_range($in['durationSeconds'] ?? 10,10,20,10)) : int_range($in['durationSeconds'] ?? 10,5,60,10);
    $defaults = ['starter'=>3,'standard'=>5,'featured'=>8,'exclusive'=>10];
    $days = int_range($in['durationDays'] ?? 7, 0, 365, 7);
    $expires = array_key_exists('expiresAt',$in) ? max(0,(int)$in['expiresAt']) : ($days ? (int)(microtime(true)*1000)+$days*86400000 : 0);
    return [
        'title'=>clean_text($in['title'] ?? '',120,'عنوان',true),
        'description'=>clean_text($in['description'] ?? '',300,'توضیحات',true),
        'imageUrl'=>$imageUrl,
        'mediaType'=>$mediaType,
        'mediaUrl'=>$mediaUrl,
        'linkUrl'=>$linkUrl,
        'rewardCoins'=>int_range($in['rewardCoins'] ?? 0,0,500,0),
        'rewarded'=>$rewarded ? 1 : 0,
        'durationSeconds'=>$duration,
        'active'=>!empty($in['active']) ? 1 : 0,
        'packageTier'=>$tier,
        'placement'=>placement($in['placement'] ?? 'today'),
        'priority'=>int_range($in['priority'] ?? $defaults[$tier],1,10,$defaults[$tier]),
        'durationDays'=>$days,
        'expiresAt'=>$expires,
        'brandLabel'=>clean_text($in['brandLabel'] ?? '',60,'نام برند'),
        'bannerWidth'=>int_range($in['bannerWidth'] ?? 100,65,100,100),
        'bannerHeight'=>int_range($in['bannerHeight'] ?? 160,80,260,160),
    ];
}
function admin_audit(string $action, ?string $id=null): void {
    $q=db()->prepare('INSERT INTO sponsor_audit_log(action_name, ad_id, ip_address, created_at) VALUES(?,?,?,CURRENT_TIMESTAMP)');
    $q->execute([$action,$id,substr($_SERVER['REMOTE_ADDR'] ?? '',0,45)]);
}
function get_ad(string $id): array {
    $q=db()->prepare('SELECT * FROM sponsor_ads WHERE id=?');
    $q->execute([$id]); $r=$q->fetch();
    if (!$r) json_out(['error'=>'تبلیغ پیدا نشد.'],404);
    return $r;
}
function update_ad(string $id, array $in): void {
    $old=get_ad($id);
    $allowed=['title','description','imageUrl','mediaType','mediaUrl','linkUrl','rewardCoins','rewarded','durationSeconds','active','packageTier','placement','priority','durationDays','expiresAt','brandLabel','bannerWidth','bannerHeight','impressions','clicks'];
    $patch=array_intersect_key($in,array_flip($allowed));
    if (!$patch) json_out(['error'=>'هیچ فیلدی برای تغییر ارسال نشده است.'],422);
    $vals=[];
    foreach ($patch as $k=>$v) {
        switch($k) {
            case 'title': $vals[$k]=clean_text($v,120,'عنوان',true); break;
            case 'description': $vals[$k]=clean_text($v,300,'توضیحات',true); break;
            case 'imageUrl': $vals[$k]=http_url($v,'تصویر'); break;
            case 'mediaUrl': $vals[$k]=http_url($v,'رسانه'); break;
            case 'mediaType': $vals[$k]=($v === 'video') ? 'video' : 'image'; break;
            case 'linkUrl': $vals[$k]=http_url($v,'مقصد'); break;
            case 'rewarded': $vals[$k]=$v ? 1 : 0; break;
            case 'packageTier': $vals[$k]=tier($v); break;
            case 'placement': $vals[$k]=placement($v); break;
            case 'brandLabel': $vals[$k]=clean_text($v,60,'نام برند'); break;
            case 'active': $vals[$k]=$v ? 1 : 0; break;
            case 'rewardCoins': $vals[$k]=int_range($v,0,500,0); break;
            case 'durationSeconds': $vals[$k]=int_range($v,10,20,10); break;
            case 'priority': $vals[$k]=int_range($v,1,10,5); break;
            case 'durationDays': $vals[$k]=int_range($v,0,365,0); break;
            case 'expiresAt': $vals[$k]=max(0,(int)$v); break;
            case 'bannerWidth': $vals[$k]=int_range($v,65,100,100); break;
            case 'bannerHeight': $vals[$k]=int_range($v,80,260,160); break;
            case 'impressions': case 'clicks': $vals[$k]=max(0,(int)$v); break;
        }
    }
    $finalMediaType=$vals['mediaType']??($old['mediaType']??'image');
    $finalRewarded=$vals['rewarded']??($old['rewarded']??0);
    $finalMediaUrl=$vals['mediaUrl']??($old['mediaUrl']??'');
    if ($finalMediaType==='video' && !(bool)$finalRewarded) json_out(['error'=>'تبلیغ ویدئویی باید از نوع پاداشی باشد.'],422);
    if ($finalMediaType==='video' && $finalMediaUrl==='') json_out(['error'=>'برای تبلیغ ویدئویی، فایل ویدئو الزامی است.'],422);
    $cols=array_keys($vals); $set=implode(',',array_map(fn($k)=>"`$k`=?", $cols));
    $stmt=db()->prepare("UPDATE sponsor_ads SET {$set}, updated_at=CURRENT_TIMESTAMP WHERE id=?");
    $stmt->execute([...array_values($vals),$id]);
}
function public_ads(): array {
    $q=db()->query("SELECT * FROM sponsor_ads WHERE active=1 AND (expiresAt=0 OR expiresAt>=CAST(strftime('%s','now') AS INTEGER)*1000) ORDER BY updated_at DESC");
    return array_map('ad_row',$q->fetchAll());
}
function csrf(): string {
    secure_session();
    if (empty($_SESSION['csrf'])) $_SESSION['csrf']=bin2hex(random_bytes(32));
    return $_SESSION['csrf'];
}

$method=method(); $path=path_info();

try {
    if (str_starts_with($path,'/api-proxy/') || $path==='/api-proxy') {
        // refigho.ai.studio (Google) returns 403 for Iranian IPs, so the app
        // reaches the foreign API through this relay on tapnfc.ir.
        // Only /api/* paths on the fixed upstream host are forwarded (no SSRF).
        $upstreamPath=substr($path,strlen('/api-proxy'));
        if (!str_starts_with($upstreamPath,'/api/')) json_out(['error'=>'مسیر پروکسی مجاز نیست.'],403);
        if (!in_array($method,['GET','POST'],true)) json_out(['error'=>'روش درخواست مجاز نیست.'],405);
        $query=(string)($_SERVER['QUERY_STRING'] ?? '');
        $target='https://refigho.ai.studio'.$upstreamPath.($query!==''?'?'.$query:'');
        $headers=[];
        foreach (['Content-Type'=>'CONTENT_TYPE','Authorization'=>'HTTP_AUTHORIZATION','X-Wallet-Token'=>'HTTP_X_WALLET_TOKEN','X-Coin-Receipt'=>'HTTP_X_COIN_RECEIPT'] as $name=>$key) {
            $v=trim((string)($_SERVER[$key] ?? ''));
            if ($v!=='') $headers[]=$name.': '.$v;
        }
        $headers[]='User-Agent: Refigho-Proxy/1.9';
        $ctx=stream_context_create(['http'=>[
            'method'=>$method,'timeout'=>30,'follow_location'=>0,'ignore_errors'=>true,
            'header'=>implode("\r\n",$headers),
            'content'=>$method==='POST'?raw_body():'',
        ]]);
        $body=@file_get_contents($target,false,$ctx);
        if ($body===false || empty($http_response_header)) {
            json_out(['error'=>'سرور اصلی رفیقو در دسترس نیست؛ کمی بعد دوباره تلاش کنید.'],502);
        }
        $status=502; $contentType='application/json; charset=utf-8';
        foreach ($http_response_header as $line) {
            if (preg_match('#^HTTP/\S+\s+(\d{3})#',$line,$m)) $status=(int)$m[1];
            if (stripos($line,'Content-Type:')===0) $contentType=trim(substr($line,13));
        }
        http_response_code($status);
        header('Content-Type: '.$contentType);
        header('Cache-Control: no-store');
        echo $body;
        exit;
    }
    if ($path==='/health' && $method==='GET') json_out(['ok'=>true,'service'=>'refigho-sponsor-api','version'=>API_VERSION]);
    if ($path==='/radio-proxy' && $method==='GET') {
        // IRIB (iranseda) streams are unreachable from the foreign server and
        // have no CORS for in-app playback, so they are relayed from here.
        // Strict allowlist: only iranseda.ir hosts, https only.
        $target=(string)($_GET['url'] ?? '');
        $parts=parse_url($target);
        $host=strtolower((string)($parts['host'] ?? ''));
        if (($parts['scheme'] ?? '') !== 'https' || !($host==='iranseda.ir' || str_ends_with($host,'.iranseda.ir'))) {
            json_out(['error'=>'منبع رادیو مجاز نیست.'],403);
        }
        $ctx=stream_context_create(['http'=>['timeout'=>15,'follow_location'=>1,'max_redirects'=>3,
            'header'=>"User-Agent: Refigho/1.0\r\nAccept: */*\r\n"]]);
        $isPlaylist=str_ends_with(strtolower((string)($parts['path'] ?? '')),'.m3u8');
        if ($isPlaylist) {
            $body=@file_get_contents($target,false,$ctx);
            if ($body===false) json_out(['error'=>'استریم رادیو در دسترس نیست.'],502);
            $base=substr($target,0,strrpos($target,'/')+1);
            $lines=preg_split('/\r?\n/',$body);
            foreach ($lines as &$line) {
                $trim=trim($line);
                if ($trim==='' || str_starts_with($trim,'#')) {
                    if (preg_match('/URI="([^"]+)"/',$line,$m)) {
                        $abs=str_starts_with($m[1],'http') ? $m[1] : $base.$m[1];
                        $line=str_replace($m[1],'/refigho-api/radio-proxy?url='.urlencode($abs),$line);
                    }
                    continue;
                }
                $abs=str_starts_with($trim,'http') ? $trim : $base.$trim;
                $line='/refigho-api/radio-proxy?url='.urlencode($abs);
            }
            unset($line);
            header('Content-Type: application/vnd.apple.mpegurl');
            header('Cache-Control: no-store');
            header('Access-Control-Allow-Origin: *');
            echo implode("\n",$lines);
            exit;
        }
        $fp=@fopen($target,'rb',false,$ctx);
        if (!$fp) json_out(['error'=>'استریم رادیو در دسترس نیست.'],502);
        header('Content-Type: audio/aac');
        header('Cache-Control: no-store');
        header('Access-Control-Allow-Origin: *');
        while (!feof($fp)) { echo fread($fp,65536); flush(); }
        fclose($fp);
        exit;
    }
    if ($path==='/internal/readiness' && $method==='POST') {
        require_server_signature();
        // Architecture: everything stays on the foreign server; only sponsor
        // ads admin/orders live here on tapnfc.ir. Wallet tables are required
        // only if the caller says the wallet cutover is enabled.
        $in=body_json();
        $required=['sponsor_ads','sponsor_pricing','myket_campaign_orders'];
        if (!empty($in['requireWallet'])) $required=array_merge($required,['refigho_wallets','refigho_wallet_ledger','myket_coin_purchases']);
        $found=db()->query("SELECT name FROM sqlite_master WHERE type='table'")->fetchAll(PDO::FETCH_COLUMN);
        $missing=array_values(array_diff($required,$found));
        if ($missing) json_out(['ok'=>false,'version'=>API_VERSION,'missingTables'=>$missing],503);
        json_out(['ok'=>true,'version'=>API_VERSION]);
    }
    if ($path==='/internal/wallet/read' && $method==='POST') {
        require_server_signature();
        $in=body_json();
        $uid=clean_text($in['uid']??'',128,'شناسه دستگاه',true);
        $q=db()->prepare("SELECT w.uid,w.coins,date(w.last_daily_date) AS lastDailyDate,w.ads_watched,w.nonce,w.recent_ad_claims,w.claimed_social_missions,w.version,d.legacy_myket_imported_at FROM refigho_wallets w LEFT JOIN refigho_devices d ON d.uid=w.uid WHERE w.uid=?");
        $q->execute([$uid]); $row=$q->fetch();
        if (!$row) json_out(['found'=>false]);
        json_out(['found'=>true,'wallet'=>[
            'uid'=>$row['uid'],'coins'=>(int)$row['coins'],'lastDailyDate'=>$row['lastDailyDate'],
            'adsWatched'=>(int)$row['ads_watched'],'nonce'=>$row['nonce'],
            'recentAdClaims'=>json_decode($row['recent_ad_claims'],true) ?: [],
            'claimedSocialMissions'=>json_decode($row['claimed_social_missions'],true) ?: [],
            'version'=>(int)$row['version'],
            'legacyMyketImported'=>!empty($row['legacy_myket_imported_at'])
        ]]);
    }
    if ($path==='/internal/wallet/commit' && $method==='POST') {
        require_server_signature();
        $in=body_json();
        $uid=clean_text($in['uid']??'',128,'شناسه دستگاه',true);
        $state=$in['state']??null;
        if (!is_array($state)) json_out(['error'=>'وضعیت کیف پول معتبر نیست.'],422);
        $coins=int_range($state['coins']??null,0,100000000,0);
        $lastDailyDate=clean_text($state['lastDailyDate']??'',10,'تاریخ کیف پول',true);
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/',$lastDailyDate)) json_out(['error'=>'تاریخ کیف پول معتبر نیست.'],422);
        $adsWatched=int_range($state['adsWatched']??0,0,2147483647,0);
        $nonce=clean_text($state['nonce']??'',24,'شناسه امنیتی',true);
        if (!preg_match('/^[a-f0-9]{24}$/',$nonce)) json_out(['error'=>'شناسه امنیتی کیف پول معتبر نیست.'],422);
        $claims=$state['recentAdClaims']??[]; $social=$state['claimedSocialMissions']??[];
        if (!is_array($claims) || !is_array($social) || count($claims)>100 || count($social)>10) json_out(['error'=>'سوابق کیف پول معتبر نیست.'],422);
        $claims=array_values(array_filter(array_map('intval',$claims),fn($v)=>$v>0));
        $allowedSocial=['instagram_tapnfc','bale_tapnfc'];
        $social=array_values(array_unique(array_filter($social,fn($v)=>is_string($v)&&in_array($v,$allowedSocial,true))));
        $expectedVersion=int_range($in['expectedVersion']??0,0,PHP_INT_MAX,0);
        $sourceType=$in['sourceType']??'admin_adjustment';
        $allowedSources=['migration','myket_coin_purchase','rewarded_ad','social_mission','prize_wheel','feature_spend','daily_bonus','admin_adjustment'];
        if (!is_string($sourceType)||!in_array($sourceType,$allowedSources,true)) json_out(['error'=>'نوع تراکنش کیف پول معتبر نیست.'],422);
        $sourceId=clean_text($in['sourceId']??'',160,'شناسه تراکنش',true);
        $pdo=db(); $pdo->beginTransaction();
        try {
            $pdo->prepare("INSERT INTO refigho_devices(uid,auth_mode,active,created_at,last_seen_at) VALUES(?,'legacy_anonymous',1,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP) ON CONFLICT(uid) DO UPDATE SET last_seen_at=CURRENT_TIMESTAMP,active=1")->execute([$uid]);
            $q=$pdo->prepare('SELECT coins,version FROM refigho_wallets WHERE uid=?');
            $q->execute([$uid]); $current=$q->fetch();
            if ($current && (int)$current['version'] !== $expectedVersion) {
                $dupe=$pdo->prepare('SELECT uid FROM refigho_wallet_ledger WHERE source_type=? AND source_id=?');
                $dupe->execute([$sourceType,$sourceId]); $prior=$dupe->fetchColumn();
                if ($prior === $uid) {
                    $pdo->commit();
                    $read=$pdo->prepare("SELECT uid,coins,date(last_daily_date) AS lastDailyDate,ads_watched,nonce,recent_ad_claims,claimed_social_missions,version FROM refigho_wallets WHERE uid=?");
                    $read->execute([$uid]); $r=$read->fetch();
                    json_out(['ok'=>true,'alreadyCommitted'=>true,'wallet'=>[
                        'uid'=>$r['uid'],'coins'=>(int)$r['coins'],'lastDailyDate'=>$r['lastDailyDate'],
                        'adsWatched'=>(int)$r['ads_watched'],'nonce'=>$r['nonce'],
                        'recentAdClaims'=>json_decode($r['recent_ad_claims'],true) ?: [],
                        'claimedSocialMissions'=>json_decode($r['claimed_social_missions'],true) ?: [],
                        'version'=>(int)$r['version']
                    ]]);
                }
                $pdo->rollBack(); json_out(['error'=>'کیف پول هم‌زمان تغییر کرده است؛ دوباره تلاش کنید.'],409);
            }
            $oldCoins=$current ? (int)$current['coins'] : 0;
            if (!$current && $expectedVersion !== 0) { $pdo->rollBack(); json_out(['error'=>'نسخه کیف پول با سرور هماهنگ نیست.'],409); }
            $delta=$coins-$oldCoins;
            if (!$current) {
                $pdo->prepare('INSERT INTO refigho_wallets(uid,coins,last_daily_date,ads_watched,last_rewarded_at,recent_ad_claims,claimed_social_missions,nonce,version,created_at,updated_at) VALUES(?,?,?,?,NULL,?,?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)')
                    ->execute([$uid,$coins,$lastDailyDate,$adsWatched,json_encode($claims),json_encode($social),$nonce,1]);
            } else {
                $pdo->prepare('UPDATE refigho_wallets SET coins=?,last_daily_date=?,ads_watched=?,last_rewarded_at=?,recent_ad_claims=?,claimed_social_missions=?,nonce=?,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE uid=?')
                    ->execute([$coins,$lastDailyDate,$adsWatched,$claims ? date('Y-m-d H:i:s',(int)(end($claims)/1000)) : null,json_encode($claims),json_encode($social),$nonce,$uid]);
            }
            // Record every committed state mutation, including zero-coin changes.
            // This makes retries idempotent even when the HTTP response is lost.
            $pdo->prepare('INSERT INTO refigho_wallet_ledger(uid,source_type,source_id,delta_coins,balance_after,metadata,created_at) VALUES(?,?,?,?,?,?,CURRENT_TIMESTAMP)')
                ->execute([$uid,$sourceType,$sourceId,$delta,$coins,json_encode([
                    'expectedVersion'=>$expectedVersion,
                    'previousBalance'=>$oldCoins,
                    'newBalance'=>$coins
                ])]);
            $pdo->commit();
            $read=$pdo->prepare("SELECT uid,coins,date(last_daily_date) AS lastDailyDate,ads_watched,nonce,recent_ad_claims,claimed_social_missions,version FROM refigho_wallets WHERE uid=?");
            $read->execute([$uid]); $r=$read->fetch();
            json_out(['ok'=>true,'alreadyCommitted'=>false,'wallet'=>[
                'uid'=>$r['uid'],'coins'=>(int)$r['coins'],'lastDailyDate'=>$r['lastDailyDate'],
                'adsWatched'=>(int)$r['ads_watched'],'nonce'=>$r['nonce'],
                'recentAdClaims'=>json_decode($r['recent_ad_claims'],true) ?: [],
                'claimedSocialMissions'=>json_decode($r['claimed_social_missions'],true) ?: [],
                'version'=>(int)$r['version']
            ]]);
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            throw $e;
        }
    }

    if ($path==='/internal/rewards/social/open' && $method==='POST') {
        require_server_signature();
        $in=body_json();
        $uid=clean_text($in['uid']??'',128,'شناسه دستگاه',true);
        $missionId=$in['missionId']??'';
        if (!in_array($missionId,['bale_tapnfc','instagram_tapnfc'],true)) json_out(['error'=>'ماموریت معتبر نیست.'],422);
        $tokenHash=strtolower(clean_text($in['tokenHash']??'',64,'هش ماموریت',true));
        if (!preg_match('/^[a-f0-9]{64}$/',$tokenHash)) json_out(['error'=>'توکن ماموریت معتبر نیست.'],422);
        $pdo=db(); $pdo->beginTransaction();
        try {
            $q=$pdo->prepare('SELECT target_url,reward_coins FROM social_sponsor_missions WHERE mission_id=? AND active=1');
            $q->execute([$missionId]); $mission=$q->fetch();
            if (!$mission) { $pdo->rollBack(); json_out(['error'=>'ماموریت فعالی پیدا نشد.'],404); }
            $q=$pdo->prepare('SELECT id,status,opened_at,attempt_token_hash FROM social_sponsor_claims WHERE uid=? AND mission_id=?');
            $q->execute([$uid,$missionId]); $claim=$q->fetch();
            if ($claim && $claim['status']==='claimed') { $pdo->rollBack(); json_out(['error'=>'پاداش این ماموریت قبلاً دریافت شده است.'],409); }
            if ($claim && $claim['status']==='opened' && strtotime($claim['opened_at'])>time()-1200) {
                $pdo->rollBack(); json_out(['error'=>'این ماموریت قبلاً باز شده؛ به برنامه برگردید و پاداش را دریافت کنید.'],409);
            }
            if ($claim) {
                $pdo->prepare("UPDATE social_sponsor_claims SET attempt_token_hash=?,opened_at=CURRENT_TIMESTAMP,returned_at=NULL,status='opened' WHERE id=?")
                    ->execute([$tokenHash,$claim['id']]);
            } else {
                $pdo->prepare("INSERT INTO social_sponsor_claims(uid,mission_id,attempt_token_hash,opened_at,status) VALUES(?,?,?,CURRENT_TIMESTAMP,'opened')")
                    ->execute([$uid,$missionId,$tokenHash]);
            }
            $pdo->commit();
            json_out(['ok'=>true,'targetUrl'=>$mission['target_url'],'rewardCoins'=>(int)$mission['reward_coins'],'minAwaySeconds'=>0]);
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            throw $e;
        }
    }
    if ($path==='/internal/rewards/social/return' && $method==='POST') {
        require_server_signature();
        $in=body_json();
        $uid=clean_text($in['uid']??'',128,'شناسه دستگاه',true);
        $missionId=$in['missionId']??'';
        $tokenHash=strtolower(clean_text($in['tokenHash']??'',64,'هش ماموریت',true));
        if (!in_array($missionId,['bale_tapnfc','instagram_tapnfc'],true) || !preg_match('/^[a-f0-9]{64}$/',$tokenHash)) json_out(['error'=>'اطلاعات بازگشت معتبر نیست.'],422);
        $q=db()->prepare('SELECT id,status,attempt_token_hash FROM social_sponsor_claims WHERE uid=? AND mission_id=?');
        $q->execute([$uid,$missionId]); $claim=$q->fetch();
        if (!$claim || !hash_equals($claim['attempt_token_hash'],$tokenHash)) json_out(['error'=>'نشست بازگشت ماموریت پیدا نشد.'],404);
        if ($claim['status']==='claimed') json_out(['ok'=>true,'alreadyClaimed'=>true]);
        if ($claim['status']!=='returned') {
            $q=db()->prepare("UPDATE social_sponsor_claims SET returned_at=CURRENT_TIMESTAMP,status='returned' WHERE id=? AND status='opened'");
            $q->execute([$claim['id']]);
        }
        json_out(['ok'=>true,'returned'=>true]);
    }
    if ($path==='/internal/rewards/social/claim' && $method==='POST') {
        require_server_signature();
        $in=body_json();
        $uid=clean_text($in['uid']??'',128,'شناسه دستگاه',true);
        $missionId=$in['missionId']??'';
        $tokenHash=strtolower(clean_text($in['tokenHash']??'',64,'هش ماموریت',true));
        if (!in_array($missionId,['bale_tapnfc','instagram_tapnfc'],true) || !preg_match('/^[a-f0-9]{64}$/',$tokenHash)) json_out(['error'=>'اطلاعات پاداش معتبر نیست.'],422);
        $pdo=db(); $pdo->beginTransaction();
        try {
            $q=$pdo->prepare('SELECT id,status,attempt_token_hash FROM social_sponsor_claims WHERE uid=? AND mission_id=?');
            $q->execute([$uid,$missionId]); $claim=$q->fetch();
            if (!$claim || !hash_equals($claim['attempt_token_hash'],$tokenHash)) { $pdo->rollBack(); json_out(['error'=>'نشست ماموریت معتبر نیست.'],404); }
            $q=$pdo->prepare("SELECT reward_coins FROM social_sponsor_missions WHERE mission_id=? AND active=1");
            $q->execute([$missionId]); $mission=$q->fetch();
            if (!$mission) { $pdo->rollBack(); json_out(['error'=>'ماموریت غیرفعال شده است.'],409); }
            $q=$pdo->prepare("SELECT uid,coins,date(last_daily_date) AS lastDailyDate,ads_watched,nonce,recent_ad_claims,claimed_social_missions,version FROM refigho_wallets WHERE uid=?");
            $q->execute([$uid]); $wallet=$q->fetch();
            if (!$wallet) { $pdo->rollBack(); json_out(['error'=>'کیف پول دستگاه پیدا نشد.'],409); }
            if ($claim['status']==='claimed') {
                $pdo->commit();
                json_out(['ok'=>true,'alreadyClaimed'=>true,'earnedCoins'=>0,'wallet'=>[
                    'uid'=>$wallet['uid'],'coins'=>(int)$wallet['coins'],'lastDailyDate'=>$wallet['lastDailyDate'],
                    'adsWatched'=>(int)$wallet['ads_watched'],'nonce'=>$wallet['nonce'],
                    'recentAdClaims'=>json_decode($wallet['recent_ad_claims'],true) ?: [],
                    'claimedSocialMissions'=>json_decode($wallet['claimed_social_missions'],true) ?: [],
                    'version'=>(int)$wallet['version']
                ]]);
            }
            if ($claim['status']!=='returned') { $pdo->rollBack(); json_out(['error'=>'ابتدا لینک ماموریت را باز کنید و به رفیقو برگردید.'],425); }
            $reward=(int)$mission['reward_coins']; $old=(int)$wallet['coins']; $new=min(100000000,$old+$reward); $delta=$new-$old;
            $sourceId='social:'.hash('sha256',$uid.':'.$missionId);
            $social=json_decode($wallet['claimed_social_missions'],true); if (!is_array($social)) $social=[];
            $social=array_values(array_unique(array_merge($social,[$missionId])));
            $pdo->prepare("INSERT INTO reward_coin_ledger(uid,source_type,source_id,coins,created_at) VALUES(?,'social_mission',?,?,CURRENT_TIMESTAMP)")
                ->execute([$uid,$sourceId,$reward]);
            if ($delta>0) {
                $pdo->prepare("INSERT INTO refigho_wallet_ledger(uid,source_type,source_id,delta_coins,balance_after,metadata,created_at) VALUES(?,'social_mission',?,?,?, ?,CURRENT_TIMESTAMP)")
                    ->execute([$uid,$sourceId,$delta,$new,json_encode(['missionId'=>$missionId])]);
            }
            $pdo->prepare('UPDATE refigho_wallets SET coins=?,claimed_social_missions=?,nonce=?,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE uid=?')
                ->execute([$new,json_encode($social),bin2hex(random_bytes(12)),$uid]);
            $pdo->prepare("UPDATE social_sponsor_claims SET status='claimed',claimed_at=CURRENT_TIMESTAMP WHERE id=?")->execute([$claim['id']]);
            $pdo->commit();
            $q=$pdo->prepare("SELECT uid,coins,date(last_daily_date) AS lastDailyDate,ads_watched,nonce,recent_ad_claims,claimed_social_missions,version FROM refigho_wallets WHERE uid=?");
            $q->execute([$uid]); $r=$q->fetch();
            json_out(['ok'=>true,'alreadyClaimed'=>false,'earnedCoins'=>$delta,'wallet'=>[
                'uid'=>$r['uid'],'coins'=>(int)$r['coins'],'lastDailyDate'=>$r['lastDailyDate'],
                'adsWatched'=>(int)$r['ads_watched'],'nonce'=>$r['nonce'],
                'recentAdClaims'=>json_decode($r['recent_ad_claims'],true) ?: [],
                'claimedSocialMissions'=>json_decode($r['claimed_social_missions'],true) ?: [],
                'version'=>(int)$r['version']
            ]]);
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            throw $e;
        }
    }
    if ($path==='/internal/rewards/wheel/status' && $method==='POST') {
        require_server_signature();
        $in=body_json();
        $uid=clean_text($in['uid']??'',128,'شناسه دستگاه',true);
        $q=db()->prepare('SELECT prizes_json,enabled FROM prize_wheel_config WHERE config_id=1');
        $q->execute(); $config=$q->fetch();
        $q=db()->prepare('SELECT spun_at FROM prize_wheel_spins WHERE uid=? ORDER BY spun_at DESC LIMIT 1');
        $q->execute([$uid]); $last=$q->fetchColumn();
        $next=$last ? (strtotime((string)$last)+86400)*1000 : 0;
        json_out([
            'enabled'=>$config ? (bool)$config['enabled'] : false,
            'prizes'=>$config ? (json_decode($config['prizes_json'],true) ?: []) : [],
            'nextAvailableAt'=>$next,
            'canSpin'=>(!$config || !(bool)$config['enabled']) ? false : (!$next || $next<=((int)(microtime(true)*1000)))
        ]);
    }
    if ($path==='/internal/rewards/wheel/spin' && $method==='POST') {
        require_server_signature();
        $in=body_json();
        $uid=clean_text($in['uid']??'',128,'شناسه دستگاه',true);
        $requestKey=clean_text($in['requestKey']??'',36,'شناسه چرخش',true);
        if (!preg_match('/^[a-f0-9-]{32,36}$/',$requestKey)) json_out(['error'=>'شناسه چرخش معتبر نیست.'],422);
        $pdo=db(); $pdo->beginTransaction();
        try {
            $q=$pdo->prepare('SELECT id,uid,prize_coins,spun_at FROM prize_wheel_spins WHERE request_key=?');
            $q->execute([$requestKey]); $existing=$q->fetch();
            if ($existing) {
                if (!hash_equals((string)$existing['uid'],$uid)) { $pdo->rollBack(); json_out(['error'=>'این درخواست چرخش متعلق به دستگاه دیگری است.'],409); }
                $q=$pdo->prepare("SELECT uid,coins,date(last_daily_date) AS lastDailyDate,ads_watched,nonce,recent_ad_claims,claimed_social_missions,version FROM refigho_wallets WHERE uid=?");
                $q->execute([$uid]); $r=$q->fetch();
                if (!$r) { $pdo->rollBack(); json_out(['error'=>'کیف پول پیدا نشد.'],409); }
                $pdo->commit();
                json_out(['ok'=>true,'alreadySpun'=>true,'prizeCoins'=>(int)$existing['prize_coins'],'wallet'=>[
                    'uid'=>$r['uid'],'coins'=>(int)$r['coins'],'lastDailyDate'=>$r['lastDailyDate'],
                    'adsWatched'=>(int)$r['ads_watched'],'nonce'=>$r['nonce'],
                    'recentAdClaims'=>json_decode($r['recent_ad_claims'],true) ?: [],
                    'claimedSocialMissions'=>json_decode($r['claimed_social_missions'],true) ?: [],
                    'version'=>(int)$r['version']
                ]]);
            }
            $q=$pdo->prepare('SELECT uid,coins,date(last_daily_date) AS lastDailyDate,ads_watched,nonce,recent_ad_claims,claimed_social_missions,version FROM refigho_wallets WHERE uid=?');
            $q->execute([$uid]); $wallet=$q->fetch();
            if (!$wallet) { $pdo->rollBack(); json_out(['error'=>'کیف پول دستگاه پیدا نشد.'],409); }
            $q=$pdo->prepare('SELECT id FROM prize_wheel_spins WHERE uid=? AND spun_at>=datetime(\'now\',\'-24 hours\') LIMIT 1');
            $q->execute([$uid]);
            if ($q->fetch()) { $pdo->rollBack(); json_out(['error'=>'شما در ۲۴ ساعت گذشته گردونه را چرخانده‌اید.'],429); }
            $q=$pdo->prepare('SELECT prizes_json,enabled FROM prize_wheel_config WHERE config_id=1');
            $q->execute(); $config=$q->fetch();
            if (!$config || !(bool)$config['enabled']) { $pdo->rollBack(); json_out(['error'=>'گردونه شانس فعلاً غیرفعال است.'],503); }
            $prizes=json_decode($config['prizes_json'],true);
            if (!is_array($prizes) || count($prizes)<1) { $pdo->rollBack(); json_out(['error'=>'تنظیمات جوایز گردونه معتبر نیست.'],500); }
            $sum=array_sum(array_map(fn($v)=>(int)($v['probability']??0),$prizes));
            if ($sum!==100) { $pdo->rollBack(); json_out(['error'=>'مجموع احتمال جوایز باید دقیقاً ۱۰۰ باشد.'],500); }
            $roll=random_int(1,100); $cursor=0; $prize=0;
            foreach($prizes as $item){$cursor+=(int)$item['probability'];if($roll<=$cursor){$prize=(int)$item['coins'];break;}}
            if ($prize<1 || $prize>1000) { $pdo->rollBack(); json_out(['error'=>'مقدار جایزه گردونه معتبر نیست.'],500); }
            $new=min(100000000,(int)$wallet['coins']+$prize); $delta=$new-(int)$wallet['coins'];
            $pdo->prepare('INSERT INTO prize_wheel_spins(uid,request_key,prize_coins,spun_at) VALUES(?,?,?,CURRENT_TIMESTAMP)')->execute([$uid,$requestKey,$prize]);
            $pdo->prepare("INSERT INTO reward_coin_ledger(uid,source_type,source_id,coins,created_at) VALUES(?,'prize_wheel',?,?,CURRENT_TIMESTAMP)")->execute([$uid,$requestKey,$prize]);
            if($delta>0){$pdo->prepare("INSERT INTO refigho_wallet_ledger(uid,source_type,source_id,delta_coins,balance_after,metadata,created_at) VALUES(?,'prize_wheel',?,?,?, ?,CURRENT_TIMESTAMP)")->execute([$uid,$requestKey,$delta,$new,json_encode(['requestKey'=>$requestKey])]);}
            $pdo->prepare('UPDATE refigho_wallets SET coins=?,nonce=?,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE uid=?')->execute([$new,bin2hex(random_bytes(12)),$uid]);
            $pdo->commit();
            $q=$pdo->prepare("SELECT uid,coins,date(last_daily_date) AS lastDailyDate,ads_watched,nonce,recent_ad_claims,claimed_social_missions,version FROM refigho_wallets WHERE uid=?");
            $q->execute([$uid]); $r=$q->fetch();
            json_out(['ok'=>true,'alreadySpun'=>false,'prizeCoins'=>$prize,'wallet'=>[
                'uid'=>$r['uid'],'coins'=>(int)$r['coins'],'lastDailyDate'=>$r['lastDailyDate'],
                'adsWatched'=>(int)$r['ads_watched'],'nonce'=>$r['nonce'],
                'recentAdClaims'=>json_decode($r['recent_ad_claims'],true) ?: [],
                'claimedSocialMissions'=>json_decode($r['claimed_social_missions'],true) ?: [],
                'version'=>(int)$r['version']
            ]]);
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            throw $e;
        }
    }

    if ($path==='/internal/rewards/ads/start' && $method==='POST') {
        require_server_signature();
        $in=body_json();
        $uid=clean_text($in['uid']??'',128,'شناسه دستگاه',true);
        $sessionId=clean_text($in['sessionId']??'',36,'شناسه نشست',true);
        $adId=clean_text($in['adId']??'',100,'شناسه تبلیغ',true);
        $mediaType=($in['mediaType']??'image')==='video'?'video':'image';
        $rewardCoins=int_range($in['rewardCoins']??0,1,500,0);
        $required=int_range($in['requiredSeconds']??10,10,20,10);
        if ($mediaType==='image') $required=10;
        $tokenHash=strtolower(clean_text($in['tokenHash']??'',64,'هش نشست',true));
        if (!preg_match('/^[a-f0-9-]{32,36}$/',$sessionId) || !preg_match('/^[a-f0-9]{64}$/',$tokenHash) || $rewardCoins<1) {
            json_out(['error'=>'اطلاعات نشست تبلیغ معتبر نیست.'],422);
        }
        $expiresAt=int_range($in['expiresAt']??0,1,PHP_INT_MAX,0);
        $minCompleteAt=int_range($in['minCompleteAt']??0,1,PHP_INT_MAX,0);
        if ($expiresAt<=$minCompleteAt || $minCompleteAt<=(int)(microtime(true)*1000)) json_out(['error'=>'زمان‌بندی نشست تبلیغ معتبر نیست.'],422);
        db()->prepare("INSERT INTO sponsor_reward_sessions(id,uid,ad_id,media_type,reward_coins,required_seconds,token_hash,status,started_at,min_complete_at,expires_at,last_progress_seconds,last_heartbeat_at,created_at) VALUES(?,?,?,?,?,?,?,'started',CURRENT_TIMESTAMP,FROM_UNIXTIME(?/1000),FROM_UNIXTIME(?/1000),0,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)")
            ->execute([$sessionId,$uid,$adId,$mediaType,$rewardCoins,$required,$tokenHash,$minCompleteAt,$expiresAt]);
        json_out(['ok'=>true,'sessionId'=>$sessionId]);
    }
    if ($path==='/internal/rewards/ads/progress' && $method==='POST') {
        require_server_signature();
        $in=body_json();
        $uid=clean_text($in['uid']??'',128,'شناسه دستگاه',true);
        $sessionId=clean_text($in['sessionId']??'',36,'شناسه نشست',true);
        $tokenHash=strtolower(clean_text($in['tokenHash']??'',64,'هش نشست',true));
        $elapsed=int_range($in['elapsedSeconds']??0,0,20,0);
        $pdo=db(); $pdo->beginTransaction();
        try {
            $q=$pdo->prepare('SELECT * FROM sponsor_reward_sessions WHERE id=?');
            $q->execute([$sessionId]); $session=$q->fetch();
            if (!$session || $session['uid']!==$uid || !hash_equals($session['token_hash'],$tokenHash) || $session['status']!=='started' || strtotime($session['expires_at'])<time()) {
                $pdo->rollBack(); json_out(['error'=>'نشست ویدئو معتبر یا فعال نیست.'],409);
            }
            if ($elapsed<(int)$session['last_progress_seconds']) { $pdo->rollBack(); json_out(['error'=>'پیشرفت ویدئو نمی‌تواند به عقب برگردد.'],409); }
            $serverElapsed=max(0,time()-strtotime($session['started_at']));
            if ($elapsed>$serverElapsed+2 || $elapsed>(int)$session['required_seconds']) {
                $pdo->rollBack(); json_out(['error'=>'پیشرفت اعلام‌شده از زمان واقعی نشست جلوتر است.'],422);
            }
            $pdo->prepare('UPDATE sponsor_reward_sessions SET last_progress_seconds=?,last_heartbeat_at=CURRENT_TIMESTAMP WHERE id=?')
                ->execute([$elapsed,$sessionId]);
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            throw $e;
        }
        json_out(['ok'=>true,'acceptedSeconds'=>$elapsed]);
    }
    if ($path==='/internal/rewards/ads/complete' && $method==='POST') {
        require_server_signature();
        $in=body_json();
        $uid=clean_text($in['uid']??'',128,'شناسه دستگاه',true);
        $sessionId=clean_text($in['sessionId']??'',36,'شناسه نشست',true);
        $tokenHash=strtolower(clean_text($in['tokenHash']??'',64,'هش نشست',true));
        $pdo=db(); $pdo->beginTransaction();
        try {
            $q=$pdo->prepare('SELECT * FROM sponsor_reward_sessions WHERE id=?');
            $q->execute([$sessionId]); $session=$q->fetch();
            if (!$session || $session['uid']!==$uid || !hash_equals($session['token_hash'],$tokenHash)) {
                $pdo->rollBack(); json_out(['error'=>'نشست پاداش معتبر نیست.'],403);
            }
            if ($session['status']==='completed') {
                $q=$pdo->prepare('SELECT coins FROM sponsor_reward_completions WHERE session_id=?');
                $q->execute([$sessionId]); $completedCoins=(int)$q->fetchColumn();
                $q=$pdo->prepare("SELECT uid,coins,date(last_daily_date) AS lastDailyDate,ads_watched,nonce,recent_ad_claims,claimed_social_missions,version FROM refigho_wallets WHERE uid=?");
                $q->execute([$uid]); $r=$q->fetch();
                if (!$r) { $pdo->rollBack(); json_out(['error'=>'کیف پول پس از تکمیل پاداش پیدا نشد.'],409); }
                $pdo->commit();
                json_out(['ok'=>true,'alreadyCompleted'=>true,'earnedCoins'=>$completedCoins,'wallet'=>[
                    'uid'=>$r['uid'],'coins'=>(int)$r['coins'],'lastDailyDate'=>$r['lastDailyDate'],
                    'adsWatched'=>(int)$r['ads_watched'],'nonce'=>$r['nonce'],
                    'recentAdClaims'=>json_decode($r['recent_ad_claims'],true) ?: [],
                    'claimedSocialMissions'=>json_decode($r['claimed_social_missions'],true) ?: [],
                    'version'=>(int)$r['version']
                ]]);
            }
            if ($session['status']!=='started' || strtotime($session['expires_at'])<time() || strtotime($session['min_complete_at'])>time()) {
                $pdo->rollBack(); json_out(['error'=>'زمان مشاهده تبلیغ هنوز کامل نشده یا نشست منقضی شده است.'],425);
            }
            if ($session['media_type']==='video' && (int)$session['last_progress_seconds']<(int)$session['required_seconds']) {
                $pdo->rollBack(); json_out(['error'=>'ویدئو هنوز به انتها نرسیده است.'],425);
            }
            $q=$pdo->prepare('SELECT coins,ads_watched,recent_ad_claims FROM refigho_wallets WHERE uid=?');
            $q->execute([$uid]); $wallet=$q->fetch();
            if (!$wallet) { $pdo->rollBack(); json_out(['error'=>'کیف پول دستگاه در سرور داخلی پیدا نشد.'],409); }
            $q=$pdo->prepare('SELECT COUNT(*) FROM sponsor_reward_completions WHERE uid=? AND completed_at>=datetime(\'now\',\'-24 hours\')');
            $q->execute([$uid]); $used=(int)$q->fetchColumn();
            $q=$pdo->prepare('SELECT completed_at FROM sponsor_reward_completions WHERE uid=? ORDER BY completed_at DESC LIMIT 1');
            $q->execute([$uid]); $last=$q->fetchColumn();
            $remainingGap=$last ? max(0,10800-(time()-strtotime((string)$last))) : 0;
            if ($used>=5 || $remainingGap>0) {
                $pdo->rollBack(); json_out(['error'=>'سهمیه پاداش تکمیل است؛ حداکثر ۵ تبلیغ در ۲۴ ساعت و حداقل ۳ ساعت فاصله لازم است.','code'=>'AD_QUOTA_COOLDOWN','usedInWindow'=>$used,'remainingGapSeconds'=>$remainingGap],429);
            }
            $oldCoins=(int)$wallet['coins']; $reward=(int)$session['reward_coins'];
            $newCoins=min(100000000,$oldCoins+$reward); $delta=$newCoins-$oldCoins;
            $nowMs=(int)(microtime(true)*1000);
            $claims=json_decode($wallet['recent_ad_claims'],true); if (!is_array($claims)) $claims=[];
            $claims=array_values(array_filter(array_map('intval',$claims),fn($v)=>$v>$nowMs-86400000));
            $claims[]=$nowMs;
            $pdo->prepare("INSERT INTO sponsor_reward_completions(uid,session_id,ad_id,media_type,coins,completed_at) VALUES(?,?,?,?,?,CURRENT_TIMESTAMP)")
                ->execute([$uid,$sessionId,$session['ad_id'],$session['media_type'],$reward]);
            $pdo->prepare("INSERT INTO reward_coin_ledger(uid,source_type,source_id,coins,created_at) VALUES(?,'rewarded_ad',?, ?,CURRENT_TIMESTAMP)")
                ->execute([$uid,$sessionId,$reward]);
            if ($delta>0) {
                $pdo->prepare("INSERT INTO refigho_wallet_ledger(uid,source_type,source_id,delta_coins,balance_after,metadata,created_at) VALUES(?,'rewarded_ad',?,?,?, ?,CURRENT_TIMESTAMP)")
                    ->execute([$uid,$sessionId,$delta,$newCoins,json_encode(['adId'=>$session['ad_id'],'mediaType'=>$session['media_type']])]);
            }
            $pdo->prepare('UPDATE refigho_wallets SET coins=?,ads_watched=ads_watched+1,last_rewarded_at=CURRENT_TIMESTAMP,recent_ad_claims=?,nonce=?,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE uid=?')
                ->execute([$newCoins,json_encode($claims),bin2hex(random_bytes(12)),$uid]);
            $pdo->prepare("UPDATE sponsor_reward_sessions SET status='completed',completed_at=CURRENT_TIMESTAMP WHERE id=?")
                ->execute([$sessionId]);
            $pdo->commit();
            $q=$pdo->prepare("SELECT uid,coins,date(last_daily_date) AS lastDailyDate,ads_watched,nonce,recent_ad_claims,claimed_social_missions,version FROM refigho_wallets WHERE uid=?");
            $q->execute([$uid]); $r=$q->fetch();
            json_out(['ok'=>true,'earnedCoins'=>$delta,'wallet'=>[
                'uid'=>$r['uid'],'coins'=>(int)$r['coins'],'lastDailyDate'=>$r['lastDailyDate'],
                'adsWatched'=>(int)$r['ads_watched'],'nonce'=>$r['nonce'],
                'recentAdClaims'=>json_decode($r['recent_ad_claims'],true) ?: [],
                'claimedSocialMissions'=>json_decode($r['claimed_social_missions'],true) ?: [],
                'version'=>(int)$r['version']
            ]]);
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            throw $e;
        }
    }

    if ($path==='/internal/myket/import-campaign-orders' && $method==='POST') {
        require_server_signature();
        $in=body_json();
        $uid=clean_text($in['uid']??'',128,'شناسه دستگاه',true);
        $items=$in['orders']??[];
        if (!is_array($items) || count($items)>250) json_out(['error'=>'فهرست سفارش‌های قدیمی معتبر نیست.'],422);
        $check=db()->prepare('SELECT uid FROM refigho_wallets WHERE uid=?'); $check->execute([$uid]);
        if (!$check->fetchColumn()) json_out(['error'=>'ابتدا کیف پول دستگاه باید در دیتابیس ایجاد شود.'],409);
        $pdo=db(); $pdo->beginTransaction(); $imported=0; $already=0;
        try {
            foreach($items as $item) {
                if (!is_array($item)) continue;
                $tokenHash=strtolower((string)($item['purchaseTokenHash']??''));
                $receiptHash=strtolower((string)($item['receiptSha256']??''));
                if (!preg_match('/^[a-f0-9]{64}$/',$tokenHash) || !preg_match('/^[a-f0-9]{64}$/',$receiptHash)) continue;
                $orderUid=clean_text($item['uid']??$uid,128,'شناسه دستگاه',true);
                if (!hash_equals($uid,$orderUid)) { $pdo->rollBack(); json_out(['error'=>'سفارش قدیمی متعلق به نصب دیگری است.'],409); }
                $id=clean_text($item['orderId']??'',128,'شناسه سفارش',true);
                $sku=clean_text($item['sku']??'',160,'شناسه محصول',true);
                $campaignId=clean_text($item['campaignId']??'',80,'شناسه کمپین',true);
                $title=clean_text($item['title']??'',160,'عنوان سفارش',true);
                $priceLabel=clean_text($item['priceLabel']??'',80,'قیمت');
                $durationDays=int_range($item['durationDays']??0,0,365,0);
                $packageTier=tier($item['packageTier']??'standard');
                $brandName=clean_text($item['brandName']??'',100,'نام برند');
                $adTitle=clean_text($item['adTitle']??'',120,'عنوان تبلیغ');
                $description=clean_text($item['description']??'',1500,'توضیحات');
                $targetUrl=http_url($item['targetUrl']??'','مقصد');
                $imageUrl=http_url($item['imageUrl']??'','تصویر');
                $contactName=clean_text($item['contactName']??'',100,'نام تماس');
                $contactPhone=clean_text($item['contactPhone']??'',40,'تلفن تماس');
                $status=$item['status']??'awaiting_admin_review';
                if (!in_array($status,['awaiting_admin_review','in_progress','completed','rejected'],true)) $status='awaiting_admin_review';
                $createdAt=isset($item['createdAt']) ? date('Y-m-d H:i:s',max(0,(int)($item['createdAt']/1000))) : date('Y-m-d H:i:s');
                $q=$pdo->prepare('SELECT uid FROM myket_campaign_orders WHERE purchase_token_hash=?');
                $q->execute([$tokenHash]); $existingUid=$q->fetchColumn();
                if ($existingUid!==false) {
                    if (!hash_equals((string)$existingUid,$uid)) { $pdo->rollBack(); json_out(['error'=>'یکی از سفارش‌های قدیمی به نصب دیگری متصل است.'],409); }
                    $already++; continue;
                }
                $pdo->prepare('INSERT INTO myket_campaign_orders
                    (id,orderId,uid,sku,campaignId,title,priceLabel,durationDays,packageTier,brandName,adTitle,description,targetUrl,imageUrl,contactName,contactPhone,status,purchase_token_hash,receipt_sha256,created_at,updated_at)
                    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)')
                    ->execute([$id,$id,$uid,$sku,$campaignId,$title,$priceLabel,$durationDays,$packageTier,$brandName,$adTitle,$description,$targetUrl,$imageUrl,$contactName,$contactPhone,$status,$tokenHash,$receiptHash,$createdAt]);
                $imported++;
            }
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            throw $e;
        }
        json_out(['ok'=>true,'imported'=>$imported,'alreadyPresent'=>$already]);
    }

    if ($path==='/internal/wallet/mark-legacy-imported' && $method==='POST') {
        require_server_signature();
        $in=body_json();
        $uid=clean_text($in['uid']??'',128,'شناسه دستگاه',true);
        $q=db()->prepare('UPDATE refigho_devices SET legacy_myket_imported_at=CURRENT_TIMESTAMP,last_seen_at=CURRENT_TIMESTAMP WHERE uid=?');
        $q->execute([$uid]);
        json_out(['ok'=>true,'marked'=>$q->rowCount()>0]);
    }

    if ($path==='/internal/wallet/import-purchases' && $method==='POST') {
        require_server_signature();
        $in=body_json();
        $uid=clean_text($in['uid']??'',128,'شناسه دستگاه',true);
        $items=$in['purchases']??[];
        if (!is_array($items) || count($items)>250) json_out(['error'=>'فهرست سوابق خرید معتبر نیست.'],422);
        $check=db()->prepare('SELECT uid FROM refigho_wallets WHERE uid=?'); $check->execute([$uid]);
        if (!$check->fetchColumn()) json_out(['error'=>'ابتدا کیف پول دستگاه باید در دیتابیس ایجاد شود.'],409);
        $pdo=db(); $pdo->beginTransaction(); $imported=0; $already=0;
        try {
            $pdo->prepare("INSERT INTO refigho_devices(uid,auth_mode,active,created_at,last_seen_at) VALUES(?,'legacy_anonymous',1,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP) ON CONFLICT(uid) DO UPDATE SET last_seen_at=CURRENT_TIMESTAMP,active=1")->execute([$uid]);
            foreach($items as $item) {
                if (!is_array($item)) continue;
                $tokenHash=strtolower((string)($item['purchaseTokenHash']??''));
                $receiptHash=strtolower((string)($item['receiptSha256']??''));
                if (!preg_match('/^[a-f0-9]{64}$/',$tokenHash) || !preg_match('/^[a-f0-9]{64}$/',$receiptHash)) continue;
                $sku=clean_text($item['sku']??'',160,'شناسه محصول',true);
                $coins=int_range($item['coins']??0,1,50000,0);
                if ($coins<1) continue;
                $q=$pdo->prepare('SELECT uid FROM myket_coin_purchases WHERE purchase_token_hash=?');
                $q->execute([$tokenHash]); $existingUid=$q->fetchColumn();
                if ($existingUid!==false) {
                    if (!hash_equals((string)$existingUid,$uid)) { $pdo->rollBack(); json_out(['error'=>'یکی از رسیدهای قدیمی به نصب دیگری متصل است.'],409); }
                    $already++; continue;
                }
                $orderId=clean_text($item['myketOrderId']??'',128,'شماره سفارش');
                $purchaseTime=int_range($item['purchaseTime']??0,0,PHP_INT_MAX,0);
                $id=bin2hex(random_bytes(16));
                $pdo->prepare('INSERT INTO myket_coin_purchases(id,uid,sku,purchase_token_hash,myket_order_id,coins,purchase_time,receipt_sha256,credited_at,created_at) VALUES(?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)')
                    ->execute([$id,$uid,$sku,$tokenHash,$orderId,$coins,$purchaseTime,$receiptHash]);
                $imported++;
            }
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            throw $e;
        }
        json_out(['ok'=>true,'imported'=>$imported,'alreadyPresent'=>$already]);
    }

    if ($path==='/internal/wallet/myket-credit' && $method==='POST') {
        require_server_signature();
        $in=body_json();
        $uid=clean_text($in['uid']??'',128,'شناسه دستگاه',true);
        $sku=clean_text($in['sku']??'',160,'شناسه محصول',true);
        $tokenHash=strtolower(clean_text($in['purchaseTokenHash']??'',64,'هش رسید',true));
        $receiptHash=strtolower(clean_text($in['receiptSha256']??'',64,'هش رسید مایکت',true));
        $orderId=clean_text($in['myketOrderId']??'',128,'شماره سفارش');
        $coins=int_range($in['coins']??0,1,50000,0);
        $purchaseTime=int_range($in['purchaseTime']??0,0,PHP_INT_MAX,0);
        if (!preg_match('/^[a-f0-9]{64}$/',$tokenHash) || !preg_match('/^[a-f0-9]{64}$/',$receiptHash) || $coins<1) {
            json_out(['error'=>'اطلاعات رسید خرید مایکت معتبر نیست.'],422);
        }
        $pdo=db(); $pdo->beginTransaction();
        try {
            $q=$pdo->prepare('SELECT uid FROM myket_coin_purchases WHERE purchase_token_hash=?');
            $q->execute([$tokenHash]); $existingUid=$q->fetchColumn();
            if ($existingUid !== false) {
                if (!hash_equals((string)$existingUid,$uid)) { $pdo->rollBack(); json_out(['error'=>'این رسید قبلاً به نصب دیگری متصل شده است.'],409); }
                $read=$pdo->prepare("SELECT uid,coins,date(last_daily_date) AS lastDailyDate,ads_watched,nonce,recent_ad_claims,claimed_social_missions,version FROM refigho_wallets WHERE uid=?");
                $read->execute([$uid]); $r=$read->fetch();
                if (!$r) { $pdo->rollBack(); json_out(['error'=>'سابقه خرید موجود است اما کیف پول پیدا نشد.'],409); }
                $pdo->commit();
                json_out(['ok'=>true,'alreadyCredited'=>true,'wallet'=>[
                    'uid'=>$r['uid'],'coins'=>(int)$r['coins'],'lastDailyDate'=>$r['lastDailyDate'],
                    'adsWatched'=>(int)$r['ads_watched'],'nonce'=>$r['nonce'],
                    'recentAdClaims'=>json_decode($r['recent_ad_claims'],true) ?: [],
                    'claimedSocialMissions'=>json_decode($r['claimed_social_missions'],true) ?: [],
                    'version'=>(int)$r['version']
                ]]);
            }
            $q=$pdo->prepare('SELECT coins,version FROM refigho_wallets WHERE uid=?');
            $q->execute([$uid]); $wallet=$q->fetch();
            if (!$wallet) { $pdo->rollBack(); json_out(['error'=>'کیف پول هنوز به سرور داخلی منتقل نشده است.'],409); }
            $oldCoins=(int)$wallet['coins']; $newCoins=min(100000000,$oldCoins+$coins); $delta=$newCoins-$oldCoins;
            $id=bin2hex(random_bytes(16));
            $pdo->prepare('INSERT INTO myket_coin_purchases(id,uid,sku,purchase_token_hash,myket_order_id,coins,purchase_time,receipt_sha256,credited_at,created_at) VALUES(?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)')
                ->execute([$id,$uid,$sku,$tokenHash,$orderId,$coins,$purchaseTime,$receiptHash]);
            if ($delta>0) {
                $pdo->prepare("INSERT INTO refigho_wallet_ledger(uid,source_type,source_id,delta_coins,balance_after,metadata,created_at) VALUES(?,'myket_coin_purchase',?,?,?, ?,CURRENT_TIMESTAMP)")
                    ->execute([$uid,$tokenHash,$delta,$newCoins,json_encode(['sku'=>$sku,'purchaseTime'=>$purchaseTime])]);
            }
            $pdo->prepare('UPDATE refigho_wallets SET coins=?,nonce=?,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE uid=?')
                ->execute([$newCoins,bin2hex(random_bytes(12)),$uid]);
            $pdo->commit();
            $read=$pdo->prepare("SELECT uid,coins,date(last_daily_date) AS lastDailyDate,ads_watched,nonce,recent_ad_claims,claimed_social_missions,version FROM refigho_wallets WHERE uid=?");
            $read->execute([$uid]); $r=$read->fetch();
            json_out(['ok'=>true,'alreadyCredited'=>false,'wallet'=>[
                'uid'=>$r['uid'],'coins'=>(int)$r['coins'],'lastDailyDate'=>$r['lastDailyDate'],
                'adsWatched'=>(int)$r['ads_watched'],'nonce'=>$r['nonce'],
                'recentAdClaims'=>json_decode($r['recent_ad_claims'],true) ?: [],
                'claimedSocialMissions'=>json_decode($r['claimed_social_missions'],true) ?: [],
                'version'=>(int)$r['version']
            ]]);
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            throw $e;
        }
    }

    if ($path==='/internal/myket/campaign-order' && $method==='POST') {
        require_server_signature();
        $in=body_json();
        $uid=clean_text($in['uid']??'',128,'شناسه دستگاه',true);
        $tokenHash=strtolower(clean_text($in['purchaseTokenHash']??'',64,'هش رسید',true));
        $receiptHash=strtolower(clean_text($in['receiptSha256']??'',64,'هش رسید مایکت',true));
        if (!preg_match('/^[a-f0-9]{64}$/',$tokenHash) || !preg_match('/^[a-f0-9]{64}$/',$receiptHash)) {
            json_out(['error'=>'هش رسید مایکت معتبر نیست.'],422);
        }
        $id=clean_text($in['orderId']??'',128,'شناسه سفارش',true);
        $sku=clean_text($in['sku']??'',160,'شناسه محصول',true);
        $campaignId=clean_text($in['campaignId']??'',80,'شناسه کمپین',true);
        $title=clean_text($in['title']??'',160,'عنوان سفارش',true);
        $packageTier=tier($in['packageTier']??'standard');
        $durationDays=int_range($in['durationDays']??0,0,365,0);
        $priceLabel=clean_text($in['priceLabel']??'',80,'قیمت');
        $brandName=clean_text($in['brandName']??'',100,'نام برند');
        $adTitle=clean_text($in['adTitle']??'',120,'عنوان تبلیغ');
        $description=clean_text($in['description']??'',1500,'توضیحات');
        $targetUrl=http_url($in['targetUrl']??'','مقصد');
        $imageUrl=http_url($in['imageUrl']??'','تصویر');
        $contactName=clean_text($in['contactName']??'',100,'نام تماس');
        $contactPhone=clean_text($in['contactPhone']??'',40,'تلفن تماس');
        $pdo=db();
        $pdo->beginTransaction();
        try {
            $q=$pdo->prepare('SELECT id,uid FROM myket_campaign_orders WHERE purchase_token_hash=?');
            $q->execute([$tokenHash]); $existing=$q->fetch();
            if ($existing) {
                if (!hash_equals((string)$existing['uid'],$uid)) {
                    $pdo->rollBack(); json_out(['error'=>'این رسید قبلاً به نصب دیگری متصل شده است.'],409);
                }
                $pdo->commit(); json_out(['ok'=>true,'orderId'=>$existing['id'],'alreadySubmitted'=>true]);
            }
            $sql='INSERT INTO myket_campaign_orders
                (id,orderId,uid,sku,campaignId,title,priceLabel,durationDays,packageTier,brandName,adTitle,description,targetUrl,imageUrl,contactName,contactPhone,status,purchase_token_hash,receipt_sha256,created_at,updated_at)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)';
            $pdo->prepare($sql)->execute([
                $id,$id,$uid,$sku,$campaignId,$title,$priceLabel,$durationDays,$packageTier,$brandName,$adTitle,
                $description,$targetUrl,$imageUrl,$contactName,$contactPhone,'awaiting_admin_review',$tokenHash,$receiptHash,date('Y-m-d H:i:s')
            ]);
            $pdo->commit();
        } catch (PDOException $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            if ((string)$e->getCode() !== '23000') throw $e;
            // Concurrent verify of the same receipt: return the stored order.
            $q=$pdo->prepare('SELECT id,uid FROM myket_campaign_orders WHERE purchase_token_hash=?');
            $q->execute([$tokenHash]); $existing=$q->fetch();
            if (!$existing) throw $e;
            if (!hash_equals((string)$existing['uid'],$uid)) json_out(['error'=>'این رسید قبلاً به نصب دیگری متصل شده است.'],409);
            json_out(['ok'=>true,'orderId'=>$existing['id'],'alreadySubmitted'=>true]);
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            throw $e;
        }
        json_out(['ok'=>true,'orderId'=>$id,'alreadySubmitted'=>false],201);
    }

    if ($path==='/admin/login' && $method==='POST') {
        secure_session();
        $in=body_json(); $hash = envv('REF_ADS_ADMIN_PASSWORD_HASH');
        $attemptFile=sys_get_temp_dir().'/refigho-login-'.hash('sha256',(string)($_SERVER['REMOTE_ADDR']??'')).'.json';
        $attempts=json_decode((string)@file_get_contents($attemptFile),true);
        $now=time();
        if (!is_array($attempts) || ($attempts['resetAt']??0) <= $now) $attempts=['count'=>0,'resetAt'=>$now+900];
        if ($attempts['count'] >= 10) json_out(['error'=>'تلاش‌های ورود بیش از حد مجاز است؛ ۱۵ دقیقه دیگر تلاش کنید.'],429);
        $plain = envv('REF_ADS_ADMIN_PASSWORD');
        $okLogin = ($hash && password_verify((string)($in['password'] ?? ''),$hash)) || ($plain && hash_equals($plain,(string)($in['password'] ?? '')));
        if (!$okLogin) {
            $attempts['count']++;
            @file_put_contents($attemptFile,json_encode($attempts),LOCK_EX);
            usleep(350000); json_out(['error'=>'رمز عبور صحیح نیست.'],401);
        }
        @unlink($attemptFile);
        session_regenerate_id(true);
        $_SESSION['refigho_admin']=true; $_SESSION['csrf']=bin2hex(random_bytes(32));
        json_out(['ok'=>true,'csrfToken'=>$_SESSION['csrf']]);
    }
    if ($path==='/admin/logout' && $method==='POST') {
        require_admin(); $_SESSION=[]; session_destroy(); json_out(['ok'=>true]);
    }
    if ($path==='/ads' && $method==='GET') json_out(['ads'=>public_ads()]);
    if ($path==='/ads/placements' && $method==='GET') {
        $rows=db()->query("SELECT * FROM sponsor_ads WHERE active=1 AND rewarded=0 AND (expiresAt=0 OR expiresAt>=CAST(strftime('%s','now') AS INTEGER)*1000) ORDER BY updated_at DESC");
        json_out(['ads'=>array_map('ad_row',$rows->fetchAll())]);
    }
    // Public read-only pricing endpoint used by the sponsor tariff screen.
    // Writes remain restricted to /admin/pricing and require an admin session + CSRF.
    if ($path==='/pricing' && $method==='GET') {
        if ((int)db()->query("SELECT COUNT(*) FROM sponsor_pricing")->fetchColumn() === 0) {
            $seed=db()->prepare("INSERT OR IGNORE INTO sponsor_pricing(tier,price,durationDays,displayTitle,updated_at) VALUES(?,?,?,?,CURRENT_TIMESTAMP)");
            foreach ([['starter',149000,1,'طرح شروع'],['standard',590000,7,'طرح استاندارد'],['featured',990000,14,'طرح ویژه'],['exclusive',1790000,30,'اسپانسر انحصاری']] as $r) $seed->execute($r);
        }
        $rows=db()->query("SELECT tier,price,durationDays,displayTitle FROM sponsor_pricing ORDER BY CASE tier WHEN 'starter' THEN 1 WHEN 'standard' THEN 2 WHEN 'featured' THEN 3 ELSE 4 END")->fetchAll();
        json_out(['pricing'=>$rows]);
    }
    if ($path==='/settings' && $method==='GET') {
        $r=db()->query("SELECT setting_value FROM sponsor_settings WHERE setting_key='placements'")->fetch();
        $defaults=['today'=>true,'footer'=>true,'bannerWidth'=>100,'bannerHeight'=>176];
        json_out(['settings'=>$r ? json_decode($r['setting_value'],true) : $defaults]);
    }
    if ($path==='/admin/session' && $method==='GET') {
        secure_session(); json_out(['authenticated'=>!empty($_SESSION['refigho_admin']),'csrfToken'=>csrf()]);
    }

    if (str_starts_with($path,'/admin/')) require_admin();

    if ($path==='/admin/media/upload' && $method==='POST') {
        if (!isset($_FILES['media']) || !is_array($_FILES['media'])) json_out(['error'=>'فایل رسانه انتخاب نشده است.'],422);
        $file=$_FILES['media'];
        if (($file['error']??UPLOAD_ERR_NO_FILE)!==UPLOAD_ERR_OK || !is_uploaded_file($file['tmp_name']??'')) {
            json_out(['error'=>'بارگذاری فایل ناموفق بود؛ اندازه فایل و اتصال را بررسی کنید.'],422);
        }
        $size=(int)($file['size']??0);
        if ($size<1 || $size>50*1024*1024) json_out(['error'=>'حداکثر اندازه فایل رسانه ۵۰ مگابایت است.'],413);
        $finfo=new finfo(FILEINFO_MIME_TYPE);
        $mime=$finfo->file($file['tmp_name']);
        $extensions=[
            'image/jpeg'=>['jpg','image'], 'image/png'=>['png','image'],
            'image/webp'=>['webp','image'], 'image/gif'=>['gif','image'],
            'video/mp4'=>['mp4','video'], 'video/webm'=>['webm','video']
        ];
        if (!isset($extensions[$mime])) json_out(['error'=>'فقط تصویر JPG/PNG/WEBP/GIF یا ویدئوی MP4/WEBM پذیرفته می‌شود.'],415);
        [$ext,$mediaType]=$extensions[$mime];
        if ($mediaType==='image' && $size>10*1024*1024) json_out(['error'=>'حداکثر اندازه تصویر ۱۰ مگابایت است.'],413);
        if ($mediaType==='image' && !@getimagesize($file['tmp_name'])) json_out(['error'=>'فایل تصویر معتبر نیست.'],415);
        $dir=__DIR__.'/uploads';
        if (!is_dir($dir) && !mkdir($dir,0750,true) && !is_dir($dir)) json_out(['error'=>'ساخت پوشه رسانه روی سرور ناموفق بود.'],500);
        $guard="Options -Indexes\n<FilesMatch \"\\.(php[0-9]?|phtml|phar)$\">\n  Require all denied\n</FilesMatch>\n";
        if (!is_file($dir.'/.htaccess')) @file_put_contents($dir.'/.htaccess',$guard,LOCK_EX);
        $filename=bin2hex(random_bytes(20)).'.'.$ext;
        if (!move_uploaded_file($file['tmp_name'],$dir.'/'.$filename)) json_out(['error'=>'ذخیره فایل رسانه روی سرور ناموفق بود.'],500);
        @chmod($dir.'/'.$filename,0640);
        json_out(['ok'=>true,'mediaType'=>$mediaType,'mediaUrl'=>'https://tapnfc.ir/refigho-api/uploads/'.$filename],201);
    }

    if ($path==='/admin/ads' && $method==='GET') {
        $rows=db()->query('SELECT * FROM sponsor_ads ORDER BY updated_at DESC')->fetchAll();
        json_out(['ads'=>array_map('ad_row',$rows)]);
    }
    if ($path==='/admin/ads' && $method==='POST') {
        $in=ad_input(body_json(),true); $id='ad-'.bin2hex(random_bytes(10));
        $cols=array_keys($in); $sql='INSERT INTO sponsor_ads(id,'.implode(',',$cols).',impressions,clicks,created_at,updated_at) VALUES('.implode(',',array_fill(0,count($cols)+3,'?')).',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)';
        db()->prepare($sql)->execute([$id,...array_values($in),0,0]);
        admin_audit('create',$id); json_out(['ok'=>true,'id'=>$id],201);
    }
    if (preg_match('#^/admin/ads/([A-Za-z0-9_-]{1,100})$#',$path,$m)) {
        $id=$m[1];
        if ($method==='PATCH' || $method==='PUT') {
            update_ad($id,body_json()); admin_audit('update',$id); json_out(['ok'=>true,'ad'=>ad_row(get_ad($id))]);
        }
        if ($method==='DELETE') {
            get_ad($id); $q=db()->prepare('DELETE FROM sponsor_ads WHERE id=?'); $q->execute([$id]); admin_audit('delete',$id); json_out(['ok'=>true]);
        }
    }
    if ($path==='/admin/settings/placements' && ($method==='PUT' || $method==='POST')) {
        $in=body_json();
        $value=[
            'today'=>!empty($in['today']), 'footer'=>!empty($in['footer']),
            'bannerWidth'=>int_range($in['bannerWidth']??100,65,100,100),
            'bannerHeight'=>int_range($in['bannerHeight']??176,80,260,176)
        ];
        db()->prepare("INSERT INTO sponsor_settings(setting_key,setting_value,updated_at) VALUES('placements',?,CURRENT_TIMESTAMP) ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value,updated_at=CURRENT_TIMESTAMP")
            ->execute([json_encode($value,JSON_UNESCAPED_UNICODE)]);
        admin_audit('settings_placements'); json_out(['ok'=>true,'settings'=>$value]);
    }
    if ($path==='/admin/pricing' && $method==='GET') {
        $rows=db()->query('SELECT tier,price,durationDays,displayTitle FROM sponsor_pricing')->fetchAll();
        json_out(['pricing'=>$rows]);
    }
    if ($path==='/admin/pricing' && ($method==='PUT' || $method==='POST')) {
        $in=body_json(); $items=$in['pricing']??[];
        if (!is_array($items)) json_out(['error'=>'ساختار تعرفه‌ها نامعتبر است.'],422);
        $defs=['starter'=>[149000,1,'طرح شروع'],'standard'=>[590000,7,'طرح استاندارد'],'featured'=>[990000,14,'طرح ویژه'],'exclusive'=>[1790000,30,'اسپانسر انحصاری']];
        $stmt=db()->prepare('INSERT INTO sponsor_pricing(tier,price,durationDays,displayTitle,updated_at) VALUES(?,?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(tier) DO UPDATE SET price=excluded.price,durationDays=excluded.durationDays,displayTitle=excluded.displayTitle,updated_at=CURRENT_TIMESTAMP');
        foreach($defs as $t=>$d) {
            $v=$items[$t]??[];
            $price=int_range($v['price']??$d[0],1000,1000000000,$d[0]);
            $days=int_range($v['durationDays']??$d[1],0,365,$d[1]);
            $title=clean_text($v['displayTitle']??$d[2],60,'عنوان تعرفه',true);
            $stmt->execute([$t,$price,$days,$title]);
        }
        admin_audit('pricing'); json_out(['ok'=>true]);
    }
    if ($path==='/admin/orders' && $method==='GET') {
        $rows=db()->query('SELECT id,orderId,uid,sku,campaignId,title,priceLabel,durationDays,packageTier,brandName,adTitle,description,targetUrl,imageUrl,contactName,contactPhone,status,created_at,updated_at FROM myket_campaign_orders ORDER BY created_at DESC')->fetchAll();
        json_out(['orders'=>$rows]);
    }
    if (preg_match('#^/admin/orders/([A-Za-z0-9_-]{1,128})$#',$path,$m) && ($method==='PATCH' || $method==='PUT')) {
        $in=body_json(); $status=$in['status']??'';
        if (!in_array($status,['awaiting_admin_review','in_progress','completed','rejected'],true)) json_out(['error'=>'وضعیت سفارش نامعتبر است.'],422);
        $q=db()->prepare('UPDATE myket_campaign_orders SET status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?'); $q->execute([$status,$m[1]]);
        if (!$q->rowCount()) json_out(['error'=>'سفارش پیدا نشد.'],404);
        admin_audit('order_status',$m[1]); json_out(['ok'=>true]);
    }
    if (preg_match('#^/metrics/(impression|click)/([A-Za-z0-9_-]{1,100})$#',$path,$m) && $method==='POST') {
        $in=body_json(); $visitor=clean_text($in['deviceId']??'',128,'شناسه دستگاه',true);
        $kind=$m[1]; $id=$m[2];
        $q=db()->prepare('SELECT id FROM sponsor_ads WHERE id=? AND active=1 AND (expiresAt=0 OR expiresAt>=?)');
        $q->execute([$id,(int)(microtime(true)*1000)]); if (!$q->fetch()) json_out(['error'=>'تبلیغ فعال پیدا نشد.'],404);
        $q=db()->prepare('SELECT last_at FROM sponsor_metric_cooldowns WHERE ad_id=? AND visitor_hash=? AND metric_type=?');
        $q->execute([$id,hash('sha256',$visitor),$kind]); $last=$q->fetchColumn();
        if ($last && strtotime((string)$last)>time()-10) json_out(['ok'=>true,'counted'=>false]);
        db()->beginTransaction();
        try {
            db()->prepare('INSERT INTO sponsor_metric_cooldowns(ad_id,visitor_hash,metric_type,last_at) VALUES(?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(ad_id,visitor_hash,metric_type) DO UPDATE SET last_at=CURRENT_TIMESTAMP')
                ->execute([$id,hash('sha256',$visitor),$kind]);
            $column=$kind==='click'?'clicks':'impressions';
            db()->prepare("UPDATE sponsor_ads SET `$column`=`$column`+1,updated_at=CURRENT_TIMESTAMP WHERE id=?")->execute([$id]);
            db()->commit();
        } catch(Throwable $e) { db()->rollBack(); throw $e; }
        json_out(['ok'=>true,'counted'=>true]);
    }
    json_out(['error'=>'مسیر API پیدا نشد.'],404);
} catch (Throwable $e) {
    error_log('[refigho-sponsor-api] '.$e->getMessage());
    json_out(['error'=>'خطای داخلی سرویس تبلیغات.'],500);
}

