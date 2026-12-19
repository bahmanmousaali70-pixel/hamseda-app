import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe, it} from 'node:test';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

describe('FileProvider update paths', () => {
  it('covers the persistent APK update folder used by the installer', () => {
    const paths = read('android/app/src/main/res/xml/file_paths.xml');
    const updater = read('android/app/src/main/java/com/hamseda/app/RefighoUpdaterPlugin.java');

    assert.match(updater, /new File\(context\.getFilesDir\(\), "refigho-apk-update"\)/);
    assert.match(paths, /<files-path\s+name="apk_update_files"\s+path="refigho-apk-update\/"\s*\/>/);
  });

  it('keeps background-prepared APKs under a declared cache root', () => {
    const paths = read('android/app/src/main/res/xml/file_paths.xml');
    const worker = read('android/app/src/main/java/com/hamseda/app/GithubUpdateWorker.java');

    assert.match(paths, /<cache-path\s+name="apk_update"\s+path="refigho-apk-update\/"\s*\/>/);
    assert.match(worker, /new File\(new File\(context\.getCacheDir\(\),"refigho-apk-update"\),"background-"/);
    assert.doesNotMatch(worker, /new File\(context\.getCacheDir\(\),"apk-update-"/);
  });
});
