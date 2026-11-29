import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  Check,
  Droplets,
  Edit3,
  Footprints,
  Hand,
  Heart,
  HelpCircle,
  Moon,
  PauseCircle,
  Sparkles,
  Square,
  Sun,
  Utensils,
  Volume2,
  VolumeX,
  Wind,
  X,
  Eye,
} from 'lucide-react';
import type {AudioLibraryEntry, VoiceName} from '../types/app';
import {toPersianDigits} from '../data/persianLibrary';
import {
  PET_DECAY_CONFIG,
  applyElapsedDecay,
  applyFeedInteraction,
  applyWaterInteraction,
  buildTapReaction,
  getBehaviorLabelFa,
  loadPetState,
  pickPersonalizedGreeting,
  resolvePetUserName,
  savePetState,
  type PetBehavior,
  type PetHitZone,
  type PetMode,
  type PetPersistedState,
} from '../services/petStateService';
import {RefighoPetCanvas} from './pet/RefighoPetCanvas';
import {getFloatingPetStatus, isNativeAndroid, requestFloatingPetMicrophonePermission, requestFloatingPetPermission, setFloatingPetAuthContext, setFloatingPetSettings, startFloatingPet, stopFloatingPet} from '../services/nativeAndroidBridge';
import {getAuthenticatedHeaders} from '../services/sponsorAdsService';
import {getCloudApiBaseUrl} from '../services/apiConfig';

interface RefighoPetViewProps {
  myName: string;
  isSpeaking: boolean;
  masterSpeakerEnabled: boolean;
  onUpdateMyName: (name: string) => void;
  onSpeakText: (
    text: string,
    title: string,
    category: AudioLibraryEntry['category'],
    voiceName?: VoiceName,
    style?: string
  ) => Promise<void>;
  onStopSpeech: () => void;
  onStatusToast: (msg: string) => void;
}

const MODE_OPTIONS: {id: PetMode; label: string; icon: React.FC<{className?: string}>}[] = [
  {id: 'active', label: 'فعال', icon: Sun},
  {id: 'calm', label: 'آرام', icon: Wind},
  {id: 'sleep', label: 'خواب', icon: Moon},
];

const QUICK_ACTIONS: {
  behavior: PetBehavior;
  label: string;
  icon: React.FC<{className?: string}>;
}[] = [
  {behavior: 'look_around', label: 'نگاه به اطراف', icon: Eye},
  {behavior: 'walk', label: 'قدم زدن', icon: Footprints},
  {behavior: 'jump_happy', label: 'پرش و شادی', icon: Sparkles},
  {behavior: 'wave', label: 'دست تکان دادن', icon: Hand},
  {behavior: 'sit_rest', label: 'نشستن و استراحت', icon: PauseCircle},
  {behavior: 'think_surprise', label: 'فکر و تعجب', icon: HelpCircle},
];

