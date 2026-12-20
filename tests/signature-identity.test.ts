import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe, it} from 'node:test';
import {normalizeColorMode, normalizeThemeId, SIGNATURE_THEME} from '../src/data/themes.ts';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

describe('هویت یگانه چندبعدی رفیقو — هم‌رنگ آیکن', () => {
  it('هیچ تم دیگری وجود ندارد و مقدارهای قدیمی به هویت یگانه تبدیل می‌شوند', () => {
    for (const old of ['emerald-pearl', 'velvet-night', 'plum-noir', 'nordic-linen', 'espresso-sand', 'light', 'dark', undefined, null, 42]) {
      assert.equal(normalizeThemeId(old), 'refigho-signature');
    }
    assert.equal(SIGNATURE_THEME.label, 'هویت رفیقو');
  });

  it('انتخاب‌گر تم در هیچ صفحه‌ای نیست', () => {
    for (const f of ['src/App.tsx', 'src/components/TopBar.tsx', 'src/components/SyncSettingsView.tsx']) {
      const src = read(f);
      assert.doesNotMatch(src, /APP_THEMES|RF_THEME|showThemeMenu|onSelectTheme|انتخاب پوسته|انتخاب تم|پوسته و تم/);
    }
  });

  it('پالت امضادار تنها پالت برنامه است', () => {
    const css = read('src/index.css');
    assert.doesNotMatch(css, /data-theme="(emerald|velvet|plum|nordic|espresso)/);
    assert.match(css, /--luxury-bg:#04122E/);
    assert.match(css, /--rf-gold:#FF9A1F/);
    assert.match(css, /--rf-accent:#1E7BFF/);
    assert.match(css, /--rf-accent-2:#00D5C8/);
    assert.match(css, /\.rf-hero-frame/);
  });
});

describe('نسخه عمومی: شخصیت رفیقو و نام‌های عمومی', () => {
  it('شخصیت پیش‌فرض ربات آیکن است و عکس دلخواه گزینه می‌ماند', () => {
    const src = read('src/components/RefighoCharacter.tsx');
    assert.match(src, /refigho-character\.jpg/);
    assert.match(src, /if \(photoUrl\)/);
  });
  it('پیش‌فرض‌ها نام شخصی ندارند', () => {
    const app = read('src/App.tsx');
    assert.match(app, /myName: 'من'/);
    assert.match(app, /partnerName: 'همراه'/);
    assert.match(app, /assistantName: 'رفیقو'/);
    for (const f of ['src/components/AssistantView.tsx', 'src/components/TopBar.tsx', 'src/components/TodayView.tsx']) {
      assert.doesNotMatch(read(f), /بهمن|زری/);
    }
  });
});

describe('فقط شب/روز همان هویت آیکنی', () => {
  it('پیش‌فرض شب است و مقدار نامعتبر هم شب می‌شود', () => {
    assert.equal(normalizeColorMode('day'), 'day');
    assert.equal(normalizeColorMode('night'), 'night');
    for (const bad of [undefined, null, '', 'light', 'dark', 42]) assert.equal(normalizeColorMode(bad), 'night');
    assert.match(read('src/App.tsx'), /colorMode: 'night'/);
  });
  it('یک دکمه شب/روز در هدر است و انتخاب ذخیره می‌شود', () => {
    const top = read('src/components/TopBar.tsx');
    assert.match(top, /rf-color-mode-toggle/);
    assert.match(top, /حالت روز/);
    assert.match(top, /حالت شب/);
    const app = read('src/App.tsx');
    assert.match(app, /colorMode: normalizeColorMode\(saved\.colorMode\)/);
    assert.match(app, /classList\.toggle\('dark', colorMode === 'night'\)/);
    assert.match(app, /onToggleColorMode/);
  });
  it('حالت روز همان پالت آیکن است، نه تم تازه', () => {
    const css = read('src/index.css');
    assert.match(css, /:root:not\(\.dark\)/);
    assert.match(css, /--luxury-bg:#EAF4FF/);
    assert.match(css, /--rf-accent:#0F63E6/);
    assert.match(css, /--rf-accent-2:#00A69C/);
    assert.match(css, /--rf-gold:#F07D00/);
  });
});
