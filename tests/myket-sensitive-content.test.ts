import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe, it} from 'node:test';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

describe('myket build sensitive content', () => {
  it('prize wheel modal is gated out of the myket bundle, not just its button', () => {
    const modal = read('src/components/SponsorRewardModal.tsx');
    assert.match(modal, /\{!IS_MYKET_BUILD && \(\s*<PrizeWheelModal/);
    assert.match(modal, /if \(!open \|\| previewOnly \|\| IS_MYKET_BUILD\)/);
  });

  it('myket manifest overlay removes REQUEST_INSTALL_PACKAGES', () => {
    const overlay = read('android/app/src/myketRelease/AndroidManifest.xml');
    assert.match(
      overlay,
      /android\.permission\.REQUEST_INSTALL_PACKAGES"\s+tools:node="remove"/,
    );
  });
});
