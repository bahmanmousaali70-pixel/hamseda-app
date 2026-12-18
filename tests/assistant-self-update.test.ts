import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {detectSelfUpdateCommand} from '../src/utils/assistantText.ts';

describe('self-update voice command', () => {
  it('recognizes update-yourself commands', () => {
    for (const phrase of [
      'رفیقو رو آپدیت کن',
      'رفیقو رو اپدیت کن',
      'خودت رو به‌روزرسانی کن',
      'خودتو آپدیت کن',
      'خودت رو بروزرسانی کن',
      'خودت رو به روز رسانی کن',
      'آپدیتت رو بگیر',
      'آپدیتت رو نصب کن',
      'به‌روزرسانیت رو دانلود کن',
      'آپدیت رفیقو رو بگیر',
      'نسخه جدید رفیقو رو نصب کن',
      'برنامه رو آپدیت کن',
      'آپدیت کن رفیقو رو',
      'رفیقو آپدیتت رو بگیر',
      'لطفا رفیقو رو آپدیت کن',
      'رفیقو رو آپدیت کن لطفا',
      'آپدیت کن',
    ]) {
      assert.equal(detectSelfUpdateCommand(phrase), 'update', phrase);
    }
  });

  it('recognizes open/check update-center commands without auto-install', () => {
    for (const phrase of [
      'مرکز به‌روزرسانی رو باز کن',
      'مرکز آپدیت رو باز کن',
      'برو به مرکز به‌روزرسانی',
      'مرکز بروزرسانی رفیقو رو نشون بده',
      'آپدیت داری',
      'چک کن ببین آپدیت داری',
      'نسخه جدید اومده',
    ]) {
      assert.equal(detectSelfUpdateCommand(phrase), 'open_center', phrase);
    }
  });

  it('never treats other subjects as a self-update', () => {
    for (const phrase of [
      'اخبار رو آپدیت کن',
      'آپدیت هوا چیه',
      'هوا رو آپدیت کن',
      'تلگرام رو آپدیت کن',
      'گوشی رو آپدیت کن',
      'قیمت دلار رو آپدیت کن',
      'آپدیت بازی رو بگیر',
      'یادم بنداز رفیقو رو آپدیت کنم',
      'آپدیت یعنی چی',
      'رفیقو رو باز کن',
      'رادیو جوان رو باز کن',
      'به علی پیامک بده آپدیت کن',
    ]) {
      assert.equal(detectSelfUpdateCommand(phrase), null, phrase);
    }
  });
});
