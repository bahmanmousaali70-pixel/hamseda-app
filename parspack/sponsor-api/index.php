<?php
declare(strict_types=1);

$config = require __DIR__ . '/config.php';
$secure = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off');
session_name($config['session_name'] ?: 'hamseda_sponsor_admin');
session_set_cookie_params(['lifetime'=>0,'path'=>'/','secure'=>$secure,'httponly'=>true,'samesite'=>($secure ? 'None' : 'Strict')]);
session_start();

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
if ($origin !== '' && $config['allowed_origin'] !== '' && hash_equals($config['allowed_origin'], $origin)) {
    header('Access-Control-Allow-Origin: ' . $origin);
    header('Vary: Origin');
    header('Access-Control-Allow-Credentials: true');
}
header('Access-Control-Allow-Headers: Content-Type, X-CSRF-Token');
header('Access-Control-Allow-Methods: GET, POST, PATCH, DELETE, OPTIONS');
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') { http_response_code(204); exit; }

function out(array $data, int $status=200): never {
    http_response_code($status); echo json_encode($data, JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES); exit;
}
function body(): array {
    $raw=file_get_contents('php://input'); $v=json_decode($raw ?: '{}', true);
    if (!is_array($v)) out(['error'=>'بدنه درخواست معتبر نیست.'],400);
    return $v;
}
function strv(array $a,string $k,int $max=1000): string {
    $v=$a[$k]??''; if (!is_string($v)) out(['error'=>"فیلد $k معتبر نیست."],422);
    return trim(mb_substr($v,0,$max));
}
function intv(array $a,string $k,int $min,int $max,int $default=0): int {
    $v=$a[$k]??$default; if (!is_numeric($v)) out(['error'=>"فیلد $k معتبر نیست."],422);
    return max($min,min($max,(int)$v));
}
function urlv(string $v,bool $optional=false): string {
    if ($optional && $v==='') return '';
    if (strlen($v)>1000 || !filter_var($v,FILTER_VALIDATE_URL)) out(['error'=>'نشانی اینترنتی معتبر نیست.'],422);
    $scheme=strtolower((string)parse_url($v,PHP_URL_SCHEME));
    if (!in_array($scheme,['http','https'],true) || parse_url($v,PHP_URL_USER)!==null) out(['error'=>'فقط لینک HTTP یا HTTPS مجاز است.'],422);
    return $v;
}
function admin(): void { if (empty($_SESSION['admin_ok'])) out(['error'=>'ابتدا وارد پنل مدیریت شوید.'],401); }
function csrf(): void {
    $token=$_SERVER['HTTP_X_CSRF_TOKEN']??'';
    if (empty($_SESSION['csrf']) || !is_string($token) || !hash_equals($_SESSION['csrf'],$token)) out(['error'=>'درخواست امنیتی معتبر نیست؛ صفحه را تازه‌سازی کنید.'],419);
}
function adrow(array $r): array {
    return ['id'=>$r['id'],'title'=>$r['title'],'description'=>$r['description'],'imageUrl'=>$r['image_url'],'linkUrl'=>$r['link_url'],
      'rewardCoins'=>(int)$r['reward_coins'],'durationSeconds'=>(int)$r['duration_seconds'],'active'=>(bool)$r['active'],
      'packageTier'=>$r['package_tier'],'placement'=>$r['placement'],'priority'=>(int)$r['priority'],'durationDays'=>(int)$r['duration_days'],
      'expiresAt'=>(int)$r['expires_at'],'brandLabel'=>$r['brand_label'],'bannerWidth'=>(int)$r['banner_width'],
      'bannerHeight'=>(int)$r['banner_height'],'impressions'=>(int)$r['impressions'],'clicks'=>(int)$r['clicks'],
      'createdByUid'=>$r['created_by'],'createdAt'=>strtotime($r['created_at'])*1000,'updatedAt'=>strtotime($r['updated_at'])*1000];
}
try {
    $pdo=new PDO($config['db_dsn'],$config['db_user'],$config['db_password'],[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC]);
} catch(Throwable $e) { error_log('Sponsor DB connection failed: '.$e->getMessage()); out(['error'=>'ارتباط با پایگاه داده برقرار نشد.'],503); }

