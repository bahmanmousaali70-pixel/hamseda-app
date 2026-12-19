import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe, it} from 'node:test';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const java = (name: string) => read(`android/app/src/main/java/com/hamseda/app/${name}`);

describe('crash guards (1.0.1669 regression)', () => {
  it('background update worker can never crash the process', () => {
    const worker = java('GithubUpdateWorker.java');
    assert.match(worker, /catch\(Throwable error\)/);
    assert.match(worker, /catch\(Throwable patchError\)/);
    assert.match(worker, /Result\.failure\(\)/);
  });

  it('app launch does not auto-download an update or crash on scheduling', () => {
    const main = java('MainActivity.java');
    assert.doesNotMatch(main, /OneTimeWorkRequest/);
    assert.match(main, /enqueueUniquePeriodicWork/);
    assert.match(main, /catch \(Throwable ignored\)/);
  });

  it('manual delta download rejects on Error instead of crashing', () => {
    const updater = java('RefighoUpdaterPlugin.java');
    assert.match(updater, /catch \(Throwable deltaError\)/);
    assert.match(updater, /asException\(error\)/);
    assert.match(updater, /catch \(Throwable error\)/);
  });

  it('offline TTS warmup failure cannot crash startup', () => {
    const plugin = java('RoozhayeNativePlugin.java');
    assert.match(plugin, /OfflinePersianTts\.ensureDefaultInstalled\(appCtx\);[\s\S]{0,200}catch \(Throwable ignored\)/);
  });

  it('settings changes coalesce native sync and precache work', () => {
    const bridge = read('src/services/nativeAndroidBridge.ts');
    assert.match(bridge, /announceSyncTimer/);
    const speech = read('src/services/speechEngine.ts');
    assert.match(speech, /wakePrecacheInFlight/);
  });

  it('manifest keeps largeHeap for the WebView/native TTS process', () => {
    assert.match(read('android/app/src/main/AndroidManifest.xml'), /android:largeHeap="true"/);
  });
});
