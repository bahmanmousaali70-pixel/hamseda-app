import {formatJalaliFull, toPersianDigits} from '../data/persianLibrary';
import type {
  AppSettings,
  AppTab,
  AssistantCommandResult,
  CallerContact,
  DeviceOwner,
  ExpenseCategory,
  MorningMessage,
  SyncedPhoneContact,
  WeekdayId,
} from '../types/app';
import {
  extractCommandAfterWakeWord,
  getPartnerNameForDevice,
  getSelfName,
  normalizeAssistantText,
} from '../utils/deviceIdentity';
import {apiUrl, fetchWithRetry, safeReadJsonResponse} from './apiConfig';
import {isNativeAndroid, searchWebNative} from './nativeAndroidBridge';
import {detectOpenAppCommand, detectPhotoChainCommand, detectSelfUpdateCommand, extractRadioStationQuery, isEchoOfAssistant, parseReminderRequests, persianNumberWords, spokenClock, splitAssistantCommands} from '../utils/assistantText';
export {parseReminderRequests, persianNumberWords, spokenClock};
export {detectOpenAppCommand, detectPhotoChainCommand, detectSelfUpdateCommand, extractRadioStationQuery, isEchoOfAssistant, splitAssistantCommands};
import {IS_MYKET_BUILD} from './distribution';
import {getCoinProtectedHeaders} from './sponsorAdsService';
import {compactMemoryForServer, extractMemoryCommand, forgetMemory, loadAssistantMemory, rememberFact} from './assistantMemory';
import {findLearnedExpression, forgetLearnedExpressions, learnExpression} from './assistantLearning';
import {decideLinkCandidate, detectLinkCommand, linkSearchQueries, scoreLinkCandidates, type LinkIntent} from '../utils/assistantLinks';
export {detectLinkCommand};

/**
 * A canonical command the deterministic parser understands, rebuilt from a
 * successful result, so a dialect phrasing the online engine understood
 * once is learned and next time runs locally and instantly.
 */
function canonicalCommandForResult(result: AssistantCommandResult): string | null {
  switch (result.action) {
    case 'open_app': return result.targetName ? `${result.targetName} رو باز کن` : null;
    case 'make_call': return result.targetName ? `به ${result.targetName} زنگ بزن` : null;
    case 'play_radio': return result.query ? `رادیو ${result.query} بذار` : 'رادیو بذار';
    case 'play_music': return result.query ? `اهنگ ${result.query} بذار` : 'اهنگ بذار';
    case 'flashlight_on': return 'چراغ قوه را روشن کن';
    case 'flashlight_off': return 'چراغ قوه را خاموش کن';
    case 'volume_up': return 'صدا را زیاد کن';
    case 'volume_down': return 'صدا را کم کن';
    case 'tell_time': return 'ساعت چنده';
    case 'take_photo': return 'عکس بگیر';
    case 'stop_audio': return 'قطع کن';
    case 'ringer_silent': return 'گوشی را سایلنت کن';
    case 'ringer_vibrate': return 'گوشی را بگذار روی ویبره';
    case 'ringer_normal': return 'گوشی را بگذار روی صدا';
    default: return null;
  }
}

