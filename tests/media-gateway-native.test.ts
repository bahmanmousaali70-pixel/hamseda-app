import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {readFileSync} from 'node:fs';
import {directMediaCandidates} from '../src/services/mediaCandidates.ts';
import type {MusicTrack} from '../src/types/app.ts';

const track = (partial: Partial<MusicTrack>): MusicTrack => ({
  id: 't1',
  title: 'قطعه',
  artist: 'خواننده',
  streamUrl: '',
  ...partial,
} as MusicTrack);

describe('music goes through the internal gateway first, like radio', () => {
  it('wraps an archive.org music stream in the gateway before the direct URL', () => {
    const url = 'https://archive.org/download/album/song.mp3';
    assert.deepEqual(directMediaCandidates(track({streamUrl: url, source: 'archive'})), [
      `/api/audio-proxy?url=${encodeURIComponent(url)}`,
      url,
    ]);
  });

  it('wraps audius and fallback/alternate music sources too, gateway block first', () => {
    const main = 'https://audius.example/stream/1';
    const alt = 'https://archive.org/download/album/other.mp3';
    assert.deepEqual(
      directMediaCandidates(track({streamUrl: main, alternateStreamUrls: [alt], source: 'archive'})),
      [
        `/api/audio-proxy?url=${encodeURIComponent(main)}`,
        `/api/audio-proxy?url=${encodeURIComponent(alt)}`,
        main,
        alt,
      ]
    );
  });

  it('radio candidates stay gateway-first', () => {
    const url = 'https://navairan.com/;stream.nsv';
    assert.deepEqual(
      directMediaCandidates(track({streamUrl: url, isLiveStream: true, source: 'radio'})),
      [`/api/audio-proxy?url=${encodeURIComponent(url)}`, url]
    );
  });

  it('never wraps an already-wrapped gateway URL twice', () => {
    const wrapped = `/api/audio-proxy?url=${encodeURIComponent('http://radio.example/stream')}`;
    assert.deepEqual(directMediaCandidates(track({streamUrl: wrapped, source: 'radio'})), [wrapped]);
    const absoluteWrapped = `https://tapnfc.ir/refigho-api/api/audio-proxy?url=${encodeURIComponent('https://radio.example/stream')}`;
    assert.deepEqual(directMediaCandidates(track({streamUrl: absoluteWrapped, source: 'radio'})), [absoluteWrapped]);
  });

  it('drops empty/invalid sources and dedupes', () => {
    const url = 'https://archive.org/download/album/song.mp3';
    assert.deepEqual(
      directMediaCandidates(track({streamUrl: url, fallbackStreamUrls: [url, '', 'not-a-url', '/relative.mp3']})),
      [`/api/audio-proxy?url=${encodeURIComponent(url)}`, url]
    );
    assert.deepEqual(directMediaCandidates(track({streamUrl: ''})), []);
  });
});

describe('server audio proxy follows redirects to the final stream', () => {
  const php = readFileSync('server/php/index.php', 'utf8');
  it('swallows 3xx bodies instead of aborting the transfer', () => {
    assert.ok(php.includes('CURLOPT_HEADERFUNCTION'));
    assert.ok(php.includes('if(($status>=300&&$status<400)||($status>0&&$status<200))return strlen($chunk);'));
    assert.ok(php.includes('CURLOPT_MAXREDIRS=>5'));
  });
  it('forwards final Content-Length/Content-Range/Content-Type', () => {
    assert.ok(php.includes("header('Content-Length: '.$contentLength)"));
    assert.ok(php.includes("header('Content-Range: '.$contentRange)"));
    assert.ok(php.includes("header('Content-Type: '.($contentType?:'audio/mpeg'))"));
  });
});

describe('native Android playback path', () => {
  const hook = readFileSync('src/hooks/useMediaPlayer.ts', 'utf8');
  const bridge = readFileSync('src/services/nativeAndroidBridge.ts', 'utf8');
  const java = readFileSync(
    'android/app/src/main/java/com/hamseda/app/RoozhayeNativePlugin.java',
    'utf8'
  );

  it('plugin exposes play/pause/resume/stop/seek/state and the ended event', () => {
    for (const method of [
      'nativeMediaPlay',
      'nativeMediaPause',
      'nativeMediaResume',
      'nativeMediaStop',
      'nativeMediaSeek',
      'nativeMediaState',
    ]) {
      assert.ok(java.includes(`public void ${method}(PluginCall call)`), method);
      assert.ok(bridge.includes(`export async function ${method}`), method);
    }
    assert.ok(java.includes('notifyListeners("nativeMediaEnded"'));
    assert.ok(bridge.includes("addListener('nativeMediaEnded'"));
  });

  it('native play tries candidates with prepareAsync + timeout, resolves when playing', () => {
    assert.ok(java.includes('player.prepareAsync()'));
    assert.ok(java.includes('tryNativeMediaCandidate(generation, urls, index + 1, mode, timeoutMs, call)'));
    assert.ok(java.includes('mainHandler.postDelayed(timeout, timeoutMs)'));
    assert.ok(java.includes('mp.start();'));
  });

  it('hook tries native first for music and radio, web audio as fallback', () => {
    assert.ok(hook.includes("nativeMediaPlay(candidates.map(resolveDirectMediaUrl), 'music', 12000, mediaNotificationMetadata(track, 'music'))"));
    assert.ok(hook.includes("nativeMediaPlay(candidates.map(resolveDirectMediaUrl), 'radio', 12000, mediaNotificationMetadata(station, 'radio'))"));
    // Web music candidate timeout so a hung play() cannot stick the player.
    assert.ok(hook.includes('window.setTimeout(() => resolve(false), 15000)'));
  });

  it('pause/stop/seek/resume and music time stay in sync with the native player', () => {
    assert.ok(hook.includes('pauseNativeMode'));
    assert.ok(hook.includes('stopNativeMode'));
    assert.ok(hook.includes('nativeMediaSeek(val * 1000)'));
    assert.ok(hook.includes('nativeMediaResume()'));
    assert.ok(hook.includes('nativeMediaState()'));
    assert.ok(hook.includes('addNativeMediaEndedListener'));
  });
});
