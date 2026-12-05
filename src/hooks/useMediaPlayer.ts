import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {toPersianDigits} from '../data/persianLibrary';
import {apiUrl, safeReadJsonResponse} from '../services/apiConfig';
import type {MusicTrack} from '../types/app';

export type RadioCategory = 'iran' | 'world' | 'chill' | 'persian_music' | 'custom';

const RADIO_STORAGE_KEY = 'rmz_radio_stations_v1';

function directMediaCandidates(item: MusicTrack): string[] {
  const values = [item.streamUrl, ...(item.fallbackStreamUrls || []), ...(item.alternateStreamUrls || [])];
  return Array.from(new Set(values.map((value) => String(value || '').trim()).filter((value) => {
    if (!value || value.startsWith('/api/')) return false;
    try { const parsed = new URL(value); return parsed.protocol === 'https:' || parsed.protocol === 'http:'; } catch { return false; }
  })));
}

function resolveDirectMediaUrl(url: string): string {
  return url;
}

type RadioBrowserStation = {
  stationuuid?: string;
  name?: string;
  url?: string;
  url_resolved?: string;
  favicon?: string;
  country?: string;
  language?: string;
  tags?: string;
};

async function queryRadioBrowserDirect(params: URLSearchParams): Promise<RadioBrowserStation[]> {
  const hosts = ['de1.api.radio-browser.info', 'fr1.api.radio-browser.info', 'nl1.api.radio-browser.info', 'at1.api.radio-browser.info'];
  for (const host of hosts) {
    try {
      const response = await fetch(`https://${host}/json/stations/search?${params.toString()}`, {
        headers: {Accept: 'application/json'},
        signal: AbortSignal.timeout(6500),
      });
      if (!response.ok) continue;
      const data = await response.json() as RadioBrowserStation[];
      if (Array.isArray(data) && data.length > 0) return data;
    } catch {
      // Try another public Radio Browser mirror; Android's active VPN/network route is respected.
    }
  }
  return [];
}

