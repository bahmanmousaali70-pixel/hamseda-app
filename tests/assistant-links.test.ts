import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe, it} from 'node:test';
import {
  decideLinkCandidate,
  detectLinkCommand,
  linkSearchQueries,
  officialDeepLink,
  scoreLinkCandidates,
} from '../src/utils/assistantLinks.ts';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

describe('باز کردن چت/کانال/گروه/پیج با نام یا آیدی', () => {
  it('آیدی دقیق با دیپ‌لینک رسمی هر پیام‌رسان مستقیم باز می‌شود', () => {
    const cases: [string, string][] = [
      ['چت @bahman_test رو تو تلگرام باز کن', 'https://t.me/bahman_test'],
      ['کانال @tapnfc_ir رو در بله باز کن', 'https://ble.ir/tapnfc_ir'],
      ['گروه آیدی family_group رو تو ایتا باز کن', 'https://eitaa.com/family_group'],
      ['کانال @news_channel روبیکا رو باز کن', 'https://rubika.ir/news_channel'],
      ['پیج @ghomayshi رو تو اینستاگرام باز کن', 'https://www.instagram.com/ghomayshi/'],
      ['اینستاگرام پیج ghomayshi رو باز بکن', 'https://www.instagram.com/ghomayshi/'],
    ];
    for (const [phrase, url] of cases) {
      const intent = detectLinkCommand(phrase);
      assert.equal(intent?.url, url, phrase);
      assert.equal(intent?.needsSearch, undefined, phrase);
    }
  });

  it('اسم تنها حدس زده نمی‌شود؛ رفیقو خودش جست‌وجو می‌کند', () => {
    const cases: [string, string, string][] = [
      ['اینستاگرام پیج سیاوش قمیشی رو باز بکن', 'instagram', 'سیاوش قمیشی'],
      ['پیج سیاوش قمیشی رو تو اینستاگرام باز کن', 'instagram', 'سیاوش قمیشی'],
      ['چت محمد رو تو تلگرام باز کن', 'telegram', 'محمد'],
      ['کانال اخبار فوری رو در ایتا باز کن', 'eitaa', 'اخبار فوری'],
      ['گروه خانواده رو تو بله باز کن', 'bale', 'خانواده'],
      ['کانال ورزشی رو در روبیکا باز کن', 'rubika', 'ورزشی'],
      ['شهر چاپ آنلاین رو تو تلگرام باز کن', 'telegram', 'شهر چاپ آنلاین'],
      ['گروه چاپ پرتو رو تو بله باز کن', 'bale', 'چاپ پرتو'],
      ['کانال شهر چاپ آنلاین رو در بله باز کن', 'bale', 'شهر چاپ آنلاین'],
    ];
    for (const [phrase, platform, name] of cases) {
      const intent = detectLinkCommand(phrase);
      assert.equal(intent?.platform, platform, phrase);
      assert.equal(intent?.name, name, phrase);
      assert.equal(intent?.needsSearch, true, phrase);
      assert.equal(intent?.url, undefined, phrase);
    }
  });

  it('باز کردن خود برنامه و ارسال پیام با این قابلیت قاطی نمی‌شود', () => {
    for (const phrase of [
      'تلگرام رو باز کن',
      'اینستاگرام رو باز کن',
      'بله',
      'به محمد تو تلگرام پیام بده',
      'یادم بنداز پیج سیاوش قمیشی رو باز کنم',
    ]) {
      const intent = detectLinkCommand(phrase);
      assert.ok(!intent?.url && !intent?.needsSearch, phrase);
    }
  });

  it('مثال سیاوش قمیشی: پیج رسمی تیک‌دار بر فن‌پیج و مشابه‌ها برنده می‌شود', () => {
    const intent = detectLinkCommand('اینستاگرام پیج سیاوش قمیشی رو باز بکن')!;
    const candidates = scoreLinkCandidates(intent, [
      {title: 'Siavash Ghomayshi fan page (@ghomayshi.fans) • Instagram', url: 'https://www.instagram.com/ghomayshi.fans/', snippet: 'فن پیج طرفداران سیاوش قمیشی'},
      {title: 'سیاوش قمیشی | صفحه رسمی (@ghomayshi) • Instagram', url: 'https://www.instagram.com/ghomayshi/', snippet: 'پیج رسمی و تیک‌دار سیاوش قمیشی'},
      {title: 'Ghomayshi music (@ghomayshi.music) • Instagram', url: 'https://www.instagram.com/ghomayshi.music/', snippet: 'آهنگ‌های قمیشی'},
    ]);
    const decision = decideLinkCandidate(candidates);
    assert.equal(decision.open?.username, 'ghomayshi');
    assert.equal(decision.open?.url, 'https://www.instagram.com/ghomayshi/');
    assert.equal(decision.ask, undefined);
  });

  it('چند گزینه شبیه بدون اطمینان: می‌پرسد و هیچ‌کدام را باز نمی‌کند', () => {
    const intent = detectLinkCommand('کانال اخبار رو تو تلگرام باز کن')!;
    const candidates = scoreLinkCandidates(intent, [
      {title: 'اخبار (@akhbar_one)', url: 'https://t.me/akhbar_one', snippet: 'کانال اخبار'},
      {title: 'اخبار (@akhbar_two)', url: 'https://t.me/akhbar_two', snippet: 'کانال اخبار'},
    ]);
    const decision = decideLinkCandidate(candidates);
    assert.equal(decision.open, undefined);
    assert.equal(decision.ask?.length, 2);
  });

  it('نتیجه‌ای نیست: هیچ آیدی‌ای ساخته نمی‌شود', () => {
    const intent = detectLinkCommand('پیج یک نفر ناشناس رو تو اینستاگرام باز کن')!;
    assert.deepEqual(decideLinkCandidate(scoreLinkCandidates(intent, [])), {});
    assert.deepEqual(decideLinkCandidate(scoreLinkCandidates(intent, [
      {title: 'پست اینستاگرام', url: 'https://www.instagram.com/p/ABC123/', snippet: ''},
    ])), {});
  });

  it('دایرکت اینستاگرام باز می‌شود و ارسال نهایی با کاربر است', () => {
    const inbox = detectLinkCommand('دایرکت اینستاگرام رو باز کن');
    assert.equal(inbox?.url, 'https://www.instagram.com/direct/inbox/');
    assert.match(inbox?.note || '', /با خودته/);
    const named = detectLinkCommand('دایرکت سیاوش قمیشی رو باز کن');
    assert.equal(named?.platform, 'instagram');
    assert.equal(named?.name, 'سیاوش قمیشی');
    assert.equal(named?.needsSearch, true);
    const follow = detectLinkCommand('پیج سیاوش قمیشی رو تو اینستاگرام دنبال کن');
    assert.equal(follow?.needsSearch, true);
    assert.match(follow?.note || '', /دنبال‌کردنش/);
  });

  it('جست‌وجوی رفیقو رسمی بودن را هدف می‌گیرد', () => {
    const intent = detectLinkCommand('اینستاگرام پیج سیاوش قمیشی رو باز بکن')!;
    const queries = linkSearchQueries(intent);
    assert.match(queries[0], /site:instagram\.com/);
    assert.match(queries[1], /رسمی/);
    assert.equal(officialDeepLink('bale', '@tapnfc'), 'https://ble.ir/tapnfc');
  });
});

