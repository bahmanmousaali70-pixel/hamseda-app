import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe, it} from 'node:test';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

describe('assistant page tidy layout', () => {
  it('wake-word is a compact chip, not a full-width button', () => {
    const view = read('src/components/AssistantView.tsx');
    const css = read('src/index.css');
    assert.match(view, /rf-wake-toggle/);
    assert.match(view, /rf-wake-dot/);
    assert.match(css, /\.rf-wake-wrap\{position:absolute/);
    assert.match(css, /\.rf-wake-toggle\{min-height:34px !important;width:auto !important/);
  });

  it('no separate chat header or quick-command bar takes page space', () => {
    const view = read('src/components/AssistantView.tsx');
    assert.doesNotMatch(view, /گفت‌وگو و اجرای دستورات/);
    assert.doesNotMatch(view, /دستورهای فوری تک‌ضربه‌ای/);
    assert.doesNotMatch(view, /نمایش همه دستورها/);
    // Quick commands live inside the chat card, above the type form.
    assert.ok(view.indexOf('rf-assistant-quick') < view.indexOf('rf-chat-form'));
    assert.ok(view.indexOf('rf-assistant-quick') > view.indexOf('rf-assistant-messages'));
  });

  it('two primary actions share one row and the mic is icon-only', () => {
    const view = read('src/components/AssistantView.tsx');
    const css = read('src/index.css');
    assert.match(css, /\.rf-primary-actions\{display:grid !important;grid-template-columns:1fr 1fr/);
    assert.match(view, /rf-voice-button/);
    assert.match(css, /\.rf-voice-button\{flex:0 0 48px/);
    assert.match(css, /\.rf-chat-input\{flex:1 1 auto;min-width:0;font-size:16px !important/);
  });

  it('page never scrolls; only the conversation and quick grid do', () => {
    const css = read('src/index.css');
    assert.match(css, /\.rf-assistant-messages\{flex:1 1 auto;min-height:0;overflow-y:auto/);
    assert.match(css, /rf-assistant-quick\.rf-open \.rf-quick-grid\{[^}]*overflow-y:auto/);
  });

  it('focusing the type box closes quick commands and opens keyboard layout', () => {
    const view = read('src/components/AssistantView.tsx');
    assert.match(view, /setShowQuick\(false\);\s+setKeyboardOpen\(true\)/);
  });

  it('delta baseline stays the installed 1.0.1674', () => {
    assert.match(read('.github/workflows/build-apk.yml'), /BASE_TAG="dev-v1\.0\.1674"/);
  });
});
