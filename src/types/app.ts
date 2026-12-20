export type AppTab = 'today' | 'assistant' | 'gratitude' | 'night' | 'voice' | 'caller' | 'sync' | 'family' | 'tariffs' | 'admin';

export type OwnerRole = 'man' | 'zari' | 'both';

export type DeviceOwner = 'man' | 'zari';

export type GoalCategory = 'purpose' | 'health' | 'relationship' | 'work' | 'growth';

export type GoalScope = 'home' | 'work';

export type TimeBlock = 'morning' | 'afternoon' | 'evening';

export interface GoalItem {
  id: string;
  title: string;
  owner: OwnerRole;
  scope?: GoalScope;
  category: GoalCategory;
  timeBlock: TimeBlock;
  priority: 'high' | 'normal';
  completed: boolean;
  dateKey: string;
  createdAt: number;
  reminderTime?: string;
  reminderVoice?: VoiceName;
}

export interface HabitItem {
  id: string;
  title: string;
  owner: OwnerRole;
  completedDates: string[];
}

export type MoodType = 'energetic' | 'grateful' | 'calm' | 'focused' | 'needs_boost';

export interface GratitudeEntry {
  id: string;
  dateKey: string;
  jalaliDate: string;
  author: OwnerRole;
  mood: MoodType;
  items: [string, string, string];
  loveNote: string;
  createdAt: number;
}

export interface MorningMessage {
  id: string;
  title: string;
  message: string;
  affirmation: string;
  energyTip: string;
  dayPart: 'morning' | 'midday' | 'evening';
  isAiGenerated?: boolean;
}

export type VoiceName = 'Kore' | 'Zephyr' | 'Aoede' | 'Puck' | 'Charon' | 'Fenrir' | 'Orus';

export interface AudioLibraryEntry {
  id: string;
  title: string;
  text: string;
  category: 'morning' | 'gratitude' | 'energy' | 'caller' | 'custom';
  voiceName: VoiceName;
  style: string;
  cachedAt: number;
  byteSize: number;
  source: 'gemini' | 'fallback' | 'offline';
  studioVersion?: number;
}

export interface CallerContact {
  id: string;
  name: string;
  latinAlias?: string;
  persianPhonetic?: string;
  relation: string;
  template: string;
  repeatCount: 1 | 2;
  chimeStyle: 'gentle' | 'classic' | 'chime';
  voiceName: VoiceName;
  favorite: boolean;
}

export type ScheduleTopic = 'morning' | 'goals' | 'gratitude' | 'energy' | 'night_movies' | 'custom';

export interface ScheduledAnnouncement {
  id: string;
  title: string;
  topic: ScheduleTopic;
  time: string; // HH:MM 24h
  enabled: boolean;
  voiceName: VoiceName;
  customText?: string;
  days: 'daily' | 'weekdays' | 'weekends';
  /** Gregorian YYYY-MM-DD for a one-time reminder; omitted for recurring schedules. */
  dateKey?: string;
  lastTriggeredDate?: string;
  /** Date key on which this reminder was checked as completed. Recurring reminders reset each day. */
  completedDateKey?: string;
}

export type ShoppingCategory = 'grocery' | 'home' | 'health' | 'note';

export interface ShoppingItem {
  id: string;
  title: string;
  note?: string;
  quantity?: number;
  category: ShoppingCategory;
  checked: boolean;
  createdAt: number;
}

export type PartnerAlertMode = 'alarm' | 'vibrate' | 'both';

export interface PartnerAlertItem {
  id: string;
  kind: 'shopping_alert';
  mode: PartnerAlertMode;
  senderOwner: DeviceOwner;
  senderName: string;
  senderUid: string;
  title: string;
  spokenText: string;
  createdAt: number;
}

export type ExpenseCategory = 'food' | 'bills' | 'transport' | 'health' | 'family' | 'other';
export type ExpenseSplitMode = 'shared' | 'personal' | 'for_partner' | 'settlement';

