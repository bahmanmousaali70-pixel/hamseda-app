<?php
declare(strict_types=1);

$base = getenv('TAPNFC_TEST_BASE') ?: 'http://127.0.0.1:8080';
$secret = getenv('REF_ADS_SERVER_SECRET') ?: '';
if (strlen($secret) < 32) throw new RuntimeException('Test server secret is too short.');

function api_post(string $path, array $payload): array {
    global $base, $secret;
    $body = json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    $timestamp = (string)time();
    $signature = hash_hmac('sha256', $timestamp . '.' . $body, $secret);
    $context = stream_context_create(['http' => [
        'method' => 'POST',
        'header' => "Content-Type: application/json\r\nX-Refigho-Timestamp: $timestamp\r\nX-Refigho-Signature: $signature\r\n",
        'content' => $body,
        'ignore_errors' => true,
        'timeout' => 15,
    ]]);
    $raw = file_get_contents($base . $path, false, $context);
    $statusLine = $http_response_header[0] ?? '';
    preg_match('/\s(\d{3})\s/', $statusLine, $m);
    $status = (int)($m[1] ?? 0);
    $data = is_string($raw) ? json_decode($raw, true) : null;
    if ($status < 200 || $status >= 300 || !is_array($data)) {
        throw new RuntimeException("$path returned HTTP $status: " . (is_string($raw) ? substr($raw, 0, 500) : 'no response'));
    }
    return $data;
}

function assert_true(bool $condition, string $message): void {
    if (!$condition) throw new RuntimeException($message);
}

function seed_wallet(string $uid): void {
    $result = api_post('/internal/wallet/commit', [
        'uid' => $uid,
        'expectedVersion' => 0,
        'sourceType' => 'migration',
        'sourceId' => 'ci-seed-' . $uid,
        'state' => [
            'coins' => 100,
            'lastDailyDate' => date('Y-m-d'),
            'adsWatched' => 0,
            'nonce' => bin2hex(random_bytes(12)),
            'recentAdClaims' => [],
            'claimedSocialMissions' => [],
        ],
    ]);
    assert_true(($result['ok'] ?? false) === true, 'Could not seed test wallet.');
}

$uid = 'ci_' . bin2hex(random_bytes(8));
seed_wallet($uid);
$read = api_post('/internal/wallet/read', ['uid' => $uid]);
assert_true(($read['found'] ?? false) === true && (int)$read['wallet']['coins'] === 100, 'Wallet read/commit failed.');

$purchaseHash = hash('sha256', random_bytes(32));
$purchase = [
    'uid' => $uid,
    'sku' => 'ci_coin_pack',
    'coins' => 25,
    'purchaseTokenHash' => $purchaseHash,
    'myketOrderId' => 'ci-order-' . bin2hex(random_bytes(4)),
    'purchaseTime' => (int)(microtime(true) * 1000),
    'receiptSha256' => hash('sha256', 'ci-receipt-' . $purchaseHash),
];
$credit1 = api_post('/internal/wallet/myket-credit', $purchase);
$credit2 = api_post('/internal/wallet/myket-credit', $purchase);
assert_true((int)$credit1['wallet']['coins'] === 125, 'Myket credit did not update the wallet.');
assert_true(($credit2['alreadyCredited'] ?? false) === true && (int)$credit2['wallet']['coins'] === 125, 'Myket retry was not idempotent.');

$adSession = bin2hex(random_bytes(16));
$adTokenHash = hash('sha256', random_bytes(32));
$nowMs = (int)(microtime(true) * 1000);
api_post('/internal/rewards/ads/start', [
    'uid' => $uid, 'sessionId' => $adSession, 'adId' => 'ci-image-ad',
    'mediaType' => 'image', 'rewardCoins' => 50, 'requiredSeconds' => 10,
    'tokenHash' => $adTokenHash, 'minCompleteAt' => $nowMs + 1100, 'expiresAt' => $nowMs + 60000,
]);
usleep(1300000);
$complete1 = api_post('/internal/rewards/ads/complete', ['uid' => $uid, 'sessionId' => $adSession, 'tokenHash' => $adTokenHash]);
$complete2 = api_post('/internal/rewards/ads/complete', ['uid' => $uid, 'sessionId' => $adSession, 'tokenHash' => $adTokenHash]);
assert_true((int)$complete1['wallet']['coins'] === 175, 'Image reward did not credit the wallet.');
assert_true(($complete2['alreadyCompleted'] ?? false) === true && (int)$complete2['wallet']['coins'] === 175, 'Ad completion retry was not idempotent.');

