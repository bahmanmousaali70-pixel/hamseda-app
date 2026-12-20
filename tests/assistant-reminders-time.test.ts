import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {parseReminderRequests, persianNumberWords, spokenClock} from '../src/utils/assistantText.ts';

describe('multi reminders «یادآور بذار»', () => {
  it('registers all three with clean titles', () => {
    const r = parseReminderRequests('برای ساعت هشت صبح یادآور بذار صبحونه آماده کنم، ساعت هشت و نیم یادآور بذار صبحونمو بخورم، ساعت نه یادآور بذار به محمد تماس بگیرم');
    assert.equal(r.length, 3);
    assert.deepEqual(r.map((x) => x.time), ['08:00', '08:30', '09:00']);
    assert.deepEqual(r.map((x) => x.title), ['صبحونه آماده کنم', 'صبحونمو بخورم', 'به محمد تماس بگیرم']);
  });
});

describe('exact pill-reminder sentences from the owner phone', () => {
  const todayKey = () => {
    const d = new Date();
    return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
  };

  it('«برام میذاری ساعت ده و نیم امشب قرصمو بخورم» registers 22:30 tonight', () => {
    const r = parseReminderRequests('برام میذاری ساعت ده و نیم امشب قرصمو بخورم');
    assert.equal(r.length, 1);
    assert.equal(r[0].time, '22:30');
    assert.equal(r[0].title, 'قرصمو بخورم');
    assert.equal(r[0].dateKey, todayKey());
    assert.equal(r[0].spokenLabel, 'امشب ساعت ده و نیم');
  });

  it('«برام یه یادآور بذار برای ساعت ده و نیم امشب قرصمو بخورم» registers 22:30 tonight', () => {
    const r = parseReminderRequests('برام یه یادآور بذار برای ساعت ده و نیم امشب قرصمو بخورم');
    assert.equal(r.length, 1);
    assert.equal(r[0].time, '22:30');
    assert.equal(r[0].title, 'قرصمو بخورم');
    assert.equal(r[0].dateKey, todayKey());
    assert.equal(r[0].spokenLabel, 'امشب ساعت ده و نیم');
  });

  it('tolerates ZWNJ and trigger-after-name variants', () => {
    for (const s of [
      'برام می‌ذاری ساعت ده و نیم امشب قرصمو بخورم؟',
      'یه یادآور برام بذار برای ساعت ده و نیم امشب قرصمو بخورم',
      'میذاری برام ساعت ده و نیم امشب قرصمو بخورم',
    ]) {
      const r = parseReminderRequests(s);
      assert.equal(r.length, 1, s);
      assert.equal(r[0].time, '22:30', s);
      assert.equal(r[0].title, 'قرصمو بخورم', s);
      assert.equal(r[0].dateKey, todayKey(), s);
    }
  });

  it('does not steal plain statements or trigger-less clock mentions', () => {
    assert.deepEqual(parseReminderRequests('ساعت ده و نیم امشب قرصمو بخورم'), []);
    assert.deepEqual(parseReminderRequests('برام میذاری آهنگ پخش کنی'), []);
    assert.deepEqual(parseReminderRequests('امشب ساعت ده و نیم چیکار کنم؟'), []);
  });
});

describe('colloquial time and date words', () => {
  it('speaks clock and Jalali date in words, day first', () => {
    assert.equal(spokenClock(7, 31), 'ساعت هفت و سی و یک دقیقه');
    assert.equal(`${persianNumberWords(28)} آذر ${persianNumberWords(1405)}`, 'بیست و هشت آذر هزار و چهارصد و پنج');
  });
});

describe('owner three-reminder sentence titles stay clean (1.0.1676 screenshot)', () => {
  it('drops trailing «برای» / «و» connectors from titles', () => {
    const r = parseReminderRequests(
      'رفیق برای ساعت 7 صبح یادآور بزار که برم نان بخرم برای ساعت ۱۰ صبح یادآور بزار که برم دنبال خانومم از آرایشگاه بیارمش و ساعت ۶ عصر یادآور بزار که با مادرم تماس بگیرم',
    );
    assert.equal(r.length, 3);
    assert.deepEqual(r.map((x) => x.time), ['07:00', '10:00', '18:00']);
    assert.deepEqual(r.map((x) => x.title), [
      'برم نان بخرم',
      'برم دنبال خانومم از آرایشگاه بیارمش',
      'با مادرم تماس بگیرم',
    ]);
  });
});
