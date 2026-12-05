import React, {useEffect, useMemo, useState} from 'react';
import {
  ArrowRightLeft,
  Bell,
  Brain,
  Briefcase,
  CalendarCheck,
  CalendarHeart,
  Car,
  Check,
  FileText,
  Flame,
  GraduationCap,
  Handshake,
  KeyRound,
  Pause,
  Pill,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  ShoppingBag,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  Wallet,
  Wrench,
} from 'lucide-react';
import {
  formatJalaliFull,
  getDayPart,
  getLastNDaysKeys,
  getTodayKey,
  toPersianDigits,
  VOICE_PERSONAS,
} from '../data/persianLibrary';
import {buildDailyBriefingText, fetchQuickWeatherBrief} from '../services/dailyBriefing';
import {playSoftChime} from '../services/speechEngine';
import type {
  BillReminderItem,
  DeviceOwner,
  ExpenseEntry,
  GoalCategory,
  GoalItem,
  GoalScope,
  HabitItem,
  HomeChoreItem,
  MealPlanEntry,
  MedicationItem,
  MorningMessage,
  OwnerRole,
  PackingItem,
  PackingTemplateId,
  PartnerAlertMode,
  PersonalityFocusId,
  QuickVaultNote,
  ShoppingCategory,
  ShoppingItem,
  ScheduledAnnouncement,
  SpecialEventItem,
  SpecialEventKind,
  TimeBlock,
  TodaySubSection,
  VoiceName,
} from '../types/app';
import {adaptTextForDevice} from '../utils/deviceIdentity';
import {
  CoupleSettlementPanel,
  HomeMaintenancePanel,
  PackingChecklistPanel,
  SpecialEventsPanel,
} from './ExtendedToolsView';
import {
  DailyEnglishPanel,
  PersonalityGrowthPanel,
  TextSummarizerPanel,
} from './GrowthCoachView';
import {
  BillsAndServicesPanel,
  MealPlannerPanel,
  MedicationTrackerPanel,
  QuickVaultPanel,
} from './LifeToolsView';
import {ExpenseTrackerPanel, ShoppingChecklistPanel} from './PracticalToolsView';
import {ReminderCenter} from './ReminderCenter';
import {TodayEssentials} from './TodayEssentials';
import {UnifiedTodayFeed} from './UnifiedTodayFeed';

