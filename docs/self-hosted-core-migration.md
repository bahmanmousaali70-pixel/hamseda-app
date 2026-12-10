# Refigho self-hosted core migration

## Scope

Move the operational data plane for advertising and payments to the TapNFC PHP 8.2 / MariaDB service:

- Admin panel login/session, ads, placements, pricing and audit.
- Wallet balance and an append-only coin ledger.
- Rewarded ad sessions, social mission claims and prize-wheel spins.
- Myket coin purchase receipts and campaign orders.
- Myket receipt verification and idempotent fulfillment.

The ordinary app user has no registration or login screen. The current Firebase anonymous UID is an opaque per-installation key used by the app behind the scenes; it is not a named account and must not introduce a sign-in UI. The initial migration keeps that UID as a compatibility key. A later TapNFC device-token bridge can replace Firebase anonymous identity only after existing installations have been mapped and balances reconciled.

## Non-negotiable invariants

1. MariaDB on TapNFC is the only authoritative wallet and coin ledger after cutover.
2. Every balance change is a transaction that locks the wallet row, inserts one unique ledger source, updates balance/version, and commits together.
3. Never accept a UID, coin amount, SKU price, or reward amount as authoritative from the client.
4. Myket receipt verification remains cryptographic: validate package name, SKU, purchase state, developer payload, purchase time, and Myket RSA signature before any fulfillment.
5. Hash purchase tokens before storage. Never persist raw purchase tokens or expose credentials in source control.
6. Myket campaign orders must be inserted into the existing SQL `myket_campaign_orders` table because the TapNFC admin API already reads that table. Do not leave a second Firestore order store.
7. Existing Firestore wallet/purchase records are migration input only. Do not delete them until counts, balances, and purchase-token hashes reconcile.
8. No Firebase Auth UI, Google sign-in, or account registration is added for ordinary users. The PHP admin session remains a separate manager-only login.

## Database rollout

Apply migrations in order after a database backup:

1. `001_sponsor_base_schema.sql` (existing sponsor catalog, settings, pricing and Myket campaign table).
2. `002_reward_system.sql` (reward session, reward ledger, social mission and wheel tables).
3. `003_self_hosted_wallet_myket.sql` (wallet/device bridge, signed wallet ledger, coin receipts, campaign receipt idempotency).

Migrations are additive. The new tables are not live until the PHP API implementation is deployed and verified.

## Required PHP API operations

- Device compatibility/bootstrap: resolve the existing anonymous installation UID and bind it to a TapNFC device record. Do not show a login or registration screen.
- Wallet: bootstrap/read, spend, daily bonus, idempotent credit, migration/reconciliation.
- Myket: create signed purchase intent, verify receipt, fulfill coin purchase, create campaign order, restore/reconcile purchases.
- Rewards: start/progress/complete ad session; open/return/claim social mission; read/spin wheel.
- Admin: keep the existing manager session and CSRF-protected admin routes; expose order status updates from SQL.

## Cutover gates

Do not switch the Android client or publish an APK until all of these pass:

- Existing Firestore wallet records are imported and every migrated balance matches.
- Existing Myket coin purchase token hashes and campaign orders are deduplicated.
- Parallel spend/credit tests prove no lost update or duplicate credit.
- Reward quota, session expiry, replay, social one-time claim and wheel 24-hour tests pass.
- Myket test purchases and restore flow pass against the actual Myket public key.
- Admin login cookie survives browser/app requests; CSRF blocks forged writes.
- PHP endpoints pass health, CORS, schema, and integration tests.
- Android release build installs over the current production app without changing package/signing identity.
- A rollback path is documented before production cutover.

## Offline expectations

A TapNFC-hosted wallet can continue operating while Firebase/Firestore is unavailable, provided the app can reach TapNFC. Myket checkout still depends on Myket's own service and network availability; a local wallet server cannot authorize a payment while Myket itself is unreachable. Cache a verified purchase result locally until the TapNFC server can confirm it, but never credit coins based only on an unverified client receipt.


## Implemented server-side increment

The branch now contains a sanitized deployable PHP source at `server/php/index.php` (API 1.7.0; repository candidate, not yet deployed). It adds:

- rewarded image/video metadata support (`mediaType`, `mediaUrl`, `rewarded`);
- optional advertiser destination links for rewarded ads;
- fixed 10-second image reward duration and 10–20 second video duration validation;
- a separate `GET /ads/placements` feed so rewarded media is not accidentally rendered as a normal sponsor banner;
- a signed internal `POST /internal/myket/campaign-order` endpoint. Cloud Run submits only after Myket receipt verification; PHP writes to the existing SQL `myket_campaign_orders` table with a unique purchase-token hash.

The Cloud Run campaign-order writer now calls this signed TapNFC endpoint instead of writing new campaign orders to Firestore. The admin panel reads and updates order status through the PHP SQL API. Historical Firestore orders still require a one-time export/import and reconciliation.

The repository candidate is API 1.7.0. The currently deployed Dropbox-hosted `index(64).php` is an older API 1.0.1 snapshot; do not overwrite the live file until the candidate's environment variables, SQL migrations, PHP syntax, and integration tests have been checked.

## PHP hosting environment (no credentials in Git)

The deployable PHP file intentionally reads secrets from hosting environment variables:

- `REF_ADS_DB_HOST`
- `REF_ADS_DB_NAME`
- `REF_ADS_DB_USER`
- `REF_ADS_DB_PASS` (reuse the existing DB password; do not put it in Git)
- `REF_ADS_ADMIN_PASSWORD_HASH` (reuse the current admin password by storing its existing password hash here)
- `REF_ADS_SERVER_SECRET` (must match the existing Cloud Run `WALLET_SIGNING_SECRET` exactly)

Do not deploy this sanitized PHP file until these variables are set on TapNFC. This avoids embedding database credentials or admin hashes in the repository.


## Wallet and Myket coin cutover implementation

The PHP API now also includes signed internal operations:

- `POST /internal/wallet/read`: read a MariaDB wallet by opaque installation UID.
- `POST /internal/wallet/commit`: optimistic-version, row-locked wallet state commit with a unique coin ledger source.
- `POST /internal/wallet/myket-credit`: atomically deduplicate a verified Myket coin purchase, record its token hash, credit the wallet, and append the ledger entry.

Cloud Run keeps the current hidden anonymous Firebase installation identity for compatibility (no registration or sign-in UI is added). When `TAPNFC_WALLET_API_ENABLED=true` is set on Cloud Run, the server reads and writes wallet balances through TapNFC. Existing Firestore wallet data is read only when a MariaDB wallet does not yet exist, then imported once. The old Firestore path remains available while the feature flag is false, allowing a controlled rollout.

Required cutover configuration:
- Set `REF_ADS_SERVER_SECRET` on TapNFC to the exact same secret value as Cloud Run `WALLET_SIGNING_SECRET`.
- Set `TAPNFC_WALLET_API_ENABLED=true` on Cloud Run only after the SQL migrations and PHP endpoints have been deployed and tested.
- Do not delete Firestore legacy wallet documents until every active installation has been reconciled.

Current limitations: the PHP routes and client flows are implemented but not deployed or integration-tested against the live MariaDB database; the full admin order history depends on all relevant legacy installations being migrated. Do not enable the cutover flag or release until live SQL, receipt, reward, admin-session, and rollback tests pass.


## Reward persistence implementation

The PHP API now provides durable SQL operations for:

- rewarded ad session creation, monotonic video progress, and atomic completion;
- rolling limit of 5 completed rewarded ads per 24 hours and at least 3 hours between completions;
- social sponsor link-open/return/claim, once per installation per platform;
- daily prize-wheel spin with server-side cryptographic random draw, 24-hour limit, request-key idempotency, and wallet credit.

Cloud Run now uses the signed TapNFC operations for ad sessions, social missions, and wheel spins when `TAPNFC_WALLET_API_ENABLED=true`. The React reward modal can play the returned video URL and reports monotonic playback progress; the server rejects progress ahead of elapsed server time and only enables claim after the video ends and the server acknowledges the final progress.

The reward center is now integrated into the app's Today screen, including the daily wheel prize list, spin button, and next-available display. Also, historical Firestore campaign orders and wallet balances still need a controlled export/import and reconciliation before the flag can be enabled.


## Legacy Myket receipt safety

Before a device's legacy Firestore wallet is imported into MariaDB, Cloud Run now queries that installation's `myketPurchases` records and imports the purchase-token hashes into `myket_coin_purchases` without crediting coins again. Only after the receipt hashes are present does it create the MariaDB wallet. This protects old restore requests from being credited twice.

During each installation's first wallet migration, Cloud Run now also queries that installation's historical Firestore campaign orders and imports them idempotently into the same SQL table. The new order writer stores all new verified campaign orders in SQL. The admin panel's full historical view is complete only after all relevant installations have completed this migration (or a global export/import has been run).


## Sponsor media storage

The admin panel now uploads images and videos directly to TapNFC through the manager's CSRF-protected session. PHP validates MIME type and size, generates random filenames, stores files under the API's `uploads` directory, and writes an Apache rule that blocks PHP execution and directory listing there. Accepted formats: JPG/PNG/WEBP/GIF up to 10 MB, MP4/WEBM up to 50 MB. Video ads are restricted to the rewarded playback flow.


## Admin order history

The manager panel now runs the hidden installation-wallet migration before subscribing to the SQL-backed Myket campaign order list. It displays imported/new orders and allows status changes (awaiting review, in progress, completed, rejected) through the PHP admin session. The one-time migration marker is stored per installation so a failed legacy import can retry safely without recreating the wallet or duplicating records.


## Database CI

The migration validation workflow now starts a clean MariaDB 10.6 service and applies migrations 001, 002 and 003 in order. It checks that the pricing and social mission seed records exist. This catches SQL syntax and foreign-key/table-order errors before any live database deployment.


## Connectivity resilience: remaining release blocker

The current implementation moves authoritative persistence to TapNFC MariaDB, but the Android client still reaches the wallet/reward/Myket verification gateway through the existing Cloud Run API, and the first legacy identity migration still uses the hidden Firebase anonymous installation UID. Therefore a foreign-internet outage that makes Cloud Run unreachable can still interrupt requests even while TapNFC itself is reachable on the domestic network.

Before claiming full domestic-network/offline resilience, add a direct TapNFC device-token API: exchange the existing anonymous Firebase ID token once for a long-lived signed installation token, then have the app call PHP directly for wallet, rewards, wheel and Myket receipt verification. PHP must validate the initial Firebase token safely (cached Google signing certificates), persist/revoke installation tokens, and verify Myket signatures using the configured public key. Do not remove the existing Firebase identity mapping or change the app's user experience during this transition. This direct-client cutover is a mandatory release gate for the stated outage-resilience goal.
