import assert from 'node:assert/strict';
import {describe, it, beforeEach} from 'node:test';
import {
  findLearnedExpression,
  forgetLearnedExpressions,
  generateSimilarPhrasings,
  learnExpression,
  loadLearnedExpressions,
} from '../src/services/assistantLearning.ts';

const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};

describe('hidden on-device expression learning', () => {
  beforeEach(() => store.clear());

  it('generates several similar dialogues for one request', () => {
    const variants = generateSimilarPhrasings('اینستاگرام رو باز کن');
    assert.ok(variants.length >= 3);
    assert.ok(variants.some((v) => v.includes('واز کن')));
    const reminder = generateSimilarPhrasings('یادآور بذار ساعت ده قرصمو بخورم');
    assert.ok(reminder.some((v) => v.includes('یادم بنداز')));
  });

  it('learns the user dialect phrase and replays a similar one', () => {
    assert.equal(learnExpression('ببرم تو اینستا', 'اینستاگرام رو باز کن', 'open_app'), true);
    assert.equal(findLearnedExpression('ببرم تو اینستا')?.canonical, 'اینستاگرام رو باز کن');
    assert.equal(findLearnedExpression('ببرم توی اینستا')?.canonical, 'اینستاگرام رو باز کن');
  });

  it('never replays when the number slot differs', () => {
    learnExpression('ساعت ده یادم بنداز قرصمو بخورم', 'یادآور بذار ساعت ده قرصمو بخورم', 'add_reminders');
    assert.equal(findLearnedExpression('ساعت ده یادم بنداز قرصمو بخورم')?.action, 'add_reminders');
    assert.equal(findLearnedExpression('ساعت یازده یادم بنداز قرصمو بخورم'), null);
  });

  it('never learns answers, search, downloads or raw URLs', () => {
    for (const action of ['answer', 'web_search', 'download_url', 'open_url']) {
      assert.equal(learnExpression('یه چیزی بگو', 'یه چیزی بگو', action), false);
    }
    assert.equal(loadLearnedExpressions().length, 0);
  });

  it('counts repeats, dedupes and forgets on request', () => {
    learnExpression('چراغ رو روشن کن', 'چراغ قوه را روشن کن', 'flashlight_on');
    learnExpression('چراغ رو روشن کن', 'چراغ قوه را روشن کن', 'flashlight_on');
    assert.equal(loadLearnedExpressions().length, 1);
    assert.equal(loadLearnedExpressions()[0].count, 2);
    assert.equal(forgetLearnedExpressions('چراغ'), 1);
    assert.equal(loadLearnedExpressions().length, 0);
  });

  it('unrelated phrases do not match', () => {
    learnExpression('ببرم تو اینستا', 'اینستاگرام رو باز کن', 'open_app');
    assert.equal(findLearnedExpression('امروز هوا چطوره'), null);
    assert.equal(findLearnedExpression('رادیو'), null);
  });
});