export interface ExpenseEntry {
  id: string;
  title: string;
  amount: number;
  category: ExpenseCategory;
  payer: OwnerRole;
  splitMode?: ExpenseSplitMode;
  dateKey: string;
  createdAt: number;
}

export type BillKind = 'installment' | 'bill' | 'vehicle' | 'subscription';
export type BillCycle = 'once' | 'monthly' | 'yearly';

export interface BillReminderItem {
  id: string;
  title: string;
  amount: number;
  kind: BillKind;
  dueDateKey: string;
  cycle: BillCycle;
  paid: boolean;
  note?: string;
  createdAt: number;
}

export type MedicationKind = 'med' | 'appointment';

export interface MedicationItem {
  id: string;
  name: string;
  dosage: string;
  time: string;
  owner: OwnerRole;
  kind: MedicationKind;
  takenDates: string[];
  voiceRemind: boolean;
  enabled: boolean;
  createdAt: number;
}

export type WeekdayId = 'sat' | 'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri';

export interface MealPlanEntry {
  id: WeekdayId;
  dayLabel: string;
  lunch: string;
  dinner: string;
  ingredients: string;
}

export type VaultCategory = 'bank' | 'home' | 'ids' | 'note';

export interface QuickVaultNote {
  id: string;
  title: string;
  value: string;
  category: VaultCategory;
  owner: OwnerRole;
  createdAt: number;
}

export type PackingTemplateId = 'road' | 'flight' | 'camp' | 'custom';

export interface PackingItem {
  id: string;
  title: string;
  template: PackingTemplateId;
  checked: boolean;
  owner: OwnerRole;
  createdAt: number;
}

export type SpecialEventKind = 'birthday' | 'anniversary' | 'death_anniversary' | 'monthiversary' | 'occasion';

export interface SpecialEventItem {
  id: string;
  title: string;
  kind: SpecialEventKind;
  jalaliMonth: number;
  jalaliDay: number;
  jalaliYear?: number;
  owner: OwnerRole;
  note?: string;
  createdAt: number;
}

export interface HomeChoreItem {
  id: string;
  title: string;
  area: string;
  intervalDays: number;
  lastDoneDateKey: string;
  nextDueDateKey: string;
  owner: OwnerRole;
  createdAt: number;
}

export type PersonalityFocusId = 'analytical' | 'creative' | 'sensitive' | 'active' | 'calm_leader';

export type TodaySubSection = 'planner' | 'reminders' | 'shopping_meals' | 'finance_bills' | 'health_vault' | 'growth_lab';

/**
 * رفیقو فقط یک هویت بصری دارد: هم‌رنگ آیکن برنامه.
 * هیچ تم دیگری وجود ندارد؛ مقدارهای قدیمی ذخیره‌شده هنگام خواندن به همین تبدیل می‌شوند.
 */
export type HamsedaThemeId = 'refigho-signature';

/** فقط شب/روز همان هویت یگانه؛ هیچ تم یا رنگ دیگری وجود ندارد. */
export type RefighoColorMode = 'night' | 'day';

export type CoinGatedFeatureKey =
  | 'ai_morning_message'
  | 'ai_special_message'
  | 'ai_movies_discover'
  | 'ai_music_discover'
  | 'ai_assistant_online'
  | 'ai_studio_voice'
  | 'ai_phonetic';

export type SponsorPackageTier = 'starter' | 'standard' | 'featured' | 'exclusive';
export type SponsorAdPlacement = 'today' | 'footer' | 'both';

export interface SponsorAdItem {
  id: string;
  title: string;
  description: string;
  imageUrl: string;
  mediaType?: 'image' | 'video';
  mediaUrl?: string;
  rewarded?: boolean;
  linkUrl: string;
  rewardCoins: number;
  durationSeconds: number;
  active: boolean;
  packageTier?: SponsorPackageTier;
  placement?: SponsorAdPlacement;
  priority?: number;
  durationDays?: number;
  expiresAt?: number;
  brandLabel?: string;
  bannerWidth?: number;
  bannerHeight?: number;
  impressions: number;
  clicks: number;
  createdByUid: string;
  createdAt?: number;
  updatedAt?: number;
}

