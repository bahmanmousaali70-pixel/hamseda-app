import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {describe, it} from 'node:test';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

describe('delete account link', () => {
  it('is removed from settings UI but the page stays for easy return', () => {
    const settings = read('src/components/SyncSettingsView.tsx');
    assert.doesNotMatch(settings, /delete-account\.html/);
    assert.doesNotMatch(settings, /حذف حساب و داده‌ها/);
    assert.match(settings, /privacy-policy\.html/);
    assert.equal(existsSync(new URL('../public/delete-account.html', import.meta.url)), true);
  });

  it('delta baseline is 1690', () => {
    assert.match(read('.github/workflows/build-apk.yml'), /BASE_TAG="dev-v1\.0\.1690"/);
  });
});
