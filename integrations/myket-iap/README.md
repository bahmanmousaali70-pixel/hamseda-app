# Refigho Myket IAP bridge

This branch adds the native Myket Billing bridge to Refigho.

- Maven repository: `https://maven.myket.ir`
- SDK dependency: `ir.myket:billing:2.3`
- Application ID: `com.refigho.app`
- Myket package: `ir.mservices.market`
- Public key is injected only through GitHub Actions secret `MYKET_IAB_PUBLIC_KEY`; it is not stored in source control.

The Capacitor plugin exposes setup, inventory, purchase and consume. It also returns store-provided product metadata (including price), so UI prices must never be hardcoded.

If Myket is not installed, the plugin rejects setup and purchase before calling the SDK. This intentionally prevents the SDK's alternate web checkout from opening.

## Required end-to-end delivery sequence

1. Start a purchase with a server-generated, user-bound developer payload.
2. Receive the signed purchase JSON and signature from Myket.
3. Verify the receipt on the backend and record the order ID idempotently.
4. Credit the user's durable wallet exactly once.
5. Consume the Myket consumable only after backend confirmation.
6. Query inventory on app launch and retry any uncompleted receipt delivery.

The purchase UI and durable backend receipt/wallet endpoint must be completed and tested before this branch is release-ready.
