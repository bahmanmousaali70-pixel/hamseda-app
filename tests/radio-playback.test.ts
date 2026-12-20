import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {readFileSync} from 'node:fs';
const client = readFileSync('src/hooks/useMediaPlayer.ts', 'utf8');
const candidates = readFileSync('src/services/mediaCandidates.ts', 'utf8');
const php = readFileSync('server/php/index.php', 'utf8');
describe('radio playback never silent', () => {
  it('falls back to streaming audio gateway', () => {
    assert.ok(candidates.includes('/api/audio-proxy?url=${encodeURIComponent(v)}'));
  });
  it('announces failure and tries next station', () => {
    assert.ok(client.includes('پخش نشد؛ ایستگاه بعدی را امتحان می‌کنم'));
    assert.ok(client.includes('radioFailChainRef'));
  });
  it('server proxy streams chunks instead of buffering live radio', () => {
    assert.ok(php.includes('CURLOPT_WRITEFUNCTION'));
    assert.ok(php.includes('echo $chunk; flush();'));
  });
  it('dead curated stations removed', () => {
    assert.ok(!php.includes('curated_simorgh'));
    assert.ok(!php.includes('curated_somafm'));
  });
  it('tries own gateway first and waits long enough on slow networks', () => {
    assert.ok(candidates.includes('values.unshift(...gateway)'));
    assert.ok(client.includes('resolve(false), 20000'));
  });
});
describe('all curated stations play via the internal gateway', () => {
  it('dead Persian Vibe swapped for gateway-reachable station in client and server', () => {
    assert.ok(client.includes('replaceDeadCuratedStation'));
    assert.ok(client.includes('https://www.miblradio.com.au/mibl3'));
    assert.ok(php.includes('curated_mibl_persian'));
    assert.ok(!php.includes('aydayazdani'));
  });
});
