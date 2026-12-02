import {addDaysKey, formatJalaliFull, getTodayKey, toPersianDigits} from '../data/persianLibrary';
import type {
  AppSettings,
  AppTab,
  AssistantBatchOperation,
  AssistantCommandResult,
  CallerContact,
  DeviceOwner,
  ExpenseCategory,
  MorningMessage,
  SyncedPhoneContact,
} from '../types/app';
import {
  extractCommandAfterWakeWord,
  getPartnerNameForDevice,
  getSelfName,
  normalizeAssistantText,
} from '../utils/deviceIdentity';
import {apiUrl, safeReadJsonResponse} from './apiConfig';
import {isNativeAndroid, searchWebNative} from './nativeAndroidBridge';
import {getAuthenticatedHeaders, getCoinProtectedHeaders} from './sponsorAdsService';

export interface PendingAssistantIntent {
  type:
    | 'awaiting_sms_body'
    | 'awaiting_sms_recipient'
    | 'awaiting_sms_confirmation'
    | 'awaiting_call_confirmation'
    | 'awaiting_search_query'
    | 'awaiting_music_source'
    | 'awaiting_music_query'
    | 'awaiting_reminder_time'
    | 'awaiting_reminder_title';
  musicSource?: 'internal' | 'device';
  targetName?: string;
  targetPhone?: string;
  smsBody?: string;
  reminderTitle?: string;
  pendingReminderSlot?: {dateKey: string; reminderTime: string; reminderAt: number};
}

export interface AssistantEngineContext {
  settings: AppSettings;
  conversationHistory?: {role: 'user' | 'assistant'; text: string}[];
  deviceOwner: DeviceOwner;
  isOnline: boolean;
  syncedContacts: SyncedPhoneContact[];
  callers: CallerContact[];
  morningMessage: MorningMessage;
  pendingIntent: PendingAssistantIntent | null;
  beforeCloudRequest?: () => Promise<boolean>;
}

function persianDigitsToAscii(input: string): string {
  return input
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
}

function normalizePhoneDigits(raw: string): string {
  return persianDigitsToAscii(raw).replace(/[^\d+]/g, '');
}

function getPartnerKeywords(): string[] {
  // Relationship words map to the configured partner; ordinary names such as
  // «خانومی» must still be matched against the actual phone-book entries.
  return ['همسر', 'همسرم', 'عشقم', 'عزیزم', 'شوهرم', 'اقامون'];
}

export function findBestContactMatch(
  rawQuery: string,
  syncedContacts: SyncedPhoneContact[],
  callers: CallerContact[],
  settings: Pick<AppSettings, 'myName' | 'partnerName'>,
  deviceOwner: DeviceOwner
): {name: string; phone: string} | null {
  const trimmed = rawQuery.trim();
  if (!trimmed) return null;

  // 1. Direct phone number in query
  const directDigits = normalizePhoneDigits(trimmed);
  if (directDigits.replace(/\D/g, '').length >= 5) {
    return {name: trimmed, phone: directDigits};
  }

  const rawQueryNorm = normalizeAssistantText(trimmed);
  let effectiveQuery = rawQueryNorm;
  const partnerName = getPartnerNameForDevice(settings, deviceOwner);
  const partnerNorm = normalizeAssistantText(partnerName);

  // Keep the spoken alias as a candidate. A saved contact may literally be
  // named by nickname even when a different partner name is configured.
  const isPartnerShortcut = getPartnerKeywords().includes(effectiveQuery);
  if (isPartnerShortcut) effectiveQuery = partnerNorm;

  const candidateNames = Array.from(new Set([rawQueryNorm, effectiveQuery].filter(Boolean)));

  let bestScore = 0;
  let bestContact: {name: string; phone: string} | null = null;

  for (const contact of syncedContacts) {
    if (!contact.phone?.trim()) continue;
    const fields = [contact.name, contact.persianPhonetic].map((f) => normalizeAssistantText(f || '')).filter(Boolean);
    for (const q of candidateNames) {
      if (!q) continue;
      for (const f of fields) {
        let score = 0;
        if (f === q) score = 100;
        else if (f.startsWith(q) || q.startsWith(f)) score = 85;
        else if (f.includes(q)) score = 75;
        else {
          const qTokens = q.split(' ').filter((t) => t.length >= 2);
          const fTokens = f.split(' ').filter((t) => t.length >= 2);
          const overlap = qTokens.filter((t) => fTokens.some((ft) => ft === t || ft.includes(t)));
          if (overlap.length > 0) {
            score = 50 + overlap.length * 10;
          }
        }
        if (score > bestScore) {
          bestScore = score;
          bestContact = {name: contact.name, phone: contact.phone};
        }
      }
    }
  }

  // Never turn a weak phonetic resemblance into a real-world action.
  // A contact must be an exact or strong prefix match, and the best result must be unique.
  if (bestContact && bestScore >= 85) {
    const equallyGood = syncedContacts.filter((contact) => {
      if (!contact.phone?.trim()) return false;
      const fields = [contact.name, contact.persianPhonetic]
        .map((f) => normalizeAssistantText(f || ''))
        .filter(Boolean);
      return fields.some((f) =>
        candidateNames.some((q) => q && (f === q ? 100 : f.startsWith(q) || q.startsWith(f) ? 85 : 0) === bestScore)
      );
    });
    const uniquePhones = new Set(equallyGood.map((contact) => normalizePhoneDigits(contact.phone)));
    if (uniquePhones.size === 1) return bestContact;
  }

  // 3. Fallback: check saved CallerContacts and cross-match to syncedContacts if available
  for (const caller of callers) {
    const fields = [caller.name, caller.latinAlias || '', caller.persianPhonetic || '']
      .map((f) => normalizeAssistantText(f))
      .filter(Boolean);
    for (const q of candidateNames) {
      if (!q) continue;
      if (fields.some((f) => f === q || f.includes(q) || q.includes(f))) {
        // See if any syncedContact matches this caller name
        const synced = syncedContacts.find((sc) => {
          const scNorm = normalizeAssistantText(sc.name);
          const phNorm = normalizeAssistantText(sc.persianPhonetic);
          return fields.some((cf) => scNorm.includes(cf) || phNorm.includes(cf));
        });
        if (synced?.phone) {
          return {name: synced.name, phone: synced.phone};
        }
      }
    }
  }

  return null;
}

function getCurrentPersianTimeAndDate(): {timeStr: string; dateStr: string} {
  const now = new Date();
  const clockParts = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const hh = clockParts.find((part) => part.type === 'hour')?.value ?? '00';
  const mm = clockParts.find((part) => part.type === 'minute')?.value ?? '00';
  const timeStr = `${toPersianDigits(hh)} و ${toPersianDigits(mm)} دقیقه`;
  const dateStr = formatJalaliFull(now);
  return {timeStr, dateStr};
}

function extractRecipientAndSmsBody(command: string): {targetRaw: string; bodyRaw: string} {
  let cleaned = command
    .replace(/^(لطفاً|لطفا|میشه|می‌شه|می شه)\s+/i, '')
    .trim();

  // Check if user specified message body inline (e.g. "به علی پیامک بده بگو سلام")
  let bodyRaw = '';
  const bodyMatch = cleaned.match(/(?:بگو|بنوس|بنویس|متنش|با متن|که)\s+(.+)$/);
  if (bodyMatch && bodyMatch.index !== undefined) {
    bodyRaw = bodyMatch[1].trim();
    cleaned = cleaned.slice(0, bodyMatch.index).trim();
  }

  const targetRaw = cleaned
    .replace(/^(یه |یک )?(پیامک|اس ام اس|اس‌ام‌اس|پیام|مسیج)\s*(بده|بفرست|ارسال کن)\s*(به|برای)?\s*/i, '')
    .replace(/^(به|برای)\s+/i, '')
    .replace(/\s*(پیامک|اس ام اس|اس‌ام‌اس|پیام|مسیج)\s*(بده|بفرست|ارسال کن).*$/i, '')
    .replace(/\s+(بده|بفرست|ارسال کن)$/i, '')
    .trim();

  return {targetRaw, bodyRaw};
}

function extractCallTarget(command: string): string {
  const cleaned = command.replace(/^(لطفاً|لطفا|میشه|می‌شه|می شه)\s+/i, '').trim();
  const beforeVerb = cleaned.match(/(?:با|به)\s+(.+?)\s*(?:تماس بگیر|زنگ بزن|شماره بگیر|شماره‌گیری کن|تلفن بزن|تلفن کن)\s*$/i);
  const afterVerb = cleaned.match(/(?:تماس بگیر|زنگ بزن|شماره بگیر|شماره‌گیری کن|تلفن بزن|تلفن کن)\s*(?:با|به)?\s*(.+)$/i);
  return (beforeVerb?.[1] || afterVerb?.[1] || '')
    .replace(/^(با|به)\s+/i, '')
    .replace(/\s*(رو بگیر|را بگیر|لطفاً|لطفا)$/i, '')
    .trim();
}

const PERSIAN_NUMBER_UNITS: Record<string, number> = {
  'صفر': 0, 'یک': 1, 'یه': 1, 'دو': 2, 'سه': 3, 'چهار': 4, 'پنج': 5,
  'شش': 6, 'شیش': 6, 'هفت': 7, 'هشت': 8, 'نه': 9, 'ده': 10,
  'یازده': 11, 'دوازده': 12, 'سیزده': 13, 'چهارده': 14,
  'پانزده': 15, 'پونزده': 15, 'شانزده': 16, 'شونزده': 16,
  'هفده': 17, 'هیفده': 17, 'هجده': 18, 'هیجده': 18, 'نوزده': 19,
  'بیست': 20, 'سی': 30, 'چهل': 40, 'پنجاه': 50,
};

