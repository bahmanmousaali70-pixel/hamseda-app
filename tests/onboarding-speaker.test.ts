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

  it('معرفی صوتی فقط با دکمه کاربر، با قطع صدا و خاموش‌کردن سخنگو', () => {
    assert.match(modal, /INTRO_SPOKEN/);
    assert.match(modal, /سخنگوی راهنما:/);
    assert.match(modal, /قطع صدا/);
    assert.match(modal, /refigho_setup_speaker_v1/);
    assert.match(modal, /فعلاً رد کن/);
  });

  it('برنامه صدا را به راهنما وصل و قطع فوری را فراهم می‌کند', () => {
    assert.match(app, /onSpeakText=\{handleOnboardingSpeakText\}/);
    assert.match(app, /const handleOnboardingSpeakText = useCallback/);
    assert.match(app, /onStopSpeaking=\{handleStopSpeaking\}/);
    assert.match(app, /const handleStopSpeaking/);
    // معرفی طولانی قدیمیِ یک‌باره دیگر نیست؛ توضیح گام‌به‌گام جای آن است.
    assert.doesNotMatch(app, /refigho_setup_intro_spoken_v1/);
  });
});

describe('رگرسیون تکرار خودکار سخنگوی راهنما (1677)', () => {
  const modal = read('src/components/OnboardingGuideModal.tsx');
  const engine = read('src/services/speechEngine.ts');

  it('در باز شدن راهنما هیچ پخش خودکاری نیست', () => {
    assert.doesNotMatch(modal, /spokenIntroRef/);
    assert.doesNotMatch(modal, /window\.setTimeout\(\(\) => \{[^}]*speak\('intro'/);
  });

  it('فقط وقتی راهنما باز است و با replace پخش می‌شود تا در صف نماند', () => {
    assert.match(modal, /if \(!openRef\.current \|\| !speakerEnabled\) return;/);
    assert.match(modal, /onSpeakText\(text, title, true\)/);
  });

  it('بستن یا حذف راهنما صدا را قطع می‌کند', () => {
    assert.match(modal, /wasOpenRef\.current = false;\s+stopSpeaking\(\);/);
    assert.match(modal, /useEffect\(\(\) => \(\) => \{\s+if \(wasOpenRef\.current\) onStopSpeaking\(\);/);
  });

  it('قطع صریح، گفته‌های در صف را هم لغو می‌کند', () => {
    assert.match(engine, /speechCancelGeneration\+\+/);
    assert.match(engine, /cancelGenerationAtEnqueue !== speechCancelGeneration/);
    // توقف‌های داخلی موتور نباید صف جمله‌های بعدی را لغو کنند.
    assert.equal((engine.match(/stopAllSpeech\(false\)/g) || []).length, 2);
  });
});