interface TodayViewProps {
  goals: GoalItem[];
  habits: HabitItem[];
  shoppingItems: ShoppingItem[];
  expenses: ExpenseEntry[];
  monthlyBudget: number;
  bills: BillReminderItem[];
  schedules: ScheduledAnnouncement[];
  notifPermission: NotificationPermission;
  keepAliveActive: boolean;
  backgroundKeepAlive: boolean;
  autoOpenMorning: boolean;
  defaultVoiceForReminder: VoiceName;
  meds: MedicationItem[];
  meals: MealPlanEntry[];
  vaultNotes: QuickVaultNote[];
  packingItems: PackingItem[];
  specialEvents: SpecialEventItem[];
  homeChores: HomeChoreItem[];
  learnedEnglishIds: string[];
  personalityFocus: PersonalityFocusId;
  completedExercisesToday: string[];
  activeSubSection: TodaySubSection;
  onChangeSubSection: (section: TodaySubSection) => void;
  morningMessage: MorningMessage;
  isOnline: boolean;
  isSpeaking: boolean;
  speechSourceLabel: string;
  myName: string;
  partnerName: string;
  deviceOwner: DeviceOwner;
  defaultVoice: VoiceName;
  weatherCity: string;
  weatherRefreshMinutes: 30 | 60;
  onChangeDefaultVoice: (voice: VoiceName) => void;
  onAddGoal: (goal: Omit<GoalItem, 'id' | 'createdAt' | 'completed' | 'dateKey'>) => void;
  onToggleGoal: (id: string) => void;
  onDeleteGoal: (id: string) => void;
  onEditGoal: (id:string,title:string)=>void;
  onCarryOverPastGoals: () => void;
  onToggleHabitDate: (habitId: string, dateKey: string) => void;
  onAddHabit: (title: string, owner: OwnerRole) => void;
  onDeleteHabit: (id: string) => void;
  onAddShoppingItem: (title: string, category?: ShoppingCategory, note?: string, quantity?: number) => void;
  onAddShoppingItems: (titles: string[], category?: ShoppingCategory, note?: string) => void;
  onToggleShoppingItem: (id: string) => void;
  onDeleteShoppingItem: (id: string) => void;
  onEditShoppingItem: (id:string, patch:{title:string;detail:string})=>void;
  onClearCheckedShopping: () => void;
  isSpacePaired?: boolean;
  autoAlertShoppingOnAdd?: boolean;
  onToggleAutoAlertShoppingOnAdd?: (enabled: boolean) => void;
  onSendShoppingAlert?: (mode: PartnerAlertMode) => void;
  onTestLocalShoppingAlert?: (mode: PartnerAlertMode) => void;
  onUpdateBudget: (amount: number) => void;
  onAddExpense: (entry: Omit<ExpenseEntry, 'id' | 'createdAt' | 'dateKey'>) => void;
  onDeleteExpense: (id: string) => void;
  onEditExpense: (id:string, patch:{title:string;detail:string;amount:number})=>void;
  onAddBill: (bill: Omit<BillReminderItem, 'id' | 'createdAt' | 'paid'>) => void;
  onToggleBillPaid: (id: string, logAsExpense: boolean) => void;
  onDeleteBill: (id: string) => void;
  onEditBill: (id:string, patch:{title:string;detail:string;amount:number})=>void;
  onUpdateSettings: (patch: Partial<import('../types/app').AppSettings>) => void;
  onRequestNotificationPermission: () => void;
  onToggleKeepAlive: (enabled: boolean) => void;
  onAddSchedule: (schedule: Omit<ScheduledAnnouncement, 'id'>) => void;
  onToggleSchedule: (id: string) => void;
  onUpdateSchedule: (id: string, patch: Partial<ScheduledAnnouncement>) => void;
  onDeleteSchedule: (id: string) => void;
  onTestSchedule: (schedule: ScheduledAnnouncement) => void;
  onDownloadScheduleAlarm: (schedule: ScheduledAnnouncement) => Promise<void>;
  onAddMed: (item: Omit<MedicationItem, 'id' | 'createdAt' | 'takenDates'>) => void;
  onToggleMedTakenToday: (id: string) => void;
  onToggleMedEnabled: (id: string) => void;
  onDeleteMed: (id: string) => void;
  onEditMed: (id:string,patch:{title:string;detail:string})=>void;
  onSaveMealDay: (entry: MealPlanEntry) => void;
  onAddVaultNote: (item: Omit<QuickVaultNote, 'id' | 'createdAt'>) => void;
  onDeleteVaultNote: (id: string) => void;
  onEditVaultNote: (id:string, patch:{title:string;detail:string})=>void;
  onAddPackingItem: (title: string, template: PackingTemplateId, owner: OwnerRole) => void;
  onAddPackingPreset: (template: PackingTemplateId) => void;
  onTogglePackingItem: (id: string) => void;
  onDeletePackingItem: (id: string) => void;
  onEditPackingItem: (id:string,title:string)=>void;
  onSendPackingToShopping: (titles: string[]) => void;
  onAddSpecialEvent: (input: {
    title: string;
    kind: SpecialEventKind;
    jalaliMonth: number;
    jalaliDay: number;
    owner: OwnerRole;
    note?: string;
  }) => void;
  onDeleteSpecialEvent: (id: string) => void;
  onEditSpecialEvent: (id:string,patch:{title:string;detail:string})=>void;
  onCreateWishMessage: (event: SpecialEventItem) => void;
  onAddChore: (input: {title: string; area: string; intervalDays: number; owner: OwnerRole}) => void;
  onMarkChoreDoneToday: (id: string) => void;
  onDeleteChore: (id: string) => void;
  onEditChore: (id:string,patch:{title:string;detail:string})=>void;
  onToggleEnglishLearned: (id: string) => void;
  onSpeakDailyEnglish: () => void;
  onChangePersonalityFocus: (focus: PersonalityFocusId) => void;
  onToggleExerciseDone: (exerciseId: string) => void;
  onAskRecipe: (dishName: string) => void;
  onOpenDriveMode: () => void;
  onCycleOfflineMessage: () => void;
  onGenerateAiMessage: () => Promise<void>;
  isGeneratingAi: boolean;
  onSpeakText: (text: string, title: string, category: 'morning' | 'energy' | 'custom') => void;
  onStopSpeech: () => void;
  onStatusToast?: (msg: string) => void;
}

