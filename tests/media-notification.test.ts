import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {readFileSync} from 'node:fs';

const read = (path: string) => readFileSync(path, 'utf8');
const service = read('android/app/src/main/java/com/hamseda/app/MediaNotificationService.java');
const plugin = read('android/app/src/main/java/com/hamseda/app/RoozhayeNativePlugin.java');
const bridge = read('src/services/nativeAndroidBridge.ts');
const hook = read('src/hooks/useMediaPlayer.ts');
const manifest = read('android/app/src/main/AndroidManifest.xml');

describe('Android media notification for radio/music', () => {
  it('foreground mediaPlayback service with MediaSession + MediaStyle', () => {
    assert.match(manifest, /MediaNotificationService/);
    assert.match(manifest, /android:foregroundServiceType="mediaPlayback"/);
    assert.ok(service.includes('new MediaSession(this, "RefighoMediaSession")'));
    assert.ok(service.includes('new Notification.MediaStyle()'));
    assert.ok(service.includes('.setShowActionsInCompactView(0, 1, 2)'));
    assert.ok(service.includes('FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK'));
    assert.ok(service.includes('Notification.VISIBILITY_PUBLIC'));
  });

  it('notification carries title, artist, artwork and prev/play/next/stop', () => {
    for (const token of [
      'setContentTitle(title)',
      'setContentText(text)',
      'setLargeIcon(stateArtwork)',
      'METADATA_KEY_ALBUM_ART',
      'R.drawable.ic_media_previous',
      'R.drawable.ic_media_next',
      'R.drawable.ic_media_stop',
      'statePlaying ? R.drawable.ic_media_pause : R.drawable.ic_media_play',
      'PlaybackState.STATE_PLAYING',
      'PlaybackState.STATE_PAUSED',
      'PlaybackState.STATE_BUFFERING',
    ]) {
      assert.ok(service.includes(token), token);
    }
  });

  it('plugin shows/updates/clears it with native playback and forwards controls', () => {
    for (const token of [
      'MediaNotificationService.setControlListener',
      'showNativeMediaNotification(false, true)',
      'showNativeMediaNotification(true, false)',
      'showNativeMediaNotification(false, false)',
      'clearNativeMediaNotification()',
      'public void nativeMediaUpdateNotification(PluginCall call)',
      'public void nativeMediaClearNotification(PluginCall call)',
      'notifyListeners("nativeMediaControl", event)',
      'requestNativeMediaAudioFocus()',
      'ACTION_AUDIO_BECOMING_NOISY',
    ]) {
      assert.ok(plugin.includes(token), token);
    }
  });

  it('bridge and hook sync metadata and handle notification controls', () => {
    for (const token of [
      'export async function nativeMediaUpdateNotification',
      'export async function nativeMediaClearNotification',
      'export async function addNativeMediaControlListener',
      "addListener('nativeMediaControl'",
    ]) {
      assert.ok(bridge.includes(token), token);
    }
    for (const token of [
      'mediaNotificationMetadata(track, \'music\')',
      'mediaNotificationMetadata(station, \'radio\')',
      'void nativeMediaUpdateNotification({',
      'void nativeMediaClearNotification()',
      'addNativeMediaControlListener((event) => nativeControlHandlerRef.current(event))',
      'event.nativeHandled',
    ]) {
      assert.ok(hook.includes(token), token);
    }
  });

  it('delta baseline is 1687, chain covers installed 1686', () => {
    assert.match(read('.github/workflows/build-apk.yml'), /BASE_TAG="dev-v1\.0\.1687"/);
  });
});
