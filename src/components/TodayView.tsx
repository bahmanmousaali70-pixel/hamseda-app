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
import {buildDailyBriefingText, fetchQuickWeatherBrief, getQuickWeatherCacheTimestamp} from '../services/dailyBriefing';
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
  const [weatherSummary,setWeatherSummary] = useState('');
  const [weatherUpdatedAt,setWeatherUpdatedAt] = useState<number|null>(null);
  const [weatherRefreshing,setWeatherRefreshing] = useState(false);
  useEffect(() => {
    let active = true;
    const city = weatherCity.trim();
    if (!city) { setWeatherSummary(''); setWeatherUpdatedAt(null); setWeatherRefreshing(false); return; }
    const refresh = async () => {
      if (!navigator.onLine) return;
      setWeatherRefreshing(true);
      const summary = await fetchQuickWeatherBrief(city);
      if (active) {
        if (summary) setWeatherSummary(summary);
        const cachedAt = getQuickWeatherCacheTimestamp(city);
        if (cachedAt) setWeatherUpdatedAt(cachedAt);
        setWeatherRefreshing(false);
      }
    };
    void refresh();
    const interval = window.setInterval(() => void refresh(), weatherRefreshMinutes * 60 * 1000);
    const onOnline = () => void refresh();
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
    window.addEventListener('online',onOnline);
    document.addEventListener('visibilitychange',onVisible);
    return () => { active = false; window.clearInterval(interval); window.removeEventListener('online',onOnline); document.removeEventListener('visibilitychange',onVisible); };
  }, [weatherCity, weatherRefreshMinutes]);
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
    <div className="space-y-6">
      {/* صفحه امروز: دو فضای اصلی، به‌جای چند بخش پراکنده */}
      <div className="luxury-card p-2 grid grid-cols-2 gap-2">
        <button type="button" onClick={() => onChangeSubSection('planner')}
          className={`min-h-[48px] px-3 rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition-all ${activeSubSection === 'planner' ? 'bg-emerald-800 text-white' : 'text-slate-600 dark:text-slate-300'}`}>
          <CalendarCheck className="w-4 h-4"/> برنامه و گزارش روز
        </button>
        <button type="button" onClick={() => onChangeSubSection('reminders')}
          className={`min-h-[48px] px-3 rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition-all ${activeSubSection !== 'planner' ? 'bg-emerald-800 text-white' : 'text-slate-600 dark:text-slate-300'}`}>
          <ShoppingBag className="w-4 h-4"/> فید یکپارچه من
        </button>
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
          <section className="luxury-card p-4 space-y-3">
            <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-extrabold text-slate-900 dark:text-white">آب‌وهوای من</h3><button type="button" onClick={async()=>{if(!weatherCity.trim()||!navigator.onLine)return;setWeatherRefreshing(true);const summary=await fetchQuickWeatherBrief(weatherCity);if(summary)setWeatherSummary(summary);const cachedAt=getQuickWeatherCacheTimestamp(weatherCity);if(cachedAt)setWeatherUpdatedAt(cachedAt);setWeatherRefreshing(false);}} disabled={weatherRefreshing||!weatherCity.trim()||!isOnline} className="rounded-lg border px-3 py-1.5 text-xs font-bold disabled:opacity-50">{weatherRefreshing?'در حال تازه‌سازی…':'به‌روزرسانی'}</button></div>
            <label className="block space-y-1"><span className="text-xs text-slate-500">شهر یا منطقه</span><input value={weatherCity} onChange={e=>onUpdateSettings({weatherCity:e.target.value})} placeholder="مثلاً گلبهار، مشهد" className="w-full min-h-10 rounded-xl border border-slate-200 dark:border-emerald-900 bg-white dark:bg-slate-900 px-3 text-sm"/></label>
            {weatherSummary?<p className="text-sm leading-7 text-slate-700 dark:text-slate-200">{weatherSummary}</p>:<p className="text-xs text-slate-500">{weatherCity.trim()?'با اتصال اینترنت، وضعیت آب‌وهوا دریافت و به‌روز می‌شود.':'ابتدا شهر دلخواهت را جستجو و وارد کن؛ هیچ شهری خودکار انتخاب نمی‌شود.'}</p>}
            <div className="flex flex-wrap items-center justify-between gap-2"><label className="flex items-center gap-2 text-[11px] text-slate-500"><span>بازه به‌روزرسانی</span><select value={weatherRefreshMinutes} onChange={e=>onUpdateSettings({weatherRefreshMinutes:Number(e.target.value) as 30|60})} className="rounded-lg border border-slate-200 dark:border-emerald-900 bg-white dark:bg-slate-900 px-2 py-1"><option value={30}>هر ۳۰ دقیقه</option><option value={60}>هر ۶۰ دقیقه</option></select></label><p className="text-[10px] text-slate-400">{weatherUpdatedAt?'آخرین دریافت: '+new Intl.DateTimeFormat('fa-IR',{dateStyle:'short',timeStyle:'short'}).format(weatherUpdatedAt):'هنوز داده تازه‌ای دریافت نشده است.'}{!isOnline?' · آفلاین؛ آخرین داده حفظ می‌شود.':''}</p></div>
          </section>
          <TodayEssentials />
        </section>
      )}
    </div>
  );
};
