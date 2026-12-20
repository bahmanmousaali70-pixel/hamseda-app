import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe, it} from 'node:test';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

describe('سخنگوی تنظیمات اولیه', () => {
  const modal = read('src/components/OnboardingGuideModal.tsx');
  const app = read('src/App.tsx');

  it('هر گام توضیح صوتی کوتاه خودش را دارد', () => {
    const spoken = modal.match(/spoken: '/g) || [];
    const steps = modal.match(/id: \d+,\n    title:/g) || [];
    assert.equal(spoken.length, steps.length);
    assert.ok(spoken.length >= 7);
    assert.match(modal, /توضیح صوتی/);
    assert.match(modal, /speak\(step\.id, step\.spoken/);
  });

  it('معرفی صوتی در باز شدن، با قطع صدا و خاموش‌کردن سخنگو', () => {
    assert.match(modal, /INTRO_SPOKEN/);
    assert.match(modal, /سخنگوی راهنما:/);
    assert.match(modal, /قطع صدا/);
    assert.match(modal, /refigho_setup_speaker_v1/);
    assert.match(modal, /فعلاً رد کن/);
  });

  it('برنامه صدا را به راهنما وصل و قطع فوری را فراهم می‌کند', () => {
    assert.match(app, /onSpeakText=\{\(text, title, replace\)/);
    assert.match(app, /onStopSpeaking=\{handleStopSpeaking\}/);
    assert.match(app, /const handleStopSpeaking/);
    // معرفی طولانی قدیمیِ یک‌باره دیگر نیست؛ توضیح گام‌به‌گام جای آن است.
    assert.doesNotMatch(app, /refigho_setup_intro_spoken_v1/);
  });
});
