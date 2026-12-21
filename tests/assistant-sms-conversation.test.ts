import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe, it} from 'node:test';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

// Bahman, 2026-12-21: «گاهی جواب نمیده یا داریم صحبت میکنیم متن پیامک میاد
// متن پیامک رو میخونه» — an incoming SMS was read aloud in the middle of a
// live voice conversation, and the assistant sometimes never answered.
describe('sms during assistant conversation', () => {
  it('native announcer defers non-call speech while the conversation is active', () => {
    const svc = read('android/app/src/main/java/com/hamseda/app/CallAnnouncerService.java');
    assert.match(svc, /assistant_conversation_active_until/);
    assert.match(svc, /isAssistantConversationActive/);
    assert.match(svc, /!isCall && isAssistantConversationActive\(appCtx\)/);
    // Deferred speech flushes only when neither a phone call nor the
    // assistant conversation is active, and ending the conversation flushes.
    assert.match(svc, /!isPhoneCallActive\(appCtx\) && !isAssistantConversationActive\(appCtx\)/);
    assert.match(svc, /if \(!active\) flushDeferredAnnouncements\(appCtx\)/);
    // The deadline expires by itself so a dead app cannot hold SMS forever.
    assert.match(svc, /System\.currentTimeMillis\(\) \+ 45000L/);
  });

  it('every SMS/notification entry point goes through the deferring announcer', () => {
    for (const file of [
      'IncomingSmsReceiver.java',
      'KeepAliveForegroundService.java',
      'RefighoNotificationListenerService.java',
      'SmsPromptActionReceiver.java',
    ]) {
      const src = read(`android/app/src/main/java/com/hamseda/app/${file}`);
      assert.match(src, /CallAnnouncerService\.announce/, file);
    }
  });

  it('web layer reports the live conversation with a heartbeat', () => {
    const view = read('src/components/AssistantView.tsx');
    assert.match(view, /callActive \|\| isBusy \|\| isSpeaking \|\| isListeningOnce/);
    assert.match(view, /setAssistantConversationActiveNative\(conversationActive\)/);
    assert.match(view, /setAssistantConversationActiveNative\(true\)/);
    const bridge = read('src/services/nativeAndroidBridge.ts');
    assert.match(bridge, /setAssistantConversationActive\(\{active\}\)/);
    const plugin = read('android/app/src/main/java/com/hamseda/app/RoozhayeNativePlugin.java');
    assert.match(plugin, /public void setAssistantConversationActive\(PluginCall call\)/);
  });

  it('a failed single command answers in clear Persian instead of silence', () => {
    const view = read('src/components/AssistantView.tsx');
    assert.match(view, /این یکی انجام نشد؛ یه بار دیگه بگو/);
    // Repeating a command after silence is not swallowed by dedupe.
    assert.match(view, /nowMs - lastUtteranceRef\.current\.at < 1200 &&\s*\n\s*processingRef\.current/);
  });

  it('a hung or cancelled recognizer can never stick the assistant in listening', () => {
    const bridge = read('src/services/nativeAndroidBridge.ts');
    assert.match(bridge, /زمان گوش دادن تمام شد؛ دوباره بگو/);
    assert.match(bridge, /35000/);
    const plugin = read('android/app/src/main/java/com/hamseda/app/RoozhayeNativePlugin.java');
    assert.match(plugin, /گوش دادن لغو شد/);
    const view = read('src/components/AssistantView.tsx');
    assert.match(view, /صدات رو واضح نگرفتم/);
  });
});
