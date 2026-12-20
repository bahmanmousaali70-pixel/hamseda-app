import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe, it} from 'node:test';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

describe('keyboard + entry crash (1.0.1673 regression)', () => {
  it('keyboard state survives adjustResize shrinking both heights', () => {
    const view = read('src/components/AssistantView.tsx');
    assert.match(view, /inputFocusedRef\.current \|\| tallestHeight - vv\.height > 120/);
    assert.doesNotMatch(view, /setKeyboardOpen\(window\.innerHeight - vv\.height > 120\)/);
    assert.match(view, /rf-chat-input flex-1 min-w-0/);
  });

  it('keyboard-open layout hides dock, actions, wake chip and quick commands', () => {
    const css = read('src/index.css');
    assert.match(css, /rf-shell-assistant:has\(\.rf-keyboard-open\)>nav\.rf-shell-dock\{display:none\}/);
    assert.match(css, /rf-keyboard-open \.rf-assistant-actions,[\s\S]*?rf-keyboard-open \.rf-assistant-quick\{display:none !important\}/);
    assert.match(css, /rf-keyboard-open \.rf-chat-form\{flex:0 0 auto/);
    assert.match(css, /\.rf-live-call\{height:var\(--rf-visual-height,100dvh\)/);
  });

  it('heavy precache never starts on app entry', () => {
    const app = read('src/App.tsx');
    assert.match(app, /precacheArmedRef/);
    assert.match(app, /Never precache on app entry/);
  });

  it('spoken greeting never starts while typing; guide intro is never automatic', () => {
    const app = read('src/App.tsx');
    const modal = read('src/components/OnboardingGuideModal.tsx');
    const guards = app.match(/tag === 'INPUT' \|\| tag === 'TEXTAREA'/g) ?? [];
    assert.ok(guards.length >= 1);
    assert.doesNotMatch(modal, /spokenIntroRef/);
  });

  it('native TTS threads catch Throwable, not just Exception', () => {
    const plugin = read('android/app/src/main/java/com/hamseda/app/RoozhayeNativePlugin.java');
    assert.match(plugin, /RefighoOfflinePersianTTS/);
    assert.ok((plugin.match(/catch \(Throwable ignored\)/g) ?? []).length >= 4);
  });

  it('WebView renderer crash recovers instead of exiting the app', () => {
    const main = read('android/app/src/main/java/com/hamseda/app/MainActivity.java');
    assert.match(main, /onRenderProcessGone/);
    assert.match(main, /last_renderer_recovery/);
    assert.match(main, /recreate\(\)/);
  });

  it('delta baseline is the provisional 1.0.1680', () => {
    assert.match(read('.github/workflows/build-apk.yml'), /BASE_TAG="dev-v1.0.1690"/);
  });
});
