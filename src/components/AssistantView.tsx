import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  AlarmClock,
  AppWindow,
  BellOff,
  BookOpen,
  Camera,
  Car,
  Check,
  Clock,
  Download,
  ExternalLink,
  Flashlight,
  Globe,
  GraduationCap,
  MapPin,
  MessageSquare,
  Mic,
  MicOff,
  Music2,
  Phone,
  PhoneOff,
  Radio,
  Send,
  Sparkles,
  Square,
  Sun,
  Video,
  Volume2,
  VolumeX,
  Wifi,
} from 'lucide-react';
import {toPersianDigits, VOICE_PERSONAS} from '../data/persianLibrary';
import {RefighoCharacter} from './RefighoCharacter';
import {useAssistantPhoto} from '../services/assistantPhoto';
import {loadAssistantChat, saveAssistantChat} from '../services/assistantChatHistory';
import {apiUrl, safeReadJsonResponse} from '../services/apiConfig';
import {
  isEchoOfAssistant,
  parseOfflineAssistantCommand,
  processAssistantUtterance,
  splitAssistantCommands,
  type PendingAssistantIntent,
} from '../services/assistantEngine';
import {
  consumePendingWakeCommandNative,
  addSpeechLevelListenerNative,
  executeDeviceActionNative,
  getOfflineEngineStatusesNative,
  getWakeWordStatusNative,
  isNativeAndroid,
  listenOncePersianNative,
  openExternalUrlNative,
  startNativeWakeWordService,
  stopNativeWakeWordService,
  setAssistantConversationActiveNative,
  stopListeningNative,
  type NativeCapabilities,
  type WakeWordStatusNative,
} from '../services/nativeAndroidBridge';
import {getPocketFarsiStatus} from '../services/pocketFarsiEngine';
import type {OfflineEngineId} from '../services/speechEngine';
import type {
  AppSettings,
  AppTab,
  AssistantActionType,
  CallerContact,
  CoinGatedFeatureKey,
  DeviceOwner,
  ExpenseCategory,
  GroundingLink,
  MorningMessage,
  ShoppingCategory,
  SyncedPhoneContact,
  TodaySubSection,
  VoiceName,
  SpecialEventKind,
  BillKind,
  MedicationKind,
  VaultCategory,
  PackingTemplateId,
  WeekdayId,
} from '../types/app';
import {
  getPartnerNameForDevice,
  getSelfName,
} from '../utils/deviceIdentity';

interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  action?: AssistantActionType;
  links?: GroundingLink[];
  downloadUrl?: string;
  downloadTitle?: string;
  timestamp: string;
}

interface AssistantViewProps {
  settings: AppSettings;
  deviceOwner: DeviceOwner;
  isOnline: boolean;
  isSpeaking: boolean;
  callers: CallerContact[];
  syncedContacts: SyncedPhoneContact[];
  morningMessage: MorningMessage;
  nativeCaps: NativeCapabilities;
  autoSpeakReplies: boolean;
  preferOfflineSpeech: boolean;
  preferredOfflineEngine: OfflineEngineId;
  onChangePreferOfflineSpeech: (enabled: boolean) => void;
  onChangePreferredOfflineEngine: (id: OfflineEngineId) => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onSpeakText: (text: string, title: string, category: 'custom' | 'morning' | 'energy' | 'gratitude', options?: {queue?: boolean; replace?: boolean; requireComplete?: boolean}) => Promise<void>;
  onStopSpeech: () => void;
  onOpenTab: (tab: AppTab) => void;
  onOpenTodaySection: (section: TodaySubSection) => void;
  onTriggerMedia: (tab: 'tracks' | 'radio' | 'podcasts' | 'stop', query?: string) => void;
  onAddGoalTitle: (title: string) => void;
  onAddReminder: (reminder: {title: string; time: string; dateKey: string}) => void;
  onAddShoppingItems: (titles: string[], category?: ShoppingCategory, note?: string) => void;
  onAddExpenseEntry: (title: string, amount: number, category: ExpenseCategory) => void;
  onAddSpecialEvent: (input:{title:string;kind:SpecialEventKind;jalaliMonth:number;jalaliDay:number;owner:'man'|'zari'|'both'})=>void;
  onAddBillEntry:(input:{title:string;amount:number;kind:BillKind;paid?:boolean})=>void;
  onAddMedication:(input:{name:string;dosage:string;time:string;kind:MedicationKind})=>void;
  onAddVaultNote:(input:{title:string;value:string;category:VaultCategory})=>void;
  onAddPackingItem:(title:string,template:PackingTemplateId)=>void;
  onAddHomeChore:(input:{title:string;area:string;intervalDays:number})=>void;
  onSaveMealPlan:(input:{day:WeekdayId;type:'lunch'|'dinner'|'ingredients';text:string})=>void;
  onBuildDailyBriefing: (mode: 'morning' | 'evening') => Promise<string>;
  onSpeakDailyEnglish?: () => void;
  onOpenDriveMode: () => void;
  onOpenUpdateCenter: (autoStart: boolean) => void;
  pendingAssistantQuery?: {text: string; nonce: number} | null;
  onConsumeCoinsForAi?: (feature: CoinGatedFeatureKey) => Promise<boolean>;
  onStatusToast: (msg: string) => void;
}

