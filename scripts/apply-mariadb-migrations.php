<?php
declare(strict_types=1);

mysqli_report(MYSQLI_REPORT_ERROR | MYSQLI_REPORT_STRICT);

$host = getenv('DB_HOST') ?: '127.0.0.1';
$port = (int)(getenv('DB_PORT') ?: 3306);
$user = getenv('DB_USER') ?: 'root';
$password = getenv('DB_PASSWORD') ?: '';
$database = getenv('DB_NAME') ?: 'refigho_test';

$db = new mysqli($host, $user, $password, '', $port);
$db->set_charset('utf8mb4');
$db->query("CREATE DATABASE IF NOT EXISTS `" . $db->real_escape_string($database) . "` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
$db->select_db($database);

$files = [
    __DIR__ . '/../database/migrations/001_sponsor_base_schema.sql',
    __DIR__ . '/../database/migrations/002_reward_system.sql',
    __DIR__ . '/../database/migrations/003_self_hosted_wallet_myket.sql',
];

foreach ($files as $file) {
    if (!is_file($file)) {
        throw new RuntimeException('Missing migration file: ' . $file);
    }
    fwrite(STDOUT, 'Applying ' . basename($file) . PHP_EOL);
    $sql = file_get_contents($file);
    if ($sql === false || !$db->multi_query($sql)) {
        throw new RuntimeException('Could not execute migration: ' . basename($file));
    }
    do {
        $result = $db->store_result();
        if ($result instanceof mysqli_result) $result->free();
    } while ($db->more_results() && $db->next_result());
}

$pricing = (int)$db->query('SELECT COUNT(*) AS n FROM sponsor_pricing')->fetch_assoc()['n'];
$missions = (int)$db->query('SELECT COUNT(*) AS n FROM social_sponsor_missions')->fetch_assoc()['n'];
$tables = (int)$db->query("SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema=DATABASE()")->fetch_assoc()['n'];

if ($pricing !== 4 || $missions !== 2 || $tables < 12) {
    throw new RuntimeException("Migration smoke test failed: pricing=$pricing missions=$missions tables=$tables");
}

fwrite(STDOUT, "MariaDB migration smoke test passed: $tables tables, $pricing tariffs, $missions social missions." . PHP_EOL);
