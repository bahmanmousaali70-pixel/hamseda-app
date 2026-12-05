# Refigho Myket IAP — Handover & Reimplementation Checklist

Date: 2026-12-06
Repository: `bahmanmousaali70-pixel/hamseda-app`
Inspected branch: `feature/refigho-myket-iap-1174`
Production branch `main` is protected by project instruction and MUST NOT be changed during this work.

## Purpose
Preserve the investigation and implementation requirements so the Myket coin-purchase integration can be ported to a clean branch based on the Myket production `main` without repeating discovery. This document is a handover record, not proof of a successful live payment.

## Cloud Run / Firebase findings
- Cloud Run service: `hamseda-app`
- Region: `europe-west2`
- Project: `modified-transport-wv0ns`
- Firestore database ID from repo config: `ai-studio-9bcc4e44-8b56-4391-8b8a-8902ce85c9ad`
- Runtime service account: default compute service account
- IAM role confirmed by user screenshot: `Cloud Datastore User` (also Cloud SQL Client and Firebase SQL Connect API Data Admin Beta). Do not add IAM roles without a demonstrated need.
- Cloud Run environment variables shown by user before payment configuration: `SQL_DB_NAME`, `GEMINI_API_KEY`, `APP_URL`.
- User then added `MYKET_IAB_PUBLIC_KEY` and `WALLET_SIGNING_SECRET` in Cloud Run. Presence/values were not independently verified after addition.
- `MYKET_COIN_PACKS` is optional; current server code has four defaults.
- No Cloud Run deployment or live service change was performed in this investigation.
- A Gemini API key was exposed in chat; treat it as compromised and rotate it. Never copy it into this document or source control.
- The wallet signing secret previously shown in chat is not suitable as a production secret; replace it with a fresh high-entropy secret generated privately, store only in Cloud Run/secret storage, and keep it stable after deployment. Never write secret values in repo or chat.

## Myket product identifiers
- `refigho_coins_100` → 100 coins
- `refigho_coins_300` → 300 coins
- `refigho_coins_700` → 700 coins
- `refigho_coins_1500` → 1500 coins
Prices must be read from Myket product details; do not hardcode suggested prices.
The user has already configured GitHub Actions secret `MYKET_IAB_PUBLIC_KEY`; do not ask them to recreate it. GitHub Actions injection does not configure Cloud Run's server environment.

## Inspected implementation on `feature/refigho-myket-iap-1174`
Files inspected:
- `server.ts`
- `src/services/myketIap.ts`
- `android/app/src/main/java/com/hamseda/app/MyketIapPlugin.java`
- `android/app/build.gradle`
- `.github/workflows/build-apk.yml`

Existing implementation includes:
- Catalog endpoint `GET /api/myket/catalog`
- Authenticated intent endpoint `POST /api/myket/intent`
- Authenticated receipt verification endpoint `POST /api/myket/verify`
- Firebase identity-token lookup before user-specific purchase operations
- RSA-SHA1 receipt signature verification using the Myket public key
- Firestore persistence for wallet and purchase-token hash
- Atomic Firestore commit with preconditions to avoid duplicate credit
- Android Billing SDK integration via `ir.myket:billing:2.2`
- Client purchase recovery/inventory query and consume-after-server-verification flow
- Default catalog of the four product IDs above
- GitHub Actions build workflow injects `MYKET_IAB_PUBLIC_KEY` into the Android build; Gradle sets `BuildConfig.IAB_PUBLIC_KEY`.

## Critical checks before production
1. Confirm server HMAC signing key is mandatory and stable. Historical code had a dangerous fallback to a fresh random key when `WALLET_SIGNING_SECRET` was absent; remove fallback and fail closed. Current inspected code also has `requireStableMyketConfiguration()`, but inspect all call sites and all HMAC functions to ensure every relevant route enforces it.
2. Inspect the complete intent/verify handlers for payload binding, SKU allowlisting, purchase state, package name, developer payload, user binding, amount/coin mapping, receipt age, and idempotency.
3. Confirm the public key is configured in BOTH places: GitHub Actions for Android client and Cloud Run for server verification.
4. Confirm Cloud Run runtime service account can access the exact non-default Firestore database, not merely a different/default database.
5. Confirm Firestore transaction writes are atomic and retry-safe under concurrent duplicate requests. Test same receipt concurrently and across different users.
6. Confirm purchase is consumed only after server verification and durable wallet credit. Confirm restore/recovery handles failures without losing purchase.
7. Confirm Android plugin registration, manifest declarations, Myket package visibility, applicationId `com.refigho.app`, and billing SDK signatures.
8. Confirm product IDs match Myket console exactly and all four are consumable products.
9. Verify price/title retrieval comes from Myket SKU details, not hardcoded prices.
10. Add automated tests for invalid signature, wrong SKU, missing token, wrong package, reused token, same token across users, Firestore conflict, missing secrets, and recovery/consume failure.

## Branch and release caution
- The inspected branch `feature/refigho-myket-iap-1174` was previously compared with `main` and found to contain approximately 300 commits ahead, including unrelated work. Do NOT merge or release this branch as-is.
- Create a clean feature branch from current production `main`, then port only the required Myket files and minimal dependent changes after reviewing diffs.
- Do not modify `main` until the user explicitly authorizes a reviewed merge.
- Do not deploy Cloud Run or publish an APK until code review, build checks, and Myket response/test are complete.
- User wants a real installable/delta APK where compatible, not an artifact ZIP. Delta eligibility must be verified against the exact installed baseline/signing identity.

## Additional audit findings
- `MainActivity.java` explicitly registers `MyketIapPlugin`.
- `AndroidManifest.xml` declares a package-visibility query for `ir.mservices.market` through the `marketApplicationId` manifest placeholder; verify the merged manifest in the actual release build.
- Server code still defines `WALLET_HMAC_KEY` with a random-process fallback when `WALLET_SIGNING_SECRET` is missing. The Myket intent/verify routes call `requireStableMyketConfiguration()`, but the broader wallet API also uses the same HMAC key. Recommended hardening: fail closed at server startup (or centralize a strict key loader) rather than silently generating a new random key. This is a code-review item; no change has been made.
- Myket verify handler checks product SKU, package name `com.refigho.app`, purchase state, developer payload binding/expiry, RSA receipt signature, and token-based idempotency. End-to-end validation against actual Myket receipts is still required.
- The Firestore purchase-credit path uses an atomic commit with create/update preconditions and retries selected conflict/server statuses. Concurrency tests are still required.
- Client calls server verification before consuming the Myket purchase; restore flow queries inventory and retries pending receipts. Confirm actual SDK behavior and failure recovery on a Myket-installed test device.

## Current status
- IAM role check: confirmed by user screenshot.
- Cloud Run variables: user reports adding `MYKET_IAB_PUBLIC_KEY` and `WALLET_SIGNING_SECRET`; values intentionally not recorded.
- Live deployment: not performed.
- End-to-end Myket purchase: not tested.
- Myket support ticket: awaiting response; revisit after response.
