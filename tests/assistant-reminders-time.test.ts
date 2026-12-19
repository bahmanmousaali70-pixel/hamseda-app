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

describe('colloquial time and date words', () => {
  it('speaks clock and Jalali date in words, day first', () => {
    assert.equal(spokenClock(7, 31), 'ساعت هفت و سی و یک دقیقه');
    assert.equal(`${persianNumberWords(28)} آذر ${persianNumberWords(1405)}`, 'بیست و هشت آذر هزار و چهارصد و پنج');
  });
});