export interface PendingAssistantIntent {
  type:
    | 'awaiting_sms_body'
    | 'awaiting_sms_recipient'
    | 'awaiting_sms_confirmation'
    | 'awaiting_call_confirmation'
    | 'awaiting_search_query'
    | 'awaiting_link_choice';
  targetName?: string;
  targetPhone?: string;
  smsBody?: string;
  linkOptions?: {label: string; url: string}[];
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

export function cleanAssistantReply(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\((?:https?:\/\/|www\.)[^)]+\)/gi, '$1')
    .replace(/(?:https?:\/\/|www\.)\S+/gi, '')
    .replace(/[*_#>`]+/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function normalizePhoneDigits(raw: string): string {
  return persianDigitsToAscii(raw).replace(/[^\d+]/g, '');
}

/**
 * Common speech-recognition mishearings of key command words, mapped to the
 * canonical form the deterministic parser expects. Applied only to the
 * normalized text used for intent matching, never to user-visible content.
 */
const COMMAND_MISHEARINGS: [RegExp, string][] = [
  [/رادییو|رادیوو/g, 'رادیو'],
  [/موسیغی|موسیقیی/g, 'موسیقی'],
  [/موزیگ|موزیکک/g, 'موزیک'],
  [/اهنگگ/g, 'اهنگ'],
  [/پیامگ|پیامکک|اسمس/g, 'پیامک'],
  [/زنگبزن/g, 'زنگ بزن'],
  [/تماص/g, 'تماس'],
  [/یاداوری|یاداور(?=\s|$)/g, 'یادآوری'],
  [/یادم بندازز/g, 'یادم بنداز'],
  [/هوا چطوره|هوا چطور است|هوا چه طوره/g, 'اب و هوا چطوره'],
  [/ساعت چند است|ساعت چند میشه/g, 'ساعت چنده'],
  // Colloquial verbs people actually say (بزار for بذار, میخوام, نمیشه...)
  [/بزار(م|ی|ه|ید|ن)?(?=\s|$)/g, 'بذار'],
  [/میخوام|می خوام/g, 'می خواهم'],
  [/نمیخوام|نمی خوام/g, 'نمی خواهم'],
  [/چراغقوه|چراغ غوه|چراغ قوهه/g, 'چراغ قوه'],
  [/سایلند|سایلنتت|بی صدا کن/g, 'سایلنت'],
  [/ویبرهه|ویبر/g, 'ویبره'],
  [/الارم|آلارم/g, 'الارم'],
  [/تایمرر/g, 'تایمر'],
  [/عکسس|عکص/g, 'عکس'],
  [/رادیوو|رادییو/g, 'رادیو'],
  [/اهنگ|آهنگ/g, 'اهنگ'],
  [/زنگش بزن/g, 'زنگ بزن'],
  [/پیام بده بهش|بهش پیام بده/g, 'پیامک بده'],
  [/صداشو زیاد|صدا شو زیاد/g, 'صدا را زیاد'],
  [/صداشو کم|صدا شو کم/g, 'صدا را کم'],
  [/هوای امروز|هوا امروز/g, 'اب و هوا امروز'],
  [/چندمه امروز|امروز چنده/g, 'امروز چندمه'],
  [/یادم بنداز که/g, 'یادم بنداز'],
  [/خاموشش کن/g, 'خاموش کن'],
  [/روشنش کن/g, 'روشن کن'],
  [/قطعش کن/g, 'قطع کن'],
  [/بازش کن/g, 'باز کن'],
  [/ببندش/g, 'ببند'],
];

export function canonicalizeCommandText(normalized: string): string {
  let out = normalized;
  for (const [pattern, replacement] of COMMAND_MISHEARINGS) out = out.replace(pattern, replacement);
  return out;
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
  const hh = Number(clockParts.find((part) => part.type === 'hour')?.value ?? '0');
  const mm = Number(clockParts.find((part) => part.type === 'minute')?.value ?? '0');
  const timeStr = spokenClock(hh, mm).replace(/^ساعت /, '');
  // Colloquial Jalali date in words, day first: «بیست و هشت آذر هزار و چهارصد و پنج»
  let dateStr = formatJalaliFull(now);
  try {
    const parts = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {day:'numeric', month:'long', year:'numeric'}).formatToParts(now);
    const day = Number(persianDigitsToAscii(parts.find((x)=>x.type==='day')?.value ?? ''));
    const month = parts.find((x)=>x.type==='month')?.value ?? '';
    const year = Number(persianDigitsToAscii(parts.find((x)=>x.type==='year')?.value ?? ''));
    if (day && month && year) dateStr = `${persianNumberWords(day)} ${month} ${persianNumberWords(year)}`;
  } catch { /* keep formatted date */ }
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

/** Read a phone number back in short groups so TTS says it clearly. */
export function spokenPhoneNumber(phone?: string): string {
  const digits = normalizePhoneDigits(phone || '');
  if (!digits) return 'شماره نامشخص';
  const body = digits.replace(/^\+/, '');
  const groups: string[] = [];
  let rest = body;
  if (rest.length === 11) { groups.push(rest.slice(0, 4), rest.slice(4, 7), rest.slice(7)); }
  else { while (rest.length > 4) { groups.push(rest.slice(0, 4)); rest = rest.slice(4); } if (rest) groups.push(rest); }
  return toPersianDigits(groups.join(' '));
}

function smsConfirmationReply(name?: string, phone?: string, body?: string): string {
  return `${name || 'مخاطب'}، شماره ${spokenPhoneNumber(phone)}، متن «${body || ''}». درسته؟ بگو آره همین شماره‌ست تا خودم بفرستم؛ یا شماره و متن درست رو بگو.`;
}

function callConfirmationReply(name?: string, phone?: string): string {
  return `${name || 'مخاطب'}، شماره ${spokenPhoneNumber(phone)}. درسته؟ بگو آره همین شماره‌ست تا خودم تماس بگیرم؛ یا شماره درست رو بگو.`;
}

const DIGIT_WORDS: Record<string, string> = {
  'صفر': '0', 'یک': '1', 'یه': '1', 'دو': '2', 'سه': '3', 'چهار': '4',
  'پنج': '5', 'شش': '6', 'شیش': '6', 'هفت': '7', 'هشت': '8', 'نه': '9',
};

/** A corrected number said as digits or digit-words («صفر نه یک دو …»). */
function extractSpokenPhone(norm: string): string | null {
  const digitRun = norm.match(/\+?\d[\d ]{5,}\d/);
  if (digitRun) {
    let digits = digitRun[0].replace(/\s/g, '');
    if (digits.startsWith('+98')) digits = '0' + digits.slice(3);
    else if (digits.startsWith('98') && digits.length === 12) digits = '0' + digits.slice(2);
    if (digits.replace(/\D/g, '').length >= 7 && digits.replace(/\D/g, '').length <= 15) return digits;
  }
  const words = norm.split(' ');
  let best = '';
  let current = '';
  for (const word of words) {
    if (DIGIT_WORDS[word] !== undefined) { current += DIGIT_WORDS[word]; if (current.length > best.length) best = current; }
    else current = '';
  }
  if (best.length >= 7 && best.length <= 15) {
    if (best.startsWith('98') && best.length === 12) best = '0' + best.slice(2);
    return best;
  }
  return null;
}

const CONFIRM_YES = /^(اره|آره|بله|درسته|درست است|همینه|همین است|همین شماره ست|همین شماره است|اره همین شماره ست|اره همین شماره است|اره همینه|بله همینه|اره درسته|بله درسته|تایید|تایید می کنم|تاییدش می کنم|اوکی|باشه|بفرست|بفرستش|ارسال کن|ارسالش کن|زنگ بزن|زنگش بزن|تماس بگیر|تماس رو بگیر|بگیرش|اره بفرست|اره زنگ بزن|درسته بفرست|درسته زنگ بزن|همینه بفرست|همینه زنگ بزن|درسته بفرستش|همینه بفرستش|اره بفرستش|بله بفرستش|درسته زنگش بزن|همینه زنگش بزن|تایید ارسال پیامک|تایید و ارسال|تایید تماس|تایید و برقراری تماس)( لطفا)?$/;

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
  const norm = canonicalizeCommandText(normalizeAssistantText(commandRaw));
  if (!norm) return null;

  // Cancellation always wins while a sensitive operation is pending.
  if (ctx.pendingIntent && /^(لغو(ش)? کن|لغو|کنسل(ش)? کن|کنسل|بی ?خیال|بیخیال|ولش کن|نفرست|زنگ نزن|تماس نگیر|پشیمون شدم|انصراف)$/.test(norm)) {
    return {action: 'answer', replyText: ctx.pendingIntent.type === 'awaiting_call_confirmation'
      ? 'باشه، تماس لغو شد و شماره‌گیری انجام نمی‌دم.'
      : ctx.pendingIntent.type === 'awaiting_search_query'
        ? 'باشه، جستجو لغو شد.'
        : ctx.pendingIntent.type === 'awaiting_link_choice'
          ? 'باشه، هیچ صفحه‌ای باز نمی‌کنم.'
          : 'باشه، پیامک لغو شد و هیچ پیامی ارسال نمی‌شه.'};
  }
  // Ambiguous named page/channel/site: the user picks by number or id;
  // only the chosen one opens, never a guess.
  if (ctx.pendingIntent?.type === 'awaiting_link_choice' && ctx.pendingIntent.linkOptions?.length) {
    const options = ctx.pendingIntent.linkOptions;
    const numWords: Record<string, number> = {'یک': 1, 'اولی': 1, 'اول': 1, 'دو': 2, 'دومی': 2, 'دوم': 2, 'سه': 3, 'سومی': 3, 'سوم': 3, 'چهار': 4, 'چهارمی': 4, 'چهارم': 4};
    const digit = norm.match(/\d+/)?.[0];
    const pickedIndex = digit ? Number(digit) - 1 : (numWords[norm] ?? 0) - 1;
    const byId = options.find((o) => norm.replace(/\s/g, '').includes(o.label.replace(/^@/, '').replace(/\s*\(رسمی\)$/, '').toLowerCase()));
    const picked = byId || (pickedIndex >= 0 ? options[pickedIndex] : undefined);
    if (picked) {
      return {action: 'open_url', downloadUrl: picked.url, targetName: picked.label, replyText: `باشه ${selfName} جان، الان ${picked.label} رو برات باز می‌کنم.`};
    }
    const list = options.map((o, i) => `${toPersianDigits(i + 1)}) ${o.label}`).join('، ');
    return {action: 'answer', replyText: `کدوم رو باز کنم؟ فقط شماره یا آیدیش رو بگو: ${list}`};
  }
  if (ctx.pendingIntent?.type === 'awaiting_sms_confirmation' || ctx.pendingIntent?.type === 'awaiting_call_confirmation') {
    const pending = ctx.pendingIntent;
    const isSms = pending.type === 'awaiting_sms_confirmation';
    const stage = (patch: Partial<PendingAssistantIntent>): AssistantCommandResult => {
      const next = {...pending, ...patch};
      return {
        action: isSms ? 'send_sms' : 'make_call',
        targetName: next.targetName,
        targetPhone: next.targetPhone,
        smsBody: next.smsBody,
        confirmationStage: isSms ? 'sms' : 'call',
        replyText: isSms
          ? smsConfirmationReply(next.targetName, next.targetPhone, next.smsBody)
          : callConfirmationReply(next.targetName, next.targetPhone),
      };
    };
    // Correction first: a new number, a new text, or a different recipient
    // is re-read for a fresh confirmation — never executed on the old yes.
    const correctedPhone = extractSpokenPhone(norm);
    const wantsPhoneFix = /(شماره|به این شماره|این شماره)/.test(norm) || /^\+?\d[\d ]+$/.test(norm);
    if (correctedPhone && wantsPhoneFix && correctedPhone !== normalizePhoneDigits(pending.targetPhone || '')) {
      return stage({targetPhone: correctedPhone});
    }
    if (isSms) {
      const textFix = commandRaw.match(/(?:متن(?:ش| پیامک| پیام)?\s*(?:رو|را)?\s*(?:عوض کن|تغییر بده|درست کن)\s*(?:بگو|بنویس)?|متن جدید(?:ش)?\s*(?:اینه|این است)?|به جاش\s*(?:بگو|بنویس)|نه\s+(?:بگو|بنویس))\s+(.+)$/);
      if (textFix?.[1]?.trim()) return stage({smsBody: textFix[1].trim()});
    }
    const recipientFix = norm.match(/^(?:نه\s+)?(?:گیرنده|مخاطب)\s*(?:رو|را)?\s*(?:عوض کن|تغییر بده)\s*(?:به\s+)?(.+)$/)
      || norm.match(/^نه\s+به\s+(.+?)(?:\s+(?:بفرست|پیام بده|پیامک بده|زنگ بزن|تماس بگیر))?$/);
    if (recipientFix?.[1]?.trim()) {
      const contact = findBestContactMatch(recipientFix[1].trim(), ctx.syncedContacts, ctx.callers, ctx.settings, ctx.deviceOwner);
      if (contact) return stage({targetName: contact.name, targetPhone: contact.phone});
      return {action: 'answer', keepPendingIntent: true, replyText: `مخاطبی با نام «${recipientFix[1].trim()}» پیدا نکردم؛ هیچی ${isSms ? 'نفرستادم' : 'نگرفتم'}. اسم دقیق یا شماره درست رو بگو، یا بگو لغو کن.`};
    }
    if (CONFIRM_YES.test(norm)) {
      return {
        action: isSms ? 'send_sms' : 'make_call',
        targetName: pending.targetName,
        targetPhone: pending.targetPhone,
        smsBody: pending.smsBody,
        confirmedExecution: true,
        replyText: isSms ? 'حتماً؛ الان خودم پیامک رو می‌فرستم.' : 'حتماً؛ الان خودم تماس می‌گیرم.',
      };
    }
    if (/^(نه|خیر|اشتباهه|اشتباه است|همین نیست|شماره اشتباهه|شماره اشتباه است|متن اشتباهه|درست نیست|نه اشتباهه)$/.test(norm)) {
      return {action: 'answer', keepPendingIntent: true, replyText: isSms
        ? 'باشه، نفرستادم. شماره یا متن درست رو بگو تا دوباره برات بخونم، یا بگو لغو کن.'
        : 'باشه، تماس نگرفتم. شماره درست رو بگو تا دوباره برات بخونم، یا بگو لغو کن.'};
    }
    return {action: 'answer', keepPendingIntent: true, replyText: isSms
      ? `هنوز نفرستادم. ${smsConfirmationReply(pending.targetName, pending.targetPhone, pending.smsBody)} برای انصراف بگو لغو کن.`
      : `هنوز تماس نگرفتم. ${callConfirmationReply(pending.targetName, pending.targetPhone)} برای انصراف بگو لغو کن.`};
  }

  // Handle pending SMS conversation turn first
  if (ctx.pendingIntent?.type === 'awaiting_sms_body') {
    if (/^(لغو|کنسل|بی خیال|بیخیال|نفرست|ولش کن|پشیمون شدم|انصراف)/.test(norm)) {
      return {
        action: 'answer',
        replyText: 'باشه، ارسال پیامک لغو شد.',
      };
    }
    const correctedPhone = extractSpokenPhone(norm);
    if (correctedPhone && /(شماره|به این شماره|این شماره)/.test(norm)) {
      return {
        action: 'ask_sms_body',
        targetName: ctx.pendingIntent.targetName,
        targetPhone: correctedPhone,
        replyText: `${ctx.pendingIntent.targetName || 'مخاطب'}، شماره ${spokenPhoneNumber(correctedPhone)}. متن پیام چی باشه؟`,
      };
    }
    const recipientFix = norm.match(/^(?:نه\s+)?(?:گیرنده|مخاطب)\s*(?:رو|را)?\s*(?:عوض کن|تغییر بده)\s*(?:به\s+)?(.+)$/)
      || norm.match(/^نه\s+به\s+(.+?)(?:\s+(?:بفرست|پیام بده|پیامک بده))?$/);
    if (recipientFix?.[1]?.trim()) {
      const contact = findBestContactMatch(recipientFix[1].trim(), ctx.syncedContacts, ctx.callers, ctx.settings, ctx.deviceOwner);
      if (contact) {
        return {action: 'ask_sms_body', targetName: contact.name, targetPhone: contact.phone,
          replyText: `${contact.name}، شماره ${spokenPhoneNumber(contact.phone)}. متن پیام چی باشه؟`};
      }
      return {action: 'answer', keepPendingIntent: true, replyText: `مخاطبی با نام «${recipientFix[1].trim()}» پیدا نکردم؛ اسم دقیق یا شماره رو بگو، یا بگو لغو کن.`};
    }
    const smsBody = commandRaw.replace(/^(بگو|بنویس|بنوس|متنش|پیامش)\s+/i, '').trim();
    if (smsBody) {
      return {
        action: 'send_sms',
        targetName: ctx.pendingIntent.targetName,
        targetPhone: ctx.pendingIntent.targetPhone,
        smsBody,
        confirmationStage: 'sms',
        replyText: smsConfirmationReply(ctx.pendingIntent.targetName, ctx.pendingIntent.targetPhone, smsBody),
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
    const directPhone = extractSpokenPhone(norm);
    if (directPhone && /(شماره|^\+?\d)/.test(norm)) {
      return {action: 'ask_sms_body', targetName: directPhone, targetPhone: directPhone,
        replyText: `شماره ${spokenPhoneNumber(directPhone)}. متن پیام چی باشه؟`};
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
        replyText: `${matched.name}، شماره ${spokenPhoneNumber(matched.phone)}. متن پیام چی باشه؟`,
      };
    }
    return {
      action: 'answer',
      keepPendingIntent: true,
      replyText: `مخاطبی با نام «${commandRaw}» پیدا نکردم؛ اسم دقیق یا شماره‌ش رو بگو، یا بگو لغو کن.`,
    };
  }

  // Self-update («رفیقو رو آپدیت کن»): go to the update center and check.
  // Direct build: also start the delta download automatically when a newer
  // release exists; the final install stays with Android's system installer
  // window. Myket build: never self-download — only guide to the Myket page
  // through the existing MyketUpdateCenter.
  const selfUpdate = detectSelfUpdateCommand(commandRaw);
  if (selfUpdate) {
    if (IS_MYKET_BUILD) {
      return {
        action: 'open_update_center',
        updateAutoStart: false,
        replyText: `باشه ${selfName} جان، بخش به‌روزرسانی رو باز می‌کنم؛ نسخه جدید رفیقو از صفحه رسمی برنامه در مایکت نصب می‌شه، دکمه «مشاهده در مایکت» رو بزن تا بری اونجا.`,
      };
    }
    const autoStart = selfUpdate === 'update' && isNativeAndroid();
    return {
      action: 'open_update_center',
      updateAutoStart: autoStart,
      replyText: autoStart
        ? `باشه ${selfName} جان، الان آپدیتم رو چک می‌کنم؛ اگه نسخه جدیدی باشه خودم دانلودش می‌کنم و پنجره نصب اندروید رو برات باز می‌کنم.`
        : `باشه ${selfName} جان، مرکز به‌روزرسانی رو باز می‌کنم و نسخه جدید رو چک می‌کنم.`,
    };
  }

  // Timed reminder(s): one or several requests in a single utterance.
  // Runs before medication/alarm/bare-reminder branches so every clause
  // («ساعت هفت بیدارم کن، هفت و نیم نون، هشت دارو») is registered.
  const reminderRequests = parseReminderRequests(commandRaw);
  if (reminderRequests.length > 0) {
    const summary = reminderRequests.map((r) => `${r.spokenLabel} «${r.title}»`).join('، ');
    return {
      action: 'add_reminders',
      reminders: reminderRequests,
      replyText: reminderRequests.length > 1
        ? `تموم شد ${selfName} جان! هر ${toPersianDigits(reminderRequests.length)} یادآوری رو ثبت کردم: ${summary}.`
        : `تموم شد ${selfName} جان! یادآوری ${summary} رو ثبت کردم.`,
    };
  }

  // 1. Time & Date
  if (
    /(ساعت و تاریخ|تاریخ و ساعت|ساعت چنده|ساعت چیه|چند ساعته|تایم چنده|الان ساعت|تاریخ امروز|امروز چندمه|امروز چه روزی)/.test(norm) ||
    norm === 'ساعت' ||
    norm === 'تاریخ'
  ) {
    const {timeStr, dateStr} = getCurrentPersianTimeAndDate();
    const asksDate = norm.includes('تاریخ') || norm.includes('چندمه') || norm.includes('چه روزی');
    const asksTime = /ساعت|تایم/.test(norm);
    // Short, fast, spoken once: «رفیق ساعت چنده» gets only the clock,
    // not the full date read aloud after it.
    if (asksDate && asksTime) {
      return {action: 'tell_time', replyText: `ساعت ${timeStr} است و امروز ${dateStr} هستیم.`};
    }
    if (asksDate) {
      return {action: 'tell_time', replyText: `امروز ${dateStr} هستیم.`};
    }
    return {action: 'tell_time', replyText: `ساعت ${timeStr} است.`};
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

  // 3b. Multi-step photo chain («دوربین رو باز کن، عکس بگیر، بعد ببرش
  // اینستاگرام و استوری کن», «عکس آخر رو سیاه‌سفید کن و استوری کن»).
  // Runs before the bare camera branch so the whole chain is kept.
  // Honest limits, spoken up front: the user taps the shutter in the
  // camera app and the final share/story tap inside the target app —
  // Android does not let another app press those without Accessibility,
  // which Refigho deliberately does not use (Myket safety).
  const photoChain = detectPhotoChainCommand(commandRaw);
  if (photoChain && photoChain.length > 0) {
    const plan = photoChain.map((step) => step.label).join('، بعد ');
    return {
      action: photoChain.some((step) => step.kind === 'share_photo')
        ? 'share_photo'
        : photoChain.some((step) => step.kind === 'edit_photo')
          ? 'edit_photo'
          : 'take_photo',
      steps: photoChain,
      targetName: photoChain.find((step) => step.displayName)?.displayName,
      query: photoChain.find((step) => step.query)?.query,
      replyText: `باشه ${selfName} جان، قدم‌به‌قدم انجامش می‌دم: ${plan}.`,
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

  // 4g2. Named chat/channel/group/page/site («اینستاگرام پیج سیاوش قمیشی
  // رو باز کن», «کانال @x تو تلگرام», «سایت دیجی‌کالا», «تو گوگل سرچ کن …»).
  // An exact id / known site / Google query opens through the official
  // deep link; a name only is searched and verified in
  // processAssistantUtterance — here it must never fall through to the
  // cloud or to opening the bare app and guessing.
  const linkIntent = detectLinkCommand(commandRaw);
  if (linkIntent?.url) {
    const what = linkIntent.kind === 'google_search'
      ? `تو گوگل دنبال «${linkIntent.query}» می‌گردم`
      : linkIntent.kind === 'website'
        ? `سایت ${linkIntent.name} رو برات باز می‌کنم`
        : `${linkIntent.targetKind} ${linkIntent.username ? `@${linkIntent.username}` : linkIntent.name} رو تو ${linkIntent.platformLabel} برات باز می‌کنم`;
    return {
      action: 'open_url',
      downloadUrl: linkIntent.url,
      targetName: linkIntent.username ? `@${linkIntent.username}` : linkIntent.name,
      query: linkIntent.query,
      replyText: `باشه ${selfName} جان، الان ${what}.${linkIntent.note ? ` ${linkIntent.note}.` : ''}`,
    };
  }
  if (linkIntent?.needsSearch) {
    return {
      action: 'answer',
      replyText: `باشه ${selfName} جان، خودم پیداش می‌کنم؛ فقط اسم کامل‌ترش رو بگو تا اشتباه باز نکنم.`,
    };
  }

  // 4h. Open an installed app by voice («رفیق اینستاگرام رو باز کن»,
  // «تلگرام رو باز کن», banks, any installed app by Persian/English name).
  // Plain launcher Intent on the native side — no Accessibility and no
  // dangerous permission, so the Myket build is equally safe. The reply is
  // spoken BEFORE the launch (AssistantView) so the user hears it.
  const openApp = detectOpenAppCommand(commandRaw);
  if (openApp && !/(تب |بخش )/.test(norm)) {
    return {
      action: openApp.query === 'دوربین' ? 'take_photo' : 'open_app',
      targetName: openApp.displayName,
      query: openApp.query,
      replyText: `باشه ${selfName} جان، الان ${openApp.displayName} رو برات باز می‌کنم.`,
    };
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

  // Ambiguous: both SMS and call verbs in one command -> clarify, never guess.
  if (/(پیامک|پیام بده|پیام بفرست|مسیج)/.test(norm) && /(تماس بگیر|زنگ بزن|تلفن بزن)/.test(norm)) {
    return {action: 'answer', replyText: 'متوجه نشدم دقیقاً کدوم رو می‌خوای؛ پیامک بدم یا تماس بگیرم؟ فقط یکی رو بگو.'};
  }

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
        confirmationStage: 'sms',
        replyText: smsConfirmationReply(contact.name, contact.phone, bodyRaw),
      };
    }
    return {
      action: 'ask_sms_body',
      targetName: contact.name,
      targetPhone: contact.phone,
      replyText: `${contact.name}، شماره ${spokenPhoneNumber(contact.phone)}. متن پیام چی باشه؟`,
    };
  }

  // 8. Make a normal SIM phone call only.
  if (/(تماس بگیر|زنگ بزن|شماره بگیر|شماره‌گیری|شماره گیری|تلفن بزن|تلفن کن)/.test(norm)) {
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
      confirmationStage: 'call',
      replyText: callConfirmationReply(contact.name, contact.phone),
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
  if (/(پخش رو قطع|موزیک رو قطع|اهنگ رو قطع|رادیو رو قطع|ساکت شو|پخش متوقف|توقف پخش)/.test(norm)) {
    return {
      action: 'stop_audio',
      replyText: 'پخش صدا متوقف شد.',
    };
  }

  if (norm.includes('رادیو') && /(موزیک|موسیقی|اهنگ)/.test(norm) && /(بذار|بگذار|پخش|گوش)/.test(norm)) {
    return {action: 'answer', replyText: 'رادیو بذارم یا موزیک پخش کنم؟ فقط یکی رو بگو تا اشتباه پخش نکنم.'};
  }
  if (/^(پخش کن|بذار|بگذار|باز کن|گوش بده|پخشش کن)$/.test(norm)) {
    return {action: 'answer', replyText: 'چی رو پخش کنم؟ رادیو، موزیک یا یه برنامه خاص؟ اسمش رو بگو.'};
  }

  if (norm.includes('رادیو') && (/(بذار|بگذار|بزار|پخش|باز|گوش|روشن|بیار|بگیر)/.test(norm) || /^رادیو\s+\S+/.test(norm))) {
    const query = extractRadioStationQuery(commandRaw);
    return {
      action: 'play_radio',
      query,
      replyText: query === 'iran' ? 'رادیو رو برات می‌ذارم.' : `باشه، رادیو ${query} رو برات باز می‌کنم.`,
    };
  }

  if ((norm.includes('موزیک') || norm.includes('اهنگ') || norm.includes('موسیقی')) && /(بذار|بگذار|بزار|پخش|گوش|روشن)/.test(norm)) {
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
  if (/(لیست خرید|سبد خرید|بخرم|بخریم)/.test(norm) && /(اضافه کن|بنویس|ثبت کن|بذار|بگذار)/.test(norm)) {
    const cleanedItemsStr = commandRaw
      .replace(/^(لطفاً|لطفا|میشه|می‌شه)\s+/i, '')
      .replace(/(رو|را)?\s*(توی|تو|به|در)?\s*(لیست خرید|سبد خرید)\s*(اضافه کن|بنویس|ثبت کن|بذار|بگذار).*$/i, '')
      .replace(/^(توی|تو|به|در)?\s*(لیست خرید|سبد خرید)\s*(اضافه کن|بنویس|ثبت کن|بذار|بگذار)[:،]?\s*/i, '')
      .trim();
    const items = cleanedItemsStr
      .split(/\s*(?:،|,|\n|\s+و\s+)\s*/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);
    if (items.length > 0) {
      return {
        action: 'add_shopping_item',
        shoppingItems: items,
        replyText: `${items.join(' و ')} به لیست خرید اضافه ${items.length > 1 ? 'شدند' : 'شد'}.`,
      };
    }
  }

  // Bills are handled before expenses to avoid classifying bill payments as generic spending.
  const isBillCommand = /(قبض|قسط|اشتراک|بیمه)/.test(norm);
  const isBillPaidCommand = /(پرداخت شد|پرداخت کردم|پرداخت شده|پرداخت.*انجام شد|تسویه شد|تسویه کردم|واریز شد|واریز کردم)/.test(norm);
  const isBillAddCommand = /(ثبت کن|اضافه کن|یادآوری کن|بنویس)/.test(norm);
  if (isBillCommand && (isBillPaidCommand || isBillAddCommand)) {
    const raw = persianDigitsToAscii(commandRaw);
    const amountMatch = raw.match(/(\d[\d,]*)\s*(میلیون|هزار|تومان|تومن)?/);
    let amount = amountMatch ? Number(amountMatch[1].replace(/,/g,'')) || 0 : 0;
    if (amountMatch?.[2] === 'میلیون') amount *= 1000000;
    else if (amountMatch?.[2] === 'هزار') amount *= 1000;
    const title = commandRaw
      .replace(/\d[\d,]*\s*(میلیون|هزار|تومان|تومن)?/g,' ')
      .replace(/(قبض|قسط|اشتراک|بیمه|پرداخت شد|پرداخت کردم|پرداخت شده|تسویه شد|تسویه کردم|واریز شد|واریز کردم|پرداخت|ثبت کن|اضافه کن|یادآوری کن|بنویس|رو|را|برای|به مبلغ|انجام شد)/g,' ')
      .replace(/\s+/g,' ').trim();
    const billTitle = title || (/(برق)/.test(norm)?'قبض برق':/(آب)/.test(norm)?'قبض آب':/(گاز)/.test(norm)?'قبض گاز':/(اینترنت)/.test(norm)?'قبض اینترنت':/(تلفن)/.test(norm)?'قبض تلفن':'پرداخت جدید');
    return {
      action:'add_bill',
      billTitle,
      billAmount:Math.max(0,Math.round(amount)),
      billKind:/قسط/.test(norm)?'installment':/اشتراک/.test(norm)?'subscription':'bill',
      billPaid:isBillPaidCommand,
      replyText:isBillPaidCommand
        ? (amount > 0 ? `پرداخت «${billTitle}» با مبلغ ${toPersianDigits(Math.round(amount).toLocaleString('en-US'))} تومان به‌عنوان پرداخت‌شده ثبت شد.` : `پرداخت «${billTitle}» بدون ثبت مبلغ، پرداخت‌شده ثبت شد.`)
        : (amount > 0 ? `«${billTitle}» با مبلغ ${toPersianDigits(Math.round(amount).toLocaleString('en-US'))} تومان در فهرست قبض‌ها ثبت شد.` : `«${billTitle}» بدون مبلغ در فهرست قبض‌ها ثبت شد؛ مبلغ را هر زمان خواستی می‌توانی اضافه کنی.`)
    };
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

  // Voice registration of Jalali events (birthday, marriage/death anniversary, monthiversary).
  if (/(تولد|سالگرد ازدواج|سالگرد فوت|ماه\s*گرد|ماه‌گرد|مناسبت)/.test(norm) && /(ثبت کن|اضافه کن|یادآوری کن|یادم بنداز|بنویس)/.test(norm)) {
    const asciiEvent = persianDigitsToAscii(commandRaw);
    const jalaliMonths = ['فروردین','اردیبهشت','خرداد','تیر','مرداد','شهریور','مهر','آبان','آذر','دی','بهمن','اسفند'];
    const monthPattern = /(فروردین|اردیبهشت|خرداد|تیر|مرداد|شهریور|مهر|آبان|آذر|دی|بهمن|اسفند)/;
    const dateMatch = asciiEvent.match(/(\d{1,2})\s*(?:ام\s*)?(فروردین|اردیبهشت|خرداد|تیر|مرداد|شهریور|مهر|آبان|آذر|دی|بهمن|اسفند)/);
    if (!dateMatch) {
      return {action:'answer',replyText:'حتماً ثبتش می‌کنم؛ فقط روز و ماه شمسی را هم بگو. مثلاً: تولد مادر را ۲۵ آذر ثبت کن.'};
    }
    const kind = /سالگرد فوت|یادبود/.test(norm) ? 'death_anniversary' : /ماه\s*گرد|ماه‌گرد/.test(norm) ? 'monthiversary' : /سالگرد ازدواج|سالگرد عروسی/.test(norm) ? 'anniversary' : /تولد/.test(norm) ? 'birthday' : 'occasion';
    const monthIndex = jalaliMonths.indexOf(dateMatch[2]) + 1;
    const title = commandRaw
      .replace(/(لطفاً|لطفا|میشه|می‌شه|ثبت کن|اضافه کن|یادآوری کن|یادم بنداز|بنویس|رو|را|در|توی|برای)/g,' ')
      .replace(/\d{1,2}\s*(?:ام\s*)?(فروردین|اردیبهشت|خرداد|تیر|مرداد|شهریور|مهر|آبان|آذر|دی|بهمن|اسفند)/g,' ')
      .replace(/\s+/g,' ').trim();
    return {
      action:'add_special_event',
      specialEventTitle:title || (kind==='birthday'?'تولد':kind==='anniversary'?'سالگرد ازدواج':kind==='death_anniversary'?'سالگرد فوت':kind==='monthiversary'?'ماه‌گرد':'مناسبت'),
      specialEventKind:kind,
      specialEventMonth:monthIndex,
      specialEventDay:Math.min(31,Math.max(1,Number(dateMatch[1]))),
      replyText:'مناسبت شمسی در فید یکپارچه ثبت شد.'
    };
  }

  if (/(دارو|قرص|نوبت پزشک|ویزیت)/.test(norm) && /(ثبت کن|اضافه کن|یادآوری کن|بنویس)/.test(norm)) {
    const raw = persianDigitsToAscii(commandRaw);
    const timeMatch = raw.match(/ساعت\s*(\d{1,2})(?::(\d{2}))?/);
    const time = timeMatch ? String(Math.min(23,Number(timeMatch[1]))).padStart(2,'0')+':'+String(Math.min(59,Number(timeMatch[2]||0))).padStart(2,'0') : '08:00';
    const name = commandRaw.replace(/(دارو|قرص|نوبت پزشک|ویزیت|ثبت کن|اضافه کن|یادآوری کن|بنویس|ساعت|\d{1,2}[:٫.]?\d{0,2}|رو|را)/g,' ').replace(/\s+/g,' ').trim();
    const dosage = (commandRaw.match(/[۰-۹\d]+\s*(?:میلی‌گرم|میلی گرم|گرم|عدد|قرص)/)||[])[0]||'';
    const kind = /(نوبت پزشک|ویزیت)/.test(norm)?'appointment':'med';
    return {action:'add_medication',medicationName:name||'داروی جدید',medicationDosage:dosage,medicationTime:time,medicationKind:kind,replyText:'مورد سلامت در فید یکپارچه ثبت شد.'};
  }
  if (/(یادداشت|یادم باشه|یادم بماند)/.test(norm) && /(ثبت کن|بنویس|یادداشت کن|یادم باشه|یادم بماند)/.test(norm)) {
    const title = commandRaw.replace(/(لطفاً|لطفا|یادداشت کن|یادداشت|ثبت کن|بنویس|یادم باشه|یادم بماند|رو|را)/g,' ').replace(/\s+/g,' ').trim();
    if (title) return {action:'add_vault_note',vaultNoteTitle:title,vaultNoteValue:'ثبت‌شده با فرمان صوتی',replyText:'یادداشت در فید یکپارچه ذخیره شد.'};
  }

  if (/(چک\s*لیست سفر|وسایل سفر|چمدان)/.test(norm) && /(اضافه کن|ثبت کن|بنویس|بذار)/.test(norm)) {
    const title = commandRaw.replace(/(چک\s*لیست سفر|وسایل سفر|چمدان|اضافه کن|ثبت کن|بنویس|بذار|به|در|توی|رو|را)/g,' ').replace(/\s+/g,' ').trim();
    return {action:'add_travel_item',packingTitle:title||'وسیله سفر',packingTemplate:/پرواز|هواپیما|هوایی/.test(norm)?'flight':/کمپ|طبیعت|کوه/.test(norm)?'camp':'road',replyText:'مورد سفر به چک‌لیست سفر اضافه شد.'};
  }
  if (/(کار خانه|کارهای خانه|نظافت|تمیزکاری|سرویس خانه)/.test(norm) && /(اضافه کن|ثبت کن|یادآوری کن|بنویس)/.test(norm)) {
    const title = commandRaw.replace(/(کار خانه|کارهای خانه|نظافت|تمیزکاری|سرویس خانه|اضافه کن|ثبت کن|یادآوری کن|بنویس|هر|روز)/g,' ').replace(/\d+/g,' ').replace(/\s+/g,' ').trim();
    const interval = Number(persianDigitsToAscii(commandRaw).match(/(\d+)\s*روز/)?.[1]||7);
    const area = /آشپزخانه/.test(norm)?'آشپزخانه':/حمام|سرویس/.test(norm)?'حمام و سرویس':/اتاق|پذیرایی/.test(norm)?'پذیرایی و اتاق‌ها':'سایر کارهای خانه';
    return {action:'add_home_chore',choreTitle:title||'کار خانه',choreArea:area,choreIntervalDays:Math.max(1,interval),replyText:'کار خانه در فهرست مشترک ثبت شد.'};
  }
  if (/(ناهار|شام|مواد لازم|برنامه غذایی)/.test(norm) && /(ثبت کن|اضافه کن|بنویس|برنامه ریزی کن)/.test(norm)) {
    const dayMap:Record<string,WeekdayId>={'شنبه':'sat','یکشنبه':'sun','دوشنبه':'mon','سه شنبه':'tue','سه‌شنبه':'tue','چهارشنبه':'wed','پنجشنبه':'thu','جمعه':'fri'};
    const dayToken=Object.keys(dayMap).find(day=>norm.includes(day));
    const weekday=dayToken?dayMap[dayToken]:(['sun','mon','tue','wed','thu','fri','sat'][new Date().getDay()] as WeekdayId);
    const mealType=/(مواد لازم)/.test(norm)?'ingredients':/(شام)/.test(norm)?'dinner':'lunch';
    const title=commandRaw.replace(/(ناهار|شام|مواد لازم|برنامه غذایی|برای|روز|شنبه|یکشنبه|دوشنبه|سه‌شنبه|سه شنبه|چهارشنبه|پنجشنبه|جمعه|ثبت کن|اضافه کن|بنویس|برنامه ریزی کن|رو|را)/g,' ').replace(/\s+/g,' ').trim();
    if(title)return {action:'add_meal_plan',mealDay:weekday,mealType,mealText:title,replyText:'برنامه غذایی در فید یکپارچه ذخیره شد.'};
  }

  // Bare reminder («یادآوری کن» / «یادم بنداز ...»): register the title if
  // given, otherwise ask instead of silently doing nothing.
  if (/(یادآوری کن|یادم بنداز|یاداوری کن)/.test(norm)) {
    const reminderTitle = commandRaw
      .replace(/^(لطفاً|لطفا|میشه|می‌شه)\s+/i, '')
      .replace(/(یادآوری کن|یاداوری کن|یادم بنداز)[:،]?\s*/g, '')
      .replace(/\s*(رو|را)\s*$/, '')
      .trim();
    if (reminderTitle.length >= 2) {
      return {action: 'add_goal', goalTitle: reminderTitle, replyText: `«${reminderTitle}» رو به یادآورهای امروز اضافه کردم.`};
    }
    return {action: 'answer', replyText: 'حتماً؛ چی رو یادآوری کنم؟ موضوعش رو بگو، مثلاً: یادم بنداز دارو رو بخورم.'};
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
  if (/(زبان انگلیسی بخوان|پنج عبارت انگلیسی|5 عبارت انگلیسی|عبارت انگلیسی امروز|تمرین انگلیسی)/.test(norm)) {
    return {
      action: 'daily_english',
      replyText: 'پنج عبارت انگلیسی کاربردی امروز با معنی فارسی پخش می‌شود.',
    };
  }

  // 12. Tab Navigation (including Today SubSections)
  if (/(برو به|باز کن|نشان بده|بخش)/.test(norm)) {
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
        replyText: 'بخش رشد فردی، 5 عبارت انگلیسی و خلاصه‌خوان متن باز شد.',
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

  // 12b. Short colloquial / incomplete commands with a clear intent:
  // execute immediately instead of asking again.
  if (/^(رادیو|رادیو بذار|یه رادیو|رادیو رو بذار)$/.test(norm)) {
    return {action: 'play_radio', query: 'iran', replyText: 'رادیو رو برات می‌ذارم.'};
  }
  if (/^(اهنگ|موزیک|موسیقی|یه اهنگ|یه موزیک|اهنگ بذار|موزیک بذار)$/.test(norm)) {
    return {action: 'play_music', query: commandRaw, replyText: 'موزیک رو برات می‌ذارم.'};
  }
  if (/^(چراغ|چراغ قوه|فلش)$/.test(norm)) {
    return {action: 'flashlight_on', replyText: 'چراغ قوه روشن شد.'};
  }
  if (/^(قطع کن|قطعش کن|بسه|تمومش کن)$/.test(norm)) {
    return {action: 'stop_audio', replyText: 'قطعش کردم.'};
  }
  if (/^(بلندتر|صدا بلندتر|زیادش کن)$/.test(norm)) {
    return {action: 'volume_up', replyText: 'صدا رو زیاد کردم.'};
  }
  if (/^(کمتر|ارومتر|آرومتر|کمش کن)$/.test(norm)) {
    return {action: 'volume_down', replyText: 'صدا رو کم کردم.'};
  }
  if (/^(عکس|یه عکس)$/.test(norm)) {
    return {action: 'take_photo', replyText: 'دوربین رو باز می‌کنم، لبخند بزن!'};
  }
  // Pronoun-only call/SMS is genuinely ambiguous: one short question.
  if (/^(بهش زنگ بزن|زنگ بزن بهش|بهش تماس بگیر)$/.test(norm)) {
    return {action: 'answer', replyText: 'به کی زنگ بزنم؟ اسمش رو بگو.'};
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
    return `سلام ${selfName} جان! خوش اومدی، چه خبر؟`;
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
    return `خوبم ${selfName} جان، ممنون! تو چطوری؟`;
  }
  if (/(یادت هست|یادته|درباره چی حرف می زدیم|چی گفتم)/.test(text) && previousUser) {
    return `آخرین چیزی که در این گفت‌وگو گفتی این بود: «${previousUser}». منظورت همون موضوعه؟`;
  }
  if (/^(ممنون|مرسی|دمت گرم|تشکر)/.test(text)) {
    return `قربونت ${selfName} جان؛ هر وقت خواستی من اینجام.`;
  }
  return `شنیدم ${selfName} جان. یکم واضح‌تر بگو منظورت چیه تا درست جواب بدم؟`;
}

async function resolveNamedLink(intent: LinkIntent, selfName: string): Promise<AssistantCommandResult | null> {
  if (!isNativeAndroid()) return null;
  const results: {title: string; url: string; snippet?: string}[] = [];
  for (const query of linkSearchQueries(intent)) {
    try {
      const found = await searchWebNative(query);
      for (const link of found.links || []) results.push(link);
      // URLs mentioned in the answer text count as weak evidence too.
      for (const url of (found.replyText || '').match(/https?:\/\/\S+/g) || []) {
        results.push({title: '', url: url.replace(/[)\].,،]+$/, '')});
      }
    } catch {
      // A failed lookup must not become a guessed page; ask instead.
    }
    const early = decideLinkCandidate(scoreLinkCandidates(intent, results));
    if (early.open) break;
  }
  const candidates = scoreLinkCandidates(intent, results);
  const decision = decideLinkCandidate(candidates);
  const where = intent.kind === 'website' ? 'سایت' : `${intent.targetKind} ${intent.platformLabel}`;
  if (decision.open) {
    return {
      action: 'open_url',
      downloadUrl: decision.open.url,
      targetName: decision.open.label,
      replyText: `پیداش کردم ${selfName} جان؛ ${where} «${intent.name}» ${decision.open.label}ه، الان بازش می‌کنم.${intent.note ? ` ${intent.note}.` : ''}`,
    };
  }
  if (decision.ask?.length) {
    const options = decision.ask.map((c) => ({label: c.label, url: c.url}));
    const list = options.map((o, i) => `${toPersianDigits(i + 1)}) ${o.label}`).join('، ');
    return {
      action: 'answer',
      linkOptions: options,
      replyText: `${selfName} جان، چند تا شبیه «${intent.name}» پیدا کردم و نمی‌خوام اشتباه باز کنم. کدومه؟ فقط شماره‌ش رو بگو: ${list}`,
    };
  }
  return {
    action: 'answer',
    replyText: `${selfName} جان، ${where} «${intent.name}» رو با اطمینان پیدا نکردم. اسم کامل‌ترش رو بگو، خودم دوباره می‌گردم و بازش می‌کنم.`,
  };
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
  const normalizedRequest = canonicalizeCommandText(normalizeAssistantText(cleanedUtterance));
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

  // Named page/channel/group/site without an exact id: Refigho searches
  // itself, prefers the official/verified result over fan pages and
  // look-alikes, asks briefly when unsure, and only then opens. The user
  // is never sent to find the id, and a wrong page is never opened.
  const namedLink = !ctx.pendingIntent ? detectLinkCommand(cleanedUtterance) : null;
  if (namedLink?.needsSearch && namedLink.name) {
    const resolved = await resolveNamedLink(namedLink, selfName);
    if (resolved) return resolved;
  }

  const memoryCommand = extractMemoryCommand(cleanedUtterance);
  if (memoryCommand) {
    if (memoryCommand.kind === 'remember') { rememberFact(memoryCommand.text); return {action:'answer',replyText:`حتماً ${selfName} جان، یادم موند: ${memoryCommand.text}`}; }
    if (memoryCommand.kind === 'forget') { forgetMemory(memoryCommand.text); forgetLearnedExpressions(memoryCommand.text); return {action:'answer',replyText: memoryCommand.text ? `باشه ${selfName} جان، «${memoryCommand.text}» رو از حافظه‌م پاک کردم.` : `باشه ${selfName} جان، حافظه‌م رو پاک کردم.`}; }
    const facts=loadAssistantMemory(); return {action:'answer',replyText:facts.length?`این‌ها رو ازت یادمه ${selfName} جان: ${facts.slice(-8).map(f=>f.text).join('؛ ')}`:`هنوز چیزی ازت توی حافظه‌م ثبت نکردم ${selfName} جان؛ بگو «یادت باشه که...» تا نگهش دارم.`};
  }
  // Try deterministic fast parser first (works both online and offline)
  const localMatch = parseOfflineAssistantCommand(rawTranscript, ctx);
  if (localMatch) {
    // Handle case where user said "پیامک بده" without naming recipient yet
    if (localMatch.action === 'ask_sms_body' && !localMatch.targetPhone && !localMatch.targetName) {
      return localMatch;
    }
    // Hidden learning: remember this user's own phrasing (on-device only)
    // with its similar variants, so next time it is instant.
    if (!ctx.pendingIntent) learnExpression(cleanedUtterance, cleanedUtterance, localMatch.action);
    return localMatch;
  }

  // The parser did not know this phrasing, but the user may have taught
  // it before in their own dialect: replay the learned canonical command
  // locally instead of paying for a cloud round-trip.
  if (!ctx.pendingIntent) {
    const learned = findLearnedExpression(cleanedUtterance);
    if (learned) {
      const replay = parseOfflineAssistantCommand(learned.canonical, ctx);
      if (replay && replay.action === learned.action) {
        learnExpression(cleanedUtterance, learned.canonical, learned.action);
        return replay;
      }
    }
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

  const rawQueryForWeb = cleanedUtterance || rawTranscript.trim();
  const forceLiveSearch = ctx.pendingIntent?.type === 'awaiting_search_query';
  const effectiveUtterance =
    forceLiveSearch && !/(جستجو|سرچ|اینترنت|گوگل)/.test(normalizedRequest)
      ? `در اینترنت جستجو کن درباره ${rawQueryForWeb}`
      : rawQueryForWeb;

  const {timeStr, dateStr} = getCurrentPersianTimeAndDate();
  try {
    const res = await fetchWithRetry(
      apiUrl('/api/assistant-command'),
      {
        method: 'POST',
        headers: await getCoinProtectedHeaders('ai_assistant_online'),
        body: JSON.stringify({
          utterance: effectiveUtterance,
          assistantName,
          deviceOwner: ctx.deviceOwner,
          myName: ctx.settings.myName,
          partnerName: ctx.settings.partnerName,
          weatherCity: ctx.settings.weatherCity,
          localTimeText: `ساعت ${timeStr}`,
          jalaliDate: dateStr,
          contacts: ctx.syncedContacts.slice(0, 80),
          history: (ctx.conversationHistory || []).slice(-12),
          memory: compactMemoryForServer(),
          persona: ctx.settings.assistantPersona || 'warm',
          selfName,
        }),
      },
      2,
      14000
    );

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

    // A server result can never carry the user's confirmation: SMS/call
    // from the cloud are staged and read back exactly like local ones.
    delete result.confirmedExecution;
    delete result.keepPendingIntent;
    if (result.action === 'send_sms') {
      result.confirmationStage = 'sms';
      result.replyText = smsConfirmationReply(result.targetName, result.targetPhone, result.smsBody);
    } else if (result.action === 'make_call') {
      result.confirmationStage = 'call';
      result.replyText = callConfirmationReply(result.targetName, result.targetPhone);
    } else if (result.action === 'ask_sms_body' && result.targetPhone) {
      result.replyText = `${result.targetName || 'مخاطب'}، شماره ${spokenPhoneNumber(result.targetPhone)}. متن پیام چی باشه؟`;
    }
    result.replyText = cleanAssistantReply(result.replyText || '');
    // Soft natural conversation: a plain chat answer stays short and
    // fluent (two sentences at most) instead of a long lecture read aloud.
    if (result.action === 'answer' && result.replyText.length > 340) {
      const sentences = result.replyText.split(/(?<=[.!؟?])\s+/).filter(Boolean);
      if (sentences.length > 2) result.replyText = sentences.slice(0, 2).join(' ');
    }
    delete result.links;
    const learnedCanonical = canonicalCommandForResult(result);
    if (learnedCanonical && !ctx.pendingIntent) {
      learnExpression(cleanedUtterance, learnedCanonical, result.action);
    }
    if (!result.replyText) {
      result.replyText = 'الان پاسخ مطمئنی پیدا نکردم؛ چند لحظه دیگر دوباره بپرس.';
    }

    return result;
  } catch (err) {
    const fallbackText = (cleanedUtterance || rawTranscript.trim()).trim();
    const isExplicitWebOrInfoQuery =
      forceLiveSearch ||
      /(جستجو|سرچ|تو اینترنت|در اینترنت|توی اینترنت|در گوگل|تو گوگل|تو وب|وب گردی|آب و هوا|اب و هوا|هواشناسی|دمای هوا|قیمت دلار|قیمت طلا|قیمت سکه|قیمت ارز|نرخ ارز|اخبار|خبر امروز|نتیجه بازی|جست و جو|دستور پخت|طرز تهیه|مواد لازم|چیست|کیست|چند است|چقدر است|چطور|کجاست|تاریخچه|معنی|ترجمه)/.test(
        normalizedRequest
      );
    const isSmallTalkOnly =
      /^(سلام|درود|صبح بخیر|صبحت بخیر|عصر بخیر|شب بخیر|خوبی|حالت چطوره|چه خبر|اسم تو چیه|اسمت چیه|تو کی هستی|خودتو معرفی کن|من کیم|اسم من چیه|منو می شناسی|منو میشناسی|ممنون|مرسی|دمت گرم|تشکر|یادت هست|یادته|درباره چی حرف می زدیم|چی گفتم|چه کارهایی می تونی|چیکار می تونی|چه قابلیت|چه امکاناتی)/.test(
        normalizedRequest
      );

    // On Android APK, query the internet directly from Java (Open-Meteo, Wikipedia,
    // DuckDuckGo + clickable Google link) without depending on AI Studio auth cookies.
    if (isNativeAndroid() && (isExplicitWebOrInfoQuery || (!isSmallTalkOnly && fallbackText.length >= 3))) {
      const nativeSearch = await searchWebNative(fallbackText);
      if (nativeSearch.offline) {
        return {
          action: 'answer',
          replyText: 'الان نتوانستم به سرور جستجو برسم؛ اگر اینترنت گوشی وصل است، چند لحظه دیگر دوباره بپرسید.',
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
          replyText: cleanAssistantReply(nativeSearch.replyText),
        };
      }
      if (isExplicitWebOrInfoQuery) {
        return {
          action: 'web_search',
          query: fallbackText,
          replyText: 'الان نتیجه مطمئنی پیدا نکردم؛ چند لحظه دیگر دوباره بپرس.',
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
        replyText: `الان نتوانستم پاسخ مطمئنی بگیرم${reason}؛ چند لحظه دیگر دوباره بپرس.`,
      };
    }
    return {
      action: 'answer',
      replyText: buildOfflineConversationReply(fallbackText, ctx),
    };
  }
}
