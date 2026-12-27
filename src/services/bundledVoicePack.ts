import {PERSIAN_VOICE_PACK_ITEMS} from '../data/persianLibrary';
import {saveAudioClip} from './audioLibraryDb';

export type VoicePackItem = (typeof PERSIAN_VOICE_PACK_ITEMS)[number];

/**
 * Pre-generated studio clips shipped inside the app (public/voice-pack/).
 * The pack must install fully offline: the Iran-hosted server cannot reach
 * Gemini TTS, so generating these clips at download time never worked.
 * All 8 clips are bundled (pack-c-2 generated 2026-12-27 after quota reset).
 */
export const BUNDLED_VOICE_PACK_FILES: Record<string, string> = {
  'pack-m-1': 'voice-pack/pack-m-1.mp3',
  'pack-m-2': 'voice-pack/pack-m-2.mp3',
  'pack-g-1': 'voice-pack/pack-g-1.mp3',
  'pack-g-2': 'voice-pack/pack-g-2.mp3',
  'pack-e-1': 'voice-pack/pack-e-1.mp3',
  'pack-e-2': 'voice-pack/pack-e-2.mp3',
  'pack-c-1': 'voice-pack/pack-c-1.mp3',
  'pack-c-2': 'voice-pack/pack-c-2.mp3',
};

export function voicePackClipId(item: VoicePackItem): string {
  return `${item.id}__${item.voiceName}`;
}

export function bundledVoicePackUrl(item: VoicePackItem): string | null {
  const file = BUNDLED_VOICE_PACK_FILES[item.id];
  if (!file) return null;
  const base = import.meta.env?.BASE_URL ?? '/';
  return `${base.replace(/\/?$/, '/')}${file}`;
}

/** Fetch one bundled clip from inside the app and store it in the audio library. */
export async function installBundledVoicePackItem(item: VoicePackItem): Promise<boolean> {
  const url = bundledVoicePackUrl(item);
  if (!url) return false;
  const res = await fetch(url);
  if (!res.ok) return false;
  const buffer = await res.arrayBuffer();
  if (buffer.byteLength < 1024) return false;
  await saveAudioClip(
    {
      id: voicePackClipId(item),
      title: item.title,
      text: item.text,
      category: item.pack,
      voiceName: item.voiceName,
      style: item.style,
      source: 'gemini',
      studioVersion: 4,
    },
    buffer
  );
  return true;
}
