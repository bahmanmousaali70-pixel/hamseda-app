import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {toPersianDigits} from '../data/persianLibrary';
import {apiUrl, safeReadJsonResponse} from '../services/apiConfig';
import {directMediaCandidates} from '../services/mediaCandidates';
import {
  addNativeMediaControlListener,
  addNativeMediaEndedListener,
  isNativeAndroid,
  nativeMediaClearNotification,
  nativeMediaPause,
  nativeMediaPlay,
  nativeMediaResume,
  nativeMediaSeek,
  nativeMediaState,
  nativeMediaStop,
  nativeMediaUpdateNotification,
  type NativeMediaControlEvent,
  type NativeMediaMode,
} from '../services/nativeAndroidBridge';
import type {MusicTrack} from '../types/app';

export {directMediaCandidates};

const RADIO_STORAGE_KEY = 'rmz_radio_stations_v1';

// Metadata shown in the Android media notification / lock screen.
function mediaNotificationMetadata(item: MusicTrack, mode: NativeMediaMode) {
  return {
    title: item.title,
    artist: item.artist || (mode === 'radio' ? 'پخش زنده • رفیقو' : 'رفیقو'),
    album: item.album || (mode === 'radio' ? 'رادیو رفیقو' : 'موزیک رفیقو'),
    artworkUrl: item.artworkUrl || '',
  };
}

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
  // Bundled with the app: no external CDN dependency for radio playback.
  if (!hlsLoaderPromise) {
    hlsLoaderPromise = import('hls.js')
      .then((mod) => (mod.default || mod) as unknown as HlsStatic)
      .catch(() => null);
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

// Persian Vibe is unreachable from the Iranian gateway server (502), so it
// can never play without a VPN. Swap it for a station the gateway serves.
export function replaceDeadCuratedStation(station: MusicTrack): MusicTrack {
  if (station.id === 'curated_persian_vibe' || String(station.streamUrl || '').includes('aydayazdani.com')) {
    return {...station, id: 'curated_mibl_persian', title: 'رادیو فارسی (موزیک ایرانی)', artist: 'MIBL Persian · موسیقی فارسی', streamUrl: 'https://www.miblradio.com.au/mibl3'};
  }
  return station;
}

function resolveDirectMediaUrl(url: string): string {
  // Resolve the server-provided audio gateway against the configured Cloud Run API host.
  // A relative /api path would otherwise point at the local Capacitor WebView origin.
  return url.startsWith('/api/') ? apiUrl(url) : url;
}

function normalizeRadioText(value: string): string {
  return value.toLocaleLowerCase('fa')
    .replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/آ/g, 'ا')
    .replace(/[\u064B-\u065F\u0670\u0640\u200C\u200D]/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
}

/** Radio Parsa appears ONLY when its exact full name is searched. */
export function isExactParsaQuery(query: string): boolean {
  const q = normalizeRadioText(query);
  return q === 'رادیو پارسا' || q === 'radio parsa';
}

export function isParsaStation(station: Partial<MusicTrack> & {name?: string; homepage?: string; website?: string; url?: string; url_resolved?: string}): boolean {
  const hay = ' ' + normalizeRadioText([
    station.id, station.title, station.name, station.artist,
    station.homepage, station.website, station.url, station.url_resolved, station.streamUrl,
  ].filter((v) => typeof v === 'string').join(' ')) + ' ';
  return hay.includes(' پارسا ') || hay.includes(' parsa ');
}

function isRestrictedRadioStation(station: Partial<MusicTrack> & {name?: string; description?: string; homepage?: string; website?: string; url?: string; url_resolved?: string; stationuuid?: string; language?: string; countrycode?: string}, allowParsa = false): boolean {
  if (!allowParsa && isParsaStation(station)) return true;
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
    // No religious / talk radio either. Radio Parsa is handled above:
    // hidden everywhere except an exact full-name search.
    'quran', 'koran', 'islam', 'islamic', 'muslim', 'christian', 'christianity', 'church', 'mosque', 'masjed',
    'gospel', 'bible', 'religion', 'religious', 'worship', 'sermon', 'preach', 'preaching',
    'catholic', 'protestant', 'evangelical', 'synagogue', 'christmas', 'xmas', 'کریسمس',
    'مذهبی', 'قرآن', 'قرآنی', 'اسلام', 'اسلامی', 'مسجد', 'کلیسا', 'مسیحی', 'اذان', 'نماز', 'مداحی', 'روضه', 'وعظ',
    'talk', 'talk radio', 'talk show', 'sport talk', 'sports talk', 'talk sport', 'talk sports',
    'گفتگو', 'گفت و گو', 'مصاحبه', 'مناظره',
  ];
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

export interface PersistentMediaPlayer {
  musicAudioRef: React.RefObject<HTMLAudioElement | null>;
  radioAudioRef: React.RefObject<HTMLAudioElement | null>;
  tracks: MusicTrack[];
  radioStations: MusicTrack[];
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
  handleFetchRadio: (query?: string) => Promise<void>;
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

  const [radioNotice, setRadioNotice] = useState('');
  const [radioBusy, setRadioBusy] = useState(false);
  const [radioStations, setRadioStations] = useState<MusicTrack[]>(() => {
    try {
      const raw = localStorage.getItem(RADIO_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as MusicTrack[]).map(replaceDeadCuratedStation).filter((station)=>!isRestrictedRadioStation(station) && directMediaCandidates(station).length > 0) : [];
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
  const radioFailChainRef = useRef<number>(0);
  const radioReconnectTimerRef = useRef<number | null>(null);
  const radioStableTimerRef = useRef<number | null>(null);
  const userStoppedRadioRef = useRef<boolean>(false);
  const wakeLockRef = useRef<{release: () => Promise<void>} | null>(null);
  // Native (Android MediaPlayer) playback is tried before web <audio>:
  // the WebView element often never starts gateway streams on the phone.
  const nativeMediaRef = useRef<{mode: NativeMediaMode; state: 'loading' | 'playing' | 'paused'} | null>(null);
  const musicPlayAttemptIdRef = useRef<number>(0);
  const nativeRadioStartedAtRef = useRef<number>(0);
  const nativeRadioQuickEndRef = useRef<number>(0);

  // Default 0 ("پیوسته" continuous) so live radio never auto-stops unless user explicitly chooses a sleep timer
  // Which mode is paused (not stopped): the Android media notification
  // stays visible with a play button for it, and disappears on stop.
  const [mediaPausedMode, setMediaPausedMode] = useState<NativeMediaMode | null>(null);
  const [sleepMinutes, setSleepMinutes] = useState<number>(0);
  const [sleepRemainingSec, setSleepRemainingSec] = useState<number | null>(null);

  const tracks = useMemo(() => {
    // Playable music only: a valid streamUrl is required and external links are stripped.
    return rawMusicTracks
      .filter((t) => !t.isLiveStream && t.source !== 'radio' && directMediaCandidates(t).length > 0)
      .map((t) => ({...t, externalUrl: undefined}));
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
      localStorage.setItem(RADIO_STORAGE_KEY, JSON.stringify(radioStations.filter((station) => !isParsaStation(station))));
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

  // Pause one mode wherever it is playing. A native player that is still
  // loading is stopped outright (there is nothing to resume yet); a playing
  // native player pauses in place so the same button can resume it.
  const pauseNativeMode = useCallback((mode: NativeMediaMode) => {
    const native = nativeMediaRef.current;
    if (!native || native.mode !== mode) return;
    if (native.state === 'loading') {
      nativeMediaRef.current = null;
      void nativeMediaStop();
    } else if (native.state === 'playing') {
      nativeMediaRef.current = {mode, state: 'paused'};
      void nativeMediaPause();
    }
  }, []);

  const stopNativeMode = useCallback((mode: NativeMediaMode) => {
    const native = nativeMediaRef.current;
    if (!native || native.mode !== mode) return;
    nativeMediaRef.current = null;
    void nativeMediaStop();
  }, []);

  const pauseMusicOnly = useCallback(() => {
    musicPlayAttemptIdRef.current += 1;
    setMediaPausedMode('music');
    pauseNativeMode('music');
    const el = musicAudioRef.current;
    if (el) el.pause();
    setIsMusicPlaying(false);
    setIsMusicLoading(false);
  }, [pauseNativeMode]);

  const pauseRadioOnly = useCallback(() => {
    userStoppedRadioRef.current = true;
    radioNavigationIdRef.current += 1;
    radioPlayAttemptIdRef.current += 1;
    clearRadioTimers();
    setMediaPausedMode('radio');
    pauseNativeMode('radio');
    const el = radioAudioRef.current;
    if (el) el.pause();
    setIsRadioPlaying(false);
    setIsRadioLoading(false);
  }, [clearRadioTimers, pauseNativeMode]);

  const stopMusicPlayback = useCallback(() => {
    musicPlayAttemptIdRef.current += 1;
    setMediaPausedMode((prev) => (prev === 'music' ? null : prev));
    stopNativeMode('music');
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
  }, [stopNativeMode]);

  const stopRadioPlayback = useCallback(() => {
    userStoppedRadioRef.current = true;
    radioNavigationIdRef.current += 1;
    radioPlayAttemptIdRef.current += 1;
    clearRadioTimers();
    radioReconnectAttemptsRef.current = 0;
    setMediaPausedMode((prev) => (prev === 'radio' ? null : prev));
    stopNativeMode('radio');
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
  }, [clearRadioTimers, stopNativeMode]);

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
      setMediaPausedMode(null);
      const attemptId = ++musicPlayAttemptIdRef.current;
      musicSourceCandidatesRef.current = candidates;
      musicSourceIndexRef.current = 0;
      setCurrentMusicIndex(index);
      setMusicTimeSec(0);
      setMusicDurationSec(track.durationSec ?? 0);
      setIsMusicLoading(true);
      setIsMusicPlaying(false);
      if (sleepMinutes > 0 && sleepRemainingSec === null) setSleepRemainingSec(sleepMinutes * 60);

      const tryCandidate = (candidateIndex: number): void => {
        if (attemptId !== musicPlayAttemptIdRef.current) return;
        musicSourceIndexRef.current = candidateIndex;
        el.src = resolveDirectMediaUrl(musicSourceCandidatesRef.current[candidateIndex]);
        el.load();
        // A candidate whose play() never settles must not hang the player:
        // give up on it after a timeout and move to the next source.
        let timeoutId: number | null = null;
        const playPromise = el.play().then(() => true).catch(() => false);
        const timeoutPromise = new Promise<boolean>((resolve) => {
          timeoutId = window.setTimeout(() => resolve(false), 15000);
        });
        void Promise.race([playPromise, timeoutPromise]).then((started) => {
          if (timeoutId !== null) window.clearTimeout(timeoutId);
          if (attemptId !== musicPlayAttemptIdRef.current) return;
          if (started) {
            consecutiveMusicErrorRef.current = 0;
            setIsMusicPlaying(true);
            setIsMusicLoading(false);
          } else if (candidateIndex + 1 < musicSourceCandidatesRef.current.length) {
            el.pause();
            tryCandidate(candidateIndex + 1);
          } else {
            setIsMusicLoading(false); setIsMusicPlaying(false);
            onStatusToast(`پخش «${track.title}» ممکن نشد؛ قطعه دیگری را امتحان کنید.`);
          }
        });
      };

      if (isNativeAndroid()) {
        // Native MediaPlayer first (same gateway-first candidates); web
        // <audio> only if every native candidate fails.
        nativeMediaRef.current = {mode: 'music', state: 'loading'};
        el.pause();
        el.removeAttribute('src');
        el.load();
        void nativeMediaPlay(candidates.map(resolveDirectMediaUrl), 'music', 12000, mediaNotificationMetadata(track, 'music')).then((result) => {
          if (attemptId !== musicPlayAttemptIdRef.current) return;
          if (result.ok) {
            nativeMediaRef.current = {mode: 'music', state: 'playing'};
            if (typeof result.index === 'number') musicSourceIndexRef.current = result.index;
            if (result.durationMs && result.durationMs > 0) setMusicDurationSec(result.durationMs / 1000);
            consecutiveMusicErrorRef.current = 0;
            setIsMusicPlaying(true);
            setIsMusicLoading(false);
          } else {
            nativeMediaRef.current = null;
            tryCandidate(0);
          }
        });
        return;
      }
      tryCandidate(0);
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
      if (isRestrictedRadioStation(station)) {
        onStatusToast('این ایستگاه به دلیل محتوای سیاسی، مذهبی، خبری یا گفتگو در رفیقو مسدود است.');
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
      setMediaPausedMode(null);
      radioSourceCandidatesRef.current = candidates;
      radioSourceIndexRef.current = 0;
      setCurrentRadioIndex(index);
      setIsRadioLoading(true);
      setIsRadioPlaying(false);
      if (sleepMinutes > 0 && sleepRemainingSec === null) setSleepRemainingSec(sleepMinutes * 60);

      if (isNativeAndroid()) {
        // Native MediaPlayer first (same gateway-first candidates). HLS
        // stations the native player cannot handle fall through to the
        // web/hls.js loop below.
        nativeMediaRef.current = {mode: 'radio', state: 'loading'};
        el.pause();
        el.removeAttribute('src');
        el.load();
        const nativeResult = await nativeMediaPlay(candidates.map(resolveDirectMediaUrl), 'radio', 12000, mediaNotificationMetadata(station, 'radio'));
        if (actionId !== radioNavigationIdRef.current || userStoppedRadioRef.current) return false;
        if (nativeResult.ok) {
          nativeMediaRef.current = {mode: 'radio', state: 'playing'};
          if (typeof nativeResult.index === 'number') radioSourceIndexRef.current = nativeResult.index;
          nativeRadioStartedAtRef.current = Date.now();
          radioFailChainRef.current = 0;
          setIsRadioPlaying(true);
          setIsRadioLoading(false);
          return true;
        }
        nativeMediaRef.current = null;
      }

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
              timeoutId = window.setTimeout(() => resolve(false), 20000);
            }),
          ]);
          if (timeoutId !== null) window.clearTimeout(timeoutId);
        }
        if (attemptId !== radioPlayAttemptIdRef.current || actionId !== radioNavigationIdRef.current || userStoppedRadioRef.current) return false;
        if (playResult) {
          radioFailChainRef.current = 0;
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
      // Never fail silently: say so and try the next station (bounded).
      radioFailChainRef.current += 1;
      if (list.length > 1 && radioFailChainRef.current < Math.min(list.length, 4)) {
        const nextIndex = (index + 1) % list.length;
        onStatusToast(`ایستگاه «${station.title}» پخش نشد؛ ایستگاه بعدی را امتحان می‌کنم.`);
        return startRadioAtIndex(nextIndex, list);
      }
      radioFailChainRef.current = 0;
      onStatusToast(`پخش رادیو «${station.title}» برقرار نشد؛ اینترنت یا ایستگاه دیگری را امتحان کنید.`);
      return false;
    },
    [radioStations, clearRadioTimers, pauseMusicOnly, sleepMinutes, sleepRemainingSec, onStatusToast]
  );

  const attemptLiveRadioReconnect = useCallback(
    (reason: 'stalled' | 'ended' | 'error') => {
      if (userStoppedRadioRef.current || !activeRadioStation || currentRadioIndex < 0) return;
      // Native playback owns the stream; web-element events are stale.
      if (nativeMediaRef.current?.mode === 'radio') return;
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
          } else if (nativeMediaRef.current?.mode === 'radio' && nativeMediaRef.current.state === 'paused') {
            userStoppedRadioRef.current = false;
            pauseMusicOnly();
            void nativeMediaResume().then((resumed) => {
              if (resumed) {
                nativeMediaRef.current = {mode: 'radio', state: 'playing'};
                setIsRadioPlaying(true);
                setIsRadioLoading(false);
              } else {
                nativeMediaRef.current = null;
                void startRadioAtIndex(index, radioStations);
              }
            });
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
      if (selectedTrack && directMediaCandidates(selectedTrack).length === 0) {
        onStatusToast('برای این نتیجه لینک پخش مستقیم در دسترس نیست.');
        return;
      }
      const el = musicAudioRef.current;
      if (!el) return;
      if (currentMusicIndex === index) {
        if (isMusicPlaying) {
          pauseMusicOnly();
        } else if (nativeMediaRef.current?.mode === 'music' && nativeMediaRef.current.state === 'paused') {
          pauseRadioOnly();
          void nativeMediaResume().then((resumed) => {
            if (resumed) {
              nativeMediaRef.current = {mode: 'music', state: 'playing'};
              setIsMusicPlaying(true);
              setIsMusicLoading(false);
            } else {
              nativeMediaRef.current = null;
              startMusicAtIndex(index, tracks);
            }
          });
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
    if (!Number.isFinite(val)) return;
    if (nativeMediaRef.current?.mode === 'music') {
      void nativeMediaSeek(val * 1000);
      setMusicTimeSec(val);
      return;
    }
    const el = musicAudioRef.current;
    if (el) {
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
    async (queryText = '') => {
      if (!isOnline) {
        onStatusToast('اتصال به ایستگاه‌های رادیویی زنده نیازمند اینترنت است.');
        return;
      }
      // No categories: empty query = public music list, otherwise manual
      // search. Radio Parsa only via its exact full name.
      const query = queryText.trim();
      const allowParsa = isExactParsaQuery(query);
      setRadioBusy(true);
      setRadioNotice('');
      try {
        const res = await fetch(apiUrl('/api/radio-stations'), {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({query}),
        });
        const parsed = await safeReadJsonResponse<{stations?: MusicTrack[]; notice?: string; error?: string}>(res);
        if (parsed.isHtml || !parsed.data) {
          throw new Error('سرور رادیو موقتاً پاسخ نامعتبر داد؛ لطفاً دوباره امتحان کنید.');
        }
        if (!res.ok) throw new Error(parsed.data.error || 'خطا در دریافت رادیوها');
        // Blocked (political/religious/news/talk) and unplayable stations
        // never show; Parsa only on exact full-name search, and then alone.
        const seenStreamUrls = new Set<string>();
        let list = (Array.isArray(parsed.data.stations) ? parsed.data.stations : []).map(replaceDeadCuratedStation).filter((station) => {
          if (isRestrictedRadioStation(station, allowParsa) || directMediaCandidates(station).length === 0) return false;
          const key = station.streamUrl || station.id;
          if (seenStreamUrls.has(key)) return false;
          seenStreamUrls.add(key);
          return true;
        });
        if (allowParsa) list = list.filter((station) => isParsaStation(station)).slice(0, 1);
        const emptyNotice = query
          ? `برای «${query}» ایستگاه سالم و مرتبطی پیدا نشد.`
          : 'در حال حاضر ایستگاه موسیقی سالم و مرتبطی پیدا نشد.';
        const notice = parsed.data.notice || (list.length === 0 ? emptyNotice : '');
        stopRadioPlayback();
        setCurrentRadioIndex(-1);
        setRadioStations(list);
        setRadioNotice(notice);
        if (notice) {
          onStatusToast(notice);
        } else {
          onStatusToast(`${toPersianDigits(list.length)} ایستگاه رادیویی زنده آماده پخش شد.`);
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
    // Native playback owns the stream; web-element errors are stale.
    if (nativeMediaRef.current?.mode === 'music') return;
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

  // Native playback end/error: music advances like web onEnded, radio
  // reconnects (bounded, so a stream that dies instantly cannot loop).
  const nativeEndedHandlerRef = useRef<(event: {mode: NativeMediaMode; error?: boolean}) => void>(() => {});
  useEffect(() => {
    nativeEndedHandlerRef.current = (event) => {
      if (nativeMediaRef.current?.mode !== event.mode) return;
      nativeMediaRef.current = null;
      if (event.mode === 'music') {
        if (event.error) {
          consecutiveMusicErrorRef.current += 1;
          if (tracks.length > 1 && currentMusicIndex >= 0 && consecutiveMusicErrorRef.current < 3) {
            onStatusToast('پخش این قطعه قطع شد؛ قطعه بعدی را امتحان می‌کنم.');
            startMusicAtIndex((currentMusicIndex + 1) % tracks.length, tracks);
          } else {
            consecutiveMusicErrorRef.current = 0;
            setIsMusicPlaying(false);
            setIsMusicLoading(false);
            onStatusToast('پخش موزیک قطع شد؛ شبکه یا قطعه دیگری را امتحان کنید.');
          }
          return;
        }
        consecutiveMusicErrorRef.current = 0;
        if (tracks.length > 1) {
          handleNextMusic();
        } else {
          setIsMusicPlaying(false);
          setMusicTimeSec(0);
        }
        return;
      }
      // Radio stream ended/died natively.
      setIsRadioPlaying(false);
      if (userStoppedRadioRef.current || currentRadioIndex < 0 || !activeRadioStation) {
        setIsRadioLoading(false);
        return;
      }
      if (Date.now() - nativeRadioStartedAtRef.current < 15000) {
        nativeRadioQuickEndRef.current += 1;
      } else {
        nativeRadioQuickEndRef.current = 0;
      }
      if (nativeRadioQuickEndRef.current >= 3) {
        nativeRadioQuickEndRef.current = 0;
        setIsRadioLoading(false);
        if (radioStations.length > 1) {
          onStatusToast(`ایستگاه «${activeRadioStation.title}» پاسخ نداد؛ ایستگاه بعدی را امتحان می‌کنم.`);
          void startRadioAtIndex((currentRadioIndex + 1) % radioStations.length, radioStations);
        } else {
          onStatusToast(`اتصال رادیو «${activeRadioStation.title}» برقرار نشد؛ منبع یا شبکه را بررسی کنید.`);
        }
        return;
      }
      setIsRadioLoading(true);
      void startRadioAtIndex(currentRadioIndex, radioStations);
    };
  });
  useEffect(() => {
    let handle: {remove: () => Promise<void>} | null = null;
    let cancelled = false;
    void addNativeMediaEndedListener((event) => nativeEndedHandlerRef.current(event)).then((h) => {
      if (cancelled) void h?.remove();
      else handle = h;
    });
    return () => {
      cancelled = true;
      void handle?.remove();
    };
  }, []);

  // Native music has no web timeupdate: poll position/duration while it plays.
  useEffect(() => {
    if (!isMusicPlaying) return;
    const id = window.setInterval(() => {
      if (nativeMediaRef.current?.mode !== 'music' || nativeMediaRef.current.state !== 'playing') return;
      void nativeMediaState().then((state) => {
        if (!state || nativeMediaRef.current?.mode !== 'music') return;
        setMusicTimeSec(state.positionMs / 1000);
        if (state.durationMs > 0) setMusicDurationSec(state.durationMs / 1000);
      });
    }, 500);
    return () => window.clearInterval(id);
  }, [isMusicPlaying]);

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

  // Android media notification sync: mirrors the floating mini player in
  // the notification shade / lock screen for both native and web-fallback
  // playback. Visible while playing, loading or paused; cleared on stop.
  useEffect(() => {
    if (!isNativeAndroid()) return;
    const mode: NativeMediaMode | null =
      activePlayerMode === 'radio' ? 'radio' : activePlayerMode === 'tracks' ? 'music' : null;
    const activeItem = mode === 'radio' ? activeRadioStation : mode === 'music' ? activeMusicTrack : null;
    const playing = mode === 'radio' ? isRadioPlaying : isMusicPlaying;
    const loading = mode === 'radio' ? isRadioLoading : isMusicLoading;
    if (!mode || !activeItem || (!playing && !loading && mediaPausedMode !== mode)) {
      void nativeMediaClearNotification();
      return;
    }
    void nativeMediaUpdateNotification({
      mode,
      ...mediaNotificationMetadata(activeItem, mode),
      playing,
      loading,
      positionMs: mode === 'music' ? Math.round(musicTimeSec * 1000) : 0,
      durationMs: mode === 'music' && musicDurationSec > 0 ? Math.round(musicDurationSec * 1000) : -1,
    });
    // musicTimeSec is read for the position snapshot only; re-notifying on
    // every tick would spam the shade. Play/pause/seek refresh it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    activePlayerMode,
    activeRadioStation,
    activeMusicTrack,
    isRadioPlaying,
    isMusicPlaying,
    isRadioLoading,
    isMusicLoading,
    mediaPausedMode,
    musicDurationSec,
  ]);

  // Notification / lock-screen / headset controls. Native playback is
  // already acted on in the plugin (nativeHandled) and only needs UI sync;
  // next/previous and web-fallback actions run the same logic as the
  // floating mini player buttons.
  const nativeControlHandlerRef = useRef<(event: NativeMediaControlEvent) => void>(() => {});
  useEffect(() => {
    nativeControlHandlerRef.current = (event) => {
      const mode = event.mode;
      if (event.action === 'next') {
        if (mode === 'radio') void handleNextRadio();
        else handleNextMusic();
        return;
      }
      if (event.action === 'previous') {
        if (mode === 'radio') handlePrevRadio();
        else handlePrevMusic();
        return;
      }
      if (event.action === 'seek') {
        if (mode === 'music') handleSeekMusic((event.positionMs || 0) / 1000);
        return;
      }
      if (event.action === 'stop') {
        if (nativeMediaRef.current?.mode === mode) nativeMediaRef.current = null;
        if (mode === 'radio') stopRadioPlayback();
        else stopMusicPlayback();
        return;
      }
      if (event.action === 'pause') {
        if (event.nativeHandled) {
          if (nativeMediaRef.current?.mode === mode) {
            nativeMediaRef.current = {mode, state: 'paused'};
          }
          setMediaPausedMode(mode);
          if (mode === 'radio') { setIsRadioPlaying(false); setIsRadioLoading(false); }
          else { setIsMusicPlaying(false); setIsMusicLoading(false); }
        } else if (mode === 'radio') pauseRadioOnly();
        else pauseMusicOnly();
        return;
      }
      if (event.action === 'play') {
        if (event.nativeHandled) {
          if (nativeMediaRef.current?.mode === mode) {
            nativeMediaRef.current = {mode, state: 'playing'};
          }
          setMediaPausedMode(null);
          if (mode === 'radio') { userStoppedRadioRef.current = false; setIsRadioPlaying(true); setIsRadioLoading(false); }
          else { setIsMusicPlaying(true); setIsMusicLoading(false); }
        } else if (mode === 'radio' && currentRadioIndex >= 0) {
          togglePlayItem(currentRadioIndex, 'radio');
        } else if (mode === 'music' && currentMusicIndex >= 0) {
          togglePlayItem(currentMusicIndex, 'tracks');
        }
      }
    };
  });
  useEffect(() => {
    let handle: {remove: () => Promise<void>} | null = null;
    let cancelled = false;
    void addNativeMediaControlListener((event) => nativeControlHandlerRef.current(event)).then((h) => {
      if (cancelled) void h?.remove();
      else handle = h;
    });
    return () => {
      cancelled = true;
      void handle?.remove();
    };
  }, []);

  const audioEventHandlers = useMemo(
    () => ({
      music: {
        onTimeUpdate: () => {
          if (nativeMediaRef.current?.mode === 'music') return;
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
          if (nativeMediaRef.current?.mode === 'music') return;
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
