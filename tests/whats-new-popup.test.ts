import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {readFileSync} from 'node:fs';
import {LATEST_WHATS_NEW, WHATS_NEW_ENTRIES, shouldShowWhatsNew} from '../src/data/whatsNew.ts';

const app = readFileSync('src/App.tsx', 'utf8');
const modal = readFileSync('src/components/WhatsNewModal.tsx', 'utf8');

describe('whats-new popup after update', () => {
  it('shows once to an existing user who has not seen this update', () => {
    assert.equal(shouldShowWhatsNew(null, true), true);
    assert.equal(shouldShowWhatsNew('some-older-update', true), true);
  });

  it('does not come back after فهمیدم until the entry changes', () => {
    assert.equal(shouldShowWhatsNew(LATEST_WHATS_NEW.id, true), false);
  });

  it('fresh install gets onboarding first, not the popup', () => {
    assert.equal(shouldShowWhatsNew(null, false), false);
    assert.ok(app.includes('localStorage.setItem(WHATS_NEW_SEEN_KEY, LATEST_WHATS_NEW.id)'));
  });

  it('current entry is plain Persian and covers radio, notification and ads', () => {
    const text = LATEST_WHATS_NEW.items.join(' ');
    assert.ok(LATEST_WHATS_NEW.items.length >= 4);
    assert.ok(text.includes('رادیو'));
    assert.ok(text.includes('نوار اعلان'));
    assert.ok(text.includes('مدیریت تبلیغات'));
    assert.ok(!/[A-Za-z]{4,}/.test(text.replace('VPN', '')));
  });

  it('entries have unique ids so future updates only add text', () => {
    const ids = WHATS_NEW_ENTRIES.map((entry) => entry.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(WHATS_NEW_ENTRIES[0], LATEST_WHATS_NEW);
  });

  it('modal is RTL, readable and has فهمیدم', () => {
    assert.ok(modal.includes('dir="rtl"'));
    assert.ok(modal.includes('فهمیدم'));
    assert.ok(modal.includes('چه چیزهایی تازه شده'));
    assert.ok(app.includes('<WhatsNewModal entry={LATEST_WHATS_NEW} onClose={closeWhatsNew} />'));
  });
});
