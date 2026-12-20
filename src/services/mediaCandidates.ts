import type {MusicTrack} from '../types/app';

/**
 * Playback candidates for a track/station, own gateway first.
 *
 * Direct foreign streams (archive.org/Audius music, radio hosts) are
 * slow/blocked from Iran and the player gave up before ever reaching the
 * working gateway on tapnfc.ir, so every http(s) source is first wrapped
 * in Refigho's streaming audio gateway; the direct URLs stay as later
 * candidates. Already-wrapped gateway URLs are never wrapped twice.
 */
export function directMediaCandidates(item: MusicTrack): string[] {
  const values = [item.streamUrl, ...(item.fallbackStreamUrls || []), ...(item.alternateStreamUrls || [])];
  const gateway: string[] = [];
  for (const value of [...values]) {
    const v = String(value || '').trim();
    if (/^https?:\/\//i.test(v) && !v.includes('/api/audio-proxy?url=')) {
      gateway.push(`/api/audio-proxy?url=${encodeURIComponent(v)}`);
    }
  }
  values.unshift(...gateway);
  return Array.from(new Set(values.map((value) => String(value || '').trim()).filter((value) => {
    if (!value) return false;
    // Server-wrapped streams use Refigho's same-origin audio gateway.
    // Reject unknown relative paths, but keep this supported proxy route playable.
    if (value.startsWith('/api/audio-proxy?url=')) {
      try {
        const proxy = new URL(value, 'https://refigho.invalid');
        const target = proxy.searchParams.get('url');
        if (!target) return false;
        const parsedTarget = new URL(target);
        return parsedTarget.protocol === 'https:' || parsedTarget.protocol === 'http:';
      } catch { return false; }
    }
    try { const parsed = new URL(value); return parsed.protocol === 'https:' || parsed.protocol === 'http:'; } catch { return false; }
  })));
}
