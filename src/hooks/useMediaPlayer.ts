import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {toPersianDigits} from '../data/persianLibrary';
import {apiUrl, safeReadJsonResponse} from '../services/apiConfig';
import type {MusicTrack} from '../types/app';

export type RadioCategory = 'iran' | 'world' | 'music' | 'sports' | 'pop' | 'traditional' | 'rap' | 'jazz' | 'rock' | 'culture' | 'chill' | 'persian_music' | 'persian_fun' | 'iran_traditional' | 'world_traditional' | 'iran_sports' | 'world_sports' | 'iran_pop' | 'world_pop' | 'iran_classical' | 'world_classical' | 'iran_jazz' | 'world_jazz' | 'iran_rock' | 'world_rock' | 'iran_comedy' | 'world_comedy' | 'iran_culture' | 'world_culture' | 'iran_story' | 'world_story' | 'iran_children' | 'world_children' | 'iran_rap' | 'world_rap' | 'custom';

const RADIO_STORAGE_KEY = 'rmz_radio_stations_v1';

type HlsInstance = {
  attachMedia: (media: HTMLMediaElement) => void;
  loadSource: (url: string) => void;
  destroy: () => void;
  on: (event: string, callback: (...args: unknown[]) => void) => void;
};
type HlsStatic = {
  new (config?: Record<string, unknown>): HlsInstance;
  isSupported: () => boolean;
  Events: {MANIFEST_PARSED: string; ERROR: string};
};
declare global {
  interface Window { Hls?: HlsStatic }
}
let hlsLoaderPromise: Promise<HlsStatic | null> | null = null;

function loadHlsEngine(): Promise<HlsStatic | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (window.Hls) return Promise.resolve(window.Hls);
  if (!hlsLoaderPromise) {
    hlsLoaderPromise = new Promise((resolve) => {
      const existing = document.querySelector<HTMLScriptElement>('script[data-refigho-hls]');
      const script = existing || document.createElement('script');
      const finish = () => resolve(window.Hls || null);
      script.addEventListener('load', finish, {once: true});
      script.addEventListener('error', () => resolve(null), {once: true});
      if (!existing) {
        script.src = 'https://cdn.jsdelivr.net/npm/hls.js@1.6.15/dist/hls.min.js';
        script.async = true;
        script.dataset.refighoHls = 'true';
        document.head.appendChild(script);
      }
    });
  }
  return hlsLoaderPromise;
}

