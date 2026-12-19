import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe, it, beforeEach} from 'node:test';
import {
  ASSISTANT_PHOTO_KEY,
  getAssistantPhoto,
  isValidAssistantPhotoDataUrl,
  removeAssistantPhoto,
  setAssistantPhoto,
  squareCropRect,
} from '../src/services/assistantPhoto.ts';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};
(globalThis as any).window = {dispatchEvent: () => true};

const SAMPLE = `data:image/jpeg;base64,${'A'.repeat(400)}`;

describe('assistant gallery photo face', () => {
  beforeEach(() => store.clear());

  it('stores the photo only under its own on-phone key and removes it cleanly', () => {
    assert.equal(getAssistantPhoto(), null);
    assert.equal(setAssistantPhoto(SAMPLE), true);
    assert.equal(store.get(ASSISTANT_PHOTO_KEY), SAMPLE);
    assert.equal(getAssistantPhoto(), SAMPLE);
    removeAssistantPhoto();
    assert.equal(getAssistantPhoto(), null);
    assert.equal(store.has(ASSISTANT_PHOTO_KEY), false);
  });

  it('rejects anything that is not a small image data URL', () => {
    assert.equal(isValidAssistantPhotoDataUrl(SAMPLE), true);
    assert.equal(isValidAssistantPhotoDataUrl('https://example.com/me.jpg'), false);
    assert.equal(isValidAssistantPhotoDataUrl('data:text/html;base64,AAAA'), false);
    assert.equal(isValidAssistantPhotoDataUrl(`data:image/jpeg;base64,${'A'.repeat(800_000)}`), false);
    assert.equal(setAssistantPhoto('not-a-photo'), false);
    assert.equal(getAssistantPhoto(), null);
  });

  it('center-crops square, biased upward for portraits so the face stays', () => {
    assert.deepEqual(squareCropRect(1000, 1000), {sx: 0, sy: 0, side: 1000});
    const portrait = squareCropRect(900, 1600);
    assert.equal(portrait.side, 900);
    assert.equal(portrait.sx, 0);
    assert.ok(portrait.sy < (1600 - 900) / 2, 'portrait crop keeps the upper part (the face)');
    const landscape = squareCropRect(1600, 900);
    assert.deepEqual(landscape, {sx: 350, sy: 0, side: 900});
  });

  it('photo is never part of synced settings or sent to the server', () => {
    const service = read('src/services/assistantPhoto.ts');
    assert.doesNotMatch(service, /fetch\(|pushSettingsToCloud|from '\.\.\/types\/app'/);
    const sync = read('src/services/coupleSyncService.ts');
    assert.doesNotMatch(sync, /assistantPhoto|ASSISTANT_PHOTO/);
    const types = read('src/types/app.ts');
    assert.doesNotMatch(types, /assistantPhoto/);
  });

  it('settings offer gallery pick and delete, presets return to ready faces', () => {
    const top = read('src/components/TopBar.tsx');
    assert.match(top, /انتخاب عکس از گالری/);
    assert.match(top, /حذف عکس/);
    assert.match(top, /accept="image\/\*"/);
    assert.match(top, /فقط روی همین گوشی می‌ماند/);
    // Picking a ready-made face clears the photo (back to the character).
    assert.match(top, /removeAssistantPhoto\(\); onChangeAssistantFace\(id\)/);
  });

  it('assistant page and live call both show the living photo face', () => {
    const view = read('src/components/AssistantView.tsx');
    assert.equal((view.match(/photoUrl=\{assistantPhoto\}/g) || []).length, 2);
    const character = read('src/components/RefighoCharacter.tsx');
    assert.match(character, /rf-photo-face/);
    assert.match(character, /rf2-wave/);
    assert.match(character, /rf2-orbit/);
    assert.match(character, /rf2-eq/);
    const css = read('src/index.css');
    assert.match(css, /\.rf-photo-disc\{[^}]*border-radius:50%/);
    assert.match(css, /\.rf-photo-face\.mood-listening \.rf-photo-disc\{animation:rf2-listen/);
    assert.match(css, /\.rf-photo-face\.mood-speaking \.rf-photo-disc\{animation:rf-photo-talk/);
    assert.match(css, /\.rf-photo-face\.mood-thinking \.rf-photo-disc\{animation:rf2-think/);
    assert.match(css, /\.rf-photo-face\.mood-happy \.rf-photo-disc\{animation:rf3-bounce/);
    // Living arms: gesture / ear / typing / wave around the untouched photo.
    assert.match(character, /rf-photo-arms/);
    assert.match(character, /rf-photo-typing/);
    assert.match(css, /\.rf-photo-face\.mood-speaking \.rf-photo-arm-left\{animation:rf3-gesture-l/);
    assert.match(css, /\.rf-photo-face\.mood-listening \.rf-photo-arm-right\{animation:rf3-ear/);
    assert.match(css, /\.rf-photo-face\.mood-thinking \.rf-photo-arm-left\{animation:rf-photo-type-l/);
    assert.match(css, /\.rf-photo-face\.mood-happy \.rf-photo-arm-right\{animation:rf3-wave-r/);
  });
});
