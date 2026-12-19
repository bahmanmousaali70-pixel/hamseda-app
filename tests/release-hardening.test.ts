import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe, it} from 'node:test';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

describe('release hardening', () => {
  it('obfuscates release builds with R8 and keeps reflection entry points', () => {
    const gradle = read('android/app/build.gradle');
    const proguard = read('android/app/proguard-rules.pro');
    assert.match(gradle, /minifyEnabled true/);
    assert.doesNotMatch(gradle, /minifyEnabled false/);
    assert.match(gradle, /debuggable false/);
    assert.match(proguard, /-assumenosideeffects class android\.util\.Log/);
    // PluginMethod is com.getcapacitor.PluginMethod; the annotation-package
    // spelling shipped in 1.0.1669 was a no-op rule.
    assert.match(proguard, /@com\.getcapacitor\.PluginMethod/);
    assert.doesNotMatch(proguard, /@com\.getcapacitor\.annotation\.PluginMethod/);
    assert.match(proguard, /-keep class com\.refigho\.app\.\*\*/);
    assert.match(proguard, /-keep class org\.apache\.commons\.compress\.\*\*/);
    assert.match(proguard, /-keep class androidx\.work\.\*\*/);
    assert.match(gradle, /proguard-android\.txt/);
    assert.doesNotMatch(gradle, /proguard-android-optimize\.txt/);
    assert.match(gradle, /commons-lang3/);
    assert.match(gradle, /commons-io/);
    // GithubUpdateWorker is covered by the whole-package keep above.
    assert.match(proguard, /androidx\.work\.ListenableWorker/);
    assert.match(proguard, /-keep class com\.k2fsa\.sherpa\.onnx\.\*\*/);
    assert.match(proguard, /-keep class org\.vosk\.\*\*/);
  });

  it('drops console logging and source maps from production web bundles', () => {
    const vite = read('vite.config.ts');
    assert.match(vite, /drop: mode === 'production' \? \['console', 'debugger'\]/);
    assert.match(vite, /sourcemap: false/);
  });

  it('builds and verifies a signed AAB next to the store APK', () => {
    const workflow = read('.github/workflows/build-myket-apk.yml');
    assert.match(workflow, /bundleMyketRelease/);
    assert.match(workflow, /jarsigner -verify "\$AAB"/);
    assert.match(workflow, /app-myketRelease\.aab/);
  });

  it('keeps signing material and env secrets out of the repository', () => {
    const gitignore = read('.gitignore');
    for (const pattern of ['*.jks', '*.keystore', '*.p12', '.env*']) {
      assert.ok(gitignore.includes(pattern), `missing gitignore pattern ${pattern}`);
    }
  });
});
