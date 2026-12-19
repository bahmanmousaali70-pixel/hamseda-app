import {useCallback, useEffect, useMemo, useRef, useState} from 'react';

// Final feature build uses the installed 1.0.1022 APK as the native delta baseline; Android widget package matches com.refigho.app. Superseded builds are cancelled.
import {BellRing, Gift, Volume2, WifiOff, X} from 'lucide-react';
import {AssistantView} from './components/AssistantView';
import {CallerAnnouncerView} from './components/CallerAnnouncerView';
import {DriveModeModal} from './components/DriveModeModal';
import {GratitudeView} from './components/GratitudeView';
import {FamilyLifeSuite} from './components/FamilyLifeSuite';
import {advanceDateKey} from './components/LifeToolsView';
import {NightAndMessagesView} from './components/NightAndMessagesView';
import {OnboardingGuideModal} from './components/OnboardingGuideModal';
import {PersistentMiniPlayer} from './components/PersistentMiniPlayer';
import {ScrollJumpButtons} from './components/ScrollJumpButtons';
import {SponsorTariffView} from './components/SponsorTariffView';
import {SponsorRewardModal} from './components/SponsorRewardModal';
import {SyncSettingsView} from './components/SyncSettingsView';
import {TodayView} from './components/TodayView';
import {TopBar} from './components/TopBar';
import {VoiceLibraryView} from './components/VoiceLibraryView';
import {UpdateCenter} from './components/UpdateCenter';
import {DARK_THEME_IDS, getThemeMeta, normalizeThemeId} from './data/themes';
import {
  addDaysKey,
  DEFAULT_CALLERS,
  DEFAULT_GOALS,
  DEFAULT_GRATITUDES,
  DEFAULT_HABITS,
  DEFAULT_MEAL_PLAN,
  DEFAULT_SCHEDULES,
  formatJalaliFull,
  getDayPart,
  getTodayEnglishPhrases,
  getTodayKey,
  INSTANT_ENERGY_BOOSTERS,
  OFFLINE_MORNING_MESSAGES,
  PACKING_TEMPLATES,
  toPersianDigits,
} from './data/persianLibrary';
import {useBackgroundScheduler} from './hooks/useBackgroundScheduler';
import {useMediaPlayer} from './hooks/useMediaPlayer';
import {useOnlineStatus} from './hooks/usePWAInstall';
import {apiUrl, getCloudApiBaseUrl, safeReadJsonResponse} from './services/apiConfig';
import {
  buildCallerRingtoneWav,
  getAudioClipBuffer,
  hashTextKey,
  listAudioClips,
} from './services/audioLibraryDb';
import {
  deleteBillFromCloud,
  deleteExpenseFromCloud,
  deleteGoalFromCloud,
  deleteGratitudeFromCloud,
  deleteHabitFromCloud,
  deleteHomeChoreFromCloud,
  deleteMedicationFromCloud,
  deletePackingFromCloud,
  deleteScheduleFromCloud,
  deleteShoppingFromCloud,
  deleteSpecialEventFromCloud,
  deleteVaultNoteFromCloud,
  ensureUserAndDiscoverSpace,
  joinSpaceByCode,
  pushBillToCloud,
  pushExpenseToCloud,
  pushGoalToCloud,
  pushGratitudeToCloud,
  pushHabitToCloud,
  pushHomeChoreToCloud,
  pushMealPlanToCloud,
  pushMedicationToCloud,
  pushPackingToCloud,
  pushPartnerAlertToCloud,
  pushScheduleToCloud,
  pushSettingsToCloud,
  pushShoppingToCloud,
  pushSpecialEventToCloud,
  pushVaultNoteToCloud,
  subscribeToCoupleSpace,
  uploadLocalBundleToSpace,
  type CoupleSpaceInfo,
} from './services/coupleSyncService';
import {registerRefighoPushToken} from './services/pushNotificationService';
import {
  getCoinProtectedHeaders,
  getExclusiveFooterSponsor,
  fetchActiveRewardedSponsorAds,
  HOUSE_SPONSOR_AD,
  syncWalletWithServer,
  recordSponsorAdClick,
  recordSponsorAdImpression,
  subscribeActiveSponsorAds,
  subscribeSponsorPlacementSettings,
  DEFAULT_SPONSOR_PLACEMENTS,
  type SponsorPlacementSettings,
  type WalletSnapshot,
} from './services/sponsorAdsService';
import {buildDailyBriefingText, fetchQuickWeatherBrief} from './services/dailyBriefing';
import {getLocalDeviceId, toPersianError} from './services/deviceId';
import {
  auth,
  onAuthStateChanged,
  isVerifiedAdminUser,
} from './services/firebaseClient';
import {
  setActiveOfflineEngineNative,
  getNativeCapabilities,
  openAppInfoSettings,
  openAssistantSettingsNative,
  openBatteryAndAutostartSettingsNative,
  openXiaomiOtherPermissions,
  precacheNativeWav,
  requestAssistantRoleNative,
  requestNativePermissionsAndMiuiSetup,
  saveLearnedPhoneticsNative,
  saveSmsAnnouncementPolicyNative,
  setDeviceIdentityNative,
  setNativeKeepAliveService,
  syncAnnounceTogglesToNative,
  syncCallersToNative,
  syncSchedulesToNative,
  syncServerBaseUrlToNative,
  setWidgetPairingDataNative,
  consumeWidgetShoppingItemsNative,
  consumeWidgetRemindersNative,
  type NativeCapabilities,
} from './services/nativeAndroidBridge';
import {
  generateAndCacheGeminiWav,
  getPreferOfflineSpeech,
  getPreferredOfflineEngineId,
  type OfflineEngineId,
  playSoftChime,
  precacheWakePromptNative,
  setPreferOfflineSpeech,
  setPreferredOfflineEngineId,
  speakFluentPersian,
  stopAllSpeech,
  unlockAudioPlayback,
} from './services/speechEngine';
import {
  executePartnerAlertEffects,
  getHandledPartnerAlertIds,
  markPartnerAlertHandled,
  unlockPartnerAlertAudio,
} from './services/partnerAlertService';
import type {
  AppSettings,
  AppTab,
  AudioLibraryEntry,
  BillReminderItem,
  CallerContact,
  CoinGatedFeatureKey,
  DeviceOwner,
  ExpenseCategory,
  ExpenseEntry,
  GoalItem,
  GratitudeEntry,
  HamsedaThemeId,
  HabitItem,
  HomeChoreItem,
  LocalVoiceControls,
  MealPlanEntry,
  MedicationItem,
  MorningMessage,
  NightDiscoveryResponse,
  OwnerRole,
  PackingItem,
  PackingTemplateId,
  PartnerAlertItem,
  PartnerAlertMode,
  PersonalityFocusId,
  QuickVaultNote,
  ScheduledAnnouncement,
  ShoppingCategory,
  ShoppingItem,
  SpecialEventItem,
  SpecialEventKind,
  SponsorAdItem,
  SyncedPhoneContact,
  TodaySubSection,
  VoiceName,
} from './types/app';
import {
  adaptTextForDevice,
  getOrderedPairNames,
  getPartnerNameForDevice,
  getSelfName,
  readDeviceOwner,
  readLocalVoiceControls,
  refreshAppShell,
  writeDeviceOwner,
  writeLocalVoiceControls,
} from './utils/deviceIdentity';

const STORAGE_KEYS = {
  goals: 'rmz_goals_v1',
  habits: 'rmz_habits_v1',
  gratitudes: 'rmz_gratitudes_v1',
  callers: 'rmz_callers_v1',
  syncedContacts: 'rmz_synced_contacts_v1',
  settings: 'rmz_settings_v1',
  morningMsg: 'rmz_morning_msg_v1',
  schedules: 'rmz_schedules_v1',
  nightMovies: 'rmz_night_movies_v1',
  nightMusic: 'rmz_night_music_v1',
  triggeredAuto: 'rmz_triggered_auto_v1',
  shopping: 'hamseda_shopping_items_v1',
  expenses: 'hamseda_expenses_v1',
  monthlyBudget: 'hamseda_monthly_budget_v1',
  bills: 'hamseda_bills_v1',
  meds: 'hamseda_meds_v1',
  meals: 'hamseda_meals_v1',
  vault: 'hamseda_vault_v1',
  packing: 'hamseda_packing_v1',
  events: 'hamseda_events_v1',
  chores: 'hamseda_chores_v1',
  englishLearned: 'hamseda_learned_english_v1',
  personalityFocus: 'hamseda_personality_focus_v1',
  personalityDone: 'hamseda_personality_done_v1',
  autoShoppingAlert: 'hamseda_auto_shopping_alert_v1',
};

const DEFAULT_SETTINGS: AppSettings = {
  theme: 'emerald-pearl',
  defaultVoice: 'Kore',
  speechRate: 1,
  myName: 'من',
  partnerName: 'همراه',
  assistantName: 'رفیقو',
  assistantPersona: 'warm',
  assistantFace: 'mint',
  weatherCity: '',
  weatherRefreshMinutes: 30,
  assistantWakeWordEnabled: false,
  backgroundKeepAlive: false,
  announceCalls: true,
  announceSms: true,
  autoOpenMorning: true,
  autoGreetingEnabled: true,
  notificationsEnabled: true,
  nightMovieAutoCheck: false,
  nightMovieTime: '22:00',
};

/* ===== Appearance themes (presentation layer) =====
   Ids stay stable so saved/cloud settings keep working; labels, previews and
   dark/light behaviour are defined here + index.css ([data-theme] variables). */
interface RfThemeOption {
  id: HamsedaThemeId;
  label: string;
  hint: string;
  isDark: boolean;
  /** [background, accent, gold/secondary] for the settings preview swatch */
  swatch: [string, string, string];
  themeColorMeta: string;
}
const RF_THEME_OPTIONS: RfThemeOption[] = [
  {id: 'emerald-pearl', label: 'فضای عمیق', hint: 'پیش‌فرض · سرمه‌ای کیهانی، فیروزه و بنفش نئونی', isDark: true, swatch: ['#070B18', '#22D3EE', '#8B5CF6'], themeColorMeta: '#070B18'},
  {id: 'velvet-night', label: 'مشکی طلایی', hint: 'مشکی مات، طلای شامپاینی و ستاره', isDark: true, swatch: ['#050505', '#D4AF37', '#F0D98C'], themeColorMeta: '#050505'},
  {id: 'plum-noir', label: 'سحابی بنفش', hint: 'بنفش عمیق، سرخابی و صورتی نئونی', isDark: true, swatch: ['#0D0618', '#D946EF', '#EC4899'], themeColorMeta: '#0D0618'},
  {id: 'nordic-linen', label: 'اقیانوس فضایی', hint: 'آبی عمیق، فیروزه یخی و نیلی', isDark: true, swatch: ['#06182E', '#38BDF8', '#FB7185'], themeColorMeta: '#06182E'},
  {id: 'espresso-sand', label: 'مروارید روشن', hint: 'روشن و تمیز، نیلی و بنفش ملایم', isDark: false, swatch: ['#F6F7FB', '#4F46E5', '#A855F7'], themeColorMeta: '#F6F7FB'},
];
const RF_DARK_THEME_IDS: ReadonlySet<string> = new Set([
  ...RF_THEME_OPTIONS.filter((t) => t.isDark).map((t) => t.id),
  // Legacy saved theme (not in the picker) keeps its dark behaviour.
  ...DARK_THEME_IDS,
]);
const rfThemeLabel = (id: HamsedaThemeId): string =>
  RF_THEME_OPTIONS.find((t) => t.id === id)?.label ?? getThemeMeta(id).label;

const SYSTEM_GREETING_SCHEDULE_IDS = new Set(['sch-morning', 'sch-goals', 'sch-energy', 'sch-gratitude']);
const DELETED_SYSTEM_SCHEDULES_KEY = 'refigho_deleted_system_schedules_v1';

function readDeletedSystemScheduleIds(): Set<string> {
  try {
    const raw = localStorage.getItem(DELETED_SYSTEM_SCHEDULES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []);
  } catch {
    return new Set();
  }
}

function normalizeReminderSchedules(items: ScheduledAnnouncement[] | null | undefined): ScheduledAnnouncement[] {
  const saved = Array.isArray(items) ? items : [];
  const deletedSystemIds = readDeletedSystemScheduleIds();
  const savedById = new Map(saved.filter((item) => SYSTEM_GREETING_SCHEDULE_IDS.has(item.id) && !deletedSystemIds.has(item.id)).map((item) => [item.id, item]));
  const greetings = DEFAULT_SCHEDULES.filter((item) => !deletedSystemIds.has(item.id)).map((item) => {
    const previous = savedById.get(item.id);
    return {
      ...item,
      enabled: previous?.enabled ?? item.enabled,
      voiceName: previous?.voiceName ?? item.voiceName,
    };
  });
  const manualSchedules = saved.filter((item) => !SYSTEM_GREETING_SCHEDULE_IDS.has(item.id) && !deletedSystemIds.has(item.id));
  return [...greetings, ...manualSchedules];
}

const VALID_VOICES: VoiceName[] = ['Kore', 'Zephyr', 'Aoede', 'Puck', 'Charon', 'Fenrir', 'Orus'];

function sanitizeVoiceName(raw: unknown, fallback: VoiceName): VoiceName {
  return typeof raw === 'string' && VALID_VOICES.includes(raw as VoiceName)
    ? (raw as VoiceName)
    : fallback;
}

function readJsonStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

const CLOUD_SPACE_HYDRATED_PREFIX = 'hamseda_cloud_space_hydrated_v1:';

function isCloudSpaceHydrated(spaceId: string): boolean {
  try {
    return localStorage.getItem(`${CLOUD_SPACE_HYDRATED_PREFIX}${spaceId}`) === 'true';
  } catch {
    return false;
  }
}

function markCloudSpaceHydrated(spaceId: string): void {
  localStorage.setItem(`${CLOUD_SPACE_HYDRATED_PREFIX}${spaceId}`, 'true');
}