$socialTokenHash = hash('sha256', random_bytes(32));
api_post('/internal/rewards/social/open', ['uid' => $uid, 'missionId' => 'bale_tapnfc', 'tokenHash' => $socialTokenHash]);
api_post('/internal/rewards/social/return', ['uid' => $uid, 'missionId' => 'bale_tapnfc', 'tokenHash' => $socialTokenHash]);
$social1 = api_post('/internal/rewards/social/claim', ['uid' => $uid, 'missionId' => 'bale_tapnfc', 'tokenHash' => $socialTokenHash]);
$social2 = api_post('/internal/rewards/social/claim', ['uid' => $uid, 'missionId' => 'bale_tapnfc', 'tokenHash' => $socialTokenHash]);
assert_true((int)$social1['wallet']['coins'] === 325, 'Social mission reward did not credit 150 coins.');
assert_true(($social2['alreadyClaimed'] ?? false) === true && (int)$social2['wallet']['coins'] === 325, 'Social mission retry was not idempotent.');

$wheelStatus = api_post('/internal/rewards/wheel/status', ['uid' => $uid]);
assert_true(($wheelStatus['enabled'] ?? false) === true, 'Wheel config is not enabled.');
$requestKey = bin2hex(random_bytes(16));
$wheel1 = api_post('/internal/rewards/wheel/spin', ['uid' => $uid, 'requestKey' => $requestKey]);
$wheel2 = api_post('/internal/rewards/wheel/spin', ['uid' => $uid, 'requestKey' => $requestKey]);
assert_true((int)$wheel1['prizeCoins'] >= 50 && (int)$wheel1['prizeCoins'] <= 1000, 'Wheel prize is out of range.');
assert_true(($wheel2['alreadySpun'] ?? false) === true && (int)$wheel2['wallet']['coins'] === (int)$wheel1['wallet']['coins'], 'Wheel retry was not idempotent.');

$videoUid = 'ci_video_' . bin2hex(random_bytes(8));
seed_wallet($videoUid);
$videoSession = bin2hex(random_bytes(16));
$videoTokenHash = hash('sha256', random_bytes(32));
$videoNow = (int)(microtime(true) * 1000);
api_post('/internal/rewards/ads/start', [
    'uid' => $videoUid, 'sessionId' => $videoSession, 'adId' => 'ci-video-ad',
    'mediaType' => 'video', 'rewardCoins' => 50, 'requiredSeconds' => 10,
    'tokenHash' => $videoTokenHash, 'minCompleteAt' => $videoNow + 10000, 'expiresAt' => $videoNow + 45000,
]);
sleep(10);
$progress = api_post('/internal/rewards/ads/progress', [
    'uid' => $videoUid, 'sessionId' => $videoSession, 'tokenHash' => $videoTokenHash, 'elapsedSeconds' => 10,
]);
assert_true((int)($progress['acceptedSeconds'] ?? 0) === 10, 'Video progress was not accepted.');
$videoComplete = api_post('/internal/rewards/ads/complete', ['uid' => $videoUid, 'sessionId' => $videoSession, 'tokenHash' => $videoTokenHash]);
assert_true((int)$videoComplete['wallet']['coins'] === 150, 'Video reward did not credit after progress completion.');

fwrite(STDOUT, "TapNFC internal API integration passed: wallet, Myket idempotency, image/video rewards, social mission, and wheel." . PHP_EOL);