const CATEGORY_LABELS: Record<GoalCategory, string> = {
  purpose: 'هدفمندی',
  work: 'کار و پروژه',
  health: 'سلامتی',
  relationship: 'رابطه ما',
  growth: 'رشد فردی',
};

const TIME_BLOCK_LABELS: Record<TimeBlock, string> = {
  morning: 'صبح',
  afternoon: 'ظهر و عصر',
  evening: 'شب',
};

export const TodayView: React.FC<TodayViewProps> = ({
  goals,
  habits,
  shoppingItems,
  expenses,
  monthlyBudget,
  bills,
  schedules,
  notifPermission,
  keepAliveActive,
  backgroundKeepAlive,
  autoOpenMorning,
  defaultVoiceForReminder,
  meds,
  meals,
  vaultNotes,
  packingItems,
  specialEvents,
  homeChores,
  learnedEnglishIds,
  personalityFocus,
  completedExercisesToday,
  activeSubSection,
  onChangeSubSection,
  morningMessage,
  isOnline,
  isSpeaking,
  speechSourceLabel,
  myName,
  partnerName,
  deviceOwner,
  defaultVoice,
  weatherCity,
  weatherRefreshMinutes,
  onChangeDefaultVoice,
  onAddGoal,
  onToggleGoal,
  onDeleteGoal,
  onEditGoal,
  onCarryOverPastGoals,
  onToggleHabitDate,
  onAddHabit,
  onDeleteHabit,
  onAddShoppingItem,
  onAddShoppingItems,
  onToggleShoppingItem,
  onDeleteShoppingItem,
  onEditShoppingItem,
  onClearCheckedShopping,
  isSpacePaired,
  autoAlertShoppingOnAdd,
  onToggleAutoAlertShoppingOnAdd,
  onSendShoppingAlert,
  onTestLocalShoppingAlert,
  onUpdateBudget,
  onAddExpense,
  onDeleteExpense,
  onEditExpense,
  onAddBill,
  onToggleBillPaid,
  onDeleteBill,
  onEditBill,
  onUpdateSettings,
  onRequestNotificationPermission,
  onToggleKeepAlive,
  onAddSchedule,
  onToggleSchedule,
  onUpdateSchedule,
  onDeleteSchedule,
  onTestSchedule,
  onDownloadScheduleAlarm,
  onAddMed,
  onToggleMedTakenToday,
  onToggleMedEnabled,
  onDeleteMed,
  onEditMed,
  onSaveMealDay,
  onAddVaultNote,
  onDeleteVaultNote,
  onEditVaultNote,
  onAddPackingItem,
  onAddPackingPreset,
  onTogglePackingItem,
  onDeletePackingItem,
  onEditPackingItem,
  onSendPackingToShopping,
  onAddSpecialEvent,
  onDeleteSpecialEvent,
  onEditSpecialEvent,
  onCreateWishMessage,
  onAddChore,
  onMarkChoreDoneToday,
  onDeleteChore,
  onEditChore,
  onToggleEnglishLearned,
  onSpeakDailyEnglish,
  onChangePersonalityFocus,
  onToggleExerciseDone,
  onAskRecipe,
  onOpenDriveMode,
  onCycleOfflineMessage,
  onGenerateAiMessage,
  isGeneratingAi,
  onSpeakText,
  onStopSpeech,
  onStatusToast,
}) => {
  const selfName = deviceOwner === 'zari' ? partnerName : myName;
  const otherName = deviceOwner === 'zari' ? myName : partnerName;
  const orderedPair = `${selfName} و ${otherName}`;
  const identityCtx = {myName, partnerName};
  const adaptedMorningTitle = adaptTextForDevice(morningMessage.title, identityCtx, deviceOwner);
  const adaptedMorningBody = adaptTextForDevice(morningMessage.message, identityCtx, deviceOwner);
  const adaptedAffirmation = adaptTextForDevice(morningMessage.affirmation, identityCtx, deviceOwner);
  const adaptedEnergyTip = adaptTextForDevice(morningMessage.energyTip, identityCtx, deviceOwner);
  const todayKey = getTodayKey();
  const jalaliToday = useMemo(() => formatJalaliFull(new Date()), []);
  const dayPart = getDayPart();
  const last7Days = useMemo(() => getLastNDaysKeys(7), []);

  const [shoppingMealsTab, setShoppingMealsTab] = useState<'shopping' | 'meals' | 'packing' | 'chores'>('shopping');
  const [financeBillsTab, setFinanceBillsTab] = useState<'expenses' | 'bills' | 'settlement'>('expenses');
  const [healthVaultTab, setHealthVaultTab] = useState<'meds' | 'events' | 'vault'>('meds');
  const [growthLabTab, setGrowthLabTab] = useState<'english' | 'summarizer' | 'personality'>('english');
  const [briefingText, setBriefingText] = useState('');
  const [briefingLoading, setBriefingLoading] = useState(false);

  const [ownerFilter, setOwnerFilter] = useState<'all' | OwnerRole>('all');
  const [scopeFilter, setScopeFilter] = useState<'all' | GoalScope>('all');
  const [goalTitle, setGoalTitle] = useState('');
  const [goalOwner, setGoalOwner] = useState<OwnerRole>('both');
  const [goalScope, setGoalScope] = useState<GoalScope>('home');
  const [goalCategory, setGoalCategory] = useState<GoalCategory>('purpose');
  const [goalBlock, setGoalBlock] = useState<TimeBlock>('morning');
  const [goalPriority, setGoalPriority] = useState<'high' | 'normal'>('high');
  const [goalReminderTime, setGoalReminderTime] = useState('');

  const [habitTitle, setHabitTitle] = useState('');
  const [habitOwner, setHabitOwner] = useState<OwnerRole>('both');

  const todayExpenseTotal = useMemo(
    () => expenses.filter((e) => e.dateKey === todayKey).reduce((s, e) => s + e.amount, 0),
    [expenses, todayKey]
  );
  const monthPrefix = todayKey.slice(0, 7);
  const monthExpenseTotal = useMemo(
    () => expenses.filter((e) => e.dateKey.startsWith(monthPrefix)).reduce((s, e) => s + e.amount, 0),
    [expenses, monthPrefix]
  );

  const handlePlaySmartBriefing = async () => {
    setBriefingLoading(true);
    const mode = new Date().getHours() >= 17 ? 'evening' : 'morning';
    const weatherSummary = isOnline && mode === 'morning' ? await fetchQuickWeatherBrief(weatherCity) : '';
    const text = buildDailyBriefingText({
      mode,
      selfName,
      partnerName: otherName,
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
    setBriefingText(text);
    setBriefingLoading(false);
    onSpeakText(text, mode === 'morning' ? 'گزارش شروع روز' : 'جمع‌بندی ۳۰ ثانیه‌ای شب', 'custom');
  };

  // Focus timer (25 min focus / 5 min break)
  const [timerMode, setTimerMode] = useState<'focus' | 'break'>('focus');
  const [secondsLeft, setSecondsLeft] = useState(25 * 60);
  const [timerRunning, setTimerRunning] = useState(false);

  useEffect(() => {
    if (!timerRunning) return;
    const interval = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          playSoftChime('chime');
          const finishText =
            timerMode === 'focus'
              ? 'آفرین! زمان تمرکز بیست و پنج دقیقه‌ای به پایان رسید. حالا پنج دقیقه استراحت کنید.'
              : 'استراحت تمام شد. با انرژی تازه به سراغ قدم بعدی برویم.';
          onSpeakText(finishText, 'اعلام پایان تایمر', 'energy');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [timerRunning, timerMode, onSpeakText]);

  const switchTimerMode = (mode: 'focus' | 'break') => {
    setTimerRunning(false);
    setTimerMode(mode);
    setSecondsLeft(mode === 'focus' ? 25 * 60 : 5 * 60);
  };

  const inferScope = (g: GoalItem): GoalScope => g.scope ?? (g.category === 'work' ? 'work' : 'home');

  const todayGoals = useMemo(() => {
    return goals
      .filter((g) => g.dateKey === todayKey)
      .filter((g) => (ownerFilter === 'all' ? true : g.owner === ownerFilter))
      .filter((g) => (scopeFilter === 'all' ? true : inferScope(g) === scopeFilter));
  }, [goals, todayKey, ownerFilter, scopeFilter]);

  const allTodayGoals = useMemo(() => goals.filter((g) => g.dateKey === todayKey), [goals, todayKey]);
  const pastUncompletedGoals = useMemo(
    () => goals.filter((g) => g.dateKey < todayKey && !g.completed),
    [goals, todayKey]
  );
  const completedCount = allTodayGoals.filter((g) => g.completed).length;
  const totalCount = allTodayGoals.length;
  const progressPct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  const handleSpeakTodayGoals = () => {
    const remaining = allTodayGoals.filter((g) => !g.completed);
    if (remaining.length === 0) {
      onSpeakText('آفرین! تمام برنامه‌های ثبت‌شده امروز انجام شده‌اند.', 'وضعیت برنامه‌های امروز', 'custom');
      return;
    }
    const text = `برای امروز ${toPersianDigits(remaining.length)} کار باقی مانده است: ${remaining
      .slice(0, 10)
      .map((g, idx) => `${toPersianDigits(idx + 1)}، ${g.title}`)
      .join('؛ ')}.`;
    onSpeakText(text, 'مرور صوتی برنامه‌های امروز', 'custom');
  };

  const ownerLabel = (owner: OwnerRole) => {
    if (owner === 'man') return myName;
    if (owner === 'zari') return partnerName;
    return orderedPair;
  };

  const handleGoalSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!goalTitle.trim()) return;
    onAddGoal({
      title: goalTitle.trim(),
      owner: goalOwner,
      scope: goalScope,
      category: goalCategory,
      timeBlock: goalBlock,
      priority: goalPriority,
      reminderTime: goalReminderTime.trim() || undefined,
      reminderVoice: goalReminderTime.trim() ? defaultVoice : undefined,
    });
    setGoalTitle('');
    setGoalReminderTime('');
  };

  const handleHabitSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!habitTitle.trim()) return;
    onAddHabit(habitTitle.trim(), habitOwner);
    setHabitTitle('');
  };

  const greetingTitle =
    dayPart === 'morning'
      ? `صبح بخیر، ${orderedPair}`
      : dayPart === 'midday'
        ? `روز بخیر، ${orderedPair}`
        : `شب بخیر، ${orderedPair}`;

  const fullMorningAudioText = `${adaptedMorningTitle}. ${adaptedMorningBody} جمله تاکیدی امروز: ${adaptedAffirmation}. پیشنهاد انرژی: ${adaptedEnergyTip}`;

  const mins = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const secs = String(secondsLeft % 60).padStart(2, '0');

  return (
    <div className="refigho-page refigho-page--today space-y-6">
      <section className="relative isolate overflow-hidden rounded-[2rem] border border-violet-300/20 bg-[#070711] text-white shadow-[0_24px_80px_rgba(42,22,110,.35)]" dir="rtl">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-80" style={{background:'radial-gradient(ellipse at 18% 12%, rgba(91,75,255,.42), transparent 34%), radial-gradient(ellipse at 88% 62%, rgba(139,54,255,.24), transparent 38%), linear-gradient(135deg,#090914 0%,#11102a 52%,#070711 100%)'}} />
        <div aria-hidden="true" className="pointer-events-none absolute -left-16 top-12 h-64 w-64 rounded-full border border-violet-300/20 shadow-[0_0_70px_rgba(124,87,255,.24)]" />
        <div aria-hidden="true" className="pointer-events-none absolute -left-8 top-20 h-48 w-48 rounded-full border border-indigo-200/20" />
        <div className="relative p-5 sm:p-8">
          <div className="flex items-center justify-between gap-3 text-[10px] font-semibold tracking-[.24em] text-violet-200/75">
            <span>REFIGHO · PERSONAL AI</span>
            <span className="flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 tracking-normal"><i className={`h-1.5 w-1.5 rounded-full ${isOnline ? 'bg-emerald-400' : 'bg-amber-400'}`} />{isOnline ? 'ONLINE' : 'OFFLINE'}</span>
          </div>
          <div className="grid min-h-[250px] grid-cols-1 items-center gap-5 py-8 sm:grid-cols-[1.1fr_.9fr] sm:py-10">
            <div className="relative z-10">
              <div className="mb-3 text-xs font-medium text-violet-200/70">{jalaliToday}</div>
              <h1 className="text-3xl font-black leading-tight tracking-tight sm:text-5xl">{greetingTitle}</h1>
              <p className="mt-3 max-w-md text-sm leading-7 text-slate-300 sm:text-base">رفیقو؛ مرکز هوشمند زندگی و همراهی روزانه‌ات.</p>
              <button type="button" onClick={() => isSpeaking ? onStopSpeech() : onSpeakText(fullMorningAudioText, adaptedMorningTitle, 'morning')}
                className="mt-6 inline-flex min-h-12 items-center gap-3 rounded-xl border border-violet-300/30 bg-violet-500/15 px-5 text-sm font-bold text-white shadow-[0_0_30px_rgba(124,87,255,.2)] transition hover:bg-violet-500/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-300">
                {isSpeaking ? <Square className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                {isSpeaking ? 'توقف گزارش' : 'گزارش هوشمند امروز'} <span className="text-violet-200">↗</span>
              </button>
            </div>
            <div className="relative mx-auto flex aspect-square w-full max-w-[260px] items-center justify-center">
              <div className="absolute inset-[8%] rounded-full border border-violet-300/25 shadow-[0_0_55px_rgba(124,87,255,.22)]" />
              <div className="absolute inset-[19%] rounded-full border border-indigo-200/20" />
              <div className="absolute inset-[30%] rounded-full border border-fuchsia-200/20" />
              <div className="absolute h-28 w-28 rounded-full bg-gradient-to-br from-violet-200 via-violet-500 to-indigo-950 shadow-[0_0_65px_rgba(139,92,246,.75)]" />
              <div className="absolute h-36 w-36 rounded-full border border-violet-100/30" style={{transform:'rotateX(68deg) rotateZ(-25deg)'}} />
              <div className="absolute bottom-[8%] right-[2%] rounded-lg border border-white/10 bg-black/40 px-3 py-2 backdrop-blur"><small className="block text-[9px] tracking-widest text-violet-200/70">SYSTEM STATUS</small><strong className="text-xs">{isOnline ? 'CONNECTED' : 'LOCAL MODE'}</strong></div>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2 border-t border-white/10 pt-4 text-center text-[10px] tracking-wider text-slate-400 sm:text-xs">
            <span><b className="block text-lg text-white">01</b> INTELLIGENCE</span><span><b className="block text-lg text-white">02</b> DAILY FLOW</span><span><b className="block text-lg text-white">03</b> CONNECTIVITY</span>
          </div>
        </div>
      </section>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" dir="rtl">
        <button type="button" onClick={() => onChangeSubSection('planner')} className={`min-h-24 rounded-2xl border p-4 text-right transition ${activeSubSection === 'planner' ? 'border-violet-300/50 bg-violet-500/15 text-white shadow-[0_8px_28px_rgba(124,58,237,.12)]' : 'border-slate-700/60 bg-slate-950/70 text-slate-300'}`}><span className="block text-xs text-violet-300">01 / TODAY</span><strong className="mt-2 block text-sm">برنامه و گزارش روز</strong></button>
        <button type="button" onClick={() => onChangeSubSection('reminders')} className={`min-h-24 rounded-2xl border p-4 text-right transition ${activeSubSection !== 'planner' ? 'border-violet-300/50 bg-violet-500/15 text-white' : 'border-slate-700/60 bg-slate-950/70 text-slate-300'}`}><span className="block text-xs text-violet-300">02 / FEED</span><strong className="mt-2 block text-sm">فید یکپارچه من</strong></button>
        <button type="button" onClick={() => void handlePlaySmartBriefing()} disabled={briefingLoading} className="min-h-24 rounded-2xl border border-slate-700/60 bg-slate-950/70 p-4 text-right text-slate-300 transition hover:border-violet-300/40 disabled:opacity-50"><span className="block text-xs text-violet-300">03 / VOICE</span><strong className="mt-2 block text-sm">{briefingLoading ? 'در حال آماده‌سازی…' : 'گزارش صوتی'}</strong></button>
        <div className="min-h-24 rounded-2xl border border-slate-700/60 bg-slate-950/70 p-4"><span className="block text-xs text-violet-300">04 / STATUS</span><strong className="mt-2 block text-sm text-white">{isOnline ? 'اتصال برقرار' : 'حالت آفلاین'}</strong></div>
      </div>
      {activeSubSection !== 'planner' && (
        <UnifiedTodayFeed
          shoppingItems={shoppingItems}
          expenses={expenses}
          bills={bills}
          meds={meds}
          events={specialEvents}
          notes={vaultNotes}
          packing={packingItems}
          chores={homeChores}
          meals={meals}
          goals={goals}
          schedules={schedules}
          onAddSchedule={onAddSchedule}
          isSpacePaired={isSpacePaired}
          partnerName={otherName}
          autoAlertOnAdd={autoAlertShoppingOnAdd}
          onToggleAutoAlertOnAdd={onToggleAutoAlertShoppingOnAdd}
          onSendPartnerAlert={onSendShoppingAlert}
          onTestLocalAlert={onTestLocalShoppingAlert}
          notifPermission={notifPermission}
          onRequestNotificationPermission={onRequestNotificationPermission}
          onDeleteEntry={(entryId) => {
            const [kind,id] = entryId.split(':');
            if (kind === 'shop') onDeleteShoppingItem(id);
            else if (kind === 'pack') onDeletePackingItem(id);
            else if (kind === 'chore') onDeleteChore(id);
            else if (kind === 'expense') onDeleteExpense(id);
            else if (kind === 'bill') onDeleteBill(id);
            else if (kind === 'med') onDeleteMed(id);
            else if (kind === 'event') onDeleteSpecialEvent(id);
            else if (kind === 'note') onDeleteVaultNote(id);
            else if (kind === 'goal') onDeleteGoal(id);
            else if (kind === 'schedule') onDeleteSchedule(id);
            else if (kind === 'meal') return;
          }}
          onEditEntry={(entryId, patch) => {
            const [kind,id] = entryId.split(':');
            if (kind === 'shop') onEditShoppingItem(id, {title:patch.title,detail:patch.detail});
            else if (kind === 'expense') onEditExpense(id, patch);
            else if (kind === 'bill') onEditBill(id, patch);
            else if (kind === 'note') onEditVaultNote(id, {title:patch.title,detail:patch.detail});
            else if (kind === 'goal') onEditGoal(id,patch.title);
            else if (kind === 'med') onEditMed(id,patch);
            else if (kind === 'event') onEditSpecialEvent(id,patch);
            else if (kind === 'pack') onEditPackingItem(id,patch.title);
            else if (kind === 'chore') onEditChore(id,patch);
            else if (kind === 'schedule') onUpdateSchedule(id,{title:patch.title});
          }}
          onQuickAdd={(item) => {
            if (item.kind === 'shopping') {
              onAddShoppingItem(item.title, item.subtype as ShoppingCategory, item.detail, item.quantity);
            } else if (item.kind === 'bill') {
              onAddBill({title:item.title,amount:item.amount,kind:item.subtype as import('../types/app').BillKind,dueDateKey:getTodayKey(),cycle:'once',note:item.detail || undefined});
            } else if (item.kind === 'expense') {
              onAddExpense({title:item.title,amount:item.amount,category:item.subtype as import('../types/app').ExpenseCategory,payer:'both'});
            } else if (item.kind === 'med') {
              onAddMed({name:item.title,dosage:item.detail,time:'08:00',owner:'both',kind:item.subtype as import('../types/app').MedicationKind,voiceRemind:true,enabled:true});
            } else if (item.kind === 'note') {
              onAddVaultNote({title:item.title,value:item.detail,category:item.subtype as import('../types/app').VaultCategory,owner:'both'});
            } else if (item.kind === 'travel') {
              onAddPackingItem(item.title,item.subtype as PackingTemplateId,'both');
            } else if (item.kind === 'chore') {
              onAddChore({title:item.title,area:item.subtype,intervalDays:item.intervalDays,owner:'both'});
            } else if (item.kind === 'meal') {
              const dayLabel=({sat:'شنبه',sun:'یکشنبه',mon:'دوشنبه',tue:'سه‌شنبه',wed:'چهارشنبه',thu:'پنجشنبه',fri:'جمعه'} as Record<string,string>)[item.weekday]||'شنبه';
              const existing=meals.find(x=>x.id===item.weekday);
              onSaveMealDay({...existing,id:item.weekday as import('../types/app').WeekdayId,dayLabel,lunch: item.subtype==='lunch'?item.title:(existing?.lunch||''),dinner:item.subtype==='dinner'?item.title:(existing?.dinner||''),ingredients:item.subtype==='ingredients'?item.title:(existing?.ingredients||'')});
            } else if (item.kind === 'goal') {
              onAddGoal({title:item.title,owner:'both',scope:'home',category:item.subtype as GoalCategory,timeBlock:'morning',priority:'normal'});
            } else {
              onAddSpecialEvent({title:item.title,kind:item.subtype as SpecialEventKind,jalaliMonth:item.jalaliMonth,jalaliDay:item.jalaliDay,owner:'both',note:item.detail || undefined});
            }
          }}
        />
      )}


      {activeSubSection === 'planner' && (
        <section className="space-y-4">
          <div className="luxury-card p-5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">گزارش روز</h2>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{jalaliToday}</p>
              </div>
              <span className="rounded-full bg-emerald-100 dark:bg-emerald-950 px-3 py-1 text-xs font-bold text-emerald-800 dark:text-emerald-300">{greetingTitle}</span>
            </div>
            <button type="button" onClick={() => void handlePlaySmartBriefing()} disabled={briefingLoading}
              className="w-full min-h-12 rounded-xl bg-emerald-800 px-4 py-3 text-sm font-bold text-white disabled:opacity-50">
              {briefingLoading ? 'در حال آماده‌سازی گزارش…' : 'پخش گزارش روز'}
            </button>
            {briefingText && <p className="rounded-xl bg-slate-50 dark:bg-emerald-950/30 p-4 text-sm leading-7 text-slate-700 dark:text-slate-200">{briefingText}</p>}
          </div>
          <TodayEssentials />
        </section>
      )}
    </div>
  );
};
