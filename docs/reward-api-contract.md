# Refigho reward API contract (TapNFC MariaDB)

This document accompanies `database/migrations/002_reward_system.sql`.
It is a server implementation contract, not a claim that these endpoints are already deployed.

## Identity and wallet boundary

- Authenticate every user action with the existing Firebase ID-token verifier used by the wallet API.
- Resolve `uid` from the verified token only. Never accept a uid from request JSON.
- Keep the existing authoritative wallet implementation as the only wallet balance source.
- In the same server operation, reserve/insert the unique `reward_coin_ledger` source key before crediting the wallet. Make retries idempotent. If the wallet and MariaDB cannot participate in one distributed transaction, use a durable pending/credited ledger state and a retryable reconciliation worker; do not return success until credit is confirmed.
- Client localStorage is only a display cache and is never authoritative.

## Rewarded image/video

### POST /api/rewards/ads/start
Request: `{ "adId": "..." }`

Server:
1. Load an active rewarded campaign from `sponsor_ads`; read media type, reward and duration from DB.
2. For images enforce exactly 10 seconds. For videos enforce 10–20 seconds and use the configured media duration (never >20).
3. Check the rolling 24-hour count of completed rows in `sponsor_reward_completions` (maximum 5) and the latest completion (at least 3 hours ago).
4. Create a random session id and high-entropy one-time token. Store only SHA-256(token) in `sponsor_reward_sessions`; set server-side minimum completion time and short expiry.
5. Return session id, raw one-time token, media URL and server-required duration.

### POST /api/rewards/ads/progress
Request: `{ "sessionId": "...", "token": "...", "elapsedSeconds": 0 }`

- Verify Firebase identity, session owner, token hash, active status and expiry.
- Accept monotonic progress only; cap at required duration.
- Record server receive time and progress. For video require regular progress checkpoints and reject impossible jumps.
- For image require the session to remain active through the full 10-second server interval.

### POST /api/rewards/ads/complete
Request: `{ "sessionId": "...", "token": "..." }`

- Lock the user's reward quota rows/transaction scope.
- Re-check completion time, expiry, progress, rolling 24-hour maximum and 3-hour cooldown using database time.
- Atomically mark the session completed and insert one completion row plus one unique ledger source `(rewarded_ad, sessionId)`.
- Credit the authoritative wallet exactly once. Replays return the prior result or a conflict; they never create another credit.

A browser/client cannot cryptographically prove that a human watched every video frame. Heartbeats, monotonic progress, server minimum duration, signed one-time sessions and idempotency deter timer skipping and replay but should not be described as proof of human attention.

## TapNFC social missions

### POST /api/rewards/social/open
Request: `{ "missionId": "bale_tapnfc" | "instagram_tapnfc" }`

Create one attempt with an opaque one-time token and server timestamp. Return the configured target URL and attempt token.

### POST /api/rewards/social/return
Request: `{ "missionId": "...", "attemptToken": "..." }`

Verify owner/token and mark returned. Only then allow claim. This flow verifies an app return after an open attempt; it does not verify channel membership or Instagram follow.

### POST /api/rewards/social/claim
Request: `{ "missionId": "...", "attemptToken": "..." }`

Use a transaction and unique `(uid, mission_id)` claim constraint. Credit 150 coins once for Bale and once for Instagram independently. A second claim for the same platform is rejected/idempotently reported as already claimed.

## Daily prize wheel

### GET /api/rewards/wheel
Return enabled state, prize list and next eligible timestamp for the authenticated user.

### POST /api/rewards/wheel/spin
Request: `{ "requestKey": "<client-generated UUID>" }`

- Lock the user's spin scope and check for a spin in the preceding 24 hours using DB time.
- Read current weights from `prize_wheel_config`; validate that all weights are non-negative and sum to 100.
- Select on the server using a cryptographically secure random source.
- Insert one spin with unique request key, insert the unique ledger credit, and credit the authoritative wallet exactly once.
- Return the prize and updated wallet. A repeated request key must return the original outcome, never reroll.

Default weights: 50=30%, 100=25%, 150=18%, 250=12%, 500=8%, 750=5%, 1000=2%.

## Rollout order

1. Back up MariaDB and run the additive migration.
2. Implement and test the PHP endpoints above against the existing wallet service.
3. Test quota boundaries, parallel requests, replayed tokens, expired sessions, video progress jumps, and one-time social claims.
4. Only then switch the app client to these endpoints. Keep Firestore and the existing Myket campaign order flow unchanged until verified.