export default function App() {
  const isOnline = useOnlineStatus();
  const [adminUnlocked, setAdminUnlocked] = useState<boolean>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.get('panel') === 'admin' || window.location.hash === '#admin';
    } catch {
      return false;
    }
  });
  const [activeTab, setActiveTab] = useState<AppTab>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('panel') === 'admin' || window.location.hash === '#admin') {
        return 'tariffs';
      }
      if (params.get('tab') === 'assistant' || window.location.hash === '#assistant') {
        return 'assistant';
      }
    } catch {
      // ignore URL parsing errors
    }
    return 'today';
  });
  const [todaySubSection, setTodaySubSection] = useState<TodaySubSection>('planner');
  // Voice self-update request («رفیقو رو آپدیت کن»): nonce per request so the
  // update center scrolls into view and (direct build) auto-starts once.
  const [updateCenterRequest, setUpdateCenterRequest] = useState<{nonce: number; autoStart: boolean}>({nonce: 0, autoStart: false});
  
  useEffect(() => {
    const handleWidgetAction = (event: Event | string) => {
      const action = typeof event === 'string' ? event : (event as CustomEvent<{action?: string}>).detail?.action;
      if (!action) return;
      if (action === 'music' || action === 'radio') {
        setActiveTab('night');
        setAssistantMediaTrigger({tab: action === 'radio' ? 'radio' : 'tracks', query: undefined, nonce: Date.now()});
      } else if (action === 'buy') {
        setActiveTab('tariffs');
      } else if (action === 'add') {
        setTodaySubSection('shopping_meals');
        setActiveTab('today');
      } else if (action === 'sync') {
        setActiveTab('sync');
      }
      (window as Window & {__refighoWidgetAction?: string}).__refighoWidgetAction = undefined;
    };
    window.addEventListener('refigho-widget-action', handleWidgetAction);
    const pendingWidgetAction = (window as Window & {__refighoWidgetAction?: string}).__refighoWidgetAction;
    if (pendingWidgetAction) handleWidgetAction(pendingWidgetAction);
    return () => window.removeEventListener('refigho-widget-action', handleWidgetAction);
  }, []);

  const [driveModeOpen, setDriveModeOpen] = useState(false);
  const [pendingAssistantQuery, setPendingAssistantQuery] = useState<{text: string; nonce: number} | null>(null);

  const [assistantMediaTrigger, setAssistantMediaTrigger] = useState<{
    tab: 'tracks' | 'radio' | 'podcasts' | 'stop';
    query?: string;
    nonce: number;
  } | null>(null);

  const [onboardingOpen, setOnboardingOpen] = useState<boolean>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('panel') === 'admin' || window.location.hash === '#admin') {
        return false;
      }
      return localStorage.getItem('hamseda_onboarding_seen_v1') !== '1';
    } catch {
      return false;
    }
  });

  const [settings, setSettings] = useState<AppSettings>(() => {
    const saved = readJsonStorage<Partial<AppSettings>>(STORAGE_KEYS.settings, {});
    let alreadyMigrated = false;
    let reminderPolicyMigrated = false;
    try {
      alreadyMigrated = localStorage.getItem('hamseda_names_migrated_v2') === '1';
      if (!alreadyMigrated) {
        localStorage.setItem('hamseda_names_migrated_v2', '1');
      }
      reminderPolicyMigrated = localStorage.getItem('refigho_greeting_only_reminders_v1') === '1';
      if (!reminderPolicyMigrated) {
        localStorage.setItem('refigho_greeting_only_reminders_v1', '1');
      }
    } catch {
      // ignore storage errors
    }
    const rawMyName = typeof saved.myName === 'string' ? saved.myName.trim() : '';
    const rawPartnerName = typeof saved.partnerName === 'string' ? saved.partnerName.trim() : '';
    const rawAssistantName = typeof saved.assistantName === 'string' ? saved.assistantName.trim() : '';
    const normalizedMyName =
      rawMyName && (alreadyMigrated || (rawMyName !== 'مهدی' && rawMyName !== 'بهمن'))
        ? rawMyName
        : 'من';
    const normalizedPartnerName =
      rawPartnerName && (alreadyMigrated || rawPartnerName !== 'زری')
        ? rawPartnerName
        : 'همراه';
    const normalizedAssistantName =
      rawAssistantName && (alreadyMigrated || !['بهمن', 'زری', 'آوا'].includes(rawAssistantName))
        ? rawAssistantName
        : 'رفیقو';
    return {
      ...DEFAULT_SETTINGS,
      ...saved,
      weatherCity: typeof saved.weatherCity === 'string' && !['گلبهار، مشهد', 'تهران'].includes(saved.weatherCity.trim()) ? saved.weatherCity : '',
      weatherRefreshMinutes: saved.weatherRefreshMinutes === 60 ? 60 : 30,
      nightMovieAutoCheck: reminderPolicyMigrated ? Boolean(saved.nightMovieAutoCheck) : false,
      theme: (() => {
        const savedTheme = normalizeThemeId(saved.theme);
        try {
          if (savedTheme === 'espresso-sand' && !localStorage.getItem('refigho_shell_v12')) {
            localStorage.setItem('refigho_shell_v12', '1');
            return 'emerald-pearl' as const;
          }
          localStorage.setItem('refigho_shell_v12', '1');
        } catch { /* ignore */ }
        return savedTheme;
      })(),
      autoGreetingEnabled:
        typeof saved.autoGreetingEnabled === 'boolean'
          ? saved.autoGreetingEnabled
          : saved.autoOpenMorning !== false,
      notificationsEnabled: saved.notificationsEnabled !== false,
      defaultVoice: sanitizeVoiceName(saved.defaultVoice, DEFAULT_SETTINGS.defaultVoice),
      myName: normalizedMyName,
      partnerName: normalizedPartnerName,
      assistantName: normalizedAssistantName,
    };
  });

  const [goals, setGoals] = useState<GoalItem[]>(() =>
    readJsonStorage<GoalItem[]>(STORAGE_KEYS.goals, DEFAULT_GOALS)
  );
  const pendingLocalGoalsRef = useRef<Map<string, GoalItem>>(new Map());
  const [habits, setHabits] = useState<HabitItem[]>(() =>
    readJsonStorage<HabitItem[]>(STORAGE_KEYS.habits, DEFAULT_HABITS)
  );
  const [gratitudes, setGratitudes] = useState<GratitudeEntry[]>(() =>
    readJsonStorage<GratitudeEntry[]>(STORAGE_KEYS.gratitudes, DEFAULT_GRATITUDES)
  );
  const [callers, setCallers] = useState<CallerContact[]>(() =>
    readJsonStorage<CallerContact[]>(STORAGE_KEYS.callers, DEFAULT_CALLERS)
  );
  const [syncedContacts, setSyncedContacts] = useState<SyncedPhoneContact[]>(() =>
    readJsonStorage<SyncedPhoneContact[]>(STORAGE_KEYS.syncedContacts, [])
  );
  const [schedules, setSchedules] = useState<ScheduledAnnouncement[]>(() =>
    normalizeReminderSchedules(readJsonStorage<ScheduledAnnouncement[]>(STORAGE_KEYS.schedules, DEFAULT_SCHEDULES))
  );
  const pendingLocalSchedulesRef = useRef<Map<string, ScheduledAnnouncement>>(new Map());
  const [shoppingItems, setShoppingItems] = useState<ShoppingItem[]>(() =>
    readJsonStorage<ShoppingItem[]>(STORAGE_KEYS.shopping, [])
  );
  const [expenses, setExpenses] = useState<ExpenseEntry[]>(() =>
    readJsonStorage<ExpenseEntry[]>(STORAGE_KEYS.expenses, [])
  );
  const [monthlyBudget, setMonthlyBudget] = useState<number>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.monthlyBudget);
      const num = Number(raw);
      return Number.isFinite(num) && num > 0 ? num : 0;
    } catch {
      return 0;
    }
  });
  const [bills, setBills] = useState<BillReminderItem[]>(() =>
    readJsonStorage<BillReminderItem[]>(STORAGE_KEYS.bills, [])
  );
  const [meds, setMeds] = useState<MedicationItem[]>(() =>
    readJsonStorage<MedicationItem[]>(STORAGE_KEYS.meds, [])
  );
  const [meals, setMeals] = useState<MealPlanEntry[]>(() => {
    const saved = readJsonStorage<MealPlanEntry[]>(STORAGE_KEYS.meals, []);
    if (!Array.isArray(saved) || saved.length === 0) return DEFAULT_MEAL_PLAN;
    return DEFAULT_MEAL_PLAN.map((def) => saved.find((s) => s.id === def.id) ?? def);
  });
  const [vaultNotes, setVaultNotes] = useState<QuickVaultNote[]>(() =>
    readJsonStorage<QuickVaultNote[]>(STORAGE_KEYS.vault, [])
  );
  const [packingItems, setPackingItems] = useState<PackingItem[]>(() =>
    readJsonStorage<PackingItem[]>(STORAGE_KEYS.packing, [])
  );
  const [specialEvents, setSpecialEvents] = useState<SpecialEventItem[]>(() =>
    readJsonStorage<SpecialEventItem[]>(STORAGE_KEYS.events, [])
  );
  const [homeChores, setHomeChores] = useState<HomeChoreItem[]>(() =>
    readJsonStorage<HomeChoreItem[]>(STORAGE_KEYS.chores, [])
  );
  const [learnedEnglishIds, setLearnedEnglishIds] = useState<string[]>(() =>
    readJsonStorage<string[]>(STORAGE_KEYS.englishLearned, [])
  );
  const [personalityFocus, setPersonalityFocus] = useState<PersonalityFocusId>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.personalityFocus);
      if (saved === 'analytical' || saved === 'creative' || saved === 'sensitive' || saved === 'active' || saved === 'calm_leader') {
        return saved;
      }
    } catch {
      // ignore
    }
    return 'analytical';
  });
  const [completedExercisesState, setCompletedExercisesState] = useState<{dateKey: string; ids: string[]}>(() => {
    const saved = readJsonStorage<{dateKey?: string; ids?: string[]} | null>(STORAGE_KEYS.personalityDone, null);
    const tk = getTodayKey();
    if (saved && saved.dateKey === tk && Array.isArray(saved.ids)) {
      return {dateKey: tk, ids: saved.ids};
    }
    return {dateKey: tk, ids: []};
  });
  const [nightMessagePrefill, setNightMessagePrefill] = useState<{
    occasion?: 'birthday' | 'anniversary' | 'apology' | 'thanks' | 'encouragement' | 'custom';
    recipient?: string;
    details?: string;
    nonce: number;
  } | null>(null);

  const [morningMessage, setMorningMessage] = useState<MorningMessage>(() => {
    const saved = readJsonStorage<MorningMessage | null>(STORAGE_KEYS.morningMsg, null);
    if (saved) return saved;
    const part = getDayPart();
    return OFFLINE_MORNING_MESSAGES.find((m) => m.dayPart === part) ?? OFFLINE_MORNING_MESSAGES[0];
  });

  const [nightMoviesResult, setNightMoviesResult] = useState<NightDiscoveryResponse | null>(() =>
    readJsonStorage<NightDiscoveryResponse | null>(STORAGE_KEYS.nightMovies, null)
  );
  const [nightMusicResult, setNightMusicResult] = useState<NightDiscoveryResponse | null>(() =>
    readJsonStorage<NightDiscoveryResponse | null>(STORAGE_KEYS.nightMusic, null)
  );
  const [triggeredAutoMap, setTriggeredAutoMap] = useState<Record<string, string>>(() =>
    readJsonStorage<Record<string, string>>(STORAGE_KEYS.triggeredAuto, {})
  );

  const [audioClips, setAudioClips] = useState<AudioLibraryEntry[]>([]);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [speechSourceLabel, setSpeechSourceLabel] = useState('');
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [autoAlertShoppingOnAdd, setAutoAlertShoppingOnAdd] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_KEYS.autoShoppingAlert) === 'true';
    } catch {
      return false;
    }
  });
  const [incomingPartnerAlert, setIncomingPartnerAlert] = useState<{
    alert: PartnerAlertItem;
    needsTapToPlayAudio: boolean;
  } | null>(null);

  // Cloud Sync state
  const [deviceUid, setDeviceUid] = useState<string | null>(null);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [spaceInfo, setSpaceInfo] = useState<CoupleSpaceInfo | null>(null);

  // Native Android state
  const [nativeCaps, setNativeCaps] = useState<NativeCapabilities>({
    isNative: false,
    assistantRoleAvailable: false,
    assistantRoleHeld: false,
    phoneState: false,
    callLog: false,
    contacts: false,
    sms: false,
    notificationListener: false,
    notifications: false,
    batteryIgnored: false,
    overlay: false,
    keepAliveRunning: false,
    exactAlarm: false,
  });

  const [deviceOwner, setDeviceOwner] = useState<DeviceOwner>(() => readDeviceOwner());
  const [localVoiceControls, setLocalVoiceControls] = useState<LocalVoiceControls>(() =>
    readLocalVoiceControls()
  );
  const [preferOfflineSpeech, setPreferOfflineSpeechState] = useState<boolean>(() =>
    getPreferOfflineSpeech()
  );
  const [preferredOfflineEngine, setPreferredOfflineEngineState] = useState<OfflineEngineId>(() =>
    getPreferredOfflineEngineId()
  );
  const [pocketPrecacheNonce, setPocketPrecacheNonce] = useState(0);

  const selfName = useMemo(() => getSelfName(settings, deviceOwner), [settings, deviceOwner]);
  const orderedPairNames = useMemo(
    () => getOrderedPairNames(settings, deviceOwner),
    [settings, deviceOwner]
  );

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  const [rewardModalOpen, setRewardModalOpen] = useState(false);
  const [rewardAd, setRewardAd] = useState<SponsorAdItem>(HOUSE_SPONSOR_AD);
  const [rewardWallet, setRewardWallet] = useState<WalletSnapshot>({
    coins: 0,
    lastDailyBonusDate: '',
    totalAdsWatched: 0,
  });

  const handleOpenRewardCenter = useCallback(async () => {
    const [walletResult, adsResult] = await Promise.allSettled([
      syncWalletWithServer(),
      fetchActiveRewardedSponsorAds(),
    ]);
    if (walletResult.status === 'fulfilled' && walletResult.value) {
      setRewardWallet(walletResult.value);
    }
    if (adsResult.status === 'fulfilled' && adsResult.value.length > 0) {
      setRewardAd(adsResult.value[0]);
    } else {
      setRewardAd(HOUSE_SPONSOR_AD);
    }
    setRewardModalOpen(true);
  }, []);

  // Sponsor ads are display-only; advertising purchases are handled separately through Myket.
  const [activeSponsorAds, setActiveSponsorAds] = useState<SponsorAdItem[]>([]);
  const [sponsorPlacements, setSponsorPlacements] = useState<SponsorPlacementSettings>(DEFAULT_SPONSOR_PLACEMENTS);
  const exclusiveFooterSponsor = useMemo(
    () => sponsorPlacements.footer ? getExclusiveFooterSponsor(activeSponsorAds) : null,
    [activeSponsorAds, sponsorPlacements.footer]
  );
  const featuredSponsorAd = useMemo(
    () => activeSponsorAds
      .filter((ad) => sponsorPlacements.today && ad.active && (ad.placement === 'today' || ad.placement === 'both' || !ad.placement) && (!ad.expiresAt || ad.expiresAt > Date.now()))
      .sort((a, b) => {
        const exclusiveRank = Number(b.packageTier === 'exclusive') - Number(a.packageTier === 'exclusive');
        return exclusiveRank || (b.priority ?? 5) - (a.priority ?? 5);
      })[0] ?? null,
    [activeSponsorAds, sponsorPlacements.today]
  );

  useEffect(() => {
    if (activeTab === 'today' && featuredSponsorAd) {
      void recordSponsorAdImpression(featuredSponsorAd.id);
    }
  }, [activeTab, featuredSponsorAd?.id]);

  // Former coin-gated AI features remain available without an in-app coin wallet.
  const consumeCoinsForFeature = useCallback(async (_feature: CoinGatedFeatureKey): Promise<boolean> => true, []);

  // Persistent root media player (lives across tabs so live radio & music never cut off on navigation)
  const mediaPlayer = useMediaPlayer({
    rawMusicTracks: nightMusicResult?.tracks ?? [],
    isOnline,
    onStatusToast: showToast,
  });

  const deviceUidRef = useRef<string | null>(deviceUid);
  deviceUidRef.current = deviceUid;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const localVoiceControlsRef = useRef(localVoiceControls);
  localVoiceControlsRef.current = localVoiceControls;
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;

  const handleChangeDeviceOwner = useCallback(
    (owner: DeviceOwner) => {
      setDeviceOwner(owner);
      writeDeviceOwner(owner);
      showToast(
        owner === 'zari'
          ? 'هویت این گوشی برای کاربر دوم ذخیره شد.'
          : 'هویت این گوشی برای کاربر اول ذخیره شد.'
      );
    },
    [showToast]
  );

  const handleUpdateLocalVoiceControls = useCallback(
    (patch: Partial<LocalVoiceControls>) => {
      setLocalVoiceControls((prev) => {
        const next = {...prev, ...patch};
        writeLocalVoiceControls(next);
        if (!next.masterSpeakerEnabled) {
          stopAllSpeech();
          setIsSpeaking(false);
        }
        return next;
      });
    },
    []
  );

  const handleToggleMasterSpeaker = useCallback(() => {
    setLocalVoiceControls((prev) => {
      const nextEnabled = !prev.masterSpeakerEnabled;
      const next = {...prev, masterSpeakerEnabled: nextEnabled};
      writeLocalVoiceControls(next);
      if (!nextEnabled) {
        stopAllSpeech();
        setIsSpeaking(false);
        showToast(
          `سخنگوی خودکار روی گوشی ${getSelfName(settings, deviceOwner)} خاموش شد (حالت دستی فعال است).`
        );
      } else {
        showToast(`سخنگوی خودکار روی گوشی ${getSelfName(settings, deviceOwner)} دوباره روشن شد.`);
      }
      return next;
    });
  }, [deviceOwner, settings, showToast]);

  const handleRefreshApp = useCallback(() => {
    showToast('در حال بروزرسانی برنامه...');
    void refreshAppShell();
  }, [showToast]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const handleChangePreferOfflineSpeech = useCallback((enabled: boolean) => {
    setPreferOfflineSpeech(enabled);
    setPreferOfflineSpeechState(enabled);
  }, []);

  const handleChangePreferredOfflineEngine = useCallback((engineId: OfflineEngineId) => {
    setPreferredOfflineEngineId(engineId);
    setPreferredOfflineEngineState(engineId);
    if (engineId !== 'pocket_farsi') {
      void setActiveOfflineEngineNative(engineId);
    }
  }, []);

  const secretLogoTapCountRef = useRef(0);
  const secretLogoTapTimerRef = useRef<number | null>(null);

  const handleSecretLogoTap = useCallback(() => {
    secretLogoTapCountRef.current += 1;
    if (secretLogoTapTimerRef.current !== null) {
      window.clearTimeout(secretLogoTapTimerRef.current);
    }
    if (secretLogoTapCountRef.current >= 3) {
      secretLogoTapCountRef.current = 0;
      setAdminUnlocked(true);
      setActiveTab('tariffs');
      showToast('بخش مدیریت اسپانسر باز شد؛ با حساب گوگل مجاز وارد شوید.');
      return;
    }
    secretLogoTapTimerRef.current = window.setTimeout(() => {
      secretLogoTapCountRef.current = 0;
    }, 2600);
  }, [showToast]);

  const handleSelectTab = useCallback((tab: AppTab) => {
    if (tab === 'admin') {
      setAdminUnlocked(true);
      setActiveTab('tariffs');
      return;
    }
    setActiveTab(tab);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && (e.key === 'A' || e.key === 'a' || e.code === 'KeyA')) {
        e.preventDefault();
        setAdminUnlocked(true);
        setActiveTab('tariffs');
        showToast('بخش مدیریت اسپانسر فعال شد.');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (secretLogoTapTimerRef.current !== null) {
        window.clearTimeout(secretLogoTapTimerRef.current);
      }
    };
  }, [showToast]);

  useEffect(() => {
    const root = document.documentElement;
    const normalizedTheme = normalizeThemeId(settings.theme);
    const themeMeta = getThemeMeta(normalizedTheme);
    root.dataset.theme = normalizedTheme;
    root.classList.toggle('dark', RF_DARK_THEME_IDS.has(normalizedTheme));
    const themeColorTag = document.querySelector('meta[name="theme-color"]');
    if (themeColorTag) {
      themeColorTag.setAttribute(
        'content',
        RF_THEME_OPTIONS.find((t) => t.id === normalizedTheme)?.themeColorMeta ?? themeMeta.themeColorMeta
      );
    }
    localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(settings));
    try { localStorage.setItem('refigho_notifications_enabled_v1', String(settings.notificationsEnabled !== false)); } catch { /* ignore */ }
    syncAnnounceTogglesToNative({
      announceCalls:
        settings.announceCalls &&
        localVoiceControls.masterSpeakerEnabled &&
        localVoiceControls.autoCallAnnounce,
      announceSms:
        settings.announceSms &&
        localVoiceControls.masterSpeakerEnabled &&
        localVoiceControls.autoSmsAnnounce,
      announceSchedules:
        localVoiceControls.masterSpeakerEnabled && localVoiceControls.autoScheduleAnnounce,
      autoOpenMorning: settings.autoOpenMorning,
      defaultVoice: settings.defaultVoice,
      preferOfflineSpeech,
      preferredOfflineEngine,
      speechRate: settings.speechRate,
      notificationsEnabled: settings.notificationsEnabled !== false,
    });
  }, [settings, localVoiceControls, preferOfflineSpeech, preferredOfflineEngine]);

  const precacheArmedRef = useRef(false);
  useEffect(() => {
    if (!nativeCaps.isNative) return;
    // Never precache on app entry: the heavy Pocket/Gemini render used to
    // start ~2s after launch, while the user was already typing, and the
    // app died a few seconds in (1.0.1673). Only a later voice/settings
    // change arms the precache.
    if (!precacheArmedRef.current) {
      precacheArmedRef.current = true;
      return;
    }
    // Debounce heavy Pocket precache: rapid settings taps must never stack
    // native TTS renders and kill the WebView/process.
    const timer = window.setTimeout(() => void precacheWakePromptNative({
      defaultVoice: settings.defaultVoice,
      isOnline,
      preferOfflineSpeech,
      preferredOffline: preferredOfflineEngine,
      forcePocketRefresh: pocketPrecacheNonce > 0,
    }), 1800);
    return () => window.clearTimeout(timer);
  }, [
    nativeCaps.isNative,
    settings.defaultVoice,
    isOnline,
    preferOfflineSpeech,
    preferredOfflineEngine,
    pocketPrecacheNonce,
  ]);

  useEffect(() => {
    setDeviceIdentityNative({
      deviceOwner,
      selfName: getSelfName(settings, deviceOwner),
      partnerName: getPartnerNameForDevice(settings, deviceOwner),
      assistantName: settings.assistantName?.trim() || 'رفیقو',
    });
  }, [deviceOwner, settings.myName, settings.partnerName, settings.assistantName]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.goals, JSON.stringify(goals));
  }, [goals]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.habits, JSON.stringify(habits));
  }, [habits]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.gratitudes, JSON.stringify(gratitudes));
  }, [gratitudes]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.callers, JSON.stringify(callers));
    syncCallersToNative(callers);
    callers.forEach((c) => {
      const names = c.persianPhonetic?.trim()
        ? Array.from(new Set([c.name, c.persianPhonetic.trim()]))
        : [c.name];
      names.forEach((n) => {
        const script = c.template.replace('{name}', n);
        const id = hashTextKey(script, c.voiceName);
        getAudioClipBuffer(id)
          .then((buf) => {
            if (buf) precacheNativeWav(script, c.voiceName, buf);
          })
          .catch(() => {});
      });
    });
  }, [callers]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.syncedContacts, JSON.stringify(syncedContacts));
    if (syncedContacts.length > 0) {
      const map: Record<string, string> = {};
      for (const c of syncedContacts) {
        if (c.name.trim() && c.persianPhonetic.trim()) {
          map[c.name.trim().toLowerCase()] = c.persianPhonetic.trim();
        }
      }
      saveLearnedPhoneticsNative(map);
    }
  }, [syncedContacts]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.morningMsg, JSON.stringify(morningMessage));
  }, [morningMessage]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.schedules, JSON.stringify(schedules));
  }, [schedules]);

  useEffect(() => {
    if (nightMoviesResult) localStorage.setItem(STORAGE_KEYS.nightMovies, JSON.stringify(nightMoviesResult));
  }, [nightMoviesResult]);

  useEffect(() => {
    if (nightMusicResult) localStorage.setItem(STORAGE_KEYS.nightMusic, JSON.stringify(nightMusicResult));
  }, [nightMusicResult]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.triggeredAuto, JSON.stringify(triggeredAutoMap));
  }, [triggeredAutoMap]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.shopping, JSON.stringify(shoppingItems));
  }, [shoppingItems]);

  useEffect(() => {
    void setWidgetPairingDataNative(spaceInfo?.spaceId || '');
  }, [spaceInfo?.spaceId]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.expenses, JSON.stringify(expenses));
  }, [expenses]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.monthlyBudget, String(monthlyBudget));
  }, [monthlyBudget]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.bills, JSON.stringify(bills));
  }, [bills]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.meds, JSON.stringify(meds));
  }, [meds]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.meals, JSON.stringify(meals));
  }, [meals]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.vault, JSON.stringify(vaultNotes));
  }, [vaultNotes]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.packing, JSON.stringify(packingItems));
  }, [packingItems]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.events, JSON.stringify(specialEvents));
  }, [specialEvents]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.chores, JSON.stringify(homeChores));
  }, [homeChores]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.englishLearned, JSON.stringify(learnedEnglishIds));
  }, [learnedEnglishIds]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.personalityFocus, personalityFocus);
  }, [personalityFocus]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.personalityDone, JSON.stringify(completedExercisesState));
  }, [completedExercisesState]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.autoShoppingAlert, String(autoAlertShoppingOnAdd));
    } catch {
      // ignore storage errors
    }
  }, [autoAlertShoppingOnAdd]);

  // Check native Android capabilities and sync server URL + default bank SMS privacy policy
  useEffect(() => {
    getNativeCapabilities().then((caps) => {
      setNativeCaps(caps);
      if (caps.isNative && localStorage.getItem('rmz_sms_policy_synced_v2') !== '1') {
        void saveSmsAnnouncementPolicyNative({
          blockedSenders: localStorage.getItem('rmz_sms_blocked_senders') ?? '',
          blockedKeywords: localStorage.getItem('rmz_sms_blocked_keywords') ?? 'تبریک برنده شدید\nجایزه رایگان\nخرید شارژ\nوام فوری',
          importantSenders: localStorage.getItem('rmz_sms_important_senders') ?? '',
          quietHours: Number(localStorage.getItem('rmz_sms_quiet_hours') ?? '0'),
          summarize: localStorage.getItem('rmz_sms_summarize') !== 'false',
          filterOperatorPromotions: localStorage.getItem('rmz_sms_filter_operator_promotions') !== 'false',
          skipBankAndOtp: localStorage.getItem('rmz_sms_skip_bank_and_otp') !== 'false',
        }).then((ok) => {
          if (ok) localStorage.setItem('rmz_sms_policy_synced_v2', '1');
        });
      }
    });
    syncServerBaseUrlToNative(getCloudApiBaseUrl());
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        getNativeCapabilities().then(setNativeCaps);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // Keep the native background service aligned with the user's saved preference.
  // Capacitor WebView reloads after app updates, so restore it on startup and whenever
  // the app returns to the foreground instead of relying on a one-time toggle tap.
  useEffect(() => {
    if (!nativeCaps.isNative || !settings.backgroundKeepAlive) return;

    let disposed = false;
    const ensureBackgroundService = () => {
      if (document.visibilityState !== 'visible') return;
      void setNativeKeepAliveService(true).then((running) => {
        if (!disposed) {
          setNativeCaps((prev) => ({...prev, keepAliveRunning: running}));
        }
      });
    };

    ensureBackgroundService();
    document.addEventListener('visibilitychange', ensureBackgroundService);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', ensureBackgroundService);
    };
  }, [nativeCaps.isNative, settings.backgroundKeepAlive]);

  const [cloudAuthError, setCloudAuthError] = useState<string | null>(null);
  const [cloudRetryNonce, setCloudRetryNonce] = useState(0);

  const latestLocalSyncBundleRef = useRef({
    goals,
    habits,
    gratitudes,
    schedules,
    shoppingItems,
    expenses,
    bills,
    meds,
    meals,
    vaultNotes,
    packingItems,
    specialEvents,
    homeChores,
  });
  latestLocalSyncBundleRef.current = {
    goals,
    habits,
    gratitudes,
    schedules,
    shoppingItems,
    expenses,
    bills,
    meds,
    meals,
    vaultNotes,
    packingItems,
    specialEvents,
    homeChores,
  };

  // Firebase Auth listener + automatic space discovery & real-time sync
  useEffect(() => {
    let unsubSpace: (() => void) | null = null;
    let unsubSponsorAds: (() => void) | null = null;
    let unsubSponsorPlacements: (() => void) | null = null;
    let active = true;

    const unsubAuth = onAuthStateChanged(auth, async (user) => {
      if (unsubSpace) {
        unsubSpace();
        unsubSpace = null;
      }
      if (unsubSponsorAds) {
        unsubSponsorAds();
        unsubSponsorAds = null;
      }
      if (unsubSponsorPlacements) {
        unsubSponsorPlacements();
        unsubSponsorPlacements = null;
      }

      if (!user) {
        // Local device identity: app, coins and wheel work without Firebase.
        setDeviceUid(getLocalDeviceId());
        setSpaceInfo(null);
        setCloudBusy(false);
        setCloudAuthError('همگام‌سازی ابری در دسترس نیست؛ رفیقو بدون آن کامل کار می‌کند.');
        return;
      }

      setCloudAuthError(null);
      setDeviceUid(user.uid);
      if (isVerifiedAdminUser(user)) {
        setAdminUnlocked(true);
      }
      setCloudBusy(true);
      unsubSponsorAds = subscribeActiveSponsorAds((ads) => {
        if (active) setActiveSponsorAds(ads);
      });
      unsubSponsorPlacements = subscribeSponsorPlacementSettings((settings) => {
        if (active) setSponsorPlacements(settings);
      });
      try {
        const discovered = await ensureUserAndDiscoverSpace(user);
        // Push token registration is best-effort and must never block existing couple sync.
        void registerRefighoPushToken(user).catch((error) => console.warn('Refigho push registration failed:', error));
        if (!active) return;
        if (!isCloudSpaceHydrated(discovered.spaceId)) {
          await uploadLocalBundleToSpace(discovered.spaceId, latestLocalSyncBundleRef.current);
          markCloudSpaceHydrated(discovered.spaceId);
        }
        if (!active) return;
        setSpaceInfo(discovered);
        unsubSpace = subscribeToCoupleSpace(discovered.spaceId, {
          onGoals: (cloudGoals) => {
            if (!isCloudSpaceHydrated(discovered.spaceId)) return;
            const pending = pendingLocalGoalsRef.current;
            const merged = [...pending.values(), ...cloudGoals.filter((item) => !pending.has(item.id))];
            setGoals(merged);
          },
          onHabits: (cloudHabits) => { if (isCloudSpaceHydrated(discovered.spaceId)) setHabits(cloudHabits); },
          onGratitudes: (cloudGratitudes) => { if (isCloudSpaceHydrated(discovered.spaceId)) setGratitudes(cloudGratitudes); },
          onSchedules: (cloudSchedules) => {
            if (!isCloudSpaceHydrated(discovered.spaceId)) return;
            const pending = pendingLocalSchedulesRef.current;
            const merged = [...pending.values(), ...cloudSchedules.filter((item) => !pending.has(item.id))];
            setSchedules(normalizeReminderSchedules(merged));
          },
          onShopping: (cloudShopping) => { if (isCloudSpaceHydrated(discovered.spaceId)) setShoppingItems(cloudShopping); },
          onExpenses: (cloudExpenses) => { if (isCloudSpaceHydrated(discovered.spaceId)) setExpenses(cloudExpenses); },
          onBills: (cloudBills) => { if (isCloudSpaceHydrated(discovered.spaceId)) setBills(cloudBills); },
          onMeds: (cloudMeds) => { if (isCloudSpaceHydrated(discovered.spaceId)) setMeds(cloudMeds); },
          onMeals: (cloudMeals) => { if (isCloudSpaceHydrated(discovered.spaceId)) setMeals(cloudMeals); },
          onVault: (cloudVault) => { if (isCloudSpaceHydrated(discovered.spaceId)) setVaultNotes(cloudVault); },
          onPacking: (cloudPacking) => { if (isCloudSpaceHydrated(discovered.spaceId)) setPackingItems(cloudPacking); },
          onEvents: (cloudEvents) => { if (isCloudSpaceHydrated(discovered.spaceId)) setSpecialEvents(cloudEvents); },
          onChores: (cloudChores) => { if (isCloudSpaceHydrated(discovered.spaceId)) setHomeChores(cloudChores); },
          onAlerts: (cloudAlerts) => {
            if (!isCloudSpaceHydrated(discovered.spaceId)) return;
            const handled = getHandledPartnerAlertIds();
            const now = Date.now();
            const myUid = deviceUidRef.current;
            const fresh = cloudAlerts
              .filter(
                (a) =>
                  !handled.has(a.id) &&
                  now - a.createdAt < 3 * 60 * 1000 &&
                  (!a.senderUid || !myUid || a.senderUid !== myUid)
              )
              .sort((a, b) => b.createdAt - a.createdAt)[0];

            if (!fresh) return;
            markPartnerAlertHandled(fresh.id);
            setIncomingPartnerAlert({alert: fresh, needsTapToPlayAudio: false});
            void executePartnerAlertEffects({
              mode: fresh.mode,
              title: fresh.title,
              spokenText: fresh.spokenText,
              voiceName: settingsRef.current.defaultVoice,
              speechRate: settingsRef.current.speechRate,
              alertRecord: fresh,
            }).then((report) => {
              if (report.needsTapToPlayAudio) {
                setIncomingPartnerAlert({alert: fresh, needsTapToPlayAudio: true});
              }
              if (report.volumeAdjustedToHalf) {
                showToastRef.current('صدای هشدار گوشی برای شنیدن پیام به ۵۰٪ تنظیم شد.');
              }
            });
          },
          onError: (msg) => console.warn('Cloud sync listener notice:', msg),
        });
      } catch (err) {
        console.warn('Cloud discovery error:', err);
        setCloudAuthError('ارتباط با سرویس همگام‌سازی برقرار نشد. لطفاً VPN را روشن کنید؛ اگر متصل است، لوکیشن یا سرور VPN را تغییر دهید و دوباره تلاش کنید.');
        showToast('ارتباط با سرویس همگام‌سازی برقرار نشد. لطفاً VPN را روشن کنید؛ اگر متصل است، لوکیشن یا سرور VPN را تغییر دهید و دوباره تلاش کنید.');
      } finally {
        if (active) setCloudBusy(false);
      }
    });

    return () => {
      active = false;
      unsubAuth();
      if (unsubSpace) unsubSpace();
      if (unsubSponsorAds) unsubSponsorAds();
      if (unsubSponsorPlacements) unsubSponsorPlacements();
    };
  }, [showToast, cloudRetryNonce]);

  const handleRetryCloudAuth = useCallback(() => {
    setCloudAuthError(null);
    setCloudBusy(true);
    if (!auth.currentUser) { setDeviceUid(getLocalDeviceId()); setCloudBusy(false); return; }
    setCloudRetryNonce((n) => n + 1);
  }, [showToast]);

  const refreshClips = useCallback(async () => {
    try {
      const items = await listAudioClips();
      setAudioClips(items);
    } catch {
      // IndexedDB unavailable fallback
    }
  }, []);

  useEffect(() => {
    refreshClips();
  }, [refreshClips]);

  const speechQueueRef = useRef<Promise<void>>(Promise.resolve());
  const speechGenerationRef = useRef(0);
  const speechPendingRef = useRef(0);

  const handleSpeakText = useCallback(
    (
      text: string,
      title: string,
      category: AudioLibraryEntry['category'],
      options?: {queue?: boolean; replace?: boolean; requireComplete?: boolean}
    ): Promise<void> => {
      if (options?.replace) {
        speechGenerationRef.current += 1;
        speechQueueRef.current = Promise.resolve();
        stopAllSpeech();
      }
      const generation = speechGenerationRef.current;
      speechPendingRef.current += 1;
      const run = async () => {
        try {
          if (generation !== speechGenerationRef.current) return;
          setIsSpeaking(true);
          setSpeechSourceLabel('در حال آماده‌سازی صدای روان فارسی...');
          await speakFluentPersian({
            text,
            title,
            category,
            voiceName: settings.defaultVoice,
            rate: settings.speechRate,
            requireComplete: options?.requireComplete,
            onLoading: () => setSpeechSourceLabel('در حال اتصال به جریان صدای روان فارسی...'),
            onStart: (src) => {
              if (src === 'cache') setSpeechSourceLabel('پخش فوری از کتابخانه آفلاین');
              else if (src === 'gemini') setSpeechSourceLabel('پخش زنده صدای روان فارسی (ذخیره برای آفلاین)');
              else if (src === 'neural-fallback')
                setSpeechSourceLabel('صدای کمکی موقت (سهمیه استودیویی امروز پر شده)');
              else setSpeechSourceLabel('پخش با موتور گفتار آفلاین');
            },
            onEnd: () => {
              refreshClips();
            },
            onError: (msg) => {
              setSpeechSourceLabel('');
              showToast(msg);
            },
          });
        } finally {
          speechPendingRef.current = Math.max(0, speechPendingRef.current - 1);
          if (speechPendingRef.current === 0) setIsSpeaking(false);
        }
      };
      // Serialize speech by default: acknowledgement, answer and scheduled
      // announcements can never cut one another off mid-sentence.
      const task = options?.queue === false ? run() : speechQueueRef.current.then(run, run);
      speechQueueRef.current = task.catch(() => {});
      return task;
    },
    [settings.defaultVoice, settings.speechRate, refreshClips, showToast]
  );

  // Explain the setup guide aloud once on the first launch, after the welcome greeting.
  useEffect(() => {
    if (!onboardingOpen) return;
    try {
      if (localStorage.getItem('refigho_setup_intro_spoken_v1') === '1') return;
      localStorage.setItem('refigho_setup_intro_spoken_v1', '1');
    } catch {
      // Continue with the spoken introduction if storage is unavailable.
    }

    const intro = 'رفیق عزیز، برای اینکه بتوانم قابلیت‌هایی را که از من می‌خواهی درست و کامل انجام بدهم، لازم است چند تنظیم و مجوز را با راهنمایی خودت فعال کنیم. هر مجوز برای یک قابلیت مشخص است؛ مثلاً کمک می‌کند تماس‌ها، پیام‌ها یا اجرای برنامه در پس‌زمینه را، در صورت انتخاب و اجازه تو، مدیریت کنم. این مراحل را به‌ترتیب انجام بده. اول من را دستیار پیش‌فرض گوشی انتخاب کن، بعد مجوزهای لازم را یکی‌یکی بررسی و تأیید کن. اگر هر مرحله چند پنجره مجوز داشت، همه موارد موردنیازت را تأیید کن و در صورت لزوم همان دکمه را دوباره بزن. هر زمان هم نخواستی، می‌توانی مجوزها را از تنظیمات گوشی تغییر بدهی.';
    const timer = window.setTimeout(() => {
      // Never start the long spoken intro while the user is typing; heavy
      // TTS starting mid-typing is what killed the app seconds after entry.
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      void handleSpeakText(intro, 'معرفی راهنمای راه‌اندازی رفیقو', 'custom');
    }, settings.autoGreetingEnabled ? 7000 : 1200);
    return () => window.clearTimeout(timer);
  }, [handleSpeakText, onboardingOpen, settings.autoGreetingEnabled]);

  // One friendly, randomized spoken welcome per app session, using the user's current voice.
  // Armed only from the state at app entry: toggling the switch mid-session
  // takes effect on the next entry, it does not greet on the spot.
  const greetingArmedRef = useRef(
    settings.autoGreetingEnabled && localVoiceControls.masterSpeakerEnabled
  );
  useEffect(() => {
    // سلام خودکار ورود: فقط وقتی کلیدش روشن است و سخنگوی خودکار هم فعال است.
    if (!greetingArmedRef.current) return;
    try {
      if (sessionStorage.getItem('refigho_welcome_played_v1') === '1') return;
      sessionStorage.setItem('refigho_welcome_played_v1', '1');
    } catch {
      // Continue with the welcome even when session storage is unavailable.
    }

    const greetings = [
      'سلام رفیق! خوش اومدی. امروز دوست داری با چه کار خوبی شروع کنیم؟',
      'سلام به روی ماهت! من رفیقو هستم؛ آماده‌ام امروز کنارت باشم.',
      'رفیق عزیز، خوش اومدی! چیزی هست که بخوای با هم برنامه‌ریزی کنیم؟',
      'سلام! امیدوارم حالت عالی باشه. امروز چه هدف قشنگی توی ذهنته؟',
      'چه خوب که برگشتی! من اینجام تا کارهای روزت رو ساده‌تر کنیم.',
      'سلام رفیق جان! دوست داری اول یک یادآوری رو بررسی کنیم یا سراغ برنامه امروز بریم؟',
      'خوش اومدی! هر قدم کوچیک امروز می‌تونه شروع یک اتفاق خوب باشه.',
      'سلام! آماده‌ای امروز رو با انرژی و حال خوب شروع کنیم؟',
    ];
    let previousGreetingIndex = -1;
    try {
      const storedIndex = Number(localStorage.getItem('refigho_last_welcome_index_v1'));
      if (Number.isInteger(storedIndex) && storedIndex >= 0 && storedIndex < greetings.length) {
        previousGreetingIndex = storedIndex;
      }
    } catch {
      // Random selection still works when local storage is unavailable.
    }
    const availableGreetingIndexes = greetings
      .map((_, index) => index)
      .filter((index) => index !== previousGreetingIndex);
    const greetingIndex = availableGreetingIndexes[Math.floor(Math.random() * availableGreetingIndexes.length)];
    const greeting = greetings[greetingIndex];
    try {
      localStorage.setItem('refigho_last_welcome_index_v1', String(greetingIndex));
    } catch {
      // Do not block the welcome when local storage is unavailable.
    }
    const timer = window.setTimeout(() => {
      // Re-check at speak time in case it was switched off during the delay.
      if (!settingsRef.current.autoGreetingEnabled) return;
      if (!localVoiceControlsRef.current.masterSpeakerEnabled) return;
      showToast(greeting);
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      void handleSpeakText(greeting, 'خوشامدگویی رفیقو', 'morning');
    }, 1100);
    return () => window.clearTimeout(timer);
  }, [handleSpeakText, showToast]);

  const handleStopSpeech = useCallback(() => {
    speechGenerationRef.current += 1;
    speechQueueRef.current = Promise.resolve();
    stopAllSpeech();
    setIsSpeaking(false);
  }, []);

  const buildScheduleText = useCallback(
    (schedule: ScheduledAnnouncement): string => {
      if (schedule.topic === 'custom' && schedule.customText?.trim()) {
        return adaptTextForDevice(schedule.customText.trim(), settings, deviceOwner);
      }
      if (schedule.topic === 'night_movies') {
        return `وقت پیشنهاد فیلم و سریال دوبله امشب برای ${orderedPairNames} رسید! در تب شبانه و پیام‌ساز می‌توانید لیست آثار امتیاز بالا را ببینید.`;
      }
      if (schedule.topic === 'morning') {
        const morningPool = OFFLINE_MORNING_MESSAGES.filter((m) => m.dayPart === 'morning');
        const msg = morningMessage.dayPart === 'morning' ? morningMessage : (morningPool[0] ?? morningMessage);
        const rawText = `سلام ${orderedPairNames}! ${msg.title}. ${msg.message} ${msg.affirmation}`;
        return adaptTextForDevice(rawText, settings, deviceOwner);
      }
      if (schedule.topic === 'goals') {
        const pending = goals.filter((g) => g.dateKey === getTodayKey() && !g.completed);
        if (pending.length === 0) {
          return `آفرین ${orderedPairNames}! تمام هدف‌های ثبت‌شده امروز را انجام دادید. وقت استراحت و شکرگذاری است.`;
        }
        const topTitles = pending
          .slice(0, 3)
          .map((g, idx) => `هدف ${idx + 1}: ${g.title}`)
          .join('. ');
        return `مرور هدف‌های امروز برای ${orderedPairNames}. ${topTitles}. با آرامش و تمرکز پیش بروید.`;
      }
      if (schedule.topic === 'gratitude') {
        const latest = gratitudes[0];
        if (latest) {
          return adaptTextForDevice(
            `وقت شکرگذاری و آرامش است. نمونه شکرگذاری امروز: ${latest.items[0]}. ${latest.loveNote || ''}`.trim(),
            settings,
            deviceOwner
          );
        }
        return `وقت شکرگذاری شبانه برای ${orderedPairNames}. امروز بابت چه نعمتی سپاسگزارید؟`;
      }
      const booster = INSTANT_ENERGY_BOOSTERS[new Date().getDate() % INSTANT_ENERGY_BOOSTERS.length];
      return adaptTextForDevice(`${booster.title}. ${booster.text}`, settings, deviceOwner);
    },
    [deviceOwner, goals, gratitudes, morningMessage, orderedPairNames, settings]
  );

  // Merge manual schedules + today's goal-specific reminders + nightly auto movie alert
  const effectiveSchedules = useMemo<ScheduledAnnouncement[]>(() => {
    const today = getTodayKey();
    const goalSchedules: ScheduledAnnouncement[] = goals
      .filter((g) => g.dateKey === today && !g.completed && g.reminderTime && /^\d{2}:\d{2}$/.test(g.reminderTime))
      .map((g) => {
        const id = `goal-rem-${g.id}`;
        const scopeWord = g.scope === 'work' ? 'کاری' : 'خانه';
        const cleanMyName = settings.myName.trim() || 'من';
        const cleanPartnerName = settings.partnerName.trim() || 'همراه';
        const ownerWord =
          g.owner === 'man'
            ? cleanMyName
            : g.owner === 'zari'
              ? cleanPartnerName
              : `${cleanMyName} و ${cleanPartnerName}`;
        return {
          id,
          title: `یادآور برنامه ${scopeWord}: ${g.title}`,
          topic: 'custom',
          time: g.reminderTime!,
          enabled: true,
          voiceName: g.reminderVoice ?? settings.defaultVoice,
          customText: `یادآور برنامه برای ${ownerWord}: ${g.title}`,
          days: 'daily',
          lastTriggeredDate: triggeredAutoMap[id],
        };
      });

    const medSchedules: ScheduledAnnouncement[] = meds
      .filter((m) => m.enabled && m.voiceRemind && /^\d{2}:\d{2}$/.test(m.time))
      .map((m) => {
        const id = `med-rem-${m.id}`;
        const cleanMyName = settings.myName.trim() || 'من';
        const cleanPartnerName = settings.partnerName.trim() || 'همراه';
        const ownerWord =
          m.owner === 'man'
            ? cleanMyName
            : m.owner === 'zari'
              ? cleanPartnerName
              : `${cleanMyName} و ${cleanPartnerName}`;
        return {
          id,
          title: `${m.kind === 'appointment' ? 'نوبت پزشک' : 'یادآور دارو'}: ${m.name}`,
          topic: 'custom',
          time: m.time,
          enabled: true,
          voiceName: settings.defaultVoice,
          customText: `یادآور سلامت برای ${ownerWord}: وقت ${m.name}${m.dosage ? ` (${m.dosage})` : ''} است.`,
          days: 'daily',
          lastTriggeredDate: triggeredAutoMap[id],
        };
      });

    const extras: ScheduledAnnouncement[] = [];
    if (settings.nightMovieAutoCheck && /^\d{2}:\d{2}$/.test(settings.nightMovieTime)) {
      const id = 'auto-night-movies';
      extras.push({
        id,
        title: 'پیشنهاد خودکار فیلم و سریال دوبله امشب',
        topic: 'night_movies',
        time: settings.nightMovieTime,
        enabled: true,
        voiceName: settings.defaultVoice,
        days: 'daily',
        lastTriggeredDate: triggeredAutoMap[id],
      });
    }

    const greetingSchedules = schedules.map((schedule) =>
      SYSTEM_GREETING_SCHEDULE_IDS.has(schedule.id)
        ? {...schedule, lastTriggeredDate: triggeredAutoMap[schedule.id]}
        : schedule
    );
    return [...greetingSchedules, ...goalSchedules, ...medSchedules, ...extras];
  }, [
    goals,
    meds,
    schedules,
    settings.defaultVoice,
    settings.myName,
    settings.nightMovieAutoCheck,
    settings.nightMovieTime,
    settings.partnerName,
    triggeredAutoMap,
  ]);

  // Sync all schedules (including goal reminders & nightly check) down to native Android AlarmManager
  useEffect(() => {
    syncSchedulesToNative(effectiveSchedules, buildScheduleText, settings.autoOpenMorning);
  }, [effectiveSchedules, buildScheduleText, settings.autoOpenMorning]);

  const showNotifRef = useRef<(title: string, body: string, scheduleId: string) => Promise<void>>(
    async () => {}
  );

  const handleMarkTriggered = useCallback(
    (scheduleId: string, dateKey: string) => {
      if (SYSTEM_GREETING_SCHEDULE_IDS.has(scheduleId) || scheduleId.startsWith('goal-rem-') || scheduleId.startsWith('med-rem-') || scheduleId === 'auto-night-movies') {
        setTriggeredAutoMap((prev) => ({...prev, [scheduleId]: dateKey}));
        return;
      }
      setSchedules((prev) => {
        const updated = prev.map((s) =>
          s.id === scheduleId ? {...s, lastTriggeredDate: dateKey} : s
        );
        const target = updated.find((s) => s.id === scheduleId);
        if (target && spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
          pushScheduleToCloud(spaceInfo.spaceId, target).catch(() => {});
        }
        return updated;
      });
    },
    [spaceInfo]
  );

  const handleTriggerSchedule = useCallback(
    async (schedule: ScheduledAnnouncement, isManualTest = false) => {
      stopAllSpeech();
      if (isManualTest) {
        unlockAudioPlayback();
      }
      let text = buildScheduleText(schedule);

      if (schedule.topic === 'night_movies' && isOnline) {
        try {
          const res = await fetch(apiUrl('/api/night-discover'), {
            method: 'POST',
            headers: await getCoinProtectedHeaders('ai_movies_discover'),
            body: JSON.stringify({
              mode: 'movies',
              mediaType: 'both',
              moodOrGenre: 'پیشنهادهای برتر امشب با امتیاز IMDb بالای ۷.۵ و دوبله فارسی',
            }),
          });
          if (res.ok) {
            const parsed = await safeReadJsonResponse<NightDiscoveryResponse>(res);
            if (!parsed.isHtml && parsed.data) {
              setNightMoviesResult(parsed.data);
              if (parsed.data.spokenSummary) text = `پیشنهاد فیلم و سریال دوبله امشب: ${parsed.data.spokenSummary}`;
            }
          }
        } catch {
          // keep fallback text if network fails
        }
      }

      const category: AudioLibraryEntry['category'] =
        schedule.topic === 'morning'
          ? 'morning'
          : schedule.topic === 'gratitude'
            ? 'gratitude'
            : schedule.topic === 'energy'
              ? 'energy'
              : 'custom';

      showToast(`اعلام زمان‌بندی: ${schedule.title}`);
      await showNotifRef.current(schedule.title, text, schedule.id);

      const canAutoSpeakSchedule =
        isManualTest ||
        (localVoiceControls.masterSpeakerEnabled && localVoiceControls.autoScheduleAnnounce);
      if (!canAutoSpeakSchedule) {
        return;
      }

      await playSoftChime('chime');

      setIsSpeaking(true);
      setSpeechSourceLabel(`پخش زمان‌بندی: ${schedule.title}`);
      await speakFluentPersian({
        text,
        title: schedule.title,
        category,
        voiceName: schedule.voiceName,
        rate: settings.speechRate,
        onStart: (src) => {
          if (src === 'cache') setSpeechSourceLabel('پخش زمان‌بندی از کتابخانه آفلاین');
          else if (src === 'gemini') setSpeechSourceLabel('پخش زمان‌بندی با صدای روان فارسی');
          else if (src === 'neural-fallback')
            setSpeechSourceLabel('پخش زمان‌بندی با صدای کمکی (محدودیت سهمیه)');
          else setSpeechSourceLabel('پخش زمان‌بندی با موتور گفتار آفلاین');
        },
        onEnd: () => {
          setIsSpeaking(false);
          refreshClips();
        },
        onError: (msg) => {
          setIsSpeaking(false);
          setSpeechSourceLabel('');
          showToast(msg);
        },
      });
    },
    [
      buildScheduleText,
      isOnline,
      localVoiceControls.autoScheduleAnnounce,
      localVoiceControls.masterSpeakerEnabled,
      refreshClips,
      settings.speechRate,
      showToast,
    ]
  );

  const {
    notifPermission,
    keepAliveActive,
    requestNotificationPermission,
    showSystemNotification,
  } = useBackgroundScheduler({
    schedules: effectiveSchedules,
    keepAliveEnabled: settings.backgroundKeepAlive,
    onTriggerSchedule: handleTriggerSchedule,
    onMarkTriggered: handleMarkTriggered,
    onStatusToast: showToast,
  });

  showNotifRef.current = showSystemNotification;

  const handleUpdateSettings = useCallback(
    (patch: Partial<AppSettings>) => {
      setSettings((prev) => {
        const next: AppSettings = {
          ...prev,
          ...patch,
          theme: patch.theme ? normalizeThemeId(patch.theme) : prev.theme,
        };
        if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
          void pushSettingsToCloud(spaceInfo.spaceId, next).catch(() => {});
        }
        return next;
      });
    },
    [spaceInfo]
  );

  const handleToggleKeepAlive = useCallback(
    async (enabled: boolean) => {
      unlockAudioPlayback();
      handleUpdateSettings({backgroundKeepAlive: enabled});
      if (nativeCaps.isNative) {
        const running = await setNativeKeepAliveService(enabled);
        setNativeCaps((prev) => ({...prev, keepAliveRunning: running}));
      }
      showToast(
        enabled
          ? 'اجرای دائمی پس‌زمینه فعال شد. پیام‌ها و تماس‌ها به‌صورت خودکار اعلام می‌شوند.'
          : 'نگهدارنده پس‌زمینه غیرفعال شد.'
      );
    },
    [handleUpdateSettings, nativeCaps.isNative, showToast]
  );

  const handleAddSchedule = useCallback(
    (item: Omit<ScheduledAnnouncement, 'id'>) => {
      const created: ScheduledAnnouncement = {...item, id: `sch-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`};
      setSchedules((prev) => [created, ...prev]);
      if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
        // Keep a local pending copy until Firestore confirms the new document in its snapshot.
        pendingLocalSchedulesRef.current.set(created.id, created);
        pushScheduleToCloud(spaceInfo.spaceId, created).then(() => {
          pendingLocalSchedulesRef.current.delete(created.id);
        }).catch(() => {
          // Preserve the local reminder if cloud sync is temporarily unavailable.
        });
      }
    },
    [spaceInfo]
  );

  const handleToggleSchedule = useCallback(
    (id: string) => {
      setSchedules((prev) => {
        const next = prev.map((s) => (s.id === id ? {...s, enabled: !s.enabled} : s));
        const target = next.find((s) => s.id === id);
        if (target && pendingLocalSchedulesRef.current.has(id)) pendingLocalSchedulesRef.current.set(id, target);
        if (target && spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
          pushScheduleToCloud(spaceInfo.spaceId, target).catch(() => {});
        }
        return next;
      });
    },
    [spaceInfo]
  );

  const handleToggleScheduleDone = useCallback(
    (id: string) => {
      const todayKey = getTodayKey();
      setSchedules((prev) => {
        const next = prev.map((schedule) => {
          if (schedule.id !== id) return schedule;
          const completionKey = schedule.dateKey || todayKey;
          return {
            ...schedule,
            completedDateKey: schedule.completedDateKey === completionKey ? undefined : completionKey,
          };
        });
        const target = next.find((schedule) => schedule.id === id);
        if (target && pendingLocalSchedulesRef.current.has(id)) pendingLocalSchedulesRef.current.set(id, target);
        if (target && spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
          pushScheduleToCloud(spaceInfo.spaceId, target).catch(() => {});
        }
        return next;
      });
    },
    [spaceInfo]
  );

  const handleUpdateSchedule = useCallback(
    (id: string, patch: Partial<ScheduledAnnouncement>) => {
      setSchedules((prev) => {
        const next = prev.map((s) => (s.id === id ? {...s, ...patch} : s));
        const target = next.find((s) => s.id === id);
        if (target && pendingLocalSchedulesRef.current.has(id)) pendingLocalSchedulesRef.current.set(id, target);
        if (target && spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
          pushScheduleToCloud(spaceInfo.spaceId, target).catch(() => {});
        }
        return next;
      });
    },
    [spaceInfo]
  );

  const handleDeleteSchedule = useCallback(
    (id: string) => {
      pendingLocalSchedulesRef.current.delete(id);
      if (SYSTEM_GREETING_SCHEDULE_IDS.has(id)) {
        const deleted = readDeletedSystemScheduleIds();
        deleted.add(id);
        try { localStorage.setItem(DELETED_SYSTEM_SCHEDULES_KEY, JSON.stringify([...deleted])); } catch { /* keep in-memory removal */ }
      }
      setSchedules((prev) => prev.filter((s) => s.id !== id));
      if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
        deleteScheduleFromCloud(spaceInfo.spaceId, id).catch(() => {});
      }
    },
    [spaceInfo]
  );

  const handleDownloadScheduleAlarm = useCallback(
    async (schedule: ScheduledAnnouncement) => {
      const text = buildScheduleText(schedule);
      const clipId = hashTextKey(text, schedule.voiceName);
      let wavBuffer = await getAudioClipBuffer(clipId);

      if (!wavBuffer && isOnline) {
        try {
          const res = await generateAndCacheGeminiWav({
            text,
            title: schedule.title,
            category: 'morning',
            voiceName: schedule.voiceName,
            clipId,
          });
          if ('buffer' in res) {
            wavBuffer = res.buffer;
            refreshClips();
          }
        } catch {
          // Fall back to chime-only WAV if online generation fails
        }
      }

      const blob = await buildCallerRingtoneWav(wavBuffer, 'chime', 1);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `alarm-${schedule.topic}-${schedule.time.replace(':', '-')}.wav`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      showToast(
        wavBuffer
          ? 'فایل زنگ صوتی فارسی (.wav) ساخته و دانلود شد؛ می‌توانید آن را در ساعت گوشی شیائومی تنظیم کنید.'
          : 'فایل زنگ ملودی (.wav) دانلود شد (به دلیل محدودیت سهمیه سرور/آفلاین بودن، نسخه ملودی ساخته شد).'
      );
    },
    [buildScheduleText, isOnline, refreshClips, showToast]
  );

  const handleJoinSpaceByCode = async (spaceCode: string) => {
    if (!auth.currentUser) return;
    setCloudBusy(true);
    try {
      // Pairing is a single operation: join, add any local-only records safely,
      // then enable cloud snapshots before restarting the app's listeners.
      const joined = await joinSpaceByCode(spaceCode, auth.currentUser);
      await uploadLocalBundleToSpace(joined.spaceId, {
        goals,
        habits,
        gratitudes,
        schedules,
        shoppingItems,
        expenses,
        bills,
        meds,
        meals,
        vaultNotes,
        packingItems,
        specialEvents,
        homeChores,
      });
      markCloudSpaceHydrated(joined.spaceId);
      setSpaceInfo(joined);
      showToast('اتصال و ادغام اولیه انجام شد؛ همگام‌سازی خودکار فعال می‌شود.');
      window.setTimeout(() => window.location.reload(), 500);
    } catch (err) {
      showToast(err instanceof Error ? `اتصال یا ادغام کامل نشد: ${err.message}` : 'اتصال یا ادغام اطلاعات کامل نشد؛ اطلاعات گوشی حفظ شده‌اند.');
    } finally {
      setCloudBusy(false);
    }
  };

  const handleRequestNativePermissions = async () => {
    // Ask for the system Assistant role first. SMS and Call Log permissions are
    // requested only after the user explicitly accepts this Android role.
    const role = await requestAssistantRoleNative();
    if (role?.available && !role.held) {
      showToast(role.message || 'برای فعال‌سازی پیامک و گزارش تماس، ابتدا رفیقو را به‌عنوان دستیار پیش‌فرض انتخاب کنید.');
      return;
    }
    const updated = await requestNativePermissionsAndMiuiSetup();
    if (updated) {
      setNativeCaps(updated);
      if (role && !role.available) {
        showToast('این دستگاه نقش دستیار پیش‌فرض را ارائه نمی‌کند؛ مجوزهای پیامک و گزارش تماس درخواست نشدند.');
      } else {
        showToast('نقش دستیار و درخواست مجوزهای مجاز انجام شد. انتخاب نقش و مجوزها در اختیار شماست.');
      }
    }
  };


  const handleOpenAppInfoSettings = async () => {
    const ok = await openAppInfoSettings();
    if (!ok) {
      showToast('تنظیمات برنامه فقط در نسخه اندروید (APK) در دسترس است.');
    }
  };

  const handleOpenXiaomiOtherPermissions = async () => {
    const ok = await openXiaomiOtherPermissions();
    if (!ok) {
      showToast('بخش مجوزهای دیگر شیائومی فقط در نسخه اندروید (APK) در دسترس است.');
    }
  };

  const handleOpenGuideStep = async (step: number) => {
    if (step === 1) {
      const result = await openAssistantSettingsNative();
      showToast(result.ok
        ? 'تنظیمات دستیار گوشی باز شد؛ رفیقو را انتخاب و تأیید کنید. سپس به مرحله دوم برگردید.'
        : (result.message || 'باز کردن تنظیمات دستیار ممکن نشد.'));
      return;
    }
    if (step === 2) {
      const updated = await requestNativePermissionsAndMiuiSetup();
      if (updated) {
        setNativeCaps(updated);
        showToast('درخواست مجوزها انجام شد. اگر اندروید هنوز مجوز دیگری نشان می‌دهد، پس از بازگشت دوباره همین مرحله را بزنید.');
      } else {
        showToast('درخواست مجوزها فقط در نسخه اندروید (APK) در دسترس است.');
      }
      return;
    }
    if (step === 3) {
      await handleOpenAppInfoSettings();
      return;
    }
    if (step === 4) {
      await handleOpenXiaomiOtherPermissions();
      return;
    }
    if (step === 5) {
      const result = await openBatteryAndAutostartSettingsNative();
      if (!result) showToast('تنظیم باتری و اجرای خودکار فقط در نسخه اندروید (APK) در دسترس است.');
      return;
    }
    if (step === 7) {
      setOnboardingOpen(false);
      setActiveTab('voice');
      showToast('کتابخانه صوتی باز شد؛ مدل آفلاین دلخواهت را دانلود کن. پیشنهاد ویژه: موتور چهارم Pocket TTS فارسی.');
      return;
    }
    if (step === 6) {
      setOnboardingOpen(false);
      setActiveTab('sync');
      window.setTimeout(() => {
        document.getElementById('refigho-notification-background-settings')?.scrollIntoView({
          behavior: 'smooth',
          block: 'center',
        });
      }, 250);
    }
  };

  const handleCycleOfflineMessage = () => {
    const idx = OFFLINE_MORNING_MESSAGES.findIndex((m) => m.id === morningMessage.id);
    const next = OFFLINE_MORNING_MESSAGES[(idx + 1) % OFFLINE_MORNING_MESSAGES.length];
    setMorningMessage(next);
  };

  const handleGenerateAiMessage = async () => {
    if (!isOnline) {
      showToast('برای تولید پیام تازه به اینترنت نیاز است؛ می‌توانید از پیام‌های کتابخانه آفلاین استفاده کنید.');
      return;
    }
    if (!(await consumeCoinsForFeature('ai_morning_message'))) {
      return;
    }
    setIsGeneratingAi(true);
    try {
      const todayGoalsText = goals
        .filter((g) => g.dateKey === getTodayKey())
        .slice(0, 3)
        .map((g) => g.title)
        .join('، ');

      const res = await fetch(apiUrl('/api/morning-message'), {
        method: 'POST',
        headers: await getCoinProtectedHeaders('ai_morning_message'),
        body: JSON.stringify({
          dayPart: getDayPart(),
          mood: 'هدفمند، سپاسگزار و پرانرژی',
          goalsSummary: todayGoalsText,
          recipient: orderedPairNames,
        }),
      });
      const parsed = await safeReadJsonResponse<{
        title?: string;
        message?: string;
        affirmation?: string;
        energyTip?: string;
        error?: string;
      }>(res);
      if (parsed.isHtml || !parsed.data || !res.ok) {
        throw new Error(parsed.data?.error || 'خطا در دریافت پیام');
      }
      const data = parsed.data;

      setMorningMessage({
        id: `ai-${Date.now()}`,
        dayPart: getDayPart(),
        title: data.title || `پیام روز ${orderedPairNames}`,
        message: data.message || '',
        affirmation: data.affirmation || '',
        energyTip: data.energyTip || '',
        isAiGenerated: true,
      });
      showToast('پیام تازه و اختصاصی برای امروز آماده شد.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'امکان دریافت پیام هوشمند نبود.');
    } finally {
      setIsGeneratingAi(false);
    }
  };

  const handleAddGoal = (input: Omit<GoalItem, 'id' | 'createdAt' | 'completed' | 'dateKey'>) => {
    const newGoal: GoalItem = {
      ...input,
      id: `g-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      completed: false,
      dateKey: getTodayKey(),
      createdAt: Date.now(),
    };
    setGoals((prev) => [newGoal, ...prev]);
    if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
      pendingLocalGoalsRef.current.set(newGoal.id, newGoal);
      pushGoalToCloud(spaceInfo.spaceId, newGoal).then(() => {
        pendingLocalGoalsRef.current.delete(newGoal.id);
      }).catch(() => {
        // Keep the newly created reminder locally if cloud sync is temporarily unavailable.
      });
    }
  };

  const handleToggleGoal = (id: string) => {
    setGoals((prev) => {
      const next = prev.map((g) => (g.id === id ? {...g, completed: !g.completed} : g));
      const target = next.find((g) => g.id === id);
      if (target && pendingLocalGoalsRef.current.has(id)) {
        pendingLocalGoalsRef.current.set(id, target);
      }
      if (target && spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
        pushGoalToCloud(spaceInfo.spaceId, target).catch(() => {});
      }
      return next;
    });
  };

  const handleDeleteGoal = (id: string) => {
    pendingLocalGoalsRef.current.delete(id);
    setGoals((prev) => prev.filter((g) => g.id !== id));
    if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
      deleteGoalFromCloud(spaceInfo.spaceId, id).catch(() => {});
    }
  };

  const handleEditGoal = (id:string, title:string) => {
    const current = goals.find((item) => item.id === id);
    if (!current) return;
    const updated = {...current,title:title.trim() || current.title};
    setGoals((prev) => prev.map((item) => item.id === id ? updated : item));
    if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) pushGoalToCloud(spaceInfo.spaceId,updated).catch(()=>{});
  };

  const handleCarryOverPastGoals = () => {
    const todayKey = getTodayKey();
    let movedCount = 0;
    const movedGoals: GoalItem[] = [];
    setGoals((prev) =>
      prev.map((g) => {
        if (g.dateKey < todayKey && !g.completed) {
          movedCount += 1;
          const updated = {...g, dateKey: todayKey};
          movedGoals.push(updated);
          return updated;
        }
        return g;
      })
    );
    if (movedCount > 0) {
      if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
        movedGoals.forEach((g) => {
          pushGoalToCloud(spaceInfo.spaceId, g).catch(() => {});
        });
      }
      showToast(`${movedCount} کار باقی‌مانده از روزهای قبل به لیست امروز منتقل شد.`);
    }
  };

  const handleToggleHabitDate = (habitId: string, dateKey: string) => {
    setHabits((prev) => {
      const next = prev.map((h) => {
        if (h.id !== habitId) return h;
        const exists = h.completedDates.includes(dateKey);
        return {
          ...h,
          completedDates: exists
            ? h.completedDates.filter((d) => d !== dateKey)
            : [...h.completedDates, dateKey],
        };
      });
      const target = next.find((h) => h.id === habitId);
      if (target && spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
        pushHabitToCloud(spaceInfo.spaceId, target).catch(() => {});
      }
      return next;
    });
  };

  const handleAddHabit = (title: string, owner: OwnerRole) => {
    const item: HabitItem = {
      id: `h-${Date.now()}`,
      title,
      owner,
      completedDates: [],
    };
    setHabits((prev) => [...prev, item]);
    if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
      pushHabitToCloud(spaceInfo.spaceId, item).catch(() => {});
    }
  };

  const handleDeleteHabit = (id: string) => {
    setHabits((prev) => prev.filter((h) => h.id !== id));
    if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
      deleteHabitFromCloud(spaceInfo.spaceId, id).catch(() => {});
    }
  };

  const handleAddGratitude = (
    input: Omit<GratitudeEntry, 'id' | 'createdAt' | 'dateKey' | 'jalaliDate'>
  ) => {
    const entry: GratitudeEntry = {
      ...input,
      id: `grat-${Date.now()}`,
      dateKey: getTodayKey(),
      jalaliDate: formatJalaliFull(new Date()),
      createdAt: Date.now(),
    };
    setGratitudes((prev) => [entry, ...prev]);
    if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
      pushGratitudeToCloud(spaceInfo.spaceId, entry).catch(() => {});
    }
    showToast('شکرگذاری امروز با موفقیت ثبت شد.');
  };

  const handleDeleteGratitude = (id: string) => {
    setGratitudes((prev) => prev.filter((g) => g.id !== id));
    if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
      deleteGratitudeFromCloud(spaceInfo.spaceId, id).catch(() => {});
    }
  };

  const handleAddCaller = (input: Omit<CallerContact, 'id'>) => {
    const created: CallerContact = {...input, id: `c-${Date.now()}`};
    setCallers((prev) => [created, ...prev]);
  };

  const handleDeleteCaller = (id: string) => {
    setCallers((prev) => prev.filter((c) => c.id !== id));
  };

  const buildShoppingAlertPayload = useCallback(
    (targetItems: ShoppingItem[]) => {
      const remaining = targetItems.filter((it) => !it.checked);
      const itemsToRead = (remaining.length > 0 ? remaining : targetItems).slice(0, 12);
      const senderDisplay = selfName === 'من' ? 'همراه شما' : selfName;
      if (itemsToRead.length === 0) {
        return {
          title: `هشدار لیست خرید از ${senderDisplay}`,
          spokenText: `توجه! ${senderDisplay} یک هشدار خرید فوری فرستاد. لطفاً لیست خرید امروز رفیقو را بررسی کنید.`,
        };
      }
      const spokenItems = itemsToRead
        .map((it) => `${it.title}${it.note ? `، ${it.note}` : ''}`)
        .join('، ');
      const fullText = `توجه! ${senderDisplay} لیست خرید امروز را فرستاد (${toPersianDigits(
        itemsToRead.length
      )} مورد): ${spokenItems}.`;
      return {
        title: `لیست خرید جدید از ${senderDisplay}`,
        spokenText: fullText.slice(0, 560),
      };
    },
    [selfName]
  );

  const handleSendShoppingAlert = useCallback(
    async (mode: PartnerAlertMode, overrideItems?: ShoppingItem[]) => {
      void unlockPartnerAlertAudio();
      void unlockAudioPlayback();
      if (!spaceInfo || !isCloudSpaceHydrated(spaceInfo.spaceId)) {
        showToast('ابتدا در تب «همگام‌سازی و ابزارها» دو گوشی را با یک کد متصل کنید.');
        return;
      }
      const resolvedUid = deviceUid || auth.currentUser?.uid || '';
      if (!resolvedUid) {
        showToast('شناسه اتصال ابری هنوز آماده نیست؛ چند لحظه بعد دوباره امتحان کنید.');
        return;
      }
      const sourceItems = overrideItems ?? shoppingItems;
      const {title, spokenText} = buildShoppingAlertPayload(sourceItems);
      const alertRecord: PartnerAlertItem = {
        id: `alert-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        kind: 'shopping_alert',
        mode,
        senderOwner: deviceOwner,
        senderName: selfName,
        senderUid: resolvedUid,
        title,
        spokenText,
        createdAt: Date.now(),
      };
      markPartnerAlertHandled(alertRecord.id);
      try {
        await pushPartnerAlertToCloud(spaceInfo.spaceId, alertRecord);
        if (mode === 'alarm') {
          showToast('آلارم صوتی لیست خرید به گوشی همراه ارسال شد.');
        } else if (mode === 'vibrate') {
          showToast('هشدار ویبره متوالی به گوشی همراه ارسال شد.');
        } else {
          showToast('آلارم صوتی و ویبره متوالی به گوشی همراه ارسال شد.');
        }
      } catch (err) {
        showToast(
          err instanceof Error
            ? `ارسال هشدار انجام نشد: ${err.message}`
            : 'ارسال هشدار به گوشی دوم ناموفق بود.'
        );
      }
    },
    [buildShoppingAlertPayload, deviceOwner, deviceUid, selfName, shoppingItems, showToast, spaceInfo]
  );

  const handleTestLocalShoppingAlert = useCallback(
    async (mode: PartnerAlertMode) => {
      await unlockPartnerAlertAudio();
      await unlockAudioPlayback();
      const {title, spokenText} = buildShoppingAlertPayload(shoppingItems);
      const report = await executePartnerAlertEffects({
        mode,
        title,
        spokenText,
        voiceName: settings.defaultVoice,
        speechRate: settings.speechRate,
        skipNotification: true,
      });
      if (report.volumeAdjustedToHalf) {
        showToast('تست انجام شد و صدای گوشی برای وضوح پیام روی ۵۰٪ تنظیم گردید.');
      } else {
        showToast('تست آلارم، ویبره متوالی و خواندن لیست خرید روی همین گوشی اجرا شد.');
      }
    },
    [buildShoppingAlertPayload, settings.defaultVoice, settings.speechRate, shoppingItems, showToast]
  );

  // Shopping CRUD
  const handleAddShoppingItem = (title: string, category: ShoppingCategory = 'grocery', note?: string, quantity = 1) => {
    const cleaned = title.trim();
    if (!cleaned) return;
    const item: ShoppingItem = {
      id: `sh-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: cleaned,
      note: note?.trim() || undefined,
      quantity: Math.max(1, Math.floor(quantity || 1)),
      category,
      checked: false,
      createdAt: Date.now(),
    };
    setShoppingItems((prev) => [item, ...prev]);
    if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
      pushShoppingToCloud(spaceInfo.spaceId, item).catch(() => {});
      if (autoAlertShoppingOnAdd) {
        void handleSendShoppingAlert('both', [item, ...shoppingItems]);
      }
    }
  };

  useEffect(() => {
    let consuming = false;
    const consumePendingWidgetReminders = async () => {
      if (consuming) return;
      consuming = true;
      try {
        const raw = await consumeWidgetRemindersNative();
        const pending = JSON.parse(raw) as Array<{
          id?: string; title?: string; customText?: string; time?: string;
          dateKey?: string; voiceName?: string; days?: 'daily' | 'weekdays' | 'weekends';
          enabled?: boolean;
        }>;
        const created: ScheduledAnnouncement[] = pending
          .filter((item) => typeof item.id === 'string' && typeof item.title === 'string' && item.title.trim())
          .map((item) => ({
            id: item.id!,
            title: item.title!.trim(),
            topic: 'custom',
            customText: item.customText?.trim() || item.title!.trim(),
            time: item.time || '08:00',
            dateKey: item.dateKey,
            days: item.days || 'daily',
            enabled: item.enabled !== false,
            voiceName: (item.voiceName || settings.defaultVoice) as VoiceName,
          }));
        if (created.length) {
          setSchedules((prev) => {
            const ids = new Set(prev.map((item) => item.id));
            return [...created.filter((item) => !ids.has(item.id)), ...prev];
          });
          if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
            created.forEach((item) => { pushScheduleToCloud(spaceInfo.spaceId, item).catch(() => {}); });
          }
          showToast(`${toPersianDigits(created.length)} یادآور از ویجت ثبت و به رفیقو اضافه شد.`);
        }
      } catch {
        // Ignore invalid queued widget reminders without affecting app startup.
      } finally {
        consuming = false;
      }
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') void consumePendingWidgetReminders();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    void consumePendingWidgetReminders();
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [spaceInfo?.spaceId, showToast, settings.defaultVoice]);

  useEffect(() => {
    let consuming = false;
    const consumePendingWidgetShopping = async () => {
      if (consuming) return;
      consuming = true;
      try {
        const raw = await consumeWidgetShoppingItemsNative();
        const pending = JSON.parse(raw) as Array<{title?: string; note?: string; quantity?: number; category?: ShoppingCategory}>;
        const created = pending
          .filter((item) => typeof item.title === 'string' && item.title.trim())
          .map((item) => ({
            id: `sh-widget-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            title: item.title!.trim(),
            note: item.note?.trim() || undefined,
            quantity: Math.max(1, Math.floor(item.quantity || 1)),
            category: item.category || 'grocery',
            checked: false,
            createdAt: Date.now(),
          }));
        if (created.length) {
          setShoppingItems((prev) => [...created, ...prev]);
          if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
            created.forEach((item) => { pushShoppingToCloud(spaceInfo.spaceId, item).catch(() => {}); });
          }
          showToast(`${toPersianDigits(created.length)} مورد ثبت‌شده از ویجت به لیست خرید اضافه شد.`);
        }
      } catch {
        // Keep normal app startup unaffected by malformed widget queue data.
      } finally {
        consuming = false;
      }
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') void consumePendingWidgetShopping();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    void consumePendingWidgetShopping();
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [spaceInfo?.spaceId, showToast]);

  const handleAddShoppingItems = (titles: string[], category: ShoppingCategory = 'grocery', note?: string) => {
    const created: ShoppingItem[] = [];
    for (const raw of titles) {
      const cleaned = raw.trim();
      if (!cleaned) continue;
      created.push({
        id: `sh-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        title: cleaned,
        note: note?.trim() || undefined,
        category,
        checked: false,
        createdAt: Date.now(),
      });
    }
    if (created.length === 0) return;
    setShoppingItems((prev) => [...created, ...prev]);
    if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
      created.forEach((it) => {
        pushShoppingToCloud(spaceInfo.spaceId, it).catch(() => {});
      });
    }
  };

  const handleToggleShoppingItem = (id: string) => {
    setShoppingItems((prev) => {
      const next = prev.map((it) => (it.id === id ? {...it, checked: !it.checked} : it));
      const target = next.find((it) => it.id === id);
      if (target && spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
        pushShoppingToCloud(spaceInfo.spaceId, target).catch(() => {});
      }
      return next;
    });
  };

  const handleDeleteShoppingItem = (id: string) => {
    setShoppingItems((prev) => prev.filter((it) => it.id !== id));
    if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
      deleteShoppingFromCloud(spaceInfo.spaceId, id).catch(() => {});
    }
  };

  const handleEditShoppingItem = (id: string, patch: {title:string; detail:string}) => {
    const current = shoppingItems.find((item) => item.id === id);
    if (!current) return;
    const updated = {...current, title:patch.title.trim() || current.title, note:patch.detail.trim() || undefined};
    setShoppingItems((prev) => prev.map((item) => item.id === id ? updated : item));
    if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) pushShoppingToCloud(spaceInfo.spaceId, updated).catch(() => {});
  };

  const handleClearCheckedShopping = () => {
    const removedIds = shoppingItems.filter((it) => it.checked).map((it) => it.id);
    setShoppingItems((prev) => prev.filter((it) => !it.checked));
    if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
      removedIds.forEach((id) => {
        deleteShoppingFromCloud(spaceInfo.spaceId, id).catch(() => {});
      });
    }
  };

  // Expense CRUD
  const handleAddExpense = (entry: Omit<ExpenseEntry, 'id' | 'createdAt' | 'dateKey'>) => {
    const created: ExpenseEntry = {
      ...entry,
      id: `exp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      dateKey: getTodayKey(),
      createdAt: Date.now(),
    };
    setExpenses((prev) => [created, ...prev]);
    if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
      pushExpenseToCloud(spaceInfo.spaceId, created).catch(() => {});
    }
  };

  const handleDeleteExpense = (id: string) => {
    setExpenses((prev) => prev.filter((e) => e.id !== id));
    if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
      deleteExpenseFromCloud(spaceInfo.spaceId, id).catch(() => {});
    }
  };

  const handleEditExpense = (id: string, patch: {title:string; detail:string; amount:number}) => {
    const current = expenses.find((item) => item.id === id);
    if (!current || !Number.isFinite(patch.amount) || patch.amount < 0) return;
    const updated = {...current, title:patch.title.trim() || current.title, amount:patch.amount};
    setExpenses((prev) => prev.map((item) => item.id === id ? updated : item));
    if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) pushExpenseToCloud(spaceInfo.spaceId, updated).catch(() => {});
  };

  // Bills CRUD
  const handleAddBill = (input: Omit<BillReminderItem, 'id' | 'createdAt' | 'paid'>, paid = false) => {
    const created: BillReminderItem = {
      ...input,
      id: `bill-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      paid,
      createdAt: Date.now(),
    };
    setBills((prev) => [created, ...prev]);
    if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
      pushBillToCloud(spaceInfo.spaceId, created).catch(() => {});
    }
  };

  const handleToggleBillPaid = (id: string, logAsExpense: boolean) => {
    const targetBill = bills.find((b) => b.id === id);
    if (!targetBill) return;
    const becomingPaid = !targetBill.paid;

    if (becomingPaid && logAsExpense && targetBill.amount > 0) {
      handleAddExpense({
        title: `پرداخت ${targetBill.title}`,
        amount: targetBill.amount,
        category: targetBill.kind === 'vehicle' ? 'transport' : 'bills',
        payer: deviceOwner === 'zari' ? 'zari' : 'man',
      });
    }

    if (becomingPaid && (targetBill.cycle === 'monthly' || targetBill.cycle === 'yearly')) {
      const nextDueDateKey = advanceDateKey(targetBill.dueDateKey, targetBill.cycle);
      const updatedBill: BillReminderItem = {
        ...targetBill,
        dueDateKey: nextDueDateKey,
        paid: false,
      };
      setBills((prev) => prev.map((b) => (b.id === id ? updatedBill : b)));
      if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
        pushBillToCloud(spaceInfo.spaceId, updatedBill).catch(() => {});
      }
      showToast(`«${targetBill.title}» پرداخت شد و سررسید بعدی (${nextDueDateKey}) تنظیم گردید.`);
      return;
    }

    const updatedBill: BillReminderItem = {...targetBill, paid: becomingPaid};
    setBills((prev) => prev.map((b) => (b.id === id ? updatedBill : b)));
    if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
      pushBillToCloud(spaceInfo.spaceId, updatedBill).catch(() => {});
    }
  };

  const handleDeleteBill = (id: string) => {
    setBills((prev) => prev.filter((b) => b.id !== id));
    if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
      deleteBillFromCloud(spaceInfo.spaceId, id).catch(() => {});
    }
  };

  const handleEditBill = (id: string, patch: {title:string; detail:string; amount:number}) => {
    const current = bills.find((item) => item.id === id);
    if (!current || !Number.isFinite(patch.amount) || patch.amount < 0) return;
    const updated = {...current, title:patch.title.trim() || current.title, note:patch.detail.trim() || undefined, amount:patch.amount};
    setBills((prev) => prev.map((item) => item.id === id ? updated : item));
    if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) pushBillToCloud(spaceInfo.spaceId, updated).catch(() => {});
  };

  // Medications CRUD
  const handleAddMed = (input: Omit<MedicationItem, 'id' | 'createdAt' | 'takenDates'>) => {
    const created: MedicationItem = {
      ...input,
      id: `med-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      takenDates: [],
      createdAt: Date.now(),
    };
    setMeds((prev) => [...prev, created]);
    if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
      pushMedicationToCloud(spaceInfo.spaceId, created).catch(() => {});
    }
  };

  const handleToggleMedTakenToday = (id: string) => {
    const todayKey = getTodayKey();
    setMeds((prev) => {
      const next = prev.map((m) => {
        if (m.id !== id) return m;
        const taken = m.takenDates.includes(todayKey);
        return {
          ...m,
          takenDates: taken ? m.takenDates.filter((d) => d !== todayKey) : [...m.takenDates, todayKey],
        };
      });
      const target = next.find((m) => m.id === id);
      if (target && spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
        pushMedicationToCloud(spaceInfo.spaceId, target).catch(() => {});
      }
      return next;
    });
  };

  const handleToggleMedEnabled = (id: string) => {
    setMeds((prev) => {
      const next = prev.map((m) => (m.id === id ? {...m, enabled: !m.enabled} : m));
      const target = next.find((m) => m.id === id);
      if (target && spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
        pushMedicationToCloud(spaceInfo.spaceId, target).catch(() => {});
      }
      return next;
    });
  };

  const handleDeleteMed = (id: string) => {
    setMeds((prev) => prev.filter((m) => m.id !== id));
    if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
      deleteMedicationFromCloud(spaceInfo.spaceId, id).catch(() => {});
    }
  };

  const handleEditMed = (id:string, patch:{title:string;detail:string}) => {
    const current = meds.find((item) => item.id === id);
    if (!current) return;
    const cleanDosage = patch.detail.trim().replace(/^(دارو|نوبت پزشک)\s*·?\s*/,'');
    const updated = {...current,name:patch.title.trim() || current.name,dosage:cleanDosage};
    setMeds((prev) => prev.map((item) => item.id === id ? updated : item));
    if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) pushMedicationToCloud(spaceInfo.spaceId,updated).catch(()=>{});
  };

  // Meal Planner Save
  const handleSaveMealDay = (entry: MealPlanEntry) => {
    setMeals((prev) => prev.map((m) => (m.id === entry.id ? entry : m)));
    if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
      pushMealPlanToCloud(spaceInfo.spaceId, entry).catch(() => {});
    }
  };

  // Vault Notes CRUD
  const handleAddVaultNote = (input: Omit<QuickVaultNote, 'id' | 'createdAt'>) => {
    const created: QuickVaultNote = {
      ...input,
      id: `vault-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: Date.now(),
    };
    setVaultNotes((prev) => [created, ...prev]);
    if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
      pushVaultNoteToCloud(spaceInfo.spaceId, created).catch(() => {});
    }
  };

  const handleDeleteVaultNote = (id: string) => {
    setVaultNotes((prev) => prev.filter((v) => v.id !== id));
    if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
      deleteVaultNoteFromCloud(spaceInfo.spaceId, id).catch(() => {});
    }
  };

  const handleEditVaultNote = (id: string, patch: {title:string; detail:string}) => {
    const current = vaultNotes.find((item) => item.id === id);
    if (!current) return;
    const updated = {...current, title:patch.title.trim() || current.title, value:patch.detail};
    setVaultNotes((prev) => prev.map((item) => item.id === id ? updated : item));
    if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) pushVaultNoteToCloud(spaceInfo.spaceId, updated).catch(() => {});
  };

  // Packing Checklist CRUD
  const handleAddPackingItem = (title: string, template: PackingTemplateId, owner: OwnerRole) => {
    const created: PackingItem = {
      id: `pack-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: title.trim(),
      template,
      owner,
      checked: false,
      createdAt: Date.now(),
    };
    setPackingItems((prev) => [created, ...prev]);
    if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
      pushPackingToCloud(spaceInfo.spaceId, created).catch(() => {});
    }
  };

  const handleAddPackingPreset = (template: PackingTemplateId) => {
    const preset = PACKING_TEMPLATES[template];
    if (!preset) return;
    const existingTitles = new Set(
      packingItems.filter((it) => it.template === template).map((it) => it.title.trim())
    );
    const created: PackingItem[] = [];
    for (const itemTitle of preset.items) {
      if (existingTitles.has(itemTitle.trim())) continue;
      created.push({
        id: `pack-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        title: itemTitle,
        template,
        owner: 'both',
        checked: false,
        createdAt: Date.now(),
      });
    }
    if (created.length === 0) {
      showToast('تمام موارد آماده این الگو قبلاً در فهرست وجود دارند.');
      return;
    }
    setPackingItems((prev) => [...created, ...prev]);
    if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
      created.forEach((item) => {
        pushPackingToCloud(spaceInfo.spaceId, item).catch(() => {});
      });
    }
    showToast(`${toPersianDigits(created.length)} مورد به چک‌لیست «${preset.label}» اضافه شد.`);
  };

  const handleTogglePackingItem = (id: string) => {
    setPackingItems((prev) => {
      const next = prev.map((it) => (it.id === id ? {...it, checked: !it.checked} : it));
      const target = next.find((it) => it.id === id);
      if (target && spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
        pushPackingToCloud(spaceInfo.spaceId, target).catch(() => {});
      }
      return next;
    });
  };

  const handleDeletePackingItem = (id: string) => {
    setPackingItems((prev) => prev.filter((it) => it.id !== id));
    if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
      deletePackingFromCloud(spaceInfo.spaceId, id).catch(() => {});
    }
  };

  const handleEditPackingItem = (id:string, title:string) => {
    const current = packingItems.find((item) => item.id === id);
    if (!current) return;
    const updated = {...current,title:title.trim() || current.title};
    setPackingItems((prev) => prev.map((item) => item.id === id ? updated : item));
    if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) pushPackingToCloud(spaceInfo.spaceId,updated).catch(()=>{});
  };

  const handleSendPackingToShopping = (titles: string[]) => {
    handleAddShoppingItems(titles, 'home', 'از چک‌لیست سفر');
    showToast(`${toPersianDigits(titles.length)} مورد باقیمانده سفر به لیست خرید ارسال شد.`);
  };

  // Special Events CRUD
  const handleAddSpecialEvent = (input: {
    title: string;
    kind: SpecialEventKind;
    jalaliMonth: number;
    jalaliDay: number;
    owner: OwnerRole;
    note?: string;
  }) => {
    const created: SpecialEventItem = {
      id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: input.title,
      kind: input.kind,
      jalaliMonth: input.jalaliMonth,
      jalaliDay: input.jalaliDay,
      owner: input.owner,
      note: input.note,
      createdAt: Date.now(),
    };
    setSpecialEvents((prev) => [created, ...prev]);
    if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
      pushSpecialEventToCloud(spaceInfo.spaceId, created).catch(() => {});
    }
  };

  const handleDeleteSpecialEvent = (id: string) => {
    setSpecialEvents((prev) => prev.filter((ev) => ev.id !== id));
    if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
      deleteSpecialEventFromCloud(spaceInfo.spaceId, id).catch(() => {});
    }
  };

  const handleEditSpecialEvent = (id:string, patch:{title:string;detail:string}) => {
    const current = specialEvents.find((item) => item.id === id);
    if (!current) return;
    const kindLabel = current.kind === 'birthday' ? 'تولد' : current.kind === 'anniversary' ? 'سالگرد ازدواج' : current.kind === 'death_anniversary' ? 'سالگرد فوت' : current.kind === 'monthiversary' ? 'ماه‌گرد' : 'مناسبت دیگر';
    const nextNote = patch.detail.trim() === kindLabel ? current.note : (patch.detail.trim() || undefined);
    const updated = {...current,title:patch.title.trim() || current.title,note:nextNote};
    setSpecialEvents((prev) => prev.map((item) => item.id === id ? updated : item));
    if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) pushSpecialEventToCloud(spaceInfo.spaceId,updated).catch(()=>{});
  };

  const handleCreateWishMessage = (ev: SpecialEventItem) => {
    const occasion: 'birthday' | 'anniversary' | 'custom' =
      ev.kind === 'birthday' ? 'birthday' : ev.kind === 'anniversary' ? 'anniversary' : 'custom';
    setNightMessagePrefill({
      occasion,
      recipient: ev.title,
      details: ev.note || '',
      nonce: Date.now(),
    });
    setActiveTab('night');
  };

  // Home Maintenance Chores CRUD
  const handleAddChore = (input: {title: string; area: string; intervalDays: number; owner: OwnerRole}) => {
    const today = getTodayKey();
    const created: HomeChoreItem = {
      id: `chore-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: input.title,
      area: input.area,
      intervalDays: input.intervalDays,
      lastDoneDateKey: '',
      nextDueDateKey: today,
      owner: input.owner,
      createdAt: Date.now(),
    };
    setHomeChores((prev) => [created, ...prev]);
    if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
      pushHomeChoreToCloud(spaceInfo.spaceId, created).catch(() => {});
    }
  };

  const handleMarkChoreDoneToday = (id: string) => {
    const today = getTodayKey();
    setHomeChores((prev) => {
      const next = prev.map((ch) =>
        ch.id === id
          ? {
              ...ch,
              lastDoneDateKey: today,
              nextDueDateKey: addDaysKey(today, Math.max(1, ch.intervalDays)),
            }
          : ch
      );
      const target = next.find((ch) => ch.id === id);
      if (target && spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
        pushHomeChoreToCloud(spaceInfo.spaceId, target).catch(() => {});
      }
      return next;
    });
    showToast('انجام شد و موعد بعدی به‌صورت خودکار تنظیم گردید.');
  };

  const handleDeleteChore = (id: string) => {
    setHomeChores((prev) => prev.filter((ch) => ch.id !== id));
    if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) {
      deleteHomeChoreFromCloud(spaceInfo.spaceId, id).catch(() => {});
    }
  };

  const handleEditChore = (id:string, patch:{title:string;detail:string}) => {
    const current = homeChores.find((item) => item.id === id);
    if (!current) return;
    const updated = {...current,title:patch.title.trim() || current.title,area:patch.detail.trim() || current.area};
    setHomeChores((prev) => prev.map((item) => item.id === id ? updated : item));
    if (spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId)) pushHomeChoreToCloud(spaceInfo.spaceId,updated).catch(()=>{});
  };

  // Daily English & Personality Exercises handlers
  const handleToggleEnglishLearned = (id: string) => {
    setLearnedEnglishIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleSpeakDailyEnglish = useCallback(() => {
    const phrases = getTodayEnglishPhrases(5);
    const spoken = `مرور پنج عبارت انگلیسی امروز: ${phrases
      .map((p, idx) => `شماره ${toPersianDigits(idx + 1)}: ${p.english}. به فارسی یعنی: ${p.persian}`)
      .join('؛ ')}.`;
    void handleSpeakText(spoken, '۵ عبارت انگلیسی امروز', 'custom');
  }, [handleSpeakText]);

  const handleToggleExerciseDone = (exerciseId: string) => {
    const tk = getTodayKey();
    setCompletedExercisesState((prev) => {
      const baseIds = prev.dateKey === tk ? prev.ids : [];
      const nextIds = baseIds.includes(exerciseId)
        ? baseIds.filter((x) => x !== exerciseId)
        : [...baseIds, exerciseId];
      return {dateKey: tk, ids: nextIds};
    });
  };

  const completedExercisesToday =
    completedExercisesState.dateKey === getTodayKey() ? completedExercisesState.ids : [];

  const todayExpenseTotal = useMemo(() => {
    const tk = getTodayKey();
    return expenses.filter((e) => e.dateKey === tk).reduce((s, e) => s + e.amount, 0);
  }, [expenses]);

  const monthExpenseTotal = useMemo(() => {
    const mp = getTodayKey().slice(0, 7);
    return expenses.filter((e) => e.dateKey.startsWith(mp)).reduce((s, e) => s + e.amount, 0);
  }, [expenses]);

  const handleBuildDailyBriefing = useCallback(
    async (mode: 'morning' | 'evening') => {
      const weatherSummary = isOnline && mode === 'morning' && settings.weatherCity.trim() ? await fetchQuickWeatherBrief(settings.weatherCity) : '';
      return buildDailyBriefingText({
        mode,
        selfName: getSelfName(settings, deviceOwner),
        partnerName: getPartnerNameForDevice(settings, deviceOwner),
        goals,
        shoppingItems,
        bills,
        meds,
        meals,
        specialEvents,
        homeChores,
        todayExpenseTotal,
        monthExpenseTotal,
        monthlyBudget,
        weatherSummary,
      });
    },
    [
      bills,
      deviceOwner,
      goals,
      homeChores,
      isOnline,
      meals,
      meds,
      monthExpenseTotal,
      monthlyBudget,
      settings,
      shoppingItems,
      specialEvents,
      todayExpenseTotal,
    ]
  );

  const handleAskRecipe = (dishName: string) => {
    setActiveTab('assistant');
    setPendingAssistantQuery({
      text: `طرز تهیه و مواد لازم ${dishName} رو خلاصه بگو`,
      nonce: Date.now(),
    });
  };

  const handleImportBundle = (payload: {
    goals?: GoalItem[];
    habits?: HabitItem[];
    gratitudes?: GratitudeEntry[];
    callers?: CallerContact[];
    schedules?: ScheduledAnnouncement[];
    shoppingItems?: ShoppingItem[];
    expenses?: ExpenseEntry[];
    bills?: BillReminderItem[];
    meds?: MedicationItem[];
    meals?: MealPlanEntry[];
    vaultNotes?: QuickVaultNote[];
    packingItems?: PackingItem[];
    specialEvents?: SpecialEventItem[];
    homeChores?: HomeChoreItem[];
  }) => {
    if (Array.isArray(payload.goals)) {
      setGoals((prev) => {
        const ids = new Set(prev.map((x) => x.id));
        return [...payload.goals!.filter((x) => !ids.has(x.id)), ...prev];
      });
    }
    if (Array.isArray(payload.habits)) {
      setHabits((prev) => {
        const ids = new Set(prev.map((x) => x.id));
        return [...prev, ...payload.habits!.filter((x) => !ids.has(x.id))];
      });
    }
    if (Array.isArray(payload.gratitudes)) {
      setGratitudes((prev) => {
        const ids = new Set(prev.map((x) => x.id));
        return [...payload.gratitudes!.filter((x) => !ids.has(x.id)), ...prev];
      });
    }
    if (Array.isArray(payload.callers)) {
      setCallers((prev) => {
        const ids = new Set(prev.map((x) => x.id));
        return [...prev, ...payload.callers!.filter((x) => !ids.has(x.id))];
      });
    }
    if (Array.isArray(payload.schedules)) {
      setSchedules((prev) => {
        const ids = new Set(prev.map((x) => x.id));
        return [...prev, ...payload.schedules!.filter((x) => !ids.has(x.id))];
      });
    }
    if (Array.isArray(payload.shoppingItems)) {
      setShoppingItems((prev) => {
        const ids = new Set(prev.map((x) => x.id));
        return [...payload.shoppingItems!.filter((x) => !ids.has(x.id)), ...prev];
      });
    }
    if (Array.isArray(payload.expenses)) {
      setExpenses((prev) => {
        const ids = new Set(prev.map((x) => x.id));
        return [...payload.expenses!.filter((x) => !ids.has(x.id)), ...prev];
      });
    }
    if (Array.isArray(payload.bills)) {
      setBills((prev) => {
        const ids = new Set(prev.map((x) => x.id));
        return [...payload.bills!.filter((x) => !ids.has(x.id)), ...prev];
      });
    }
    if (Array.isArray(payload.meds)) {
      setMeds((prev) => {
        const ids = new Set(prev.map((x) => x.id));
        return [...prev, ...payload.meds!.filter((x) => !ids.has(x.id))];
      });
    }
    if (Array.isArray(payload.meals)) {
      setMeals((prev) =>
        prev.map((m) => {
          const incoming = payload.meals!.find((im) => im.id === m.id);
          return incoming && (incoming.lunch || incoming.dinner || incoming.ingredients) ? incoming : m;
        })
      );
    }
    if (Array.isArray(payload.vaultNotes)) {
      setVaultNotes((prev) => {
        const ids = new Set(prev.map((x) => x.id));
        return [...payload.vaultNotes!.filter((x) => !ids.has(x.id)), ...prev];
      });
    }
    if (Array.isArray(payload.packingItems)) {
      setPackingItems((prev) => {
        const ids = new Set(prev.map((x) => x.id));
        return [...payload.packingItems!.filter((x) => !ids.has(x.id)), ...prev];
      });
    }
    if (Array.isArray(payload.specialEvents)) {
      setSpecialEvents((prev) => {
        const ids = new Set(prev.map((x) => x.id));
        return [...payload.specialEvents!.filter((x) => !ids.has(x.id)), ...prev];
      });
    }
    if (Array.isArray(payload.homeChores)) {
      setHomeChores((prev) => {
        const ids = new Set(prev.map((x) => x.id));
        return [...payload.homeChores!.filter((x) => !ids.has(x.id)), ...prev];
      });
    }
  };

  const quickPlayMorning = () => {
    const raw = `${morningMessage.title}. ${morningMessage.message} ${morningMessage.affirmation}`;
    const fullText = adaptTextForDevice(raw, settings, deviceOwner);
    handleSpeakText(fullText, adaptTextForDevice(morningMessage.title, settings, deviceOwner), 'morning');
  };

  return (
    <div className={`app-shell min-h-screen flex flex-col text-slate-900 dark:text-slate-100 ${activeTab === 'assistant' ? 'rf-shell-assistant' : ''}`}>
      {/* Persistent Root Media Audio Elements (isolated, mounted across all tabs) */}
      <audio ref={mediaPlayer.musicAudioRef} preload="none" {...mediaPlayer.audioEventHandlers.music} />
      <audio ref={mediaPlayer.radioAudioRef} preload="none" {...mediaPlayer.audioEventHandlers.radio} />

      <TopBar
        activeTab={activeTab}
        deviceOwner={deviceOwner}
        selfName={selfName}
        assistantName={settings.assistantName?.trim() || 'رفیقو'}
        theme={settings.theme}
        masterSpeakerEnabled={localVoiceControls.masterSpeakerEnabled}
        onSelectTheme={(theme) => {
          handleUpdateSettings({theme});
          showToast(`تم ${rfThemeLabel(theme)} فعال شد.`);
        }}
        onToggleMasterSpeaker={handleToggleMasterSpeaker}
        onRefreshApp={handleRefreshApp}
        onSelectTab={handleSelectTab}
        onQuickPlayMorning={quickPlayMorning}
        onOpenDriveMode={() => setDriveModeOpen(true)}
        onOpenOnboarding={() => setOnboardingOpen(true)}
        onSecretLogoTap={handleSecretLogoTap}
        defaultVoice={settings.defaultVoice}
        onSelectVoice={(voice) => { handleUpdateSettings({defaultVoice: voice}); showToast('صدای دستیار عوض شد.'); }}
        preferOfflineSpeech={preferOfflineSpeech}
        onChangePreferOfflineSpeech={handleChangePreferOfflineSpeech}
        preferredOfflineEngine={preferredOfflineEngine}
        onChangePreferredOfflineEngine={handleChangePreferredOfflineEngine}
        onRenameAssistant={(name) => handleUpdateSettings({assistantName: name})}
        assistantPersona={settings.assistantPersona || 'warm'}
        assistantFace={settings.assistantFace || 'mint'}
        onChangeAssistantPersona={(assistantPersona) => handleUpdateSettings({assistantPersona})}
        onChangeAssistantFace={(assistantFace) => handleUpdateSettings({assistantFace})}
      />

      <main className={`rf-shell-main relative flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 ${activeTab === 'assistant' ? 'rf-main-assistant' : ''}`}>
        {incomingPartnerAlert && (
          <div className="mb-6 rounded-2xl border-2 border-amber-400 bg-emerald-950 text-white p-4 sm:p-5 shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1.5 min-w-0">
              <div className="flex items-center gap-2 text-amber-300 font-extrabold text-sm sm:text-base">
                <BellRing className="w-5 h-5 shrink-0" />
                <span>{incomingPartnerAlert.alert.title}</span>
              </div>
              <p className="text-xs sm:text-sm text-emerald-50 leading-7">
                {incomingPartnerAlert.alert.spokenText}
              </p>
              {incomingPartnerAlert.needsTapToPlayAudio && (
                <p className="text-[11px] text-amber-200">
                  مرورگر گوشی برای امنیت، پخش خودکار صدا را نگه داشته؛ با لمس «پخش صدا و ویبره» لیست را بشنوید.
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={async () => {
                  await unlockPartnerAlertAudio();
                  await unlockAudioPlayback();
                  const activeAlert = incomingPartnerAlert.alert;
                  await executePartnerAlertEffects({
                    mode: activeAlert.mode === 'vibrate' ? 'vibrate' : 'both',
                    title: activeAlert.title,
                    spokenText: activeAlert.spokenText,
                    voiceName: settings.defaultVoice,
                    speechRate: settings.speechRate,
                    skipNotification: true,
                  });
                  setIncomingPartnerAlert((prev) =>
                    prev ? {...prev, needsTapToPlayAudio: false} : null
                  );
                }}
                className="min-h-[44px] px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs sm:text-sm font-bold flex items-center gap-2 cursor-pointer"
              >
                <Volume2 className="w-4 h-4 shrink-0" />
                <span>پخش صدا و ویبره</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  handleStopSpeech();
                  setIncomingPartnerAlert(null);
                }}
                className="min-h-[44px] px-4 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs sm:text-sm font-semibold cursor-pointer"
              >
                متوجه شدم
              </button>
            </div>
          </div>
        )}

        {activeTab === 'family' && <FamilyLifeSuite />}

        {activeTab === 'today' && (
          <TodayView
            goals={goals}
            habits={habits}
            shoppingItems={shoppingItems}
            expenses={expenses}
            monthlyBudget={monthlyBudget}
            bills={bills}
            schedules={schedules}
            notifPermission={notifPermission}
            keepAliveActive={keepAliveActive}
            backgroundKeepAlive={settings.backgroundKeepAlive}
            autoOpenMorning={settings.autoOpenMorning}
            defaultVoiceForReminder={settings.defaultVoice}
            meds={meds}
            meals={meals}
            vaultNotes={vaultNotes}
            packingItems={packingItems}
            specialEvents={specialEvents}
            homeChores={homeChores}
            learnedEnglishIds={learnedEnglishIds}
            personalityFocus={personalityFocus}
            completedExercisesToday={completedExercisesToday}
            activeSubSection={todaySubSection}
            onChangeSubSection={setTodaySubSection}
            morningMessage={morningMessage}
            isOnline={isOnline}
            isSpeaking={isSpeaking}
            speechSourceLabel={speechSourceLabel}
            myName={settings.myName}
            partnerName={settings.partnerName}
            deviceOwner={deviceOwner}
            defaultVoice={settings.defaultVoice}
            weatherCity={settings.weatherCity}
            weatherRefreshMinutes={settings.weatherRefreshMinutes ?? 30}
            onChangeDefaultVoice={(voice) => handleUpdateSettings({defaultVoice: voice})}
            onAddGoal={handleAddGoal}
            onToggleGoal={handleToggleGoal}
            onDeleteGoal={handleDeleteGoal}
            onEditGoal={handleEditGoal}
            onCarryOverPastGoals={handleCarryOverPastGoals}
            onToggleHabitDate={handleToggleHabitDate}
            onAddHabit={handleAddHabit}
            onDeleteHabit={handleDeleteHabit}
            onAddShoppingItem={handleAddShoppingItem}
            onAddShoppingItems={handleAddShoppingItems}
            onToggleShoppingItem={handleToggleShoppingItem}
            onDeleteShoppingItem={handleDeleteShoppingItem}
            onEditShoppingItem={handleEditShoppingItem}
            onClearCheckedShopping={handleClearCheckedShopping}
            isSpacePaired={Boolean(spaceInfo && isCloudSpaceHydrated(spaceInfo.spaceId))}
            autoAlertShoppingOnAdd={autoAlertShoppingOnAdd}
            onToggleAutoAlertShoppingOnAdd={setAutoAlertShoppingOnAdd}
            onSendShoppingAlert={handleSendShoppingAlert}
            onTestLocalShoppingAlert={handleTestLocalShoppingAlert}
            onUpdateBudget={setMonthlyBudget}
            onAddExpense={handleAddExpense}
            onDeleteExpense={handleDeleteExpense}
            onEditExpense={handleEditExpense}
            onAddBill={handleAddBill}
            onToggleBillPaid={handleToggleBillPaid}
            onDeleteBill={handleDeleteBill}
            onEditBill={handleEditBill}
            onUpdateSettings={handleUpdateSettings}
            onRequestNotificationPermission={requestNotificationPermission}
            onToggleKeepAlive={handleToggleKeepAlive}
            onAddSchedule={handleAddSchedule}
            onToggleSchedule={handleToggleSchedule}
            onToggleScheduleDone={handleToggleScheduleDone}
            onUpdateSchedule={handleUpdateSchedule}
            onDeleteSchedule={handleDeleteSchedule}
            onTestSchedule={(item) => handleTriggerSchedule(item, true)}
            onDownloadScheduleAlarm={handleDownloadScheduleAlarm}
            onAddMed={handleAddMed}
            onToggleMedTakenToday={handleToggleMedTakenToday}
            onToggleMedEnabled={handleToggleMedEnabled}
            onDeleteMed={handleDeleteMed}
            onEditMed={handleEditMed}
            onSaveMealDay={handleSaveMealDay}
            onAddVaultNote={handleAddVaultNote}
            onDeleteVaultNote={handleDeleteVaultNote}
            onEditVaultNote={handleEditVaultNote}
            onAddPackingItem={handleAddPackingItem}
            onAddPackingPreset={handleAddPackingPreset}
            onTogglePackingItem={handleTogglePackingItem}
            onDeletePackingItem={handleDeletePackingItem}
            onEditPackingItem={handleEditPackingItem}
            onSendPackingToShopping={handleSendPackingToShopping}
            onAddSpecialEvent={handleAddSpecialEvent}
            onDeleteSpecialEvent={handleDeleteSpecialEvent}
            onEditSpecialEvent={handleEditSpecialEvent}
            onCreateWishMessage={handleCreateWishMessage}
            onAddChore={handleAddChore}
            onMarkChoreDoneToday={handleMarkChoreDoneToday}
            onDeleteChore={handleDeleteChore}
            onEditChore={handleEditChore}
            onToggleEnglishLearned={handleToggleEnglishLearned}
            onSpeakDailyEnglish={handleSpeakDailyEnglish}
            onChangePersonalityFocus={setPersonalityFocus}
            onToggleExerciseDone={handleToggleExerciseDone}
            onAskRecipe={handleAskRecipe}
            onOpenDriveMode={() => setDriveModeOpen(true)}
            onCycleOfflineMessage={handleCycleOfflineMessage}
            onGenerateAiMessage={handleGenerateAiMessage}
            isGeneratingAi={isGeneratingAi}
            onSpeakText={handleSpeakText}
            onStopSpeech={handleStopSpeech}
            onStatusToast={showToast}
          />
        )}

        {activeTab === 'today' && featuredSponsorAd && (
          <a
            href={featuredSponsorAd.linkUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => { void recordSponsorAdClick(featuredSponsorAd.id); }}
            className="mx-auto mt-4 block overflow-hidden rounded-2xl border border-amber-400/30 bg-[#11100d] text-white shadow-lg transition-transform hover:scale-[1.005]"
            style={{width: `${featuredSponsorAd.bannerWidth ?? sponsorPlacements.bannerWidth}%`}}
          >
            {featuredSponsorAd.imageUrl && (
              <img src={featuredSponsorAd.imageUrl} alt={featuredSponsorAd.title} loading="lazy" className="block w-full object-cover" style={{height: `${featuredSponsorAd.bannerHeight ?? sponsorPlacements.bannerHeight}px`}} />
            )}
            <div className="flex items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <div className="mb-1 text-[10px] font-bold text-amber-200">تبلیغ · حامی رفیقو</div>
                <div className="truncate text-sm font-extrabold">{featuredSponsorAd.title}</div>
                <p className="mt-1 line-clamp-2 text-xs leading-6 text-zinc-300">{featuredSponsorAd.description}</p>
              </div>
              <span className="shrink-0 rounded-xl bg-amber-300 px-3 py-2 text-[11px] font-black text-[#211606]">مشاهده</span>
            </div>
          </a>
        )}

        {activeTab === 'assistant' && (
          <AssistantView
            settings={settings}
            deviceOwner={deviceOwner}
            isOnline={isOnline}
            isSpeaking={isSpeaking}
            callers={callers}
            syncedContacts={syncedContacts}
            morningMessage={morningMessage}
            nativeCaps={nativeCaps}
            autoSpeakReplies={
              localVoiceControls.masterSpeakerEnabled && localVoiceControls.autoAssistantSpeak
            }
            preferOfflineSpeech={preferOfflineSpeech}
            preferredOfflineEngine={preferredOfflineEngine}
            onChangePreferOfflineSpeech={handleChangePreferOfflineSpeech}
            onChangePreferredOfflineEngine={handleChangePreferredOfflineEngine}
            onUpdateSettings={handleUpdateSettings}
            onSpeakText={handleSpeakText}
            onStopSpeech={handleStopSpeech}
            onOpenTab={setActiveTab}
            onOpenTodaySection={(section) => {
              setTodaySubSection(section);
              setActiveTab('today');
            }}
            onTriggerMedia={(tab, query) =>
              setAssistantMediaTrigger({tab, query, nonce: Date.now()})
            }
            onAddGoalTitle={(title) =>
              handleAddGoal({
                title,
                owner: deviceOwner === 'zari' ? 'zari' : 'man',
                scope: 'home',
                category: 'purpose',
                timeBlock:
                  getDayPart() === 'morning'
                    ? 'morning'
                    : getDayPart() === 'midday'
                      ? 'afternoon'
                      : 'evening',
                priority: 'normal',
              })
            }
            onAddReminder={(reminder) => handleAddSchedule({
              title: reminder.title,
              topic: 'custom',
              time: reminder.time,
              enabled: true,
              voiceName: settings.defaultVoice,
              days: 'daily',
              dateKey: reminder.dateKey,
              customText: `${settings.myName || 'رفیق'} جان، یادآوری: ${reminder.title}`,
            })}
            onAddShoppingItems={handleAddShoppingItems}
            onAddSpecialEvent={(input) => handleAddSpecialEvent({...input, owner: input.owner})}
            onAddBillEntry={(input) => handleAddBill({title:input.title,amount:input.amount,kind:input.kind,dueDateKey:getTodayKey(),cycle:'once'},input.paid===true)}
            onAddMedication={(input) => handleAddMed({name:input.name,dosage:input.dosage,time:input.time,owner:deviceOwner==='zari'?'zari':'man',kind:input.kind,voiceRemind:true,enabled:true})}
            onAddVaultNote={(input) => handleAddVaultNote({title:input.title,value:input.value,category:input.category,owner:deviceOwner==='zari'?'zari':'man'})}
            onAddPackingItem={(title,template) => handleAddPackingItem(title,template,deviceOwner==='zari'?'zari':'man')}
            onAddHomeChore={(input) => handleAddChore({...input,owner:deviceOwner==='zari'?'zari':'man'})}
            onSaveMealPlan={(input) => {
              const labels:Record<string,string>={sat:'شنبه',sun:'یکشنبه',mon:'دوشنبه',tue:'سه‌شنبه',wed:'چهارشنبه',thu:'پنجشنبه',fri:'جمعه'};
              const current=meals.find(m=>m.id===input.day);
              handleSaveMealDay({...current,id:input.day,dayLabel:labels[input.day],lunch:input.type==='lunch'?input.text:(current?.lunch||''),dinner:input.type==='dinner'?input.text:(current?.dinner||''),ingredients:input.type==='ingredients'?input.text:(current?.ingredients||'')});
            }}
            onAddExpenseEntry={(title, amount, category: ExpenseCategory) =>
              handleAddExpense({
                title,
                amount,
                category,
                payer: deviceOwner === 'zari' ? 'zari' : 'man',
              })
            }
            onBuildDailyBriefing={handleBuildDailyBriefing}
            onSpeakDailyEnglish={handleSpeakDailyEnglish}
            onOpenDriveMode={() => setDriveModeOpen(true)}
            onOpenUpdateCenter={(autoStart) => {
              setUpdateCenterRequest({nonce: Date.now(), autoStart});
              setActiveTab('sync');
            }}
            pendingAssistantQuery={pendingAssistantQuery}
            onConsumeCoinsForAi={consumeCoinsForFeature}
            onStatusToast={showToast}
          />
        )}

        {activeTab === 'gratitude' && (
          <GratitudeView
            entries={gratitudes}
            myName={settings.myName}
            partnerName={settings.partnerName}
            deviceOwner={deviceOwner}
            isSpeaking={isSpeaking}
            onAddEntry={handleAddGratitude}
            onDeleteEntry={handleDeleteGratitude}
            onSpeakText={handleSpeakText}
            onStopSpeech={handleStopSpeech}
          />
        )}

        {activeTab === 'night' && (
          <NightAndMessagesView
            settings={settings}
            deviceOwner={deviceOwner}
            isOnline={isOnline}
            isSpeaking={isSpeaking}
            nightMoviesResult={nightMoviesResult}
            nightMusicResult={nightMusicResult}
            mediaPlayer={mediaPlayer}
            onSaveNightResult={(res) => {
              if (res.mode === 'music') setNightMusicResult(res);
              else setNightMoviesResult(res);
            }}
            onUpdateSettings={handleUpdateSettings}
            onSpeakText={handleSpeakText}
            onStopSpeech={handleStopSpeech}
            onConsumeCoinsForAi={consumeCoinsForFeature}
            onStatusToast={showToast}
            assistantMediaTrigger={assistantMediaTrigger}
            messagePrefill={nightMessagePrefill}
          />
        )}

        {activeTab === 'voice' && (
          <VoiceLibraryView
            clips={audioClips}
            isOnline={isOnline}
            isSpeaking={isSpeaking}
            defaultVoice={settings.defaultVoice}
            speechRate={settings.speechRate}
            preferOfflineSpeech={preferOfflineSpeech}
            preferredOfflineEngine={preferredOfflineEngine}
            onChangePreferOfflineSpeech={handleChangePreferOfflineSpeech}
            onChangePreferredOfflineEngine={handleChangePreferredOfflineEngine}
            onPocketConfigChanged={() => setPocketPrecacheNonce((n) => n + 1)}
            onRefreshClips={refreshClips}
            onStopSpeech={handleStopSpeech}
            onUpdateRate={(rate) => handleUpdateSettings({speechRate: rate})}
            onConsumeCoinsForAi={consumeCoinsForFeature}
            onStatusToast={showToast}
          />
        )}

        {activeTab === 'caller' && (
          <CallerAnnouncerView
            callers={callers}
            syncedContacts={syncedContacts}
            isOnline={isOnline}
            defaultVoice={settings.defaultVoice}
            speechRate={settings.speechRate}
            announceCalls={settings.announceCalls}
            announceSms={settings.announceSms}
            settings={settings}
            deviceOwner={deviceOwner}
            onUpdateSettings={handleUpdateSettings}
            onAddCaller={handleAddCaller}
            onDeleteCaller={handleDeleteCaller}
            onSaveSyncedContacts={setSyncedContacts}
            onRefreshClips={refreshClips}
            onConsumeCoinsForAi={consumeCoinsForFeature}
            onStatusToast={showToast}
          />
        )}

        {activeTab === 'sync' && (
          <>
          {/* ظاهر و سلام ورود — انتخاب تم با پیش‌نمایش + کلید سلام خودکار */}
          <section className="luxury-card mb-4 p-5 sm:p-6" aria-label="ظاهر و سلام ورود">
            <h2 className="text-base font-extrabold">ظاهر برنامه</h2>
            <p className="mt-1 text-xs leading-6 text-slate-500 dark:text-slate-400">
              تم دلخواه را انتخاب کنید؛ همان لحظه در همه بخش‌های برنامه اعمال و روی همین گوشی ذخیره می‌شود.
            </p>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5" role="group" aria-label="انتخاب تم">
              {RF_THEME_OPTIONS.map((t) => {
                const selected = settings.theme === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      handleUpdateSettings({theme: t.id});
                      showToast(`تم ${t.label} فعال شد.`);
                    }}
                    className={`group overflow-hidden rounded-2xl border text-right transition hover:-translate-y-0.5 ${
                      selected
                        ? 'border-amber-400 ring-2 ring-amber-400/60 shadow-[0_14px_34px_-16px_rgba(255,122,89,0.65)]'
                        : 'border-[var(--luxury-border)] hover:border-amber-400/50'
                    }`}
                  >
                    <span
                      className="relative block h-16 w-full"
                      style={{background: `radial-gradient(ellipse at 18% 0%, ${t.swatch[1]}55, transparent 60%), radial-gradient(ellipse at 88% 100%, ${t.swatch[2]}4d, transparent 55%), ${t.swatch[0]}`}}
                      aria-hidden="true"
                    >
                      <span className="absolute right-3 top-3 block h-2 w-10 rounded-full" style={{background: t.swatch[1]}} />
                      <span className="absolute right-3 top-6 block h-1.5 w-14 rounded-full opacity-70" style={{background: t.isDark ? '#ffffff' : '#334155'}} />
                      <span className="absolute bottom-3 right-3 flex items-end gap-1">
                        {[7, 12, 9, 15, 8].map((h, i) => (
                          <i key={i} className="block w-1 rounded-full" style={{height: h, background: `linear-gradient(to top, ${t.swatch[1]}, ${t.swatch[2]})`}} />
                        ))}
                      </span>
                      <span className="absolute bottom-3 left-3 block h-5 w-5 rounded-full border" style={{background: `linear-gradient(135deg, ${t.swatch[2]}, ${t.swatch[1]})`, borderColor: `${t.swatch[2]}99`}} />
                      {selected && (
                        <span className="absolute left-2 top-2 rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-black text-slate-950">فعال</span>
                      )}
                    </span>
                    <span className="block bg-[var(--luxury-surface)] px-3 py-2.5">
                      <span className="block text-[13px] font-extrabold leading-5">{t.label}</span>
                      <span className="block text-[11px] leading-5 text-slate-500 dark:text-slate-400">{t.hint}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="mt-5 flex items-center justify-between gap-4 rounded-2xl border border-[var(--luxury-border)] bg-[var(--luxury-subtle)] px-4 py-3.5">
              <div className="min-w-0">
                <div className="text-sm font-extrabold">سلام خودکار هنگام ورود</div>
                <p className="mt-0.5 text-xs leading-6 text-slate-500 dark:text-slate-400">
                  {settings.autoGreetingEnabled
                    ? 'روشن است؛ رفیقو هنگام باز شدن برنامه با صدا سلام می‌کند.'
                    : 'خاموش است؛ هنگام ورود هیچ سلام خودکاری گفته نمی‌شود.'}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.autoGreetingEnabled}
                aria-label="سلام خودکار هنگام ورود"
                onClick={() => {
                  const next = !settings.autoGreetingEnabled;
                  handleUpdateSettings({autoGreetingEnabled: next});
                  showToast(next ? 'سلام خودکار هنگام ورود روشن شد.' : 'سلام خودکار هنگام ورود خاموش شد.');
                }}
                className={`relative h-9 w-[4.75rem] shrink-0 rounded-full border transition-colors ${
                  settings.autoGreetingEnabled
                    ? 'border-amber-300/70 bg-gradient-to-l from-emerald-600 to-emerald-500'
                    : 'border-slate-300 bg-slate-300 dark:border-white/15 dark:bg-white/10'
                }`}
              >
                <span
                  className={`absolute top-1/2 flex h-7 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white text-[10px] font-black shadow transition-all ${
                    settings.autoGreetingEnabled ? 'right-1 text-emerald-700' : 'right-[2.1rem] text-slate-500'
                  }`}
                >
                  {settings.autoGreetingEnabled ? 'روشن' : 'خاموش'}
                </span>
              </button>
            </div>
          </section>
          <SyncSettingsView
            settings={settings}
            deviceOwner={deviceOwner}
            onChangeDeviceOwner={handleChangeDeviceOwner}
            localVoiceControls={localVoiceControls}
            onUpdateLocalVoiceControls={handleUpdateLocalVoiceControls}
            onRefreshApp={handleRefreshApp}
            onOpenGuide={() => setOnboardingOpen(true)}
            goals={goals}
            habits={habits}
            gratitudes={gratitudes}
            callers={callers}
            schedules={schedules}
            shoppingItems={shoppingItems}
            expenses={expenses}
            bills={bills}
            meds={meds}
            meals={meals}
            vaultNotes={vaultNotes}
            packingItems={packingItems}
            specialEvents={specialEvents}
            homeChores={homeChores}
            notifPermission={notifPermission}
            keepAliveActive={keepAliveActive}
            isOnline={isOnline}
            cachedClipsCount={audioClips.length}
            deviceUid={deviceUid}
            cloudBusy={cloudBusy}
            cloudAuthError={cloudAuthError}
            spaceInfo={spaceInfo}
            nativeCaps={nativeCaps}
            onUpdateSettings={handleUpdateSettings}
            onImportBundle={handleImportBundle}
            onRequestNotificationPermission={requestNotificationPermission}
            onToggleKeepAlive={handleToggleKeepAlive}
            onAddSchedule={handleAddSchedule}
            onToggleSchedule={handleToggleSchedule}
            onUpdateSchedule={handleUpdateSchedule}
            onDeleteSchedule={handleDeleteSchedule}
            onTestSchedule={(item) => handleTriggerSchedule(item, true)}
            onDownloadScheduleAlarm={handleDownloadScheduleAlarm}
            onJoinSpaceByCode={handleJoinSpaceByCode}
            onRetryCloudAuth={handleRetryCloudAuth}
            onRequestNativePermissions={handleRequestNativePermissions}
            onOpenAppInfoSettings={handleOpenAppInfoSettings}
            onOpenXiaomiOtherPermissions={handleOpenXiaomiOtherPermissions}
            onStatusToast={showToast}
          />
          <div className="mt-4">
            <UpdateCenter requestNonce={updateCenterRequest.nonce} autoStart={updateCenterRequest.autoStart} />
          </div>
          </>
        )}

        {(activeTab === 'tariffs' || activeTab === 'admin') && (
          <SponsorTariffView
            adminUnlocked={adminUnlocked}
            onUnlockAdmin={() => setAdminUnlocked(true)}
            onHideAdmin={() => {
              setAdminUnlocked(false);
              showToast('پنل مدیریت دوباره مخفی شد.');
            }}
            onStatusToast={showToast}
          />
        )}
      </main>

      <SponsorRewardModal
        open={rewardModalOpen}
        ad={rewardAd}
        reasonLabel="برای دریافت سکه هدیه، تبلیغ را کامل ببینید."
        currentCoins={rewardWallet.coins}
        adQuota={rewardWallet.adQuota}
        claimedSocialMissions={rewardWallet.claimedSocialMissions || []}
        onClose={() => setRewardModalOpen(false)}
        onOpenTariffs={() => {
          setRewardModalOpen(false);
          setActiveTab('tariffs');
        }}
        onClaimReward={(result) => {
          setRewardWallet(result.wallet);
          showToast(`${toPersianDigits(result.earnedCoins)} سکه به کیف پولت اضافه شد.`);
        }}
        onSocialRewardClaimed={(result) => {
          setRewardWallet(result.wallet);
          showToast(`${toPersianDigits(result.earnedCoins)} سکه پاداش ماموریت ثبت شد.`);
        }}
      />

      <DriveModeModal
        open={driveModeOpen}
        onClose={() => setDriveModeOpen(false)}
        settings={settings}
        deviceOwner={deviceOwner}
        isSpeaking={isSpeaking}
        goals={goals}
        shoppingItems={shoppingItems}
        bills={bills}
        meds={meds}
        meals={meals}
        todayExpenseTotal={todayExpenseTotal}
        monthExpenseTotal={monthExpenseTotal}
        monthlyBudget={monthlyBudget}
        syncedContacts={syncedContacts}
        callers={callers}
        onSpeakText={handleSpeakText}
        onStopSpeech={handleStopSpeech}
        onOpenAssistant={() => setActiveTab('assistant')}
        onStatusToast={showToast}
      />

      {activeTab === 'today' && (
        <button
          type="button"
          onClick={() => void handleOpenRewardCenter()}
          className="fixed bottom-[calc(82px+env(safe-area-inset-bottom))] right-4 z-40 inline-flex items-center gap-2 rounded-full border border-amber-400/50 bg-slate-950 px-4 py-3 text-xs font-extrabold text-amber-300 shadow-xl hover:bg-slate-900"
        >
          <Gift className="h-4 w-4" />
          دریافت سکه هدیه
        </button>
      )}

      {activeTab !== 'assistant' && (<footer className="border-t border-[var(--luxury-border)] py-4 pb-[calc(68px+env(safe-area-inset-bottom)+8px)] lg:pb-4 px-4 text-center text-xs text-slate-500 dark:text-slate-400 space-y-1.5">
        <div>
          رفیقو · برنامه‌ریزی روزانه، لیست خرید و غذا، مالی و تسویه، دارو، مناسبت‌ها، سفر، حالت رانندگی و دستیار صوتی فارسی
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3">
          {sponsorPlacements.footer && <span>
            {exclusiveFooterSponsor?.exclusive
              ? 'نسخه رایگان رفیقو برای همه · اسپانسر انحصاری: '
              : 'نسخه رایگان رفیقو برای همه · با حمایت '}
            <a
              href={exclusiveFooterSponsor ? exclusiveFooterSponsor.url : 'https://tapnfc.ir'}
              target="_blank"
              rel="noopener noreferrer"
              className="font-bold text-emerald-800 dark:text-amber-300 underline underline-offset-4 hover:text-emerald-600 inline-flex flex-col items-center"
              dir="auto"
            >
              {exclusiveFooterSponsor?.imageUrl ? <img src={exclusiveFooterSponsor.imageUrl} alt={exclusiveFooterSponsor.label} loading="lazy" className="block max-w-full rounded-lg object-cover" style={{width: `${exclusiveFooterSponsor.bannerWidth}%`, height: `${exclusiveFooterSponsor.bannerHeight}px`}} /> : (exclusiveFooterSponsor ? exclusiveFooterSponsor.label : 'tapnfc.ir')}
            </a>
          </span>}
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => setActiveTab('tariffs')}
            className="font-bold text-emerald-800 dark:text-amber-300 underline underline-offset-4 hover:text-emerald-600 cursor-pointer"
          >
            تعرفه تبلیغات و حمایت
          </button>
        </div>
      </footer>)}

      {activeTab !== 'assistant' && <ScrollJumpButtons />}
      <PersistentMiniPlayer
        player={mediaPlayer}
        visible
        onOpenMediaTab={() => setActiveTab('night')}
      />

      <OnboardingGuideModal
        open={onboardingOpen}
        initialMyName={settings.myName}
        initialPartnerName={settings.partnerName}
        onOpenStep={handleOpenGuideStep}
        onComplete={(names, openVoiceLibrary) => {
          try {
            localStorage.setItem('hamseda_onboarding_seen_v1', '1');
            localStorage.setItem('hamseda_names_migrated_v2', '1');
          } catch {
            // ignore storage errors
          }
          const nextUpdates: Partial<AppSettings> = {};
          if (names.myName) nextUpdates.myName = names.myName;
          if (names.partnerName) nextUpdates.partnerName = names.partnerName;
          if (Object.keys(nextUpdates).length > 0) {
            handleUpdateSettings(nextUpdates);
          }
          setOnboardingOpen(false);
          if (openVoiceLibrary) {
            setActiveTab('voice');
          }
        }}
      />

      {!isOnline && (
        <div className="fixed bottom-24 lg:bottom-5 left-4 z-40 flex items-center gap-2 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-medium text-white shadow-lg">
          <WifiOff className="w-4 h-4 shrink-0" />
          <span>حالت آفلاین — تمام داده‌ها و صوت‌های ذخیره‌شده در دسترس هستند</span>
        </div>
      )}

      {toast && (
        <div className="fixed top-16 md:top-20 right-4 left-4 md:left-auto md:max-w-md z-50 flex items-start justify-between gap-2 rounded-xl bg-slate-900 dark:bg-emerald-800 text-white px-4 py-3 text-xs sm:text-sm font-medium shadow-xl">
          <span className="leading-6">{toast}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="بستن پیام"
            className="shrink-0 p-1 rounded-lg text-white/80 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}