describe('سایت نام‌برده و جست‌وجوی گوگل', () => {
  it('سایت شناخته‌شده و دامنه صریح مستقیم باز می‌شود', () => {
    assert.equal(detectLinkCommand('سایت دیجی کالا رو باز کن')?.url, 'https://www.digikala.com/');
    assert.equal(detectLinkCommand('سایت tapnfc.ir رو باز کن')?.url, 'https://tapnfc.ir/');
    assert.equal(detectLinkCommand('برو به سایت آپارات')?.url, 'https://www.aparat.com/');
  });

  it('سایت ناشناخته حدس زده نمی‌شود؛ جست‌وجو و بررسی می‌شود', () => {
    const intent = detectLinkCommand('سایت فروشگاه محله رو باز کن');
    assert.equal(intent?.needsSearch, true);
    assert.equal(intent?.url, undefined);
    const candidates = scoreLinkCandidates(intent!, [
      {title: 'فروشگاه محله | سایت رسمی', url: 'https://mahalle-shop.ir/about', snippet: 'سایت رسمی فروشگاه محله'},
      {title: 'فروشگاه محله در اینستاگرام', url: 'https://www.instagram.com/mahalle.shop/', snippet: ''},
    ]);
    assert.equal(decideLinkCandidate(candidates).open?.url, 'https://mahalle-shop.ir/');
  });

  it('جست‌وجوی صریح گوگل در مرورگر باز می‌شود', () => {
    assert.equal(
      detectLinkCommand('تو گوگل سرچ کن قیمت طلا')?.url,
      'https://www.google.com/search?q=' + encodeURIComponent('قیمت طلا'),
    );
    assert.equal(
      detectLinkCommand('قیمت طلا رو تو گوگل جستجو کن')?.query,
      'قیمت طلا',
    );
    assert.match(detectLinkCommand('گوگل کن آب و هوای مشهد')?.url || '', /google\.com\/search/);
  });
});

describe('اتصال موتور و ایمنی', () => {
  it('قبل از باز شدن، کوتاه و نرم اعلام می‌شود و گزینه مبهم پرسیده می‌شود', () => {
    const engine = read('src/services/assistantEngine.ts');
    const view = read('src/components/AssistantView.tsx');
    assert.match(engine, /resolveNamedLink/);
    assert.match(engine, /awaiting_link_choice/);
    assert.match(engine, /پیداش کردم/);
    assert.match(engine, /نمی‌خوام اشتباه باز کنم/);
    assert.match(view, /result\.action === 'open_url'/);
    assert.match(view, /awaiting_link_choice/);
  });

  it('بدون Accessibility و مجوز تازه؛ فقط دیپ‌لینک رسمی', () => {
    const links = read('src/utils/assistantLinks.ts');
    assert.doesNotMatch(links, /AccessibilityService|requestPermissions/);
    assert.match(links, /https:\/\/t\.me\//);
    assert.match(links, /https:\/\/ble\.ir\//);
    assert.match(links, /https:\/\/eitaa\.com\//);
    assert.match(links, /https:\/\/rubika\.ir\//);
    assert.match(links, /https:\/\/www\.instagram\.com\//);
  });

  it('جست‌وجوی بومی لینک و توضیح نتیجه را برمی‌گرداند', () => {
    const helper = read('android/app/src/main/java/com/hamseda/app/NativeWebSearchHelper.java');
    assert.match(helper, /links\.toString\(\)/);
    assert.match(helper, /"snippet"/);
    assert.match(helper, /linkLookup/);
  });

  it('مبنای دلتا فعلاً 1680 است', () => {
    assert.match(read('.github/workflows/build-apk.yml'), /BASE_TAG="dev-v1\.0\.1686"/);
  });
});
