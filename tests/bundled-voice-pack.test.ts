import assert from 'node:assert/strict';
import {existsSync, readFileSync, statSync} from 'node:fs';
import {describe, it} from 'node:test';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const exists = (path: string) => existsSync(new URL(`../${path}`, import.meta.url));
const size = (path: string) => statSync(new URL(`../${path}`, import.meta.url)).size;

describe('bundled offline voice pack', () => {
  it('ships pre-generated clips inside the app for the pack items', () => {
    const service = read('src/services/bundledVoicePack.ts');
    const bundled = [...service.matchAll(/'(pack-[a-z]-\d)': '(voice-pack\/[^']+)'/g)];
    assert.equal(bundled.length, 8, `expected all 8 bundled clips, got ${bundled.length}`);
    for (const [, id, file] of bundled) {
      assert.ok(exists(`public/${file}`), `${id} file missing: public/${file}`);
      assert.ok(size(`public/${file}`) > 10240, `${id} file suspiciously small`);
      assert.ok(size(`public/${file}`) < 300000, `${id} file too large for bundle`);
    }
  });

  it('installs from the bundle with canonical clip ids, no server generation', () => {
    const view = read('src/components/VoiceLibraryView.tsx');
    assert.match(view, /installBundledVoicePackItem/);
    assert.match(view, /voicePackClipId\(item\)/);
    assert.doesNotMatch(view, /uncachedPackItems[\s\S]{0,200}selectedVoice/);
    const service = read('src/services/bundledVoicePack.ts');
    assert.match(service, /saveAudioClip/);
    assert.match(service, /studioVersion: 4/);
    assert.doesNotMatch(service, /api\/tts/);
  });

  it('online TTS waits long enough and fails with a clear Persian message', () => {
    const engine = read('src/services/speechEngine.ts');
    assert.match(engine, /controller\.abort\(\), 45000\)/);
    assert.match(engine, /ساخت صدای آنلاین طول کشید/);
  });
});
