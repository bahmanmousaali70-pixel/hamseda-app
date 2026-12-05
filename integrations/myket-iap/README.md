# Refigho Myket IAP

This branch connects the Android Myket Billing SDK to the Refigho coin store.

## Components

- Native Capacitor bridge: `android/app/src/main/java/com/hamseda/app/MyketIapPlugin.java`
- Web purchase orchestration: `src/services/myketIap.ts`
- Coin store UI: `src/components/SponsorTariffView.tsx`
- Server endpoints: `GET /api/myket/catalog`, `POST /api/myket/intent`, `POST /api/myket/verify`
- Durable wallet and purchase ledger: Firestore collections `refighoWallets` and `myketPurchases`

The native bridge uses `ir.myket:billing:2.2`, the Myket Maven repository, and application ID `com.refigho.app`. The public key is injected into the Android build through GitHub Actions secret `MYKET_IAB_PUBLIC_KEY`; it is not committed to the repository.

## Required runtime configuration

Set these environment variables on the existing Cloud Run service (do not create a second service):

- `MYKET_IAB_PUBLIC_KEY`: the exact public key from the Myket developer panel, same value as the GitHub Actions secret.
- `WALLET_SIGNING_SECRET`: a stable random secret with at least 32 characters. Do not rotate it casually; it signs purchase intents and wallet receipts.
- `MYKET_COIN_PACKS`: JSON array containing the exact product IDs (SKU) registered in Myket and the matching coin amounts. Example format only:

```json
[
  {"sku":"REPLACE_WITH_REAL_MYKET_SKU_1","coins":100,"title":"بسته ۱۰۰ سکه"},
  {"sku":"REPLACE_WITH_REAL_MYKET_SKU_2","coins":300,"title":"بسته ۳۰۰ سکه"}
]
```

The example SKU values are placeholders and must be replaced with exact IDs from the Myket console. Register each coin pack as a **consumable one-time in-app product** (not a subscription or non-consumable item). Never publish a pack until its SKU and coin quantity match the Myket product configuration.

The backend refuses to start the Myket checkout until it has successfully read and conditionally written the user's wallet in Firestore, so a missing service-account permission blocks payment before the user is charged. The Cloud Run runtime service account needs Firestore read/write access to the configured database (minimum practical predefined role: `roles/datastore.user`). The server uses Cloud Run Application Default Credentials to access Firestore; no Firebase admin key is stored in the repository. Firestore client rules remain deny-by-default because writes are performed by the trusted server identity.

## Purchase and recovery flow

1. The authenticated app requests a server-generated, user-bound developer payload.
2. The native bridge opens Myket and returns the signed purchase JSON and signature.
3. The backend checks the RSA signature, package name, product ID, purchase state, user-bound developer payload, and configured SKU.
4. The backend atomically creates a purchase-ledger record keyed by a SHA-256 hash of the Myket purchase token and updates the durable wallet in one Firestore commit. A replay of the same token cannot credit coins again.
5. Only after backend confirmation does the app consume the Myket consumable.
6. On opening the coin store, the app queries inventory and retries any purchase that was completed but not yet delivered/consumed. Verification is idempotent.

## Deployment and acceptance checks

The source changes are not enough by themselves. The existing Cloud Run service must be redeployed with the runtime variables and service-account permission above. Then configure real Myket SKUs and test:

- successful purchase adds the configured coin amount;
- the same receipt submitted twice adds coins only once;
- an invalid signature, wrong package, wrong SKU, pending/cancelled purchase, expired payload, or different user's payload is rejected;
- closing the app after payment but before consumption is recovered on next launch;
- wallet balance remains after a Cloud Run restart.

Do not mark the integration release-ready until these checks pass on a real Myket test purchase.
