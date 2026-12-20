import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {readFileSync} from 'node:fs';
const player = readFileSync('src/components/PersistentMiniPlayer.tsx', 'utf8');
const css = readFileSync('src/index.css', 'utf8');
describe('floating mini player is compact and tidy', () => {
  it('single 62px row above the dock, no second eq row', () => {
    assert.ok(player.includes('h-[62px]'));
    assert.ok(player.includes("bottom: 'calc(92px + env(safe-area-inset-bottom, 0px))'"));
    assert.ok(!player.includes('length: 28'));
    assert.ok(!player.includes('absolute left-2 top-2'));
  });
  it('controls are inline and ordered, close is small', () => {
    assert.ok(player.includes('rf-btn-play h-11 w-11'));
    assert.ok(player.includes('h-7 w-7 items-center justify-center rounded-full'));
  });
  it('rounded card, not a giant pill', () => {
    assert.ok(css.includes('.rf-mini-player{border-radius:20px'));
  });
});
