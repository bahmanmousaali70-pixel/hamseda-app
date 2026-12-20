import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe, it} from 'node:test';
import {planApkUpdate, resumablePartialBytes, type ApkDeltaStep} from '../src/services/updatePlanner.ts';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

function step(baseVersion: string, targetVersion: string, patchSize: number): ApkDeltaStep {
  return {
    baseVersion,
    targetVersion,
    manifestUrl: `https://tapnfc.ir/manifest-${targetVersion}.json`,
    patchUrl: `https://tapnfc.ir/patch-${targetVersion}`,
    patchSize,
    targetSize: 158_988_028,
  };
}

describe('مرکز به‌روزرسانی: دلتای مستقیم/زنجیره‌ای و تأیید دانلود کامل', () => {
  it('رگرسیون اسکرین‌شات: نصب‌شده 1677 و آخرین 1679 با مبنای 1678، زنجیره‌ای می‌شود نه کامل', () => {
    const plan = planApkUpdate('1.0.1677', '1.0.1679', [
      step('1.0.1678', '1.0.1679', 3_918_671),
      step('1.0.1677', '1.0.1678', 4_232_471),
    ]);
    assert.equal(plan.kind, 'delta');
    if (plan.kind !== 'delta') return;
    assert.deepEqual(plan.steps.map(item => `${item.baseVersion}->${item.targetVersion}`), [
      '1.0.1677->1.0.1678',
      '1.0.1678->1.0.1679',
    ]);
    assert.equal(plan.totalPatchSize, 8_151_142);
  });

  it('دلتای مستقیم ارزان‌تر از زنجیره انتخاب می‌شود', () => {
    const plan = planApkUpdate('1.0.1677', '1.0.1679', [
      step('1.0.1677', '1.0.1678', 4_000_000),
      step('1.0.1678', '1.0.1679', 4_000_000),
      step('1.0.1677', '1.0.1679', 5_000_000),
    ]);
    assert.equal(plan.kind, 'delta');
    if (plan.kind !== 'delta') return;
    assert.equal(plan.steps.length, 1);
    assert.equal(plan.totalPatchSize, 5_000_000);
  });

  it('نبود حلقه میانی فقط تأیید دانلود کامل می‌خواهد و خودش کامل را انتخاب نمی‌کند', () => {
    const plan = planApkUpdate('1.0.1677', '1.0.1679', [
      step('1.0.1678', '1.0.1679', 3_918_671),
    ]);
    assert.equal(plan.kind, 'full-confirmation');
    assert.deepEqual(plan.steps, []);
  });

  it('دانلود متوقف کامل قدیمی خودکار ادامه پیدا نمی‌کند', () => {
    const deltaPlan = planApkUpdate('1.0.1677', '1.0.1679', [
      step('1.0.1677', '1.0.1678', 4_232_471),
      step('1.0.1678', '1.0.1679', 3_918_671),
    ]);
    const staleFull = {
      targetVersion: '1.0.1679',
      mode: 'full',
      patchPartBytes: 0,
      fullPartBytes: 314_573, // حدود ۰٫۳ مگابایت اسکرین‌شات
    };
    assert.equal(resumablePartialBytes(staleFull, deltaPlan, false), 0);
    assert.equal(resumablePartialBytes(staleFull, deltaPlan, true), 0);

    const fullPlan = planApkUpdate('1.0.1677', '1.0.1679', []);
    assert.equal(resumablePartialBytes(staleFull, fullPlan, false), 0);
    assert.equal(resumablePartialBytes(staleFull, fullPlan, true), 314_573);

    const pausedDelta = {
      targetVersion: '1.0.1679',
      mode: 'delta',
      patchPartBytes: 1_000_000,
      fullPartBytes: 314_573,
    };
    assert.equal(resumablePartialBytes(pausedDelta, deltaPlan, false), 1_000_000);
  });

  it('مرکز به‌روزرسانی همه مانیفست‌های میانی را می‌خواند و فرمان صوتی کامل را خودکار نمی‌گیرد', () => {
    const center = read('src/components/UpdateCenter.tsx');
    assert.match(center, /relevant\.map\(async item/);
    assert.match(center, /planApkUpdate\(installedVersion, latestVersion, steps\)/);
    assert.match(center, /apkPlan\?\.kind === 'delta'\) void installApk\(false\)/);
    assert.match(center, /بله، دانلود کامل را تأیید می‌کنم/);
    assert.match(center, /resumablePartialBytes\(state, nextPlan, false\)/);
    assert.doesNotMatch(center, /APK کامل به‌صورت خودکار جایگزین می‌شود/);
    assert.doesNotMatch(center, /Math\.max\(state\.patchPartBytes/);
  });

  it('موتور بومی زنجیره را گام‌به‌گام می‌سازد و بدون اجازه سراغ کامل نمی‌رود', () => {
    const plugin = read('android/app/src/main/java/com/hamseda/app/RefighoUpdaterPlugin.java');
    assert.match(plugin, /allowFullDownload/);
    assert.match(plugin, /deltaSteps/);
    assert.match(plugin, /chainSha\.equals\(stepBaseSha\)/);
    assert.match(plugin, /FULL_CONFIRMATION_REQUIRED/);
    assert.match(plugin, /دانلود کامل خودکار شروع نشد/);
    assert.doesNotMatch(plugin, /fall back to the full APK instead of crashing/);
  });

  it('کارگر پس‌زمینه هم فقط مسیر دقیق دلتا را می‌گیرد و کامل دانلود نمی‌کند', () => {
    const worker = read('android/app/src/main/java/com/hamseda/app/GithubUpdateWorker.java');
    assert.match(worker, /No exact delta path from/);
    assert.match(worker, /full APK not downloaded in background/);
    assert.doesNotMatch(worker, /refigho-full\.apk/);
    assert.doesNotMatch(worker, /falling back to full APK/);
  });

  it('مبنای دلتای نسخه بعدی مستقیماً نسخه نصب‌شده 1677 است', () => {
    assert.match(read('.github/workflows/build-apk.yml'), /BASE_TAG="dev-v1\.0\.1677"/);
  });
});
