# Refigho TapNFC wallet, rewards and Myket API contract

This is the implementation contract for the self-hosted cutover. It does not mean the endpoints are already deployed.

## Identity: no user sign-in UI

Ordinary Refigho users do not register or sign in. The current app creates an anonymous Firebase installation identity in the background; it is a pseudonymous device key, not a named user account. Preserve that behavior and do not add a Google sign-in or registration screen.

During the compatibility phase, the existing anonymous UID is the opaque `uid` key in MariaDB. The PHP API exchanges the existing installation proof for a TapNFC-signed device token. Once issued, normal wallet, reward and purchase requests use the TapNFC token, not Firestore. Keep a migration mapping so existing installations retain their balance and purchase history. Do not delete Firebase records until reconciliation is complete.

The separate PHP manager session (`refigho_ads_admin`) is only for the owner entering the advertising admin panel. It is not the end-user identity system.

## Single source of truth

After cutover, MariaDB on TapNFC is authoritative for:

- wallet balance and coin ledger;
- daily bonus, feature spending and reward claims;
- rewarded ad sessions and quota history;
- social mission claims and prize-wheel spins;
- Myket coin purchase fulfillment and campaign orders;
- advertising catalog, placements, settings, pricing and audit log.

Do not keep a second authoritative wallet in Firestore or Cloud Run memory. Client storage is only a cache.

## Device token and wallet

### POST /api/device/bootstrap

Compatibility bootstrap for an existing installation. Verify the current anonymous installation proof, map its UID to `refigho_devices`, and return a signed TapNFC device token. Never accept an arbitrary client UID without validating the migration proof. No user-facing login is shown.

### POST /api/wallet/bootstrap

Resolve the device from the TapNFC token and return the authoritative MariaDB wallet plus a signed display/cache token.

### POST /api/wallet/spend

Request: `{ "feature": "ai_assistant_online" }`

The server validates the feature against its price table, locks the wallet row, checks balance, inserts one unique negative ledger entry, updates balance/version, and commits atomically. The client cannot set the price or balance.

### Wallet credit transaction

All credits (Myket, rewarded ads, social missions, wheel, daily bonus and admin correction) use one database transaction:

1. lock the wallet row with `SELECT ... FOR UPDATE`;
2. check a globally unique `(source_type, source_id)` idempotency key;
3. insert the signed delta into `refigho_wallet_ledger`;
4. update balance and version;
5. commit.

A duplicate source returns the original result and never credits again. A failed transaction must not return success.

## Myket

### GET /api/myket/catalog and GET /api/myket/campaigns

Return the server-owned SKU catalog. Never accept coin amounts or campaign prices from the client.

### POST /api/myket/intent

Validate the SKU and purchase type against the server catalog. For campaign orders, validate and sign the submitted order details. Return a short-lived signed `developerPayload` bound to the installation UID, SKU, purchase type, issue time, expiry and random nonce.

### POST /api/myket/verify

Verify the receipt before fulfillment:

- package name is `com.refigho.app`;
- product SKU matches the server catalog;
- purchase state is purchased;
- purchase developer payload exactly matches the signed intent;
- purchase time falls within the intent validity window;
- Myket RSA signature validates with the configured public key;
- purchase token hash has not been used by another installation.

For coin purchases, atomically insert `myket_coin_purchases`, credit `refigho_wallets`, and add a `myket_coin_purchase` wallet-ledger entry. Store only token and receipt hashes, never raw purchase tokens.

For campaign purchases, insert the order into the existing SQL `myket_campaign_orders` table. This is the same table read by PHP `/admin/orders`; do not write campaign orders to Firestore. Enforce unique purchase-token hash so restore/retry cannot create duplicate orders.

A locally verified receipt may be queued for retry if TapNFC is temporarily unreachable, but coins/order confirmation are not final until the server commits the receipt. If Myket itself is unavailable, a local server cannot authorize a new purchase.

## Rewarded image/video ads

### POST /api/rewards/ads/start

Request: `{ "adId": "..." }`

Load an active rewarded ad from MariaDB. For an image enforce exactly 10 seconds. For video enforce the configured 10–20 second duration (never more than 20). Return a random session ID, one-time token, media URL and required duration. Store only the token hash.

### POST /api/rewards/ads/progress

Request: `{ "sessionId": "...", "token": "...", "elapsedSeconds": 0 }`

Verify device owner, token, expiry and active state. Accept monotonic progress only; reject impossible video jumps and record server receive times. An image session must remain active for the full 10-second server interval.

### POST /api/rewards/ads/complete

Lock the wallet and quota scope. Recheck session state, expiry, progress, rolling quota (maximum 5 completed ads in 24 hours) and minimum 3-hour gap. Atomically mark complete, insert completion and wallet-ledger records, and credit once. Replays never create another credit.

A browser/client cannot cryptographically prove that a human watched every video frame. Heartbeats, monotonic progress, server minimum duration and one-time tokens deter skipping and replay; do not describe them as proof of human attention.

## Social sponsor missions

- `POST /api/rewards/social/open`: create an opaque attempt and return the configured Bale or Instagram URL.
- `POST /api/rewards/social/return`: verify the same installation returned to Refigho.
- `POST /api/rewards/social/claim`: atomically grant 150 coins once per installation per platform.

This verifies opening an external link and returning; it does not verify following or joining.

## Daily prize wheel

- `GET /api/rewards/wheel`: return enabled state, prizes and next eligible time.
- `POST /api/rewards/wheel/spin`: accept a client UUID request key, lock the installation's spin scope, enforce one spin per rolling 24 hours, draw on the server using a cryptographically secure random source, and atomically store spin + wallet ledger + balance.

Default weights total 100%: 50=30%, 100=25%, 150=18%, 250=12%, 500=8%, 750=5%, 1000=2%. Repeated request keys return the same outcome.

## Rollout and release gates

1. Back up MariaDB and apply migrations 002 and 003.
2. Implement PHP device bootstrap, wallet, Myket, and reward endpoints.
3. Import legacy Firestore wallet balances and Myket receipt/order records. Reconcile counts, balances and token hashes.
4. Test parallel spending/crediting, replay, expired sessions, quota boundaries, wheel concurrency and duplicate Myket callbacks.
5. Test manager login cookie persistence and CSRF protection.
6. Only then switch the app client and build an APK with versionCode greater than the installed 1604.
7. Test install/upgrade, Myket test purchases, restore flow, offline/reconnect recovery and admin order visibility before release.

Never publish or submit to Myket while any cutover gate is failing.