export const RefighoPetView: React.FC<RefighoPetViewProps> = ({
  myName,
  isSpeaking,
  masterSpeakerEnabled,
  onUpdateMyName,
  onSpeakText,
  onStopSpeech,
  onStatusToast,
}) => {
  const [petState, setPetState] = useState<PetPersistedState>(() => loadPetState());
  const [behavior, setBehavior] = useState<PetBehavior>(() =>
    petState.mode === 'sleep' ? 'sleep' : 'idle'
  );
  const [behaviorNonce, setBehaviorNonce] = useState(0);
  const [voiceFeedbackEnabled, setVoiceFeedbackEnabled] = useState(true);
  const [petVoiceChoice, setPetVoiceChoice] = useState<string>(() => {
    try { return localStorage.getItem('refigho_floating_pet_voice_v1') || 'robot'; } catch { return 'robot'; }
  });

  const {displayName, hasCustomName} = useMemo(() => resolvePetUserName(myName), [myName]);
  const [speechText, setSpeechText] = useState<string>(() =>
    petState.mode === 'sleep'
      ? `شب بخیر ${displayName}... اگر صدام بزنی یا لمسم کنی بیدار می‌شم.`
      : `سلام ${displayName} عزیز! من رفیقو هستم؛ بزن قدش یا با من بازی کن.`
  );

  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(hasCustomName ? displayName : '');
  const pendingThankYouRef = useRef<string | null>(null);
  const pendingThankYouTitleRef = useRef<string>('تشکر رفیقو');
  const petStateRef = useRef<PetPersistedState>(petState);
  petStateRef.current = petState;
  const petModeRef = useRef<PetMode>(petState.mode);
  petModeRef.current = petState.mode;
  const lastSavedAtRef = useRef<number>(Date.now());
  const lastSavedJsonRef = useRef<string>('');

  const persistIfNeeded = useCallback((next: PetPersistedState, force = false) => {
    const serialized = JSON.stringify(next);
    if (serialized === lastSavedJsonRef.current) return;
    const now = Date.now();
    if (!force && now - lastSavedAtRef.current < 5 * 60_000) return;
    savePetState(next);
    lastSavedJsonRef.current = serialized;
    lastSavedAtRef.current = now;
  }, []);

  const commitPetState = useCallback(
    (updater: (settledCurrent: PetPersistedState, now: number) => PetPersistedState) => {
      const now = Date.now();
      const settled = applyElapsedDecay(petStateRef.current, now);
      const next = updater(settled, now);
      petStateRef.current = next;
      petModeRef.current = next.mode;
      setPetState(next);
      persistIfNeeded(next, true);
      return next;
    },
    [persistIfNeeded]
  );

  // Foreground periodic decay ticker + background pause & resume catch-up (single timer & listener set)
  useEffect(() => {
    // Persist initial loaded state once so reopened offline decay is reflected in localStorage
    persistIfNeeded(petStateRef.current, true);

    let intervalId: number | null = null;

    const syncDecay = (forceSave: boolean) => {
      const now = Date.now();
      const current = petStateRef.current;
      const decayed = applyElapsedDecay(current, now);
      if (decayed !== current) {
        const visibleStatsChanged =
          decayed.hunger !== current.hunger ||
          decayed.hydration !== current.hydration ||
          decayed.happiness !== current.happiness;
        petStateRef.current = decayed;
        setPetState(decayed);
        persistIfNeeded(decayed, forceSave || visibleStatsChanged);
      } else if (forceSave) {
        persistIfNeeded(current, true);
      }
    };

    const startTicker = () => {
      if (intervalId !== null || document.hidden) return;
      intervalId = window.setInterval(() => {
        if (!document.hidden) {
          syncDecay(false);
        }
      }, PET_DECAY_CONFIG.tickIntervalMs);
    };

    const stopTicker = () => {
      if (intervalId !== null) {
        window.clearInterval(intervalId);
        intervalId = null;
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        stopTicker();
        syncDecay(true);
      } else {
        syncDecay(false);
        startTicker();
      }
    };

    const handlePageShow = () => {
      if (!document.hidden) {
        syncDecay(false);
        startTicker();
      }
    };

    const handlePageHide = () => {
      stopTicker();
      syncDecay(true);
    };

    if (!document.hidden) {
      startTicker();
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pageshow', handlePageShow);
    window.addEventListener('pagehide', handlePageHide);

  return () => {
      stopTicker();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pageshow', handlePageShow);
      window.removeEventListener('pagehide', handlePageHide);
      persistIfNeeded(petStateRef.current, true);
    };
  }, [persistIfNeeded]);

  useEffect(() => {
    setNameDraft(hasCustomName ? displayName : '');
  }, [displayName, hasCustomName]);

  const speakIfAllowed = useCallback(
    (text: string, title: string) => {
      setSpeechText(text);
      if (!voiceFeedbackEnabled) return;
      if (!masterSpeakerEnabled) {
        onStatusToast('بلندگوی اصلی برنامه در نوار بالا خاموش است.');
        return;
      }
      const voiceName: VoiceName = petVoiceChoice === 'robot' ? 'Puck' : petVoiceChoice as VoiceName;
      const style = petVoiceChoice === 'robot'
        ? 'Friendly playful Persian robot companion voice, slightly synthetic and bright, clear Tehran Persian pronunciation, warm and expressive, not monotone.'
        : undefined;
      void onSpeakText(text, title, 'custom', voiceName, style);
    },
    [masterSpeakerEnabled, onSpeakText, onStatusToast, voiceFeedbackEnabled, petVoiceChoice]
  );

  const triggerPetBehavior = useCallback((nextBehavior: PetBehavior) => {
    setBehavior(nextBehavior);
    setBehaviorNonce((n) => n + 1);
  }, []);

  const handleModeChange = useCallback(
    (nextMode: PetMode) => {
      const prevMode = petModeRef.current;
      pendingThankYouRef.current = null;
      commitPetState((settled, now) => ({
        ...settled,
        mode: nextMode,
        lastInteractionAt: now,
      }));

      if (nextMode === 'sleep') {
        triggerPetBehavior('sleep');
        setSpeechText(`باشه ${displayName} جان، می‌رم یکم استراحت کنم...`);
      } else if (prevMode === 'sleep') {
        triggerPetBehavior('wake_up');
        speakIfAllowed(`بیدار شدم ${displayName} جان! خیلی سرحالم!`, 'بیدار شدن رفیقو');
      } else if (nextMode === 'calm') {
        triggerPetBehavior('sit_rest');
        setSpeechText(`حالت آرام فعال شد ${displayName}. کنارتم و حواسم هست.`);
      } else {
        triggerPetBehavior('idle');
        setSpeechText(`حالت فعال روشنه ${displayName}! آماده‌ام با هم سرگرم بشیم.`);
      }
    },
    [commitPetState, displayName, speakIfAllowed, triggerPetBehavior]
  );

  const handleGreeting = useCallback(() => {
    pendingThankYouRef.current = null;
    const picked = pickPersonalizedGreeting(displayName, petStateRef.current.lastGreetingIndex);
    commitPetState((settled, now) => ({
      ...settled,
      mode: settled.mode === 'sleep' ? 'active' : settled.mode,
      happiness: Math.min(100, settled.happiness + 4),
      lastGreetingIndex: picked.index,
      lastInteractionAt: now,
      totalInteractions: settled.totalInteractions + 1,
    }));
    triggerPetBehavior(picked.behavior);
    speakIfAllowed(picked.text, 'خوشامدگویی رفیقو');
  }, [commitPetState, displayName, speakIfAllowed, triggerPetBehavior]);

  const handleFeed = useCallback(() => {
    let feedbackText = '';
    commitPetState((settled, now) => {
      const {nextState, text} = applyFeedInteraction(settled, displayName, now);
      feedbackText = text;
      return nextState;
    });
    pendingThankYouRef.current = feedbackText;
    pendingThankYouTitleRef.current = 'تشکر رفیقو بعد از غذا';
    setSpeechText(`به به! چه خوراکی خوشمزه‌ای ${displayName} جان...`);
    triggerPetBehavior('eat');
  }, [commitPetState, displayName, triggerPetBehavior]);

  const handleWater = useCallback(() => {
    let feedbackText = '';
    commitPetState((settled, now) => {
      const {nextState, text} = applyWaterInteraction(settled, displayName, now);
      feedbackText = text;
      return nextState;
    });
    pendingThankYouRef.current = feedbackText;
    pendingThankYouTitleRef.current = 'تشکر رفیقو بعد از آب';
    setSpeechText(`چه آب خنکی ${displayName} عزیز...`);
    triggerPetBehavior('drink');
  }, [commitPetState, displayName, triggerPetBehavior]);

  const handleTapPet = useCallback(
    (zone: PetHitZone) => {
      pendingThankYouRef.current = null;
      const wasSleeping = petModeRef.current === 'sleep';
      const reaction = buildTapReaction(zone, displayName, wasSleeping);

      commitPetState((settled, now) => ({
        ...settled,
        mode: wasSleeping ? 'active' : settled.mode,
        happiness: Math.min(100, settled.happiness + 3),
        lastInteractionAt: now,
        totalInteractions: settled.totalInteractions + 1,
      }));
      triggerPetBehavior(reaction.behavior);
      speakIfAllowed(reaction.text, 'واکنش رفیقو');
    },
    [commitPetState, displayName, speakIfAllowed, triggerPetBehavior]
  );

  const handleBehaviorSettled = useCallback(
    (finished: PetBehavior) => {
      if (finished === 'eat' || finished === 'drink') {
        const thankYou = pendingThankYouRef.current;
        pendingThankYouRef.current = null;
        triggerPetBehavior('celebrate');
        if (thankYou) {
          speakIfAllowed(thankYou, pendingThankYouTitleRef.current);
        }
        return;
      }

      if (petModeRef.current === 'sleep') {
        setBehavior('sleep');
      } else {
        setBehavior('idle');
      }
    },
    [speakIfAllowed, triggerPetBehavior]
  );

  const handleQuickBehavior = useCallback(
    (chosen: PetBehavior) => {
      pendingThankYouRef.current = null;
      if (petModeRef.current === 'sleep') {
        commitPetState((settled, now) => ({
          ...settled,
          mode: 'active',
          lastInteractionAt: now,
        }));
      }
      triggerPetBehavior(chosen);
      if (chosen === 'think_surprise') {
        setSpeechText(`اوه! ${displayName}، بذار یه لحظه روش فکر کنم...`);
      } else if (chosen === 'sit_rest') {
        setSpeechText(`یکم می‌شینم و کنارت نفس می‌کشم ${displayName}.`);
      } else if (chosen === 'jump_happy') {
        setSpeechText(`ایول ${displayName}! کلی انرژی مثبت دارم!`);
      } else if (chosen === 'wave') {
        setSpeechText(`سلام سلام ${displayName} عزیز!`);
      } else if (chosen === 'walk') {
        setSpeechText(`دارم یه قدم کوتاه می‌زنم ${displayName}.`);
      } else if (chosen === 'look_around') {
        setSpeechText(`ببینم دوروبر چه خبره ${displayName}...`);
      }
    },
    [commitPetState, displayName, triggerPetBehavior]
  );

  const handleSaveName = useCallback(() => {
    const cleaned = nameDraft.trim();
    if (!cleaned) {
      onStatusToast('لطفاً نام خودت را وارد کن.');
      return;
    }
    onUpdateMyName(cleaned);
    setEditingName(false);
    triggerPetBehavior('wave');
    speakIfAllowed(`عالی شد ${cleaned} جان! از این به بعد با اسم خودت صدات می‌کنم.`, 'آشنایی رفیقو');
  }, [nameDraft, onStatusToast, onUpdateMyName, speakIfAllowed, triggerPetBehavior]);

              const [floatingPetRunning, setFloatingPetRunning] = useState(false);
  const [floatingPetBusy, setFloatingPetBusy] = useState(false);
  const [petReminderMinutes, setPetReminderMinutes] = useState(15);
  const [petEscalationSeconds, setPetEscalationSeconds] = useState(45);
  const [petAttentionEnabled, setPetAttentionEnabled] = useState(true);
  const [petVoiceEnabled, setPetVoiceEnabled] = useState(true);
  const [petSettingsOpen, setPetSettingsOpen] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem('refigho_floating_pet_settings_v1');
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (saved.intervalMinutes) setPetReminderMinutes(Math.max(1, Math.min(180, saved.intervalMinutes)));
      if (saved.escalationSeconds) setPetEscalationSeconds(Math.max(10, Math.min(180, saved.escalationSeconds)));
      if (typeof saved.enabled === 'boolean') setPetAttentionEnabled(saved.enabled);
      if (typeof saved.voiceEnabled === 'boolean') setPetVoiceEnabled(saved.voiceEnabled);
    } catch {}
  }, []);

  const saveFloatingPetSettings = useCallback(async () => {
    const settings = {intervalMinutes: petReminderMinutes, escalationSeconds: petEscalationSeconds, enabled: petAttentionEnabled, voiceEnabled: petVoiceEnabled};
    try { localStorage.setItem('refigho_floating_pet_settings_v1', JSON.stringify(settings)); } catch {}
    const result = await setFloatingPetSettings(settings);
    onStatusToast(result.ok ? 'تنظیمات پت شناور ذخیره شد.' : 'تنظیمات در برنامه ذخیره شد؛ اعمال روی سرویس شناور به نسخه اندروید نیاز دارد.');
  }, [petReminderMinutes, petEscalationSeconds, petAttentionEnabled, petVoiceEnabled, onStatusToast]);

  useEffect(() => {
    if (!isNativeAndroid()) return;
    void getFloatingPetStatus().then((status) => setFloatingPetRunning(status.running)).catch(() => {});
  }, []);

  useEffect(() => {
    if (!isNativeAndroid()) return;
    let cancelled = false;
    const syncVoiceAuth = async () => {
      try {
        const headers = await getAuthenticatedHeaders();
        const token = headers.Authorization?.replace(/^Bearer\\s+/i, '') || '';
        if (cancelled || !token) return;
        await setFloatingPetAuthContext({
          token,
          apiBase: getCloudApiBaseUrl() || 'https://refigho.ai.studio',
          assistantName: 'رفیقو',
          userName: myName?.trim() || 'دوست من',
        });
      } catch { /* voice chat will report if authentication is unavailable */ }
    };
    void syncVoiceAuth();
    const timer = window.setInterval(() => void syncVoiceAuth(), 25 * 60 * 1000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [myName]);

  const toggleFloatingPet = useCallback(async () => {
    if (!isNativeAndroid()) {
      onStatusToast('پت شناور فقط در نسخه اندروید قابل اجراست.');
      return;
    }
    setFloatingPetBusy(true);
    try {
      const status = await getFloatingPetStatus();
      if (status.running) {
        const stopped = await stopFloatingPet();
        if (stopped.ok) { setFloatingPetRunning(false); onStatusToast('پت شناور خاموش شد.'); }
        return;
      }
      if (!status.permissionGranted) {
        await requestFloatingPetPermission();
        onStatusToast('اجازه «نمایش روی برنامه‌های دیگر» را برای رفیقو فعال کن؛ سپس دوباره همین دکمه را بزن.');
        return;
      }
      const mic = await requestFloatingPetMicrophonePermission();
      if (!mic.granted) {
        onStatusToast(mic.requested ? 'اجازه میکروفون را تأیید کن؛ سپس دوباره پت شناور را فعال کن.' : 'برای گفت‌وگوی صوتی، دسترسی میکروفون را در تنظیمات برنامه روشن کن.');
        return;
      }
      const started = await startFloatingPet();
      if (started.ok) { setFloatingPetRunning(true); onStatusToast('رفیقو روی صفحه شناور شد؛ برای حرف‌زدن یک‌بار روی خودش بزن.'); }
      else onStatusToast(started.permissionRequired ? 'ابتدا اجازه نمایش شناور را فعال کن.' : 'شروع پت شناور انجام نشد.');
    } catch {
      onStatusToast('ارتباط با سرویس پت شناور برقرار نشد.');
    } finally { setFloatingPetBusy(false); }
  }, [onStatusToast]);



  return (
    <div className="space-y-4 sm:space-y-5">
      <section className="luxury-card p-4 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="font-bold text-sm text-slate-800 dark:text-slate-100">پت شناور روی صفحه گوشی</div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">رفیقو را روی صفحه اصلی و برنامه‌های دیگر نمایش بده.</p>
        </div>
        <button type="button" disabled={floatingPetBusy} onClick={() => void toggleFloatingPet()}
          className={`shrink-0 min-h-10 px-4 rounded-xl text-xs font-bold text-white disabled:opacity-50 ${floatingPetRunning ? 'bg-rose-600' : 'bg-teal-600'}`}>
          {floatingPetBusy ? '...' : floatingPetRunning ? 'خاموش کردن' : 'فعال‌سازی'}
        </button>
      </section>


      <section className="luxury-card p-4 space-y-3">
        <button type="button" onClick={() => setPetSettingsOpen((open) => !open)} className="w-full flex items-center justify-between gap-3 text-right">
          <span className="font-bold text-sm text-slate-800 dark:text-slate-100">تنظیمات هوشمندی و تعامل پت شناور</span>
          <span className="text-xs text-teal-700 dark:text-teal-300">{petSettingsOpen ? 'بستن' : 'تنظیم زمان و صدا'}</span>
        </button>
        {petSettingsOpen && (
          <div className="space-y-3 border-t border-[var(--luxury-border)] pt-3">
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700 dark:text-slate-200">
              هر چند وقت یک‌بار رفیقو صدایت کند یا تق‌تق بزند؟
              <select value={petReminderMinutes} onChange={(e) => setPetReminderMinutes(Number(e.target.value))} className="h-10 rounded-xl border border-[var(--luxury-border)] bg-[var(--luxury-bg)] px-3">
                <option value={1}>هر ۱ دقیقه (آزمایشی)</option><option value={5}>هر ۵ دقیقه</option><option value={10}>هر ۱۰ دقیقه</option><option value={15}>هر ۱۵ دقیقه</option><option value={30}>هر ۳۰ دقیقه</option><option value={60}>هر یک ساعت</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700 dark:text-slate-200">
              اگر جواب ندادی، بعد از چه مدتی محکم‌تر ضربه بزند؟
              <select value={petEscalationSeconds} onChange={(e) => setPetEscalationSeconds(Number(e.target.value))} className="h-10 rounded-xl border border-[var(--luxury-border)] bg-[var(--luxury-bg)] px-3">
                <option value={15}>۱۵ ثانیه</option><option value={30}>۳۰ ثانیه</option><option value={45}>۴۵ ثانیه</option><option value={60}>۱ دقیقه</option><option value={90}>۱ دقیقه و نیم</option>
              </select>
            </label>
            <label className="flex items-center justify-between text-xs text-slate-700 dark:text-slate-200"><span>تق‌تق و یادآوری خودکار</span><input type="checkbox" checked={petAttentionEnabled} onChange={(e) => setPetAttentionEnabled(e.target.checked)} /></label>
            <label className="flex items-center justify-between text-xs text-slate-700 dark:text-slate-200"><span>صدای فارسی رفیقو</span><input type="checkbox" checked={petVoiceEnabled} onChange={(e) => setPetVoiceEnabled(e.target.checked)} /></label>
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700 dark:text-slate-200">
              صدای اختصاصی پت شناور
              <select value={petVoiceChoice} onChange={(e) => { const value = e.target.value; setPetVoiceChoice(value); try { localStorage.setItem('refigho_floating_pet_voice_v1', value); } catch {} }} className="h-10 rounded-xl border border-[var(--luxury-border)] bg-[var(--luxury-bg)] px-3">
                <option value="robot">ربات رفیقو · شاد و دوستانه</option>
                <option value="Kore">نگین · خانم گرم و صمیمی</option>
                <option value="Zephyr">نسیم · خانم آرام و دلنشین</option>
                <option value="Charon">رادین · آقا بم و متین</option>
                <option value="Fenrir">آرش · آقا رسا و پرقدرت</option>
                <option value="Puck">پویا · جوان و شاداب</option>
              </select>
              <span className="font-normal text-[11px] text-slate-500">انتخاب مستقل از صدای اصلی برنامه ذخیره می‌شود و از موتور آنلاین استودیویی نسخه ۴ استفاده می‌کند.</span>
            </label>
            <button type="button" onClick={() => { const voiceName: VoiceName = petVoiceChoice === 'robot' ? 'Puck' : petVoiceChoice as VoiceName; const style = petVoiceChoice === 'robot' ? 'Friendly playful Persian robot companion voice, slightly synthetic and bright, clear Tehran Persian pronunciation, warm and expressive, not monotone.' : undefined; void onSpeakText('سلام! من رفیقوی کوچولوی تو هستم. آماده‌ام باهات حرف بزنم.', 'پیش‌نمایش صدای پت', 'custom', voiceName, style); }} className="w-full h-10 rounded-xl border border-teal-700 text-teal-800 dark:text-teal-300 text-xs font-bold">پیش‌شنیدن صدای انتخاب‌شده</button>
            <button type="button" onClick={() => void saveFloatingPetSettings()} className="w-full h-10 rounded-xl bg-teal-700 text-white text-xs font-bold">ذخیره تنظیمات پت شناور</button>
            <p className="text-[11px] leading-5 text-slate-500">اگر به تق‌تق اول واکنش نشان ندهی، رفیقو یک ضربه قوی‌تر با افکت ترک نمایشی اجرا می‌کند. این افکت به شیشه واقعی گوشی آسیبی نمی‌زند.</p>
          </div>
        )}
      </section>

      {/* Compact Header + Behavioral Mode Switcher */}
      <section className="luxury-card p-4 sm:p-5 flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
              پت رفیقو
            </h1>
            <span className="px-2.5 py-0.5 rounded-lg text-[11px] font-bold bg-cyan-500/12 text-cyan-800 dark:text-cyan-300 border border-cyan-500/25">
              {getBehaviorLabelFa(behavior)}
            </span>
          </div>

          {!editingName ? (
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
              <span>
                همراه اختصاصی{' '}
                <strong className="text-slate-900 dark:text-white">{displayName}</strong>
                {!hasCustomName && ' (نامت را وارد کن تا با اسم خودت صدایت کند)'}
              </span>
              <button
                type="button"
                onClick={() => setEditingName(true)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[var(--luxury-subtle)] border border-[var(--luxury-border)] text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:brightness-95 cursor-pointer"
              >
                <Edit3 className="w-3 h-3" />
                <span>{hasCustomName ? 'تغییر نام' : 'ثبت نام'}</span>
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <input
                type="text"
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSaveName();
                  if (e.key === 'Escape') setEditingName(false);
                }}
                placeholder="مثلاً: بهمن، سارا..."
                maxLength={28}
                className="h-9 px-3 rounded-xl border border-[var(--luxury-border)] bg-[var(--luxury-bg)] text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-2 focus:outline-cyan-500"
              />
              <button
                type="button"
                onClick={handleSaveName}
                className="h-9 px-3 rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>ذخیره</span>
              </button>
              <button
                type="button"
                onClick={() => setEditingName(false)}
                aria-label="انصراف"
                className="h-9 w-9 rounded-xl border border-[var(--luxury-border)] flex items-center justify-center text-slate-500 hover:text-slate-800 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 self-start sm:self-center">
          <div
            className="inline-flex p-1 rounded-2xl bg-[var(--luxury-subtle)] border border-[var(--luxury-border)]"
            role="group"
            aria-label="حالت رفتاری رفیقو"
          >
            {MODE_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const active = petState.mode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleModeChange(opt.id)}
                  className={`min-h-[38px] px-3 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                    active
                      ? 'bg-[var(--luxury-accent)] text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => {
              if (isSpeaking) onStopSpeech();
              setVoiceFeedbackEnabled((v) => !v);
            }}
            title={voiceFeedbackEnabled ? 'پخش صوتی رفیقو روشن است' : 'پخش صوتی رفیقو بی‌صداست'}
            aria-label={voiceFeedbackEnabled ? 'بی‌صدا کردن رفیقو' : 'روشن کردن صدای رفیقو'}
            className={`min-h-[42px] min-w-[42px] rounded-2xl border flex items-center justify-center cursor-pointer transition-colors ${
              voiceFeedbackEnabled && masterSpeakerEnabled
                ? 'border-cyan-500/40 bg-cyan-500/12 text-cyan-700 dark:text-cyan-300'
                : 'border-[var(--luxury-border)] bg-[var(--luxury-subtle)] text-slate-500 dark:text-slate-400'
            }`}
          >
            {voiceFeedbackEnabled && masterSpeakerEnabled ? (
              <Volume2 className="w-4 h-4" />
            ) : (
              <VolumeX className="w-4 h-4" />
            )}
          </button>
        </div>
      </section>

      {/* Main Unobstructed 3D Stage */}
      <section className="luxury-card relative overflow-hidden p-3 sm:p-4">
        {/* Subtle Care Meters Strip */}
        <div className="grid grid-cols-3 gap-2 sm:gap-3 mb-2">
          <div className="px-3 py-2 rounded-2xl bg-[var(--luxury-subtle)] border border-[var(--luxury-border)]">
            <div className="flex items-center justify-between text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
              <span className="inline-flex items-center gap-1">
                <Utensils className="w-3 h-3 text-amber-500" />
                سیری
              </span>
              <span className="font-mono-num">{toPersianDigits(petState.hunger)}٪</span>
            </div>
            <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-amber-500 transition-all duration-500"
                style={{width: `${petState.hunger}%`}}
              />
            </div>
          </div>

          <div className="px-3 py-2 rounded-2xl bg-[var(--luxury-subtle)] border border-[var(--luxury-border)]">
            <div className="flex items-center justify-between text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
              <span className="inline-flex items-center gap-1">
                <Droplets className="w-3 h-3 text-cyan-500" />
                آب
              </span>
              <span className="font-mono-num">{toPersianDigits(petState.hydration)}٪</span>
            </div>
            <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-cyan-500 transition-all duration-500"
                style={{width: `${petState.hydration}%`}}
              />
            </div>
          </div>

          <div className="px-3 py-2 rounded-2xl bg-[var(--luxury-subtle)] border border-[var(--luxury-border)]">
            <div className="flex items-center justify-between text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
              <span className="inline-flex items-center gap-1">
                <Heart className="w-3 h-3 text-rose-500" />
                شادی
              </span>
              <span className="font-mono-num">{toPersianDigits(petState.happiness)}٪</span>
            </div>
            <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all duration-500"
                style={{width: `${petState.happiness}%`}}
              />
            </div>
          </div>
        </div>

        {/* 3D WebGL Viewport */}
        <div className="relative w-full h-[340px] sm:h-[420px] lg:h-[450px] rounded-3xl overflow-hidden bg-[radial-gradient(circle_at_50%_40%,rgba(20,184,166,0.14),rgba(15,23,42,0.03)_68%,transparent)] dark:bg-[radial-gradient(circle_at_50%_40%,rgba(34,211,238,0.18),rgba(8,17,24,0.65)_72%)] border border-[var(--luxury-border)]">
          <RefighoPetCanvas
            mode={petState.mode}
            behavior={behavior}
            behaviorNonce={behaviorNonce}
            isSpeaking={isSpeaking}
            onTapPet={handleTapPet}
            onBehaviorSettled={handleBehaviorSettled}
          />
        </div>

        {/* Clean Speech Caption Strip Below Viewport (Never Blocks 3D Character) */}
        <div className="mt-3 px-3.5 py-2.5 rounded-2xl bg-[var(--luxury-subtle)] border border-[var(--luxury-border)] flex items-center justify-between gap-3">
          <p className="text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-100 leading-6">
            {speechText}
          </p>
          <button
            type="button"
            onClick={() => {
              if (isSpeaking) {
                onStopSpeech();
              } else {
                speakIfAllowed(speechText, 'پیام رفیقو');
              }
            }}
            aria-label={isSpeaking ? 'توقف صدا' : 'پخش صوتی پیام'}
            className="min-h-[38px] px-3 rounded-xl bg-[var(--luxury-surface)] border border-[var(--luxury-border)] text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 shrink-0 cursor-pointer hover:brightness-95"
          >
            {isSpeaking ? (
              <>
                <Square className="w-3.5 h-3.5 text-rose-500" />
                <span>توقف</span>
              </>
            ) : (
              <>
                <Volume2 className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-300" />
                <span>بگو</span>
              </>
            )}
          </button>
        </div>
      </section>

      {/* Primary Interactions + Animation Quick Controls */}
      <section className="luxury-card p-4 sm:p-5 space-y-3.5">
        <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
          <button
            type="button"
            onClick={handleGreeting}
            className="min-h-[52px] px-3 py-2.5 rounded-2xl bg-[var(--luxury-accent)] hover:brightness-110 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-xs cursor-pointer active:scale-[0.98] transition-all"
          >
            <Hand className="w-4 h-4 shrink-0" />
            <span>خوشامدگویی</span>
          </button>

          <button
            type="button"
            onClick={handleFeed}
            className="min-h-[52px] px-3 py-2.5 rounded-2xl bg-amber-500/14 hover:bg-amber-500/22 border border-amber-500/35 text-amber-900 dark:text-amber-200 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] transition-all"
          >
            <Utensils className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-300" />
            <span>غذا دادن</span>
          </button>

          <button
            type="button"
            onClick={handleWater}
            className="min-h-[52px] px-3 py-2.5 rounded-2xl bg-cyan-500/14 hover:bg-cyan-500/22 border border-cyan-500/35 text-cyan-900 dark:text-cyan-200 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] transition-all"
          >
            <Droplets className="w-4 h-4 shrink-0 text-cyan-600 dark:text-cyan-300" />
            <span>آب دادن</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          {QUICK_ACTIONS.map((item) => {
            const Icon = item.icon;
            const active = behavior === item.behavior;
  return (
              <button
                key={item.behavior}
                type="button"
                onClick={() => handleQuickBehavior(item.behavior)}
                className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-all ${
                  active
                    ? 'border-cyan-500 bg-cyan-500/15 text-cyan-800 dark:text-cyan-200'
                    : 'border-[var(--luxury-border)] bg-[var(--luxury-subtle)] text-slate-700 dark:text-slate-200 hover:brightness-95'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => handleModeChange(petState.mode === 'sleep' ? 'active' : 'sleep')}
            className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-all ${
              petState.mode === 'sleep'
                ? 'border-indigo-500 bg-indigo-500/15 text-indigo-800 dark:text-indigo-200'
                : 'border-[var(--luxury-border)] bg-[var(--luxury-subtle)] text-slate-700 dark:text-slate-200 hover:brightness-95'
            }`}
          >
            <Moon className="w-3.5 h-3.5 shrink-0" />
            <span>{petState.mode === 'sleep' ? 'بیدار شدن' : 'خوابیدن'}</span>
          </button>
        </div>

        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          می‌توانی روی سر، هدفون، شکم یا دست‌های رفیقو ضربه بزنی یا با کشیدن انگشت زاویه دید را بچرخانی.
        </p>
      </section>
    </div>
  );
};