interface WebSpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: {results: ArrayLike<ArrayLike<{transcript: string}>>}) => void) | null;
  onerror: ((event: {error?: string}) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const ACTION_LABELS: Partial<Record<AssistantActionType, string>> = {
  web_search: 'جستجو در اینترنت',
  download_url: 'دانلود فایل',
  open_url: 'باز کردن صفحه وب',
  open_app: 'باز کردن برنامه گوشی',
  close_app: 'خروج از برنامه',
  open_navigation: 'مسیریاب و نقشه',
  flashlight_on: 'روشن شدن چراغ قوه',
  flashlight_off: 'خاموش شدن چراغ قوه',
  open_wifi_settings: 'پنل وای‌فای',
  open_bluetooth_settings: 'تنظیمات بلوتوث',
  open_mobile_data_settings: 'پنل اینترنت همراه',
  open_location_settings: 'تنظیمات مکان‌یاب',
  set_alarm: 'تنظیم آلارم',
  set_timer: 'تنظیم تایمر',
  brightness_up: 'افزایش نور صفحه',
  brightness_down: 'کاهش نور صفحه',
  brightness_max: 'حداکثر نور صفحه',
  brightness_min: 'حداقل نور صفحه',
  tell_time: 'ساعت و تاریخ',
  ask_sms_body: 'در انتظار متن پیامک',
  send_sms: 'ارسال پیامک',
  make_call: 'برقراری تماس',
  end_call: 'قطع تماس',
  volume_up: 'افزایش صدا',
  volume_down: 'کاهش صدا',
  volume_max: 'حداکثر صدا',
  volume_min: 'حداقل صدا',
  volume_mute: 'قطع صدای رسانه',
  ringer_silent: 'حالت سکوت (سایلنت)',
  ringer_vibrate: 'حالت ویبره',
  ringer_normal: 'حالت عادی صدا',
  take_photo: 'دوربین عکس',
  share_photo: 'بردن عکس به برنامه دیگر',
  edit_photo: 'ادیت عکس با صدا',
  record_video: 'دوربین فیلم‌برداری',
  record_audio_start: 'ضبط صدا فعال شد',
  record_audio_stop: 'ضبط صدا ذخیره شد',
  open_tab: 'تغییر بخش برنامه',
  play_radio: 'رادیو زنده',
  play_music: 'موزیک شبانه',
  play_podcast: 'جستجوی پادکست',
  stop_audio: 'توقف پخش',
  add_goal: 'افزودن هدف امروز',
  add_reminders: 'ثبت یادآوری‌ها',
  add_shopping_item: 'افزودن به لیست خرید',
  add_expense: 'ثبت هزینه روزانه',
  add_special_event: 'ثبت مناسبت شمسی',
  add_bill: 'ثبت قبض و پرداخت',
  add_medication: 'ثبت دارو یا نوبت',
  add_vault_note: 'ثبت یادداشت',
  add_travel_item: 'افزودن وسیله به چک‌لیست سفر',
  add_home_chore: 'ثبت کار خانه',
  add_meal_plan: 'ثبت برنامه غذایی',
  daily_briefing: 'گزارش هوشمند ۳۰ ثانیه‌ای',
  daily_english: 'مرور ۵ عبارت انگلیسی',
  open_drive_mode: 'حالت ایمن رانندگی',
  open_update_center: 'به‌روزرسانی رفیقو',
};

const NATIVE_DEVICE_ACTIONS = new Set<AssistantActionType>([
  'download_url',
  'open_url',
  'open_app',
  'close_app',
  'open_navigation',
  'flashlight_on',
  'flashlight_off',
  'open_wifi_settings',
  'open_bluetooth_settings',
  'open_mobile_data_settings',
  'open_location_settings',
  'set_alarm',
  'set_timer',
  'brightness_up',
  'brightness_down',
  'brightness_max',
  'brightness_min',
  'send_sms',
  'make_call',
  'end_call',
  'volume_up',
  'volume_down',
  'volume_max',
  'volume_min',
  'volume_mute',
  'ringer_silent',
  'ringer_vibrate',
  'ringer_normal',
  'take_photo',
  'share_photo',
  'edit_photo',
  'record_video',
  'record_audio_start',
  'record_audio_stop',
]);

/** Short spoken/visible label for one step of a multi-command utterance. */
function commandStepLabel(clause: string): string {
  if (/^سلام/.test(clause)) return 'سلام و احوال‌پرسی';
  if (/ساعت\s+(چنده|چیه)/.test(clause)) return 'گفتن ساعت';
  if (/امروز\s+چندمه|تاریخ\s+امروز/.test(clause)) return 'گفتن تاریخ امروز';
  if (/یاد[اآ]ور|یادم\s+بنداز/.test(clause)) return 'ثبت یادآوری';
  if (/آب[‌\s]?و?هوا|اب\s+و\s+هوا|هواشناسی/.test(clause)) return 'بررسی آب‌وهوا';
  if (/یادت\s+باشه|به\s+خاطر\s+بسپار/.test(clause)) return 'ثبت در حافظه';
  if (/چراغ\s*قوه/.test(clause)) return /خاموش/.test(clause) ? 'خاموش کردن چراغ قوه' : 'روشن کردن چراغ قوه';
  if (/صدا/.test(clause) && /زیاد/.test(clause)) return 'زیاد کردن صدا';
  if (/صدا/.test(clause) && /کم/.test(clause)) return 'کم کردن صدا';
  if (/(چت|کانال|گروه|پیج)/.test(clause) && /(تلگرام|بله|ایتا|روبیکا|اینستاگرام|اینستا)/.test(clause)) return 'پیدا کردن و باز کردن صفحه';
  if (/سایت/.test(clause) && /باز/.test(clause)) return 'باز کردن سایت';
  if (/گوگل/.test(clause) && /(سرچ|جستجو)/.test(clause)) return 'جستجو در گوگل';
  if (/رادیو/.test(clause)) return 'پخش رادیو';
  if (/عکس\s+بگیر/.test(clause)) return 'گرفتن عکس';
  if (/فیلم\s+بگیر/.test(clause)) return 'فیلم‌برداری';
  if (/باز\s+کن/.test(clause)) return 'باز کردن برنامه';
  return clause.length > 42 ? `${clause.slice(0, 42)}…` : clause;
}

function nowTimeClock(): string {
  const d = new Date();
  return toPersianDigits(
    `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  );
}

export const AssistantView: React.FC<AssistantViewProps> = ({
  settings,
  deviceOwner,
  isOnline,
  isSpeaking,
  callers,
  syncedContacts,
  morningMessage,
  nativeCaps,
  autoSpeakReplies,
  preferOfflineSpeech,
  preferredOfflineEngine,
  onChangePreferOfflineSpeech,
  onChangePreferredOfflineEngine,
  onUpdateSettings,
  onSpeakText,
  onStopSpeech,
  onOpenTab,
  onOpenTodaySection,
  onTriggerMedia,
  onAddGoalTitle,
  onAddReminder,
  onAddShoppingItems,
  onAddExpenseEntry,
  onAddSpecialEvent,
  onAddBillEntry,
  onAddMedication,
  onAddVaultNote,
  onAddPackingItem,
  onAddHomeChore,
  onSaveMealPlan,
  onBuildDailyBriefing,
  onSpeakDailyEnglish,
  onOpenDriveMode,
  onOpenUpdateCenter,
  pendingAssistantQuery,
  onConsumeCoinsForAi,
  onStatusToast,
}) => {
  const selfName = getSelfName(settings, deviceOwner);
  const partnerOtherName = getPartnerNameForDevice(settings, deviceOwner);
  const assistantName = settings.assistantName?.trim() || 'رفیقو';
  const assistantPhoto = useAssistantPhoto();
  const wakeLoopEnabled = Boolean(settings.assistantWakeWordEnabled);

  const [assistantNameDraft, setAssistantNameDraft] = useState(assistantName);
  const [nameSavedFlash, setNameSavedFlash] = useState(false);
  const [installedOfflineIds, setInstalledOfflineIds] = useState<Set<OfflineEngineId>>(
    () => new Set(['ava_gyro'])
  );
  const [textInput, setTextInput] = useState('');
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const messagesRef = useRef<HTMLDivElement | null>(null);
  const chatFormRef = useRef<HTMLFormElement | null>(null);
  const lastAppendRef = useRef<{key: string; at: number}>({key: '', at: 0});
  const lastUtteranceRef = useRef<{text: string; at: number}>({text: '', at: 0});
  const [isBusy, setIsBusy] = useState(false);
  // Live, visible progress while requests run («در حال انجام گام ۲ از ۹:
  // ثبت یادآوری…»), so the user always knows work is happening, which step
  // it is on, and when everything is finished — never silence/ambiguity.
  const [liveExecutionStatus, setLiveExecutionStatus] = useState('');
  const [isListeningOnce, setIsListeningOnce] = useState(false);
  const [speechRms,setSpeechRms] = useState(0);
  const [isWakeListening, setIsWakeListening] = useState(false);
  const [wakeStatus, setWakeStatus] = useState<WakeWordStatusNative>({
    enabled: false,
    state: 'stopped',
    error: '',
    modelReady: false,
  });
  const [isRecordingAudio, setIsRecordingAudio] = useState(false);
  const [callActive, setCallActive] = useState(false);
  const [showQuick, setShowQuick] = useState(false);
  const [showAssistantSettings, setShowAssistantSettings] = useState(false);
  const [callSeconds, setCallSeconds] = useState(0);
  const callActiveRef = useRef(false);
  const lastListenEndRef = useRef(0);
  const [pendingIntent, setPendingIntent] = useState<PendingAssistantIntent | null>(null);
  // Restore the conversation from this phone: switching tabs unmounts this
  // view, and the chat from moments earlier must still be here on return.
  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    const restored = loadAssistantChat() as ChatMessage[];
    if (restored.length) return restored;
    return [
      {
        id: 'welcome-msg',
        sender: 'assistant',
        text: `سلام ${selfName} جان! من ${assistantName}م؛ بگو چی کار کنم برات؟`,
        timestamp: nowTimeClock(),
      },
    ];
  });

  useEffect(() => {
    saveAssistantChat(messages);
  }, [messages]);

  const webRecRef = useRef<WebSpeechRecognitionInstance | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const processingRef = useRef(false);
  const utteranceQueueRef = useRef<{text: string; speak: boolean}[]>([]);
  // Prevent the wake-loop cleanup from cancelling a manually started recording.
  const manualListenRef = useRef(false);
  const lastExternalQueryNonceRef = useRef<number>(0);
  const listenOnceRef = useRef<((silent?: boolean) => Promise<void>) | null>(null);

  // Sync draft when settings.assistantName updates
  useEffect(() => {
    setAssistantNameDraft(settings.assistantName?.trim() || 'رفیقو');
  }, [settings.assistantName]);

  useEffect(() => {
    let disposed = false;
    let handle: {remove:()=>Promise<void>} | null = null;
    void addSpeechLevelListenerNative(level => { if (!disposed) setSpeechRms(level); }).then(value => { if (disposed) { if (value) void value.remove(); } else { handle = value; } });
    return () => { disposed = true; if (handle) void handle.remove(); };
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([getOfflineEngineStatusesNative(), getPocketFarsiStatus()])
      .then(([nativeRes, pocketRes]) => {
        if (cancelled) return;
        const next = new Set<OfflineEngineId>();
        if (nativeRes.ok) {
          for (const eng of nativeRes.engines) {
            if (eng.installed) next.add(eng.id);
          }
        } else {
          next.add('ava_gyro');
        }
        if (pocketRes.installed) next.add('pocket_farsi');
        setInstalledOfflineIds(next);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    // Scroll only inside the conversation, never shift the whole page.
    const box = messagesRef.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [messages]);

  const inputFocusedRef = useRef(false);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    // Android adjustResize shrinks window.innerHeight together with the
    // visual viewport, so innerHeight - vv.height stays ~0 while the
    // keyboard is open and the old check immediately cancelled the
    // onFocus keyboard state: the type box stayed hidden under the
    // keyboard/dock (Bahman's 1.0.1673 screenshot). Compare against the
    // tallest height seen this session, and never override a focused input.
    let tallestHeight = Math.max(window.innerHeight, vv.height);
    const apply = () => {
      tallestHeight = Math.max(tallestHeight, window.innerHeight, vv.height);
      document.documentElement.style.setProperty('--rf-visual-height', `${Math.round(vv.height)}px`);
      setKeyboardOpen(inputFocusedRef.current || tallestHeight - vv.height > 120);
    };
    apply();
    vv.addEventListener('resize', apply);
    vv.addEventListener('scroll', apply);
    window.addEventListener('resize', apply);
    return () => {
      vv.removeEventListener('resize', apply);
      vv.removeEventListener('scroll', apply);
      window.removeEventListener('resize', apply);
      document.documentElement.style.removeProperty('--rf-visual-height');
    };
  }, []);

  const appendMessage = useCallback(
    (
      sender: 'user' | 'assistant',
      text: string,
      extra?: {
        action?: AssistantActionType;
        links?: GroundingLink[];
        downloadUrl?: string;
        downloadTitle?: string;
      }
    ) => {
      const key = `${sender}:${text}`;
      const nowMs = Date.now();
      if (lastAppendRef.current.key === key && nowMs - lastAppendRef.current.at < 5000) return;
      lastAppendRef.current = {key, at: nowMs};
      setMessages((prev) => [
        ...prev.slice(-30),
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          sender,
          text,
          action: extra?.action,
          links: extra?.links,
          downloadUrl: extra?.downloadUrl,
          downloadTitle: extra?.downloadTitle,
          timestamp: nowTimeClock(),
        },
      ]);
    },
    []
  );

  const handleDownloadLink = useCallback(
    async (url: string, title?: string) => {
      if (isNativeAndroid()) {
        const res = await executeDeviceActionNative({
          action: 'download_url',
          url,
          name: title || 'download',
        });
        onStatusToast(res.message || 'درخواست دانلود ارسال شد.');
      } else {
        const a = document.createElement('a');
        a.href = url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.download = title || '';
        document.body.appendChild(a);
        a.click();
        a.remove();
        onStatusToast('لینک دانلود در برگه جدید باز شد.');
      }
    },
    [onStatusToast]
  );

  // Executes ONE clause. The wrapper below owns dedupe/echo/queue/busy and
  // splits multi-command utterances into clauses run one by one.
  const executeSingleUtterance = useCallback(
    async (
      cleaned: string,
      speakReply = true,
      options?: {inSequence?: boolean}
    ): Promise<{action: AssistantActionType; needsConfirmation: boolean} | null> => {

      // Never leave silence while a cloud answer is being prepared. Local
      // instant commands skip the acknowledgement so they stay instant.
      let acknowledgement: Promise<void> | null = null;
      try {
        const localPreview = parseOfflineAssistantCommand(cleaned, {
          settings,
          deviceOwner,
          isOnline,
          syncedContacts,
          callers,
          morningMessage,
          pendingIntent,
        });
        if (!options?.inSequence && speakReply && autoSpeakReplies && (!localPreview || localPreview.action === 'add_reminders')) {
          const ackText = localPreview?.action === 'add_reminders'
            ? (localPreview.reminders && localPreview.reminders.length > 1
              ? `باشه ${selfName}، یه لحظه صبر کن برم درخواستات رو انجام بدم بیام`
              : `باشه ${selfName}، یه لحظه صبر کن برم درخواستت رو انجام بدم بیام`)
            : `باشه ${selfName}، یه لحظه صبر کن برم درخواستت رو انجام بدم بیام`;
          acknowledgement = onSpeakText(
            ackText,
            `پاسخ ${assistantName}`,
            'custom',
            {queue: true, requireComplete: true}
          ).catch(() => {});
        }
      } catch {
        acknowledgement = null;
      }

      try {
        const result = await processAssistantUtterance(cleaned, {
          settings,
          deviceOwner,
          isOnline,
          syncedContacts,
          callers,
          morningMessage,
          pendingIntent,
          beforeCloudRequest: onConsumeCoinsForAi
            ? () => onConsumeCoinsForAi('ai_assistant_online')
            : undefined,
          conversationHistory: messages.slice(-12).map((message) => ({
            role: message.sender,
            text: message.text,
          })),
        });

        // Stage SMS and calls for explicit spoken review; neither executes
        // on its first pass, and a correction re-stages with the new value.
        if (result.confirmationStage === 'sms') {
          setPendingIntent({
            type: 'awaiting_sms_confirmation',
            targetName: result.targetName || result.targetPhone || 'مخاطب نامشخص',
            targetPhone: result.targetPhone,
            smsBody: result.smsBody || '',
          });
        } else if (result.confirmationStage === 'call') {
          setPendingIntent({
            type: 'awaiting_call_confirmation',
            targetName: result.targetName || result.targetPhone || 'مخاطب نامشخص',
            targetPhone: result.targetPhone,
          });
        } else if (result.keepPendingIntent) {
          // Correction/rejection/unclear answer: keep waiting for the
          // user's voice instead of silently dropping the confirmation.
        } else if (result.action === 'ask_sms_body') {
          if (result.targetPhone) {
            setPendingIntent({
              type: 'awaiting_sms_body',
              targetName: result.targetName || result.targetPhone,
              targetPhone: result.targetPhone,
            });
          } else {
            setPendingIntent({type: 'awaiting_sms_recipient'});
          }
        } else if (result.linkOptions && result.linkOptions.length > 1) {
          setPendingIntent({type: 'awaiting_link_choice', linkOptions: result.linkOptions});
        } else if (result.action === 'web_search' && !result.query?.trim()) {
          setPendingIntent({type: 'awaiting_search_query'});
        } else {
          setPendingIntent(null);
        }

        let finalReply = result.replyText;
        let spokeBeforeLaunch = false;


        // Multi-step photo chain: run each step in order, narrating as we
        // go («دوربین رو باز می‌کنم… حالا سیاه‌وسفیدش می‌کنم… می‌برمش
        // اینستاگرام»). The shutter tap and the final share tap stay with
        // the user — Android allows nothing more without Accessibility.
        let chainHandled = false;
        if (result.steps && result.steps.length > 0) {
          chainHandled = true;
          if (speakReply && autoSpeakReplies) {
            await Promise.race([
              onSpeakText(finalReply, `پاسخ ${assistantName}`, 'custom', {queue: true, requireComplete: true}).catch(() => {}),
              new Promise<void>((resolve) => window.setTimeout(resolve, 30000)),
            ]);
          }
          let photoPath: string | undefined;
          let chainOk = true;
          for (const step of result.steps) {
            if (step.kind !== 'take_photo' && speakReply && autoSpeakReplies) {
              await Promise.race([
                onSpeakText(step.label, `پاسخ ${assistantName}`, 'custom', {queue: true, requireComplete: true}).catch(() => {}),
                new Promise<void>((resolve) => window.setTimeout(resolve, 20000)),
              ]);
            }
            const stepRes = await executeDeviceActionNative({
              action: step.kind,
              name: step.displayName,
              query: step.query,
              mode: step.mode,
              ops: step.ops?.join(','),
              caption: step.caption,
              photoPath,
            });
            if (stepRes.savedPath) photoPath = stepRes.savedPath;
            if (!stepRes.ok) {
              chainOk = false;
              finalReply = stepRes.cancelled
                ? `باشه ${selfName} جان، لغوش کردم؛ قدم‌های بعدی رو انجام ندادم.`
                : stepRes.message || 'این قدم انجام نشد، ادامه‌ش ندادم.';
              break;
            }
            if (step.kind === 'share_photo') {
              finalReply = stepRes.message || finalReply;
            }
          }
          if (chainOk && result.steps[result.steps.length - 1].kind !== 'share_photo') {
            finalReply = `تموم شد ${selfName} جان.`;
          }
        }

        // Execute Android Hardware/OS Action if applicable
        if (!chainHandled && NATIVE_DEVICE_ACTIONS.has(result.action) && !result.confirmationStage) {
          const shouldSkipAutoDownloadIfSearch =
            result.action === 'download_url' && !result.downloadUrl?.trim();

          if (!shouldSkipAutoDownloadIfSearch) {
            if (result.action === 'record_audio_start') {
              await stopListeningNative();
            }
            // Opening another app takes Refigho off screen, so the
            // «باشه … جان، الان … رو برات باز می‌کنم» must be spoken first.
            if ((result.action === 'open_app' || result.action === 'open_url') && speakReply && autoSpeakReplies) {
              spokeBeforeLaunch = true;
              await Promise.race([
                onSpeakText(finalReply, `پاسخ ${assistantName}`, 'custom', {queue: true, requireComplete: true}).catch(() => {}),
                new Promise<void>((resolve) => window.setTimeout(resolve, 20000)),
              ]);
            }
            const nativeRes = await executeDeviceActionNative({
              action: result.action,
              phone: result.targetPhone,
              smsBody: result.smsBody,
              // Only the explicit spoken yes («آره همین شماره‌ست») counts.
              confirmed: result.confirmedExecution === true,
              name: result.downloadTitle || result.targetName || result.goalTitle,
              url: result.downloadUrl,
              query: result.query,
              hour: result.alarmHour,
              minute: result.alarmMinute,
              seconds: result.timerMinutes ? result.timerMinutes * 60 : undefined,
            });
            if (nativeRes.recording !== undefined) {
              setIsRecordingAudio(Boolean(nativeRes.recording));
            } else if (result.action === 'record_audio_start' && nativeRes.ok) {
              setIsRecordingAudio(true);
            } else if (result.action === 'record_audio_stop') {
              setIsRecordingAudio(false);
            }


            if (!nativeRes.ok) {
              finalReply = result.action === 'open_app'
                ? `${selfName} جان، ${result.targetName || 'این برنامه'} روی گوشی‌ت نصب نیست؛ اگه نصبش کنی، دفعه بعد با صدا برات بازش می‌کنم.`
                : nativeRes.message || finalReply;
              if (nativeRes.needsPolicyAccess) {
                onStatusToast('لطفاً در صفحه بازشده، دسترسی «مزاحم نشوید / سایلنت» را برای برنامه فعال کنید.');
              } else if (nativeRes.needsWriteSettings) {
                onStatusToast('لطفاً در صفحه بازشده، اجازه «تغییر تنظیمات سیستم (نور صفحه)» را فعال کنید.');
              } else if (nativeRes.needsAccessibility) {
                onStatusToast('در تنظیمات بازشده، سرویس دسترس‌پذیری رفیقو را فعال کن و سپس دوباره فرمان بده.');
              } else if (nativeRes.permissionRequired) {
                onStatusToast(nativeRes.message || 'لطفاً مجوز اندروید خواسته‌شده را تایید کنید.');
              }
            } else if (nativeRes.savedPath) {
              finalReply = `${nativeRes.message || 'ذخیره شد'} (${nativeRes.savedPath})`;
            } else if (result.action === 'make_call' && nativeRes.message) {
              finalReply = nativeRes.message;
            }
          }
        } else if (result.action === 'open_tab' && result.tab) {
          if (result.tab === 'today' && result.todaySection) {
            onOpenTodaySection(result.todaySection);
          } else {
            onOpenTab(result.tab);
          }
        } else if (result.action === 'play_radio') {
          onOpenTab('night');
          onTriggerMedia('radio', result.query);
        } else if (result.action === 'play_music') {
          onOpenTab('night');
          onTriggerMedia('tracks', result.query);
        } else if (result.action === 'play_podcast') {
          onOpenTab('night');
          onTriggerMedia('podcasts', result.query);
        } else if (result.action === 'stop_audio') {
          onStopSpeech();
          onTriggerMedia('stop');
        } else if (result.action === 'add_reminders' && result.reminders && result.reminders.length > 0) {
          // Show the user the work happening: go to the reminders page and
          // register each one while narrating, one complete sentence at a
          // time through the serial speech queue (nothing cuts anything).
          if (acknowledgement) await acknowledgement.catch(() => {});
          if (!options?.inSequence) onOpenTodaySection('reminders');
          for (let i = 0; i < result.reminders.length; i++) {
            const reminder = result.reminders[i];
            onAddReminder({title: reminder.title, time: reminder.time, dateKey: reminder.dateKey});
            onStatusToast(`یادآوری «${reminder.title}» برای ${reminder.spokenLabel} ثبت شد.`);
            if (speakReply && autoSpeakReplies && result.reminders.length > 1) {
              const progress = i === result.reminders.length - 1
                ? `این یکی رو هم انجام دادم ${selfName} جان؛ ${reminder.spokenLabel} «${reminder.title}» ثبت شد.`
                : `این یکی رو انجام دادم؛ ${reminder.spokenLabel} «${reminder.title}» ثبت شد. حالا دارم یادآوری بعدی رو ثبت می‌کنم.`;
              await Promise.race([
                onSpeakText(progress, `پاسخ ${assistantName}`, 'custom', {queue: true, requireComplete: true}).catch(() => {}),
                new Promise<void>((resolve) => window.setTimeout(resolve, 30000)),
              ]);
            } else {
              await new Promise((resolve) => window.setTimeout(resolve, 650));
            }
          }
        } else if (result.action === 'add_goal' && result.goalTitle?.trim()) {
          onAddGoalTitle(result.goalTitle.trim());
        } else if (result.action === 'add_shopping_item' && result.shoppingItems && result.shoppingItems.length > 0) {
          onAddShoppingItems(result.shoppingItems, 'grocery');
        } else if (result.action === 'add_special_event' && result.specialEventTitle && result.specialEventKind && result.specialEventMonth && result.specialEventDay) {
          onAddSpecialEvent({title:result.specialEventTitle,kind:result.specialEventKind, jalaliMonth:result.specialEventMonth,jalaliDay:result.specialEventDay,owner:deviceOwner==='zari'?'zari':'man'});
        } else if (result.action === 'add_bill' && result.billTitle && result.billAmount !== undefined) {
          onAddBillEntry({title:result.billTitle,amount:result.billAmount,kind:result.billKind||'bill',paid:result.billPaid===true});
        } else if (result.action === 'add_medication' && result.medicationName) {
          onAddMedication({name:result.medicationName,dosage:result.medicationDosage||'',time:result.medicationTime||'08:00',kind:result.medicationKind||'med'});
        } else if (result.action === 'add_vault_note' && result.vaultNoteTitle) {
          onAddVaultNote({title:result.vaultNoteTitle,value:result.vaultNoteValue||'',category:'note'});
        } else if (result.action === 'add_travel_item' && result.packingTitle) {
          onAddPackingItem(result.packingTitle,result.packingTemplate||'road');
        } else if (result.action === 'add_home_chore' && result.choreTitle) {
          onAddHomeChore({title:result.choreTitle,area:result.choreArea||'سایر کارهای خانه',intervalDays:result.choreIntervalDays||7});
        } else if (result.action === 'add_meal_plan' && result.mealDay && result.mealType && result.mealText) {
          onSaveMealPlan({day:result.mealDay,type:result.mealType,text:result.mealText});
        } else if (result.action === 'add_expense' && result.expenseAmount && result.expenseAmount > 0) {
          onAddExpenseEntry(
            result.expenseTitle?.trim() || 'هزینه روزانه',
            result.expenseAmount,
            result.expenseCategory || 'other'
          );
        } else if (result.action === 'daily_briefing') {
          const mode = result.briefingMode || (new Date().getHours() >= 17 ? 'evening' : 'morning');
          finalReply = await onBuildDailyBriefing(mode);
        } else if (result.action === 'daily_english') {
          onSpeakDailyEnglish?.();
        } else if (result.action === 'open_drive_mode') {
          onOpenDriveMode();
        } else if (result.action === 'open_update_center') {
          onOpenUpdateCenter(result.updateAutoStart === true);
        }

        appendMessage('assistant', finalReply, {
          action: result.action,
          downloadUrl: result.downloadUrl,
          downloadTitle: result.downloadTitle,
        });

        // Speak response aloud only if auto-speaker is enabled for this device
        if (
          speakReply &&
          autoSpeakReplies &&
          result.action !== 'record_audio_start' &&
          !((result.action === 'open_app' || result.action === 'open_url') && spokeBeforeLaunch && finalReply === result.replyText) &&
          result.action !== 'stop_audio' &&
          result.action !== 'daily_english' &&
          !(result.action === 'add_reminders' && (result.reminders?.length ?? 0) > 1)
        ) {
          // One queued, complete reply: the acknowledgement finishes first,
          // then this answer plays once without another reply cutting it.
          await Promise.race([
            onSpeakText(finalReply, `پاسخ ${assistantName}`, 'custom', {
              queue: true,
              requireComplete: true,
            }).catch(() => {
              onStatusToast(finalReply);
            }),
            new Promise<void>((resolve) => window.setTimeout(resolve, 75000)),
          ]);
        }
        return {
          action: result.action,
          needsConfirmation:
            Boolean(result.confirmationStage) ||
            Boolean(result.keepPendingIntent) ||
            result.action === 'ask_sms_body' ||
            (result.action === 'answer' && pendingIntent?.type === 'awaiting_sms_recipient'),
        };
      } finally {
        if (acknowledgement) await acknowledgement.catch(() => {});
      }
    },
    [
      appendMessage,
      assistantName,
      autoSpeakReplies,
      callers,
      deviceOwner,
      isOnline,
      morningMessage,
      onAddExpenseEntry,
      onAddGoalTitle,
      onAddReminder,
      onAddShoppingItems,
      onBuildDailyBriefing,
      onOpenDriveMode,
      onOpenUpdateCenter,
      onOpenTab,
      onOpenTodaySection,
      onSpeakDailyEnglish,
      onSpeakText,
      onStatusToast,
      onStopSpeech,
      onTriggerMedia,
      messages,
      pendingIntent,
      settings,
      syncedContacts,
    ]
  );

  /**
   * Entry point for every utterance. Several requests in one sentence
   * («ساعت چنده؟ امروز چندمه؟ یادت باشه که قهوه دوست دارم، چراغ قوه رو
   * روشن کن، صداشو زیاد کن») are split and executed strictly in order,
   * each step announced live — visible status + toast + spoken
   * «دارم انجام می‌دم: …» — and each step's own reply confirms it. The
   * end of the whole sequence is stated explicitly; a step that needs
   * confirmation (call/SMS) or leaves the app pauses the rest instead of
   * silently dropping it.
   */
  const executeUtterance = useCallback(
    async (rawUtterance: string, speakReply = true) => {
      const cleaned = rawUtterance.trim();
      if (!cleaned) return;
      const nowMs = Date.now();
      // Swallow only a near-simultaneous double-fire of the same utterance
      // while it is still being processed. Repeating a command after the
      // assistant stayed silent must always get an answer, never silence.
      if (
        lastUtteranceRef.current.text === cleaned &&
        nowMs - lastUtteranceRef.current.at < 1200 &&
        processingRef.current
      ) return;
      lastUtteranceRef.current = {text: cleaned, at: nowMs};
      // Never execute our own voice echoed back through the microphone.
      const recentAssistant = messages.filter(m => m.sender === 'assistant').slice(-4).map(m => m.text);
      if (isEchoOfAssistant(cleaned, recentAssistant)) return;
      if (processingRef.current) {
        utteranceQueueRef.current.push({text: cleaned, speak: speakReply});
        return;
      }
      processingRef.current = true;
      setIsBusy(true);
      appendMessage('user', cleaned);
      let lastStatus = '';
      const setStatus = (text: string) => { lastStatus = text; setLiveExecutionStatus(text); };
      try {
        // A pending confirmation/body turn is one answer, never a sequence.
        const clauses = pendingIntent ? [cleaned] : splitAssistantCommands(cleaned);
        if (clauses.length <= 1) {
          setStatus(`در حال انجام: ${commandStepLabel(cleaned)}…`);
          let outcome: {action: AssistantActionType; needsConfirmation: boolean} | null = null;
          try {
            outcome = await executeSingleUtterance(cleaned, speakReply);
          } catch {
            // Never silence: a failed turn still answers in clear Persian.
            const failText = `ببخشید ${selfName} جان، این یکی انجام نشد؛ یه بار دیگه بگو تا انجامش بدم.`;
            appendMessage('assistant', failText);
            setStatus(failText);
            onStatusToast(failText);
            if (speakReply && autoSpeakReplies) {
              await onSpeakText(failText, `پاسخ ${assistantName}`, 'custom', {
                queue: true,
                requireComplete: true,
              }).catch(() => {});
            }
            return;
          }
          // Hands-free confirmation: after reading the contact/number/text
          // back, listen for the spoken yes/correction by itself — the
          // user never has to pick up the phone or tap the mic button.
          if (outcome?.needsConfirmation && speakReply && autoSpeakReplies && isNativeAndroid() && !callActiveRef.current) {
            window.setTimeout(() => {
              const active = document.activeElement;
              if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) return;
              void listenOnceRef.current?.(true);
            }, 700);
          }
          return;
        }
        const total = clauses.length;
        let completed = 0;
        let pausedReason = '';
        for (let i = 0; i < total; i++) {
          const clause = clauses[i];
          const label = commandStepLabel(clause);
          const stepStatus = `در حال انجام گام ${toPersianDigits(i + 1)} از ${toPersianDigits(total)}: ${label}…`;
          setStatus(stepStatus);
          onStatusToast(stepStatus);
          if (speakReply && autoSpeakReplies) {
            await Promise.race([
              onSpeakText(`دارم انجام می‌دم: ${label}`, `پاسخ ${assistantName}`, 'custom', {queue: true, requireComplete: true}).catch(() => {}),
              new Promise<void>((resolve) => window.setTimeout(resolve, 20000)),
            ]);
          }
          let outcome: {action: AssistantActionType; needsConfirmation: boolean} | null = null;
          try {
            outcome = await executeSingleUtterance(clause, speakReply, {inSequence: true});
          } catch {
            const failText = `گام ${toPersianDigits(i + 1)} (${label}) انجام نشد؛ می‌رم سراغ بعدی.`;
            appendMessage('assistant', failText);
            setStatus(failText);
            onStatusToast(failText);
            continue;
          }
          completed++;
          const doneStatus = `گام ${toPersianDigits(i + 1)} از ${toPersianDigits(total)} انجام شد: ${label}`;
          setStatus(doneStatus);
          onStatusToast(doneStatus);
          if (outcome?.needsConfirmation) {
            pausedReason = 'برای ادامه، اول این یکی رو تأیید یا لغو کن؛ بقیه درخواست‌ها رو فعلاً انجام ندادم.';
            break;
          }
          if (outcome && ['open_app', 'open_url', 'open_navigation', 'open_update_center', 'stop_audio'].includes(outcome.action) && i < total - 1) {
            pausedReason = 'از برنامه بیرون رفتیم؛ بقیه درخواست‌ها رو فعلاً انجام ندادم، برگشتی دوباره بگو.';
            break;
          }
        }
        const finalText = pausedReason
          ? `${toPersianDigits(completed)} درخواست از ${toPersianDigits(total)} انجام شد. ${pausedReason}`
          : `همه ${toPersianDigits(total)} درخواست انجام شد ${selfName} جان.`;
        setStatus(finalText);
        onStatusToast(finalText);
        appendMessage('assistant', finalText);
        if (speakReply && autoSpeakReplies && !pausedReason) {
          await Promise.race([
            onSpeakText(finalText, `پاسخ ${assistantName}`, 'custom', {queue: true, requireComplete: true}).catch(() => {}),
            new Promise<void>((resolve) => window.setTimeout(resolve, 20000)),
          ]);
        }
        if (pausedReason && speakReply && autoSpeakReplies && isNativeAndroid() && !callActiveRef.current) {
          window.setTimeout(() => void listenOnceRef.current?.(true), 700);
        }
      } finally {
        // Keep the completion status readable for a few seconds, then
        // return the status line to its waiting text.
        const statusAtEnd = lastStatus;
        if (statusAtEnd) {
          window.setTimeout(() => {
            setLiveExecutionStatus((prev) => (prev === statusAtEnd ? '' : prev));
          }, 6000);
        }
        setIsBusy(false);
        processingRef.current = false;
        const nextUtterance = utteranceQueueRef.current.shift();
        if (nextUtterance) void Promise.resolve().then(() => executeUtterance(nextUtterance.text, nextUtterance.speak));
      }
    },
    [appendMessage, assistantName, autoSpeakReplies, executeSingleUtterance, messages, onSpeakText, onStatusToast, pendingIntent, selfName]
  );

  useEffect(() => {
    if (
      pendingAssistantQuery &&
      pendingAssistantQuery.nonce > 0 &&
      pendingAssistantQuery.nonce !== lastExternalQueryNonceRef.current
    ) {
      lastExternalQueryNonceRef.current = pendingAssistantQuery.nonce;
      void executeUtterance(pendingAssistantQuery.text, true);
    }
  }, [pendingAssistantQuery, executeUtterance]);

  // Live voice conversation (listening / processing / speaking / live
  // call): tell Android so an incoming SMS or notification is NOT read
  // aloud mid-conversation; it is queued and read after the talk ends.
  const conversationHardActive = callActive || isBusy || isSpeaking || isListeningOnce;
  // A pending SMS/call confirmation is still the same conversation; it gets
  // the native 45s window but no heartbeat, so ignoring it cannot hold
  // incoming SMS announcements forever.
  const conversationActive = conversationHardActive || pendingIntent !== null;
  useEffect(() => {
    if (!isNativeAndroid()) return;
    void setAssistantConversationActiveNative(conversationActive);
    if (!conversationHardActive) return;
    const heartbeat = window.setInterval(
      () => void setAssistantConversationActiveNative(true),
      10000,
    );
    return () => window.clearInterval(heartbeat);
  }, [conversationActive, conversationHardActive]);
  useEffect(
    () => () => {
      void setAssistantConversationActiveNative(false);
    },
    [],
  );

  // While the assistant itself is speaking (or a live call owns the mic),
  // the wake listener must be off so it never hears its own voice.
  useEffect(() => {
    if (!isNativeAndroid() || !wakeLoopEnabled) return;
    if (isSpeaking || isBusy || callActive) {
      void stopNativeWakeWordService();
      void stopListeningNative();
    } else if (!isListeningOnce) {
      const t = window.setTimeout(() => void startNativeWakeWordService(assistantName), 900);
      return () => window.clearTimeout(t);
    }
  }, [isSpeaking, isBusy, callActive, isListeningOnce, wakeLoopEnabled, assistantName]);

  // Live-call timer
  useEffect(() => {
    if (!callActive) { setCallSeconds(0); return; }
    const t = window.setInterval(() => setCallSeconds(v => v + 1), 1000);
    return () => window.clearInterval(t);
  }, [callActive]);

  // Android owns the always-on wake-word lifecycle in a microphone foreground service.
  useEffect(() => {
    if (!isNativeAndroid()) {
      setIsWakeListening(false);
      setWakeStatus({enabled: false, state: 'stopped', error: '', modelReady: false});
      return;
    }
    let mounted = true;
    if (!wakeLoopEnabled) {
      setIsWakeListening(false);
      setWakeStatus({enabled: false, state: 'stopped', error: '', modelReady: false});
      void stopNativeWakeWordService();
      void stopListeningNative();
      return () => { mounted = false; };
    }
    setIsWakeListening(true);
    setWakeStatus((prev) => ({...prev, enabled: true, state: 'preparing', error: ''}));
    void startNativeWakeWordService(assistantName).then((result) => {
      if (!mounted) return;
      if (!result.ok) {
        setIsWakeListening(false);
        setWakeStatus({
          enabled: false,
          state: 'error',
          error: result.message || 'سرویس گوش‌به‌زنگ شروع نشد.',
          modelReady: false,
        });
        onUpdateSettings({assistantWakeWordEnabled: false});
        onStatusToast(result.message || (result.permissionRequired
          ? 'برای گوش‌به‌زنگ بودن، اجازه میکروفون لازم است.'
          : 'سرویس گوش‌به‌زنگ شروع نشد. برنامه را باز نگه دارید و دوباره امتحان کنید.'));
      }
    });

    const pollWakeStatus = async () => {
      const status = await getWakeWordStatusNative();
      if (!mounted) return;
      setWakeStatus(status);
      setIsWakeListening(status.state === 'listening' || status.state === 'preparing');
    };
    void pollWakeStatus();
    const statusTimer = window.setInterval(() => void pollWakeStatus(), 2500);

    return () => {
      mounted = false;
      window.clearInterval(statusTimer);
    };
  }, [wakeLoopEnabled, assistantName, onUpdateSettings, onStatusToast]);

  // Commands captured by the Android foreground listener are handed to the same
  // assistant pipeline. If Android paused the WebView in the background, the
  // pending command remains stored until the app resumes.
  useEffect(() => {
    if (!isNativeAndroid() || !wakeLoopEnabled) return;
    let disposed = false;
    let polling = false;
    const pollPendingCommand = async () => {
      if (disposed || polling || isBusy || isListeningOnce || isRecordingAudio) return;
      polling = true;
      try {
        const command = await consumePendingWakeCommandNative();
        if (!disposed && command) await executeUtterance(command, true);
      } finally {
        polling = false;
      }
    };
    void pollPendingCommand();
    const timer = window.setInterval(() => void pollPendingCommand(), 900);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [wakeLoopEnabled, executeUtterance, isBusy, isListeningOnce, isRecordingAudio]);

  const lastListenRetrySpokenAtRef = useRef(0);
  // In a live call a recognizer failure must not be silent: say so in
  // Persian (at most once per 30s so a broken mic cannot loop forever).
  const speakListenRetryOnce = () => {
    const now = Date.now();
    if (now - lastListenRetrySpokenAtRef.current < 30000) return;
    lastListenRetrySpokenAtRef.current = now;
    const text = `صدات رو واضح نگرفتم ${selfName} جان؛ دوباره بگو، گوشم با توئه.`;
    appendMessage('assistant', text);
    if (autoSpeakReplies) {
      void onSpeakText(text, `پاسخ ${assistantName}`, 'custom', {
        queue: true,
        requireComplete: true,
      }).catch(() => {});
    }
  };

  const handleListenOnce = async (silent = false) => {
    if (isListeningOnce) {
      manualListenRef.current = false;
      await stopListeningNative();
      webRecRef.current?.stop();
      setIsListeningOnce(false);
      return;
    }

    if (isSpeaking) {
      onStopSpeech();
    }

    if (isNativeAndroid()) {
      // Pause the background recognizer while the one-shot microphone session owns audio.
      if (wakeLoopEnabled) await stopNativeWakeWordService();
      // Set the ref before React runs the wake-loop effect cleanup.
      // listenOncePersianNative replaces the previous native recognizer itself.
      manualListenRef.current = true;
      setIsListeningOnce(true);
      try {
        await stopListeningNative();
        await new Promise((resolve) => window.setTimeout(resolve, 500));
        const res = await listenOncePersianNative();
        if (res.permissionRequired) {
          onStatusToast('لطفاً مجوز میکروفون را برای استفاده از دستیار صوتی تایید کنید.');
        } else if (res.ok && (res.transcripts?.length || res.transcript?.trim())) {
          // Android returns N-best Persian hypotheses. Prefer the hypothesis that
          // resolves to a real local contact for call commands instead of blindly
          // executing Google's first guess (which can turn "Zari" into another word).
          const alternatives = Array.from(new Set(
            (res.transcripts?.length ? res.transcripts : [res.transcript || ''])
              .map((value) => value.trim())
              .filter(Boolean)
          ));
          const context = {
            settings,
            deviceOwner,
            isOnline,
            syncedContacts,
            callers,
            morningMessage,
            pendingIntent,
          };
          const evaluated = alternatives.map((transcript) => ({
            transcript,
            result: parseOfflineAssistantCommand(transcript, context),
          }));
          const resolvedCalls = evaluated.filter(
            (item) => item.result?.action === 'make_call' && item.result.targetPhone
          );
          const resolvedPhones = new Set(resolvedCalls.map((item) => item.result?.targetPhone));
          if (resolvedPhones.size > 1) {
            const reply = 'دو برداشت متفاوت از نام مخاطب شنیدم. برای اینکه با شخص اشتباهی تماس نگیرم، لطفاً فقط نام مخاطب را دوباره و شمرده بگو.';
            appendMessage('assistant', reply);
            if (autoSpeakReplies) void onSpeakText(reply, `پاسخ ${assistantName}`, 'custom', {queue: true, requireComplete: true});
          } else if (resolvedCalls.length > 0) {
            await executeUtterance(resolvedCalls[0].transcript, true);
          } else {
            const callLike = evaluated.find((item) =>
              /(تماس بگیر|زنگ بزن|شماره بگیر|شماره‌گیری|تلفن بزن|تلفن کن)/.test(item.transcript)
            );
            const recognizedCommand = evaluated.find(
              (item) => item.result && item.result.action !== 'answer'
            );
            const selectedTranscript = (callLike || recognizedCommand || evaluated[0]).transcript;
            // A multi-reminder sentence is one request set: never chop it
            // into separate utterances (that lost day context and replies).
            const isMultiReminder = evaluated.some((item) => item.transcript === selectedTranscript && item.result?.action === 'add_reminders');
            const commands = isMultiReminder ? [selectedTranscript] : selectedTranscript
              .split(/(?:[،؛,]|\s+و سپس\s+|\s+بعدش\s+|\s+سپس\s+)/)
              .map(part => part.trim())
              .filter(part => part.length > 2)
              .slice(0, 4);
            if (commands.length > 1) {
              for (const command of commands) await executeUtterance(command, true);
            } else {
              await executeUtterance(selectedTranscript, true);
            }
          }
        } else if (res.error && res.errorCode !== 6 && res.errorCode !== 7) {
          onStatusToast(res.error);
          if (silent && callActiveRef.current) speakListenRetryOnce();
        } else if (!silent) {
          onStatusToast('صدایی واضح دریافت نشد؛ دوباره دکمه صحبت را بزنید یا دستور را تایپ کنید.');
        }
      } catch {
        onStatusToast('ارتباط با میکروفون برقرار نشد؛ دوباره تلاش کن.');
      } finally {
        manualListenRef.current = false;
        lastListenEndRef.current = Date.now();
        setIsListeningOnce(false);
        if (wakeLoopEnabled) window.setTimeout(() => void startNativeWakeWordService(assistantName), 1200);
      }
      return;
    }

    // Web Speech API fallback (Chrome / Edge / Android WebView)
    const win = window as unknown as {
      SpeechRecognition?: new () => WebSpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => WebSpeechRecognitionInstance;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      onStatusToast('مرورگر این دستگاه تشخیص گفتار وب ندارد؛ می‌توانید دستور را در کادر پایین تایپ کنید یا در APK صحبت کنید.');
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = 'fa-IR';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      webRecRef.current = rec;
      setIsListeningOnce(true);

      rec.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript?.trim() || '';
        setIsListeningOnce(false);
        if (transcript) {
          executeUtterance(transcript, true);
        }
      };
      rec.onerror = () => {
        setIsListeningOnce(false);
        onStatusToast('صدایی از میکروفون مرورگر دریافت نشد؛ دستور را تایپ یا مجوز میکروفون را بررسی کنید.');
      };
      rec.onend = () => {
        setIsListeningOnce(false);
      };
      rec.start();
    } catch {
      setIsListeningOnce(false);
      onStatusToast('امکان فعال‌سازی میکروفون مرورگر نبود.');
    }
  };

  listenOnceRef.current = handleListenOnce;

  // Live call: keep the conversation going turn by turn, like a phone call.
  useEffect(() => {
    if (!callActive || isBusy || isSpeaking || isListeningOnce) return;
    const t = window.setTimeout(() => {
      if (callActiveRef.current) void handleListenOnce(true);
    }, Math.max(500, 1600 - (Date.now() - lastListenEndRef.current)));
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [callActive, isBusy, isSpeaking, isListeningOnce, messages]);

  const startLiveCall = async () => {
    callActiveRef.current = true;
    setCallActive(true);
    if (wakeLoopEnabled) await stopNativeWakeWordService();
    const greet = selfName && selfName !== 'من' ? `سلام ${selfName} جان، من ${assistantName}م، گوشم با توئه؛ بگو چی کار کنم برات؟` : `سلام، من ${assistantName}م، گوشم با توئه؛ بگو چی کار کنم برات؟`;
    appendMessage('assistant', greet);
    if (autoSpeakReplies) {
      await onSpeakText(greet, `پاسخ ${assistantName}`, 'custom', {queue: true, requireComplete: true}).catch(() => {});
    }
  };

  const endLiveCall = async () => {
    callActiveRef.current = false;
    setCallActive(false);
    onStopSpeech();
    await stopListeningNative().catch(() => {});
    webRecRef.current?.stop();
    setIsListeningOnce(false);
    appendMessage('assistant', `تماس تموم شد ${selfName} جان، هر وقت خواستی دوباره زنگ بزن.`);
    if (wakeLoopEnabled) window.setTimeout(() => void startNativeWakeWordService(assistantName), 1200);
  };

  const handleSaveAssistantName = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = assistantNameDraft.trim() || 'رفیقو';
    onUpdateSettings({assistantName: cleaned});
    setNameSavedFlash(true);
    onStatusToast(`نام دستیار به «${cleaned}» تغییر کرد. از این به بعد با همین نام صدایش بزنید.`);
    window.setTimeout(() => setNameSavedFlash(false), 1800);
  };

  const handleToggleWakeWord = () => {
    const next = !wakeLoopEnabled;
    if (next && !isNativeAndroid()) {
      onStatusToast('حالت گوش‌به‌زنگ خودکار با صدا زدن نام دستیار در نسخه اندروید (APK) کار می‌کند.');
      return;
    }
    onUpdateSettings({assistantWakeWordEnabled: next});
    onStatusToast(
      next
        ? `در حال فعال‌کردن سرویس گوش‌به‌زنگ «${assistantName}» هستم؛ اعلان دائمی رفیقو نمایش داده می‌شود.`
        : 'گوش‌به‌زنگ خودکار دستیار خاموش شد (دکمه میکروفون همچنان فعال است).'
    );
  };

  const handleTextSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cmd = textInput.trim();
    if (!cmd) return;
    setTextInput('');
    executeUtterance(cmd, true);
  };

  const quickCommands: {label: string; command: string; icon: React.FC<{className?: string}>}[] = [
    {label: 'گزارش ۳۰ ثانیه‌ای روز', command: 'گزارش شروع روز را بخوان', icon: Sparkles},
    {label: '۵ عبارت انگلیسی امروز', command: '۵ عبارت انگلیسی امروز را بخوان', icon: GraduationCap},
    {label: 'خلاصه‌خوان و تمرین رشد', command: 'بخش رشد و خلاصه‌خوان را باز کن', icon: BookOpen},
    {label: 'حالت رانندگی', command: 'حالت رانندگی را باز کن', icon: Car},
    {label: 'ساعت و تاریخ', command: 'ساعت چنده؟', icon: Clock},
    {label: `پیامک به ${partnerOtherName}`, command: `به ${partnerOtherName} پیامک بده`, icon: MessageSquare},
    {label: `تماس با ${partnerOtherName}`, command: `با ${partnerOtherName} تماس بگیر`, icon: Phone},
    {label: 'قطع تماس', command: 'تماس را قطع کن', icon: PhoneOff},
    {label: 'آب‌وهوای امروز', command: 'آب و هوای امروز تهران چطوره؟', icon: Globe},
    {label: 'قیمت طلا و دلار', command: 'قیمت روز طلا و دلار امروز چنده؟', icon: Globe},
    {label: 'پادکست آرامش', command: 'پادکست آرامش و روانشناسی پخش کن', icon: Radio},
    {label: 'رادیو نواهنگ', command: 'رادیو نواهنگ بگذار', icon: Radio},
    {label: 'موزیک آرام', command: 'موزیک آرام بگذار', icon: Music2},
    {label: 'آلارم ۷ صبح', command: 'آلارم ساعت ۷ صبح بگذار', icon: AlarmClock},
    {label: 'چراغ قوه روشن', command: 'چراغ قوه را روشن کن', icon: Flashlight},
    {label: 'چراغ قوه خاموش', command: 'چراغ قوه را خاموش کن', icon: Flashlight},
    {label: 'وای‌فای و اینترنت', command: 'وای فای را باز کن', icon: Wifi},
    {label: 'نور صفحه زیاد', command: 'نور صفحه را زیاد کن', icon: Sun},
    {label: 'باز کردن واتساپ', command: 'واتساپ را باز کن', icon: AppWindow},
    {label: 'عکس بگیر', command: 'عکس بگیر', icon: Camera},
    {label: 'فیلم بگیر', command: 'فیلم بگیر', icon: Video},
    {
      label: isRecordingAudio ? 'توقف ضبط صدا' : 'ضبط صدا',
      command: isRecordingAudio ? 'ضبط صدا را متوقف کن' : 'صدا را ضبط کن',
      icon: isRecordingAudio ? Square : Mic,
    },
    {label: 'حالت سایلنت', command: 'گوشی را سایلنت کن', icon: BellOff},
    {label: 'حالت ویبره', command: 'گوشی را بگذار روی ویبره', icon: VolumeX},
    {label: 'حالت عادی صدا', command: 'گوشی را بگذار روی صدا', icon: Volume2},
    {label: 'صدا زیاد', command: 'صدا را زیاد کن', icon: Volume2},
  ];

  return (
    <div className={`rf-assistant-page ${showAssistantSettings ? 'rf-show-settings' : ''} ${keyboardOpen ? 'rf-keyboard-open' : ''}`}>
      {/* Identity & Name Customization */}
      <section className="luxury-card rf-assistant-hero">
        <div className="rf-assistant-identity flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="flex flex-col items-center text-center sm:flex-row sm:text-right gap-4">
            <RefighoCharacter
              name={assistantName}
              face={settings.assistantFace || 'mint'}
            photoUrl={assistantPhoto}
              mood={isListeningOnce ? 'listening' : isSpeaking ? 'speaking' : isBusy ? 'thinking' : nameSavedFlash ? 'happy' : 'idle'}
              size={104}
            />
            <div>
            <div className="rf-assistant-eyebrow flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <Sparkles className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <span>دستیار شخصی صوتی و هوشمند روی گوشی {selfName}</span>
            </div>
            <h1 className="mt-2 text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white text-balance">
              {selfName && selfName !== 'من' ? `سلام ${selfName} جان، من ${assistantName}م` : `سلام، من ${assistantName}م`}
            </h1>
            <p className="rf-assistant-desc mt-1 text-xs leading-6 text-slate-600 dark:text-slate-300 max-w-2xl">
              با صدای خودت یا تایپ فرمان بگو: ساعت چنده، به {partnerOtherName} پیامک بده، تماس بگیر یا قطع کن، عکس و فیلم بگیر، صدا ضبط کن، سایلنت/ویبره بگذار یا هر سوالی بپرس.
            </p>
            <p className="rf-assistant-status mt-2 text-xs font-bold text-emerald-700 dark:text-emerald-300" aria-live="polite">
              {liveExecutionStatus || (isListeningOnce ? 'دارم گوش می‌دم…' : isSpeaking ? 'دارم جواب می‌دم…' : isBusy ? 'بذار چک کنم، چند لحظه صبر کن…' : 'منتظر فرمان توام رفیق')}
            </p>
            </div>
          </div>

        </div>

        {/* Wake-word & Microphone Controls */}
        <div className="rf-assistant-actions mt-6 pt-5 border-t border-slate-100 dark:border-emerald-950/60 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="rf-primary-actions flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void handleListenOnce()}
              disabled={isBusy}
              className={`min-h-[64px] w-full sm:w-auto justify-center px-8 py-4 rounded-2xl font-extrabold text-base flex items-center gap-3 shadow-lg transition-colors cursor-pointer ${
                isListeningOnce
                  ? 'bg-amber-600 hover:bg-amber-700 text-white'
                  : 'bg-emerald-700 hover:bg-emerald-800 text-white'
              }`}
            >
              {isListeningOnce ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
              <span>
                {isListeningOnce
                  ? 'در حال گوش دادن... (برای توقف بزنید)'
                  : `صحبت با ${assistantName}`}
              </span>
            </button>
            {(isListeningOnce || isSpeaking) && (
              <div className="rf-speech-level mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800" aria-label="سطح صدای واقعی میکروفون">
                <div className="h-full rounded-full bg-teal-500 transition-[width] duration-100" style={{width: (isListeningOnce ? Math.max(5, Math.round(speechRms * 100)) : isSpeaking ? 45 : 0) + '%'}} />
              </div>
            )}

            <button
              type="button"
              onClick={() => void startLiveCall()}
              className="min-h-[64px] w-full sm:w-auto justify-center px-8 py-4 rounded-2xl font-extrabold text-base flex items-center gap-3 shadow-lg bg-teal-600 hover:bg-teal-700 text-white cursor-pointer"
            >
              <Phone className="w-5 h-5" />
              <span>تماس زنده با {assistantName}</span>
            </button>

            {isSpeaking && (
              <button
                type="button"
                onClick={onStopSpeech}
                className="rf-stop-chip min-h-[52px] px-4 rounded-xl bg-slate-900 dark:bg-slate-800 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer"
              >
                <Square className="w-4 h-4" />
                <span>توقف صحبت {assistantName}</span>
              </button>
            )}

            {isRecordingAudio && (
              <button
                type="button"
                onClick={() => executeUtterance('ضبط صدا را متوقف کن', true)}
                className="rf-stop-chip min-h-[52px] px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center gap-2 cursor-pointer"
              >
                <Square className="w-4 h-4" />
                <span>توقف و ذخیره ضبط صدا</span>
              </button>
            )}
          </div>

          <div className="rf-wake-wrap flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleToggleWakeWord}
              aria-label={wakeLoopEnabled ? `گوش‌به‌زنگ صدا زدن «${assistantName}» روشن است؛ برای خاموش کردن بزن` : `گوش‌به‌زنگ صدا زدن «${assistantName}» خاموش است؛ برای روشن کردن بزن`}
              title={wakeLoopEnabled ? `گوش‌به‌زنگ «${assistantName}» روشن است` : `گوش‌به‌زنگ «${assistantName}» خاموش است`}
              className={`rf-wake-toggle min-h-[44px] px-4 py-2.5 rounded-xl border text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer ${
                wakeLoopEnabled && wakeStatus.state === 'error'
                  ? 'border-rose-400 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200'
                  : wakeLoopEnabled
                    ? 'border-emerald-700 bg-emerald-50 text-emerald-900 dark:border-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-200'
                    : 'border-slate-200 dark:border-emerald-950 text-slate-700 dark:text-slate-300'
              }`}
            >
              <Mic className="w-4 h-4" />
              <span className="rf-wake-label">
                {wakeLoopEnabled
                  ? wakeStatus.state === 'error'
                    ? 'گوش‌به‌زنگ: خطا'
                    : wakeStatus.state === 'preparing'
                      ? 'آماده‌سازی…'
                      : 'گوش‌به‌زنگ'
                  : 'گوش‌به‌زنگ'}
              </span>
              <span className={`rf-wake-dot ${wakeLoopEnabled && wakeStatus.state !== 'error' ? 'is-on' : ''}`} aria-hidden="true" />
            </button>

          </div>
        </div>


        {wakeLoopEnabled && wakeStatus.state === 'error' && wakeStatus.error && (
          <div className="mt-3 rounded-xl border border-rose-300 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/30 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-rose-900 dark:text-rose-100">
            <span>{wakeStatus.error}</span>
            <button
              type="button"
              onClick={() => void startNativeWakeWordService(assistantName)}
              className="min-h-[36px] px-3 rounded-lg bg-rose-700 hover:bg-rose-800 text-white font-semibold shrink-0 cursor-pointer"
            >
              تلاش مجدد
            </button>
          </div>
        )}

        {nativeCaps.isNative && (!nativeCaps.microphone || !nativeCaps.sms || !nativeCaps.callPhone) && (
          <p className="mt-3 text-xs text-amber-700 dark:text-amber-400">
            نکته: برای اجرای کامل دستورات صوتی روی گوشی (میکروفون، تماس، پیامک، سایلنت)، در تب «تنظیم و نصب» دکمه اعطای مجوزهای اندروید را یک بار بزنید.
          </p>
        )}
      </section>

      {/* Pending Multi-Turn Call / SMS Confirmation Banner */}
      {pendingIntent && (
        <section className="rf-pending-banner rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800/70 p-4 sm:p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="text-sm text-amber-950 dark:text-amber-100 flex-1 space-y-2">
              {pendingIntent.type === 'awaiting_call_confirmation' ? (
                <>
                  <strong>بررسی نهایی تماس تلفنی</strong>
                  <div>مخاطب: <b>{pendingIntent.targetName}</b></div>
                  <div className="break-words">شماره: <b dir="ltr">{pendingIntent.targetPhone || 'نامشخص'}</b></div>
                  <div className="text-xs font-semibold">بگو «آره همین شماره‌ست» تا خودم تماس بگیرم؛ یا شماره درست رو بگو. دکمه هم هست.</div>
                </>
              ) : pendingIntent.type === 'awaiting_sms_confirmation' ? (
                <>
                  <strong>بررسی نهایی پیامک</strong>
                  <div>گیرنده: <b>{pendingIntent.targetName}</b></div>
                  <div className="break-words">شماره: <b dir="ltr">{pendingIntent.targetPhone || 'نامشخص'}</b></div>
                  <div className="whitespace-pre-wrap">متن پیام: «{pendingIntent.smsBody}»</div>
                  <div className="font-semibold">بگو «آره همین شماره‌ست» تا خودم بفرستم؛ یا شماره و متن درست رو بگو. دکمه هم هست.</div>
                </>
              ) : pendingIntent.type === 'awaiting_sms_body' ? (
                <>
                  <strong>در انتظار متن پیامک به {pendingIntent.targetName}:</strong>{' '}
                  متن پیامک را بگو یا تایپ کن؛ قبل از ارسال تأیید نهایی می‌گیری.
                </>
              ) : pendingIntent.type === 'awaiting_link_choice' ? (
                <>
                  <strong>کدوم رو باز کنم؟</strong>{' '}
                  فقط شماره یا آیدی گزینه درست رو بگو تا همونو باز کنم:
                  {(pendingIntent.linkOptions || []).map((option, i) => (
                    <div key={option.url}>{i + 1}) <b dir="ltr">{option.label}</b></div>
                  ))}
                </>
              ) : pendingIntent.type === 'awaiting_search_query' ? (
                <>
                  <strong>در انتظار موضوع جستجو در اینترنت:</strong>{' '}
                  موضوع یا سوال مورد نظرتان را بگویید یا بنویسید تا الان در اینترنت جستجو کنم.
                </>
              ) : (
                <>
                  <strong>در انتظار نام مخاطب برای پیامک:</strong> نام شخص مورد نظر را بگویید یا بنویسید.
                </>
              )}
            </div>
            <div className="flex flex-wrap sm:flex-col gap-2 shrink-0">
              {pendingIntent.type === 'awaiting_call_confirmation' && (
                <>
                  <button
                    type="button"
                    onClick={() => executeUtterance('تأیید تماس', false)}
                    className="min-h-[44px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer"
                  >
                    تأیید و برقراری تماس
                  </button>
                </>
              )}
              {pendingIntent.type === 'awaiting_sms_confirmation' && (
                <button
                  type="button"
                  onClick={() => executeUtterance('تأیید ارسال پیامک', false)}
                  className="min-h-[44px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer"
                >
                  تأیید و ارسال
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const isCall = pendingIntent.type === 'awaiting_call_confirmation';
                  const isSearch = pendingIntent.type === 'awaiting_search_query' || pendingIntent.type === 'awaiting_link_choice';
                  setPendingIntent(null);
                  appendMessage(
                    'assistant',
                    isCall ? 'تماس لغو شد و شماره‌گیری انجام نمی‌شود.' : pendingIntent.type === 'awaiting_link_choice' ? 'باشه، هیچ صفحه‌ای باز نمی‌کنم.' : isSearch ? 'جستجو لغو شد.' : 'ارسال پیامک لغو شد.'
                  );
                }}
                className="min-h-[44px] px-4 rounded-xl border border-amber-400 dark:border-amber-700 text-xs font-semibold text-amber-900 dark:text-amber-200 cursor-pointer shrink-0"
              >
                {pendingIntent.type === 'awaiting_call_confirmation'
                  ? 'لغو تماس'
                  : pendingIntent.type === 'awaiting_link_choice'
                    ? 'هیچ‌کدوم'
                    : pendingIntent.type === 'awaiting_search_query'
                      ? 'لغو جستجو'
                      : 'لغو پیامک'}
              </button>
            </div>
          </div>
        </section>
      )}


      {/* Main Split: Conversation + Quick Commands */}
      <div className="rf-assistant-body">
        {/* Chat & Command Input */}
        <section className="luxury-card rf-assistant-chat">
          <div className="rf-assistant-messages" ref={messagesRef}>
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex ${msg.sender === 'user' ? 'justify-start' : 'justify-end'}`}
              >
                <div
                  className={`max-w-[90%] rounded-2xl px-4 py-3 text-sm leading-7 ${
                    msg.sender === 'user'
                      ? 'bg-emerald-700 text-white'
                      : 'bg-slate-50 dark:bg-[#0E1715] border border-slate-200/80 dark:border-emerald-950/70 text-slate-900 dark:text-slate-100'
                  }`}
                >
                  <p>{msg.text}</p>

                  {msg.downloadUrl && (
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => handleDownloadLink(msg.downloadUrl!, msg.downloadTitle)}
                        className="min-h-[40px] px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>دانلود در گوشی</span>
                      </button>
                      <a
                        href={msg.downloadUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => {
                          if (isNativeAndroid() && msg.downloadUrl) {
                            e.preventDefault();
                            void openExternalUrlNative(msg.downloadUrl);
                          }
                        }}
                        className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-300 dark:border-emerald-800 text-slate-800 dark:text-slate-100 text-xs font-semibold flex items-center gap-1.5"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>باز کردن لینک</span>
                      </a>
                    </div>
                  )}

                  <div
                    className={`mt-1.5 flex items-center justify-between gap-3 text-[11px] ${
                      msg.sender === 'user' ? 'text-emerald-100' : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span>{msg.sender === 'user' ? selfName : assistantName}</span>
                      {msg.sender === 'assistant' && (
                        <button
                          type="button"
                          onClick={() => void onSpeakText(msg.text, `پاسخ ${assistantName}`, 'custom', {replace: true, requireComplete: true})}
                          title="خواندن دستی این پاسخ با صدای فارسی"
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-slate-200 dark:border-emerald-900 bg-white dark:bg-[#121E1C] text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 cursor-pointer"
                        >
                          <Volume2 className="w-3 h-3" />
                          <span>خواندن</span>
                        </button>
                      )}
                    </div>
                    {msg.action && ACTION_LABELS[msg.action] && (
                      <span className="font-medium text-emerald-700 dark:text-emerald-400">
                        · {ACTION_LABELS[msg.action]}
                      </span>
                    )}
                    <span>{msg.timestamp}</span>
                  </div>
                </div>
              </div>
            ))}
            <div ref={chatEndRef} />
          </div>

        {/* Quick Command Buttons */}
        <div className={`rf-assistant-quick ${showQuick ? 'rf-open' : ''}`}>
          <button type="button" onClick={() => setShowQuick(v => !v)} aria-expanded={showQuick} className="rf-quick-toggle">
            <Sparkles className="w-4 h-4" aria-hidden="true" />
            <span>{showQuick ? 'بستن دستورهای فوری' : 'دستورهای فوری'}</span>
            <span className="rf-quick-chevron" aria-hidden="true">{showQuick ? '⌃' : '⌄'}</span>
          </button>

          <div className="rf-quick-grid">
            {quickCommands.map((qc) => {
              const Icon = qc.icon;
              return (
                <button
                  key={qc.label}
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    // This safety-critical quick control must bypass AI intent inference.
                    // Otherwise a model response can accidentally invert a direct brightness command.
                    if (qc.label === 'نور صفحه زیاد' && isNativeAndroid()) {
                      void executeDeviceActionNative({action: 'brightness_up'})
                        .then((res) => onStatusToast(
                          res.message || (res.ok ? 'روشنایی صفحه افزایش یافت.' : 'افزایش روشنایی انجام نشد.')
                        ))
                        .catch(() => onStatusToast('افزایش روشنایی صفحه انجام نشد.'));
                      return;
                    }
                    void executeUtterance(qc.command, true);
                  }}
                  className="min-h-[46px] px-3 py-2.5 rounded-xl border border-slate-200 dark:border-emerald-950/80 hover:border-emerald-600 dark:hover:border-emerald-700 bg-slate-50/70 dark:bg-[#0E1715] text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-2 text-right transition-colors cursor-pointer"
                >
                  <Icon className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  <span className="truncate">{qc.label}</span>
                </button>
              );
            })}
          </div>
        </div>

          <form ref={chatFormRef} onSubmit={handleTextSubmit} className="rf-chat-form flex gap-2 pt-2 border-t border-slate-100 dark:border-emerald-950/60">
            <input
              type="text"
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              onFocus={() => {
                inputFocusedRef.current = true;
                setShowQuick(false);
                setKeyboardOpen(true);
              }}
              onBlur={() => window.setTimeout(() => {
                if (document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') {
                  inputFocusedRef.current = false;
                  setKeyboardOpen(false);
                }
              }, 150)}
              placeholder={
                pendingIntent?.type === 'awaiting_sms_body'
                  ? `متن پیامک به ${pendingIntent.targetName} را بنویسید...`
                  : pendingIntent?.type === 'awaiting_search_query'
                    ? 'موضوع مورد نظر برای جستجو در اینترنت را بنویسید...'
                    : `مثلاً: ${assistantName} ساعت چنده؟ یا به ${partnerOtherName} پیامک بده...`
              }
              className="rf-chat-input flex-1 min-w-0 min-h-[46px] rounded-xl border border-slate-200 dark:border-emerald-950 bg-slate-50 dark:bg-[#0D1614] px-3.5 text-base text-slate-900 dark:text-white focus:outline-none focus:border-emerald-700"
            />
            <button
              type="button"
              onClick={() => void handleListenOnce()}
              title="ویس بفرست؛ حرفت به متن تبدیل می‌شود"
              aria-label="ویس بفرست؛ حرفت به متن تبدیل می‌شود"
              className={`rf-voice-button min-h-[46px] px-4 rounded-xl text-white text-sm font-semibold flex items-center gap-1.5 cursor-pointer shrink-0 ${isListeningOnce ? 'bg-amber-600' : 'bg-teal-600 hover:bg-teal-700'}`}
            >
              <Mic className="w-5 h-5" />
            </button>
            <button
              type="submit"
              disabled={isBusy || !textInput.trim()}
              className="min-h-[46px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-sm font-semibold flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Send className="w-4 h-4" />
              <span>اجرا</span>
            </button>
          </form>
        </section>
      </div>

      {callActive && (
        <div className="rf-live-call fixed inset-0 z-[90] flex flex-col items-center justify-between gap-3 overflow-hidden bg-[#04121f]/97 px-5 py-5 text-white" role="dialog" aria-label="تماس زنده با دستیار">
          <div className="text-center">
            <p className="text-sm text-teal-300 font-bold">{assistantName} · تماس زنده</p>
            <p className="mt-1 text-xs text-slate-300">
              {liveExecutionStatus || (isListeningOnce ? 'دارم گوش می‌دم…' : isSpeaking ? 'دارم جواب می‌دم…' : isBusy ? 'بذار چک کنم، چند لحظه صبر کن…' : 'متصل شدیم، بگو رفیق')}
              {' · '}{toPersianDigits(`${String(Math.floor(callSeconds / 60)).padStart(2, '0')}:${String(callSeconds % 60).padStart(2, '0')}`)}
            </p>
          </div>
          <RefighoCharacter
            name={assistantName}
            face={settings.assistantFace || 'mint'}
            photoUrl={assistantPhoto}
            mood={isListeningOnce ? 'listening' : isSpeaking ? 'speaking' : isBusy ? 'thinking' : 'idle'}
            size={148}
          />
          <div className="rf-live-call-messages w-full max-w-md min-h-0 flex-1 space-y-2 overflow-y-auto">
            {messages.slice(-4).map((msg) => (
              <div key={msg.id} className={`rounded-2xl px-4 py-2.5 text-sm leading-7 ${msg.sender === 'user' ? 'bg-teal-700/80 mr-8' : 'bg-white/10 ml-8'}`}>
                <span className="block text-[11px] opacity-70">{msg.sender === 'user' ? selfName : assistantName}</span>
                {msg.text}
              </div>
            ))}
            <div ref={chatEndRef} />
          </div>
          <form onSubmit={handleTextSubmit} className="rf-live-call-form flex w-full max-w-md gap-2">
            <input
              type="text"
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              onFocus={() => {
                inputFocusedRef.current = true;
                setKeyboardOpen(true);
              }}
              onBlur={() => window.setTimeout(() => {
                if (document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') {
                  inputFocusedRef.current = false;
                  setKeyboardOpen(false);
                }
              }, 150)}
              placeholder="یا اینجا بنویس…"
              className="flex-1 min-w-0 min-h-[48px] rounded-2xl border border-white/20 bg-white/10 px-4 text-base text-white placeholder:text-slate-400 focus:outline-none"
            />
            <button type="submit" disabled={isBusy || !textInput.trim()} className="min-h-[48px] px-4 rounded-2xl bg-teal-600 disabled:opacity-50 text-white text-sm font-bold cursor-pointer">بفرست</button>
          </form>
          <div className="rf-live-call-controls flex items-center gap-6">
            <button
              type="button"
              onClick={() => void handleListenOnce()}
              title="ویس بفرست"
              className={`flex h-16 w-16 items-center justify-center rounded-full text-white shadow-lg cursor-pointer ${isListeningOnce ? 'bg-amber-500' : 'bg-teal-500'}`}
            >
              <Mic className="w-7 h-7" />
            </button>
            <button
              type="button"
              onClick={() => void endLiveCall()}
              title="قطع تماس"
              className="flex h-16 w-16 items-center justify-center rounded-full bg-rose-600 text-white shadow-lg cursor-pointer"
            >
              <PhoneOff className="w-7 h-7" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