function isHlsStreamUrl(value: string): boolean {
  try {
    const parsed = new URL(value, 'https://refigho.invalid');
    const target = parsed.pathname.toLowerCase().endsWith('.m3u8')
      ? parsed.pathname
      : parsed.searchParams.get('url') || '';
    return /\\.m3u8(?:$|[?#])/i.test(target);
  } catch {
    return /\\.m3u8(?:$|[?#])/i.test(value);
  }
}

function directMediaCandidates(item: MusicTrack): string[] {
  const values = [item.streamUrl, ...(item.fallbackStreamUrls || []), ...(item.alternateStreamUrls || [])];
  return Array.from(new Set(values.map((value) => String(value || '').trim()).filter((value) => {
    if (!value) return false;
    // Radio Browser streams are intentionally wrapped by Refigho's same-origin audio gateway.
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

function resolveDirectMediaUrl(url: string): string {
  // Resolve the server-provided audio gateway against the configured Cloud Run API host.
  // A relative /api path would otherwise point at the local Capacitor WebView origin.
  return url.startsWith('/api/') ? apiUrl(url) : url;
}

function isRestrictedRadioStation(station: Partial<MusicTrack> & {name?: string; description?: string; homepage?: string; website?: string; url?: string; url_resolved?: string; stationuuid?: string; language?: string; countrycode?: string}, allowParsa = false): boolean {
  const normalized = [
    station.id, station.title, station.name, station.artist, station.tags,
    station.description, station.homepage, station.website, station.url,
    station.url_resolved, station.streamUrl, station.stationuuid,
    station.language, station.country, station.countrycode,
  ].filter((value) => typeof value === 'string').join(' ')
    .toLocaleLowerCase('fa')
    .replace(/[يى]/g, 'ی').replace(/ك/g, 'ک')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
  const words = new Set(normalized.split(' '));
  const blockedPhrases = [
    'رادیو فردا', 'radio farda', 'radiofarda',
    'رادیو مجاهد', 'radio mojahed', 'radio mujahed', 'radio mujahideen',
    'مجاهدین', 'mojahedin', 'mujahedin', 'mujahideen',
    'ایران اینترنشنال', 'iran international', 'iranintl',
    'رادیو بی بی سی', 'bbc persian', 'bbc farsi',
    'رادیو زمانه', 'radio zamaneh',
    'صدای آمریکا', 'voice of america', 'voa persian', 'voa farsi',
    'رادیو زن زندگی آزادی', 'radio zan zendegi azadi', 'woman life freedom',
    'political talk', 'political news', 'political commentary', 'political discussion',
    'news', 'news radio', 'radio news', 'bulletin', 'headline', 'اخبار', 'خبر', 'خبرگزاری', 'رادیو خبر',
    'current affairs', 'radio politics', 'politics radio', 'politics', 'political', 'government', 'election', 'opposition', 'activist', 'activism', 'protest', 'regime change', 'news talk',
    'سیاست', 'سیاسی', 'دولت', 'حکومت', 'انتخابات', 'اپوزیسیون', 'فعال سیاسی', 'اعتراض', 'اعتراضات', 'اخبار سیاسی', 'گفتگوی سیاسی', 'گفت و گوی سیاسی', 'بحث سیاسی', 'تحلیل سیاسی', 'رادیو سیاسی',
    'زن زندگی آزادی', 'zan zendegi azadi', 'radio zza',
  ];
  if (!allowParsa && (normalized.includes('رادیو پارسا') || normalized.includes('radio parsa') || normalized.includes('parsa radio'))) return true;
  if (words.has('zza') || (words.has('زن') && words.has('زندگی') && words.has('آزادی')) ||
      (words.has('woman') && words.has('life') && words.has('freedom')) ||
      (words.has('zan') && words.has('zendegi') && words.has('azadi'))) return true;
  return blockedPhrases.some((phrase) => {
    const term = phrase.toLocaleLowerCase('fa').replace(/[يى]/g, 'ی').replace(/ك/g, 'ک')
      .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
      .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
    return term.length > 0 && (' ' + normalized + ' ').includes(' ' + term + ' ');
  });
}

function openExternalSafe(url: string): void {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return;
    const a = document.createElement('a');
    a.href = parsed.href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    a.remove();
  } catch {
    // ignore invalid URLs
  }
}

export interface PersistentMediaPlayer {
  musicAudioRef: React.RefObject<HTMLAudioElement | null>;
  radioAudioRef: React.RefObject<HTMLAudioElement | null>;
  tracks: MusicTrack[];
  radioStations: MusicTrack[];
  radioCategory: RadioCategory;
  radioNotice: string;
  radioBusy: boolean;
  currentMusicIndex: number;
  currentRadioIndex: number;
  isMusicPlaying: boolean;
  isMusicLoading: boolean;
  isRadioPlaying: boolean;
  isRadioLoading: boolean;
  musicTimeSec: number;
  musicDurationSec: number;
  sleepMinutes: number;
  sleepRemainingSec: number | null;
  activeMusicTrack: MusicTrack | null;
  activeRadioStation: MusicTrack | null;
  activePlayerMode: 'radio' | 'tracks' | null;
  setSleepMinutesAndSync: (mins: number) => void;
  setRadioStations: React.Dispatch<React.SetStateAction<MusicTrack[]>>;
  startMusicAtIndex: (index: number, list?: MusicTrack[]) => void;
  startRadioAtIndex: (index: number, list?: MusicTrack[], navigationToken?: number) => Promise<boolean>;
  togglePlayItem: (index: number, group: 'tracks' | 'radio') => void;
  pauseMusicOnly: () => void;
  pauseRadioOnly: () => void;
  stopMusicPlayback: () => void;
  stopRadioPlayback: () => void;
  resetMusicIndex: () => void;
  handlePrevMusic: () => void;
  handleNextMusic: () => void;
  handlePrevRadio: () => void;
  handleNextRadio: () => void;
  handleSeekMusic: (seconds: number) => void;
  handleDeleteRadioStation: (stationId: string) => void;
  handleFetchRadio: (category: RadioCategory, customQueryText?: string) => Promise<void>;
  audioEventHandlers: {
    music: {
      onTimeUpdate: () => void;
      onLoadedMetadata: () => void;
      onCanPlay: () => void;
      onPlaying: () => void;
      onEnded: () => void;
      onError: () => void;
    };
    radio: {
      onCanPlay: () => void;
      onPlaying: () => void;
      onStalled: () => void;
      onEnded: () => void;
      onError: () => void;
    };
  };
}

export function useMediaPlayer(opts: {
  rawMusicTracks: MusicTrack[];
  isOnline: boolean;
  onStatusToast: (msg: string) => void;
}): PersistentMediaPlayer {
  const {rawMusicTracks, isOnline, onStatusToast} = opts;

  const [radioCategory, setRadioCategory] = useState<RadioCategory>('iran');
  const [radioNotice, setRadioNotice] = useState('');
  const [radioBusy, setRadioBusy] = useState(false);
  const [radioStations, setRadioStations] = useState<MusicTrack[]>(() => {
    try {
      const raw = localStorage.getItem(RADIO_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as MusicTrack[]).filter((station)=>!isRestrictedRadioStation(station, true)) : [];
    } catch {
      return [];
    }
  });

  // Music player state
  const [currentMusicIndex, setCurrentMusicIndex] = useState<number>(-1);
  const [isMusicPlaying, setIsMusicPlaying] = useState(false);
  const [isMusicLoading, setIsMusicLoading] = useState(false);
  const [musicTimeSec, setMusicTimeSec] = useState(0);
  const [musicDurationSec, setMusicDurationSec] = useState(0);
  const musicAudioRef = useRef<HTMLAudioElement | null>(null);
  const musicSourceCandidatesRef = useRef<string[]>([]);
  const musicSourceIndexRef = useRef<number>(0);
  const consecutiveMusicErrorRef = useRef<number>(0);

  // Radio player state (live radio defaults to continuous / 0 sleep timer)
  const [currentRadioIndex, setCurrentRadioIndex] = useState<number>(-1);
  const [isRadioPlaying, setIsRadioPlaying] = useState(false);
  const [isRadioLoading, setIsRadioLoading] = useState(false);
  const radioAudioRef = useRef<HTMLAudioElement | null>(null);
  const hlsPlayerRef = useRef<HlsInstance | null>(null);
  const radioSourceCandidatesRef = useRef<string[]>([]);
  const radioSourceIndexRef = useRef<number>(0);
  const radioPlayAttemptIdRef = useRef<number>(0);
  const radioNavigationIdRef = useRef<number>(0);
  const radioReconnectAttemptsRef = useRef<number>(0);
  const radioReconnectTimerRef = useRef<number | null>(null);
  const radioStableTimerRef = useRef<number | null>(null);
  const userStoppedRadioRef = useRef<boolean>(false);
  const wakeLockRef = useRef<{release: () => Promise<void>} | null>(null);

  // Default 0 ("پیوسته" continuous) so live radio never auto-stops unless user explicitly chooses a sleep timer
  const [sleepMinutes, setSleepMinutes] = useState<number>(0);
  const [sleepRemainingSec, setSleepRemainingSec] = useState<number | null>(null);

  const tracks = useMemo(() => {
    return rawMusicTracks.filter((t) => !t.isLiveStream && t.source !== 'radio' && Boolean(t.streamUrl));
  }, [rawMusicTracks]);

  const activeMusicTrack =
    currentMusicIndex >= 0 && currentMusicIndex < tracks.length ? tracks[currentMusicIndex] : null;
  const activeRadioStation =
    currentRadioIndex >= 0 && currentRadioIndex < radioStations.length ? radioStations[currentRadioIndex] : null;

  const activePlayerMode: 'radio' | 'tracks' | null = isRadioPlaying || isRadioLoading
    ? 'radio'
    : isMusicPlaying || isMusicLoading
      ? 'tracks'
      : activeRadioStation
        ? 'radio'
        : activeMusicTrack
          ? 'tracks'
          : null;

  // Persist radio stations locally
  useEffect(() => {
    try {
      localStorage.setItem(RADIO_STORAGE_KEY, JSON.stringify(radioStations));
    } catch {
      // ignore quota issues
    }
  }, [radioStations]);

  // WakeLock while live radio or music is actively playing so mobile screen-lock doesn't drop stream easily
  useEffect(() => {
    const activePlayback = isRadioPlaying || isMusicPlaying;
    if (!activePlayback) {
      if (wakeLockRef.current) {
        wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
      return;
    }
    let cancelled = false;
    const nav = navigator as Navigator & {wakeLock?: {request: (t: 'screen') => Promise<{release: () => Promise<void>}>}};
    if (nav?.wakeLock?.request && document.visibilityState === 'visible') {
      nav.wakeLock
        .request('screen')
        .then((sentinel) => {
          if (cancelled) {
            sentinel.release().catch(() => {});
          } else {
            wakeLockRef.current = sentinel;
          }
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [isRadioPlaying, isMusicPlaying]);

  const clearRadioTimers = useCallback(() => {
    if (radioReconnectTimerRef.current !== null) {
      window.clearTimeout(radioReconnectTimerRef.current);
      radioReconnectTimerRef.current = null;
    }
    if (radioStableTimerRef.current !== null) {
      window.clearTimeout(radioStableTimerRef.current);
      radioStableTimerRef.current = null;
    }
  }, []);

  const pauseMusicOnly = useCallback(() => {
    const el = musicAudioRef.current;
    if (el) el.pause();
    setIsMusicPlaying(false);
    setIsMusicLoading(false);
  }, []);

  const pauseRadioOnly = useCallback(() => {
    userStoppedRadioRef.current = true;
    radioNavigationIdRef.current += 1;
    radioPlayAttemptIdRef.current += 1;
    clearRadioTimers();
    const el = radioAudioRef.current;
    if (el) el.pause();
    setIsRadioPlaying(false);
    setIsRadioLoading(false);
  }, [clearRadioTimers]);

  const stopMusicPlayback = useCallback(() => {
    const el = musicAudioRef.current;
    if (el) {
      el.pause();
      el.removeAttribute('src');
      el.load();
    }
    setIsMusicPlaying(false);
    setIsMusicLoading(false);
    setMusicTimeSec(0);
    setMusicDurationSec(0);
    setSleepRemainingSec(null);
  }, []);

  const stopRadioPlayback = useCallback(() => {
    userStoppedRadioRef.current = true;
    radioNavigationIdRef.current += 1;
    radioPlayAttemptIdRef.current += 1;
    clearRadioTimers();
    radioReconnectAttemptsRef.current = 0;
    const el = radioAudioRef.current;
    hlsPlayerRef.current?.destroy();
    hlsPlayerRef.current = null;
    if (el) {
      el.pause();
      el.removeAttribute('src');
      el.load();
    }
    setIsRadioPlaying(false);
    setIsRadioLoading(false);
    setSleepRemainingSec(null);
  }, [clearRadioTimers]);

  // Sleep countdown tick
  useEffect(() => {
    if (sleepRemainingSec === null) return;
    if (sleepRemainingSec <= 0) {
      stopMusicPlayback();
      stopRadioPlayback();
      onStatusToast('تایمر خواب تمام شد و پخش متوقف گردید.');
      return;
    }
    const t = window.setTimeout(() => {
      setSleepRemainingSec((s) => (s !== null ? s - 1 : null));
    }, 1000);
    return () => window.clearTimeout(t);
  }, [sleepRemainingSec, stopMusicPlayback, stopRadioPlayback, onStatusToast]);

  const setSleepMinutesAndSync = useCallback(
    (mins: number) => {
      setSleepMinutes(mins);
      if (isMusicPlaying || isRadioPlaying) {
        setSleepRemainingSec(mins > 0 ? mins * 60 : null);
      }
    },
    [isMusicPlaying, isRadioPlaying]
  );

  const startMusicAtIndex = useCallback(
    (index: number, list: MusicTrack[] = tracks) => {
      if (index < 0 || index >= list.length) return;
      const track = list[index];
      const el = musicAudioRef.current;
      if (!el) return;
      const candidates = directMediaCandidates(track);
      if (!candidates.length) { onStatusToast(`برای «${track.title}» لینک مستقیم معتبری وجود ندارد.`); return; }

      pauseRadioOnly();
      musicSourceCandidatesRef.current = candidates;
      musicSourceIndexRef.current = 0;
      setCurrentMusicIndex(index);
      setMusicTimeSec(0);
      setMusicDurationSec(track.durationSec ?? 0);
      setIsMusicLoading(true);
      setIsMusicPlaying(false);
      if (sleepMinutes > 0 && sleepRemainingSec === null) setSleepRemainingSec(sleepMinutes * 60);

      el.src = resolveDirectMediaUrl(candidates[0]);
      el.load();
      void el.play().then(() => {
        consecutiveMusicErrorRef.current = 0;
        setIsMusicPlaying(true);
        setIsMusicLoading(false);
      }).catch(() => {
        if (musicSourceCandidatesRef.current.length > 1) {
          musicSourceIndexRef.current = 1;
          el.src = resolveDirectMediaUrl(musicSourceCandidatesRef.current[1]);
          el.load();
          void el.play().then(() => { setIsMusicPlaying(true); setIsMusicLoading(false); }).catch(() => {
            setIsMusicLoading(false); setIsMusicPlaying(false);
            onStatusToast(`مسیرهای مستقیم «${track.title}» پاسخ ندادند؛ قطعه دیگری را امتحان کنید.`);
          });
        } else {
          setIsMusicLoading(false); setIsMusicPlaying(false);
          onStatusToast(`پخش «${track.title}» از مسیر مستقیم ممکن نشد؛ قطعه دیگری را امتحان کنید.`);
        }
      });
    },
    [tracks, pauseRadioOnly, sleepMinutes, sleepRemainingSec, onStatusToast]
  );

  const startRadioAtIndex = useCallback(
    async (index: number, list: MusicTrack[] = radioStations, navigationToken?: number): Promise<boolean> => {
      if (index < 0 || index >= list.length) return false;
      const actionId = navigationToken ?? (radioNavigationIdRef.current + 1);
      if (navigationToken === undefined) radioNavigationIdRef.current = actionId;
      if (actionId !== radioNavigationIdRef.current) return false;
      const station = list[index];
      if (isRestrictedRadioStation(station, true)) {
        onStatusToast('این ایستگاه به دلیل محتوای سیاسی در رفیقو مسدود است.');
        return false;
      }
      const el = radioAudioRef.current;
      if (!el) return false;
      const candidates = directMediaCandidates(station);
      if (!candidates.length) return false;

      userStoppedRadioRef.current = false;
      clearRadioTimers();
      radioReconnectAttemptsRef.current = 0;
      hlsPlayerRef.current?.destroy();
      hlsPlayerRef.current = null;
      pauseMusicOnly();
      radioSourceCandidatesRef.current = candidates;
      radioSourceIndexRef.current = 0;
      setCurrentRadioIndex(index);
      setIsRadioLoading(true);
      setIsRadioPlaying(false);
      if (sleepMinutes > 0 && sleepRemainingSec === null) setSleepRemainingSec(sleepMinutes * 60);

      for (let candidateIndex = 0; candidateIndex < candidates.length; candidateIndex += 1) {
        if (actionId !== radioNavigationIdRef.current || userStoppedRadioRef.current) return false;
        const attemptId = ++radioPlayAttemptIdRef.current;
        radioSourceIndexRef.current = candidateIndex;
        el.pause();
        const mediaUrl = resolveDirectMediaUrl(candidates[candidateIndex]);
        el.removeAttribute('src');
        el.load();
        let playResult = false;
        if (isHlsStreamUrl(candidates[candidateIndex])) {
          const Hls = await loadHlsEngine();
          if (attemptId !== radioPlayAttemptIdRef.current) return false;
          if (Hls?.isSupported()) {
            const hls = new Hls({enableWorker: true, lowLatencyMode: false, backBufferLength: 30});
            hlsPlayerRef.current = hls;
            el.removeAttribute('src');
            hls.attachMedia(el);
            hls.loadSource(mediaUrl);
            playResult = await new Promise<boolean>((resolve) => {
              let settled = false;
              const finish = (value: boolean) => {
                if (settled) return;
                settled = true;
                window.clearTimeout(timeoutId);
                resolve(value);
              };
              const timeoutId = window.setTimeout(() => finish(false), 14000);
              hls.on(Hls.Events.MANIFEST_PARSED, () => {
                void el.play().then(() => finish(true)).catch(() => finish(false));
              });
              hls.on(Hls.Events.ERROR, (_event, data) => {
                const detail = data && typeof data === 'object' ? data as {fatal?: boolean} : {};
                if (detail.fatal) finish(false);
              });
            });
            if (!playResult) {
              hls.destroy();
              if (hlsPlayerRef.current === hls) hlsPlayerRef.current = null;
            }
          } else if (el.canPlayType('application/vnd.apple.mpegurl')) {
            el.src = mediaUrl;
            el.load();
            playResult = await el.play().then(() => true).catch(() => false);
          }
        } else {
          el.src = mediaUrl;
          el.load();
          let timeoutId: number | null = null;
          playResult = await Promise.race([
            el.play().then(() => true).catch(() => false),
            new Promise<boolean>((resolve) => {
              timeoutId = window.setTimeout(() => resolve(false), 8000);
            }),
          ]);
          if (timeoutId !== null) window.clearTimeout(timeoutId);
        }
        if (attemptId !== radioPlayAttemptIdRef.current || actionId !== radioNavigationIdRef.current || userStoppedRadioRef.current) return false;
        if (playResult) {
          setIsRadioPlaying(true);
          setIsRadioLoading(false);
          return true;
        }
      }

      setIsRadioLoading(false);
      setIsRadioPlaying(false);
      el.pause();
      el.removeAttribute('src');
      el.load();
      return false;
    },
    [radioStations, clearRadioTimers, pauseMusicOnly, sleepMinutes, sleepRemainingSec, onStatusToast]
  );

  const attemptLiveRadioReconnect = useCallback(
    (reason: 'stalled' | 'ended' | 'error') => {
      if (userStoppedRadioRef.current || !activeRadioStation || currentRadioIndex < 0) return;
      const el = radioAudioRef.current;
      if (!el) return;

      if (reason === 'error' && radioSourceIndexRef.current + 1 < radioSourceCandidatesRef.current.length) {
        radioSourceIndexRef.current += 1;
        setIsRadioLoading(true);
        el.src = resolveDirectMediaUrl(radioSourceCandidatesRef.current[radioSourceIndexRef.current]);
        el.load();
        void el.play().then(() => { setIsRadioPlaying(true); setIsRadioLoading(false); }).catch(() => attemptLiveRadioReconnect('stalled'));
        return;
      }

      if (radioReconnectAttemptsRef.current >= 3) {
        setIsRadioPlaying(false);
        setIsRadioLoading(false);
        if (radioStations.length > 1 && currentRadioIndex >= 0) {
          const nextIndex = (currentRadioIndex + 1) % radioStations.length;
          onStatusToast(`ایستگاه «${activeRadioStation.title}» پاسخ نداد؛ ایستگاه بعدی را امتحان می‌کنم.`);
          void startRadioAtIndex(nextIndex, radioStations);
        } else {
          onStatusToast(`اتصال رادیو «${activeRadioStation.title}» برقرار نشد؛ منبع یا شبکه را بررسی کنید.`);
        }
        return;
      }
      radioReconnectAttemptsRef.current += 1;
      const attempt = radioReconnectAttemptsRef.current;
      clearRadioTimers();
      setIsRadioLoading(true);
      radioReconnectTimerRef.current = window.setTimeout(() => {
        if (userStoppedRadioRef.current || !radioAudioRef.current) return;
        const currentSource = radioSourceCandidatesRef.current[radioSourceIndexRef.current] || activeRadioStation.streamUrl;
        const streamSrc = currentSource.startsWith('/api/')
          ? `${resolveDirectMediaUrl(currentSource)}${currentSource.includes('?') ? '&' : '?'}_r=${Date.now()}`
          : currentSource;
        radioAudioRef.current.src = streamSrc;
        radioAudioRef.current.load();
        void radioAudioRef.current.play().then(() => {
          setIsRadioPlaying(true); setIsRadioLoading(false);
        }).catch(() => {
          if (attempt >= 3) { setIsRadioPlaying(false); setIsRadioLoading(false); }
          else attemptLiveRadioReconnect('stalled');
        });
      }, attempt * 1800);
    },
    [activeRadioStation, currentRadioIndex, clearRadioTimers, onStatusToast]
  );

  const togglePlayItem = useCallback(
    (index: number, group: 'tracks' | 'radio') => {
      if (group === 'radio') {
        const el = radioAudioRef.current;
        if (!el) return;
        if (currentRadioIndex === index) {
          if (isRadioPlaying) {
            pauseRadioOnly();
          } else {
            userStoppedRadioRef.current = false;
            pauseMusicOnly();
            el.play()
              .then(() => setIsRadioPlaying(true))
              .catch(() => startRadioAtIndex(index, radioStations));
          }
          return;
        }
        startRadioAtIndex(index, radioStations);
        return;
      }

      const selectedTrack = tracks[index];
      if (selectedTrack && !selectedTrack.streamUrl) {
        if (selectedTrack.externalUrl) {
          openExternalSafe(selectedTrack.externalUrl);
          onStatusToast('این سایت پخش مستقیم داخل رفیقو ارائه نمی‌کند؛ صفحه اثر در سایت منبع باز شد.');
        } else {
          onStatusToast('برای این نتیجه لینک پخش مستقیم در دسترس نیست.');
        }
        return;
      }
      const el = musicAudioRef.current;
      if (!el) return;
      if (currentMusicIndex === index) {
        if (isMusicPlaying) {
          pauseMusicOnly();
        } else {
          pauseRadioOnly();
          el.play()
            .then(() => setIsMusicPlaying(true))
            .catch(() => startMusicAtIndex(index, tracks));
        }
        return;
      }
      startMusicAtIndex(index, tracks);
    },
    [
      currentRadioIndex,
      isRadioPlaying,
      pauseRadioOnly,
      pauseMusicOnly,
      startRadioAtIndex,
      radioStations,
      tracks,
      currentMusicIndex,
      isMusicPlaying,
      startMusicAtIndex,
      onStatusToast,
    ]
  );

  const handlePrevMusic = useCallback(() => {
    if (tracks.length === 0) return;
    const nextIdx = currentMusicIndex <= 0 ? tracks.length - 1 : currentMusicIndex - 1;
    startMusicAtIndex(nextIdx, tracks);
  }, [tracks, currentMusicIndex, startMusicAtIndex]);

  const handleNextMusic = useCallback(() => {
    if (tracks.length === 0) return;
    const nextIdx = currentMusicIndex + 1 >= tracks.length ? 0 : currentMusicIndex + 1;
    startMusicAtIndex(nextIdx, tracks);
  }, [tracks, currentMusicIndex, startMusicAtIndex]);

  const handlePrevRadio = useCallback(() => {
    if (radioStations.length === 0) return;
    const nextIdx = currentRadioIndex <= 0 ? radioStations.length - 1 : currentRadioIndex - 1;
    startRadioAtIndex(nextIdx, radioStations);
  }, [radioStations, currentRadioIndex, startRadioAtIndex]);

  const handleNextRadio = useCallback(async () => {
    if (radioStations.length === 0) return;
    // One navigation operation owns the whole skip-broken-stations loop.
    // Stop/Pause increments this token so an awaited failure cannot launch another station.
    const navigationToken = radioNavigationIdRef.current + 1;
    radioNavigationIdRef.current = navigationToken;
    userStoppedRadioRef.current = false;
    for (let offset = 1; offset <= radioStations.length; offset += 1) {
      if (navigationToken !== radioNavigationIdRef.current || userStoppedRadioRef.current) return;
      const nextIndex = (Math.max(currentRadioIndex, -1) + offset) % radioStations.length;
      const started = await startRadioAtIndex(nextIndex, radioStations, navigationToken);
      if (navigationToken !== radioNavigationIdRef.current || userStoppedRadioRef.current) return;
      if (started) return;
    }
    if (navigationToken === radioNavigationIdRef.current) {
      onStatusToast('لینک هیچ‌یک از ایستگاه‌های این فهرست از این اتصال قابل پخش نبود.');
    }
  }, [radioStations, currentRadioIndex, startRadioAtIndex, onStatusToast]);

  const handleSeekMusic = useCallback((val: number) => {
    const el = musicAudioRef.current;
    if (el && Number.isFinite(val)) {
      el.currentTime = val;
      setMusicTimeSec(val);
    }
  }, []);

  const handleDeleteRadioStation = useCallback(
    (stationId: string) => {
      const idx = radioStations.findIndex((s) => s.id === stationId);
      if (idx === -1) return;
      const removedTitle = radioStations[idx].title;
      if (currentRadioIndex === idx) {
        stopRadioPlayback();
        setCurrentRadioIndex(-1);
      } else if (currentRadioIndex > idx) {
        setCurrentRadioIndex((prev) => prev - 1);
      }
      setRadioStations((prev) => prev.filter((s) => s.id !== stationId));
      onStatusToast(`رادیو «${removedTitle}» از فهرست این گوشی حذف شد.`);
    },
    [radioStations, currentRadioIndex, stopRadioPlayback, onStatusToast]
  );

  const handleFetchRadio = useCallback(
    async (category: RadioCategory, customQueryText = '') => {
      if (!isOnline) {
        onStatusToast('اتصال به ایستگاه‌های رادیویی زنده نیازمند اینترنت است.');
        return;
      }
      setRadioCategory(category);
      setRadioBusy(true);
      setRadioNotice('');
      try {
        // Keep the original single-catalog flow: one request, one unified station list.
        const res = await fetch(apiUrl('/api/radio-stations'), {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({category, query: customQueryText}),
        });
        const parsed = await safeReadJsonResponse<{stations?: MusicTrack[]; notice?: string; error?: string}>(res);
        if (parsed.isHtml || !parsed.data) {
          throw new Error('سرور رادیو موقتاً پاسخ نامعتبر داد؛ لطفاً دوباره امتحان کنید.');
        }
        if (!res.ok) throw new Error(parsed.data.error || 'خطا در دریافت رادیوها');
        // Apply the political-station blocklist, but preserve the original list layout and source.
        const list = Array.isArray(parsed.data.stations)
          ? parsed.data.stations .filter((station) => !isRestrictedRadioStation(station, Boolean(customQueryText.trim())))
          : [];
        stopRadioPlayback();
        setCurrentRadioIndex(-1);
        setRadioStations(list);
        setRadioNotice(parsed.data.notice || '');
        if (parsed.data.notice) {
          onStatusToast(parsed.data.notice);
        } else if (list.length > 0) {
          onStatusToast(`${toPersianDigits(list.length)} ایستگاه رادیویی زنده آماده پخش شد.`);
        } else {
          onStatusToast('ایستگاهی با این عبارت پیدا نشد؛ دسته‌بندی دیگری را امتحان کنید.');
        }
      } catch (err) {
        if (radioStations.length > 0) {
          onStatusToast('اتصال به فهرست تازه برقرار نشد؛ ایستگاه‌های ذخیره‌شده همین گوشی همچنان در دسترس‌اند.');
        } else {
          onStatusToast(err instanceof Error ? err.message : 'خطا در دریافت لیست رادیوها.');
        }
      } finally {
        setRadioBusy(false);
      }
    },
    [isOnline, stopRadioPlayback, onStatusToast, radioStations]
  );

  const handleMusicError = useCallback(() => {
    const track = activeMusicTrack;
    const el = musicAudioRef.current;
    if (!track || !el) return;
    const nextSource = musicSourceIndexRef.current + 1;
    if (nextSource < musicSourceCandidatesRef.current.length) {
      musicSourceIndexRef.current = nextSource;
      el.src = resolveDirectMediaUrl(musicSourceCandidatesRef.current[nextSource]);
      el.load();
      void el.play().then(() => { consecutiveMusicErrorRef.current = 0; setIsMusicPlaying(true); setIsMusicLoading(false); }).catch(() => {
        setIsMusicPlaying(false); setIsMusicLoading(false);
      });
      return;
    }
    setIsMusicPlaying(false);
    setIsMusicLoading(false);
    consecutiveMusicErrorRef.current += 1;
    if (tracks.length > 1 && currentMusicIndex >= 0 && consecutiveMusicErrorRef.current < 3) {
      onStatusToast(`«${track.title}» پخش نشد؛ قطعه بعدی را امتحان می‌کنم.`);
      startMusicAtIndex((currentMusicIndex + 1) % tracks.length, tracks);
    } else {
      consecutiveMusicErrorRef.current = 0;
      onStatusToast('منبع‌های مستقیم این قطعه پاسخ ندادند؛ شبکه یا لینک دیگری را امتحان کنید.');
    }
  }, [activeMusicTrack, tracks, currentMusicIndex, startMusicAtIndex, onStatusToast]);

  // Properly scoped MediaSession effect (NEVER re-runs on every musicTimeSec tick!)
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const mode = activePlayerMode;
    const activeItem = mode === 'radio' ? activeRadioStation : mode === 'tracks' ? activeMusicTrack : null;

    if (!activeItem || !mode) {
      try {
        ms.playbackState = 'none';
      } catch {
        // ignore
      }
      return;
    }

    try {
      if (typeof MediaMetadata !== 'undefined') {
        ms.metadata = new MediaMetadata({
          title: activeItem.title,
          artist: activeItem.artist || (mode === 'radio' ? 'رادیو زنده رفیقو' : 'موزیک شبانه رفیقو'),
          album: mode === 'radio' ? 'رادیوهای ایران و جهان' : 'پلی‌لیست رفیقو',
          artwork: activeItem.artworkUrl ? [{src: activeItem.artworkUrl, sizes: '256x256', type: 'image/png'}] : undefined,
        });
      }
      ms.playbackState = (mode === 'radio' ? isRadioPlaying : isMusicPlaying) ? 'playing' : 'paused';
      ms.setActionHandler('play', () => {
        if (mode === 'radio') {
          if (currentRadioIndex >= 0 && !isRadioPlaying) togglePlayItem(currentRadioIndex, 'radio');
        } else if (currentMusicIndex >= 0 && !isMusicPlaying) {
          togglePlayItem(currentMusicIndex, 'tracks');
        }
      });
      ms.setActionHandler('pause', () => {
        if (mode === 'radio') pauseRadioOnly();
        else pauseMusicOnly();
      });
      ms.setActionHandler('stop', () => {
        if (mode === 'radio') stopRadioPlayback();
        else stopMusicPlayback();
      });
      ms.setActionHandler('previoustrack', () => {
        if (mode === 'radio') handlePrevRadio();
        else handlePrevMusic();
      });
      ms.setActionHandler('nexttrack', () => {
        if (mode === 'radio') handleNextRadio();
        else handleNextMusic();
      });
    } catch {
      // MediaSession not supported in this browser/WebView
    }
  }, [
    activePlayerMode,
    activeRadioStation,
    activeMusicTrack,
    isRadioPlaying,
    isMusicPlaying,
    currentRadioIndex,
    currentMusicIndex,
    togglePlayItem,
    pauseRadioOnly,
    pauseMusicOnly,
    stopRadioPlayback,
    stopMusicPlayback,
    handlePrevRadio,
    handlePrevMusic,
    handleNextRadio,
    handleNextMusic,
  ]);

  const audioEventHandlers = useMemo(
    () => ({
      music: {
        onTimeUpdate: () => {
          if (musicAudioRef.current) setMusicTimeSec(musicAudioRef.current.currentTime || 0);
        },
        onLoadedMetadata: () => {
          if (
            musicAudioRef.current &&
            Number.isFinite(musicAudioRef.current.duration) &&
            musicAudioRef.current.duration > 0
          ) {
            setMusicDurationSec(musicAudioRef.current.duration);
          }
          setIsMusicLoading(false);
        },
        onCanPlay: () => setIsMusicLoading(false),
        onPlaying: () => {
          consecutiveMusicErrorRef.current = 0;
          setIsMusicLoading(false);
          setIsMusicPlaying(true);
        },
        onEnded: () => {
          if (tracks.length > 1) {
            handleNextMusic();
          } else {
            setIsMusicPlaying(false);
            setMusicTimeSec(0);
          }
        },
        onError: handleMusicError,
      },
      radio: {
        onCanPlay: () => setIsRadioLoading(false),
        onPlaying: () => {
          if (userStoppedRadioRef.current) {
            radioAudioRef.current?.pause();
            return;
          }
          setIsRadioLoading(false);
          setIsRadioPlaying(true);
          if (radioStableTimerRef.current !== null) window.clearTimeout(radioStableTimerRef.current);
          radioStableTimerRef.current = window.setTimeout(() => {
            radioReconnectAttemptsRef.current = 0;
          }, 15000);
        },
        onStalled: () => {
          if (!userStoppedRadioRef.current && isRadioPlaying) {
            attemptLiveRadioReconnect('stalled');
          }
        },
        onEnded: () => {
          if (!userStoppedRadioRef.current && isRadioPlaying && activeRadioStation) {
            attemptLiveRadioReconnect('ended');
          } else {
            setIsRadioPlaying(false);
          }
        },
        onError: () => {
          // During initial loading, startRadioAtIndex already tries every direct mirror.
          // Avoid racing its fallback loop with a second reconnect loop.
          if (!userStoppedRadioRef.current && !isRadioLoading) attemptLiveRadioReconnect('error');
        },
      },
    }),
    [tracks.length, handleNextMusic, handleMusicError, isRadioPlaying, isRadioLoading, activeRadioStation, attemptLiveRadioReconnect]
  );

  return {
    musicAudioRef,
    radioAudioRef,
    tracks,
    radioStations,
    radioCategory,
    radioNotice,
    radioBusy,
    currentMusicIndex,
    currentRadioIndex,
    isMusicPlaying,
    isMusicLoading,
    isRadioPlaying,
    isRadioLoading,
    musicTimeSec,
    musicDurationSec,
    sleepMinutes,
    sleepRemainingSec,
    activeMusicTrack,
    activeRadioStation,
    activePlayerMode,
    setSleepMinutesAndSync,
    setRadioStations,
    startMusicAtIndex,
    startRadioAtIndex,
    togglePlayItem,
    pauseMusicOnly,
    pauseRadioOnly,
    stopMusicPlayback,
    stopRadioPlayback,
    resetMusicIndex: () => setCurrentMusicIndex(-1),
    handlePrevMusic,
    handleNextMusic,
    handlePrevRadio,
    handleNextRadio,
    handleSeekMusic,
    handleDeleteRadioStation,
    handleFetchRadio,
    audioEventHandlers,
  };
}
