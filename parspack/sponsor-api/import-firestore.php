<?php
declare(strict_types=1);

// CLI only. Default is a dry run; pass --apply to write into the configured MySQL database.
// php import-firestore.php export.json [--apply]
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
$configFile = __DIR__ . '/config.php';
if (!is_file($configFile)) { fwrite(STDERR, "Missing private config.php\n"); exit(2); }
$config = require $configFile;
$input = $argv[1] ?? '';
$apply = in_array('--apply', $argv, true);
if ($input === '' || !is_file($input)) {
    fwrite(STDERR, "Usage: php import-firestore.php /secure/path/export.json [--apply]\n");
    exit(2);
}
$data = json_decode((string)file_get_contents($input), true);
if (!is_array($data) || ($data['format'] ?? '') !== 'refigho-sponsor-firestore-export-v1') {
    fwrite(STDERR, "Unsupported or invalid export JSON format.\n");
    exit(2);
}
function valueString(array $row, string $key, int $max, string $default=''): string {
    $v = $row[$key] ?? $default;
    if (!is_string($v) && !is_numeric($v)) return $default;
    return mb_substr(trim((string)$v), 0, $max);
}
function valueInt(array $row, string $key, int $min, int $max, int $default=0): int {
    $v = $row[$key] ?? $default;
    if (!is_numeric($v)) return $default;
    return max($min, min($max, (int)$v));
}
function timestampSql(mixed $value): ?string {
    if (!is_numeric($value) || (int)$value <= 0) return null;
    return date('Y-m-d H:i:s', (int)floor((int)$value / 1000));
}
$ads = is_array($data['sponsorAds'] ?? null) ? $data['sponsorAds'] : [];
$orders = is_array($data['myketCampaignOrders'] ?? null) ? $data['myketCampaignOrders'] : [];
$placements = $data['sponsorSettings']['placements'] ?? null;
$pricing = $data['sponsorPricing'] ?? null;
printf("Export: %s | Ads: %d | Orders: %d | Placements: %s | Pricing: %s\n",
    (string)($data['exportedAt'] ?? 'unknown'), count($ads), count($orders),
    is_array($placements) ? 'yes' : 'no', is_array($pricing) ? 'yes' : 'no');
