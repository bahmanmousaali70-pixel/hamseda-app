import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {detectPhotoChainCommand} from '../src/utils/assistantText.ts';

describe('multi-step photo chain by voice', () => {
  it('camera then Instagram story in one utterance', () => {
    const steps = detectPhotoChainCommand('دوربین رو باز کن، عکس بگیر، بعد ببرش اینستاگرام و استوری کن');
    assert.deepEqual(steps?.map((s) => s.kind), ['take_photo', 'share_photo']);
    assert.equal(steps?.[1].mode, 'story');
    assert.equal(steps?.[1].query, 'اینستاگرام');
  });

  it('edit then story, and share to another app', () => {
    const edit = detectPhotoChainCommand('عکس آخر رو سیاه سفید کن و استوری کن');
    assert.deepEqual(edit?.map((s) => s.kind), ['edit_photo', 'share_photo']);
    assert.deepEqual(edit?.[0].ops, ['grayscale']);
    const tg = detectPhotoChainCommand('عکس رو بچرخون بعد بفرست تلگرام');
    assert.deepEqual(tg?.[0].ops, ['rotate90']);
    assert.equal(tg?.[1].query, 'تلگرام');
  });

  it('single share/edit commands work on the last photo', () => {
    assert.equal(detectPhotoChainCommand('عکس رو ببر اینستاگرام')?.[0].kind, 'share_photo');
    assert.equal(detectPhotoChainCommand('استوری کن')?.[0].mode, 'story');
    assert.deepEqual(detectPhotoChainCommand('عکس رو مربع کن')?.[0].ops, ['crop_square']);
  });

  it('never hijacks plain camera, app-open, brightness or questions', () => {
    for (const phrase of [
      'عکس بگیر',
      'دوربین رو باز کن',
      'اینستاگرام رو باز کن',
      'نور صفحه رو روشن تر کن',
      'استوری اینستاگرام چیه',
      'رادیو جوان رو باز کن',
      'ببرم تو اینستا',
      'ببرم توی اینستاگرام',
    ]) {
      assert.equal(detectPhotoChainCommand(phrase), null, phrase);
    }
  });
});
