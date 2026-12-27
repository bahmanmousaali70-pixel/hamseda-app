<?php
declare(strict_types=1);

/**
 * Refigho Sponsor Ads API
 * PHP 8.1+ / PDO MySQL
 *
 * Configure all REF... environment variables in the hosting panel.
 * Never place passwords or database credentials in this file or in Git.
 */

const API_VERSION = '2.0.0';

/**
 * Cross-origin access for the Refigho web app and Capacitor Android app.
 * Origins are matched exactly; credentials are never allowed with wildcard origins.
 */
function apply_cors(): void {
    $allowedOrigins = [
'https://refigho.ai.studio',
'https://tapnfc.ir',
'https://www.tapnfc.ir',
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
        header('Access-Control-Allow-Headers: Content-Type, X-CSRF-Token, Accept, Authorization, X-Wallet-Token, X-Coin-Receipt, X-Refigho-Device');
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
/**
 * Minimal PDO-shaped wrapper over the SQLite3 class.
 *
 * The live host has no pdo_sqlite driver («could not find driver») and the
 * panel does not allow enabling it, so db() falls back to this shim when
 * PDO sqlite is absent but the SQLite3 class exists. It covers exactly the
 * surface this file uses (verified by grep): prepare/execute with
 * positional ? binding, fetch/fetchAll/fetchColumn/rowCount, query, exec,
 * beginTransaction/commit/rollBack/inTransaction, lastInsertId, and
 * foreach iteration over a query result. Errors throw, matching
 * PDO::ERRMODE_EXCEPTION, so existing catch blocks keep working.
 */
final class RefighoSqliteStatement implements IteratorAggregate {
    private ?SQLite3Result $result = null;
    private int $affected = 0;
    public function __construct(private SQLite3 $db, private SQLite3Stmt $stmt) {}
    public function execute(?array $params = null): bool {
        $this->stmt->reset();
        $this->stmt->clear();
        foreach (array_values($params ?? []) as $i => $value) {
            $type = match (true) {
                $value === null => SQLITE3_NULL,
                is_int($value), is_bool($value) => SQLITE3_INTEGER,
                is_float($value) => SQLITE3_FLOAT,
                default => SQLITE3_TEXT,
            };
            $this->stmt->bindValue($i + 1, is_bool($value) ? (int)$value : $value, $type);
        }
        $result = $this->stmt->execute();
        if ($result === false) throw new RuntimeException($this->db->lastErrorMsg());
        $this->result = $result;
        $this->affected = $this->db->changes();
        return true;
    }
    public function fetch(): array|false {
        if ($this->result === null) return false;
        $row = $this->result->fetchArray(SQLITE3_ASSOC);
        return is_array($row) ? $row : false;
    }
    public function fetchAll(?int $mode = null): array {
        $rows = [];
        while (($row = $this->fetch()) !== false) {
            $rows[] = $mode === 7 /* PDO::FETCH_COLUMN */ ? (array_values($row)[0] ?? null) : $row;
        }
        return $rows;
    }
    public function fetchColumn(): mixed {
        $row = $this->fetch();
        return $row === false ? false : (array_values($row)[0] ?? false);
    }
    public function rowCount(): int { return $this->affected; }
    public function getIterator(): Iterator {
        while (($row = $this->fetch()) !== false) yield $row;
    }
}

final class RefighoSqliteDb {
    private SQLite3 $db;
    private bool $inTransaction = false;
    public function __construct(string $file) {
        $this->db = new SQLite3($file);
        $this->db->enableExceptions(true);
        $this->db->busyTimeout(5000);
    }
    public function prepare(string $sql): RefighoSqliteStatement {
        $stmt = $this->db->prepare($sql);
        if ($stmt === false) throw new RuntimeException($this->db->lastErrorMsg());
        return new RefighoSqliteStatement($this->db, $stmt);
    }
    public function query(string $sql): RefighoSqliteStatement {
        $stmt = $this->prepare($sql);
        $stmt->execute();
        return $stmt;
    }
    public function exec(string $sql): int {
        if (!$this->db->exec($sql)) throw new RuntimeException($this->db->lastErrorMsg());
        $head = strtoupper(ltrim($sql));
        if (str_starts_with($head, 'BEGIN')) $this->inTransaction = true;
        elseif (str_starts_with($head, 'COMMIT') || str_starts_with($head, 'END')) $this->inTransaction = false;
        elseif (str_starts_with($head, 'ROLLBACK')) $this->inTransaction = false;
        return $this->db->changes();
    }
    public function beginTransaction(): bool {
        if ($this->inTransaction) throw new RuntimeException('There is already an active transaction');
        $this->exec('BEGIN');
        return true;
    }
    public function commit(): bool {
        if (!$this->inTransaction) throw new RuntimeException('There is no active transaction');
        $this->exec('COMMIT');
        return true;
    }
    public function rollBack(): bool {
        if (!$this->inTransaction) throw new RuntimeException('There is no active transaction');
        $this->exec('ROLLBACK');
        return true;
    }
    public function inTransaction(): bool { return $this->inTransaction; }
    public function lastInsertId(): string { return (string)$this->db->lastInsertRowID(); }
}

/** Connect with PDO sqlite when available, else the SQLite3 shim. */
function db_connect(string $file): object {
    if (class_exists('PDO') && in_array('sqlite', PDO::getAvailableDrivers(), true)) {
        return new PDO('sqlite:' . $file, null, null, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
        ]);
    }
    if (class_exists('SQLite3')) return new RefighoSqliteDb($file);
    throw new RuntimeException('No SQLite driver available (pdo_sqlite and SQLite3 both missing)');
}

function db(): object {
    static $pdo = null;
    if ($pdo !== null) return $pdo;
    $file = envv('REF_ADS_DB_FILE', __DIR__ . '/refigho.sqlite');
    $pdo = db_connect($file);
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
    $sql = preg_replace("/\b(BIGINT|SMALLINT|TINYINT|INT)\b(\(\d+\))?(\s+UNSIGNED)?/i", "INTEGER", $sql);
    $sql = preg_replace("/INTEGER(\s+NOT NULL)?\s+AUTO_INCREMENT\s+PRIMARY KEY/i", "INTEGER PRIMARY KEY AUTOINCREMENT", $sql);
    $sql = preg_replace("/\bVARCHAR\(\d+\)/i", "TEXT", $sql);
    $sql = preg_replace("/\bJSON(?![_A-Z])/i", "TEXT", $sql);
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
function ensure_schema(?object $conn = null): void {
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
CREATE TABLE IF NOT EXISTS weather_cache (
  cache_key VARCHAR(160) NOT NULL PRIMARY KEY,
  payload TEXT NOT NULL,
  expires_at BIGINT UNSIGNED NOT NULL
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
    migrate_missing_columns($conn ?? db());
}

/**
 * Idempotent, data-preserving column migration.
 * CREATE TABLE IF NOT EXISTS is a no-op on a live database whose tables were
 * created by an older index.php, so any column added to the CREATE statement
 * later never appears there and every query naming it fails with HTTP 500
 * («خطای داخلی سرویس تبلیغات») — this is what broke wallet/bootstrap and
 * myket/intent on the live server while campaigns/health (no DB) stayed up.
 * Add every column the current code reads/writes when it is missing, with a
 * safe default so existing rows survive untouched. Never drops anything.
 */
function migrate_missing_columns(object $pdo): void {
    $columns = [
        'refigho_devices' => [
            'device_key_hash' => 'TEXT NULL',
            'auth_mode' => "TEXT NOT NULL DEFAULT 'legacy_anonymous'",
            'active' => 'INTEGER NOT NULL DEFAULT 1',
            'created_at' => "TEXT NOT NULL DEFAULT ''",
            'last_seen_at' => 'TEXT NULL',
            'revoked_at' => 'TEXT NULL',
            'legacy_myket_imported_at' => 'TEXT NULL',
        ],
        'refigho_wallets' => [
            'coins' => 'INTEGER NOT NULL DEFAULT 0',
            'last_daily_date' => 'TEXT NULL',
            'ads_watched' => 'INTEGER NOT NULL DEFAULT 0',
            'last_rewarded_at' => 'TEXT NULL',
            'recent_ad_claims' => "TEXT NOT NULL DEFAULT '[]'",
            'claimed_social_missions' => "TEXT NOT NULL DEFAULT '[]'",
            'nonce' => "TEXT NOT NULL DEFAULT '000000000000000000000000'",
            'version' => 'INTEGER NOT NULL DEFAULT 1',
            'created_at' => "TEXT NOT NULL DEFAULT ''",
            'updated_at' => "TEXT NOT NULL DEFAULT ''",
        ],
        'refigho_wallet_ledger' => [
            'source_type' => "TEXT NOT NULL DEFAULT 'migration'",
            'source_id' => "TEXT NOT NULL DEFAULT ''",
            'delta_coins' => 'INTEGER NOT NULL DEFAULT 0',
            'balance_after' => 'INTEGER NOT NULL DEFAULT 0',
            'metadata' => 'TEXT NULL',
            'created_at' => "TEXT NOT NULL DEFAULT ''",
        ],
        'myket_coin_purchases' => [
            'sku' => "TEXT NOT NULL DEFAULT ''",
            'purchase_token_hash' => "TEXT NOT NULL DEFAULT ''",
            'myket_order_id' => "TEXT NOT NULL DEFAULT ''",
            'coins' => 'INTEGER NOT NULL DEFAULT 0',
            'purchase_time' => 'INTEGER NOT NULL DEFAULT 0',
            'receipt_sha256' => "TEXT NOT NULL DEFAULT ''",
            'credited_at' => "TEXT NOT NULL DEFAULT ''",
            'created_at' => "TEXT NOT NULL DEFAULT ''",
        ],
        'myket_campaign_orders' => [
            'orderId' => "TEXT NOT NULL DEFAULT ''",
            'uid' => "TEXT NOT NULL DEFAULT ''",
            'sku' => "TEXT NOT NULL DEFAULT ''",
            'campaignId' => "TEXT NOT NULL DEFAULT ''",
            'title' => "TEXT NOT NULL DEFAULT ''",
            'priceLabel' => "TEXT NOT NULL DEFAULT ''",
            'durationDays' => 'INTEGER NOT NULL DEFAULT 0',
            'packageTier' => "TEXT NOT NULL DEFAULT 'standard'",
            'brandName' => "TEXT NOT NULL DEFAULT ''",
            'adTitle' => "TEXT NOT NULL DEFAULT ''",
            'description' => "TEXT NOT NULL DEFAULT ''",
            'targetUrl' => "TEXT NOT NULL DEFAULT ''",
            'imageUrl' => "TEXT NOT NULL DEFAULT ''",
            'contactName' => "TEXT NOT NULL DEFAULT ''",
            'contactPhone' => "TEXT NOT NULL DEFAULT ''",
            'status' => "TEXT NOT NULL DEFAULT 'awaiting_admin_review'",
            'created_at' => "TEXT NOT NULL DEFAULT ''",
            'updated_at' => 'TEXT NULL',
            'purchase_token_hash' => 'TEXT NULL',
            'receipt_sha256' => 'TEXT NULL',
        ],
        'sponsor_ads' => [
            'mediaType' => "TEXT NOT NULL DEFAULT 'image'",
            'mediaUrl' => "TEXT NOT NULL DEFAULT ''",
            'rewarded' => 'INTEGER NOT NULL DEFAULT 0',
            'impressions' => 'INTEGER NOT NULL DEFAULT 0',
            'clicks' => 'INTEGER NOT NULL DEFAULT 0',
        ],
    ];
    foreach ($columns as $table => $cols) {
        try {
            $existing = [];
            foreach ($pdo->query("PRAGMA table_info($table)") as $row) $existing[$row['name']] = true;
            if (!$existing) continue; // table itself absent: CREATE above owns it
            foreach ($cols as $name => $definition) {
                if (isset($existing[$name])) continue;
                try { $pdo->exec("ALTER TABLE $table ADD COLUMN $name $definition"); }
                catch (Throwable $e) { error_log("[refigho-migrate] $table.$name: " . $e->getMessage()); }
            }
        } catch (Throwable $e) {
            error_log("[refigho-migrate] $table: " . $e->getMessage());
        }
    }
    // Backfill NULLs in columns current code assumes are always set.
    foreach ([
        "UPDATE refigho_wallets SET recent_ad_claims='[]' WHERE recent_ad_claims IS NULL",
        "UPDATE refigho_wallets SET claimed_social_missions='[]' WHERE claimed_social_missions IS NULL",
        "UPDATE refigho_wallets SET nonce='000000000000000000000000' WHERE nonce IS NULL OR nonce=''",
        "UPDATE refigho_wallets SET coins=0 WHERE coins IS NULL",
        "UPDATE refigho_wallets SET ads_watched=0 WHERE ads_watched IS NULL",
        "UPDATE refigho_wallets SET version=1 WHERE version IS NULL",
        "UPDATE refigho_devices SET active=1 WHERE active IS NULL",
        "UPDATE refigho_devices SET auth_mode='legacy_anonymous' WHERE auth_mode IS NULL OR auth_mode=''",
    ] as $sql) {
        try { $pdo->exec($sql); } catch (Throwable $e) { /* table/column absent on very old DB */ }
    }
}

/**
 * Step-by-step database diagnostic for GET /api/health/db.
 * Added after Myket rejected 1.0.1703: wallet/bootstrap, myket/intent and
 * wheel/status all returned HTTP 500 «خطای داخلی سرویس تبلیغات» on the live
 * server even after the column-migration index.php was uploaded, while
 * health/campaigns (no DB) stayed up. The catch-all hides the real PDO
 * error, so this endpoint walks the exact db() path and reports each step.
 * Safety: no secrets, no full filesystem paths, no user data; the only
 * writes are the usual ensure_schema migration and a write probe that is
 * always rolled back.
 */
function db_health_report(): array {
    $file = envv('REF_ADS_DB_FILE', __DIR__ . '/refigho.sqlite');
    $dir = dirname($file);
    $sanitize = static function (string $msg) use ($file, $dir): string {
        $msg = str_replace([$file, $dir, __DIR__], ['[db-file]', '[db-dir]', '[app-dir]'], $msg);
        return mb_substr($msg, 0, 300);
    };
    $steps = [];
    $step = static function (string $name, bool $ok, array $extra = []) use (&$steps): void {
        $steps[$name] = ['ok' => $ok] + $extra;
    };

    $drivers = class_exists('PDO') ? PDO::getAvailableDrivers() : [];
    $hasPdoSqlite = extension_loaded('pdo_sqlite') && in_array('sqlite', $drivers, true);
    $hasSqlite3 = class_exists('SQLite3');
    // Runtime facts only (booleans/version, never paths or secrets): which
    // database routes this host offers and whether a local ini is read.
    $scannedIni = array_map('basename', array_filter(array_map('trim', explode(',', (string)php_ini_scanned_files()))));
    $runtime = [
        'phpVersion' => PHP_VERSION,
        'pdoSqlite' => $hasPdoSqlite,
        'sqlite3Class' => $hasSqlite3,
        'pdoMysql' => extension_loaded('pdo_mysql') && in_array('mysql', $drivers, true),
        'phpIniLoaded' => php_ini_loaded_file() !== false,
        'userIniLoaded' => in_array('.user.ini', $scannedIni, true),
        'driverUsed' => $hasPdoSqlite ? 'pdo_sqlite' : ($hasSqlite3 ? 'sqlite3_shim' : 'none'),
    ];
    $step('sqlite_driver', $hasPdoSqlite || $hasSqlite3, ['driverUsed' => $runtime['driverUsed']]);

    $exists = is_file($file);
    // A missing file is fine on first run (PDO creates it) as long as the
    // directory accepts writes; an existing file must be readable+writable.
    $step('db_file', $exists ? (is_readable($file) && is_writable($file)) : (is_dir($dir) && is_writable($dir)), [
        'exists' => $exists,
        'readable' => $exists && is_readable($file),
        'writable' => $exists && is_writable($file),
        'sizeBytes' => $exists ? (int)@filesize($file) : 0,
    ]);
    $step('db_dir_writable', is_dir($dir) && is_writable($dir));
    foreach (['wal' => $file . '-wal', 'shm' => $file . '-shm'] as $kind => $side) {
        if (is_file($side)) $step('db_' . $kind . '_file', is_writable($side), ['writable' => is_writable($side)]);
    }

    $pdo = null;
    try {
        $pdo = db_connect($file);
        $step('connect', true);
    } catch (Throwable $e) {
        $step('connect', false, ['error' => $sanitize($e->getMessage())]);
    }
    if ($pdo === null) {
        return ['ok' => false, 'version' => API_VERSION, 'runtime' => $runtime, 'steps' => $steps];
    }

    // Same pragmas db() runs on every request; WAL needs a writable
    // directory for the -wal/-shm side files, so this is where a
    // read-only deploy usually breaks first.
    try {
        $mode = $pdo->query('PRAGMA journal_mode=WAL')->fetchColumn();
        $pdo->exec('PRAGMA foreign_keys=ON');
        $step('journal_mode_wal', strtolower((string)$mode) === 'wal', ['mode' => (string)$mode]);
    } catch (Throwable $e) {
        $step('journal_mode_wal', false, ['error' => $sanitize($e->getMessage())]);
    }

    try {
        $rows = $pdo->query('PRAGMA integrity_check')->fetchAll(7 /* PDO::FETCH_COLUMN */);
        $ok = $rows === ['ok'];
        $step('integrity_check', $ok, $ok ? [] : [
            'error' => $sanitize(implode('; ', array_slice(array_map('strval', $rows), 0, 3))),
        ]);
    } catch (Throwable $e) {
        $step('integrity_check', false, ['error' => $sanitize($e->getMessage())]);
    }

    try {
        ensure_schema($pdo);
        $step('ensure_schema', true);
    } catch (Throwable $e) {
        $step('ensure_schema', false, ['error' => $sanitize($e->getMessage())]);
    }

    // ensure_schema swallows per-statement errors, so verify the result:
    // every table/column the wallet and purchase paths name must exist.
    $expected = [
        'refigho_devices' => ['uid', 'auth_mode', 'active', 'last_seen_at'],
        'refigho_wallets' => ['uid', 'coins', 'last_daily_date', 'ads_watched', 'recent_ad_claims', 'claimed_social_missions', 'nonce', 'version'],
        'refigho_wallet_ledger' => ['uid', 'source_type', 'source_id', 'delta_coins', 'balance_after'],
        'myket_coin_purchases' => ['uid', 'sku', 'purchase_token_hash'],
        'myket_campaign_orders' => ['id', 'uid', 'sku', 'status', 'purchase_token_hash'],
        'sponsor_ads' => ['id', 'active', 'impressions', 'clicks'],
    ];
    try {
        $tables = $pdo->query("SELECT name FROM sqlite_master WHERE type='table'")->fetchAll(7 /* PDO::FETCH_COLUMN */);
        $missingTables = array_values(array_diff(array_keys($expected), $tables));
        $missingColumns = [];
        foreach ($expected as $table => $cols) {
            if (in_array($table, $missingTables, true)) continue;
            $have = array_column($pdo->query("PRAGMA table_info($table)")->fetchAll(), 'name');
            foreach (array_diff($cols, $have) as $col) $missingColumns[] = $table . '.' . $col;
        }
        $step('schema_complete', $missingTables === [] && $missingColumns === [],
            array_filter(['missingTables' => $missingTables, 'missingColumns' => $missingColumns]));
    } catch (Throwable $e) {
        $step('schema_complete', false, ['error' => $sanitize($e->getMessage())]);
    }

    // Write probe: take the write lock and touch a row set that matches
    // nothing, then always roll back — proves the file really accepts
    // writes (read-only file/dir, full disk, locked WAL) without
    // persisting any change.
    try {
        $pdo->exec('BEGIN IMMEDIATE');
        try {
            $pdo->exec('UPDATE refigho_wallets SET coins=coins WHERE 0');
            $pdo->exec('ROLLBACK');
            $step('write_probe', true);
        } catch (Throwable $e) {
            try { $pdo->exec('ROLLBACK'); } catch (Throwable) {}
            throw $e;
        }
    } catch (Throwable $e) {
        $step('write_probe', false, ['error' => $sanitize($e->getMessage())]);
    }

    $ok = true;
    foreach ($steps as $s) if (!$s['ok']) $ok = false;
    return ['ok' => $ok, 'version' => API_VERSION, 'runtime' => $runtime, 'steps' => $steps];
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

// ===== Public app API (all endpoints on TapNFC server, v2) =====
function b64url_enc(string $s): string { return rtrim(strtr(base64_encode($s),'+/','-_'),'='); }
function b64url_dec(string $s): string { $s=strtr($s,'-_','+/'); $p=strlen($s)%4; if($p) $s.=str_repeat('=',4-$p); $r=base64_decode($s,true); return $r===false?'':$r; }
function api_secret(): string { $s=envv('REF_ADS_SERVER_SECRET'); if(!$s||strlen($s)<32) json_out(['error'=>'کلید امن سرور رفیقو تنظیم نشده است؛ با مدیر تماس بگیرید.'],503); return $s; }
function hmac_token(array $payload): string { $e=b64url_enc(json_encode($payload,JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES)); return $e.'.'.b64url_enc(hash_hmac('sha256',$e,api_secret(),true)); }
function hmac_token_verify(mixed $token): ?array {
    if(!is_string($token)||substr_count($token,'.')!==1) return null;
    [$e,$sig]=explode('.',$token); if(strlen($e)>8192||strlen($sig)>256) return null;
    $expected=b64url_enc(hash_hmac('sha256',$e,api_secret(),true));
    if(!hash_equals($expected,$sig)) return null;
    $data=json_decode(b64url_dec($e),true); return is_array($data)?$data:null;
}
function caller_uid(array $in=[]): string {
    $dev=(string)($_SERVER['HTTP_X_REFIGHO_DEVICE']??'');
    if(preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i',$dev)) return 'dev-'.strtolower($dev);
    // Firebase ID token: signature cannot be verified from Iran reliably
    // (Google certs endpoint may be unreachable), so uid is taken from the
    // payload as a device identifier after structural checks. Wallet state
    // itself is protected by our own HMAC wallet token issued at bootstrap.
    $auth=(string)($_SERVER['HTTP_AUTHORIZATION']??'');
    if(preg_match('/^Bearer\s+(\S+)$/',$auth,$m)){
        $parts=explode('.',$m[1]);
        if(count($parts)===3){
            $p=json_decode(b64url_dec($parts[1]),true);
            if(is_array($p)){
                $uid=(string)($p['sub']??$p['user_id']??'');
                $exp=(int)($p['exp']??0); $iss=(string)($p['iss']??'');
                if($uid!==''&&strlen($uid)<=128&&($exp===0||$exp>time()-300)&&($iss===''||str_contains($iss,'securetoken.google.com'))) return $uid;
            }
        }
    }
    $wt=hmac_token_verify($in['walletToken']??($_SERVER['HTTP_X_WALLET_TOKEN']??null));
    if($wt&&!empty($wt['uid'])) return (string)$wt['uid'];
    json_out(['error'=>'احراز هویت دستگاه انجام نشده است.'],401);
}
function rate_limit(string $key,int $limit,int $window): void {
    $file=sys_get_temp_dir().'/refigho_rl_'.hash('sha256',$key);
    $now=time(); $hits=[];
    if(is_file($file)){ $hits=array_filter(array_map('intval',explode(',',(string)file_get_contents($file))),fn($t)=>$t>$now-$window); }
    if(count($hits)>=$limit) json_out(['error'=>'درخواست‌ها زیاد شده؛ کمی بعد دوباره تلاش کنید.'],429);
    $hits[]=$now; @file_put_contents($file,implode(',',$hits),LOCK_EX);
}
function client_ip(): string { return (string)($_SERVER['REMOTE_ADDR']??'unknown'); }
function tehran_today(): string { return (new DateTime('now',new DateTimeZone('Asia/Tehran')))->format('Y-m-d'); }
function wallet_row(string $uid): ?array {
    $q=db()->prepare("SELECT uid,coins,date(last_daily_date) AS lastDailyDate,ads_watched,nonce,recent_ad_claims,claimed_social_missions,version FROM refigho_wallets WHERE uid=?");
    $q->execute([$uid]); $r=$q->fetch(); return $r?:null;
}
function wallet_ensure(string $uid): array {
    $pdo=db();
    $pdo->prepare("INSERT INTO refigho_devices(uid,auth_mode,active,created_at,last_seen_at) VALUES(?,'legacy_anonymous',1,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP) ON CONFLICT(uid) DO UPDATE SET last_seen_at=CURRENT_TIMESTAMP,active=1")->execute([$uid]);
    $row=wallet_row($uid); $today=tehran_today();
    if(!$row){
        $pdo->prepare("INSERT INTO refigho_wallets(uid,coins,last_daily_date,ads_watched,recent_ad_claims,claimed_social_missions,nonce,version,created_at,updated_at) VALUES(?,50,?,0,'[]','[]',?,1,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)")
            ->execute([$uid,$today,bin2hex(random_bytes(12))]);
        $pdo->prepare("INSERT OR IGNORE INTO refigho_wallet_ledger(uid,source_type,source_id,delta_coins,balance_after,metadata,created_at) VALUES(?,'daily_bonus',?,50,50,'{}',CURRENT_TIMESTAMP)")
            ->execute([$uid,'starter:'.$uid]);
        return wallet_row($uid);
    }
    if(($row['lastDailyDate']??'')<$today){
        $new=min(1000000,(int)$row['coins']+10); $delta=$new-(int)$row['coins'];
        $pdo->prepare("UPDATE refigho_wallets SET coins=?,last_daily_date=?,nonce=?,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE uid=?")
            ->execute([$new,$today,bin2hex(random_bytes(12)),$uid]);
        if($delta>0) $pdo->prepare("INSERT OR IGNORE INTO refigho_wallet_ledger(uid,source_type,source_id,delta_coins,balance_after,metadata,created_at) VALUES(?,'daily_bonus',?,?,?,?,CURRENT_TIMESTAMP)")
            ->execute([$uid,'daily:'.$uid.':'.$today,$delta,$new,'{}']);
        return wallet_row($uid);
    }
    return $row;
}
function ad_quota(array $row): array {
    $now=(int)(microtime(true)*1000);
    $claims=json_decode($row['recent_ad_claims']??'[]',true); if(!is_array($claims))$claims=[];
    $claims=array_values(array_filter(array_map('intval',$claims),fn($t)=>$t>$now-86400000&&$t<=$now+60000));
    sort($claims);
    $used=count($claims); $remaining=max(0,5-$used);
    $blocked=0;
    if($remaining===0&&$used>=5) $blocked=max($blocked,$claims[$used-5]+86400000);
    if($claims) $blocked=max($blocked,end($claims)+10800000);
    if($blocked<=$now)$blocked=0;
    return ['usedInWindow'=>$used,'maxPerWindow'=>5,'remainingInWindow'=>$remaining,'windowHours'=>24,
        'nextAvailableAt'=>$blocked?:null,'remainingMs'=>$blocked?$blocked-$now:0];
}
function wallet_response(string $uid,array $row): array {
    $claims=json_decode($row['recent_ad_claims']??'[]',true); if(!is_array($claims))$claims=[];
    $social=json_decode($row['claimed_social_missions']??'[]',true); if(!is_array($social))$social=[];
    $now=(int)(microtime(true)*1000);
    return ['wallet'=>['coins'=>(int)$row['coins'],'lastDailyBonusDate'=>$row['lastDailyDate'],
        'totalAdsWatched'=>(int)$row['ads_watched'],'adQuota'=>ad_quota($row),'claimedSocialMissions'=>array_values($social)],
        'walletToken'=>hmac_token(['v'=>1,'uid'=>$uid,'coins'=>(int)$row['coins'],'lastDailyDate'=>$row['lastDailyDate'],
        'adsWatched'=>(int)$row['ads_watched'],'nonce'=>$row['nonce'],'claims'=>array_values($claims),
        'socialClaims'=>array_values($social),'iat'=>$now,'exp'=>$now+180*86400000])];
}
function coin_costs(): array { return [
    'ai_morning_message'=>[5,'تولید پیام روز هوشمند'],'ai_special_message'=>[5,'ساخت پیام مناسبتی هوشمند'],
    'ai_movies_discover'=>[5,'پیشنهادگر هوشمند فیلم و سریال'],'ai_music_discover'=>[5,'جستجوی آنلاین پلی‌لیست موسیقی'],
    'ai_assistant_online'=>[3,'پرسش‌وپاسخ آنلاین دستیار هوشمند'],'ai_studio_voice'=>[5,'ساخت صدای استودیویی فارسی'],
    'ai_phonetic'=>[2,'تحلیل هوشمند تلفظ دوزبانه']]; }
function campaigns_catalog(): array {
    $base=[
        ['sku'=>'refigho_campaign_starter_7d','campaignId'=>'starter','title'=>'تبلیغ ۱ روزه در رفیقو','durationDays'=>1,'packageTier'=>'starter','priority'=>3,'rewardCoins'=>0,'priceLabel'=>'۱۴۹٬۰۰۰ تومان'],
        ['sku'=>'refigho_campaign_standard_30d','campaignId'=>'standard','title'=>'تبلیغ ۷ روزه در رفیقو','durationDays'=>7,'packageTier'=>'standard','priority'=>5,'rewardCoins'=>0,'priceLabel'=>'۵۹۰٬۰۰۰ تومان'],
        ['sku'=>'refigho_campaign_featured_30d','campaignId'=>'featured','title'=>'تبلیغ ۱۴ روزه در رفیقو','durationDays'=>14,'packageTier'=>'featured','priority'=>8,'rewardCoins'=>0,'priceLabel'=>'۹۹۰٬۰۰۰ تومان'],
        ['sku'=>'refigho_campaign_exclusive_30d','campaignId'=>'exclusive','title'=>'تبلیغ ۳۰ روزه در رفیقو','durationDays'=>30,'packageTier'=>'exclusive','priority'=>10,'rewardCoins'=>0,'priceLabel'=>'۱٬۷۹۰٬۰۰۰ تومان']];
    try{
        $rows=db()->query("SELECT tier,price,durationDays,displayTitle FROM sponsor_pricing")->fetchAll();
        $by=[]; foreach($rows as $r)$by[$r['tier']]=$r;
        foreach($base as &$c){ $r=$by[$c['packageTier']]??null; if($r){
            if((int)$r['durationDays']>0)$c['durationDays']=(int)$r['durationDays'];
            if(trim((string)$r['displayTitle'])!=='')$c['title']=$r['displayTitle'];
            if((int)$r['price']>0)$c['priceLabel']=number_format((int)$r['price']).' تومان';
        }}
    }catch(Throwable $e){}
    return $base;
}
function coin_packs(): array { return [
    ['sku'=>'refigho_coins_100','coins'=>100,'title'=>'۱۰۰ سکه'],['sku'=>'refigho_coins_300','coins'=>300,'title'=>'۳۰۰ سکه'],
    ['sku'=>'refigho_coins_700','coins'=>700,'title'=>'۷۰۰ سکه'],['sku'=>'refigho_coins_1500','coins'=>1500,'title'=>'۱۵۰۰ سکه']]; }
function http_fetch(string $url,string $method='GET',?string $body=null,array $headers=[],int $timeout=15): ?array {
    $headers[]='User-Agent: Refigho/2.0';
    if(function_exists('curl_init')){
        $ch=curl_init($url);
        curl_setopt_array($ch,[CURLOPT_RETURNTRANSFER=>true,CURLOPT_TIMEOUT=>$timeout,CURLOPT_CONNECTTIMEOUT=>min(3,$timeout),
            CURLOPT_FOLLOWLOCATION=>true,CURLOPT_MAXREDIRS=>3,CURLOPT_HTTPHEADER=>$headers,
            CURLOPT_CUSTOMREQUEST=>$method,CURLOPT_HEADER=>true]);
        if($body!==null&&$body!=='')curl_setopt($ch,CURLOPT_POSTFIELDS,$body);
        $raw=curl_exec($ch);
        if($raw===false){curl_close($ch);return null;}
        $status=curl_getinfo($ch,CURLINFO_RESPONSE_CODE);
        $ct=curl_getinfo($ch,CURLINFO_CONTENT_TYPE)?:'';
        $headerSize=curl_getinfo($ch,CURLINFO_HEADER_SIZE); curl_close($ch);
        $hdrs=[];
        foreach(preg_split('/\r?\n/',substr($raw,0,$headerSize)) as $line)
            if(str_contains($line,':'))$hdrs[strtolower(trim(strstr($line,':',true)))]=trim(substr(strstr($line,':'),1));
        return ['status'=>$status,'body'=>substr($raw,$headerSize),'contentType'=>$ct,'headers'=>$hdrs];
    }
    $opts=['method'=>$method,'timeout'=>$timeout,'follow_location'=>1,'max_redirects'=>3,
        'ignore_errors'=>true,'header'=>implode("\r\n",$headers),'content'=>$body??''];
    $ctx=stream_context_create(['http'=>$opts]);
    $data=@file_get_contents($url,false,$ctx);
    if($data===false||empty($http_response_header)) return null;
    $status=0;$ct='';$hdrs=[];
    foreach($http_response_header as $line){
        if(preg_match('#^HTTP/\S+\s+(\d{3})#',$line,$m))$status=(int)$m[1];
        if(stripos($line,'Content-Type:')===0)$ct=trim(substr($line,13));
        if(str_contains($line,':'))$hdrs[strtolower(trim(strstr($line,':',true)))]=trim(substr(strstr($line,':'),1));
    }
    return ['status'=>$status,'body'=>$data,'contentType'=>$ct,'headers'=>$hdrs];
}
function http_fetch_retry(string $url,int $timeout=5,int $attempts=2): ?array {
    $last=null;
    for($i=0;$i<$attempts;$i++){
        $last=http_fetch($url,'GET',null,[],$timeout);
        if($last&&$last['status']>=200&&$last['status']<300)return $last;
        if($i+1<$attempts)usleep(250000);
    }
    return $last;
}
function clean_spoken_text(string $text): string {
    $text=preg_replace('/\[([^\]]+)\]\((?:https?:\/\/|www\.)[^)]+\)/iu','$1',$text) ?? $text;
    $text=preg_replace('#(?:https?://|www\.)\S+#iu','',$text) ?? $text;
    $text=preg_replace('/[*_#>`]+/u','',$text) ?? $text;
    $text=preg_replace('/[ \t]+/u',' ',$text) ?? $text;
    $text=preg_replace('/\n{3,}/u',"\n\n",$text) ?? $text;
    return trim($text);
}
function gemini_key(): ?string { $k=envv('GEMINI_API_KEY'); return ($k&&$k!=='MY_GEMINI_API_KEY')?$k:null; }
function gemini_generate(string $prompt,bool $grounding=false,int $timeout=14,int $maxModels=2): ?array {
    $key=gemini_key(); if(!$key) return null;
    $models=array_filter([envv('GEMINI_MODEL'),'gemini-2.5-flash','gemini-2.0-flash']);
    foreach(array_slice(array_unique($models),0,max(1,$maxModels)) as $model){
        $payload=['contents'=>[['parts'=>[['text'=>$prompt]]]],
            'generationConfig'=>['temperature'=>0.7,'maxOutputTokens'=>2048]];
        if($grounding)$payload['tools']=[['google_search'=>new stdClass()]];
        $r=http_fetch('https://generativelanguage.googleapis.com/v1beta/models/'.urlencode($model).':generateContent?key='.urlencode($key),
            'POST',json_encode($payload,JSON_UNESCAPED_UNICODE),['Content-Type: application/json'],$timeout);
        if(!$r||$r['status']!==200) continue;
        $d=json_decode($r['body'],true);
        $text='';$links=[];
        foreach(($d['candidates'][0]['content']['parts']??[]) as $part) $text.=(string)($part['text']??'');
        foreach(($d['candidates'][0]['groundingMetadata']['groundingChunks']??[]) as $chunk){
            $w=$chunk['web']??null; if($w&&!empty($w['uri']))$links[]=['title'=>(string)($w['title']??$w['uri']),'url'=>(string)$w['uri']];
        }
        if(trim($text)!=='') return ['text'=>clean_spoken_text($text),'links'=>$links];
    }
    return null;
}

// config.php keys (server only): GEMINI_API_KEY, OPENAI_API_KEY, optional GEMINI_MODEL / OPENAI_MODEL.
function openai_key(): ?string { $k=envv('OPENAI_API_KEY'); return ($k&&$k!=='MY_OPENAI_API_KEY')?$k:null; }
function openai_generate(string $prompt,int $timeout=10): ?array {
    $key=openai_key(); if(!$key) return null;
    $model=envv('OPENAI_MODEL')?:'gpt-4o-mini';
    $base=rtrim(envv('OPENAI_BASE_URL')?:'https://api.openai.com/v1','/');
    $payload=['model'=>$model,'temperature'=>0.7,'max_tokens'=>1200,
        'messages'=>[['role'=>'user','content'=>$prompt]]];
    $r=http_fetch($base.'/chat/completions','POST',json_encode($payload,JSON_UNESCAPED_UNICODE),
        ['Content-Type: application/json','Authorization: Bearer '.$key],$timeout);
    if(!$r||$r['status']!==200) return null;
    $d=json_decode($r['body'],true);
    $text=(string)($d['choices'][0]['message']['content']??'');
    return trim($text)!==''?['text'=>clean_spoken_text($text),'links'=>[]]:null;
}
// Dual engine, invisible to the user: free Gemini first with a short timeout,
// then OpenAI automatically if Gemini is unreachable (e.g. blocked from Iran).
// Keys live only in server config.php; the client never sees which engine answered.
function ai_generate(string $prompt,bool $grounding=false,int $timeout=12,int $maxModels=1): ?array {
    if($grounding){
        $r=gemini_generate($prompt,true,min($timeout,10),1);
        if($r) return $r;
        return null; // caller falls back to web search + ai_generate summary
    }
    $r=gemini_generate($prompt,false,min($timeout,8),$maxModels);
    if($r) return $r;
    return openai_generate($prompt,max(8,min($timeout,12)));
}
function assistant_context(array $in): string {
    $personas=['warm'=>'گرم، صمیمی و رفیقانه مثل یک دوست نزدیک','playful'=>'شاد، شوخ و بازیگوش ولی محترم','calm'=>'آرام، مهربان و دلگرم‌کننده','professional'=>'حرفه‌ای، دقیق و مختصر'];
    $persona=$personas[(string)($in['persona']??'warm')]??$personas['warm'];
    $memory=[]; foreach(array_slice(is_array($in['memory']??null)?$in['memory']:[],-24) as $m){$m=mb_substr(trim((string)$m),0,180); if($m!=='')$memory[]='- '.$m;}
    $history=''; foreach(array_slice(is_array($in['history']??null)?$in['history']:[],-12) as $h){if(is_array($h))$history.=(($h['role']??'')==='assistant'?'دستیار: ':'کاربر: ').mb_substr((string)($h['text']??$h['content']??''),0,500)."\n";}
    return "شخصیت تو: {$persona}. مثل یک همراه واقعی و پیوسته فارسی و عامیانه حرف بزن، نه ربات خشک؛ به حرف‌های قبلی وصل شو و اسم کاربر را طبیعی صدا بزن.\n"
      .($memory?"حافظه کاربر (فقط وقتی مرتبط است استفاده کن و چیزی به آن اضافه نکن):\n".implode("\n",$memory)."\n":'')
      .($history?"گفت‌وگوی اخیر:\n".$history:'');
}
function clean_search_query(string $q): string {
    $q=preg_replace('/^(?:در|توی|تو)\s+(?:اینترنت|وب|گوگل)\s+(?:جستجو|جست‌وجو|سرچ|پیدا|بگرد)\s*(?:کن|بکن)?\s*(?:درباره|راجع به|در مورد)?\s*/u','',trim($q)) ?? $q;
    $q=preg_replace('/^(?:جستجو|جست‌وجو|سرچ|پیدا)\s*(?:کن|بکن)?\s*(?:در|توی|تو)?\s*(?:اینترنت|وب|گوگل)?\s*(?:درباره|راجع به|در مورد)?\s*/u','',trim($q)) ?? $q;
    return trim($q);
}
function web_search(string $q,int $limit=6): array {
    $q=clean_search_query($q);
    $urls=[
        'ddg'=>'https://html.duckduckgo.com/html/?q='.urlencode($q),
        'wiki'=>'https://fa.wikipedia.org/w/api.php?action=opensearch&limit=5&namespace=0&format=json&search='.urlencode($q),
    ];
    $responses=[];
    if(function_exists('curl_multi_init')){
        $mh=curl_multi_init();$handles=[];
        foreach($urls as $key=>$url){
            $ch=curl_init($url);
            curl_setopt_array($ch,[CURLOPT_RETURNTRANSFER=>true,CURLOPT_TIMEOUT=>5,CURLOPT_CONNECTTIMEOUT=>3,
                CURLOPT_FOLLOWLOCATION=>true,CURLOPT_MAXREDIRS=>3,CURLOPT_HTTPHEADER=>['User-Agent: Refigho/2.0']]);
            curl_multi_add_handle($mh,$ch);$handles[$key]=$ch;
        }
        do{$status=curl_multi_exec($mh,$active);if($active)curl_multi_select($mh,0.15);}while($active&&$status===CURLM_OK);
        foreach($handles as $key=>$ch){
            $responses[$key]=['status'=>curl_getinfo($ch,CURLINFO_RESPONSE_CODE),'body'=>(string)curl_multi_getcontent($ch)];
            curl_multi_remove_handle($mh,$ch);curl_close($ch);
        }
        curl_multi_close($mh);
    }else{
        foreach($urls as $key=>$url)$responses[$key]=http_fetch($url,'GET',null,[],5);
    }
    $out=[];
    $r=$responses['ddg']??null;
    if($r&&$r['status']===200){
        if(preg_match_all('/<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>(.*?)<\/a>/s',$r['body'],$m,PREG_SET_ORDER)){
            foreach(array_slice($m,0,$limit) as $hit){
                $url=html_entity_decode($hit[1],ENT_QUOTES,'UTF-8');
                if(preg_match('/uddg=([^&]+)/',$url,$u))$url=urldecode($u[1]);
                $out[]=['title'=>trim(strip_tags(html_entity_decode($hit[2],ENT_QUOTES,'UTF-8'))),'url'=>$url,'snippet'=>''];
            }
        }
        if(preg_match_all('/<a[^>]+class="result__snippet"[^>]*>(.*?)<\/a>/s',$r['body'],$m)){
            foreach($m[1] as $i=>$sn) if(isset($out[$i]))$out[$i]['snippet']=trim(strip_tags(html_entity_decode($sn,ENT_QUOTES,'UTF-8')));
        }
    }
    if(!$out){
        $r=$responses['wiki']??null;
        if($r&&$r['status']===200){$d=json_decode($r['body'],true);
            if(is_array($d)&&isset($d[1]))foreach($d[1] as $i=>$t)$out[]=['title'=>$t,'url'=>$d[3][$i]??'','snippet'=>$d[2][$i]??''];}
    }
    $out=array_values(array_filter($out,fn($x)=>str_starts_with($x['url'],'http')));
    if($out)return $out;
    // Some Iranian/CDN routes dislike parallel requests; one bounded retry.
    $r=http_fetch_retry('https://fa.wikipedia.org/w/api.php?action=opensearch&limit=5&namespace=0&format=json&search='.urlencode($q),4,2);
    if($r&&$r['status']===200){$d=json_decode($r['body'],true);
        if(is_array($d)&&isset($d[1]))foreach($d[1] as $i=>$t)$out[]=['title'=>$t,'url'=>$d[3][$i]??'','snippet'=>$d[2][$i]??''];}
    return array_values(array_filter($out,fn($x)=>str_starts_with($x['url'],'http')));
}
function search_answer_text(array $results): string {
    $parts=[];$seen=[];
    foreach($results as $res){
        $snippet=clean_spoken_text(preg_replace('/\[[0-9۰-۹]+\]/u','',(string)($res['snippet']??'')) ?? '');
        if($snippet===''||mb_strlen($snippet)<25)continue;
        $key=mb_substr($snippet,0,80);
        if(isset($seen[$key]))continue;
        $seen[$key]=1;
        $sentences=preg_split('/(?<=[.!؟])\s+/u',$snippet)?:[];
        foreach($sentences as $sentence){
            $sentence=trim($sentence);
            if($sentence!==''&&mb_strlen($sentence)>=20&&preg_match('/[\x{0600}-\x{06FF}]/u',$sentence)&&!preg_match('/[A-Za-z]{4,}/',$sentence))$parts[]=$sentence;
            if(count($parts)>=3)break 2;
        }
    }
    if($parts)return clean_spoken_text(implode(' ',$parts));
    foreach($results as $res){
        $title=clean_spoken_text((string)($res['title']??''));
        if($title!=='')return $title;
    }
    return '';
}
function curated_radio(): array { return [
    // Only curated stations whose streamUrl answered a short curl probe are kept
    // (IRIB Ava/Javan/Varzesh and Radio Hamsafar did not respond and were removed).
    ['id'=>'curated_navahang','title'=>'رادیو نواهنگ (موزیک پاپ و آرام ایرانی)','artist'=>'Radio Navahang · پخش زنده شبانه‌روزی','streamUrl'=>'https://navairan.com/;stream.nsv','isLiveStream'=>true,'country'=>'ایران / فارسی','countrycode'=>'IR','language'=>'persian','tags'=>'persian, pop, iranian music, music','source'=>'radio','externalUrl'=>'https://navahang.com'],
    ['id'=>'curated_mibl_persian','title'=>'رادیو فارسی (موزیک ایرانی)','artist'=>'MIBL Persian · موسیقی فارسی','streamUrl'=>'https://www.miblradio.com.au/mibl3','isLiveStream'=>true,'country'=>'ایران / فارسی','countrycode'=>'IR','language'=>'persian','tags'=>'persian, pop, music','source'=>'radio'],
    ['id'=>'curated_faaz','title'=>'رادیو فاز (آهنگ‌های جدید ایرانی)','artist'=>'Radio Faaz · موزیک فارسی','streamUrl'=>'https://free.rcast.net/230792','isLiveStream'=>true,'country'=>'ایران / فارسی','countrycode'=>'IR','language'=>'persian','tags'=>'persian, pop, music','source'=>'radio'],
    ['id'=>'curated_smooth_chill','title'=>'Smooth Chill (موزیک آرامش‌بخش شبانه)','artist'=>'بریتانیا · پخش زنده لایت','streamUrl'=>'https://media-ssl.musicradio.com/SmoothChill','isLiveStream'=>true,'country'=>'United Kingdom','countrycode'=>'GB','language'=>'english','tags'=>'chill, lounge, relaxing, easy listening','source'=>'radio'],
];}
/** Normalize Persian/Arabic + Latin text for strict radio/music matching. */
function media_norm(string $s): string {
    $s=mb_strtolower($s,'UTF-8');
    $s=strtr($s,['ي'=>'ی','ى'=>'ی','ك'=>'ک','ة'=>'ه','ؤ'=>'و','إ'=>'ا','أ'=>'ا','آ'=>'ا','ۀ'=>'ه','ئ'=>'ی',
        'à'=>'a','á'=>'a','â'=>'a','ã'=>'a','ä'=>'a','å'=>'a','è'=>'e','é'=>'e','ê'=>'e','ë'=>'e',
        'ì'=>'i','í'=>'i','î'=>'i','ï'=>'i','ò'=>'o','ó'=>'o','ô'=>'o','õ'=>'o','ö'=>'o',
        'ù'=>'u','ú'=>'u','û'=>'u','ü'=>'u','ý'=>'y','ÿ'=>'y','ñ'=>'n','ç'=>'c','ß'=>'ss','æ'=>'ae','œ'=>'oe']);
    $s=preg_replace('/[\x{064B}-\x{065F}\x{0670}\x{0640}\x{200C}\x{200D}]/u',' ',$s) ?? $s;
    $s=preg_replace('/[^\p{L}\p{N}]+/u',' ',$s) ?? $s;
    return trim(preg_replace('/\s+/u',' ',$s) ?? $s);
}
function media_words(string $s): array {
    $n=media_norm($s);
    return $n===''?[]:array_values(array_unique(explode(' ',$n)));
}
function radio_is_parsa(array $s): bool {
    $hay=' '.media_norm(implode(' ',array_filter([
        (string)($s['id']??''),(string)($s['title']??''),(string)($s['artist']??''),
        (string)($s['externalUrl']??''),(string)($s['streamUrl']??''),
    ]))).' ';
    return str_contains($hay,' پارسا ')||str_contains($hay,' parsa ');
}
/** Radio Parsa appears ONLY when its exact full name is searched. */
function radio_exact_parsa_query(string $query): bool {
    return in_array(media_norm($query),['رادیو پارسا','radio parsa'],true);
}
function radio_blocked(array $s,bool $allowParsa=false): bool {
    $hay=' '.media_norm(implode(' ',array_filter([
        (string)($s['id']??''),(string)($s['title']??''),(string)($s['artist']??''),
        (string)($s['tags']??''),(string)($s['country']??''),(string)($s['language']??''),
        (string)($s['externalUrl']??''),(string)($s['streamUrl']??''),
    ]))).' ';
    // Country name, not religious content: "Islamic Republic Of Iran".
    $hay=str_replace(' islamic republic of iran ',' iran ',$hay);
    // No political / religious / news / talk radio at all. Radio Parsa is
    // hidden from every list/search except an exact full-name search.
    if(!$allowParsa&&radio_is_parsa($s)) return true;
    $terms=[
        'رادیو فردا','radio farda','radiofarda','ایران اینترنشنال','iran international','iranintl',
        'مجاهد','mojahed','mujahed','mujahideen','mojahedin','زن زندگی آزادی','zan zendegi azadi','woman life freedom','zza',
        'bbc persian','bbc farsi','رادیو زمانه','radio zamaneh','صدای آمریکا','voice of america','voa persian','voa farsi',
        'سیاسی','سیاست','politics','political','government','election','opposition','activist','activism','protest','regime change',
        'دولت','حکومت','انتخابات','اپوزیسیون','اعتراض','اعتراضات',
        'news','news radio','radio news','news talk','bulletin','headline','headlines','current affairs',
        'خبر','اخبار','خبرگزاری','رادیو خبر',
        'talk','talk radio','talk show','sport talk','sports talk','talk sport','talk sports','گفتگو','گفت و گو','مصاحبه','مناظره',
        'quran','koran','islam','islamic','muslim','christian','christianity','church','mosque','masjed','gospel','bible',
        'religion','religious','worship','sermon','preach','preaching','catholic','protestant','evangelical','synagogue',
        'christmas','xmas','کریسمس',
        'مذهبی','قرآن','قرآنی','اسلام','اسلامی','مسجد','کلیسا','مسیحی','اذان','نماز','مداحی','روضه','وعظ','دعا و نیایش',
        'sex','porn','سکس','پورن',
    ];
    foreach($terms as $t){
        $term=media_norm($t);
        if($term!==''&&str_contains($hay,' '.$term.' ')) return true;
    }
    return false;
}
function radio_tags(array $s): array {
    $out=[];
    foreach(explode(',',(string)($s['tags']??'')) as $tag){
        $tag=media_norm($tag);
        if($tag!=='') $out[]=$tag;
    }
    return array_values(array_unique($out));
}
function radio_has_tag(array $s,array $wanted): bool {
    $tags=radio_tags($s);
    foreach($wanted as $w) if(in_array(media_norm($w),$tags,true)) return true;
    return false;
}
function radio_is_persian(array $s): bool {
    // Persian must be the station's (first) language, not one of many listed.
    $langs=array_values(array_filter(array_map('media_norm',explode(',',(string)($s['language']??'')))));
    if($langs&&in_array($langs[0],['persian','farsi','dari'],true)) return true;
    // Curated Persian stations carry an explicit persian tag/language.
    return str_starts_with((string)($s['id']??''),'curated_')&&radio_has_tag($s,['persian']);
}
/**
 * Public list = music stations only. A station must carry a music tag
 * (or be a curated Persian music station) and pass every blocked filter.
 */
function radio_is_music_station(array $s): bool {
    if(radio_blocked($s)) return false;
    $stream=trim((string)($s['streamUrl']??''));
    if($stream===''||(!preg_match('#^https?://#i',$stream)&&!str_starts_with($stream,'/api/audio-proxy?url='))) return false;
    return radio_has_tag($s,['music','pop','traditional','folk','classical','nostalgic','oldies',
        'iranian music','persian music','persian pop','iranian pop','top 40','hits','rock','jazz',
        'dance','electronic','chill','chillout','ambient','lounge','relaxing','instrumental',
        'easy listening','downtempo','sleep','meditation','smooth jazz','hip hop','r b','country','latin','world music']);
}
function radio_browser(string $params): array {
    foreach(['https://de1.api.radio-browser.info','https://all.api.radio-browser.info'] as $host){
        $r=http_fetch($host.'/json/stations/search?'.$params,'GET',null,[],7);
        if($r&&$r['status']===200){$d=json_decode($r['body'],true); if(is_array($d)&&$d) return $d;}
    }
    return [];
}
function radio_browser_multi(array $paramsList): array {
    $results=array_fill(0,count($paramsList),[]);
    if(function_exists('curl_multi_init')&&count($paramsList)>1){
        $mh=curl_multi_init();$handles=[];
        foreach($paramsList as $i=>$params){
            $ch=curl_init('https://de1.api.radio-browser.info/json/stations/search?'.$params);
            curl_setopt_array($ch,[CURLOPT_RETURNTRANSFER=>true,CURLOPT_TIMEOUT=>7,
                CURLOPT_FOLLOWLOCATION=>true,CURLOPT_MAXREDIRS=>3,
                CURLOPT_HTTPHEADER=>['User-Agent: Refigho/2.0']]);
            curl_multi_add_handle($mh,$ch);$handles[$i]=$ch;
        }
        do{$status=curl_multi_exec($mh,$active);if($active)curl_multi_select($mh,0.2);}while($active&&$status===CURLM_OK);
        foreach($handles as $i=>$ch){
            if(curl_getinfo($ch,CURLINFO_RESPONSE_CODE)===200){
                $d=json_decode((string)curl_multi_getcontent($ch),true);
                if(is_array($d))$results[$i]=$d;
            }
            curl_multi_remove_handle($mh,$ch);curl_close($ch);
        }
        curl_multi_close($mh);
    }
    foreach($paramsList as $i=>$params)
        if(!$results[$i])$results[$i]=radio_browser($params);
    return $results;
}
function radio_map(array $rows,bool $allowParsa=false): array {
    $out=[];
    foreach($rows as $s){
        $url=(string)($s['url_resolved']??$s['url']??'');
        if(!preg_match('#^https?://#i',$url)) continue;
        $item=['id'=>'rb-'.($s['stationuuid']??md5($url)),'title'=>(string)($s['name']??'رادیو'),
            'artist'=>trim(((string)($s['country']??'')).' · '.((string)($s['tags']??''))),
            'streamUrl'=>str_starts_with($url,'http://')?'/api/audio-proxy?url='.urlencode($url):$url,
            'fallbackStreamUrls'=>[$url],'isLiveStream'=>true,'country'=>(string)($s['country']??''),
            'countrycode'=>(string)($s['countrycode']??''),'language'=>(string)($s['language']??''),
            'tags'=>(string)($s['tags']??''),'source'=>'radio','externalUrl'=>(string)($s['homepage']??'')];
        if(!radio_blocked($item,$allowParsa)) $out[]=$item;
    }
    return $out;
}
function radio_stations(string $query): array {
    $curated=curated_radio();
    $query=trim($query);
    $merge=function(array ...$lists){
        $seen=[];$seenTitles=[];$out=[];
        foreach($lists as $list)foreach($list as $s){
            $key=media_norm((string)($s['title']??'')).'|'.(string)($s['streamUrl']??'');
            $titleKey=media_norm((string)preg_replace('/\(.*?\)/u','',(string)($s['title']??'')));
            $titleKey=trim(preg_replace('/\b(128k|192k|320k|mp3|aac|fm|radio)\b/',' ',$titleKey) ?? $titleKey);
            $titleKey=trim(preg_replace('/\s+/',' ',$titleKey) ?? $titleKey).'|'.strtoupper((string)($s['countrycode']??''));
            if(isset($seen[$key])||($titleKey!=='|'&&isset($seenTitles[$titleKey])))continue;
            $seen[$key]=1;$seenTitles[$titleKey]=1;$out[]=$s;
        }
        return array_slice($out,0,30);
    };
    // Exact full-name search is the ONLY way Radio Parsa ever appears.
    if(radio_exact_parsa_query($query)){
        $rows=array_merge(
            radio_browser('name='.urlencode('Radio Parsa').'&limit=20&hidebroken=true&order=votes&reverse=true'),
            radio_browser('name='.urlencode('رادیو پارسا').'&limit=20&hidebroken=true&order=votes&reverse=true'),
            // The station is registered in Radio Browser simply as "parsa".
            radio_browser('name=parsa&limit=20&hidebroken=true&order=votes&reverse=true')
        );
        $list=array_values(array_filter(radio_map($rows,true),
            fn($s)=>radio_is_parsa($s)&&!radio_blocked($s,true)));
        $list=array_slice($merge($list),0,1);
        return ['stations'=>$list,
            'notice'=>$list?'':'برای «'.$query.'» ایستگاه سالم و مرتبطی پیدا نشد.'];
    }
    if($query!==''&&radio_blocked(['title'=>$query]))
        return ['stations'=>[],'notice'=>'این عبارت در جستجوی رادیو پشتیبانی نمی‌شود. لطفاً نام یا سبک موسیقی دیگری وارد کنید.'];
    if($query!==''){
        // Manual search only: match every query word; blocked filters (incl.
        // Radio Parsa in any general search) still apply.
        $qWords=media_words($query);
        $matchesQuery=function(array $s)use($qWords){
            $hay=' '.media_norm(($s['title']??'').' '.($s['artist']??'').' '.($s['tags']??'')).' ';
            foreach($qWords as $w) if(!str_contains($hay,' '.$w.' ')&&!str_contains($hay,$w)) return false;
            return $qWords!==[];
        };
        $rows=radio_browser('name='.urlencode($query).'&limit=40&hidebroken=true&order=votes&reverse=true');
        $list=$merge(
            array_values(array_filter($curated,fn($s)=>$matchesQuery($s)&&!radio_blocked($s))),
            array_values(array_filter(radio_map($rows),$matchesQuery))
        );
        if(count($list)<5&&preg_match('/^[a-z0-9 ]+$/i',$query)){
            $tagRows=radio_browser('tag='.urlencode(mb_strtolower($query)).'&limit=30&hidebroken=true&order=votes&reverse=true');
            $list=$merge($list,array_values(array_filter(radio_map($tagRows),$matchesQuery)));
        }
        return ['stations'=>$list,
            'notice'=>$list?'':'برای «'.$query.'» ایستگاه سالم و مرتبطی پیدا نشد.'];
    }
    // No categories: one public list of music stations, Persian first.
    $queries=['language=persian&limit=100','language=farsi&limit=50',
        'tag=pop&limit=60','tag=chillout&limit=40','tag=traditional&limit=40','tag=music&limit=60'];
    $remote=[];
    $fullQueries=array_map(fn($params)=>$params.'&hidebroken=true&order=votes&reverse=true',$queries);
    foreach(radio_browser_multi($fullQueries) as $rows){
        foreach(radio_map($rows) as $station)
            if(radio_is_music_station($station)) $remote[]=$station;
    }
    usort($remote,fn($a,$b)=>(radio_is_persian($b)?1:0)<=> (radio_is_persian($a)?1:0));
    $list=$merge(array_values(array_filter($curated,'radio_is_music_station')),$remote);
    return ['stations'=>$list,
        'notice'=>$list?'':'در حال حاضر ایستگاه موسیقی سالم و مرتبطی پیدا نشد.'];
}
function weather_condition_text(int $code): string {
    if($code===0)return 'صاف و آفتابی';
    if($code===1)return 'عمدتاً صاف';
    if($code===2)return 'نیمه‌ابری';
    if($code===3)return 'ابری';
    if($code===45||$code===48)return 'مه‌آلود';
    if($code>=51&&$code<=57)return 'بارش خفیف';
    if($code>=61&&$code<=67)return 'بارانی';
    if($code>=71&&$code<=77)return 'برفی';
    if($code>=80&&$code<=82)return 'رگبار باران';
    if($code===85||$code===86)return 'رگبار برف';
    if($code>=95)return 'رعدوبرق و بارش';
    return 'متغیر';
}
function fa_digits(string $text): string {
    return strtr($text,['0'=>'۰','1'=>'۱','2'=>'۲','3'=>'۳','4'=>'۴','5'=>'۵','6'=>'۶','7'=>'۷','8'=>'۸','9'=>'۹','-'=>'منفی ','.'=>'٫']);
}
function weather_cache_get(string $key): ?array {
    try{
        $q=db()->prepare('SELECT payload,expires_at FROM weather_cache WHERE cache_key=?');
        $q->execute([$key]);$row=$q->fetch();
        if(!$row||(int)$row['expires_at']<time())return null;
        $data=json_decode((string)$row['payload'],true);
        return is_array($data)?$data:null;
    }catch(Throwable $e){return null;}
}
function weather_cache_put(string $key,array $data,int $ttl=1800): void {
    try{
        db()->prepare('INSERT INTO weather_cache(cache_key,payload,expires_at) VALUES(?,?,?) ON CONFLICT(cache_key) DO UPDATE SET payload=excluded.payload,expires_at=excluded.expires_at')
            ->execute([$key,json_encode($data,JSON_UNESCAPED_UNICODE),time()+$ttl]);
    }catch(Throwable $e){}
}
function weather_forecast(string $city,array $days=[0,1,2]): ?array {
    $city=trim($city); if($city==='')return null;
    $days=array_values(array_unique(array_filter(array_map('intval',$days),fn($d)=>$d>=0&&$d<=2)));
    sort($days); if(!$days)$days=[0];
    $cacheKey='weather:v2:'.media_norm($city).':'.implode(',',$days);
    $cached=weather_cache_get($cacheKey);
    if($cached)return $cached;
    $r=http_fetch_retry('https://geocoding-api.open-meteo.com/v1/search?name='.urlencode($city).'&count=5&language=fa&format=json',4,2);
    if(!$r||$r['status']!==200)return null;
    $places=json_decode($r['body'],true)['results']??[];
    if(!is_array($places)||!$places)return null;
    $place=null;
    foreach($places as $candidate){
        if(($candidate['country_code']??'')==='IR'){ $place=$candidate; break; }
    }
    $place=$place??$places[0];
    $tz=(string)($place['timezone']??'Asia/Tehran');
    $url='https://api.open-meteo.com/v1/forecast?latitude='.$place['latitude'].'&longitude='.$place['longitude']
        .'&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m'
        .'&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,wind_speed_10m_max'
        .'&timezone='.urlencode($tz).'&forecast_days=3';
    $r=http_fetch_retry($url,5,2);
    if(!$r||$r['status']!==200)return null;
    $data=json_decode($r['body'],true);
    $daily=is_array($data['daily']??null)?$data['daily']:[];
    $current=is_array($data['current']??null)?$data['current']:[];
    if(empty($daily['time'])||!is_array($daily['time']))return null;
    $labels=[0=>'امروز',1=>'فردا',2=>'پس‌فردا'];
    $forecast=[];$sentences=[];
    foreach($days as $day){
        if(!isset($daily['time'][$day]))continue;
        $code=(int)($daily['weather_code'][$day]??-1);
        $condition=weather_condition_text($code);
        $max=isset($daily['temperature_2m_max'][$day])?(int)round((float)$daily['temperature_2m_max'][$day]):null;
        $min=isset($daily['temperature_2m_min'][$day])?(int)round((float)$daily['temperature_2m_min'][$day]):null;
        $rainChance=isset($daily['precipitation_probability_max'][$day])?(int)round((float)$daily['precipitation_probability_max'][$day]):null;
        $rainSum=isset($daily['precipitation_sum'][$day])?round((float)$daily['precipitation_sum'][$day],1):null;
        $wind=isset($daily['wind_speed_10m_max'][$day])?(int)round((float)$daily['wind_speed_10m_max'][$day]):null;
        $forecast[]=['dayOffset'=>$day,'label'=>$labels[$day],'date'=>(string)$daily['time'][$day],
            'condition'=>$condition,'temperatureMaxC'=>$max,'temperatureMinC'=>$min,
            'precipitationProbabilityPercent'=>$rainChance,'precipitationMm'=>$rainSum,'windMaxKph'=>$wind];
        $sentence=$labels[$day].' '.$condition.' است';
        if($max!==null&&$min!==null)$sentence.='؛ دما بین '.fa_digits((string)$min).' تا '.fa_digits((string)$max).' درجه';
        if($day===0&&isset($current['temperature_2m']))
            $sentence.=' و دمای الان '.fa_digits((string)(int)round((float)$current['temperature_2m'])).' درجه است';
        if($rainChance!==null)$sentence.='؛ احتمال بارش '.fa_digits((string)$rainChance).' درصد';
        if($rainSum!==null&&$rainSum>0)$sentence.=' با حدود '.fa_digits(rtrim(rtrim(number_format($rainSum,1,'.',''),'0'),'.')).' میلی‌متر بارش';
        if($wind!==null)$sentence.=' و بیشینه سرعت باد '.fa_digits((string)$wind).' کیلومتر بر ساعت';
        $sentences[]=$sentence.'.';
    }
    if(!$forecast)return null;
    $cityName=(string)($place['name']??$city);
    $reply='آب‌وهوای '.$cityName.': '.implode(' ',$sentences);
    $temp=isset($current['temperature_2m'])?(int)round((float)$current['temperature_2m']):($forecast[0]['temperatureMaxC']??null);
    $result=['summary'=>$reply,'replyText'=>$reply,'city'=>$cityName,
        'country'=>(string)($place['country']??''),'temperatureC'=>$temp,
        'feelsLikeC'=>isset($current['apparent_temperature'])?(int)round((float)$current['apparent_temperature']):$temp,
        'humidityPercent'=>isset($current['relative_humidity_2m'])?(int)round((float)$current['relative_humidity_2m']):null,
        'windKph'=>isset($current['wind_speed_10m'])?(int)round((float)$current['wind_speed_10m']):null,
        'condition'=>$forecast[0]['condition'],'observedAt'=>(string)($current['time']??''),
        'forecast'=>$forecast,'cached'=>false];
    weather_cache_put($cacheKey,array_merge($result,['cached'=>true]),1800);
    return $result;
}
function weather_summary(string $city): ?array {
    return weather_forecast($city,[0,1]);
}
function parse_weather_request(string $utterance,string $defaultCity=''): ?array {
    $norm=media_norm($utterance);
    if(!preg_match('/(^| )(اب و هوا|هواشناسی|دمای هوا|وضعیت هوا|هوای|هوا)( |$)/u',$norm))return null;
    $days=[];
    if(str_contains($norm,'پس فردا')||str_contains($norm,'پسفردا'))$days[]=2;
    $withoutDayAfter=str_replace(['پس فردا','پسفردا'],' ',$norm);
    if(preg_match('/(^| )فردا( |$)/u',$withoutDayAfter))$days[]=1;
    if(str_contains($norm,'امروز')||str_contains($norm,'الان')||str_contains($norm,'همین حالا'))$days[]=0;
    if(!$days)$days=[0,1];
    sort($days);
    $known=['مشهد','تهران','گلبهار','شیراز','اصفهان','تبریز','کرج','قم','اهواز','کرمانشاه','رشت','زاهدان','همدان','کرمان','یزد','اردبیل','ارومیه','بندرعباس','ساری','گرگان','قزوین','زنجان','خرم آباد','سنندج','اراک','بوشهر','بیرجند','ایلام','یاسوج','شهرکرد','سمنان','بجنورد','نیشابور','سبزوار','کاشان','دزفول','آبادان','خرمشهر','کی‌ش','کیش','قشم','چابهار'];
    $city='';
    foreach($known as $candidate){
        if(str_contains(' '.$norm.' ',' '.media_norm($candidate).' ')){$city=$candidate;break;}
    }
    if($city===''){
        $clean=preg_replace('/(اب و هوا|هواشناسی|دمای هوا|وضعیت هوا|هوای|هوا|امروز|فردا|پس فردا|پسفردا|چطوره|چطور است|چگونه است|بگو|بهم بگو|برای|در|شرایط|را|رو|لطفا|میشه|می شود|چیست|چنده|چند است)/u',' ',$norm) ?? $norm;
        $clean=trim(preg_replace('/\s+/u',' ',$clean) ?? $clean);
        if($clean!==''&&mb_strlen($clean)<=30)$city=$clean;
    }
    if($city==='')$city=trim($defaultCity);
    return ['city'=>$city,'days'=>array_values(array_unique($days))];
}
/**
 * Music search: only tracks that are clearly about the requested singer/song.
 * Every meaningful (core) query token must appear in title/artist — as the
 * Persian word, a known Latin alias, or a very close Latin spelling. Genre /
 * instrument words may also match tags; soft mood words only affect ranking.
 * Tracks without a playable streamUrl are never returned, and no external
 * links are attached.
 */
function music_alias_map(): array {
    return [
        // Singers (Persian => Latin spellings used in track metadata)
        'شجریان'=>['shajarian'],'محمدرضا'=>['mohammadreza','mohammad','reza'],'همایون'=>['homayoun','homayun'],
        'داریوش'=>['dariush'],'ابی'=>['ebi'],'گوگوش'=>['googoosh'],'هایده'=>['hayedeh'],'مهستی'=>['mahasti'],
        'معین'=>['moein','moeen'],'سیاوش'=>['siavash'],'قمیشی'=>['ghomayshi','ghomeishi','ghomeyshi'],
        'شادمهر'=>['shadmehr'],'عقیلی'=>['aghili'],'سالار'=>['salar'],'چاوشی'=>['chavoshi'],'محسن'=>['mohsen'],
        'یگانه'=>['yeganeh'],'فرزاد'=>['farzad'],'فرزین'=>['farzin'],'بهنام'=>['behnam'],'بانی'=>['bani'],
        'رضا'=>['reza'],'صادقی'=>['sadeghi'],'علیرضا'=>['alireza'],'قربانی'=>['ghorbani','qorbani'],
        'شهرام'=>['shahram'],'ناظری'=>['nazeri'],'علی'=>['ali'],'زند'=>['zand'],'وکیلی'=>['vakili'],
        'محمد'=>['mohammad','mohamed'],'اصفهانی'=>['esfahani','isfahani'],'احسان'=>['ehsan'],
        'خواجه'=>['khajeh'],'امیری'=>['amiri'],'بابک'=>['babak'],'جهانبخش'=>['jahanbakhsh'],
        'مهدی'=>['mehdi'],'یراحی'=>['yarrahi','yarahi'],'حامد'=>['hamed'],'آرون'=>['aron','aroon'],
        'افشار'=>['afshar'],'سینا'=>['sina'],'درخشنده'=>['derakhshandeh'],'ماکان'=>['macan','makan'],
        'هوروش'=>['hoorosh','hoorush'],'اشوان'=>['ashvan'],'گرشا'=>['garsha'],'رضایی'=>['rezaei','rezai'],
        'یاسینی'=>['yasini'],'ابراهیم'=>['ebrahim'],'زاده'=>['zadeh'],'حمید'=>['hamid'],'هیراد'=>['hiraad','hirad'],
        'صفوی'=>['safavi'],'مرتضی'=>['morteza'],'پاشایی'=>['pashaei','pashai'],'ناصر'=>['naser','nasser'],
        'عبداللهی'=>['abdollahi'],'فریدون'=>['fereydoon','fereydoun'],'آسرایی'=>['asraei','asraii'],
        'مانی'=>['mani'],'رهنما'=>['rahnama'],'خشایار'=>['khashayar'],'اعتمادی'=>['etemadi'],
        'لهراسبی'=>['lohrasbi'],'سعید'=>['saeed','said'],'شهروز'=>['shahrouz','shahrooz'],'بهرام'=>['bahram'],
        'عرفان'=>['erfan'],'طهماسبی'=>['tahmasebi'],'مجید'=>['majid'],'رضوی'=>['razavi'],
        'امیر'=>['amir'],'تتلو'=>['tataloo','tatalou'],'یاس'=>['yas'],'هیچکس'=>['hichkas'],'زدبازی'=>['zedbazi'],
        'سهراب'=>['sohrab'],'پوتک'=>['putak'],'سورنا'=>['sorena'],'شایع'=>['shayea','shaye'],
        'لیلا'=>['leila','leyla'],'فروهر'=>['forouhar','foruhar'],'شهره'=>['shohreh'],'اندی'=>['andy'],
        'کوروس'=>['kouros','kourosh'],'شماعی'=>['shamaei','shamai'],'ستار'=>['sattar'],'عارف'=>['aref'],
        'ویگن'=>['vigen'],'دلکش'=>['delkash'],'مرضیه'=>['marzieh'],'پوران'=>['pouran'],'الهه'=>['elaheh'],
        'بنان'=>['banan'],'قوامی'=>['ghavami'],'ایرج'=>['iraj'],'گلپا'=>['golpa'],'گلپایگانی'=>['golpayegani'],
        'افتخاری'=>['eftekhari'],'سراج'=>['seraj'],'کلهر'=>['kalhor'],'کیهان'=>['kayhan','keyhan'],
        'علیزاده'=>['alizadeh'],'حسین'=>['hossein','hosein'],'لطفی'=>['lotfi'],'مشکاتیان'=>['meshkatian'],
        'شهناز'=>['shahnaz'],'جلیل'=>['jalil'],'فرهنگ'=>['farhang'],'شریف'=>['sharif'],
        'روحانی'=>['rohani','rouhani'],'بیات'=>['bayat'],'واروژان'=>['varoujan','varujan'],
        'منفردزاده'=>['monfaredzadeh'],'رامش'=>['ramesh'],'سیما'=>['sima'],'بینا'=>['bina'],
        'پریسا'=>['parisa'],'هنگامه'=>['hengameh'],'اخشابی'=>['akhshabi'],'پویا'=>['pouya'],
        'امید'=>['omid'],'منصور'=>['mansour','mansoor'],'شهرام'=>['shahram'],'شبپره'=>['shabpareh'],
        'آرش'=>['arash'],'کامران'=>['kamran'],'هومن'=>['hooman'],'ساسی'=>['sasy','sasi'],
        'مانکن'=>['manken'],'تهی'=>['tohi'],'حسین'=>['hossein'],'رضا'=>['reza'],
        // Genre / instrument / descriptor words
        'پیانو'=>['piano'],'گیتار'=>['guitar'],'ویولن'=>['violin'],'سنتور'=>['santur','santoor'],
        'تار'=>['tar'],'سه'=>['se'],'نی'=>['ney','nay'],'دف'=>['daf'],'کمانچه'=>['kamancheh','kamanche'],
        'باران'=>['rain'],'سنتی'=>['traditional'],'پاپ'=>['pop'],'کلاسیک'=>['classical','classic'],
        'جاز'=>['jazz'],'راک'=>['rock'],'رپ'=>['rap','hiphop'],'ایرانی'=>['iranian','persian'],
        'فارسی'=>['persian','farsi'],'موسیقی'=>['music'],'بی'=>['bi'],'کلام'=>['kalam'],
        'بیکلام'=>['instrumental'],'رمانتیک'=>['romantic'],'عاشقانه'=>['romantic','love'],
        'آرام'=>['calm','relaxing','peaceful'],'ملایم'=>['gentle','soft','mellow'],
        'لایت'=>['light','lite'],'آرامش'=>['relaxing','calm','peaceful'],'بخش'=>['bakhsh'],
        'شاد'=>['happy','joyful'],'غمگین'=>['sad'],'خواب'=>['sleep'],'مدیتیشن'=>['meditation'],
        'قدیمی'=>['old','oldies','nostalgic'],'جدید'=>['new'],'خاطره'=>['nostalgic','memories'],
        'انگیز'=>['angiz'],'محلی'=>['folk','local'],'اصیل'=>['traditional','authentic'],
    ];
}
function music_query_groups(string $q): array {
    // Alias keys and word lists are compared in normalized form (آ→ا, ي→ی, ...).
    $aliases=[];
    foreach(music_alias_map() as $fa=>$latins) $aliases[media_norm($fa)]=array_values(array_unique(array_merge($aliases[media_norm($fa)]??[],$latins)));
    $stop=['و','با','برای','از','در','به','را','که','این','آن','آهنگ','ترانه','موزیک','خواننده','پخش','کن','بذار','بگذار','لطفا','لطفاً','the','a','an','of','and','feat','ft','featuring','song','music','track','play'];
    // Hard descriptors may match tags/genre; soft mood words only rank.
    $hardFa=['پیانو','گیتار','ویولن','سنتور','تار','نی','دف','کمانچه','باران','سنتی','پاپ','کلاسیک','جاز','راک','رپ','ایرانی','فارسی','بیکلام','محلی','اصیل'];
    $hardEn=['piano','guitar','violin','santur','santoor','tar','ney','daf','kamancheh','rain','traditional','pop','classical','classic','jazz','rock','rap','hiphop','iranian','persian','farsi','instrumental','folk'];
    $softFa=['آرام','ملایم','لایت','آرامش','رمانتیک','عاشقانه','شاد','غمگین','خواب','مدیتیشن','قدیمی','جدید','خاطره','موسیقی','بخش','انگیز','بی','کلام','سه'];
    $softEn=['calm','relaxing','peaceful','gentle','soft','mellow','light','lite','romantic','love','happy','sad','sleep','meditation','oldies','nostalgic','new'];
    $stop=array_map('media_norm',$stop);
    $hardFa=array_map('media_norm',$hardFa);
    $softFa=array_map('media_norm',$softFa);
    $groups=[];
    foreach(media_words($q) as $word){
        if(in_array($word,$stop,true)) continue;
        $variants=array_values(array_unique(array_merge([$word],$aliases[$word]??[])));
        // Latin query word that is a known alias also matches its Persian form.
        foreach($aliases as $fa=>$latins) if(in_array($word,$latins,true)) $variants[]=$fa;
        $variants=array_values(array_unique(array_map('media_norm',$variants)));
        $kind='core';
        if(in_array($word,$hardFa,true)||in_array($word,$hardEn,true)) $kind='hard';
        elseif(in_array($word,$softFa,true)||in_array($word,$softEn,true)) $kind='soft';
        $groups[]=['word'=>$word,'variants'=>$variants,'kind'=>$kind];
    }
    return $groups;
}
function music_word_matches(string $variant,array $hayWords): bool {
    foreach($hayWords as $hay){
        if($hay===$variant) return true;
        // Containment only for longer words (shajarian in a compound name).
        if(mb_strlen($variant)>=5&&str_contains($hay,$variant)) return true;
        if(mb_strlen($hay)>=5&&str_contains($variant,$hay)&&mb_strlen($hay)>=mb_strlen($variant)-2) return true;
        // Strong Latin spelling similarity (typos / transliteration variants).
        if(preg_match('/^[a-z0-9]+$/',$variant)&&preg_match('/^[a-z0-9]+$/',$hay)){
            $len=max(strlen($variant),strlen($hay));
            if($len>=5&&abs(strlen($variant)-strlen($hay))<=2){
                $dist=levenshtein($variant,$hay);
                if(($len>=8&&$dist<=2)||($len<8&&$dist<=1)) return true;
            }
        }
    }
    return false;
}
function music_group_matches(array $group,array $hayWords): bool {
    foreach($group['variants'] as $variant)
        if($variant!==''&&music_word_matches($variant,$hayWords)) return true;
    return false;
}
function music_tracks(string $q): array {
    $groups=music_query_groups($q);
    if(!$groups) return [];
    $core=array_values(array_filter($groups,fn($g)=>$g['kind']==='core'));
    $hard=array_values(array_filter($groups,fn($g)=>$g['kind']==='hard'));
    $soft=array_values(array_filter($groups,fn($g)=>$g['kind']==='soft'));
    // Search both the original wording and the Latin-alias wording.
    $latinWords=[];
    foreach($groups as $g){
        $latin=null;
        foreach($g['variants'] as $v) if(preg_match('/^[a-z0-9 ]+$/',$v)){$latin=$v;break;}
        $latinWords[]=$latin??$g['word'];
    }
    $searches=[trim($q),implode(' ',$latinWords)];
    if($core&&($hard||$soft)){
        // Descriptor words can make source search miss the singer entirely;
        // also search the core singer/song words on their own.
        $searches[]=implode(' ',array_map(fn($g)=>$g['word'],$core));
        $coreLatin=[];
        foreach($core as $g){
            $latin=null;
            foreach($g['variants'] as $v) if(preg_match('/^[a-z0-9 ]+$/',$v)){$latin=$v;break;}
            $coreLatin[]=$latin??$g['word'];
        }
        $searches[]=implode(' ',$coreLatin);
    }
    $searches=array_values(array_unique(array_filter($searches)));
    $candidates=[];
    foreach($searches as $search){
        $r=http_fetch('https://discoveryprovider.audius.co/v1/tracks/search?query='.urlencode($search).'&app_name=Refigho','GET',null,[],8);
        if($r&&$r['status']===200){
            foreach((json_decode($r['body'],true)['data']??[]) as $t){
                if(empty($t['id']))continue;
                $candidates[]=['id'=>'audius-'.$t['id'],'title'=>(string)($t['title']??''),'artist'=>(string)($t['user']['name']??''),
                    'streamUrl'=>'https://discoveryprovider.audius.co/v1/tracks/'.$t['id'].'/stream?app_name=Refigho',
                    'isLiveStream'=>false,'source'=>'audius','tags'=>(string)($t['genre']??'')];
            }
        }
        $r=http_fetch('https://archive.org/advancedsearch.php?q='.urlencode($search.' AND mediatype:audio').'&fl[]=identifier&fl[]=title&fl[]=creator&fl[]=subject&rows=15&output=json','GET',null,[],8);
        if($r&&$r['status']===200){
            foreach((json_decode($r['body'],true)['response']['docs']??[]) as $doc){
                if(empty($doc['identifier']))continue;
                $subject=is_array($doc['subject']??null)?implode(' ',$doc['subject']):(string)($doc['subject']??'');
                $candidates[]=['id'=>'archive-'.$doc['identifier'],'title'=>(string)($doc['title']??$doc['identifier']),
                    'artist'=>is_array($doc['creator']??null)?implode('، ',$doc['creator']):(string)($doc['creator']??''),
                    'streamUrl'=>'https://archive.org/download/'.$doc['identifier'].'/'.$doc['identifier'].'_vbr.mp3',
                    'isLiveStream'=>false,'source'=>'archive','tags'=>$subject];
            }
        }
    }
    $scored=[];$seen=[];
    foreach($candidates as $track){
        $stream=trim((string)($track['streamUrl']??''));
        if(!preg_match('#^https?://#i',$stream)) continue; // playable only
        $dedupe=media_norm($track['title'].' '.$track['artist']);
        if($dedupe===''||isset($seen[$dedupe])) continue;
        $titleWords=media_words($track['title']);
        $artistWords=media_words($track['artist']);
        $nameWords=array_values(array_unique(array_merge($titleWords,$artistWords)));
        $tagWords=media_words((string)($track['tags']??''));
        $nameHay=' '.implode(' ',$nameWords).' ';
        foreach(['podcast','پادکست','episode','interview','مصاحبه','گفتگو'] as $bad)
            if(str_contains($nameHay,' '.media_norm($bad).' ')) continue 2;
        $score=0;$ok=true;
        foreach($core as $g){
            if(!music_group_matches($g,$nameWords)){$ok=false;break;}
            $score+=music_group_matches($g,$artistWords)?30:20;
        }
        if(!$ok) continue;
        foreach($hard as $g){
            if(music_group_matches($g,$nameWords)) $score+=15;
            elseif(music_group_matches($g,$tagWords)) $score+=10;
            // With a matched singer/song (core) token, genre words only rank;
            // without one, they are the relevance proof and must match.
            elseif(!$core){$ok=false;break;}
        }
        if(!$ok) continue;
        $softHits=0;
        foreach($soft as $g)
            if(music_group_matches($g,$nameWords)||music_group_matches($g,$tagWords)){$softHits++;$score+=5;}
        // A query made only of mood words must still prove relevance.
        if(!$core&&!$hard&&$softHits===0) continue;
        $seen[$dedupe]=1;
        unset($track['externalUrl']);
        $scored[]=['score'=>$score,'track'=>$track];
    }
    usort($scored,fn($a,$b)=>$b['score']<=>$a['score']);
    return array_slice(array_map(fn($x)=>$x['track'],$scored),0,30);
}
function podcast_search(string $q): array {
    $r=http_fetch('https://itunes.apple.com/search?term='.urlencode($q).'&entity=podcast&limit=10&country=US','GET',null,[],9);
    if(!$r||$r['status']!==200)return [];
    $out=[];
    foreach(array_slice(json_decode($r['body'],true)['results']??[],0,10) as $e){
        if(empty($e['collectionId']))continue;
        $lr=http_fetch('https://itunes.apple.com/lookup?id='.(int)$e['collectionId'].'&entity=podcastEpisode&limit=25','GET',null,[],9);
        $episodes=[];
        if($lr&&$lr['status']===200){
            foreach(array_slice(json_decode($lr['body'],true)['results']??[],1) as $ep){
                if(empty($ep['episodeUrl']))continue;
                $episodes[]=['title'=>(string)($ep['trackName']??'قسمت بدون عنوان'),'audioUrl'=>(string)$ep['episodeUrl'],
                    'publishedAt'=>$ep['releaseDate']??null,'description'=>(string)($ep['shortDescription']??$ep['description']??''),
                    'duration'=>isset($ep['trackTimeMillis'])?(string)round($ep['trackTimeMillis']/1000):null];
            }
        }
        if(!$episodes)continue;
        $out[]=['id'=>'itunes-'.$e['collectionId'],'title'=>(string)($e['collectionName']??'پادکست بدون عنوان'),
            'author'=>(string)($e['artistName']??''),'artworkUrl'=>(string)($e['artworkUrl600']??$e['artworkUrl100']??''),
            'feedUrl'=>(string)($e['feedUrl']??''),'externalUrl'=>(string)($e['collectionViewUrl']??''),
            'category'=>(string)($e['primaryGenreName']??''),'totalEpisodes'=>count($episodes),'episodes'=>$episodes];
    }
    return $out;
}
function gemini_tts_pcm(string $text,string $voice,string $style): ?string {
    $key=gemini_key(); if(!$key)return null;
    $models=array_filter([envv('GEMINI_TTS_MODEL'),'gemini-2.5-flash-preview-tts']);
    foreach(array_slice(array_unique($models),0,max(1,$maxModels)) as $model){
        $payload=['contents'=>[['parts'=>[['text'=>($style?$style."\n":'').$text]]]],
            'generationConfig'=>['responseModalities'=>['AUDIO'],
                'speechConfig'=>['voiceConfig'=>['prebuiltVoiceConfig'=>['voiceName'=>$voice?:'Kore']]]]];
        $r=http_fetch('https://generativelanguage.googleapis.com/v1beta/models/'.urlencode($model).':generateContent?key='.urlencode($key),
            'POST',json_encode($payload,JSON_UNESCAPED_UNICODE),['Content-Type: application/json'],25);
        if(!$r||$r['status']!==200)continue;
        $d=json_decode($r['body'],true);
        foreach(($d['candidates'][0]['content']['parts']??[]) as $part){
            if(!empty($part['inlineData']['data']))return (string)$part['inlineData']['data'];
        }
    }
    return null;
}
function wav_from_pcm(string $pcm,int $rate=24000): string {
    $len=strlen($pcm);
    return 'RIFF'.pack('V',36+$len).'WAVEfmt '.pack('VvvVVvv',16,1,1,$rate,$rate*2,2,16).'data'.pack('V',$len).$pcm;
}
function public_api(string $path,string $method): void {
    if(!str_starts_with($path,'/api/'))return;
    $in=in_array($method,['POST','PUT'],true)?body_json():[];
    // --- health ---
    if($path==='/api/health'&&$method==='GET')json_out(['ok'=>true,'aiReady'=>gemini_key()!==null||openai_key()!==null,'version'=>API_VERSION]);
    if($path==='/api/health/db'&&$method==='GET'){$r=db_health_report();json_out($r,$r['ok']?200:503);}
    // --- wallet ---
    if($path==='/api/wallet/bootstrap'&&$method==='POST'){
        $uid=caller_uid($in); json_out(wallet_response($uid,wallet_ensure($uid)));
    }
    if($path==='/api/wallet/spend'&&$method==='POST'){
        $uid=caller_uid($in); $feature=(string)($in['feature']??''); $costs=coin_costs();
        if(!isset($costs[$feature]))json_out(['error'=>'قابلیت درخواستی نامعتبر است.'],400);
        [$cost,$label]=$costs[$feature];
        $idem=(string)($in['idempotencyKey']??'');
        $sourceId='spend:'.(preg_match('/^[a-zA-Z0-9_-]{8,128}$/',$idem)?$idem:bin2hex(random_bytes(16)));
        $pdo=db(); wallet_ensure($uid); $pdo->beginTransaction();
        try{
            $q=$pdo->prepare("SELECT balance_after FROM refigho_wallet_ledger WHERE source_type='feature_spend' AND source_id=?");
            $q->execute([$sourceId]);
            if($q->fetch()){ $pdo->commit(); $row=wallet_row($uid);
                json_out(wallet_response($uid,$row)+['spendReceiptToken'=>hmac_token(['rid'=>bin2hex(random_bytes(16)),'uid'=>$uid,'feature'=>$feature,'exp'=>(int)(microtime(true)*1000)+300000])]); }
            $row=wallet_row($uid);
            if((int)$row['coins']<$cost){$pdo->rollBack();json_out(['error'=>'موجودی سکه برای «'.$label.'» کافی نیست.','requiredCoins'=>$cost]+wallet_response($uid,$row),402);}
            $new=(int)$row['coins']-$cost;
            $pdo->prepare("UPDATE refigho_wallets SET coins=?,nonce=?,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE uid=?")
                ->execute([$new,bin2hex(random_bytes(12)),$uid]);
            $pdo->prepare("INSERT INTO refigho_wallet_ledger(uid,source_type,source_id,delta_coins,balance_after,metadata,created_at) VALUES(?,'feature_spend',?,?,?,?,CURRENT_TIMESTAMP)")
                ->execute([$uid,$sourceId,-$cost,$new,json_encode(['feature'=>$feature])]);
            $pdo->commit();
        }catch(Throwable $e){if($pdo->inTransaction())$pdo->rollBack();throw $e;}
        json_out(wallet_response($uid,wallet_row($uid))+['spendReceiptToken'=>hmac_token(['rid'=>bin2hex(random_bytes(16)),'uid'=>$uid,'feature'=>$feature,'exp'=>(int)(microtime(true)*1000)+300000])]);
    }
    // --- rewarded ads ---
    if($path==='/api/ads/session/start'&&$method==='POST'){
        $uid=caller_uid($in); $adId=(string)($in['adId']??'');
        if(!preg_match('/^[a-zA-Z0-9_-]{1,128}$/',$adId))json_out(['error'=>'شناسه آگهی نامعتبر است.'],400);
        $row=wallet_ensure($uid); $quota=ad_quota($row);
        if($quota['remainingMs']>0)json_out(['code'=>'AD_QUOTA_COOLDOWN','error'=>'سهمیه یا فاصله مجاز تبلیغ تکمیل است؛ حداکثر ۵ تبلیغ در ۲۴ ساعت و حداقل ۳ ساعت فاصله بین دریافت پاداش‌ها.','adQuota'=>$quota]+wallet_response($uid,$row),429);
        $reward=30;$duration=10;$mediaType='image';$mediaUrl='';
        if($adId!=='house-tapnfc'){
            $q=db()->prepare("SELECT * FROM sponsor_ads WHERE id=? AND active=1 AND (expiresAt=0 OR expiresAt>=CAST(strftime('%s','now') AS INTEGER)*1000)");
            $q->execute([$adId]); $ad=$q->fetch();
            if(!$ad)json_out(['error'=>'این آگهی فعال نیست یا یافت نشد.'],404);
            $reward=max(1,min(500,(int)$ad['rewardCoins'])); $duration=max(10,min(20,(int)$ad['durationSeconds']));
            $mediaType=($ad['mediaType']??'image')==='video'?'video':'image'; $mediaUrl=(string)($ad['mediaUrl']??'');
            if($mediaType==='image')$duration=10;
        }
        $sid=bin2hex(random_bytes(16));
        $sid=substr($sid,0,8).'-'.substr($sid,8,4).'-'.substr($sid,12,4).'-'.substr($sid,16,4).'-'.substr($sid,20,12);
        $now=(int)(microtime(true)*1000); $exp=$now+900000;
        $token=hmac_token(['sid'=>$sid,'uid'=>$uid,'adId'=>$adId,'exp'=>$exp]);
        db()->prepare("INSERT INTO sponsor_reward_sessions(id,uid,ad_id,media_type,reward_coins,required_seconds,token_hash,status,started_at,min_complete_at,expires_at,last_progress_seconds,last_heartbeat_at,created_at) VALUES(?,?,?,?,?,?,?,'started',CURRENT_TIMESTAMP,datetime('now',?||' seconds'),datetime('now','+900 seconds'),0,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)")
            ->execute([$sid,$uid,$adId,$mediaType,$reward,$duration,hash('sha256',$token),'+'.$duration]);
        json_out(['sessionToken'=>$token,'rewardCoins'=>$reward,'durationSeconds'=>$duration,'adQuota'=>$quota,'mediaType'=>$mediaType,'mediaUrl'=>$mediaUrl]);
    }
    if($path==='/api/ads/session/progress'&&$method==='POST'){
        $uid=caller_uid($in); $p=hmac_token_verify($in['sessionToken']??null);
        if(!$p||($p['uid']??'')!==$uid||(int)($p['exp']??0)<(int)(microtime(true)*1000))json_out(['error'=>'توکن نشست تبلیغ معتبر نیست.'],403);
        $elapsed=$in['elapsedSeconds']??null;
        if(!is_int($elapsed)&&!(is_numeric($elapsed)&&(int)$elapsed==$elapsed))json_out(['error'=>'میزان پیشرفت ویدئو معتبر نیست.'],400);
        $elapsed=(int)$elapsed; if($elapsed<0||$elapsed>20)json_out(['error'=>'میزان پیشرفت ویدئو معتبر نیست.'],400);
        $q=db()->prepare("SELECT * FROM sponsor_reward_sessions WHERE id=?"); $q->execute([$p['sid']]); $s=$q->fetch();
        if(!$s||$s['uid']!==$uid||!hash_equals($s['token_hash'],hash('sha256',(string)$in['sessionToken']))||$s['status']!=='started'||strtotime($s['expires_at'])<time())
            json_out(['error'=>'نشست ویدئو معتبر یا فعال نیست.'],409);
        if($elapsed<(int)$s['last_progress_seconds'])json_out(['error'=>'پیشرفت ویدئو نمی‌تواند به عقب برگردد.'],409);
        if($elapsed>max(0,time()-strtotime($s['started_at']))+2||$elapsed>(int)$s['required_seconds'])
            json_out(['error'=>'پیشرفت اعلام‌شده از زمان واقعی نشست جلوتر است.'],422);
        db()->prepare("UPDATE sponsor_reward_sessions SET last_progress_seconds=?,last_heartbeat_at=CURRENT_TIMESTAMP WHERE id=?")->execute([$elapsed,$p['sid']]);
        json_out(['ok'=>true,'acceptedSeconds'=>$elapsed]);
    }
    if($path==='/api/ads/session/claim'&&$method==='POST'){
        $uid=caller_uid($in); $p=hmac_token_verify($in['sessionToken']??null);
        if(!$p||($p['uid']??'')!==$uid)json_out(['error'=>'توکن تاییدیه تبلیغ نامعتبر است.'],403);
        $pdo=db(); wallet_ensure($uid); $pdo->beginTransaction();
        try{
            $q=$pdo->prepare("SELECT * FROM sponsor_reward_sessions WHERE id=?"); $q->execute([$p['sid']]); $s=$q->fetch();
            if(!$s||$s['uid']!==$uid||!hash_equals($s['token_hash'],hash('sha256',(string)$in['sessionToken']))){
                $pdo->rollBack();json_out(['error'=>'نشست پاداش معتبر نیست.'],403);}
            if($s['status']==='completed'){
                $q=$pdo->prepare("SELECT coins FROM sponsor_reward_completions WHERE session_id=?");$q->execute([$p['sid']]);
                $earned=(int)$q->fetchColumn(); $pdo->commit();
                json_out(wallet_response($uid,wallet_row($uid))+['earnedCoins'=>$earned]);}
            if($s['status']!=='started'||strtotime($s['expires_at'])<time()||strtotime($s['min_complete_at'])>time()){
                $pdo->rollBack();json_out(['error'=>'زمان مشاهده تبلیغ هنوز کامل نشده یا نشست منقضی شده است.'],425);}
            if($s['media_type']==='video'&&(int)$s['last_progress_seconds']<(int)$s['required_seconds']){
                $pdo->rollBack();json_out(['error'=>'ویدئو هنوز به انتها نرسیده است.'],425);}
            $row=wallet_row($uid); $quota=ad_quota($row);
            if($quota['remainingMs']>0){$pdo->rollBack();json_out(['code'=>'AD_QUOTA_COOLDOWN','error'=>'سهمیه پاداش تکمیل است؛ حداکثر ۵ تبلیغ در ۲۴ ساعت و حداقل ۳ ساعت فاصله لازم است.','adQuota'=>$quota]+wallet_response($uid,$row),429);}
            $reward=(int)$s['reward_coins']; $new=min(1000000,(int)$row['coins']+$reward); $delta=$new-(int)$row['coins'];
            $nowMs=(int)(microtime(true)*1000);
            $claims=json_decode($row['recent_ad_claims'],true); if(!is_array($claims))$claims=[];
            $claims=array_values(array_filter(array_map('intval',$claims),fn($t)=>$t>$nowMs-86400000)); $claims[]=$nowMs;
            $pdo->prepare("INSERT INTO sponsor_reward_completions(uid,session_id,ad_id,media_type,coins,completed_at) VALUES(?,?,?,?,?,CURRENT_TIMESTAMP)")
                ->execute([$uid,$p['sid'],$s['ad_id'],$s['media_type'],$reward]);
            $pdo->prepare("INSERT INTO reward_coin_ledger(uid,source_type,source_id,coins,created_at) VALUES(?,'rewarded_ad',?,?,CURRENT_TIMESTAMP)")
                ->execute([$uid,$p['sid'],$reward]);
            if($delta>0)$pdo->prepare("INSERT INTO refigho_wallet_ledger(uid,source_type,source_id,delta_coins,balance_after,metadata,created_at) VALUES(?,'rewarded_ad',?,?,?,?,CURRENT_TIMESTAMP)")
                ->execute([$uid,$p['sid'],$delta,$new,json_encode(['adId'=>$s['ad_id']])]);
            $pdo->prepare("UPDATE refigho_wallets SET coins=?,ads_watched=ads_watched+1,last_rewarded_at=CURRENT_TIMESTAMP,recent_ad_claims=?,nonce=?,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE uid=?")
                ->execute([$new,json_encode($claims),bin2hex(random_bytes(12)),$uid]);
            $pdo->prepare("UPDATE sponsor_reward_sessions SET status='completed',completed_at=CURRENT_TIMESTAMP WHERE id=?")->execute([$p['sid']]);
            $pdo->commit();
        }catch(Throwable $e){if($pdo->inTransaction())$pdo->rollBack();throw $e;}
        json_out(wallet_response($uid,wallet_row($uid))+['earnedCoins'=>$delta??0]);
    }
    // --- prize wheel ---
    if($path==='/api/rewards/wheel/status'&&$method==='GET'){
        $uid=caller_uid(); wallet_ensure($uid);
        $config=db()->query("SELECT prizes_json,enabled FROM prize_wheel_config WHERE config_id=1")->fetch();
        $q=db()->prepare("SELECT spun_at FROM prize_wheel_spins WHERE uid=? ORDER BY spun_at DESC LIMIT 1");$q->execute([$uid]);
        $last=$q->fetchColumn(); $next=$last?(strtotime((string)$last)+86400)*1000:0;
        $enabled=$config?(bool)$config['enabled']:false;
        json_out(['enabled'=>$enabled,'prizes'=>$config?(json_decode($config['prizes_json'],true)?:[]):[],
            'nextAvailableAt'=>$next,'canSpin'=>$enabled&&(!$next||$next<=(int)(microtime(true)*1000))]);
    }
    if($path==='/api/rewards/wheel/spin'&&$method==='POST'){
        $uid=caller_uid($in); $requestKey=(string)($in['requestKey']??'');
        if(!preg_match('/^[a-f0-9-]{32,36}$/i',$requestKey))json_out(['error'=>'شناسه درخواست گردونه معتبر نیست.'],400);
        $pdo=db(); wallet_ensure($uid); $pdo->beginTransaction();
        try{
            $q=$pdo->prepare("SELECT uid,prize_coins FROM prize_wheel_spins WHERE request_key=?");$q->execute([$requestKey]);$ex=$q->fetch();
            if($ex){ if(!hash_equals((string)$ex['uid'],$uid)){$pdo->rollBack();json_out(['error'=>'این درخواست چرخش متعلق به دستگاه دیگری است.'],409);}
                $pdo->commit(); json_out(wallet_response($uid,wallet_row($uid))+['prizeCoins'=>(int)$ex['prize_coins'],'alreadySpun'=>true]); }
            $q=$pdo->prepare("SELECT id FROM prize_wheel_spins WHERE uid=? AND spun_at>=datetime('now','-24 hours') LIMIT 1");$q->execute([$uid]);
            if($q->fetch()){$pdo->rollBack();json_out(['error'=>'شما در ۲۴ ساعت گذشته گردونه را چرخانده‌اید.'],429);}
            $config=$pdo->query("SELECT prizes_json,enabled FROM prize_wheel_config WHERE config_id=1")->fetch();
            if(!$config||!(bool)$config['enabled']){$pdo->rollBack();json_out(['error'=>'گردونه شانس فعلاً غیرفعال است.'],503);}
            $prizes=json_decode($config['prizes_json'],true);
            $sum=array_sum(array_map(fn($v)=>(int)($v['probability']??0),$prizes?:[]));
            if(!is_array($prizes)||$sum!==100){$pdo->rollBack();json_out(['error'=>'تنظیمات جوایز گردونه معتبر نیست.'],500);}
            $roll=random_int(1,100);$cursor=0;$prize=0;
            foreach($prizes as $item){$cursor+=(int)$item['probability'];if($roll<=$cursor){$prize=(int)$item['coins'];break;}}
            $row=wallet_row($uid); $new=min(1000000,(int)$row['coins']+$prize); $delta=$new-(int)$row['coins'];
            $pdo->prepare("INSERT INTO prize_wheel_spins(uid,request_key,prize_coins,spun_at) VALUES(?,?,?,CURRENT_TIMESTAMP)")->execute([$uid,$requestKey,$prize]);
            $pdo->prepare("INSERT INTO reward_coin_ledger(uid,source_type,source_id,coins,created_at) VALUES(?,'prize_wheel',?,?,CURRENT_TIMESTAMP)")->execute([$uid,$requestKey,$prize]);
            if($delta>0)$pdo->prepare("INSERT INTO refigho_wallet_ledger(uid,source_type,source_id,delta_coins,balance_after,metadata,created_at) VALUES(?,'prize_wheel',?,?,?,?,CURRENT_TIMESTAMP)")
                ->execute([$uid,$requestKey,$delta,$new,json_encode(['requestKey'=>$requestKey])]);
            $pdo->prepare("UPDATE refigho_wallets SET coins=?,nonce=?,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE uid=?")
                ->execute([$new,bin2hex(random_bytes(12)),$uid]);
            $pdo->commit();
        }catch(Throwable $e){if($pdo->inTransaction())$pdo->rollBack();throw $e;}
        json_out(wallet_response($uid,wallet_row($uid))+['prizeCoins'=>$prize,'alreadySpun'=>false]);
    }
    // --- social missions ---
    if($path==='/api/social-missions/start'&&$method==='POST'){
        $uid=caller_uid($in); $missionId=(string)($in['missionId']??'');
        if(!in_array($missionId,['instagram_tapnfc','bale_tapnfc'],true))json_out(['error'=>'ماموریت درخواستی معتبر نیست.'],400);
        $row=wallet_ensure($uid);
        $claimed=json_decode($row['claimed_social_missions'],true)?:[];
        if(in_array($missionId,$claimed,true))json_out(['code'=>'SOCIAL_ALREADY_CLAIMED','error'=>'پاداش این ماموریت قبلاً برای شما ثبت شده است (هر کاربر یک‌بار).']+wallet_response($uid,$row),409);
        $q=db()->prepare("SELECT reward_coins FROM social_sponsor_missions WHERE mission_id=? AND active=1");$q->execute([$missionId]);$mission=$q->fetch();
        if(!$mission)json_out(['error'=>'ماموریت فعالی پیدا نشد.'],404);
        $sid=bin2hex(random_bytes(16)); $sid=substr($sid,0,8).'-'.substr($sid,8,4).'-'.substr($sid,12,4).'-'.substr($sid,16,4).'-'.substr($sid,20,12);
        $token=hmac_token(['sid'=>$sid,'uid'=>$uid,'missionId'=>$missionId,'exp'=>(int)(microtime(true)*1000)+1200000]);
        $hash=hash('sha256',$token);
        $q=db()->prepare("SELECT id,status FROM social_sponsor_claims WHERE uid=? AND mission_id=?");$q->execute([$uid,$missionId]);$claim=$q->fetch();
        if($claim&&$claim['status']==='claimed')json_out(['error'=>'پاداش این ماموریت قبلاً دریافت شده است.'],409);
        if($claim)db()->prepare("UPDATE social_sponsor_claims SET attempt_token_hash=?,opened_at=CURRENT_TIMESTAMP,returned_at=NULL,status='opened' WHERE id=?")->execute([$hash,$claim['id']]);
        else db()->prepare("INSERT INTO social_sponsor_claims(uid,mission_id,attempt_token_hash,opened_at,status) VALUES(?,?,?,CURRENT_TIMESTAMP,'opened')")->execute([$uid,$missionId,$hash]);
        json_out(['missionToken'=>$token,'missionId'=>$missionId,'rewardCoins'=>(int)$mission['reward_coins'],'minAwaySeconds'=>0]);
    }
    if($path==='/api/social-missions/claim'&&$method==='POST'){
        $uid=caller_uid($in); $p=hmac_token_verify($in['missionToken']??null);
        if(!$p||($p['uid']??'')!==$uid||empty($p['missionId']))json_out(['error'=>'توکن ماموریت معتبر نیست؛ لطفاً ابتدا دکمه ورود به صفحه/کانال را بزنید.'],403);
        $missionId=(string)$p['missionId']; $hash=hash('sha256',(string)$in['missionToken']);
        $pdo=db(); wallet_ensure($uid); $pdo->beginTransaction();
        try{
            $q=$pdo->prepare("SELECT * FROM social_sponsor_claims WHERE uid=? AND mission_id=?");$q->execute([$uid,$missionId]);$claim=$q->fetch();
            if(!$claim||!hash_equals($claim['attempt_token_hash'],$hash)){$pdo->rollBack();json_out(['error'=>'نشست ماموریت معتبر نیست.'],404);}
            if($claim['status']==='claimed'){$pdo->commit();json_out(wallet_response($uid,wallet_row($uid))+['earnedCoins'=>0,'missionId'=>$missionId]);}
            $q=$pdo->prepare("SELECT reward_coins FROM social_sponsor_missions WHERE mission_id=? AND active=1");$q->execute([$missionId]);$mission=$q->fetch();
            if(!$mission){$pdo->rollBack();json_out(['error'=>'ماموریت غیرفعال شده است.'],409);}
            $row=wallet_row($uid); $reward=(int)$mission['reward_coins'];
            $new=min(1000000,(int)$row['coins']+$reward); $delta=$new-(int)$row['coins'];
            $social=json_decode($row['claimed_social_missions'],true)?:[];
            $social=array_values(array_unique(array_merge($social,[$missionId])));
            $sourceId='social:'.hash('sha256',$uid.':'.$missionId);
            $pdo->prepare("INSERT OR IGNORE INTO reward_coin_ledger(uid,source_type,source_id,coins,created_at) VALUES(?,'social_mission',?,?,CURRENT_TIMESTAMP)")->execute([$uid,$sourceId,$reward]);
            if($delta>0)$pdo->prepare("INSERT OR IGNORE INTO refigho_wallet_ledger(uid,source_type,source_id,delta_coins,balance_after,metadata,created_at) VALUES(?,'social_mission',?,?,?,?,CURRENT_TIMESTAMP)")
                ->execute([$uid,$sourceId,$delta,$new,json_encode(['missionId'=>$missionId])]);
            $pdo->prepare("UPDATE refigho_wallets SET coins=?,claimed_social_missions=?,nonce=?,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE uid=?")
                ->execute([$new,json_encode($social),bin2hex(random_bytes(12)),$uid]);
            $pdo->prepare("UPDATE social_sponsor_claims SET status='claimed',returned_at=CURRENT_TIMESTAMP,claimed_at=CURRENT_TIMESTAMP WHERE id=?")->execute([$claim['id']]);
            $pdo->commit();
        }catch(Throwable $e){if($pdo->inTransaction())$pdo->rollBack();throw $e;}
        json_out(wallet_response($uid,wallet_row($uid))+['earnedCoins'=>$delta??0,'missionId'=>$missionId]);
    }
    // --- Myket ---
    if($path==='/api/myket/campaigns'&&$method==='GET'){
        $c=campaigns_catalog(); json_out(['available'=>count($c)>0,'campaigns'=>$c]);
    }
    if($path==='/api/myket/catalog'&&$method==='GET'){
        $p=coin_packs(); json_out(['available'=>count($p)>0,'packs'=>$p]);
    }
    if(($path==='/api/myket/intent'||$path==='/api/myket/verify')&&$method==='POST'){
        $uid=caller_uid($in);
        if(!envv('MYKET_IAB_PUBLIC_KEY'))json_out(['error'=>'کلید عمومی مایکت روی سرور تنظیم نشده است؛ پرداخت شروع نشد.'],503);
        api_secret();
        if($path==='/api/myket/intent'){
            $sku=(string)($in['sku']??''); $type=($in['purchaseType']??'')==='campaign'?'campaign':'coins';
            $pack=null;$campaign=null;
            foreach(coin_packs() as $x)if($x['sku']===$sku)$pack=$x;
            foreach(campaigns_catalog() as $x)if($x['sku']===$sku)$campaign=$x;
            if(($type==='coins'&&!$pack)||($type==='campaign'&&!$campaign))
                json_out(['error'=>'محصول انتخاب‌شده در کاتالوگ امن مایکت تعریف نشده است.'],400);
            $details=null;
            if($type==='campaign'){
                $d=is_array($in['orderDetails']??null)?$in['orderDetails']:[];
                $clean=fn($k,$max)=>mb_substr(trim((string)($d[$k]??'')),0,$max);
                $details=['brandName'=>$clean('brandName',80),'adTitle'=>$clean('adTitle',100),
                    'description'=>$clean('description',500),'targetUrl'=>$clean('targetUrl',500),
                    'imageUrl'=>$clean('imageUrl',800),'contactName'=>$clean('contactName',80),'contactPhone'=>$clean('contactPhone',30)];
                $https=fn($u)=>str_starts_with($u,'https://')&&filter_var($u,FILTER_VALIDATE_URL);
                if(mb_strlen($details['brandName'])<2||mb_strlen($details['adTitle'])<2||mb_strlen($details['description'])<10
                    ||!$https($details['targetUrl'])||($details['imageUrl']!==''&&!$https($details['imageUrl']))
                    ||mb_strlen($details['contactName'])<2||mb_strlen($details['contactPhone'])<7)
                    json_out(['error'=>'اطلاعات سفارش تبلیغاتی ناقص است؛ نام برند، عنوان، توضیحات، لینک و اطلاعات تماس معتبر لازم است.'],400);
            }
            wallet_ensure($uid);
            $now=(int)(microtime(true)*1000);
            $payload=['v'=>1,'purchaseType'=>$type,'uidHash'=>substr(b64url_enc(hash('sha256',$uid,true)),0,22),
                'sku'=>$sku,'nonce'=>b64url_enc(random_bytes(16)),'iat'=>$now,'exp'=>$now+7200000];
            if($details)$payload['orderDetails']=$details;
            json_out(['developerPayload'=>hmac_token($payload)]);
        }
        // verify
        $receipt=is_array($in['receipt']??null)?$in['receipt']:[];
        $sku=(string)($receipt['sku']??''); $original=(string)($receipt['originalJson']??''); $sig=(string)($receipt['signature']??'');
        if($sku===''||$original===''||$sig===''||strlen($original)>20000||strlen($sig)>4096)
            json_out(['error'=>'اطلاعات رسید خرید ناقص یا نامعتبر است.'],400);
        $pack=null;$campaign=null;
        foreach(coin_packs() as $x)if($x['sku']===$sku)$pack=$x;
        foreach(campaigns_catalog() as $x)if($x['sku']===$sku)$campaign=$x;
        if(!$pack&&!$campaign)json_out(['error'=>'شناسه محصول در کاتالوگ معتبر مایکت وجود ندارد.'],400);
        $purchase=json_decode($original,true);
        if(!is_array($purchase))json_out(['error'=>'ساختار رسید مایکت معتبر نیست.'],400);
        if(($purchase['productId']??$purchase['sku']??'')!==$sku||($purchase['packageName']??'')!=='com.refigho.app'||(int)($purchase['purchaseState']??-1)!==0)
            json_out(['error'=>'محصول، بسته برنامه یا وضعیت خرید با اطلاعات مورد انتظار مطابقت ندارد.'],400);
        // RSA-SHA1 signature is the root of trust for the receipt.
        $rawKey=trim((string)envv('MYKET_IAB_PUBLIC_KEY'));
        $pem=str_contains($rawKey,'BEGIN PUBLIC KEY')?$rawKey:"-----BEGIN PUBLIC KEY-----\n".chunk_split(preg_replace('/\s+/','',$rawKey),64,"\n")."-----END PUBLIC KEY-----\n";
        $pub=openssl_pkey_get_public($pem);
        $sigBin=base64_decode($sig,true);
        if(!$pub||$sigBin===false||openssl_verify($original,$sigBin,$pub,OPENSSL_ALGO_SHA1)!==1)
            json_out(['error'=>'امضای دیجیتال رسید مایکت معتبر نیست.'],403);
        $purchaseTime=(int)($purchase['purchaseTime']??0); $now=(int)(microtime(true)*1000);
        if($purchaseTime<=0||$purchaseTime>$now+120000)json_out(['error'=>'زمان خرید در رسید مایکت معتبر نیست.'],400);
        $devPayload=(string)($purchase['developerPayload']??'');
        if($devPayload!==''&&$devPayload!==(string)($receipt['developerPayload']??''))
            json_out(['error'=>'شناسه پیگیری خرید با رسید مایکت یکسان نیست.'],400);
        $intent=$devPayload!==''?hmac_token_verify($devPayload):null;
        $expectedType=$pack?'coins':'campaign';
        $uidHash=substr(b64url_enc(hash('sha256',$uid,true)),0,22);
        $valid=$intent&&($intent['v']??0)===1&&($intent['purchaseType']??'')===$expectedType
            &&hash_equals($uidHash,(string)($intent['uidHash']??''))&&($intent['sku']??'')===$sku
            &&$purchaseTime>=(int)($intent['iat']??0)-120000&&$purchaseTime<=(int)($intent['exp']??0)+120000
            &&$now-$purchaseTime<=30*86400000;
        if(!$valid)json_out(['error'=>'امضای درخواست خرید معتبر نیست یا مهلت بازیابی آن پایان یافته است.'],403);
        $token=(string)($purchase['token']??$purchase['purchaseToken']??'');
        if($token===''||strlen($token)>4096)json_out(['error'=>'توکن خرید مایکت معتبر نیست.'],400);
        $tokenHash=hash('sha256',$token);
        wallet_ensure($uid);
        if($pack){
            $pdo=db(); $pdo->beginTransaction();
            try{
                $q=$pdo->prepare("SELECT uid FROM myket_coin_purchases WHERE purchase_token_hash=?");$q->execute([$tokenHash]);$ex=$q->fetch();
                if($ex){ if(!hash_equals((string)$ex['uid'],$uid)){$pdo->rollBack();json_out(['error'=>'این رسید قبلاً به نصب دیگری متصل شده است.'],409);}
                    $pdo->commit(); json_out(['success'=>true,'purchaseType'=>'coins','credited'=>false,'alreadyCredited'=>true,'earnedCoins'=>0]+wallet_response($uid,wallet_row($uid))); }
                $row=wallet_row($uid); $new=min(1000000,(int)$row['coins']+$pack['coins']); $delta=$new-(int)$row['coins'];
                $id=bin2hex(random_bytes(16)); $id=substr($id,0,8).'-'.substr($id,8,4).'-'.substr($id,12,4).'-'.substr($id,16,4).'-'.substr($id,20,12);
                $pdo->prepare("INSERT INTO myket_coin_purchases(id,uid,sku,purchase_token_hash,myket_order_id,coins,purchase_time,receipt_sha256,credited_at,created_at) VALUES(?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)")
                    ->execute([$id,$uid,$sku,$tokenHash,(string)($purchase['orderId']??''),$pack['coins'],$purchaseTime,hash('sha256',$original)]);
                $pdo->prepare("UPDATE refigho_wallets SET coins=?,nonce=?,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE uid=?")
                    ->execute([$new,bin2hex(random_bytes(12)),$uid]);
                if($delta>0)$pdo->prepare("INSERT INTO refigho_wallet_ledger(uid,source_type,source_id,delta_coins,balance_after,metadata,created_at) VALUES(?,'myket_coin_purchase',?,?,?,?,CURRENT_TIMESTAMP)")
                    ->execute([$uid,$tokenHash,$delta,$new,json_encode(['sku'=>$sku])]);
                $pdo->commit();
            }catch(Throwable $e){if($pdo->inTransaction())$pdo->rollBack();throw $e;}
            json_out(['success'=>true,'purchaseType'=>'coins','credited'=>true,'alreadyCredited'=>false,'earnedCoins'=>$delta]+wallet_response($uid,wallet_row($uid)));
        }
        $details=$intent['orderDetails']??null;
        if(!is_array($details))json_out(['error'=>'اطلاعات سفارش در رسید امضاشده معتبر نیست.'],403);
        $orderId='sponsor_'.substr($tokenHash,0,20);
        $pdo=db(); $pdo->beginTransaction();
        try{
            $q=$pdo->prepare("SELECT id,uid FROM myket_campaign_orders WHERE purchase_token_hash=?");$q->execute([$tokenHash]);$ex=$q->fetch();
            if($ex){ if(!hash_equals((string)$ex['uid'],$uid)){$pdo->rollBack();json_out(['error'=>'این رسید قبلاً به نصب دیگری متصل شده است.'],409);}
                $pdo->commit(); json_out(['success'=>true,'purchaseType'=>'campaign','alreadySubmitted'=>true,
                    'order'=>['id'=>$ex['id'],'sku'=>$sku,'campaignId'=>$campaign['campaignId'],'title'=>$campaign['title'],'status'=>'awaiting_admin_review']]); }
            $pdo->prepare("INSERT INTO myket_campaign_orders(id,orderId,uid,sku,campaignId,title,priceLabel,durationDays,packageTier,brandName,adTitle,description,targetUrl,imageUrl,contactName,contactPhone,status,purchase_token_hash,receipt_sha256,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)")
                ->execute([$orderId,$orderId,$uid,$sku,$campaign['campaignId'],$campaign['title'],$campaign['priceLabel'],
                    $campaign['durationDays'],$campaign['packageTier'],$details['brandName'],$details['adTitle'],$details['description'],
                    $details['targetUrl'],$details['imageUrl'],$details['contactName'],$details['contactPhone'],
                    'awaiting_admin_review',$tokenHash,hash('sha256',$original),date('Y-m-d H:i:s')]);
            $pdo->commit();
        }catch(Throwable $e){if($pdo->inTransaction())$pdo->rollBack();throw $e;}
        json_out(['success'=>true,'purchaseType'=>'campaign','alreadySubmitted'=>false,
            'order'=>['id'=>$orderId,'sku'=>$sku,'campaignId'=>$campaign['campaignId'],'title'=>$campaign['title'],'status'=>'awaiting_admin_review']]);
    }
    // --- radio / weather / podcast / music ---
    if($path==='/api/radio-stations'&&$method==='POST'){
        rate_limit('radio:'.client_ip(),60,60);
        $r=radio_stations(trim((string)($in['query']??'')));
        json_out(['stations'=>$r['stations'],
            'notice'=>($r['notice']??'')!==''?$r['notice']:null]);
    }
    if($path==='/api/quick-weather'&&$method==='GET'){
        $city=mb_substr(trim((string)($_GET['city']??'')),0,40);
        if($city==='')json_out(['summary'=>''],400);
        $daysParam=trim((string)($_GET['days']??'0,1'));
        $days=array_map('intval',array_filter(explode(',',$daysParam),fn($d)=>$d!==''));
        $w=weather_forecast($city,$days?:[0,1]);
        if(!$w)json_out(['summary'=>''],502);
        json_out($w);
    }
    if($path==='/api/podcast-search'&&$method==='POST'){
        rate_limit('podcast:'.client_ip(),30,60);
        $q=mb_substr(trim((string)($in['query']??'')),0,120);
        if($q==='')json_out(['error'=>'نام یا موضوع پادکست را وارد کن.'],400);
        json_out(['query'=>$q,'coreQuery'=>$q,'podcasts'=>podcast_search($q)]);
    }
    if($path==='/api/audio-proxy'&&$method==='GET'){
        $target=(string)($_GET['url']??'');
        $parts=parse_url($target); $host=strtolower((string)($parts['host']??''));
        if(!in_array($parts['scheme']??'',['http','https'],true)||$host===''||$host==='localhost'
            ||filter_var($host,FILTER_VALIDATE_IP)&&(filter_var($host,FILTER_VALIDATE_IP,FILTER_FLAG_NO_PRIV_RANGE|FILTER_FLAG_NO_RES_RANGE)===false))
            json_out(['error'=>'نشانی صوتی نامعتبر است.'],400);
        $headers=[]; if(!empty($_SERVER['HTTP_RANGE']))$headers[]='Range: '.$_SERVER['HTTP_RANGE'];
        $isHls=str_ends_with(strtolower((string)($parts['path']??'')),'.m3u8');
        if(!$isHls&&function_exists('curl_init')){
            // Live radio never ends: stream chunks through immediately.
            // Buffering the whole body (old http_fetch path) meant playback
            // never started and the request died on timeout — silent radio.
            @set_time_limit(0); ignore_user_abort(false);
            while(ob_get_level()>0)ob_end_clean();
            $sent=false;$status=0;$contentLength=null;$contentRange=null;$contentType=null;
            $ch=curl_init($target);
            curl_setopt_array($ch,[CURLOPT_FOLLOWLOCATION=>true,CURLOPT_MAXREDIRS=>5,
                CURLOPT_CONNECTTIMEOUT=>6,CURLOPT_TIMEOUT=>0,
                CURLOPT_LOW_SPEED_LIMIT=>512,CURLOPT_LOW_SPEED_TIME=>20,
                CURLOPT_HTTPHEADER=>array_merge($headers,['User-Agent: Refigho/2.0','Icy-MetaData: 0']),
                // Archive.org/Audius answer 302 first: track each response in
                // the redirect chain and keep only the FINAL response headers.
                CURLOPT_HEADERFUNCTION=>function($ch,$line)use(&$status,&$contentLength,&$contentRange,&$contentType){
                    if(preg_match('#^HTTP/\S+\s+(\d{3})#',$line,$mm)){
                        $status=(int)$mm[1];
                        $contentLength=null;$contentRange=null;$contentType=null;
                        return strlen($line);
                    }
                    if(in_array($status,[200,206],true)){
                        if(stripos($line,'Content-Length:')===0)$contentLength=trim(substr($line,15));
                        if(stripos($line,'Content-Range:')===0)$contentRange=trim(substr($line,14));
                        if(stripos($line,'Content-Type:')===0)$contentType=trim(substr($line,13));
                    }
                    return strlen($line);
                },
                CURLOPT_WRITEFUNCTION=>function($ch,$chunk)use(&$sent,&$status,&$contentLength,&$contentRange,&$contentType){
                    if(connection_aborted())return 0;
                    // Redirect (and interim) bodies are not audio: swallow
                    // them so curl can follow to the real stream. Returning
                    // 0 here used to abort every 302 source with a 502.
                    if(($status>=300&&$status<400)||($status>0&&$status<200))return strlen($chunk);
                    if(!in_array($status,[200,206],true))return 0;
                    if(!$sent){
                        http_response_code($status);
                        header('Content-Type: '.($contentType?:'audio/mpeg'));
                        if($contentLength!==null&&$contentLength!=='')header('Content-Length: '.$contentLength);
                        if($contentRange)header('Content-Range: '.$contentRange);
                        header('Access-Control-Allow-Origin: *');
                        header('Accept-Ranges: bytes');
                        header('Cache-Control: no-store');
                        header('X-Accel-Buffering: no');
                        $sent=true;
                    }
                    echo $chunk; flush();
                    return strlen($chunk);
                }]);
            curl_exec($ch);
            if(!$sent){$status=(int)curl_getinfo($ch,CURLINFO_RESPONSE_CODE);curl_close($ch);
                json_out(['error'=>'پخش جریان صوتی در دسترس نیست.'],502);}
            curl_close($ch); exit;
        }
        $r=http_fetch($target,'GET',null,$headers,20);
        if(!$r||!in_array($r['status'],[200,206],true))json_out(['error'=>'پخش جریان صوتی در دسترس نیست.'],502);
        $ct=$r['contentType']?:'audio/mpeg';
        http_response_code($r['status']);
        if(str_contains($ct,'mpegurl')||str_ends_with(strtolower((string)($parts['path']??'')),'.m3u8')){
            $base=substr($target,0,strrpos($target,'/')+1);
            $lines=preg_split('/\r?\n/',$r['body']);
            foreach($lines as &$line){$t=trim($line);
                if($t!==''&&!str_starts_with($t,'#')){$abs=str_starts_with($t,'http')?$t:$base.$t;$line='/refigho-api/api/audio-proxy?url='.urlencode($abs);}
                elseif(preg_match('/URI="([^"]+)"/',$line,$m)){$abs=str_starts_with($m[1],'http')?$m[1]:$base.$m[1];$line=str_replace($m[1],'/refigho-api/api/audio-proxy?url='.urlencode($abs),$line);}}
            header('Content-Type: application/vnd.apple.mpegurl'); header('Access-Control-Allow-Origin: *');
            echo implode("\n",$lines); exit;
        }
        header('Content-Type: '.$ct); header('Access-Control-Allow-Origin: *');
        if(!empty($r['headers']['content-range']))header('Content-Range: '.$r['headers']['content-range']);
        header('Accept-Ranges: bytes'); echo $r['body']; exit;
    }
    if($path==='/api/call-reputation'&&$method==='POST'){
        rate_limit('callrep:'.client_ip(),60,60);
        $raw=preg_replace('/[^0-9+]/','',(string)($in['number']??''));
        $digits=preg_replace('/^0098/','0',ltrim($raw,'+'));
        if(preg_match('/^98(9\d{9})$/',$digits,$m))$digits='0'.$m[1];
        if(!preg_match('/^0?9\d{9}$/',$digits)&&!preg_match('/^\+?\d{7,15}$/',$raw))json_out(['reported'=>false,'reports'=>0]);
        $results=web_search('"'.$digits.'" مزاحم OR کلاهبردار OR اسپم OR تبلیغاتی',6);
        $reports=0;
        foreach($results as $res){
            $text=$res['title'].' '.$res['snippet'];
            if(str_contains(preg_replace('/[^0-9]/','',$text),ltrim($digits,'0'))
                &&preg_match('/مزاحم|کلاهبردار|اسپم|spam|scam|تبلیغاتی|فیشینگ/iu',$text))$reports++;
        }
        json_out(['reported'=>$reports>=1,'reports'=>$reports]);
    }
    // --- AI: assistant / messages / summarize / phonetic / night ---
    $aiUnavailable='سرویس هوشمند الان در دسترس نیست؛ چند دقیقه دیگر دوباره بپرسید.';
    if($path==='/api/assistant-chat'&&$method==='POST'){
        caller_uid($in); rate_limit('chat:'.client_ip(),30,60);
        $msg=mb_substr(trim((string)($in['userMessage']??'')),0,2000);
        if($msg==='')json_out(['error'=>'پیام خالی است.'],400);
        $history='';
        foreach(array_slice(is_array($in['history']??null)?$in['history']:[],-12) as $h){
            if(is_array($h))$history.=(($h['role']??'')==='assistant'?'رفیقو: ':'کاربر: ').mb_substr((string)($h['text']??$h['content']??''),0,500)."\n";
        }
        $prompt="تو «".($in['assistantName']??'رفیقو')."» هستی، دستیار صوتی فارسی کاربر «".($in['selfName']??'')."». "
            ."تو از راه سرور رفیقو به اینترنت و جستجوی زنده وصلی؛ هرگز نگو «به اینترنت دسترسی ندارم» یا «آفلاین هستم». "
            ."اگر جواب دقیق نیازمند اطلاعات به‌روز است بگو همین حالا جستجو می‌کنی. صادق باش و چیزی نساز. کوتاه، گرم و فارسی جواب بده و هیچ لینک یا نشانی اینترنتی در پاسخ نیاور.\n".assistant_context($in)
            .($history?"تاریخچه:\n".$history:'')."پیام کاربر: ".$msg;
        $r=ai_generate($prompt,false,12,1);
        if(!$r)json_out(['error'=>$aiUnavailable],503);
        json_out(['replyText'=>clean_spoken_text($r['text'])]);
    }
    if($path==='/api/assistant-command'&&$method==='POST'){
        caller_uid($in); rate_limit('cmd:'.client_ip(),30,60);
        $utterance=mb_substr(trim((string)($in['utterance']??'')),0,2000);
        if($utterance==='')json_out(['error'=>'فرمان خالی است.'],400);
        $weatherRequest=parse_weather_request($utterance,(string)($in['weatherCity']??''));
        if($weatherRequest){
            if($weatherRequest['city']==='')json_out(['action'=>'answer','replyText'=>'آب‌وهوای کدام شهر را بگویم؟']);
            $weather=weather_forecast($weatherRequest['city'],$weatherRequest['days']);
            if($weather)json_out(['action'=>'answer','replyText'=>$weather['replyText'],'weather'=>$weather]);
            json_out(['action'=>'answer','replyText'=>'الان نتوانستم آب‌وهوای '.$weatherRequest['city'].' را دریافت کنم؛ چند لحظه دیگر دوباره بپرس.']);
        }
        $timeSensitive=(bool)preg_match('/امروز|دیشب|الان|همین حالا|جدید|آخرین|قیمت|نتیجه|بازی|خبر|چند است|چقدر است|کی برگزار|برنده|جدول لیگ|جستجو|سرچ|اینترنت|گوگل/u',$utterance);
        $contacts=[];
        foreach(array_slice(is_array($in['contacts']??null)?$in['contacts']:[],0,80) as $c)
            if(is_array($c)&&!empty($c['name']))$contacts[]=(string)$c['name'];
        $prompt="تو موتور فرمان دستیار صوتی فارسی «".($in['assistantName']??'رفیقو')."» هستی. فقط JSON معتبر برگردان، بدون توضیح اضافه.\n"
            ."قالب: {\"action\":\"answer|web_search|make_call|send_sms|ask_sms_body|open_app|set_alarm|set_timer\",\"replyText\":\"پاسخ فارسی کوتاه\",\"targetName\":\"\",\"smsBody\":\"\",\"query\":\"\"}\n"
            ."قوانین: برای تماس/پیامک فقط نام مخاطب را از فهرست مخاطبان انتخاب کن و هرگز شماره نساز. "
            ."برای پرسش نیازمند اطلاعات به‌روز action=web_search و query عبارت جستجو باشد. "
            ."برای گفت‌وگوی عادی و احساسی و پرسش‌های عمومی action=answer باشد و مثل همراه واقعی جواب بده، نه فقط اجرای دستور. هرگز نگو به اینترنت دسترسی نداری و هیچ لینک یا نشانی اینترنتی در replyText نیاور.\n".assistant_context($in)."زمان محلی: ".($in['localTimeText']??'')." تاریخ: ".($in['jalaliDate']??'')."\n"
            ."مخاطبان: ".implode('، ',$contacts)."\nفرمان کاربر: ".$utterance;
        $r=ai_generate($prompt,false,12,1);
        if($r){
            $json=trim(preg_replace('/^```(?:json)?|```$/m','',$r['text']));
            $cmd=json_decode($json,true);
            if(is_array($cmd)&&!empty($cmd['action'])){
                if(($cmd['action']??'')==='web_search'||($timeSensitive&&($cmd['action']??'')==='answer')){
                    $q=trim((string)($cmd['query']??''))?:$utterance;
                    $grounded=ai_generate("با جستجوی زنده وب به این پرسش فارسی، کوتاه و دقیق جواب بده، هیچ لینک یا نشانی اینترنتی نیاور و اگر مطمئن نیستی صادقانه بگو: ".$q,true,15,1);
                    if($grounded)json_out(['action'=>'web_search','query'=>$q,'replyText'=>clean_spoken_text($grounded['text'])]);
                    $results=web_search($q);
                    if($results){
                        $summary=ai_generate("بر اساس این نتایج جستجو، کوتاه و فارسی جواب بده؛ چیزی بیرون از نتایج نساز و هیچ لینک یا نشانی اینترنتی نیاور:\n"
                            .json_encode(array_map(fn($x)=>['title'=>$x['title'],'snippet'=>$x['snippet']],$results),JSON_UNESCAPED_UNICODE)."\nپرسش: ".$q,false,10,1);
                        json_out(['action'=>'web_search','query'=>$q,
                            'replyText'=>$summary?clean_spoken_text($summary['text']):search_answer_text($results)]);
                    }
                    json_out(['action'=>'web_search','query'=>$q,
                        'replyText'=>'جستجو کردم ولی نتیجه مطمئنی پیدا نشد؛ کمی بعد دوباره بپرس.']);
                }
                json_out(['action'=>(string)$cmd['action'],'replyText'=>clean_spoken_text((string)($cmd['replyText']??'انجام شد.')),
                    'targetName'=>(string)($cmd['targetName']??''),'smsBody'=>(string)($cmd['smsBody']??''),
                    'query'=>(string)($cmd['query']??'')]);
            }
        }
        // Gemini unavailable: honest Persian answer + web search path, never "no internet".
        if($timeSensitive){
            $results=web_search($utterance);
            if($results)json_out(['action'=>'web_search','query'=>$utterance,
                'replyText'=>search_answer_text($results)]);
            json_out(['action'=>'web_search','query'=>$utterance,
                'replyText'=>'الان نتیجه مطمئنی پیدا نکردم؛ چند لحظه دیگر دوباره بپرس.']);
        }
        json_out(['error'=>$aiUnavailable],503);
    }
    if($path==='/api/morning-message'&&$method==='POST'){
        caller_uid($in); rate_limit('ai:'.client_ip(),30,60);
        $r=ai_generate("یک پیام روز فارسی گرم و کوتاه بساز. بخش روز: ".($in['dayPart']??'')." حال‌وهوا: ".($in['mood']??'')
            ." هدف‌های امروز: ".($in['goalsSummary']??'')." گیرنده: ".($in['recipient']??'')
            ."\nفقط JSON: {\"title\":\"\",\"message\":\"\",\"affirmation\":\"\",\"energyTip\":\"\"}",false,20);
        $d=$r?json_decode(trim(preg_replace('/^```(?:json)?|```$/m','',$r['text'])),true):null;
        if(!is_array($d)||empty($d['message']))json_out(['error'=>$aiUnavailable],503);
        json_out(['title'=>(string)($d['title']??'پیام روز'),'message'=>(string)$d['message'],
            'affirmation'=>(string)($d['affirmation']??''),'energyTip'=>(string)($d['energyTip']??'')]);
    }
    if($path==='/api/special-message'&&$method==='POST'){
        caller_uid($in); rate_limit('ai:'.client_ip(),30,60);
        $r=ai_generate("یک پیام مناسبتی فارسی بساز. مناسبت: ".($in['occasion']??'')." گیرنده: ".($in['recipient']??'')
            ." فرستنده: ".($in['senderName']??'')." لحن: ".($in['tone']??'')." جزئیات: ".mb_substr((string)($in['details']??''),0,500)
            ."\nفقط JSON: {\"title\":\"\",\"text\":\"\",\"shortVersion\":\"\",\"occasion\":\"\"}",false,20);
        $d=$r?json_decode(trim(preg_replace('/^```(?:json)?|```$/m','',$r['text'])),true):null;
        if(!is_array($d)||empty($d['text']))json_out(['error'=>$aiUnavailable],503);
        json_out(['title'=>(string)($d['title']??'پیام مناسبتی'),'text'=>(string)$d['text'],
            'shortVersion'=>(string)($d['shortVersion']??''),'occasion'=>(string)($d['occasion']??($in['occasion']??''))]);
    }
    if($path==='/api/summarize-text'&&$method==='POST'){
        rate_limit('ai:'.client_ip(),30,60);
        $text=mb_substr(trim((string)($in['text']??'')),0,20000);
        if(mb_strlen($text)<30)json_out(['error'=>'متن طولانی‌تری وارد کنید.'],400);
        $r=ai_generate("این متن را فارسی خلاصه کن. فقط JSON: {\"title\":\"\",\"bullets\":[\"\"],\"spokenSummary\":\"\"}\nمتن:\n".$text,false,20);
        $d=$r?json_decode(trim(preg_replace('/^```(?:json)?|```$/m','',$r['text'])),true):null;
        if(!is_array($d)||empty($d['spokenSummary']))json_out(['error'=>$aiUnavailable],503);
        json_out(['title'=>(string)($d['title']??'خلاصه متن'),'bullets'=>array_values(array_map('strval',(array)($d['bullets']??[]))),
            'spokenSummary'=>(string)$d['spokenSummary'],'isOffline'=>false]);
    }
    if($path==='/api/caller-pronounce'&&$method==='POST'){
        caller_uid($in); rate_limit('ai:'.client_ip(),30,60);
        $name=mb_substr(trim((string)($in['name']??'')),0,100);
        if($name==='')json_out(['error'=>'نام خالی است.'],400);
        $r=ai_generate("تلفظ فارسی این نام را بده و یک جمله اعلام تماس بساز. قالب اعلام: ".($in['template']??'')
            ."\nنام: ".$name."\nفقط JSON: {\"spokenScript\":\"\",\"persianPhonetic\":\"\"}",false,15);
        $d=$r?json_decode(trim(preg_replace('/^```(?:json)?|```$/m','',$r['text'])),true):null;
        if(!is_array($d)||empty($d['persianPhonetic']))json_out(['error'=>$aiUnavailable],503);
        json_out(['spokenScript'=>(string)($d['spokenScript']??''),'persianPhonetic'=>(string)$d['persianPhonetic']]);
    }
    if($path==='/api/batch-phonetic'&&$method==='POST'){
        rate_limit('ai:'.client_ip(),20,60);
        $names=array_slice(array_filter(array_map(fn($n)=>mb_substr(trim((string)$n),0,100),(array)($in['names']??[]))),0,80);
        if(!$names)json_out(['phonetics'=>new stdClass()]);
        $r=ai_generate("تلفظ فارسی هر نام لاتین را بده. فقط JSON به شکل {\"phonetics\":{\"نام لاتین کوچک\":\"تلفظ فارسی\"}}\nنام‌ها: ".implode('، ',$names),false,20);
        $d=$r?json_decode(trim(preg_replace('/^```(?:json)?|```$/m','',$r['text'])),true):null;
        json_out(['phonetics'=>is_array($d['phonetics']??null)?$d['phonetics']:new stdClass()]);
    }
    if($path==='/api/night-discover'&&$method==='POST'){
        caller_uid($in); rate_limit('night:'.client_ip(),30,60);
        $mode=($in['mode']??'')==='movies'?'movies':'music';
        $q=mb_substr(trim((string)($in['moodOrGenre']??'')),0,200);
        if($mode==='music'){
            $tracks=$q!==''?music_tracks($q):[];
            // Music results are playable tracks only: no external site links.
            json_out(['mode'=>'music','title'=>'پلی‌لیست '.$q,
                'markdownText'=>$tracks?'قطعه‌های پیدا شده آماده پخش‌اند.':'برای «'.$q.'» آهنگ مرتبط و قابل پخشی پیدا نشد.',
                'spokenSummary'=>$tracks?count($tracks).' قطعه برای '.$q.' پیدا شد.':'برای «'.$q.'» آهنگ مرتبط و قابل پخشی پیدا نشد.',
                'links'=>[],'officialLinks'=>[],'tracks'=>$tracks,'fetchedAt'=>(int)(microtime(true)*1000)]);
        }
        $r=ai_generate("پیشنهاد فیلم و سریال دوبله فارسی با امتیاز بالا بده و هیچ لینک یا نشانی اینترنتی نیاور. سلیقه: ".$q." نوع: ".($in['mediaType']??'both')
            ."\nفقط JSON: {\"title\":\"\",\"markdownText\":\"\",\"spokenSummary\":\"\"}",true,15,1);
        $d=$r?json_decode(trim(preg_replace('/^```(?:json)?|```$/m','',$r['text'])),true):null;
        if(!is_array($d)||empty($d['spokenSummary']))json_out(['error'=>$aiUnavailable],503);
        json_out(['mode'=>'movies','title'=>(string)($d['title']??'پیشنهاد امشب'),
            'markdownText'=>(string)($d['markdownText']??''),'spokenSummary'=>(string)$d['spokenSummary'],
            'links'=>[],
            'tracks'=>[],'fetchedAt'=>(int)(microtime(true)*1000)]);
    }
    // --- TTS ---
    if($path==='/api/tts'&&$method==='POST'){
        rate_limit('tts:'.client_ip(),60,60);
        $text=mb_substr(trim((string)($in['text']??'')),0,1000);
        if($text==='')json_out(['error'=>'متن خالی است.'],400);
        $pcmB64=gemini_tts_pcm($text,(string)($in['voiceName']??'Kore'),(string)($in['style']??''));
        if(!$pcmB64)json_out(['fallbackOffline'=>true,'reason'=>'gemini-tts-unavailable',
            'error'=>'صدای استودیویی الان در دسترس نیست؛ با صدای آفلاین خوانده می‌شود.'],503);
        json_out(['audioBase64'=>base64_encode(wav_from_pcm(base64_decode($pcmB64))),
            'mimeType'=>'audio/wav','provider'=>'gemini']);
    }
    if($path==='/api/tts-stream'&&$method==='POST'){
        rate_limit('tts:'.client_ip(),60,60);
        $text=mb_substr(trim((string)($in['text']??'')),0,1000);
        header('Content-Type: application/x-ndjson; charset=utf-8'); header('Cache-Control: no-store');
        $pcmB64=$text!==''?gemini_tts_pcm($text,(string)($in['voiceName']??'Kore'),(string)($in['style']??'')):null;
        if(!$pcmB64){echo json_encode(['type'=>'fallback_offline','reason'=>'gemini-tts-unavailable'],JSON_UNESCAPED_UNICODE)."\n";exit;}
        echo json_encode(['type'=>'pcm','data'=>$pcmB64,'sampleRate'=>24000])."\n";
        echo json_encode(['type'=>'done'])."\n"; exit;
    }
    // --- updates (direct build) ---
    // github.com DNS is unreliable on Iranian networks, so the app downloads
    // release metadata, manifest, patch and APK through this proxy first.
    if($path==='/api/updates/releases'&&$method==='GET'){
        $r=http_fetch('https://api.github.com/repos/bahmanmousaali70-pixel/hamseda-app/releases?per_page=100&page=1',
            'GET',null,['Accept: application/vnd.github+json'],20);
        if(!$r||$r['status']!==200)json_out(['error'=>'update_metadata_unavailable'],502);
        $releases=json_decode($r['body'],true);
        // Trim hard: the full GitHub payload is >1MB and took seconds on
        // Iranian networks; the app only needs the newest dev releases.
        $trimmed=[];
        if(is_array($releases))foreach($releases as $rel){
            if(empty($rel['prerelease'])||!str_starts_with((string)($rel['tag_name']??''),'dev-v'))continue;
            $assets=[];
            foreach(($rel['assets']??[]) as $asset){
                if(empty($asset['id']))continue;
                $assets[]=['id'=>$asset['id'],'name'=>$asset['name']??'','size'=>$asset['size']??0,
                    'browser_download_url'=>'https://tapnfc.ir/refigho-api/api/updates/assets/'.$asset['id']];
            }
            $trimmed[]=['tag_name'=>$rel['tag_name'],'html_url'=>$rel['html_url']??'','body'=>$rel['body']??'',
                'prerelease'=>true,'created_at'=>$rel['created_at']??'','assets'=>$assets];
            if(count($trimmed)>=10)break;
        }
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        echo json_encode($trimmed,JSON_UNESCAPED_SLASHES); exit;
    }
    if(preg_match('#^/api/updates/assets/(\d{1,20})$#',$path,$m)&&$method==='GET'){
        // Release assets are immutable by id. Cache small ones (patch, web
        // zips, manifest) on this server and mark them immutable so the CDN
        // and the phone get Content-Length + Range from here instead of a
        // slow chunked double-hop to GitHub on every download/resume.
        $assetId=$m[1];
        $cacheDir=__DIR__.'/update-cache';
        $cacheFile=$cacheDir.'/'.$assetId.'.bin';
        $range=$_SERVER['HTTP_RANGE']??'';
        $serveFile=function(string $file)use($range){
            $size=filesize($file);
            header('Content-Type: application/octet-stream');
            header('Accept-Ranges: bytes');
            header('Cache-Control: public, max-age=31536000, immutable');
            header('X-Accel-Buffering: no');
            $start=0;$end=$size-1;
            if($range!==''&&preg_match('/bytes=(\d*)-(\d*)/',$range,$rm)){
                if($rm[1]===''&&$rm[2]!==''){$start=max(0,$size-(int)$rm[2]);}
                else{$start=(int)$rm[1];if($rm[2]!=='')$end=min($end,(int)$rm[2]);}
                if($start>$end||$start>=$size){http_response_code(416);header('Content-Range: bytes */'.$size);exit;}
                http_response_code(206);
                header('Content-Range: bytes '.$start.'-'.$end.'/'.$size);
            }
            header('Content-Length: '.($end-$start+1));
            while(ob_get_level()>0)ob_end_clean();
            $fh=fopen($file,'rb'); fseek($fh,$start);
            $remaining=$end-$start+1;
            while($remaining>0&&!feof($fh)){
                $chunk=fread($fh,min(131072,$remaining));
                if($chunk===false||$chunk==='')break;
                echo $chunk; $remaining-=strlen($chunk);
            }
            fclose($fh); exit;
        };
        if(is_file($cacheFile)&&filesize($cacheFile)>0)$serveFile($cacheFile);
        $url='https://api.github.com/repos/bahmanmousaali70-pixel/hamseda-app/releases/assets/'.$assetId;
        $headers=['Accept: application/octet-stream','User-Agent: Refigho/2.0'];
        if($range!=='')$headers[]='Range: '.$range;
        if(function_exists('curl_init')){
            while(ob_get_level()>0)ob_end_clean();
            @ini_set('zlib.output_compression','0');
            $sent=false;$status=0;$contentLength=null;$contentRange=null;$contentType=null;
            $cacheTmp=null;$cacheFh=null;$cacheBytes=0;
            // Only a plain full download can populate the cache.
            if($range===''&&(is_dir($cacheDir)||@mkdir($cacheDir,0755,true))){
                $cacheTmp=$cacheFile.'.tmp-'.getmypid();
                $cacheFh=@fopen($cacheTmp,'wb');
                if($cacheFh===false){$cacheTmp=null;$cacheFh=null;}
            }
            $ch=curl_init($url);
            curl_setopt_array($ch,[CURLOPT_TIMEOUT=>900,CURLOPT_CONNECTTIMEOUT=>10,
                CURLOPT_FOLLOWLOCATION=>true,CURLOPT_MAXREDIRS=>3,CURLOPT_HTTPHEADER=>$headers,
                CURLOPT_BUFFERSIZE=>131072,CURLOPT_TCP_NODELAY=>true,
                CURLOPT_HEADERFUNCTION=>function($ch,$line)use(&$status,&$contentLength,&$contentRange,&$contentType){
                    if(preg_match('#^HTTP/\S+\s+(\d{3})#',$line,$mm)){
                        $status=(int)$mm[1];
                        if(in_array($status,[200,206],true)){$contentLength=null;$contentRange=null;$contentType=null;}
                        return strlen($line);
                    }
                    if(in_array($status,[200,206],true)){
                        if(stripos($line,'Content-Length:')===0)$contentLength=trim(substr($line,15));
                        if(stripos($line,'Content-Range:')===0)$contentRange=trim(substr($line,14));
                        if(stripos($line,'Content-Type:')===0)$contentType=trim(substr($line,13));
                    }
                    return strlen($line);
                },
                CURLOPT_WRITEFUNCTION=>function($ch,$chunk)use(&$sent,&$status,&$contentLength,&$contentRange,&$contentType,&$cacheFh,&$cacheBytes){
                    if(!$sent){
                        http_response_code(in_array($status,[200,206],true)?$status:200);
                        header('Content-Type: '.($contentType?:'application/octet-stream'));
                        // Send the length before the first byte; forwarding it
                        // from the header callback got lost behind chunked
                        // encoding/CDN, so the app never knew the total size.
                        if($contentLength!==null&&$contentLength!=='')header('Content-Length: '.$contentLength);
                        if($contentRange)header('Content-Range: '.$contentRange);
                        header('Accept-Ranges: bytes');
                        header('Cache-Control: public, max-age=31536000, immutable');
                        header('X-Accel-Buffering: no');
                        $sent=true;
                    }
                    echo $chunk; flush();
                    if($cacheFh){
                        $cacheBytes+=strlen($chunk);
                        if($cacheBytes<=32*1024*1024)fwrite($cacheFh,$chunk);
                    }
                    return strlen($chunk);
                }]);
            $ok=curl_exec($ch);
            $status=curl_getinfo($ch,CURLINFO_RESPONSE_CODE); curl_close($ch);
            if($cacheFh){
                fclose($cacheFh);
                // Keep only complete small assets; prune old cache entries.
                if($ok!==false&&$status===200&&$cacheBytes>0&&$cacheBytes<=32*1024*1024
                    &&($contentLength===null||$cacheBytes===(int)$contentLength)){
                    @rename($cacheTmp,$cacheFile);
                    foreach(glob($cacheDir.'/*.bin')?:[] as $old){
                        if($old!==$cacheFile&&filemtime($old)<time()-14*86400)@unlink($old);
                    }
                }else @unlink($cacheTmp);
            }
            if($ok===false||!in_array($status,[200,206],true)){
                if(!$sent)json_out(['error'=>'update_asset_unavailable'],502);
            }
            exit;
        }
        $r=http_fetch($url,'GET',null,$headers,900);
        if(!$r||!in_array($r['status'],[200,206],true))json_out(['error'=>'update_asset_unavailable'],502);
        http_response_code($r['status']);
        header('Content-Type: '.($r['contentType']?:'application/octet-stream'));
        header('Content-Length: '.strlen($r['body']));
        if(!empty($r['headers']['content-range']))header('Content-Range: '.$r['headers']['content-range']);
        header('Accept-Ranges: bytes');
        header('Cache-Control: public, max-age=31536000, immutable');
        echo $r['body']; exit;
    }
    // --- Google sign-in (needs Google; honest Persian failure, anonymous stays) ---
    if($path==='/api/auth/google/launch'&&$method==='GET'){
        header('Content-Type: text/html; charset=utf-8');
        echo '<!doctype html><html lang="fa" dir="rtl"><body style="font-family:sans-serif;text-align:center;padding:40px">'
            .'<h2>ورود با گوگل موقتاً در دسترس نیست</h2><p>رفیقو بدون ورود هم کامل کار می‌کند؛ به برنامه برگردید.</p></body></html>';
        exit;
    }
    if($path==='/api/auth/google/exchange'&&$method==='POST'){
        json_out(['error'=>'ورود با گوگل موقتاً در دسترس نیست؛ رفیقو بدون ورود هم کار می‌کند.'],503);
    }
    if(str_starts_with($path,'/api/'))json_out(['error'=>'این مسیر در سرور رفیقو وجود ندارد.'],404);
}

$method=method(); $path=path_info();

try {
    public_api($path,$method);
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
        $found=db()->query("SELECT name FROM sqlite_master WHERE type='table'")->fetchAll(7 /* PDO::FETCH_COLUMN */);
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
        db()->prepare("INSERT INTO sponsor_reward_sessions(id,uid,ad_id,media_type,reward_coins,required_seconds,token_hash,status,started_at,min_complete_at,expires_at,last_progress_seconds,last_heartbeat_at,created_at) VALUES(?,?,?,?,?,?,?,'started',CURRENT_TIMESTAMP,datetime('now','+'||?||' seconds'),datetime('now','+900 seconds'),0,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)")
            ->execute([$sessionId,$uid,$adId,$mediaType,$rewardCoins,$required,$tokenHash,$required]);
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