async function discoverRadioWithoutBackend(category: RadioCategory, query: string): Promise<MusicTrack[]> {
  const makeParams = (key?: string, value?: string) => {
    const params = new URLSearchParams({limit: '30', hidebroken: 'true', order: 'votes', reverse: 'true'});
    if (key && value) params.set(key, value);
    return params;
  };
  let searches: URLSearchParams[];
  if (category === 'iran') searches = [makeParams('countrycode', 'IR'), makeParams('tag', 'persian'), makeParams('language', 'persian'), makeParams('name', 'persian')];
  else if (category === 'persian_music') searches = [makeParams('tag', 'persian'), makeParams('tag', 'iranian'), makeParams('name', 'persian')];
  else if (category === 'chill') searches = [makeParams('tag', 'chillout'), makeParams('tag', 'ambient'), makeParams('tag', 'piano')];
  else if (category === 'custom' && query.trim()) searches = [makeParams('name', query.trim()), makeParams('tag', query.trim())];
  else searches = [makeParams()];
  const groups = await Promise.all(searches.map((params) => queryRadioBrowserDirect(params)));
  const seen = new Set<string>();
  const tracks: MusicTrack[] = [];
  for (const station of groups.flat()) {
    const streamUrl = String(station.url_resolved || station.url || '').trim();
    const title = String(station.name || '').trim();
    if (!title || !/^https?:\/\//i.test(streamUrl) || seen.has(streamUrl)) continue;
    const track: MusicTrack = {
      id: String(station.stationuuid || streamUrl),
      title,
      artist: [station.country, station.language].filter(Boolean).join(' · ') || 'رادیو اینترنتی',
      artworkUrl: /^https?:\/\//i.test(String(station.favicon || '')) ? station.favicon : undefined,
      streamUrl,
      fallbackStreamUrls: station.url && station.url !== streamUrl ? [station.url] : [],
      isLiveStream: true,
      country: station.country || '',
      tags: station.tags || '',
      source: 'radio',
    };
    if (isRestrictedRadioStation(track)) continue;
    seen.add(streamUrl);
    tracks.push(track);
    if (tracks.length >= 30) break;
  }
  return tracks;
}
const RESTRICTED_RADIO_TERMS = [
  // Named Persian political/news broadcasters and stations explicitly excluded by the product owner.
  'ایران اینترنشنال', 'iran international', 'iranintl', 'iranintl.com',
  'رادیو پارسا', 'radio parsa', 'parsa radio',
  'رادیو فردا', 'radio farda', 'radiofarda',
  'رادیو مجاهد', 'radio mojahed', 'radio mujahed',
  'بی بی سی فارسی', 'bbc persian', 'bbc.com/persian', 'رادیو بی بی سی',
  'رادیو زمانه', 'radio zamaneh', 'rfi persian', 'رادیو فرانسه فارسی',
  'زن زندگی آزادی', 'woman life freedom', 'woman life liberty', 'zan zendegi azadi', 'zendegi azadi',
  'radio zza', 'رادیو زن زندگی آزادی',
  // Exclude all news, political discussion, commentary and spoken-current-affairs formats.
  'politics', 'political', 'politics talk', 'political news', 'current affairs',
  'opposition', 'activist', 'activism', 'protest', 'revolution', 'regime change',
  'government', 'parliament', 'election', 'party politics', 'campaign',
  'news', 'news radio', 'world news', 'iran news', 'breaking news', 'headline',
  'talk', 'talk radio', 'talk show', 'discussion', 'debate', 'commentary',
  'interview', 'report', 'bulletin', 'analysis', 'editorial', 'public affairs',
  'اخبار', 'خبر', 'خبر فوری', 'خبر سیاسی', 'اخبار سیاسی', 'اخبار روز',
  'تحلیل', 'تحلیل سیاسی', 'گفتگو', 'گفت و گو', 'گفتگوی سیاسی', 'گفت و گوی سیاسی',
  'مناظره', 'مناظره سیاسی', 'مصاحبه', 'گزارش خبری', 'رسانه خبری', 'صدای خبر',
  'اپوزیسیون', 'صدای اپوزیسیون', 'فعال سیاسی', 'اعتراضات سیاسی',
  'سیاست', 'سیاسی', 'انتخابات', 'مجلس', 'دولت',
];

function normalizeRadioFilterText(value: string): string {
  return value.toLocaleLowerCase('fa')
    .replace(/[يى]/g, 'ی').replace(/ك/g, 'ک')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
}

const MUSIC_ONLY_RADIO_TERMS = [
  'music', 'musical', 'pop', 'jazz', 'rock', 'classical', 'electronic',
  'dance', 'blues', 'reggae', 'metal', 'indie', 'soul', 'funk', 'ambient',
  'chillout', 'lounge', 'instrumental', 'house', 'techno', 'disco', 'folk',
  'traditional', 'oldies', 'easy listening', 'piano', 'soundtrack',
  'موسیقی', 'موزیک', 'آهنگ', 'پاپ', 'سنتی', 'بی کلام', 'بی کلامی',
  'جاز', 'راک', 'کلاسیک', 'پیانو', 'آرامش',
];

function isRestrictedRadioStation(station: Partial<MusicTrack>): boolean {
  // Conservative allow-through: only stations explicitly described as music are listed.
  // This avoids relying on a directory's country/language label as proof that a station is safe.
  const normalized = normalizeRadioFilterText([
    station.id, station.title, station.artist, station.album, station.tags,
    station.country, station.externalUrl, station.streamUrl,
  ].filter(Boolean).join(' '));
  const words = new Set(normalized.split(' '));
  if (
    (words.has('زن') && words.has('زندگی') && words.has('آزادی')) ||
    (words.has('woman') && words.has('life') && words.has('freedom')) ||
    (words.has('zan') && words.has('zendegi') && words.has('azadi')) ||
    words.has('zza')
  ) return true;
  if (RESTRICTED_RADIO_TERMS.some((term) => {
    const normalizedTerm = normalizeRadioFilterText(term);
    return normalizedTerm.length > 0 && normalized.includes(normalizedTerm);
  })) return true;
  const musicDescription = normalizeRadioFilterText([
    station.title, station.artist, station.album, station.tags, station.country,
  ].filter(Boolean).join(' '));
  const musicWords = new Set(musicDescription.split(' '));
  return !MUSIC_ONLY_RADIO_TERMS.some((term) => {
    const normalizedTerm = normalizeRadioFilterText(term);
    if (!normalizedTerm) return false;
    return normalizedTerm.includes(' ')
      ? musicDescription.includes(normalizedTerm)
      : musicWords.has(normalizedTerm);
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
  startRadioAtIndex: (index: number, list?: MusicTrack[]) => void;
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
      return raw ? (JSON.parse(raw) as MusicTrack[]).filter((station)=>!isRestrictedRadioStation(station)) : [];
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
  const radioSourceCandidatesRef = useRef<string[]>([]);
  const radioSourceIndexRef = useRef<number>(0);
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
    clearRadioTimers();
    radioReconnectAttemptsRef.current = 0;
    const el = radioAudioRef.current;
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
    (index: number, list: MusicTrack[] = radioStations) => {
      if (index < 0 || index >= list.length) return;
      const station = list[index];
      if (isRestrictedRadioStation(station)) {
        onStatusToast('این ایستگاه به‌دلیل محتوای خبری یا سیاسی در رفیقو قابل پخش نیست.');
        setRadioStations((previous) => previous.filter((item) => !isRestrictedRadioStation(item)));
        return;
      }
      const el = radioAudioRef.current;
      if (!el) return;
      const candidates = directMediaCandidates(station);
      if (!candidates.length) { onStatusToast(`برای «${station.title}» لینک مستقیم معتبری وجود ندارد.`); return; }

      userStoppedRadioRef.current = false;
      clearRadioTimers();
      radioReconnectAttemptsRef.current = 0;
      pauseMusicOnly();
      radioSourceCandidatesRef.current = candidates;
      radioSourceIndexRef.current = 0;
      setCurrentRadioIndex(index);
      setIsRadioLoading(true);
      setIsRadioPlaying(false);
      if (sleepMinutes > 0 && sleepRemainingSec === null) setSleepRemainingSec(sleepMinutes * 60);

      el.src = resolveDirectMediaUrl(candidates[0]);
      el.load();
      void el.play().then(() => {
        setIsRadioPlaying(true); setIsRadioLoading(false);
      }).catch(() => {
        if (radioSourceCandidatesRef.current.length > 1) {
          radioSourceIndexRef.current = 1;
          el.src = resolveDirectMediaUrl(radioSourceCandidatesRef.current[1]);
          el.load();
          void el.play().then(() => { setIsRadioPlaying(true); setIsRadioLoading(false); }).catch(() => {
            setIsRadioLoading(false); setIsRadioPlaying(false);
            onStatusToast(`مسیرهای مستقیم ایستگاه «${station.title}» پاسخ ندادند.`);
          });
        } else {
          setIsRadioLoading(false); setIsRadioPlaying(false);
          onStatusToast(`ایستگاه «${station.title}» از مسیر مستقیم قابل پخش نیست.`);
        }
      });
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
        setIsRadioPlaying(false); setIsRadioLoading(false);
        onStatusToast(`اتصال رادیو «${activeRadioStation.title}» برقرار نشد؛ منبع یا شبکه را بررسی کنید.`);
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

  const handleNextRadio = useCallback(() => {
    if (radioStations.length === 0) return;
    const nextIdx = currentRadioIndex + 1 >= radioStations.length ? 0 : currentRadioIndex + 1;
    startRadioAtIndex(nextIdx, radioStations);
  }, [radioStations, currentRadioIndex, startRadioAtIndex]);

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
        // First query public Radio Browser mirrors directly from this phone. No Refigho server/proxy is involved.
        let list = await discoverRadioWithoutBackend(category, customQueryText);
        let notice = '';
        if (list.length > 0) {
          notice = 'فهرست رادیو مستقیماً از دایرکتوری عمومی دریافت شد؛ پخش صدا نیز مستقیم از گوشی انجام می‌شود.';
        } else {
          // Keep the existing discovery API as a secondary fallback if public mirrors are unreachable.
          const res = await fetch(apiUrl('/api/radio-stations'), {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({category, query: customQueryText}),
          });
          const parsed = await safeReadJsonResponse<{stations?: MusicTrack[]; notice?: string; error?: string}>(res);
          if (parsed.isHtml || !parsed.data) throw new Error('دایرکتوری‌های مستقیم و سرویس پشتیبان رادیو در دسترس نیستند.');
          if (!res.ok) throw new Error(parsed.data.error || 'خطا در دریافت رادیوها');
          list = Array.isArray(parsed.data.stations) ? parsed.data.stations.filter((station) => !isRestrictedRadioStation(station)) : [];
          notice = parsed.data.notice || '';
        }
        // Final client-side gate: every source (direct directory or backend fallback) is filtered.
        list = (Array.isArray(list) ? list : []).filter((station) => !isRestrictedRadioStation(station));
        stopRadioPlayback();
        setCurrentRadioIndex(-1);
        setRadioStations(list);
        setRadioNotice(notice);
        if (notice) onStatusToast(notice);
        else if (list.length > 0) onStatusToast(`${toPersianDigits(list.length)} ایستگاه رادیویی زنده آماده پخش شد.`);
        else onStatusToast('ایستگاهی با این عبارت پیدا نشد؛ دسته‌بندی دیگری را امتحان کنید.');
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
          if (!userStoppedRadioRef.current && activeRadioStation) {
            attemptLiveRadioReconnect('ended');
          } else {
            setIsRadioPlaying(false);
          }
        },
        onError: () => attemptLiveRadioReconnect('error'),
      },
    }),
    [tracks.length, handleNextMusic, handleMusicError, isRadioPlaying, activeRadioStation, attemptLiveRadioReconnect]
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
