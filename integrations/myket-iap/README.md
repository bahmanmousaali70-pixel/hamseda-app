# Refigho Myket IAP module

This integration is intentionally isolated from the wallet UI and wallet accounting so it can be copied into later Refigho versions.

## Included pieces

- Android dependency: `ir.myket:billing:2.3`
- Maven repository: `https://maven.myket.ir`
- Native Capacitor bridge: `MyketIapPlugin.java`
- TypeScript adapter: `src/services/myketIap.ts`
- SDK keep rules in `android/app/proguard-rules.pro`

## Build configuration

Supply the app-specific public key at build time; do not commit it:

```bash
export MYKET_IAB_PUBLIC_KEY='YOUR_BASE64_PUBLIC_KEY'
```

Alternatively pass `-PMYKET_IAB_PUBLIC_KEY=...` to Gradle. The key is compiled into `BuildConfig.IAB_PUBLIC_KEY`.

The Android application ID must remain exactly `com.refigho.app`. Myket manifest placeholders are configured in the app Gradle file.

## Usage

```ts
import {MyketIap} from './myketIap';

await MyketIap.initialize();
const inventory = await MyketIap.queryInventory({skus: ['YOUR_CONSUMABLE_SKU']});
const receipt = await MyketIap.purchase({
  sku: 'YOUR_CONSUMABLE_SKU',
  developerPayload: 'server-issued-unique-purchase-reference',
});
// Send receipt.originalJson and receipt.signature to the trusted backend.
// Only after server signature/ownership verification and idempotency checks:
// 1. consume the purchase with MyketIap.consume({sku: receipt.sku})
// 2. credit the wallet on the backend exactly once.
```

## Important integration boundary

This bridge never adds coins itself. The wallet backend still needs a dedicated receipt-verification and idempotent fulfillment endpoint. Do not call `consume` before that backend has safely recorded/verified the purchase; otherwise a crash between consume and credit could lose the user's purchase.

## Inventory recovery

Call `initialize` and then `queryInventory` at app startup after the product SKU list is available. Reconcile every returned unconsumed purchase with the backend before consuming it. Keep non-consumable products out of the consume flow.

## Product IDs

SKU identifiers must exactly match the active in-app products configured in the Myket developer console. They are deliberately not guessed or hard-coded in this reusable module.

## Porting to later Refigho versions

Copy these files and the corresponding Gradle / manifest / ProGuard changes. Register `MyketIapPlugin.class` in `MainActivity.onCreate`. Keep the app-specific public key as a build secret/property and reuse the same SKU IDs. The UI can call the TypeScript adapter without knowing Android SDK details.
