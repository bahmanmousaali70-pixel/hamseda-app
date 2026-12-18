import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {detectOpenAppCommand} from '../src/utils/assistantText.ts';

describe('open app by voice', () => {
  it('recognizes common Iranian apps', () => {
    const cases: [string, string][] = [
      ['رفیق اینستاگرام رو باز کن', 'اینستاگرام'],
      ['اینستاگرام رو باز کن', 'اینستاگرام'],
      ['اینستا رو باز کن', 'اینستاگرام'],
      ['تلگرام رو باز کن', 'تلگرام'],
      ['واتساپ رو باز کن', 'واتساپ'],
      ['روبیکا رو باز کن', 'روبیکا'],
      ['ایتا رو باز کن', 'ایتا'],
      ['بله رو باز کن', 'بله'],
      ['آپارات رو باز کن', 'آپارات'],
      ['دیوار رو باز کن', 'دیوار'],
      ['اسنپ رو باز کن', 'اسنپ'],
      ['اسنپ فود رو باز کن', 'اسنپ‌فود'],
      ['برنامه دیجی کالا رو اجرا کن', 'دیجی‌کالا'],
      ['باز کن واتساپ', 'واتساپ'],
      ['برو تو تلگرام', 'تلگرام'],
      ['همراه بانک ملت رو باز کن', 'همراه بانک ملت'],
      ['بام رو باز کن', 'بام (همراه بانک ملی)'],
      ['بلو رو باز کن', 'بلوبانک'],
      ['instagram رو باز کن', 'اینستاگرام'],
      ['telegram را باز کن', 'تلگرام'],
    ];
    for (const [phrase, display] of cases) {
      assert.equal(detectOpenAppCommand(phrase)?.displayName, display, phrase);
    }
  });

  it('recognizes any other installed app by name', () => {
    assert.equal(detectOpenAppCommand('برنامه فتوشاپ رو باز کن')?.query, 'فتوشاپ');
    assert.equal(detectOpenAppCommand('spotify رو باز کن')?.query, 'spotify');
  });

  it('never launches for other commands', () => {
    for (const phrase of [
      'رادیو جوان رو باز کن',
      'رفیقو رو باز کن',
      'برنامه رو باز کن',
      'مرکز به‌روزرسانی رو باز کن',
      'بخش تنظیمات رو باز کن',
      'یادم بنداز اینستاگرام رو باز کنم',
      'اینستاگرام چیه',
      'به علی پیامک بده اینستاگرام رو باز کن',
      'حالت رانندگی رو باز کن',
      'لیست خرید رو باز کن',
    ]) {
      assert.equal(detectOpenAppCommand(phrase), null, phrase);
    }
  });
});
