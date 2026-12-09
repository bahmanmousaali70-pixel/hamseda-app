<?php
// Copy to config.php outside the public web root where possible.
// Set these values in the hosting environment; never commit real credentials.
return [
    'db_dsn' => getenv('SPONSOR_DB_DSN') ?: 'mysql:host=127.0.0.1;dbname=hamseda;charset=utf8mb4',
    'db_user' => getenv('SPONSOR_DB_USER') ?: '',
    'db_password' => getenv('SPONSOR_DB_PASSWORD') ?: '',
    'admin_username' => getenv('SPONSOR_ADMIN_USERNAME') ?: '',
    // Generate with: php -r "echo password_hash('a-long-unique-password', PASSWORD_DEFAULT), PHP_EOL;"
    'admin_password_hash' => getenv('SPONSOR_ADMIN_PASSWORD_HASH') ?: '',
    'session_name' => 'hamseda_sponsor_admin',
    'allowed_origin' => getenv('SPONSOR_ALLOWED_ORIGIN') ?: '',
];