function parsePersianNumberWordOrDigits(raw: string): number | null {
  const cleaned = persianDigitsToAscii(raw)
    .replace(/\u200c/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return null;
  if (/^\d{1,3}$/.test(cleaned)) return Number(cleaned);
  if (cleaned in PERSIAN_NUMBER_UNITS) return PERSIAN_NUMBER_UNITS[cleaned];
  const compound = cleaned.match(/^(بیست|سی|چهل|پنجاه)\s+و\s+(یک|یه|دو|سه|چهار|پنج|شش|شیش|هفت|هشت|نه)$/);
  if (compound) {
    return PERSIAN_NUMBER_UNITS[compound[1]] + PERSIAN_NUMBER_UNITS[compound[2]];
  }
  const joined = cleaned.match(/^(بیست|سی|چهل|پنجاه)\s*و\s*(یک|یه|دو|سه|چهار|پنج|شش|شیش|هفت|هشت|نه)$/);
  if (joined) {
    return PERSIAN_NUMBER_UNITS[joined[1]] + PERSIAN_NUMBER_UNITS[joined[2]];
  }
  return null;
}

const SPOKEN_MINUTES_ALT =
  '(?:(?:بیست|سی|چهل|پنجاه)[\\s‌]*و[\\s‌]*(?:یک|یه|دو|سه|چهار|پنج|شش|شیش|هفت|هشت|نه)|' +
  'بیست|سی|چهل|پنجاه|' +
  'یک|یه|دو|سه|چهار|پنج|شش|شیش|هفت|هشت|نه|ده|یازده|دوازده|سیزده|چهارده|پانزده|پونزده|شانزده|شونزده|هفده|هیفده|هجده|هیجده|نوزده)';

const SPOKEN_HOURS_ALT =
  '(?:بیست[\\s‌]*و[\\s‌]*(?:یک|دو|سه)|' +
  'یک|یه|دو|سه|چهار|پنج|شش|شیش|هفت|هشت|نه|ده|یازده|دوازده|سیزده|چهارده|پانزده|پونزده|شانزده|شونزده|هفده|هیفده|هجده|هیجده|نوزده|بیست)';

const PERIOD_WORDS_ALT = '(?:بامداد|صبح|ظهر|بعدازظهر|عصر|شب|نیمه\\s*شب|نصف\\s*شب)';

function normalizeSpokenReminderTimes(input: string): string {
  // 1. Normalize spaced «بعد از ظهر» / «نصف شب» / «نیمه شب» first.
  let out = persianDigitsToAscii(input)
    .replace(/بعد\s+از\s+ظهر/g, 'بعدازظهر')
    .replace(/(?:نیمه|نصف)[\s‌]+شب/g, 'بامداد');

  const endLookahead = '(?=$|[\\s‌.!؟،,;])';
  // 2. Explicit «ساعت <hour> و <minute> [دقیقه]» FIRST (spoken or numeric hours & 0..59 compound minutes/نیم/ربع/صفر)
  out = out.replace(
    new RegExp(
      `(^|[\\s‌])ساعت[\\s‌]+(${SPOKEN_HOURS_ALT}|\\d{1,2})\\s+و\\s+(نیم|ربع|صفر|${SPOKEN_MINUTES_ALT}|\\d{1,2})(?:\\s+(?:دقیقه|دقه|دیقه))?${endLookahead}`,
      'g'
    ),
    (_match, prefix: string, rawHour: string, rawMin: string) => {
      const h = parsePersianNumberWordOrDigits(rawHour);
      if (h === null || h < 0 || h > 23) return _match;
      const m = rawMin === 'نیم' ? 30 : rawMin === 'ربع' ? 15 : rawMin === 'صفر' ? 0 : parsePersianNumberWordOrDigits(rawMin);
      if (m === null || m < 0 || m > 59) return _match;
      return `${prefix}ساعت ${h}:${String(m).padStart(2, '0')}`;
    }
  );

  // 3. Explicit «ساعت <spokenHour>» -> «ساعت <digits>»
  out = out.replace(
    new RegExp(`(^|[\\s‌])ساعت[\\s‌]+(${SPOKEN_HOURS_ALT})${endLookahead}`, 'g'),
    (_match, prefix: string, rawHour: string) => {
      const h = parsePersianNumberWordOrDigits(rawHour);
      if (h === null || h < 0 || h > 23) return _match;
      return `${prefix}ساعت ${h}`;
    }
  );

  // 4. Implicit spoken/numeric hour + minutes + period WITHOUT «ساعت» (e.g. «ده و نیم شب», «هشت و بیست و پنج شب»)
  out = out.replace(
    new RegExp(
      `(^|[\\s‌])(?<!ساعت\\s)(?<!ساعت)(${SPOKEN_HOURS_ALT}|\\d{1,2})\\s+و\\s+(نیم|ربع|صفر|${SPOKEN_MINUTES_ALT}|\\d{1,2})(?:\\s+(?:دقیقه|دقه|دیقه))?(?=[\\s‌]+${PERIOD_WORDS_ALT}${endLookahead})`,
      'g'
    ),
    (_match, prefix: string, rawHour: string, rawMin: string) => {
      const h = parsePersianNumberWordOrDigits(rawHour);
      if (h === null || h < 0 || h > 23) return _match;
      const m = rawMin === 'نیم' ? 30 : rawMin === 'ربع' ? 15 : rawMin === 'صفر' ? 0 : parsePersianNumberWordOrDigits(rawMin);
      if (m === null || m < 0 || m > 59) return _match;
      return `${prefix}ساعت ${h}:${String(m).padStart(2, '0')}`;
    }
  );

  // 5. Implicit single hour followed directly by period WITHOUT «ساعت» (e.g. «10 شب», «7 صبح», «۱۲ ظهر»)
  // Guard with lookbehinds so already-normalized «ساعت H:MM شب» or «... و پنج شب» isn't split.
  out = out.replace(
    new RegExp(
      `(^|[\\s‌])(?<!ساعت\\s)(?<!:\\d{2})(?<!و\\s)(${SPOKEN_HOURS_ALT}|\\d{1,2})(?=[\\s‌]+${PERIOD_WORDS_ALT}${endLookahead})`,
      'g'
    ),
    (_match, prefix: string, rawHour: string) => {
      const h = parsePersianNumberWordOrDigits(rawHour);
      if (h === null || h < 0 || h > 23) return _match;
      return `${prefix}ساعت ${h}`;
    }
  );

  // 6. Normalize «ساعت H.MM» or «ساعت H٫MM» and standalone HH:MM without «ساعت» -> «ساعت HH:MM»
  out = out.replace(/ساعت[\s‌]+(\d{1,2})[.٫](\d{2})(?=$|[\s‌.!؟،,;])/g, (_m, hh: string, mm: string) => `ساعت ${hh}:${mm}`);
  out = out.replace(/ساعت[\s‌]+(\d{1,2})/g, (_m, hh: string) => `ساعت ${hh}`);
  out = out.replace(
    /(^|[\s‌])(?<!ساعت\s)(\d{1,2}:[0-5]\d)(?=$|[\s‌.!؟،,;])/g,
    (_match, prefix: string, hm: string) => `${prefix}ساعت ${hm}`
  );

  return out;
}

const REMINDER_INTENT_REGEX =
  /(?:یادآور(?:ی|ها|های)?|یاداور(?:ی|ها|های)?|یاد\s*آور(?:ی|ها|های)?|یاد\s*اور(?:ی|ها|های)?|یادم\s*بنداز|یادمون\s*بنداز|یادم\s*بیار|یادت\s*نره)|(?:زمان|وقت|تایم|قرار).{0,70}?(?:بذار|بزار|بگذار|بدم|بذارم|بزارم|بگذارم|تنظیم\s*کن|ثبت\s*کن|بساز|ایجاد\s*کن)/i;

const REMINDER_RELATIVE_REGEX = new RegExp(
  '(?:تا\\s+)?(' +
    `(?:${SPOKEN_HOURS_ALT}|\\d{1,3})\\s+ساعت\\s+و\\s+نیم` +
    `|نیم\\s+ساعت` +
    `|(?:یک|یه)\\s+ربع` +
    `|(?:${SPOKEN_HOURS_ALT}|\\d{1,3})\\s+ساعت` +
    `|(?:${SPOKEN_MINUTES_ALT}|\\d{1,3})\\s+(?:دقیقه|دقه|دیقه)` +
  ')(?:[\\s‌]*[یهٔ])?[\\s‌]+(?:دیگه|دیگر|بعد)(?=$|[\\s‌.!؟،,])',
  'gi'
);

function formatLocalDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function parseRelativeOffsetMinutes(phrase: string): number | null {
  const norm = persianDigitsToAscii(phrase).replace(/\u200c/g, ' ').replace(/\s+/g, ' ').trim();
  if (/^نیم\s+ساعت$/.test(norm)) return 30;
  if (/^(?:یک|یه)\s+ربع$/.test(norm)) return 15;
  const hourHalf = norm.match(/^(.+?)\s+ساعت\s+و\s+نیم$/);
  if (hourHalf) {
    const h = parsePersianNumberWordOrDigits(hourHalf[1]);
    return h !== null && h >= 0 && h <= 24 ? h * 60 + 30 : null;
  }
  const hoursOnly = norm.match(/^(.+?)\s+ساعت$/);
  if (hoursOnly) {
    const h = parsePersianNumberWordOrDigits(hoursOnly[1]);
    return h !== null && h >= 1 && h <= 48 ? h * 60 : null;
  }
  const minsOnly = norm.match(/^(.+?)\s+(?:دقیقه|دقه|دیقه)$/);
  if (minsOnly) {
    const m = parsePersianNumberWordOrDigits(minsOnly[1]);
    return m !== null && m >= 1 && m <= 720 ? m : null;
  }
  return null;
}

function stripReminderWords(value: string): string {
  const wbStart = '(?:^|(?<=[\\s\\u200c.!؟،,;]))';
  const wbEnd = '(?=$|[\\s\\u200c.!؟،,;])';
  return value
    .replace(new RegExp(`${wbStart}(?:لطفاً|لطفا|میشه|می[\\s‌]*شه|بفرما|برام|برایم|بهم|به\\s+من|رفیق(?:و)?)${wbEnd}`, 'gi'), ' ')
    // Meta-destination phrases («تو یادآور خودت», «در یادآور رفیقو», «تو یادآورها», «خودت») are never part of the reminder title
    .replace(
      new RegExp(
        `${wbStart}(?:توی?|در)\\s+(?:یادآور(?:های?)?(?:\\s+(?:خودت|رفیق(?:و)?|برنامه))?|یاداور(?:های?)?(?:\\s+(?:خودت|رفیق(?:و)?|برنامه))?|خودت|خود\\s*برنامه|رفیق(?:و)?|برنامه)${wbEnd}`,
        'gi'
      ),
      ' '
    )
    .replace(
      new RegExp(
        `${wbStart}(?:یادآور(?:ی|ها|های)?|یاداور(?:ی|ها|های)?|یاد\\s*آور(?:ی|ها|های)?|یاد\\s*اور(?:ی|ها|های)?|یادم\\s*بنداز|یادمون\\s*بنداز|یادم\\s*بیار|یادت\\s*نره|یادآوری\\s*کن|یاداوری\\s*کن|یادآورم\\s*کن|یاداورم\\s*کن)${wbEnd}`,
        'gi'
      ),
      ' '
    )
    .replace(new RegExp(`${wbStart}(?:زمان|وقت|تایم|قرار|خودت)${wbEnd}`, 'gi'), ' ')
    // Strip setup verbs ONLY on word boundaries (avoid corrupting «کنم», «کنار», «چراغارو», etc.)
    // Also tolerate ASR joining «بذار» + «من» as «بذارمن».
    .replace(
      new RegExp(
        `(?:${wbStart}(?:رو|را)\\s+)?(?:${wbStart})(?:بذارمن|بذارم?|بزارم?|بگذارم?|بدم|کنید|کن|تنظیم\\s*کن|ثبت\\s*کن|بساز|ایجاد\\s*کن)${wbEnd}`,
        'gi'
      ),
      ' '
    )
    .replace(new RegExp(`${wbStart}(?:امروز|پس[\\s‌]*فردا|فردا|امشب|بامداد|بعدازظهر|ظهر|صبح|عصر|شب)${wbEnd}`, 'g'), ' ')
    .replace(new RegExp(`${wbStart}من${wbEnd}`, 'g'), ' ')
    .replace(/(^|[\s‌])(?:یک|یه)(?=[\s‌]+(?:یادآور|زمان|وقت|ساعت)?[\s‌]*$)/g, '$1 ')
    .replace(/(^|[\s‌])برو(?=[\s‌]|$)/g, '$1 ')
    .replace(/\s+که\s+/g, ' ')
    .replace(/^\s*(?:که|برای|برا|جهت|درباره|در\s*مورد|و|بعدش|همچنین|تا|یک|یه|هم)(?=[\s\u200c]+|$)\s*/g, '')
    .replace(/^\s*(?:برای|برا|جهت|یک|یه)(?=[\s\u200c]+|$)\s*/g, '')
    .replace(/\s+(?:و|بعدش|همچنین|هم)\s*$/g, '')
    .replace(new RegExp(`${wbStart}(?:واسه|بگو|باید|می‌خوام|میخوام|لازمه)${wbEnd}`, 'gi'), ' ')
    .replace(/[.!؟،,;]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function formatSmartReminderTitle(rawTitle: string): string {
  let title = stripReminderWords(rawTitle);
  if (!title) return '';
  title = title
    .replace(/^(?:که\s+|برای\s+|واسه\s+|درباره\s+|تا\s+)/i, '')
    .replace(/(^|[\s‌])قرصامو(?=$|[\s‌])/g, '$1قرص‌ها')
    .replace(/(^|[\s‌])قرصام\s+رو(?=$|[\s‌])/g, '$1قرص‌ها')
    .replace(/(^|[\s‌])قرصهام\s+(?:رو|را)(?=$|[\s‌])/g, '$1قرص‌ها')
    .replace(/(^|[\s‌])قرصمو(?=$|[\s‌])/g, '$1قرص')
    .replace(/(^|[\s‌])قرصم\s+(?:رو|را)(?=$|[\s‌])/g, '$1قرص')
    .replace(/(^|[\s‌])قرصم(?=$|[\s‌])/g, '$1قرص')
    .replace(/(^|[\s‌])داروهامو(?=$|[\s‌])/g, '$1داروها')
    .replace(/(^|[\s‌])داروهام\s+(?:رو|را)(?=$|[\s‌])/g, '$1داروها')
    .replace(/(^|[\s‌])دارومو(?=$|[\s‌])/g, '$1دارو')
    .replace(/(^|[\s‌])داروم\s+(?:رو|را)(?=$|[\s‌])/g, '$1دارو')
    .replace(/(^|[\s‌])داروم(?=$|[\s‌])/g, '$1دارو')
    .replace(/(^|[\s‌])غذامو(?=$|[\s‌])/g, '$1غذا')
    .replace(/(^|[\s‌])کارمو(?=$|[\s‌])/g, '$1کار')
    .replace(/(^|[\s‌])ماشینمو(?=$|[\s‌])/g, '$1ماشین')
    .replace(/(^|[\s‌])گوشیمو(?=$|[\s‌])/g, '$1گوشی')
    .replace(/\s+/g, ' ')
    .trim();

  // Convert first-person request clauses into natural concise reminder titles.
  const rewrites: Array<[RegExp, string]> = [
    [/^(?:به\s+)?(.+?)\s+(?:زنگ\s*بزنم|تماس\s*بگیرم|تلفن\s*بزنم)$/i, 'تماس با $1'],
    [/^با\s+(.+?)\s+(?:تماس\s*بگیرم|صحبت\s*کنم|حرف\s*بزنم)$/i, 'تماس با $1'],
    [/^(?:به\s+)?(.+?)\s+(?:پیامک|اس[\s‌]*ام[\s‌]*اس|پیام)\s*(?:بدم|بفرستم|ارسال\s*کنم)$/i, 'پیام به $1'],
    [/^(.+?)\s+(?:را|رو)?\s*پرداخت\s*(?:بکنم|کنم)$/i, 'پرداخت $1'],
    [/^((?:قبض|قسط|کرایه|اجاره|شارژ|وام|بدهی|جریمه|پاداش|پول).*?)\s+(?:را|رو)\s*(?:بدم|بدهم|بپردازم)$/i, 'پرداخت $1'],
    [/^(.+?)\s+(?:را|رو)?\s*(?:بخورم|مصرف\s*کنم|میل\s*کنم)$/i, 'خوردن $1'],
    [/^(.+?)\s+(?:را|رو)?\s*(?:بنوشم)$/i, 'نوشیدن $1'],
    [/^(.+?)\s+(?:را|رو)?\s*(?:بخرم|تهیه\s*کنم)$/i, 'خرید $1'],
    [/^(.+?)\s+(?:را|رو)?\s*(?:بفرستم|ارسال\s*کنم)$/i, 'ارسال $1'],
    [/^(.+?)\s+(?:را|رو)?\s*(?:بنویسم|ثبت\s*کنم)$/i, 'ثبت $1'],
    [/^(.+?)\s+(?:را|رو)?\s*(?:انجام\s*بدم|انجام\s*دم)$/i, 'انجام $1'],
    [/^(?:به\s+)?(.+?)\s+(?:برم|برویم)$/i, 'رفتن به $1'],
    [/^بیدار\s*(?:بشم|شم|شوم)$/i, 'بیدار شدن'],
  ];
  for (const [pattern, replacement] of rewrites) {
    if (pattern.test(title)) {
      title = title.replace(pattern, replacement).trim();
      break;
    }
  }
  return title
    .replace(/\s+(?:را|رو)$/i, '')
    .replace(/^(?:را|رو)\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function formatPersianClockForSpeech(timeHHMM: string): string {
  const m = persianDigitsToAscii(timeHHMM).match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return toPersianDigits(timeHHMM);
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (mm === 0) return toPersianDigits(String(hh));
  return `${toPersianDigits(String(hh))} و ${toPersianDigits(String(mm))} دقیقه`;
}

export function formatSmartReminderSpokenText(rawTitle: string, timeHHMM: string, selfName?: string): string {
  const cleanTitle = formatSmartReminderTitle(rawTitle) || rawTitle.trim() || 'یادآوری';
  const name = (selfName || '').trim() || 'دوست';
  const clockText = formatPersianClockForSpeech(timeHHMM);

  if (cleanTitle === 'خوردن قرص') {
    return `${name}، ساعت ${clockText} هست؛ وقت قرص خوردنت هست.`;
  }
  if (cleanTitle === 'خوردن قرص‌ها' || cleanTitle === 'خوردن داروها') {
    const noun = cleanTitle === 'خوردن قرص‌ها' ? 'قرص‌هات' : 'داروهات';
    return `${name}، ساعت ${clockText} هست؛ وقت خوردن ${noun} هست.`;
  }
  if (cleanTitle === 'خوردن دارو') {
    return `${name}، ساعت ${clockText} هست؛ وقت خوردن داروت هست.`;
  }
  if (/^(?:خوردن|مصرف|نوشیدن|پرداخت|خرید|تماس با|پیام به|ارسال|انجام|رفتن به|بیدار شدن)(?=$|[\s‌])/.test(cleanTitle)) {
    return `${name}، ساعت ${clockText} هست؛ وقت ${cleanTitle} هست.`;
  }
  if (/^وقت(?=$|[\s‌])/.test(cleanTitle)) {
    return `${name}، ساعت ${clockText} هست؛ ${cleanTitle} هست.`;
  }
  return `${name}، ساعت ${clockText} هست؛ یادآوری برای «${cleanTitle}» را فراموش نکن.`;
}

export function extractSmartShoppingItems(rawCommand: string): string[] {
  let cleaned = rawCommand
    .replace(/^(?:لطفاً|لطفا|میشه|می[\s‌]*شه|بفرما|رفیق(?:و)?|برام|برای من)\s+/gi, '')
    .replace(/(?:رو|را)?\s*(?:توی|تو|به|در)?\s*(?:لیست\s*خرید|سبد\s*خرید)(?:\s*(?:خودت|رفیق(?:و)?|برنامه|امروز|فردا|خانه|منزل|فوری))*/gi, ' ')
    .replace(/(?:اضافه\s*کنید|اضافه\s*کن|بنویسید|بنویس|ثبت\s*کنید|ثبت\s*کن|بذارید|بذار|بزارید|بزار|بگذارید|بگذار|وارد\s*کنید|وارد\s*کن|یادداشت\s*کنید|یادداشت\s*کن)/gi, ' ')
    .replace(/[.!؟،,;]+/g, '،')
    .replace(/\s+/g, ' ')
    .trim();

  // Strip leftover request wrappers such as «امروز خرید ...» at the start without deleting «یک کیلو ...»
  for (let i = 0; i < 4; i += 1) {
    const next = cleaned
      .replace(/^(?:لطفاً|لطفا|میشه|می[\s‌]*شه|برام|برای من|رفیق(?:و)?|امروز|فردا|باید|می[\s‌]*خوام|هم|رو|را|که)\s+/i, '')
      .replace(/^(?:خرید|اقلام|موارد|چیزهای|اینا|این)\s+(?=\S)/i, '')
      .replace(/\s+(?:رو|را|هم|بخرم|بخریم|بگیرم|بگیریم)$/i, '')
      .trim();
    if (next === cleaned) break;
    cleaned = next;
  }

  return cleaned
    .split(/\s*(?:،|,|\n|\s+و\s+)\s*/)
    .map((item) =>
      item
        .replace(/^(?:خرید|امروز|فردا|رو|را|هم|باید)\s+(?=\S)/i, '')
        .replace(/\s+(?:رو|را|هم|بخرم|بخریم)$/i, '')
        .trim()
    )
    .filter((item) => item.length >= 2);
}

interface ParsedReminderDetails {
  operations: AssistantBatchOperation[];
  reason?: 'no_time' | 'invalid_or_past_time' | 'missing_title';
  extractedTitle?: string;
  firstSlot?: {dateKey: string; reminderTime: string; reminderAt: number};
}

function parseReminderBatchDetailed(rawTranscript: string, now = new Date()): ParsedReminderDetails | null {
  // Persian on-device ASR can hear «یادآور» as «جانور». Repair only when followed by a reminder verb.
  const preNormalized = persianDigitsToAscii(rawTranscript)
    .replace(/(^|[\s‌])جانور(?=\s*(?:(?:رو|را)\s*)?(?:بذار|بزار|بگذار))/gi, '$1یادآور')
    .replace(/(^|[\s‌])یاد[آا]ور\s+بزرگ(?=$|[\s‌])/gi, '$1یادآور بذار')
    .replace(/(^|[\s‌])برا(?=[\s‌])/g, '$1برای')
    .replace(/پس\s+فردا/g, 'پس‌فردا');
  const raw = normalizeSpokenReminderTimes(preNormalized);
  const normalizedRaw = normalizeAssistantText(raw);
  if (!REMINDER_INTENT_REGEX.test(normalizedRaw)) return null;

  const clockPattern = /(?:برای\s*)?(?:(امروز|پس[\s‌]*فردا|فردا|امشب)\s+)?(?:برای\s*)?ساعت[\s‌]*(\d{1,2})(?::(\d{1,2}))?(?:\s*(?:دقیقه|دقه|دیقه))?(?:\s+(بامداد|صبح|ظهر|بعدازظهر|عصر|شب))?(?:\s+(امروز|امشب|پس[\s‌]*فردا|فردا))?/gi;
  type TimeToken =
    | {kind: 'clock'; index: number; end: number; match: RegExpMatchArray}
    | {kind: 'relative'; index: number; end: number; deltaMinutes: number};

  const tokens: TimeToken[] = [];
  for (const m of raw.matchAll(clockPattern)) {
    const idx = m.index ?? 0;
    tokens.push({kind: 'clock', index: idx, end: idx + m[0].length, match: m});
  }
  for (const m of raw.matchAll(REMINDER_RELATIVE_REGEX)) {
    const idx = m.index ?? 0;
    const deltaMinutes = parseRelativeOffsetMinutes(m[1] || '');
    if (deltaMinutes !== null && deltaMinutes > 0) {
      // Avoid overlapping with clock tokens
      const overlaps = tokens.some((t) => idx < t.end && idx + m[0].length > t.index);
      if (!overlaps) {
        tokens.push({kind: 'relative', index: idx, end: idx + m[0].length, deltaMinutes});
      }
    }
  }
  tokens.sort((a, b) => a.index - b.index);

  if (tokens.length === 0) {
    const fallbackTitle = formatSmartReminderTitle(raw);
    return {
      operations: [],
      reason: /ساعت|دقیقه|دقه|دیقه/.test(raw) ? 'invalid_or_past_time' : 'no_time',
      extractedTitle: fallbackTitle.length >= 2 ? fallbackTitle : undefined,
    };
  }

  const operations: AssistantBatchOperation[] = [];
  let previousPeriod = '';
  let previousDayToken = '';
  let firstSlot: {dateKey: string; reminderTime: string; reminderAt: number} | undefined;

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    const segmentEnd = index + 1 < tokens.length ? tokens[index + 1].index : raw.length;
    const prefix = index === 0 ? raw.slice(0, token.index) : '';
    const suffix = raw.slice(token.end, segmentEnd);
    const title = formatSmartReminderTitle(`${prefix} ${suffix}`);

    let target: Date;
    let dateKey: string;
    let reminderTime: string;

    if (token.kind === 'relative') {
      target = new Date(now.getTime() + token.deltaMinutes * 60_000);
      target.setSeconds(0, 0);
      if (target.getTime() <= now.getTime()) {
        target = new Date(now.getTime() + Math.max(60_000, token.deltaMinutes * 60_000));
      }
      dateKey = formatLocalDateKey(target);
      reminderTime = `${String(target.getHours()).padStart(2, '0')}:${String(target.getMinutes()).padStart(2, '0')}`;
    } else {
      const match = token.match;
      let hour = Number(match[2]);
      const minute = Number(match[3] || 0);
      const period = match[4] || previousPeriod;
      const dayToken = (match[1] || match[5] || previousDayToken).replace(/[\s‌]+/g, '');
      previousPeriod = period;
      previousDayToken = dayToken;

      let effectiveOffset = dayToken === 'پسفردا' ? 2 : dayToken === 'فردا' ? 1 : 0;
      if (hour === 12 && (dayToken === 'امشب' || period === 'شب' || period === 'بامداد')) {
        hour = 0;
        if (effectiveOffset === 0 && dayToken === 'امشب') effectiveOffset = 1;
      } else if (period === 'ظهر') {
        if (hour >= 1 && hour < 12) {
          // 1..11 «ظهر» doesn't usually mean AM unless 12 «ظهر» (12:00); keep 12 as 12, 1..4 as PM
          if (hour <= 4) hour += 12;
        }
      } else if (
        period !== 'صبح' &&
        period !== 'بامداد' &&
        hour < 12 &&
        (period === 'بعدازظهر' || period === 'عصر' || period === 'شب' || dayToken === 'امشب')
      ) {
        hour += 12;
      }
      if ((period === 'صبح' || period === 'بامداد') && hour === 12) hour = 0;
      if (hour === 24 && minute === 0) {
        hour = 0;
        effectiveOffset += 1;
      }
      if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
        return {operations: [], reason: 'invalid_or_past_time'};
      }

      target = new Date(now);
      target.setDate(target.getDate() + effectiveOffset);
      target.setHours(hour, minute, 0, 0);
      if (target.getTime() <= now.getTime()) {
        if (!period && hour < 12 && hour + 12 <= 23 && (dayToken === '' || dayToken === 'امروز')) {
          // «امروز ساعت ۱» after 1 AM means 13:00 today, never 01:00 AM.
          const sameDayPm = new Date(now);
          sameDayPm.setHours(hour + 12, minute, 0, 0);
          if (sameDayPm.getTime() > now.getTime()) {
            hour += 12;
            target = sameDayPm;
          } else if (!dayToken) {
            effectiveOffset = 1;
            target.setDate(target.getDate() + 1);
          } else {
            return {operations: [], reason: 'invalid_or_past_time'};
          }
        } else if (!dayToken) {
          effectiveOffset = 1;
          target.setDate(target.getDate() + 1);
        } else if (dayToken !== 'فردا' && dayToken !== 'پسفردا') {
          return {operations: [], reason: 'invalid_or_past_time'};
        }
      }

      dateKey = formatLocalDateKey(target);
      reminderTime = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
    }

    if (!firstSlot) {
      firstSlot = {dateKey, reminderTime, reminderAt: target.getTime()};
    }
    if (!title) {
      return {operations: [], reason: 'missing_title', firstSlot};
    }

    operations.push({
      type: 'add_goal',
      title,
      dateKey,
      reminderTime,
      reminderAt: target.getTime(),
    });
  }

  return {operations, firstSlot};
}

export function parseReminderBatch(rawTranscript: string): AssistantBatchOperation[] | null {
  const details = parseReminderBatchDetailed(rawTranscript);
  if (!details) return null;
  return details.operations;
}

export function parseOfflineAssistantCommand(
  rawTranscript: string,
  ctx: AssistantEngineContext
): AssistantCommandResult | null {
  const selfName = getSelfName(ctx.settings, ctx.deviceOwner);
  const assistantName = ctx.settings.assistantName?.trim() || 'رفیقو';
  const wake = extractCommandAfterWakeWord(rawTranscript, assistantName);

  if (wake.matched && wake.onlyWakeWord) {
    return {
      action: 'answer',
      replyText: `جانم ${selfName}؟ گوش می‌کنم، بفرمایید.`,
    };
  }

  const commandRaw = wake.matched ? wake.command : rawTranscript.trim();
  const norm = persianDigitsToAscii(normalizeAssistantText(commandRaw));
  if (!norm) return null;

  // Cancellation always wins while any multi-turn assistant intent is pending.
  if (ctx.pendingIntent && /^(لغو(ش)? کن|لغو|کنسل(ش)? کن|کنسل|بی ?خیال|بیخیال|ولش کن|نفرست|زنگ نزن|تماس نگیر|پشیمون شدم|انصراف|نه|خیر)$/.test(norm)) {
    return {
      action: 'answer',
      replyText:
        ctx.pendingIntent.type === 'awaiting_call_confirmation'
          ? 'باشه، تماس لغو شد و شماره‌گیری انجام نمی‌دم.'
          : ctx.pendingIntent.type === 'awaiting_search_query'
            ? 'باشه، جستجو لغو شد.'
            : ctx.pendingIntent.type === 'awaiting_reminder_time' || ctx.pendingIntent.type === 'awaiting_reminder_title'
              ? 'باشه، یادآور لغو شد و ثبت نشد.'
              : 'باشه، پیامک لغو شد و هیچ پیامی ارسال نمی‌شه.',
    };
  }

  if (ctx.pendingIntent?.type === 'awaiting_reminder_time') {
    const looksLikeNewOtherCommand =
      /(لیست خرید|سبد خرید|تماس بگیر|زنگ بزن|پیامک|باز کن|بازش کن|سایلنت|ویبره|چراغ قوه|رادیو|ساعت چنده)/.test(norm) &&
      !REMINDER_INTENT_REGEX.test(norm);
    if (!looksLikeNewOtherCommand) {
      const pendingTitle = ctx.pendingIntent.reminderTitle?.trim() || '';
      const usePendingTitle = pendingTitle && pendingTitle !== 'یادآوری' ? pendingTitle : '';
      const standalone = REMINDER_INTENT_REGEX.test(norm) ? parseReminderBatchDetailed(commandRaw) : null;
      if (standalone?.operations.length) {
        return {
          action: 'execute_batch',
          batchOperations: standalone.operations,
          replyText: `${standalone.operations.length} یادآوری شناسایی شد؛ در حال ثبت آن هستم.`,
        };
      }
      const hasTimeKeyword = /(?:ساعت|دقیقه|دقه|دیقه|ربع|نیم\s*ساعت|صبح|ظهر|عصر|شب|بامداد)/i.test(commandRaw);
      const normalizedTimeInput = hasTimeKeyword ? commandRaw : `ساعت ${commandRaw}`;
      const candidatePhrase = usePendingTitle
        ? `یادآور بذار ${usePendingTitle} ${normalizedTimeInput}`
        : `یادآور بذار ${normalizedTimeInput}`;
      const continued = parseReminderBatchDetailed(candidatePhrase);
      if (continued?.operations.length) {
        return {
          action: 'execute_batch',
          batchOperations: continued.operations,
          replyText: `${continued.operations.length} یادآوری شناسایی شد؛ در حال ثبت آن هستم.`,
        };
      }
      if (continued?.reason === 'missing_title' && continued.firstSlot) {
        return {
          action: 'ask_reminder_title',
          reminderDateKey: continued.firstSlot.dateKey,
          reminderTime: continued.firstSlot.reminderTime,
          reminderAt: continued.firstSlot.reminderAt,
          replyText: `برای ساعت ${toPersianDigits(continued.firstSlot.reminderTime)} چه موضوعی را یادآوری کنم؟`,
        };
      }
      return {
        action: 'ask_reminder_time',
        reminderTitle: usePendingTitle || 'یادآوری',
        replyText: 'زمانی که گفتی قابل ثبت نیست یا گذشته است. لطفاً یک زمان آینده مثل «۱۰ دقیقه دیگه» یا «فردا ساعت ۹ صبح» بگو.',
      };
    }
  }

  if (ctx.pendingIntent?.type === 'awaiting_reminder_title' && ctx.pendingIntent.pendingReminderSlot) {
    const cleanTitle = formatSmartReminderTitle(commandRaw) || commandRaw.trim();
    if (cleanTitle.length >= 2) {
      const slot = ctx.pendingIntent.pendingReminderSlot;
      const nowMs = Date.now();
      let reminderAt = slot.reminderAt;
      let dateKey = slot.dateKey;
      if (reminderAt <= nowMs) {
        const [hh, mm] = slot.reminderTime.split(':').map(Number);
        const nextDay = new Date(nowMs);
        nextDay.setDate(nextDay.getDate() + 1);
        nextDay.setHours(hh || 8, mm || 0, 0, 0);
        reminderAt = nextDay.getTime();
        dateKey = addDaysKey(getTodayKey(), 1);
      }
      return {
        action: 'execute_batch',
        batchOperations: [
          {
            type: 'add_goal',
            title: cleanTitle,
            dateKey,
            reminderTime: slot.reminderTime,
            reminderAt,
          },
        ],
        replyText: `یادآور «${cleanTitle}» برای ساعت ${toPersianDigits(slot.reminderTime)} ثبت می‌شود.`,
      };
    }
    return {
      action: 'ask_reminder_title',
      reminderDateKey: ctx.pendingIntent.pendingReminderSlot.dateKey,
      reminderTime: ctx.pendingIntent.pendingReminderSlot.reminderTime,
      reminderAt: ctx.pendingIntent.pendingReminderSlot.reminderAt,
      replyText: 'موضوع یادآور واضح نبود؛ لطفاً بنویس یا بگو چه کاری را یادآوری کنم.',
    };
  }

  // Direct navigation requests for Refigho's own sections must run BEFORE reminder & external-app parsers
  // so «یادآور رفیقو رو باز کن» or «لیست خرید رفیقو رو باز کن» opens the internal screen instead of searching Android apps.
  const isNavVerb = /(برو به|باز کن(?:ید)?|بازش کن(?:ید)?|نشان بده|نشون بده|بیار بالا)/.test(norm);
  if (isNavVerb && /(لیست خرید|سبد خرید|یادآور|یاداور|یادآورها|تنظیمات رفیقو|تنظیم و نصب|بخش تنظیمات|بخش یادآور|بخش خرید)/.test(norm)) {
    if (/(یادآور|یاداور|یادآورها)/.test(norm)) {
      return {
        action: 'open_tab',
        tab: 'today',
        todaySection: 'reminders',
        replyText: 'بخش یادآورهای رفیقو باز شد.',
      };
    }
    if (/(لیست خرید|سبد خرید)/.test(norm)) {
      return {
        action: 'open_tab',
        tab: 'today',
        todaySection: 'shopping_meals',
        replyText: 'بخش لیست خرید رفیقو باز شد.',
      };
    }
    if (/(تنظیمات رفیقو|تنظیم و نصب|بخش تنظیمات)/.test(norm)) {
      return {
        action: 'open_tab',
        tab: 'sync',
        replyText: 'بخش تنظیم و نصب رفیقو باز شد.',
      };
    }
  }

  // Multi-step local command: create a dated goal/reminder and add shopping items.
  // Split only when the second clause has an explicit shopping-list action, so
  // conjunctions inside item names (e.g. «شیر و نان») remain intact.
  const asciiCommand = persianDigitsToAscii(commandRaw);
  const compoundShopping = asciiCommand.match(
    /^(.*?)\s+و\s+(.+?)\s+(?:رو|را)\s*(?:هم\s*)?(?:به|توی|در)\s*(?:لیست خرید|سبد خرید)\s*(?:اضافه کن|بذار|بگذار|ثبت کن)\s*$/i
  );
  if (compoundShopping) {
    const firstClause = compoundShopping[1].trim();
    const reminderMatch = firstClause.match(
      /^(?:برای\s+)?(امروز|فردا)\s+ساعت\s+(\d{1,2})(?::(\d{1,2}))?\s*(صبح|بعدازظهر|عصر|شب)\s+یادآوری\s+کن\s*(?:که\s*)?(.+)$/i
    );
    if (reminderMatch) {
      let hour = Number(reminderMatch[2]);
      const minute = Number(reminderMatch[3] || 0);
      const period = reminderMatch[4];
      if (period !== 'صبح' && hour < 12) hour += 12;
      if (period === 'صبح' && hour === 12) hour = 0;
      const title = formatSmartReminderTitle(reminderMatch[5]) || reminderMatch[5].trim().replace(/[.!؟]+$/, '');
      const shoppingTitles = extractSmartShoppingItems(compoundShopping[2]);
      if (title && shoppingTitles.length > 0 && hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
        return {
          action: 'execute_batch',
          batchOperations: [
            {
              type: 'add_goal',
              title,
              dateKey: addDaysKey(getTodayKey(), reminderMatch[1] === 'فردا' ? 1 : 0),
              reminderTime: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
              reminderAt: (() => {
                const target = new Date();
                target.setDate(target.getDate() + (reminderMatch[1] === 'فردا' ? 1 : 0));
                target.setHours(hour, minute, 0, 0);
                return target.getTime();
              })(),
            },
            {type: 'add_shopping_items', titles: shoppingTitles},
          ],
          replyText: 'دو کار شناسایی شد؛ در حال ثبت و بررسی جداگانه هر دو مورد هستم.',
        };
      }
    }

    // Also accept colloquial reminder phrasing such as «برای ساعت ۱۰ امشب زمان بزار»
    // before the shopping-list clause; the generic parser handles date inheritance.
    const reminderOperations = parseReminderBatch(firstClause);
    const shoppingTitles = extractSmartShoppingItems(compoundShopping[2]);
    if (reminderOperations?.length && shoppingTitles.length > 0) {
      return {
        action: 'execute_batch',
        batchOperations: [...reminderOperations, {type: 'add_shopping_items', titles: shoppingTitles}],
        replyText: `${reminderOperations.length + 1} عملیات شناسایی شد؛ در حال ثبت جداگانه آن‌ها هستم.`,
      };
    }
    if (reminderOperations && reminderOperations.length === 0) {
      const reminderTitle = commandRaw
        .replace(/(?:لطفاً|لطفا|میشه|می\s*شه|رفیق(?:و)?)/gi, ' ')
        .replace(/(?:یادآور(?:ی)?|یادم\s*بنداز|یادآوری\s*کن|یادآورم\s*کن|زمان)/gi, ' ')
        .replace(/(?:رو|را)?\s*(?:بذار|بزار|بگذار|بدم|بذارم|بزارم|بگذارم|کنید|کن|تنظیم\s*کن|ثبت\s*کن|بساز|ایجاد\s*کن)/gi, ' ')
        .replace(/[.!؟،,;]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (/ساعت/.test(commandRaw)) {
        return {action: 'answer', replyText: 'زمانی که گفتی قابل ثبت نیست یا گذشته است. لطفاً یک ساعت آینده و متن یادآوری را بگو.'};
      }
      return {action: 'ask_reminder_time', reminderTitle: reminderTitle.length >= 2 ? reminderTitle : 'یادآوری', replyText: `حتماً، یادآوری «${reminderTitle || 'موردی که گفتی'}» رایگان است. برای چه روز و ساعتی؟`};
    }
  }

  // Explicit reminder language must win over the generic Android alarm route.
  // This supports one or several time-based reminders (clock or relative) in a single spoken sentence.
  if (!compoundShopping) {
    const detailed = parseReminderBatchDetailed(commandRaw);
    if (detailed?.operations.length) {
      return {
        action: 'execute_batch',
        batchOperations: detailed.operations,
        replyText: `${detailed.operations.length} یادآوری شناسایی شد؛ در حال ثبت جداگانه آن‌ها هستم.`,
      };
    }
    if (detailed) {
      if (detailed.reason === 'missing_title' && detailed.firstSlot) {
        return {
          action: 'ask_reminder_title',
          reminderDateKey: detailed.firstSlot.dateKey,
          reminderTime: detailed.firstSlot.reminderTime,
          reminderAt: detailed.firstSlot.reminderAt,
          replyText: `حتماً، برای ساعت ${toPersianDigits(detailed.firstSlot.reminderTime)} چه موضوعی را یادآوری کنم؟`,
        };
      }
      if (detailed.reason === 'invalid_or_past_time') {
        return {
          action: 'ask_reminder_time',
          reminderTitle: detailed.extractedTitle || 'یادآوری',
          replyText: 'زمانی که گفتی قابل ثبت نیست یا گذشته است. لطفاً یک ساعت آینده (مثلاً «۱۰ دقیقه دیگه» یا «فردا ساعت ۹ صبح») بگو.',
        };
      }
      const extracted = detailed.extractedTitle;
      if (!extracted && ctx.conversationHistory?.length) {
        const lastUserWithTime = [...ctx.conversationHistory]
          .reverse()
          .find((m) => m.role === 'user' && m.text.trim() !== rawTranscript.trim() && /ساعت|دقیقه|فردا|امروز/.test(m.text));
        if (lastUserWithTime) {
          const recovered = parseReminderBatchDetailed(lastUserWithTime.text);
          if (recovered?.operations.length) {
            return {
              action: 'execute_batch',
              batchOperations: recovered.operations,
              replyText: `${recovered.operations.length} یادآوری در بخش یادآور رفیقو ثبت شد.`,
            };
          }
        }
      }
      return {
        action: 'ask_reminder_time',
        reminderTitle: extracted || 'یادآوری',
        replyText: extracted
          ? `حتماً، برای یادآور «${extracted}» در یادآور رفیقو، چه روز و ساعتی ثبتش کنم؟`
          : 'حتماً، یادآورهای رفیقو به‌طور پیش‌فرض در بخش یادآور خود رفیقو ثبت می‌شوند. برای چه ساعتی و چه کاری یادآور بگذارم؟',
      };
    }
  }
  if (ctx.pendingIntent?.type === 'awaiting_music_source') {
    if (norm.includes('رادیو')) return {action: 'play_radio', query: 'iran', replyText: 'رادیو را باز می‌کنم و پخش را شروع می‌کنم.'};
    if (/^(1|یک|اول|اولی)$/.test(norm) || /(رفیقو|داخل برنامه|داخل رفیقو)/.test(norm)) {
      return {action: 'ask_music_query', query: 'internal', replyText: 'چه آهنگی پخش کنم؟ اسم آهنگ یا خواننده را بگو.'};
    }
    if (/^(2|دو|دوم|دومی)$/.test(norm) || /(گوشی|موبایل|تلفن همراه)/.test(norm)) {
      return {action: 'ask_music_query', query: 'device', replyText: 'چه آهنگی پخش کنم؟ اسمش را بگو؛ بعد فهرست فایل‌های صوتی گوشی را باز می‌کنم تا انتخابش کنی.'};
    }
    return {action: 'answer', replyText: 'برای پخش داخل رفیقو عدد یک و برای پخش آهنگ‌های گوشی عدد دو را بگو. برای رادیو هم بگو «رادیو».'};
  }
  if (ctx.pendingIntent?.type === 'awaiting_music_query') {
    if (norm.includes('رادیو')) return {action: 'play_radio', query: 'iran', replyText: 'رادیو را باز می‌کنم و پخش را شروع می‌کنم.'};
    if (!commandRaw.trim()) return {action: 'answer', replyText: 'اسم آهنگ یا خواننده را بگو.'};
    return ctx.pendingIntent.musicSource === 'device'
      ? {action: 'play_device_music', query: commandRaw.trim(), replyText: `آهنگ «${commandRaw.trim()}» را در فایل‌های صوتی گوشی جستجو می‌کنم.`}
      : {action: 'play_music', query: commandRaw.trim(), replyText: `آهنگ «${commandRaw.trim()}» را در رفیقو جستجو و پخش می‌کنم.`};
  }
  if (ctx.pendingIntent?.type === 'awaiting_sms_confirmation') {
    if (/^(تایید|تأیید|بله|آره|اره|درسته|درست است|ارسال کن|بفرست|اوکی|باشه|تایید ارسال پیامک|تأیید ارسال پیامک|تایید و ارسال|تأیید و ارسال)$/.test(norm)) {
      return {action: 'send_sms', targetName: ctx.pendingIntent.targetName, targetPhone: ctx.pendingIntent.targetPhone, smsBody: ctx.pendingIntent.smsBody, replyText: 'تأیید شد؛ پیامک را ارسال می‌کنم.'};
    }
    return {action: 'answer', replyText: 'پیام هنوز ارسال نشده. برای ارسال بگو «تأیید» و برای انصراف بگو «لغو کن».'};
  }
  if (ctx.pendingIntent?.type === 'awaiting_call_confirmation') {
    if (/^(تایید|تأیید|بله|آره|اره|درسته|درست است|تماس بگیر|زنگ بزن|اوکی|باشه|تایید تماس|تأیید تماس|تایید و برقراری تماس|تأیید و برقراری تماس)$/.test(norm)) {
      return {
        action: 'make_call',
        targetName: ctx.pendingIntent.targetName,
        targetPhone: ctx.pendingIntent.targetPhone,
        replyText: 'تأیید شد؛ شماره‌گیر را باز می‌کنم.',
      };
    }
    return {action: 'answer', replyText: 'تماس هنوز برقرار نشده. برای تماس بگو «تأیید» و برای انصراف بگو «لغو کن».'};
  }

  // Handle pending SMS conversation turn first
  if (ctx.pendingIntent?.type === 'awaiting_sms_body') {
    if (/^(لغو|کنسل|بی خیال|بیخیال|نفرست|ولش کن|پشیمون شدم|انصراف)/.test(norm)) {
      return {
        action: 'answer',
        replyText: 'باشه، ارسال پیامک لغو شد.',
      };
    }
    const smsBody = commandRaw.replace(/^(بگو|بنویس|بنوس|متنش|پیامش)\s+/i, '').trim();
    if (smsBody) {
      return {
        action: 'send_sms',
        targetName: ctx.pendingIntent.targetName,
        targetPhone: ctx.pendingIntent.targetPhone,
        smsBody,
        replyText: `پیامک به ${ctx.pendingIntent.targetName || 'مخاطب'} با متن «${smsBody}» ارسال می‌شود.`,
      };
    }
  }

  if (ctx.pendingIntent?.type === 'awaiting_sms_recipient') {
    if (/^(لغو|کنسل|بی خیال|بیخیال|نفرست|ولش کن|انصراف)/.test(norm)) {
      return {
        action: 'answer',
        replyText: 'باشه، ارسال پیامک لغو شد.',
      };
    }
    const matched = findBestContactMatch(
      commandRaw,
      ctx.syncedContacts,
      ctx.callers,
      ctx.settings,
      ctx.deviceOwner
    );
    if (matched) {
      return {
        action: 'ask_sms_body',
        targetName: matched.name,
        targetPhone: matched.phone,
        replyText: `متن پیامک برای ${matched.name} چی باشه؟`,
      };
    }
    return {
      action: 'ask_sms_body',
      replyText: `مخاطبی با نام «${commandRaw}» در دفترچه همگام‌شده پیدا نشد. لطفاً نام کامل مخاطب را بگویید یا برای انصراف بگویید «لغو کن».`,
    };
  }

  // 1. Time & Date
  if (
    /(ساعت چنده|ساعت چیه|چند ساعته|تایم چنده|الان ساعت|تاریخ امروز|امروز چندمه|امروز چه روزی)/.test(norm) ||
    norm === 'ساعت' ||
    norm === 'تاریخ'
  ) {
    const {timeStr, dateStr} = getCurrentPersianTimeAndDate();
    if (norm.includes('تاریخ') || norm.includes('چندمه') || norm.includes('چه روزی')) {
      return {
        action: 'tell_time',
        replyText: `${selfName} جان، امروز ${dateStr} و ساعت ${timeStr} است.`,
      };
    }
    return {
      action: 'tell_time',
      replyText: `${selfName} جان، الان ساعت ${timeStr} و امروز ${dateStr} است.`,
    };
  }

  // 2. End Call
  if (
    /(قطع کن تماس|تماس رو قطع|تماس را قطع|گوشی رو قطع|گوشی را قطع|تلفن رو قطع|تلفن را قطع|پایان تماس)/.test(norm)
  ) {
    return {
      action: 'end_call',
      replyText: 'باشه، تماس قطع می‌شود.',
    };
  }

  // 3. Audio Recording Stop (check BEFORE start!)
  if (
    /(ضبط رو متوقف|ضبط را متوقف|ضبط صدا رو قطع|ضبط را قطع|توقف ضبط|پایان ضبط|ضبط رو ببند|بسه ضبط)/.test(norm)
  ) {
    return {
      action: 'record_audio_stop',
      replyText: 'ضبط صدا متوقف و ذخیره می‌شود.',
    };
  }

  // 4. Camera Photo & Video & Audio Record Start
  if (/(عکس بگیر|عکس بنداز|عکس بگیرم|یه عکس|یک عکس|ی عکس|عکسی بگیر|عکاسی کن|دوربین عکس|دکمه شاتر|شاتر( رو| را)? بزن|عکس( رو| را)? ثبت کن|تصویر بگیر|یه دونه عکس|ازم عکس بگیر)/.test(norm)) {
    return {
      action: 'take_photo',
      replyText: 'دوربین را برای گرفتن عکس باز می‌کنم.',
    };
  }

  if (/(فیلم بگیر|فیلم برداری|فیلمبرداری|ویدیو بگیر|ویدئو بگیر|ضبط ویدیو|ضبط ویدئو|فیلم رو شروع کن|فیلم را شروع کن|فیلمبرداری رو شروع کن|فیلمبرداری را شروع کن)/.test(norm)) {
    return {
      action: 'record_video',
      replyText: 'دوربین فیلم‌برداری را باز می‌کنم.',
    };
  }

  if (/(ضبط صدا|صدا ضبط کن|صدا را ضبط|صدا رو ضبط|ضبط کن)/.test(norm)) {
    return {
      action: 'record_audio_start',
      replyText: 'در حال شروع ضبط صدا روی گوشی هستم.',
    };
  }

  // 4b. Flashlight On / Off
  if (/(چراغ قوه|فلش|فلاش)/.test(norm)) {
    if (/(خاموش|ببند|قطع)/.test(norm)) {
      return {action: 'flashlight_off', replyText: 'چراغ قوه گوشی خاموش می‌شود.'};
    }
    return {action: 'flashlight_on', replyText: 'چراغ قوه گوشی روشن می‌شود.'};
  }

  // 4c. Screen Brightness
  if (/(نور صفحه|روشنایی صفحه|روشنایی گوشی|نور گوشی)/.test(norm)) {
    if (/(حداکثر|تا اخر|بالاترین|زیادترین)/.test(norm)) {
      return {action: 'brightness_max', replyText: 'نور صفحه نمایش روی حداکثر تنظیم می‌شود.'};
    }
    if (/(حداقل|کمترین|خیلی کم|تاریک)/.test(norm)) {
      return {action: 'brightness_min', replyText: 'نور صفحه نمایش به حداقل می‌رسد.'};
    }
    if (/(زیاد|بیشتر|بالا)/.test(norm)) {
      return {action: 'brightness_up', replyText: 'نور صفحه نمایش افزایش می‌یابد.'};
    }
    if (/(کم|پایین)/.test(norm)) {
      return {action: 'brightness_down', replyText: 'نور صفحه نمایش کاهش می‌یابد.'};
    }
  }

  // 4d. Quick Connectivity Settings (Wi-Fi / Internet / Bluetooth / Location)
  if (/(وای فای|وایفای|wifi)/.test(norm) && /(تنظیم|باز|روشن|خاموش|وصل|قطع|پنل)/.test(norm)) {
    return {action: 'open_wifi_settings', replyText: 'پنل سریع وای‌فای و اینترنت باز می‌شود.'};
  }
  if (/(دیتا|اینترنت همراه|نت گوشی|اینترنت گوشی)/.test(norm) && /(تنظیم|باز|روشن|خاموش|وصل|قطع|پنل)/.test(norm)) {
    return {action: 'open_mobile_data_settings', replyText: 'پنل سریع اینترنت و شبکه باز می‌شود.'};
  }
  if (/(بلوتوث|bluetooth)/.test(norm)) {
    return {action: 'open_bluetooth_settings', replyText: 'تنظیمات بلوتوث گوشی باز می‌شود.'};
  }
  if (/(لوکیشن|مکان یاب|جی پی اس|gps)/.test(norm) && /(تنظیم|باز|روشن|خاموش)/.test(norm)) {
    return {action: 'open_location_settings', replyText: 'تنظیمات مکان‌یاب گوشی باز می‌شود.'};
  }

  // 4e. Alarm & Timer
  if (/(الارم|بیدارباش|ساعت زنگ)/.test(norm)) {
    const asciiCmd = persianDigitsToAscii(commandRaw);
    const timeMatch = asciiCmd.match(/(\d{1,2})(?::| و )?(\d{1,2})?/);
    let hour = timeMatch ? parseInt(timeMatch[1], 10) : 7;
    const minute = timeMatch?.[2] ? parseInt(timeMatch[2], 10) : 0;
    if ((norm.includes('عصر') || norm.includes('شب')) && hour < 12) hour += 12;
    return {
      action: 'set_alarm',
      alarmHour: Math.max(0, Math.min(23, hour)),
      alarmMinute: Math.max(0, Math.min(59, minute)),
      goalTitle: 'یادآور دستیار',
      replyText: `آلارم برای ساعت ${toPersianDigits(String(hour).padStart(2, '0'))}:${toPersianDigits(String(minute).padStart(2, '0'))} تنظیم می‌شود.`,
    };
  }
  if (norm.includes('تایمر')) {
    const asciiCmd = persianDigitsToAscii(commandRaw);
    const numMatch = asciiCmd.match(/(\d{1,3})/);
    const mins = numMatch ? Math.max(1, parseInt(numMatch[1], 10)) : 5;
    return {
      action: 'set_timer',
      timerMinutes: mins,
      goalTitle: 'تایمر دستیار',
      replyText: `تایمر ${toPersianDigits(mins)} دقیقه‌ای تنظیم می‌شود.`,
    };
  }

  // 4f. Direct URL open or explicit File Download URL
  const directUrlMatch = commandRaw.match(/https?:\/\/\S+/i);
  if (directUrlMatch?.[0]) {
    const url = directUrlMatch[0];
    if (norm.includes('دانلود')) {
      return {
        action: 'download_url',
        downloadUrl: url,
        downloadTitle: 'فایل درخواستی',
        replyText: 'دانلود مستقیم فایل در نوار اعلان گوشی شروع می‌شود.',
      };
    }
    return {
      action: 'open_url',
      downloadUrl: url,
      replyText: 'لینک مورد نظر در مرورگر گوشی باز می‌شود.',
    };
  }

  // 4g. Navigation / Maps
  if (/^(?:مسیر|مسیریابی|نقشه)\s+(?:به|تا|سمت)?\s*(.+)$/.test(norm)) {
    const dest = commandRaw.replace(/^(?:مسیر|مسیریابی|نقشه)\s*(?:به|تا|سمت)?\s*/i, '').trim();
    if (dest) {
      return {
        action: 'open_navigation',
        query: dest,
        replyText: `مسیریاب برای «${dest}» باز می‌شود.`,
      };
    }
  }

  // 4h. Open or leave an installed app using everyday speech.
  const knownApps = [
    'رفیقو',
    'دوربین',
    'تلگرام',
    'واتساپ',
    'واتس‌اپ',
    'اینستاگرام',
    'اینستا',
    'روبیکا',
    'ایتا',
    'بله',
    'اسنپ',
    'نشان',
    'بلد',
    'گوگل مپ',
    'دیوار',
    'دیجی کالا',
    'دیجیکالا',
    'یوتیوب',
    'کروم',
    'ماشین حساب',
    'گالری',
    'تنظیمات',
    'کافه بازار',
    'بازار',
    'مایکت',
    'ساعت',
    'چت جی پی تی',
    'چت‌جی‌پی‌تی',
    'چت جی‌پی‌تی',
    'chatgpt',
    'chat gpt',
  ];
  const matchedApp = knownApps.find((a) => norm.includes(normalizeAssistantText(a))) || '';
  if (matchedApp && /(ببند|بندش|خارج شو|بیا بیرون|برو بیرون|جمعش کن|ازش بیا بیرون|ازش خارج شو)/.test(norm)) {
    return {action: 'close_app', targetName: matchedApp, query: matchedApp,
      replyText: `از ${matchedApp} خارج می‌شوم و به صفحه اصلی برمی‌گردم.`};
  }
  if (matchedApp && /(باز کن(?:ید)?|بازش کن(?:ید)?|اجرا کن(?:ید)?|بیار بالا|بیاور بالا|بیارش بالا|برو تو|برو داخل|بزن تو|برو توی|برو داخلش)/.test(norm) && !/(تب |بخش )/.test(norm)) {
    return {action: matchedApp === 'دوربین' ? 'take_photo' : 'open_app',
      targetName: matchedApp, query: matchedApp,
      replyText: matchedApp === 'دوربین' ? 'دوربین را باز می‌کنم.' : `در حال باز کردن «${matchedApp}» هستم.`};
  }

  // Any installed app name can be routed to Android's package-manager lookup.
  // This keeps app-launch commands local and free, even when the app is not in
  // the curated knownApps list above.
  if (!matchedApp) {
    const genericOpenAppMatch =
      norm.match(/^(?:(?:لطفا|لطفاً)\s+)?(?:(?:برام|برای من)\s+)?(?:(?:برنامه|اپلیکیشن|اپ)\s+)?(.+?)\s+(?:(?:رو|را)\s+)?(?:(?:برام|برای من)\s+)?(?:باز کن(?:ید)?|بازش کن(?:ید)?|اجرا کن(?:ید)?|بیار بالا|بیاور بالا|بیارش بالا|باز نمایید|بازش نمایید)$/) ||
      norm.match(/^(?:(?:لطفا|لطفاً)\s+)?(?:(?:برام|برای من)\s+)?(?:باز کن(?:ید)?|اجرا کن(?:ید)?|برو تو|برو توی|برو داخل|برو داخلش)\s+(.+)$/);
    const targetName = genericOpenAppMatch?.[1]?.replace(/^(?:برنامه|اپلیکیشن|اپ)\s+/i, '').replace(/\s+(?:رو|را)$/i, '').trim();
    if (targetName && targetName.length <= 80 && !/(تب |بخش |صفحه وب|لینک )/.test(targetName)) {
      return {
        action: 'open_app',
        targetName,
        query: targetName,
        replyText: `در حال باز کردن «${targetName}» هستم.`,
      };
    }
  }



  // 5. Ringer / Silent / Vibrate / Normal
  if (/(سایلنت|حالت سکوت|گوشی رو بی صدا|گوشی را بی صدا|ساکت کن گوشی)/.test(norm)) {
    return {
      action: 'ringer_silent',
      replyText: 'گوشی را روی حالت سکوت و سایلنت می‌گذارم.',
    };
  }

  if (/(ویبره|حالت لرزش|لرزش بگذار|روی ویبره)/.test(norm)) {
    return {
      action: 'ringer_vibrate',
      replyText: 'گوشی روی حالت ویبره قرار می‌گیرد.',
    };
  }

  if (/(حالت عادی|از سایلنت در بیار|از سکوت در بیار|بزار رو صدا|بذار روی صدا|زنگدار کن)/.test(norm)) {
    return {
      action: 'ringer_normal',
      replyText: 'حالت زنگ گوشی به وضعیت عادی برمی‌گردد.',
    };
  }

  // 6. Media Volume: check explicit minimum/down BEFORE maximum so
  // "صدا رو تا آخر کم کن" can never be mistaken for "تا آخر زیاد کن".
  if (/(صدا|ولوم|حجم صدا).*(تا اخر|تا ته|ته).*(کم|پایین|صفر)/.test(norm) ||
      /(صدا|ولوم|حجم صدا).*(کمترین|حداقل|صفر)/.test(norm)) {
    return {
      action: 'volume_min',
      replyText: 'صدای رسانه و زنگ گوشی تا حداقل پایین آورده شد.',
    };
  }

  if (/(صدا رو ببند|قطع صدا|میوت کن|صدا رو قطع کن|صدای گوشی رو قطع)/.test(norm)) {
    return {
      action: 'volume_mute',
      replyText: 'صدای رسانه گوشی قطع شد.',
    };
  }

  if (/(صدا.*حداکثر|صدا.*تا اخر|بلندترین صدا|ماکزیمم صدا)/.test(norm) &&
      !/(کم|پایین|صفر|قطع)/.test(norm)) {
    return {
      action: 'volume_max',
      replyText: 'صدای گوشی روی حداکثر تنظیم شد.',
    };
  }

  if (/(صدا.*زیاد|بلندتر کن|ببر بالا صدا|ولوم بالا)/.test(norm)) {
    return {
      action: 'volume_up',
      replyText: 'صدای گوشی بیشتر شد.',
    };
  }

  if (/(صدا.*کم|اروم تر کن|آروم تر کن|بیار پایین صدا|ولوم پایین)/.test(norm)) {
    return {
      action: 'volume_down',
      replyText: 'صدای گوشی کمتر شد.',
    };
  }

  // Telegram requests must never be treated as SMS.
  if (/تلگرام/.test(norm) && /(پیام|مسیج|بنویس|بفرست|ارسال)/.test(norm)) return {action: 'open_app', targetName: 'تلگرام', query: 'تلگرام', replyText: 'تلگرام را باز می‌کنم؛ اما ارسال پیام تلگرام را خودکار انجام نمی‌دهم. مخاطب و متن را داخل خود تلگرام بررسی و ارسال کن.'};

  // 7. Send SMS
  if (/(پیامک|اس ام اس|اس‌ام‌اس|پیام بده|پیام بفرست|مسیج)/.test(norm)) {
    const {targetRaw, bodyRaw} = extractRecipientAndSmsBody(commandRaw);
    if (!targetRaw) {
      return {
        action: 'ask_sms_body',
        replyText: 'به چه کسی پیامک بدم؟ لطفاً نام مخاطب را بگویید.',
      };
    }
    const contact = findBestContactMatch(
      targetRaw,
      ctx.syncedContacts,
      ctx.callers,
      ctx.settings,
      ctx.deviceOwner
    );
    if (!contact) {
      return {
        action: 'answer',
        replyText: `مخاطبی با نام «${targetRaw}» در دفترچه تلفن همگام‌شده پیدا نشد. از تب تماس و پیامک دفترچه را همگام کنید یا نام کامل را بگویید.`,
      };
    }
    if (bodyRaw) {
      return {
        action: 'send_sms',
        targetName: contact.name,
        targetPhone: contact.phone,
        smsBody: bodyRaw,
        replyText: `در حال ارسال پیامک به ${contact.name} هستم.`,
      };
    }
    return {
      action: 'ask_sms_body',
      targetName: contact.name,
      targetPhone: contact.phone,
      replyText: `متن پیامک برای ${contact.name} چی باشه؟`,
    };
  }

  // 8. Make a normal SIM phone call only.
  if (/(تماس بگیر|زنگ بزن|شماره بگیر|شماره‌گیری|تلفن بزن|تلفن کن)/.test(norm)) {
    const targetRaw = extractCallTarget(commandRaw);
    if (!targetRaw) {
      return {
        action: 'answer',
        replyText: 'نام شخص یا شماره مورد نظر برای تماس را نفرمودید. با چه کسی تماس بگیرم؟',
      };
    }
    const contact = findBestContactMatch(targetRaw, ctx.syncedContacts, ctx.callers, ctx.settings, ctx.deviceOwner);
    if (!contact?.phone) {
      return {
        action: 'answer',
        replyText: `شماره «${targetRaw}» در دفترچه تلفن همگام‌شده پیدا نشد. لطفاً دفترچه تلفن را همگام کنید یا شماره را مستقیم در دستور بنویسید.`,
      };
    }
    return {
      action: 'make_call',
      targetName: contact.name,
      targetPhone: contact.phone,
      replyText: `با ${contact.name} به شماره ${contact.phone} تماس بگیرم؟ اگر درست است بگو تأیید؛ برای انصراف بگو لغو کن.`,
    };
  }

  if (norm.includes('پادکست') && /(پخش|گوش|پیدا|جستجو|بذار|بگذار)/.test(norm)) {
    const query = commandRaw.replace(/^(لطفا|لطفاً)\s+/, '').replace(/(رو|را)?\s*(پخش کن|بذار|بگذار|پیدا کن|جستجو کن|گوش بده)$/,'').trim();
    return {
      action: 'play_podcast',
      query: query || 'پادکست فارسی',
      replyText: 'پادکست‌ها را جستجو می‌کنم و قسمت‌های قابل پخش را می‌آورم.',
    };
  }

  // 9. Radio / Music / Stop Audio
  if (/(پخش رو قطع|موزیک رو قطع|اهنگ رو قطع|رادیو رو قطع|صدا رو قطع|موزیک رو متوقف|اهنگ رو متوقف|رادیو رو متوقف|پخش متوقف|توقف پخش|ساکت شو|پلیر رو ببند|پلیر را ببند|بستن پلیر|بستن پخش کننده|پخش کننده رو ببند|پخش کننده را ببند)/.test(norm)) {
    return {
      action: 'stop_audio',
      replyText: 'پخش صدا متوقف شد.',
    };
  }

  const bareMusicRequest = norm
    .replace(/^(?:(?:لطفا|لطفاً|میشه|می شه|می‌شه|برام|برای من)\s+)+/, '')
    .replace(/\s+(لطفا|لطفاً)$/, '')
    .replace(/^(یه|یک)\s+/, '');
  if (/^(اهنگ|موزیک|موسیقی)(?: (رو|را))? (?:پخش کن|پخش بکن|بذار|بزار|بگذار|بزن|پخش)$/.test(bareMusicRequest) ||
      /^(اهنگ|موزیک|موسیقی) (میخوام|می خوام|می‌خوام)$/.test(bareMusicRequest)) {
    return {action: 'ask_music_source', replyText: 'از کجا پخش کنم؟ از داخل برنامه رفیقو عدد یک، از آهنگ‌های گوشی عدد دو؛ برای رادیو هم بگو رادیو.'};
  }

  // Radio is a local media command. Persian speakers commonly say «روشن کن»،
  // «راه بنداز» or «فعال کن» rather than «پخش کن»; keep all these variants
  // out of the cloud/coin-gated assistant path.
  const radioActivationVerb = /(روشن(?:ش)?\s*کن|فعال(?:ش)?\s*کن|راه\s*بنداز|راه\s*انداز|شروع(?:ش)?\s*کن|بذار|بزار|بگذار|پخش(?:ش)?\s*کن|باز(?:ش)?\s*کن|گوش\s*بده|روشن|فعال)/.test(norm);
  if (norm === 'رادیو' || (norm.includes('رادیو') && radioActivationVerb)) {
    let query = 'iran';
    if (/(جهان|خارجی|بین المللی)/.test(norm)) query = 'world';
    else if (/(ارام|لایت|پیانو)/.test(norm)) query = 'chill';
    else if (/(خبر|خبری)/.test(norm)) query = 'news';
    return {
      action: 'play_radio',
      query,
      replyText: 'چشم، رادیو را روشن می‌کنم و ایستگاه‌های قابل پخش را می‌آورم.',
    };
  }

  if ((norm.includes('موزیک') || norm.includes('اهنگ') || norm.includes('موسیقی')) && /(بذار|بگذار|پخش|گوش)/.test(norm)) {
    return {
      action: 'play_music',
      query: commandRaw,
      replyText: 'بخش موزیک شبانه را باز می‌کنم.',
    };
  }

  // 10. Morning Message Readout
  if (/(پیام صبح|پیام امروز|پیام روز رو بخوان|پیام صبحگاهی)/.test(norm)) {
    return {
      action: 'answer',
      replyText: `${ctx.morningMessage.title}. ${ctx.morningMessage.message} ${ctx.morningMessage.affirmation}`,
    };
  }

  // 10b. Daily 30-second Morning / Evening Briefing
  if (/(گزارش روز|گزارش شروع روز|خلاصه روز|خلاصه امروز|جمع‌بندی امشب|جمع بندی امشب|گزارش ۳۰ ثانیه|گزارش 30 ثانیه|وضعیت امروز)/.test(norm)) {
    const isEvening = /(امشب|شب|پایان روز)/.test(norm) || new Date().getHours() >= 17;
    return {
      action: 'daily_briefing',
      briefingMode: isEvening ? 'evening' : 'morning',
      replyText: isEvening ? 'در حال آماده‌سازی جمع‌بندی امشب هستم.' : 'در حال آماده‌سازی گزارش شروع روز هستم.',
    };
  }

  // 10c. Drive / Road Mode
  if (/(حالت رانندگی|حالت جاده|مود ماشین|مود رانندگی|صفحه رانندگی)/.test(norm)) {
    return {
      action: 'open_drive_mode',
      replyText: 'حالت ایمن رانندگی رفیقو با دکمه‌های بزرگ باز شد.',
    };
  }

  // 10d. Voice Shopping List Add
  const isShoppingListNavigation = /(باز کن|نشان بده|نشون بده|برو به|بخش|کجاست|چی داریم|چند تا|بخوان|بخون|پاک کن|حذف کن)/.test(norm);
  const hasShoppingAddVerb = /(اضافه کن|بنویس|ثبت کن|بذار|بزار|بگذار|وارد کن|یادداشت کن)/.test(norm);
  const hasDirectShoppingPrefix = /^(?:(?:لطفاً|لطفا|میشه|می[\s‌]*شه|برام|برای من)\s+)?(?:توی|تو|به|در)\s*(?:لیست خرید|سبد خرید)\s+\S+/.test(norm);
  if (
    !isShoppingListNavigation &&
    ((/(لیست خرید|سبد خرید|بخرم|بخریم)/.test(norm) && hasShoppingAddVerb) || hasDirectShoppingPrefix)
  ) {
    const items = extractSmartShoppingItems(commandRaw);
    if (items.length > 0) {
      return {
        action: 'add_shopping_item',
        shoppingItems: items,
        replyText: `${items.join(' و ')} به لیست خرید اضافه ${items.length > 1 ? 'شدند' : 'شد'}.`,
      };
    }
  }

  // 10e. Voice Expense Log
  if (/(هزینه|خرج|خریدم|پرداخت کردم|واریز کردم)/.test(norm) && /(ثبت کن|بنویس|اضافه کن|تومن|تومان|هزار|میلیون)/.test(norm)) {
    const asciiRaw = persianDigitsToAscii(commandRaw);
    const numMatch = asciiRaw.match(/(\d+(?:[.,/]\d+)?)\s*(میلیون|تومن|تومان|هزار)?/);
    if (numMatch) {
      let baseNum = parseFloat(numMatch[1].replace(/,/g, '').replace('/', '.'));
      const afterNum = norm.slice(Math.max(0, norm.indexOf(numMatch[1]) + numMatch[1].length));
      if (numMatch[2] === 'میلیون' || /^ ?میلیون/.test(afterNum)) {
        baseNum = Math.round(baseNum * 1_000_000);
      } else if (
        numMatch[2] === 'هزار' ||
        /هزار/.test(asciiRaw) ||
        (baseNum < 5000 && /(تومن|تومان)/.test(norm) && /(هزار|هزین|خرج|خرید)/.test(norm) && baseNum >= 1 && !asciiRaw.includes('000'))
      ) {
        if (/هزار/.test(asciiRaw)) {
          baseNum = Math.round(baseNum * 1000);
        }
      }
      const amount = Math.round(baseNum);
      if (amount > 0) {
        let expenseTitle = commandRaw
          .replace(new RegExp(numMatch[1].replace('.', '\\.'), 'g'), '')
          .replace(/(میلیون|هزار|تومان|تومن|هزینه|خرج|خریدم|پرداخت کردم|بابت|برای|ثبت کن|بنویس|اضافه کن|رو|را)/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        if (!expenseTitle) expenseTitle = 'هزینه روزانه';

        let expenseCategory: ExpenseCategory = 'other';
        if (/(میوه|نان|نون|شیر|غذا|رستوران|سوپر|گوشت|مرغ|برنج|خرید)/.test(norm)) expenseCategory = 'food';
        else if (/(قبض|برق|آب|گاز|شارژ|اجاره|قسط|اینترنت)/.test(norm)) expenseCategory = 'bills';
        else if (/(بنزین|اسنپ|تاکسی|خودرو|ماشین|تعمیر|روغن|مترو)/.test(norm)) expenseCategory = 'transport';
        else if (/(دارو|دکتر|پزشک|داروخانه|ویزیت|بیمارستان)/.test(norm)) expenseCategory = 'health';
        else if (/(هدیه|کادو|مهمان|خانواده)/.test(norm)) expenseCategory = 'family';

        return {
          action: 'add_expense',
          expenseTitle,
          expenseAmount: amount,
          expenseCategory,
          replyText: `هزینه «${expenseTitle}» به مبلغ ${toPersianDigits(amount.toLocaleString('en-US'))} تومان ثبت شد.`,
        };
      }
    }
  }

  // 11. Add Goal
  const goalMatch = commandRaw.match(/(?:هدف|کار|یادآور)\s*(?:جدید\s*)?(?:اضافه کن|ثبت کن|بنویس)[:،]?\s*(.+)$/);
  if (goalMatch?.[1]?.trim()) {
    const goalTitle = goalMatch[1].trim();
    return {
      action: 'add_goal',
      goalTitle,
      replyText: `هدف «${goalTitle}» به لیست امروز اضافه شد.`,
    };
  }

  // 11b. Daily English Audio Practice
  if (/(زبان انگلیسی بخوان|پنج عبارت انگلیسی|۵ عبارت انگلیسی|عبارت انگلیسی امروز|تمرین انگلیسی)/.test(norm)) {
    return {
      action: 'daily_english',
      replyText: 'پنج عبارت انگلیسی کاربردی امروز با معنی فارسی پخش می‌شود.',
    };
  }

  // 12. Tab Navigation (including Today SubSections)
  if (/(برو به|باز کن|نشان بده|بخش)/.test(norm)) {
    if (/(یادآور|یاداور|یادآورها)/.test(norm)) {
      return {
        action: 'open_tab',
        tab: 'today',
        todaySection: 'reminders',
        replyText: 'بخش یادآورهای رفیقو باز شد.',
      };
    }
    if (/(لیست خرید|غذای هفته|برنامه غذا|غذا چی|چک لیست سفر|سفر|چمدان|نگهداری خانه|سرویس خانه)/.test(norm)) {
      return {
        action: 'open_tab',
        tab: 'today',
        todaySection: 'shopping_meals',
        replyText: 'بخش خرید، غذای هفته، چک‌لیست سفر و نگهداری خانه باز شد.',
      };
    }
    if (/(دخل و خرج|مالی|هزینه|اقساط|قبوض|قسط|تسویه|حساب دو نفره|حساب دونفره)/.test(norm)) {
      return {
        action: 'open_tab',
        tab: 'today',
        todaySection: 'finance_bills',
        replyText: 'بخش مدیریت مالی، تسویه دونفره، اقساط و قبوض باز شد.',
      };
    }
    if (/(دارو|نوبت پزشک|کارت دان|کارت‌دان|شماره کارت|شبا|تولد|مناسبت|سالگرد)/.test(norm)) {
      return {
        action: 'open_tab',
        tab: 'today',
        todaySection: 'health_vault',
        replyText: 'بخش دارو، مناسبت‌های شمسی و کارت‌دان باز شد.',
      };
    }
    if (/(زبان انگلیسی|خلاصه خوان|خلاصه‌خوان|خلاصه متن|تمرین شخصیت|شخصیت|رشد فردی)/.test(norm)) {
      return {
        action: 'open_tab',
        tab: 'today',
        todaySection: 'growth_lab',
        replyText: 'بخش رشد فردی، ۵ عبارت انگلیسی و خلاصه‌خوان متن باز شد.',
      };
    }

    const tabMap: {keywords: string[]; tab: AppTab; label: string}[] = [
      {keywords: ['امروز', 'هدف', 'برنامه'], tab: 'today', label: 'امروزِ ما'},
      {keywords: ['شکر', 'سپاس', 'انرژی'], tab: 'gratitude', label: 'شکرگذاری'},
      {keywords: ['شبانه', 'فیلم', 'پیام ساز'], tab: 'night', label: 'شبانه و رادیو'},
      {keywords: ['صوت', 'کتابخانه', 'گوینده'], tab: 'voice', label: 'کتابخانه صوتی'},
      {keywords: ['تماس', 'پیامک', 'دفترچه'], tab: 'caller', label: 'تماس و پیامک'},
      {keywords: ['تنظیم', 'نصب', 'همگام'], tab: 'sync', label: 'تنظیم و نصب'},
    ];
    for (const item of tabMap) {
      if (item.keywords.some((kw) => norm.includes(kw))) {
        return {
          action: 'open_tab',
          tab: item.tab,
          replyText: `بخش ${item.label} باز شد.`,
        };
      }
    }
  }

  // 13. Simple Offline Greeting
  if (/^(سلام|خوبی|چطوری|صبحت بخیر|شبت بخیر|عصرت بخیر)/.test(norm)) {
    return {
      action: 'answer',
      replyText: `سلام ${selfName} عزیز! من ${assistantName} هستم و آماده‌ام دستورت رو انجام بدم.`,
    };
  }

  return null;
}


function buildOfflineConversationReply(
  utterance: string,
  ctx: AssistantEngineContext
): string {
  const selfName = getSelfName(ctx.settings, ctx.deviceOwner);
  const assistantName = ctx.settings.assistantName?.trim() || 'رفیقو';
  const text = normalizeAssistantText(utterance);
  const previousUser = [...(ctx.conversationHistory || [])].reverse().find((item) => item.role === 'user')?.text;

  if (/^(سلام|درود|صبح بخیر|صبحت بخیر|عصر بخیر|شب بخیر)/.test(text)) {
    return `سلام ${selfName} جان! خوش اومدی. من ${assistantName} هستم؛ بگو ببینم چه خبر؟`;
  }
  if (/(اسم تو چیه|اسمت چیه|تو کی هستی|خودتو معرفی کن)/.test(text)) {
    return `من ${assistantName} هستم؛ دستیار شخصی تو. هم برای گفت‌وگو کنارتم، هم برای انجام کارهایی که روی گوشی در دسترسمه.`;
  }
  if (/(من کیم|اسم من چیه|منو می شناسی|منو میشناسی)/.test(text)) {
    return `تو ${selfName} هستی. چیزهایی رو که در تنظیمات و حافظه همین برنامه ثبت شده می‌تونم به خاطر بیارم.`;
  }
  if (/(چه کار(هایی)? می تونی|چیکار می تونی|چه قابلیت|چه امکاناتی)/.test(text)) {
    return 'می‌تونم بهت جواب بدم و در کارهای گوشی مثل تماس، پیامک با تأیید، باز کردن برنامه‌ها، آلارم و تنظیمات کمکت کنم. وقتی اینترنت وصل باشه، گفت‌وگوی آزاد و پرسش‌های گسترده‌تری هم دارم.';
  }
  if (/(خوبی|حالت چطوره|چه خبر)/.test(text)) {
    return `خوبم، ممنون که پرسیدی ${selfName} جان! تو چطوری؟ امروز اوضاع چطوره؟`;
  }
  if (/(یادت هست|یادته|درباره چی حرف می زدیم|چی گفتم)/.test(text) && previousUser) {
    return `آخرین چیزی که در این گفت‌وگو گفتی این بود: «${previousUser}». منظورت همون موضوعه؟`;
  }
  if (/^(ممنون|مرسی|دمت گرم|تشکر)/.test(text)) {
    return `قربونت ${selfName} جان؛ هر وقت خواستی من اینجام.`;
  }
  return `${selfName} جان، حرفت رو شنیدم. الان موتور گفت‌وگوی آفلاینم هنوز نسخه پایه‌ست و برای جواب دقیق‌تر به اینترنت نیاز دارم. می‌تونی یکم واضح‌تر بگی منظورت چیه؟`;
}

export async function processAssistantUtterance(
  rawTranscript: string,
  ctx: AssistantEngineContext
): Promise<AssistantCommandResult> {
  const selfName = getSelfName(ctx.settings, ctx.deviceOwner);
  const assistantName = ctx.settings.assistantName?.trim() || 'رفیقو';
  const wake = extractCommandAfterWakeWord(rawTranscript, assistantName);
  const cleanedUtterance = wake.matched ? wake.command : rawTranscript.trim();

  // A bare search request (such as "در اینترنت جستجو کن" or "تو اینترنت سرچ کن")
  // has no searchable subject yet; prompt for it cleanly instead of failing.
  const normalizedRequest = normalizeAssistantText(cleanedUtterance);
  const isBareSearchPhrase =
    /^(?:(?:برام|لطفاً|لطفا|میشه|یه|یک)\s+)*(?:(?:در|توی|تو)\s+(?:اینترنت|وب|گوگل)\s+(?:جستجو|جست‌وجو|جست و جو|سرچ|پیدا|بگرد)\s*(?:کن|بکن)?|(?:جستجو|جست‌وجو|جست و جو|سرچ)\s*(?:کن|بکن|بزن)?(?:\s+(?:در|توی|تو)\s+(?:اینترنت|وب|گوگل))?|(?:اینترنت|گوگل)\s+(?:سرچ|جستجو|جست‌وجو|جست و جو)\s*(?:کن|بکن)?)$/.test(
      normalizedRequest
    );
  if (ctx.pendingIntent?.type !== 'awaiting_search_query' && isBareSearchPhrase) {
    return {
      action: 'web_search',
      query: '',
      replyText: 'حتماً، درباره چه موضوعی در اینترنت جستجو کنم؟',
    };
  }

  const isConversationalTurn =
    /^(سلام|درود|صبح بخیر|صبحت بخیر|عصر بخیر|شب بخیر|خوبی|حالت چطوره|چه خبر|اسم تو چیه|اسمت چیه|تو کی هستی|خودتو معرفی کن|من کیم|اسم من چیه|منو می شناسی|منو میشناسی|ممنون|مرسی|دمت گرم|تشکر|یادت هست|یادته|درباره چی حرف می زدیم|چی گفتم|چه کارهایی می تونی|چیکار می تونی|چه قابلیت|چه امکاناتی)/.test(
      normalizedRequest
    );

  // Normal conversation must never enter the paid wallet path. Use the
  // authenticated chat endpoint directly; if it is unavailable, answer locally.
  if (!ctx.pendingIntent && isConversationalTurn) {
    const chatController = new AbortController();
    const chatTimer = setTimeout(() => chatController.abort(), 18000);
    try {
      const chatRes = await fetch(apiUrl('/api/assistant-chat'), {
        method: 'POST',
        headers: await getAuthenticatedHeaders(),
        signal: chatController.signal,
        body: JSON.stringify({
          assistantName,
          selfName,
          partnerName: getPartnerNameForDevice(ctx.settings, ctx.deviceOwner),
          userMessage: cleanedUtterance || rawTranscript.trim(),
          history: (ctx.conversationHistory || []).slice(-12),
        }),
      });
      const chatParsed = await safeReadJsonResponse<{replyText?: string}>(chatRes);
      const replyText = chatParsed.data?.replyText?.trim();
      if (chatRes.ok && replyText) {
        return {action: 'answer', replyText};
      }
    } catch (chatError) {
      console.warn('Free conversational reply unavailable; using local fallback.', chatError);
    } finally {
      clearTimeout(chatTimer);
    }
    return {
      action: 'answer',
      replyText: buildOfflineConversationReply(cleanedUtterance || rawTranscript.trim(), ctx),
    };
  }

  // Keep deterministic device actions local, but let ordinary conversation reach
  // the conversational model instead of being trapped by canned offline replies.
  const localMatch = parseOfflineAssistantCommand(rawTranscript, ctx);
  if (localMatch) {
    // Keep confirmation prompts and deterministic answers for pending local flows.
    return localMatch;
  }

  // Never send a likely reminder command to the paid conversational endpoint.
  // If local parsing could not resolve its time/title, ask for clarification for free.
  const soundsLikeReminderRequest =
    /(?:یاد\s*اور|جانور|یادم\s*بنداز|یادم\s*بیار|یادت\s*نره|یاداوری|زمان)/i.test(normalizedRequest) &&
    /(?:بذار|بزار|بگذار|بدم|بذارم|بزارم|بگذارم|یاداوری\s*کن|یاداورم\s*کن|یادم\s*بنداز|یادم\s*بیار|یادت\s*نره|ثبت|تنظیم)/i.test(normalizedRequest);
  if (soundsLikeReminderRequest) {
    const cleanTitle = formatSmartReminderTitle(rawTranscript);
    return {
      action: 'ask_reminder_time',
      reminderTitle: cleanTitle.length >= 2 ? cleanTitle : 'یادآوری',
      replyText: cleanTitle.length >= 2
        ? `حتماً، یادآور «${cleanTitle}» رایگان است. برای چه روز و ساعتی ثبتش کنم؟`
        : 'حتماً، یادآوری رایگان است. برای چه روز و ساعتی ثبتش کنم؟',
    };
  }

  const rawQueryForWeb = cleanedUtterance || rawTranscript.trim();
  const forceLiveSearch = ctx.pendingIntent?.type === 'awaiting_search_query';
  const isExplicitWebOrInfoQuery =
    forceLiveSearch ||
    /(جستجو|سرچ|تو اینترنت|در اینترنت|توی اینترنت|در گوگل|تو گوگل|تو وب|وب گردی|آب[\s‌-]*و[\s‌-]*هوا|اب[\s‌-]*و[\s‌-]*هوا|هوای|هواشناسی|دمای هوا|قیمت دلار|قیمت طلا|قیمت سکه|قیمت ارز|نرخ ارز|اخبار|خبر امروز|نتیجه بازی|جست و جو|دستور پخت|طرز تهیه|مواد لازم|چیست|کیست|چند است|چقدر است|چطور|کجاست|تاریخچه|معنی|ترجمه)/.test(
      normalizedRequest
    );

  // Explicit internet searches on Android use the native, direct search path.
  // They are free and must not wait for Firebase authentication or coin receipts.
  if (isNativeAndroid() && isExplicitWebOrInfoQuery) {
    const nativeSearch = await searchWebNative(rawQueryForWeb);
    if (nativeSearch.offline) {
      return {
        action: 'answer',
        replyText: 'در این لحظه گوشی به وای‌فای یا اینترنت همراه متصل نیست. لطفاً اینترنت گوشی را روشن کنید و دوباره بپرسید.',
      };
    }
    if (nativeSearch.needsQuery) {
      return {
        action: 'web_search',
        query: '',
        replyText: 'حتماً، درباره چه موضوعی در اینترنت جستجو کنم؟',
      };
    }
    if (nativeSearch.ok && nativeSearch.replyText) {
      return {
        action: 'web_search',
        query: nativeSearch.query || rawQueryForWeb,
        replyText: nativeSearch.replyText,
        links: nativeSearch.links && nativeSearch.links.length > 0 ? nativeSearch.links : undefined,
      };
    }
    return {
      action: 'web_search',
      query: rawQueryForWeb,
      replyText: `جستجوی مستقیم در حال حاضر پاسخ نداد؛ لینک جستجوی «${rawQueryForWeb}» در گوگل آماده است.`,
      links: [{
        title: `جستجوی «${rawQueryForWeb}» در گوگل`,
        url: `https://www.google.com/search?q=${encodeURIComponent(rawQueryForWeb)}`,
      }],
    };
  }

  // Do not trust the browser's online flag as the sole gate for cloud requests.
  // Android WebView can report offline while the configured API is reachable.
  // Try the real API; the catch below runs direct on-device Android web search
  // (or offline conversation fallback).
  if (ctx.beforeCloudRequest) {
    const allowed = await ctx.beforeCloudRequest();
    if (!allowed) {
      return {
        action: 'answer',
        replyText:
          'برای پرسش‌وپاسخ آنلاین دستیار هوشمند سکه لازم است؛ با دیدن بنر ۱۰ ثانیه‌ای حامی، سکه رایگان دریافت کنید. تمام فرمان‌های آفلاین گوشی همچنان کاملاً رایگان هستند.',
      };
    }
  }

  const effectiveUtterance =
    forceLiveSearch && !/(جستجو|سرچ|اینترنت|گوگل)/.test(normalizedRequest)
      ? `در اینترنت جستجو کن درباره ${rawQueryForWeb}`
      : rawQueryForWeb;

  const {timeStr, dateStr} = getCurrentPersianTimeAndDate();
  try {
    const commandController = new AbortController();
    const commandTimer = setTimeout(() => commandController.abort(), 35000);
    let res: Response;
    try {
      res = await fetch(apiUrl('/api/assistant-command'), {
        method: 'POST',
        headers: await getCoinProtectedHeaders('ai_assistant_online'),
        signal: commandController.signal,
        body: JSON.stringify({
          utterance: effectiveUtterance,
          assistantName,
          deviceOwner: ctx.deviceOwner,
          myName: ctx.settings.myName,
          partnerName: ctx.settings.partnerName,
          localTimeText: timeStr,
          jalaliDate: dateStr,
          contacts: ctx.syncedContacts.slice(0, 80),
        }),
      });
    } finally {
      clearTimeout(commandTimer);
    }

    const parsed = await safeReadJsonResponse<AssistantCommandResult & {error?: string}>(res);
    if (parsed.isHtml || !parsed.data || !res.ok) {
      throw new Error(parsed.data?.error || 'پاسخ نامعتبر از دستیار آنلاین');
    }

    const result = parsed.data;
    // Calls and SMS are high-impact: never trust an AI-guessed phone number.
    // Always resolve the recipient locally, even if the server supplied a number.
    if (result.action === 'make_call') {
      const lookupQuery = result.targetName || result.targetPhone || '';
      const match = lookupQuery
        ? findBestContactMatch(lookupQuery, ctx.syncedContacts, ctx.callers, ctx.settings, ctx.deviceOwner)
        : null;
      if (!match?.phone) {
        return {
          action: 'answer',
          replyText: `برای اینکه با شخص اشتباهی تماس نگیرم، مخاطب را دقیق پیدا نکردم. گفتی «${result.targetName || cleanedUtterance}». لطفاً اسم مخاطب یا شماره دقیق را دوباره بگو.`,
        };
      }
      result.targetName = match.name;
      result.targetPhone = match.phone;

    } else if (result.action === 'send_sms' || result.action === 'ask_sms_body') {
      const match = result.targetName
        ? findBestContactMatch(result.targetName, ctx.syncedContacts, ctx.callers, ctx.settings, ctx.deviceOwner)
        : null;
      if (!match?.phone) {
        return {
          action: 'answer',
          replyText: `برای اینکه پیامک اشتباهی نره، مخاطب «${result.targetName || cleanedUtterance}» رو با اطمینان در دفترچه پیدا نکردم. اسمش رو دقیق‌تر بگو یا دفترچه رو دوباره همگام کن.`,
        };
      }
      result.targetName = match.name;
      result.targetPhone = match.phone;
    }

    if ((result.action === 'send_sms' || result.action === 'make_call') && !result.targetPhone) {
      return {
        action: 'answer',
        replyText: `مخاطب «${result.targetName || ''}» شماره ذخیره‌شده در دفترچه همگام‌شده ندارد. لطفاً در تب تماس و پیامک دکمه همگام‌سازی دفترچه تلفن را بزنید.`,
      };
    }

    if (result.action === 'answer') {
      const chatController = new AbortController();
      const chatTimer = setTimeout(() => chatController.abort(), 18000);
      try {
        const chatRes = await fetch(apiUrl('/api/assistant-chat'), {
          method: 'POST',
          headers: await getAuthenticatedHeaders(),
          signal: chatController.signal,
          body: JSON.stringify({
            assistantName,
            selfName,
            partnerName: getPartnerNameForDevice(ctx.settings, ctx.deviceOwner),
            userMessage: cleanedUtterance || rawTranscript.trim(),
            history: (ctx.conversationHistory || []).slice(-12),
          }),
        });
        const chatParsed = await safeReadJsonResponse<{replyText?: string; error?: string}>(chatRes);
        const conversationalReply = chatParsed.data?.replyText?.trim();
        if (chatRes.ok && conversationalReply) result.replyText = conversationalReply;
      } catch (chatError) {
        console.warn('Conversation engine unavailable; keeping command-router reply.', chatError);
      } finally {
        clearTimeout(chatTimer);
      }
    }

    return result;
  } catch (err) {
    const fallbackText = (cleanedUtterance || rawTranscript.trim()).trim();
    const isSmallTalkOnly =
      /^(سلام|درود|صبح بخیر|صبحت بخیر|عصر بخیر|شب بخیر|خوبی|حالت چطوره|چه خبر|اسم تو چیه|اسمت چیه|تو کی هستی|خودتو معرفی کن|من کیم|اسم من چیه|منو می شناسی|منو میشناسی|ممنون|مرسی|دمت گرم|تشکر|یادت هست|یادته|درباره چی حرف می زدیم|چی گفتم|چه کارهایی می تونی|چیکار می تونی|چه قابلیت|چه امکاناتی)/.test(
        normalizedRequest
      );

    // Only explicit information requests may fall back to web search. A failed
    // command/chat request must never turn ordinary conversation or a missed
    // device command (for example, "رادیو رو روشن کن") into an unrelated search.
    if (isNativeAndroid() && isExplicitWebOrInfoQuery) {
      const nativeSearch = await searchWebNative(fallbackText);
      if (nativeSearch.offline) {
        return {
          action: 'answer',
          replyText: 'در این لحظه گوشی به وای‌فای یا اینترنت همراه متصل نیست. لطفاً اینترنت گوشی را روشن کنید و دوباره بپرسید.',
        };
      }
      if (nativeSearch.needsQuery) {
        return {
          action: 'web_search',
          query: '',
          replyText: 'حتماً، درباره چه موضوعی در اینترنت جستجو کنم؟',
        };
      }
      if (nativeSearch.ok && nativeSearch.replyText) {
        return {
          action: 'web_search',
          query: nativeSearch.query || fallbackText,
          replyText: nativeSearch.replyText,
          links: nativeSearch.links && nativeSearch.links.length > 0 ? nativeSearch.links : undefined,
        };
      }
      if (isExplicitWebOrInfoQuery) {
        return {
          action: 'web_search',
          query: fallbackText,
          replyText: `لینک جستجوی مستقیم «${fallbackText}» در گوگل آماده شد؛ برای دیدن نتایج روی لینک زیر بزنید.`,
          links: [
            {
              title: `جستجوی «${fallbackText}» در گوگل`,
              url: `https://www.google.com/search?q=${encodeURIComponent(fallbackText)}`,
            },
          ],
        };
      }
    }

    if (isExplicitWebOrInfoQuery) {
      const reason = err instanceof Error && err.message && !err.message.includes('Failed to fetch')
        ? ` (${err.message})`
        : '';
      return {
        action: 'web_search',
        query: fallbackText,
        replyText: `در حال حاضر امکان دریافت پاسخ هوشمند سرور برقرار نشد${reason}؛ می‌توانید نتایج «${fallbackText}» را مستقیم در لینک گوگل زیر ببینید.`,
        links: [
          {
            title: `جستجوی «${fallbackText}» در گوگل`,
            url: `https://www.google.com/search?q=${encodeURIComponent(fallbackText)}`,
          },
        ],
      };
    }
    return {
      action: 'answer',
      replyText: buildOfflineConversationReply(fallbackText, ctx),
    };
  }
}