export interface AppSettings {
  theme: HamsedaThemeId;
  /** شب (پیش‌فرض) یا روز؛ انتخاب کاربر ذخیره می‌شود. */
  colorMode: RefighoColorMode;
  defaultVoice: VoiceName;
  speechRate: number;
  myName: string;
  partnerName: string;
  assistantName: string;
  assistantPersona?: 'warm'|'playful'|'calm'|'professional';
  assistantFace?: 'mint'|'violet'|'gold'|'sky';
  weatherCity: string;
  weatherRefreshMinutes: 30 | 60;
  assistantWakeWordEnabled: boolean;
  backgroundKeepAlive: boolean;
  announceCalls: boolean;
  announceSms: boolean;
  autoOpenMorning: boolean;
  /** سلام خودکار هنگام ورود به برنامه (پیش‌فرض: روشن). خاموش = هیچ سلام ورودی گفته نمی‌شود. */
  autoGreetingEnabled: boolean;
  /** اعلان‌های رفیقو روشن/خاموش (پیش‌فرض روشن). خاموش = هیچ اعلان برنامه نمایش داده نمی‌شود. */
  notificationsEnabled: boolean;
  /** هنگام اعلام صوتی یادآور، صدای مدیای کم موقتاً تا حدود نصف بالا برود و بعد برگردد (پیش‌فرض روشن). */
  reminderVolumeBoost: boolean;
  nightMovieAutoCheck: boolean;
  nightMovieTime: string;
}

export interface LocalVoiceControls {
  /** Master switch for this phone: true = سخنگو خودکار روشن (پیش‌فرض), false = سخنگو خاموش (حالت دستی) */
  masterSpeakerEnabled: boolean;
  autoCallAnnounce: boolean;
  autoSmsAnnounce: boolean;
  autoScheduleAnnounce: boolean;
  autoAssistantSpeak: boolean;
}

export interface SpecialMessageResult {
  title: string;
  text: string;
  shortVersion: string;
  occasion: string;
}

export interface GroundingLink {
  title: string;
  url: string;
}

export interface SyncedPhoneContact {
  name: string;
  phone: string;
  persianPhonetic: string;
}

export interface MusicTrack {
  id: string;
  title: string;
  artist: string;
  album?: string;
  artworkUrl?: string;
  streamUrl: string;
  /** Additional direct HTTPS/HTTP mirrors; tried on-device before moving to another item. */
  fallbackStreamUrls?: string[];
  alternateStreamUrls?: string[];
  durationSec?: number;
  isLiveStream?: boolean;
  country?: string;
  tags?: string;
  source: 'audius' | 'archive' | 'radio';
  externalUrl?: string;
}

export interface NightDiscoveryResponse {
  mode: 'music' | 'movies';
  title: string;
  markdownText: string;
  spokenSummary: string;
  links: GroundingLink[];
  tracks?: MusicTrack[];
  fetchedAt: number;
}