if (!$apply) {
    echo "DRY RUN ONLY — no database writes. Add --apply after reviewing the export and taking a database backup.\n";
    exit(0);
}
try {
    $pdo = new PDO($config['db_dsn'], $config['db_user'], $config['db_password'], [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
    $pdo->beginTransaction();
    $adSql = 'INSERT INTO sponsor_ads
      (id,title,description,image_url,link_url,reward_coins,duration_seconds,active,package_tier,placement,priority,duration_days,expires_at,brand_label,banner_width,banner_height,impressions,clicks,created_by,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON DUPLICATE KEY UPDATE title=VALUES(title),description=VALUES(description),image_url=VALUES(image_url),link_url=VALUES(link_url),
      reward_coins=VALUES(reward_coins),duration_seconds=VALUES(duration_seconds),active=VALUES(active),package_tier=VALUES(package_tier),
      placement=VALUES(placement),priority=VALUES(priority),duration_days=VALUES(duration_days),expires_at=VALUES(expires_at),
      brand_label=VALUES(brand_label),banner_width=VALUES(banner_width),banner_height=VALUES(banner_height),
      impressions=VALUES(impressions),clicks=VALUES(clicks),created_by=VALUES(created_by),updated_at=VALUES(updated_at)';
    $adStmt = $pdo->prepare($adSql);
    $validTiers = ['starter','standard','featured','exclusive'];
    $validPlacements = ['today','footer','both'];
    foreach ($ads as $ad) {
        if (!is_array($ad)) continue;
        $id = valueString($ad, 'id', 80);
        if ($id === '') continue;
        $tier = in_array($ad['packageTier'] ?? '', $validTiers, true) ? $ad['packageTier'] : 'standard';
        $place = in_array($ad['placement'] ?? '', $validPlacements, true) ? $ad['placement'] : 'today';
        $created = timestampSql($ad['createdAt'] ?? null) ?? date('Y-m-d H:i:s');
        $updated = timestampSql($ad['updatedAt'] ?? null) ?? $created;
        $adStmt->execute([
            $id, valueString($ad,'title',120,'آگهی حامی رفیقو'), valueString($ad,'description',300),
            valueString($ad,'imageUrl',1000), valueString($ad,'linkUrl',1000,'https://tapnfc.ir'),
            valueInt($ad,'rewardCoins',0,500), valueInt($ad,'durationSeconds',5,60,10),
            !empty($ad['active']) ? 1 : 0, $tier, $place, valueInt($ad,'priority',1,10,5),
            valueInt($ad,'durationDays',0,365), valueInt($ad,'expiresAt',0,4102444800000),
            valueString($ad,'brandLabel',60), valueInt($ad,'bannerWidth',65,100,100),
            valueInt($ad,'bannerHeight',80,260,160), valueInt($ad,'impressions',0,PHP_INT_MAX),
            valueInt($ad,'clicks',0,PHP_INT_MAX), valueString($ad,'createdByUid',190,'firestore-import'),
            $created, $updated,
        ]);
    }
    if (is_array($placements)) {
        $normalized = [
            'today' => (bool)($placements['today'] ?? true),
            'footer' => (bool)($placements['footer'] ?? true),
            'bannerWidth' => max(65,min(100,(int)($placements['bannerWidth'] ?? 100))),
            'bannerHeight' => max(80,min(260,(int)($placements['bannerHeight'] ?? 176))),
        ];
        $stmt = $pdo->prepare('INSERT INTO sponsor_settings(setting_key,setting_value) VALUES(?,?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)');
        $stmt->execute(['placements', json_encode($normalized, JSON_UNESCAPED_UNICODE)]);
    }
    $orderSql = 'INSERT INTO myket_campaign_orders
      (id,order_id,uid,sku,campaign_id,title,price_label,duration_days,package_tier,brand_name,ad_title,description,target_url,image_url,contact_name,contact_phone,status,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON DUPLICATE KEY UPDATE order_id=VALUES(order_id),uid=VALUES(uid),sku=VALUES(sku),campaign_id=VALUES(campaign_id),
      title=VALUES(title),price_label=VALUES(price_label),duration_days=VALUES(duration_days),package_tier=VALUES(package_tier),
      brand_name=VALUES(brand_name),ad_title=VALUES(ad_title),description=VALUES(description),target_url=VALUES(target_url),
      image_url=VALUES(image_url),contact_name=VALUES(contact_name),contact_phone=VALUES(contact_phone),status=VALUES(status)';
    $orderStmt = $pdo->prepare($orderSql);
    $validStatuses = ['awaiting_admin_review','in_progress','completed','rejected'];
    foreach ($orders as $order) {
        if (!is_array($order)) continue;
        $id = valueString($order, 'id', 128);
        if ($id === '') continue;
        $status = in_array($order['status'] ?? '', $validStatuses, true) ? $order['status'] : 'awaiting_admin_review';
        $orderStmt->execute([
            $id, valueString($order,'orderId',128,$id), valueString($order,'uid',128),
            valueString($order,'sku',128), valueString($order,'campaignId',40), valueString($order,'title',160),
            valueString($order,'priceLabel',80), valueInt($order,'durationDays',0,365),
            valueString($order,'packageTier',20,'standard'), valueString($order,'brandName',100),
            valueString($order,'adTitle',120), valueString($order,'description',1500),
            valueString($order,'targetUrl',1000), valueString($order,'imageUrl',1000),
            valueString($order,'contactName',100), valueString($order,'contactPhone',40),
            $status, timestampSql($order['createdAt'] ?? null) ?? date('Y-m-d H:i:s'),
        ]);
    }
    if (is_array($pricing)) {
        $stmt = $pdo->prepare('INSERT INTO sponsor_pricing(tier,price,duration_days,display_title) VALUES(?,?,?,?) ON DUPLICATE KEY UPDATE price=VALUES(price),duration_days=VALUES(duration_days),display_title=VALUES(display_title)');
        foreach ($validTiers as $tier) {
            $item = $pricing[$tier] ?? null;
            if (!is_array($item)) continue;
            $price = valueInt($item,'price',1000,1000000000);
            $days = valueInt($item,'durationDays',0,365);
            $title = valueString($item,'displayTitle',60);
            if ($price >= 1000 && $title !== '') $stmt->execute([$tier,$price,$days,$title]);
        }
    }
    $pdo->commit();
    printf("Import complete. Ads processed: %d; orders processed: %d. Existing rows with matching IDs were updated; unrelated rows were preserved.\n", count($ads), count($orders));
} catch (Throwable $e) {
    if (isset($pdo) && $pdo->inTransaction()) $pdo->rollBack();
    fwrite(STDERR, "Import failed; transaction rolled back: " . $e->getMessage() . "\n");
    exit(1);
}
