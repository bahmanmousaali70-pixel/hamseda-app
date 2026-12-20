import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe, it} from 'node:test';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

describe('موقعیت من آب‌وهوا (رگرسیون 1677)', () => {
  const java = read('android/app/src/main/java/com/hamseda/app/RoozhayeNativePlugin.java');
  const today = read('src/components/TodayEssentials.tsx');

  it('بدون مجوز، پنجره مجوز باز و پس از تأیید همان درخواست ادامه پیدا می‌کند', () => {
    assert.match(java, /@Permission\(alias = "location"/);
    assert.match(java, /requestPermissionForAlias\("location", call, "handleLocationPermissionResult"\)/);
    assert.match(java, /@PermissionCallback\s+private void handleLocationPermissionResult/);
  });

  it('GPS خاموش باشد پنجره فعال‌سازی اندروید باز می‌شود و بعد از برگشت دوباره تلاش می‌کند', () => {
    assert.match(java, /Settings\.ACTION_LOCATION_SOURCE_SETTINGS/);
    assert.match(java, /startActivityForResult\(call, new Intent\(Settings\.ACTION_LOCATION_SOURCE_SETTINGS\), "handleLocationSettingsResult"\)/);
    assert.match(java, /@ActivityCallback\s+private void handleLocationSettingsResult[\s\S]*?fetchCurrentLocation\(call, false\)/);
  });

  it('هم‌زمان از GPS و شبکه می‌خواهد؛ فقط GPS داخل ساختمان تایم‌اوت می‌خورد', () => {
    assert.match(java, /requestLocationUpdates\(LocationManager\.GPS_PROVIDER/);
    assert.match(java, /requestLocationUpdates\(LocationManager\.NETWORK_PROVIDER/);
    assert.doesNotMatch(java, /requestSingleUpdate/);
  });

  it('تازه‌ترین آخرین موقعیت از همه ارائه‌دهنده‌ها و fallback هنگام تایم‌اوت', () => {
    assert.match(java, /PASSIVE_PROVIDER/);
    assert.match(java, /candidate\.getElapsedRealtimeNanos\(\) > lastKnown\.getElapsedRealtimeNanos\(\)/);
    assert.match(java, /staleFallback != null[\s\S]*?resolveLocation\(saved, staleFallback\)/);
  });

  it('خطا انسانی است و پیشوند تکراری ندارد', () => {
    assert.doesNotMatch(java, /گوشی در مهلت تعیین‌شده موقعیت را پیدا نکرد/);
    assert.match(java, /نام شهر را دستی جست‌وجو کن/);
    assert.doesNotMatch(today, /'موقعیت پیدا نشد: '\+message/);
  });

  it('مبنای دلتا نسخه نصب‌شده 1678 است', () => {
    const workflow = read('.github/workflows/build-apk.yml');
    assert.match(workflow, /BASE_TAG="dev-v1\.0\.1678"/);
  });
});
