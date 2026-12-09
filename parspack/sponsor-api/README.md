# Hamseda Sponsor Admin (Parspack PHP)

This is an isolated PHP/MySQL sponsor-management service. It does not replace Firebase globally and does not automatically migrate existing Firebase records.

## Files
- `admin.php`: standalone Persian admin UI.
- `index.php`: JSON API for ads, placements, pricing, metrics and Myket campaign orders.
- `schema.sql`: dedicated MySQL tables.
- `config.example.php`: configuration template only; it contains no real credentials.

## Requirements
PHP 8.1+ (8.2 recommended), extensions `pdo_mysql`, `mbstring`, `json`; MySQL 8 or compatible MariaDB; HTTPS.

## Installation
1. Create a NEW empty MySQL database and a database user restricted to that database.
2. Import `schema.sql` into that database. Do not overwrite or delete Firebase data.
3. Upload this directory to your PHP hosting account.
4. Copy `config.example.php` to `config.php` on the server only.
5. Set database DSN, database username/password, admin username and password hash. Generate a hash on the server:
   `php -r "echo password_hash('YOUR-LONG-UNIQUE-PASSWORD', PASSWORD_DEFAULT), PHP_EOL;"`
6. Set `allowed_origin` to the exact HTTPS origin of the app only if browser requests come from another origin. Never use `*` with credentialed requests.
7. Restrict `config.php` permissions and ensure it cannot be downloaded.
8. Visit `/admin.php`. Health check: `/index.php/health` (or `/health` with rewrite enabled).

## Current limitations — do not cut over yet
- `SponsorAdminPanel.tsx` still uses Firebase Google sign-in and Firestore functions. It has NOT been switched to this PHP service.
- The public ad feed and impression/click events also still need client integration and parity tests.
- Myket orders appear only after a trusted server-side order-creation integration writes to `myket_campaign_orders`. This API does not verify purchase receipts and is not a payment verifier.
- Existing Firestore ads, pricing, settings, metrics and orders are not automatically imported. Export and reconciliation are required before cutover.
- Keep Firebase active until staging and production smoke tests pass. Rollback means restoring the previous app configuration; do not delete old collections.

## Security
Never commit `config.php`, database passwords, real password hashes, service-account JSON, private keys or payment secrets. Use HTTPS. The admin uses PHP sessions, HttpOnly/SameSite cookies, session ID rotation and CSRF tokens for JSON writes. Enable hosting-level rate limiting/access controls if available.
