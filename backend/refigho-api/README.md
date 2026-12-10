# Refigho sponsor ads API deployment

This folder contains the PHP API implementation for the isolated sponsor-ad/settings migration.

## Important boundaries
- This service owns sponsor ads, sponsor placement settings, sponsor pricing, campaign-order administration, and ad metrics only.
- It does not migrate wallet, coin, rewarded-session, social-mission, Firebase Auth, or unrelated Firestore features.
- Do not merge this work into `main` or change the Myket billing flow as part of this deployment.

## Before deployment
1. Back up the existing MariaDB database.
2. Rotate the database password that was previously embedded in the old Dropbox PHP draft. Do not reuse it.
3. Configure these environment variables in the hosting control panel; do not put their values in Git:
   - `REF_ADS_DB_HOST`
   - `REF_ADS_DB_NAME`
   - `REF_ADS_DB_USER`
   - `REF_ADS_DB_PASS`
   - `REF_ADS_ADMIN_PASSWORD_HASH` (bcrypt hash of a new, strong admin password)
   - optional `REF_ADS_PUBLIC_BASE_URL` (defaults to `https://tapnfc.ir/refigho-api`)
4. Ensure PHP 8.1+, PDO MySQL, Fileinfo, and mbstring are enabled.
5. Ensure the API directory can create/write `uploads/`; the upload endpoint limits files to 25 MiB and accepts JPEG, PNG, WEBP, GIF, MP4, and WEBM only.
6. Import `database/schema.sql` for a new database, or run `database/upgrade_media_columns.sql` on an existing database.
7. Deploy `backend/refigho-api/index.php` as the API entry point at `https://tapnfc.ir/refigho-api/` with URL rewriting to index.php. The uploads folder must be served as static files; do not allow PHP execution inside it.

## API routes used by the app
- Public: `GET /health`, `GET /ads`, `GET /ads/placements`, `GET /pricing`, `GET /settings`
- Admin session: `GET /admin/session`, `POST /admin/login`, `POST /admin/logout`
- Admin: `GET|POST /admin/ads`, `PATCH|DELETE /admin/ads/{id}`, `PUT /admin/settings/placements`, `GET|PUT /admin/pricing`, `GET /admin/orders`, `PATCH /admin/orders/{id}`, `POST /admin/media/upload`
- Public metrics: `POST /metrics/impression/{id}`, `POST /metrics/click/{id}`

## Verification after deployment
1. Open `/health` and confirm JSON reports `ok: true`.
2. Confirm `/ads`, `/ads/placements`, `/pricing`, and `/settings` return JSON.
3. Sign into the Refigho sponsor admin panel; verify create/edit/disable/delete, pricing save, placement save, media upload, and order-status update.
4. Verify public ad impressions and clicks increment once per visitor within the 10-second cooldown.
5. Keep Firebase available for every unrelated feature. Do not remove Firestore collections or rules during this migration.