$method=$_SERVER['REQUEST_METHOD']; $path=parse_url($_SERVER['REQUEST_URI'],PHP_URL_PATH) ?: '/';
$prefix=rtrim(dirname($_SERVER['SCRIPT_NAME']??''),'/'); if ($prefix && str_starts_with($path,$prefix)) $path=substr($path,strlen($prefix));
$path='/'.trim($path,'/'); if ($path==='//') $path='/';

if ($path==='/health' && $method==='GET') out(['ok'=>true,'service'=>'hamseda-sponsor-api']);
if ($path==='/admin/login' && $method==='POST') {
    $b=body(); $u=strv($b,'username',100); $p=$b['password']??'';
    if (!is_string($p) || $config['admin_username']==='' || $config['admin_password_hash']==='' ||
        !hash_equals($config['admin_username'],$u) || !password_verify($p,$config['admin_password_hash'])) {
        usleep(250000); out(['error'=>'نام کاربری یا رمز عبور صحیح نیست.'],401);
    }
    session_regenerate_id(true); $_SESSION['admin_ok']=true; $_SESSION['csrf']=bin2hex(random_bytes(32));
    out(['ok'=>true,'csrfToken'=>$_SESSION['csrf']]);
}
if ($path==='/admin/logout' && $method==='POST') { admin(); csrf(); $_SESSION=[]; session_regenerate_id(true); out(['ok'=>true]); }
if ($path==='/admin/session' && $method==='GET') out(['authenticated'=>!empty($_SESSION['admin_ok']),'csrfToken'=>$_SESSION['csrf']??null]);

