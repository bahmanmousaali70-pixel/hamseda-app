import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe, it} from 'node:test';
import {
  ASSISTANT_CHAT_KEY,
  ASSISTANT_CHAT_MAX,
  loadAssistantChat,
  saveAssistantChat,
} from '../src/services/assistantChatHistory.ts';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

function fakeStorage() {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
}

describe('assistant chat survives tab switches (1.0.1676 regression)', () => {
  it('save then load returns the same conversation', () => {
    const storage = fakeStorage();
    const messages = [
      {id: '1', sender: 'user' as const, text: 'رفیق برای ساعت 7 صبح یادآور بزار که برم نان بخرم', timestamp: '06:19'},
      {id: '2', sender: 'assistant' as const, text: 'ثبت شد رفیق', timestamp: '06:19'},
    ];
    saveAssistantChat(messages, storage);
    assert.ok(storage.store.has(ASSISTANT_CHAT_KEY));
    assert.deepEqual(loadAssistantChat(storage), messages);
  });

  it('caps history and drops malformed entries', () => {
    const storage = fakeStorage();
    const many = Array.from({length: ASSISTANT_CHAT_MAX + 15}, (_, i) => ({
      id: String(i), sender: 'user' as const, text: `پیام ${i}`, timestamp: '06:19',
    }));
    saveAssistantChat(many, storage);
    const loaded = loadAssistantChat(storage);
    assert.equal(loaded.length, ASSISTANT_CHAT_MAX);
    assert.equal(loaded[0].text, 'پیام 15');

    storage.setItem(ASSISTANT_CHAT_KEY, JSON.stringify([{nope: true}, null, 'x', many[0]]));
    assert.deepEqual(loadAssistantChat(storage), [many[0]]);
    storage.setItem(ASSISTANT_CHAT_KEY, 'not json');
    assert.deepEqual(loadAssistantChat(storage), []);
  });

  it('AssistantView restores on mount and persists every change', () => {
    const view = read('src/components/AssistantView.tsx');
    assert.match(view, /loadAssistantChat\(\)/);
    assert.match(view, /saveAssistantChat\(messages\)/);
    // The welcome message is only the empty-history fallback now.
    assert.ok(view.indexOf('loadAssistantChat()') < view.indexOf('welcome-msg'));
  });
});