export type AssistantActionType =
  | 'answer'
  | 'web_search'
  | 'download_url'
  | 'open_url'
  | 'open_app'
  | 'close_app'
  | 'open_navigation'
  | 'flashlight_on'
  | 'flashlight_off'
  | 'open_wifi_settings'
  | 'open_bluetooth_settings'
  | 'open_mobile_data_settings'
  | 'open_location_settings'
  | 'set_alarm'
  | 'set_timer'
  | 'brightness_up'
  | 'brightness_down'
  | 'brightness_max'
  | 'brightness_min'
  | 'tell_time'
  | 'ask_sms_body'
  | 'send_sms'
  | 'make_call'
  | 'end_call'
  | 'volume_up'
  | 'volume_down'
  | 'volume_max'
  | 'volume_min'
  | 'volume_mute'
  | 'ringer_silent'
  | 'ringer_vibrate'
  | 'ringer_normal'
  | 'take_photo'
  | 'share_photo'
  | 'edit_photo'
  | 'record_video'
  | 'record_audio_start'
  | 'record_audio_stop'
  | 'open_tab'
  | 'play_radio'
  | 'play_music'
  | 'play_podcast'
  | 'stop_audio'
  | 'add_goal'
  | 'add_reminders'
  | 'add_gratitude'
  | 'add_shopping_item'
  | 'add_expense'
  | 'add_special_event'
  | 'add_bill'
  | 'add_medication'
  | 'add_vault_note'
  | 'add_travel_item'
  | 'add_home_chore'
  | 'add_meal_plan'
  | 'daily_briefing'
  | 'open_drive_mode'
  | 'open_update_center'
  | 'daily_english';

export interface AssistantReminderRequest {
  title: string;
  /** HH:MM 24h */
  time: string;
  /** Gregorian YYYY-MM-DD, one-time */
  dateKey: string;
  /** Human Persian label, e.g. «فردا ساعت هفت و نیم» */
  spokenLabel: string;
}

export interface AssistantChainStep {
  kind: 'take_photo' | 'open_app' | 'share_photo' | 'edit_photo';
  /** App lookup query for open_app / share_photo. */
  query?: string;
  displayName?: string;
  /** share_photo destination mode. */
  mode?: 'story' | 'post' | 'share';
  /** edit_photo operations, e.g. grayscale, rotate90, crop_square. */
  ops?: string[];
  caption?: string;
  /** Short Persian label narrated while the step runs. */
  label: string;
}

export interface AssistantCommandResult {
  action: AssistantActionType;
  replyText: string;
  targetName?: string;
  targetPhone?: string;
  smsBody?: string;
  tab?: AppTab;
  todaySection?: TodaySubSection;
  query?: string;
  goalTitle?: string;
  reminders?: AssistantReminderRequest[];
  steps?: AssistantChainStep[];
  shoppingItems?: string[];
  expenseTitle?: string;
  expenseAmount?: number;
  expenseCategory?: ExpenseCategory;
  specialEventTitle?: string;
  specialEventKind?: SpecialEventKind;
  specialEventMonth?: number;
  specialEventDay?: number;
  billTitle?: string;
  billAmount?: number;
  billKind?: BillKind;
  billPaid?: boolean;
  medicationName?: string;
  medicationDosage?: string;
  medicationTime?: string;
  medicationKind?: MedicationKind;
  vaultNoteTitle?: string;
  vaultNoteValue?: string;
  packingTitle?: string;
  packingTemplate?: PackingTemplateId;
  choreTitle?: string;
  choreArea?: string;
  choreIntervalDays?: number;
  mealDay?: WeekdayId;
  mealType?: 'lunch' | 'dinner' | 'ingredients';
  mealText?: string;
  briefingMode?: 'morning' | 'evening';
  /** Voice self-update: true = check and start the download automatically
   * (direct build only); false/absent = just open the update center. */
  updateAutoStart?: boolean;
  downloadUrl?: string;
  downloadTitle?: string;
  /** Ambiguous named page/channel/site: short options for the user to pick
   * from instead of Refigho guessing and opening the wrong one. */
  linkOptions?: {label: string; url: string}[];
  /** SMS/call is only staged: read it back and wait for the user's spoken
   * confirmation («آره همین شماره‌ست») before any native execution. */
  confirmationStage?: 'sms' | 'call';
  /** True only on the turn where the user explicitly confirmed by voice;
   * the native layer must refuse send/call without it. */
  confirmedExecution?: boolean;
  /** Keep the pending confirmation alive (correction/rejection/unclear
   * answer) instead of silently dropping it. */
  keepPendingIntent?: boolean;
  alarmHour?: number;
  alarmMinute?: number;
  timerMinutes?: number;
  links?: GroundingLink[];
}