if ($path==='/ads' && $method==='GET') {
    $q=$pdo->query("SELECT * FROM sponsor_ads WHERE active=1 AND (expires_at=0 OR expires_at>=UNIX_TIMESTAMP(CURRENT_TIMESTAMP(3))*1000) ORDER BY updated_at DESC");
    out(['ads'=>array_map('adrow',$q->fetchAll())]);
}
if ($path==='/admin/ads' && $method==='GET') { admin(); $q=$pdo->query('SELECT * FROM sponsor_ads ORDER BY updated_at DESC'); out(['ads'=>array_map('adrow',$q->fetchAll())]); }
if ($path==='/admin/ads' && $method==='POST') {
    admin(); csrf(); $b=body(); $id='ad-'.bin2hex(random_bytes(12));
    $title=strv($b,'title',120); $desc=strv($b,'description',300); if (mb_strlen($title)<2||mb_strlen($desc)<2) out(['error'=>'عنوان و توضیح باید حداقل دو حرف داشته باشند.'],422);
    $tier=$b['packageTier']??'standard'; $place=$b['placement']??'today';
    if (!in_array($tier,['starter','standard','featured','exclusive'],true)||!in_array($place,['today','footer','both'],true)) out(['error'=>'تعرفه یا جایگاه معتبر نیست.'],422);
    $days=intv($b,'durationDays',0,365); $expires=intv($b,'expiresAt',0,4102444800000,$days?((int)(microtime(true)*1000)+$days*86400000):0);
    $s=$pdo->prepare('INSERT INTO sponsor_ads (id,title,description,image_url,link_url,reward_coins,duration_seconds,active,package_tier,placement,priority,duration_days,expires_at,brand_label,banner_width,banner_height,created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
    $s->execute([$id,$title,$desc,urlv(strv($b,'imageUrl',1000),true),urlv(strv($b,'linkUrl',1000)),intv($b,'rewardCoins',0,500),intv($b,'durationSeconds',5,60,10),!empty($b['active'])?1:0,$tier,$place,intv($b,'priority',1,10,5),$days,$expires,strv($b,'brandLabel',60),intv($b,'bannerWidth',65,100,100),intv($b,'bannerHeight',80,260,160),'php-admin']);
    out(['ok'=>true,'id'=>$id],201);
}
if (preg_match('#^/admin/ads/([A-Za-z0-9_-]{1,80})$#',$path,$m)) {
    admin(); csrf(); $id=$m[1];
    if ($method==='PATCH') {
        $b=body(); $map=['title'=>'title','description'=>'description','imageUrl'=>'image_url','linkUrl'=>'link_url','rewardCoins'=>'reward_coins','durationSeconds'=>'duration_seconds','active'=>'active','packageTier'=>'package_tier','placement'=>'placement','priority'=>'priority','durationDays'=>'duration_days','expiresAt'=>'expires_at','brandLabel'=>'brand_label','bannerWidth'=>'banner_width','bannerHeight'=>'banner_height','impressions'=>'impressions','clicks'=>'clicks'];
        $sets=[];$vals=[];
        foreach($map as $key=>$col) if(array_key_exists($key,$b)) {
            $v=$b[$key];
            if(in_array($key,['title','description','brandLabel'],true)) $v=strv($b,$key,$key==='title'?120:($key==='description'?300:60));
            elseif($key==='imageUrl') $v=urlv(strv($b,$key,1000),true);
            elseif($key==='linkUrl') $v=urlv(strv($b,$key,1000));
            elseif($key==='active') $v=$v?1:0;
            elseif($key==='packageTier' && !in_array($v,['starter','standard','featured','exclusive'],true)) out(['error'=>'تعرفه معتبر نیست.'],422);
            elseif($key==='placement' && !in_array($v,['today','footer','both'],true)) out(['error'=>'جایگاه معتبر نیست.'],422);
            elseif(in_array($key,['rewardCoins','impressions','clicks'],true)) $v=max(0,min($key==='rewardCoins'?500:PHP_INT_MAX,(int)$v));
            elseif($key==='priority') $v=max(1,min(10,(int)$v));
            elseif($key==='durationDays') $v=max(0,min(365,(int)$v));
            elseif($key==='durationSeconds') $v=max(5,min(60,(int)$v));
            elseif($key==='expiresAt') $v=max(0,(int)$v);
            elseif($key==='bannerWidth') $v=max(65,min(100,(int)$v));
            elseif($key==='bannerHeight') $v=max(80,min(260,(int)$v));
            $sets[]="\x60$col\x60=?";$vals[]=$v;
        }
        if(!$sets) out(['ok'=>true]);
        $vals[]=$id; $s=$pdo->prepare('UPDATE sponsor_ads SET '.implode(',',$sets).',updated_at=CURRENT_TIMESTAMP WHERE id=?');$s->execute($vals);
        if(!$s->rowCount()) { $c=$pdo->prepare('SELECT id FROM sponsor_ads WHERE id=?');$c->execute([$id]);if(!$c->fetch())out(['error'=>'آگهی پیدا نشد.'],404); }
        out(['ok'=>true]);
    }
    if ($method==='DELETE') { $s=$pdo->prepare('DELETE FROM sponsor_ads WHERE id=?');$s->execute([$id]);if(!$s->rowCount())out(['error'=>'آگهی پیدا نشد.'],404);out(['ok'=>true]); }
}

if ($path==='/admin/pricing' && $method==='GET') { admin(); $rows=$pdo->query('SELECT tier,price,duration_days,display_title FROM sponsor_pricing')->fetchAll();$v=[];foreach($rows as $r)$v[$r['tier']]=['price'=>(int)$r['price'],'durationDays'=>(int)$r['duration_days'],'displayTitle'=>$r['display_title']];out(['pricing'=>$v]); }
if ($path==='/admin/pricing' && $method==='PUT') {
    admin();csrf();$b=body();$tiers=['starter','standard','featured','exclusive'];$pdo->beginTransaction();
    try { $s=$pdo->prepare('INSERT INTO sponsor_pricing(tier,price,duration_days,display_title) VALUES(?,?,?,?) ON DUPLICATE KEY UPDATE price=VALUES(price),duration_days=VALUES(duration_days),display_title=VALUES(display_title)');
      foreach($tiers as $t){$x=$b[$t]??null;if(!is_array($x))continue;$price=(int)($x['price']??0);$days=(int)($x['durationDays']??0);$title=trim((string)($x['displayTitle']??''));if($price<1000||$price>1000000000||$days<0||$days>365||$title===''||mb_strlen($title)>60)out(['error'=>'مقادیر تعرفه معتبر نیستند.'],422);$s->execute([$t,$price,$days,$title]);}
      $pdo->commit();
    }catch(Throwable $e){$pdo->rollBack();throw $e;} out(['ok'=>true]);
}
if ($path==='/admin/placements' && $method==='GET') { admin();$s=$pdo->prepare('SELECT setting_value FROM sponsor_settings WHERE setting_key=?');$s->execute(['placements']);$v=$s->fetchColumn();out(['settings'=>$v?json_decode($v,true):['today'=>true,'footer'=>true,'bannerWidth'=>100,'bannerHeight'=>176]]); }
if ($path==='/admin/placements' && $method==='PUT') { admin();csrf();$b=body();$v=['today'=>!empty($b['today']),'footer'=>!empty($b['footer']),'bannerWidth'=>intv($b,'bannerWidth',65,100,100),'bannerHeight'=>intv($b,'bannerHeight',80,260,176)];$s=$pdo->prepare('INSERT INTO sponsor_settings(setting_key,setting_value) VALUES(?,?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)');$s->execute(['placements',json_encode($v)]);out(['ok'=>true]); }
if ($path==='/admin/orders' && $method==='GET') { admin();$rows=$pdo->query('SELECT * FROM myket_campaign_orders ORDER BY created_at DESC')->fetchAll();out(['orders'=>array_map(fn($r)=>['id'=>$r['id'],'orderId'=>$r['order_id'],'uid'=>$r['uid'],'sku'=>$r['sku'],'campaignId'=>$r['campaign_id'],'title'=>$r['title'],'priceLabel'=>$r['price_label'],'durationDays'=>(int)$r['duration_days'],'packageTier'=>$r['package_tier'],'brandName'=>$r['brand_name'],'adTitle'=>$r['ad_title'],'description'=>$r['description'],'targetUrl'=>$r['target_url'],'imageUrl'=>$r['image_url'],'contactName'=>$r['contact_name'],'contactPhone'=>$r['contact_phone'],'status'=>$r['status'],'createdAt'=>strtotime($r['created_at'])*1000],$rows)]); }
if (preg_match('#^/admin/orders/([A-Za-z0-9_-]{1,128})/status$#',$path,$m) && $method==='PATCH') { admin();csrf();$b=body();$st=$b['status']??'';if(!in_array($st,['awaiting_admin_review','in_progress','completed','rejected'],true))out(['error'=>'وضعیت سفارش معتبر نیست.'],422);$s=$pdo->prepare('UPDATE myket_campaign_orders SET status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?');$s->execute([$st,$m[1]]);out(['ok'=>true]); }

if (preg_match('#^/ads/([A-Za-z0-9_-]{1,80})/(impression|click)$#',$path,$m) && $method==='POST') {
    $id=$m[1];$metric=$m[2];$visitor=hash('sha256',($_SERVER['REMOTE_ADDR']??'')."|".($_SERVER['HTTP_USER_AGENT']??'')."|".($_COOKIE['PHPSESSID']??''));
    $pdo->beginTransaction();
    try {
      $q=$pdo->prepare('SELECT active,expires_at FROM sponsor_ads WHERE id=? FOR UPDATE');$q->execute([$id]);$ad=$q->fetch();
      if(!$ad||!(int)$ad['active']||((int)$ad['expires_at']>0&&(int)$ad['expires_at']<(int)(microtime(true)*1000))) { $pdo->rollBack();out(['ok'=>false],404); }
      $q=$pdo->prepare('SELECT id FROM sponsor_ad_metrics WHERE ad_id=? AND metric=? AND visitor_key=? AND created_at>=DATE_SUB(NOW(),INTERVAL 10 SECOND) LIMIT 1');$q->execute([$id,$metric,$visitor]);
      if(!$q->fetch()) { $q=$pdo->prepare('INSERT INTO sponsor_ad_metrics(ad_id,metric,visitor_key) VALUES(?,?,?)');$q->execute([$id,$metric,$visitor]);$col=$metric==='click'?'clicks':'impressions';$u=$pdo->prepare("UPDATE sponsor_ads SET $col=$col+1 WHERE id=?");$u->execute([$id]); }
      $pdo->commit();
    }catch(Throwable $e){$pdo->rollBack();throw $e;}out(['ok'=>true]);
}
out(['error'=>'مسیر API پیدا نشد.'],404);
