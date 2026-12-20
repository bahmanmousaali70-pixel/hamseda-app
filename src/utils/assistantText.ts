import {normalizeAssistantText} from './deviceIdentity.ts';
import type {AssistantReminderRequest} from '../types/app.ts';

function persianDigitsToAscii(input: string): string {
  return input.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
}


/** Extract ONLY the station name from a radio command: «رادیو جوان رو باز کن» -> «جوان». */
export function extractRadioStationQuery(raw: string): string {
  let q = normalizeAssistantText(raw);
  q = q.replace(/^(لطفا|لطفاً|رفیقو|رفیق)\s+/, '');
  const m = q.match(/رادیو\s+(.+)/);
  if (m) q = m[1];
  q = q.replace(/\s+(رو|را)?\s*(باز کن|بازش کن|پخش کن|پخشش کن|بذار|بگذار|بزار|گوش بده|گوش بدیم|روشن کن|بیار|بگیر|و برم خونه|برم خونه).*$/, '');
  q = q.replace(/\s+(رو|را)$/, '').trim();
  if (!q || /^(رادیو|رادیوها|ایران|ایرانی|رو|را)$/.test(q)) return 'iran';
  if (/(جهان|خارجی|بین المللی)/.test(q)) return 'world';
  if (/(ارام|لایت|پیانو)/.test(q)) return 'chill';
  return q;
}

export type SelfUpdateIntent = 'update' | 'open_center';

/**
 * Detect a command asking Refigho to update ITSELF («رفیقو رو آپدیت کن»,
 * «خودت رو به‌روزرسانی کن», «آپدیتت رو بگیر», «مرکز به‌روزرسانی رو باز کن»).
 * Matching is deliberately anchored to the whole utterance with an explicit
 * self-reference (or the update center itself), so «اخبار رو آپدیت کن»,
 * «آپدیت هوا چیه» or «تلگرام رو آپدیت کن» can never trigger a self-update.
 * Common speech mishearings are tolerated: اپدیت/اپ دیت for آپدیت and
 * به روز رسانی/به روزرسانی/بروزرسانی for به‌روزرسانی (آ already folds to ا
 * and ZWNJ to a space in normalizeAssistantText).
 */
export function detectSelfUpdateCommand(raw: string): SelfUpdateIntent | null {
  let text = normalizeAssistantText(raw)
    .replace(/^(لطفا|میشه|الان|زود)\s+/, '')
    .replace(/\s+(لطفا|مرسی|ممنون)$/, '')
    .trim();
  if (!text) return null;
  // Wake word in front of a command («رفیقو آپدیتت رو بگیر»), but not when
  // رفیقو is the object («رفیقو رو آپدیت کن» is matched whole below).
  text = text.replace(/^(رفیقو|همصدا)\s+(?=(اپدیتت|به روز رسانیت|مرکز|خودت|اپدیت کن|به روز رسانی کن|بروزرسانی کن))/, '');

  const U = '(?:اپدیت|اپ دیت|اپدییت|به روز رسانی|به روزرسانی|بروزرسانی)';
  const SELF = '(?:رفیقو|همصدا|خودت|خودتو|برنامه|اپلیکیشن|اپ)';
  const CENTER = `(?:مرکز\\s+${U}(?:\\s+رفیقو)?)`;

  // Open / check the update center without auto-installing.
  if (new RegExp(`^(?:برو به\\s+|باز کن\\s+)?${CENTER}(?:\\s+(?:رو|را))?(?:\\s+(?:باز کن|بازش کن|بیار|نشون بده|نشان بده))?$`).test(text)) {
    return 'open_center';
  }
  if (/^(?:چک کن ببین|چک کن|ببین|بررسی کن)?\s*(?:اپدیت|نسخه جدید|به روز رسانی|بروزرسانی)\s+(?:داری|اومده|امده|هست)$/.test(text)) {
    return 'open_center';
  }

  // Update yourself: self-reference + update word + imperative.
  if (new RegExp(`^${SELF}(?:\\s+(?:رو|را))?\\s+${U}(?:ش)?\\s+(?:کن|بکن|شو)$`).test(text)) return 'update';
  if (new RegExp(`^${SELF}(?:\\s+(?:رو|را))?\\s+به روز\\s+(?:کن|شو)$`).test(text)) return 'update';
  if (new RegExp(`^(?:اپدیتت|به روز رسانیت|به روزرسانیت|بروزرسانیت|نسخه جدیدت)(?:\\s+(?:رو|را))?\\s+(?:بگیر|نصب کن|دانلود کن|بیار|چک کن)$`).test(text)) return 'update';
  if (new RegExp(`^${U}\\s+${SELF}(?:\\s+(?:رو|را))?\\s+(?:بگیر|نصب کن|دانلود کن|چک کن)$`).test(text)) return 'update';
  if (/^نسخه جدید رفیقو(?:\s+(?:رو|را))?\s+(?:بگیر|نصب کن|دانلود کن)$/.test(text)) return 'update';
  if (new RegExp(`^${U}(?:ش)?\\s+کن\\s+${SELF}(?:\\s+(?:رو|را))?$`).test(text)) return 'update';
  // Bare imperative in assistant context («آپدیت کن») can only mean itself;
  // anything with another object («اخبار رو آپدیت کن») fails the anchor.
  if (new RegExp(`^${U}(?:ش)?\\s+کن$`).test(text)) return 'update';
  return null;
}

/** True when a heard transcript is just the assistant's own voice echoed back. */
export function isEchoOfAssistant(heard: string, recentAssistantTexts: string[]): boolean {
  const h = normalizeAssistantText(heard).replace(/[^\u0600-\u06FFa-z0-9 ]/gi, ' ').replace(/\s+/g, ' ').trim();
  if (h.length < 8) return false;
  // Live multi-command narration («دارم انجام می‌دم: چراغ قوه…», «گام دو از
  // نه انجام شد») is our own voice; hearing it back must never re-run it.
  if (/^(دارم انجام می دم|در حال انجام گام|گام \S+ از \S+ انجام شد|همه \S+ درخواست انجام شد)/.test(h)) return true;
  const ackPhrases = ['یه لحظه صبر کن برم درخواستت رو انجام بدم بیام', 'بذار چک کنم چند لحظه صبر کن', 'این یکی رو انجام دادم', 'حالا دارم یادآوری بعدی رو ثبت می کنم'];
  const candidates = [...recentAssistantTexts, ...ackPhrases];
  for (const text of candidates) {
    const a = normalizeAssistantText(text).replace(/[^\u0600-\u06FFa-z0-9 ]/gi, ' ').replace(/\s+/g, ' ').trim();
    if (!a) continue;
    if (a.includes(h) || h.includes(a)) return true;
    const hWords = new Set(h.split(' ').filter(w => w.length > 2));
    const aWords = new Set(a.split(' ').filter(w => w.length > 2));
    if (hWords.size >= 4) {
      let shared = 0;
      hWords.forEach(w => { if (aWords.has(w)) shared++; });
      if (shared / hWords.size >= 0.75) return true;
    }
  }
  return false;
}


export interface OpenAppIntent {
  /** Name handed to the native launcher lookup (label/package search). */
  query: string;
  /** Pretty Persian name spoken back to the user. */
  displayName: string;
}

/**
 * Common Iranian apps: spoken aliases (Persian + English + mishearings,
 * already in normalized form: آ->ا, ZWNJ->space, lowercase) mapped to the
 * display name and the lookup query for the native side.
 */
const KNOWN_APPS: {aliases: string[]; displayName: string; query: string}[] = [
  {aliases: ['اینستاگرام', 'اینستا', 'instagram', 'insta'], displayName: 'اینستاگرام', query: 'اینستاگرام'},
  {aliases: ['تلگرام', 'telegram'], displayName: 'تلگرام', query: 'تلگرام'},
  {aliases: ['واتساپ', 'واتس اپ', 'واتس', 'whatsapp'], displayName: 'واتساپ', query: 'واتساپ'},
  {aliases: ['روبیکا', 'rubika'], displayName: 'روبیکا', query: 'روبیکا'},
  {aliases: ['ایتا', 'eitaa'], displayName: 'ایتا', query: 'ایتا'},
  {aliases: ['بله', 'bale'], displayName: 'بله', query: 'بله'},
  {aliases: ['سروش', 'soroush'], displayName: 'سروش', query: 'سروش'},
  {aliases: ['گپ', 'gap'], displayName: 'گپ', query: 'گپ'},
  {aliases: ['ای گپ', 'ایگپ', 'igap'], displayName: 'آی‌گپ', query: 'igap'},
  {aliases: ['اپارات', 'aparat'], displayName: 'آپارات', query: 'آپارات'},
  {aliases: ['فیلیمو', 'filimo'], displayName: 'فیلیمو', query: 'فیلیمو'},
  {aliases: ['نماوا', 'namava'], displayName: 'نماوا', query: 'نماوا'},
  {aliases: ['یوتیوب', 'youtube'], displayName: 'یوتیوب', query: 'یوتیوب'},
  {aliases: ['دیوار', 'divar'], displayName: 'دیوار', query: 'دیوار'},
  {aliases: ['شیپور', 'sheypoor'], displayName: 'شیپور', query: 'شیپور'},
  {aliases: ['اسنپ فود', 'snappfood'], displayName: 'اسنپ‌فود', query: 'اسنپ فود'},
  {aliases: ['اسنپ مارکت'], displayName: 'اسنپ‌مارکت', query: 'اسنپ مارکت'},
  {aliases: ['اسنپ پی'], displayName: 'اسنپ‌پی', query: 'اسنپ پی'},
  {aliases: ['اسنپ', 'snapp'], displayName: 'اسنپ', query: 'اسنپ'},
  {aliases: ['تپسی', 'tapsi'], displayName: 'تپسی', query: 'تپسی'},
  {aliases: ['دیجی کالا', 'دیجیکالا', 'digikala'], displayName: 'دیجی‌کالا', query: 'دیجی کالا'},
  {aliases: ['دیجی پی', 'digipay'], displayName: 'دیجی‌پی', query: 'دیجی پی'},
  {aliases: ['ترب', 'torob'], displayName: 'ترب', query: 'ترب'},
  {aliases: ['کافه بازار', 'بازار', 'bazaar'], displayName: 'کافه‌بازار', query: 'کافه بازار'},
  {aliases: ['مایکت', 'myket'], displayName: 'مایکت', query: 'مایکت'},
  {aliases: ['اپ', 'اپلیکیشن اپ'], displayName: 'آپ', query: 'آپ'},
  {aliases: ['همراه اول', 'my mci'], displayName: 'همراه اول', query: 'همراه اول'},
  {aliases: ['من ایرانسل', 'ایرانسل', 'myirancell'], displayName: 'ایرانسل', query: 'ایرانسل'},
  {aliases: ['نشان', 'neshan'], displayName: 'نشان', query: 'نشان'},
  {aliases: ['بلد', 'balad'], displayName: 'بلد', query: 'بلد'},
  {aliases: ['گوگل مپ', 'گوگل مپس', 'google maps'], displayName: 'گوگل‌مپ', query: 'گوگل مپ'},
  {aliases: ['کروم', 'chrome'], displayName: 'کروم', query: 'کروم'},
  {aliases: ['علی بابا', 'alibaba'], displayName: 'علی‌بابا', query: 'علی بابا'},
  {aliases: ['جاباما', 'jabama'], displayName: 'جاباما', query: 'جاباما'},
  // Mobile banking: «همراه بانک ملت», «بام», «بلو»...
  {aliases: ['بام', 'همراه بانک ملی', 'بانک ملی', 'bam'], displayName: 'بام (همراه بانک ملی)', query: 'بام'},
  {aliases: ['همراه بانک ملت', 'بانک ملت', 'mellat'], displayName: 'همراه بانک ملت', query: 'بانک ملت'},
  {aliases: ['همراه بانک صادرات', 'بانک صادرات'], displayName: 'همراه بانک صادرات', query: 'بانک صادرات'},
  {aliases: ['همراه بانک تجارت', 'بانک تجارت'], displayName: 'همراه بانک تجارت', query: 'بانک تجارت'},
  {aliases: ['همراه بانک سپه', 'بانک سپه'], displayName: 'همراه بانک سپه', query: 'بانک سپه'},
  {aliases: ['همراه بانک مسکن', 'بانک مسکن'], displayName: 'همراه بانک مسکن', query: 'بانک مسکن'},
  {aliases: ['همراه بانک کشاورزی', 'بانک کشاورزی'], displayName: 'همراه بانک کشاورزی', query: 'بانک کشاورزی'},
  {aliases: ['همراه بانک پارسیان', 'بانک پارسیان'], displayName: 'همراه بانک پارسیان', query: 'بانک پارسیان'},
  {aliases: ['همراه بانک پاسارگاد', 'بانک پاسارگاد'], displayName: 'همراه بانک پاسارگاد', query: 'بانک پاسارگاد'},
  {aliases: ['همراه بانک سامان', 'بانک سامان'], displayName: 'همراه بانک سامان', query: 'بانک سامان'},
  {aliases: ['همراه بانک شهر', 'بانک شهر'], displayName: 'همراه بانک شهر', query: 'بانک شهر'},
  {aliases: ['همراه بانک اینده', 'بانک اینده'], displayName: 'همراه بانک آینده', query: 'بانک آینده'},
  {aliases: ['همراه بانک رسالت', 'بانک رسالت'], displayName: 'همراه بانک رسالت', query: 'بانک رسالت'},
  {aliases: ['بلو بانک', 'بلوبانک', 'بلو', 'blu'], displayName: 'بلوبانک', query: 'بلو'},
  {aliases: ['ویپاد', 'wepod'], displayName: 'ویپاد', query: 'ویپاد'},
  {aliases: ['724', 'هفتصد و بیست و چهار'], displayName: '۷۲۴', query: '724'},
  {aliases: ['تاپ', 'top'], displayName: 'تاپ', query: 'تاپ'},
  {aliases: ['ایوا', 'iva'], displayName: 'ایوا', query: 'ایوا'},
  // Everyday system apps
  {aliases: ['دوربین', 'camera'], displayName: 'دوربین', query: 'دوربین'},
  {aliases: ['گالری', 'gallery'], displayName: 'گالری', query: 'گالری'},
  {aliases: ['ماشین حساب', 'calculator'], displayName: 'ماشین حساب', query: 'ماشین حساب'},
  {aliases: ['تنظیمات', 'settings'], displayName: 'تنظیمات', query: 'تنظیمات'},
  {aliases: ['ساعت', 'clock'], displayName: 'ساعت', query: 'ساعت'},
];

/** Things that are Refigho-internal or another command, never an app launch. */
const NOT_AN_APP = /^(رو|را|رفیقو|رفیق|همصدا|برنامه|اپلیکیشن|اپ|اون|این|ان|ان را|رادیو.*|موزیک.*|موسیقی.*|اهنگ.*|پادکست.*|بخش.*|تب.*|مرکز.*|حالت رانندگی|لیست خرید|سبد خرید|یاداوری.*|دارو.*|قبض.*|هدف.*|پیام.*|تماس.*|مخاطب.*|در|درو|پنجره|چراغ.*|صدا.*|حساب.*|گزارش.*|خلاصه.*|زبان.*|وای فای|بلوتوث|اینترنت|موقعیت|جی پی اس)$/;

/**
 * Detect «اینستاگرام رو باز کن» / «رفیق تلگرام رو باز کن» / «برنامه دیوار رو
 * اجرا کن» / «باز کن واتساپ» and any other installed app named in Persian or
 * English («برنامه X رو باز کن», «X رو باز کن»). Anchored to the whole
 * utterance so «یادم بنداز اینستاگرام رو باز کنم» or «رادیو جوان رو باز کن»
 * never launch an app. Plain launch intent only — no Accessibility, no
 * dangerous permission; the native side just fires the launcher Intent.
 */
export function detectOpenAppCommand(raw: string): OpenAppIntent | null {
  let text = normalizeAssistantText(raw)
    .replace(/^(لطفا|میشه|الان|زود)\s+/, '')
    .replace(/\s+(لطفا|مرسی|ممنون)$/, '')
    .trim();
  if (!text) return null;
  // Wake word («رفیق اینستاگرام رو باز کن») — but keep it when رفیقو itself is
  // the object, which NOT_AN_APP then rejects.
  text = text.replace(/^(رفیقو|رفیق|همصدا)\s+(?=(?:برنامه|اپلیکیشن)\s+|[\u0600-\u06FFa-z0-9].*(?:رو|را)\s+(?:باز کن|اجرا کن|بیار بالا|روشن کن)$)/, '');

  const VERB = '(?:باز کن|بازش کن|اجرا کن|اجراش کن|بیار بالا|بیارش بالا|بیار|روشن کن|برو تو|برو داخل|برو توی)';
  let name = '';
  let m = text.match(new RegExp(`^(?:برنامه|اپلیکیشن|اپ)\\s+(.+?)(?:\\s+(?:رو|را))?\\s+${VERB}$`));
  if (m) name = m[1];
  if (!name) {
    m = text.match(new RegExp(`^(.+?)\\s+(?:رو|را)\\s+${VERB}$`));
    if (m) name = m[1];
  }
  if (!name) {
    m = text.match(new RegExp(`^${VERB}\\s+(?:برنامه\\s+|اپلیکیشن\\s+)?(.+)$`));
    if (m) name = m[1].replace(/\s+(رو|را)$/, '');
  }
  name = name.trim();
  if (!name) return null;
  for (const app of KNOWN_APPS) {
    if (app.aliases.includes(name)) return {query: app.query, displayName: app.displayName};
  }
  if (NOT_AN_APP.test(name)) return null;
  // A generic name must look like an app name, not a sentence fragment.
  if (name.split(' ').length > 4) return null;
  // Any other installed app by its Persian/English label.
  return {query: name, displayName: name};
}

const FA_ONES = ['صفر','یک','دو','سه','چهار','پنج','شش','هفت','هشت','نه','ده','یازده','دوازده','سیزده','چهارده','پانزده','شانزده','هفده','هجده','نوزده'];
const FA_TENS = ['','','بیست','سی','چهل','پنجاه','شصت','هفتاد','هشتاد','نود'];
export function persianNumberWords(n: number): string {
  if (n < 20) return FA_ONES[n] ?? String(n);
  if (n < 100) { const t = Math.floor(n/10), r = n%10; return r ? `${FA_TENS[t]} و ${FA_ONES[r]}` : FA_TENS[t]; }
  if (n < 1000) { const h = Math.floor(n/100), r = n%100; const hw = h===1?'صد':h===2?'دویست':h===3?'سیصد':h===5?'پانصد':`${FA_ONES[h]}صد`; return r ? `${hw} و ${persianNumberWords(r)}` : hw; }
  if (n < 10000) { const th = Math.floor(n/1000), r = n%1000; const tw = th===1?'هزار':`${FA_ONES[th]} هزار`; return r ? `${tw} و ${persianNumberWords(r)}` : tw; }
  return String(n);
}
export function spokenClock(hour24: number, minute: number): string {
  const h = hour24 % 12 === 0 ? 12 : hour24 % 12;
  if (minute === 0) return `ساعت ${persianNumberWords(h)}`;
  if (minute === 30) return `ساعت ${persianNumberWords(h)} و نیم`;
  if (minute === 15) return `ساعت ${persianNumberWords(h)} و ربع`;
  return `ساعت ${persianNumberWords(h)} و ${persianNumberWords(minute)} دقیقه`;
}


const PERSIAN_HOUR_WORDS: Record<string, number> = {
  'یک': 1, 'دو': 2, 'سه': 3, 'چهار': 4, 'پنج': 5, 'شش': 6, 'شیش': 6,
  'هفت': 7, 'هشت': 8, 'نه': 9, 'ده': 10, 'یازده': 11, 'دوازده': 12,
};
const HOUR_WORD_PATTERN = Object.keys(PERSIAN_HOUR_WORDS).join('|');

const REMINDER_SET_VERB = '(?:بذار|بگذار|میذاری|می ذاری|میگذاری|می گذاری)';
const REMINDER_FOR_ME = '(?:برام|برای من|واسم)';
// Normalized text folds آ to ا and ZWNJ to a space, and the reminder
// normalization below folds a bare «یاداور» to «یاداوری». Besides the explicit
// «یادآور بذار», colloquial «برام میذاری ساعت ده و نیم امشب قرصمو بخورم» is a
// reminder request too — the set-verb + «برام» + a clock time is unambiguous
// in assistant context and must never fall through to web search.
const REMINDER_TRIGGER_PATTERN = `(?:یادم بنداز|یاداوری کن|${REMINDER_FOR_ME}\\s+(?:یه\\s+|یک\\s+)?یاداوری\\s+${REMINDER_SET_VERB}|یاداوری(?:\\s+${REMINDER_FOR_ME})?\\s+${REMINDER_SET_VERB}|${REMINDER_FOR_ME}\\s+${REMINDER_SET_VERB}|(?:میذاری|می ذاری|میگذاری|می گذاری)\\s+${REMINDER_FOR_ME}|بیدارم کن|صدام کن|منو صدا کن|صدا کن|زنگ بزن بهم)`;
const REMINDER_TRIGGER = new RegExp(REMINDER_TRIGGER_PATTERN);
// Same trigger in raw (un-normalized) text, for stripping it from the title.
const REMINDER_SET_VERB_RAW = '(?:بذار|بزار|بگذار|می[\\u200c\\s]?ذاری|می[\\u200c\\s]?گذاری)';
const REMINDER_TRIGGER_RAW = new RegExp(
  `(?:یادم بنداز|یاد[اآ]ور(?:ی)?\\s+کن|${REMINDER_FOR_ME}\\s+(?:یه\\s+|یک\\s+)?یاد[اآ]ور(?:ی)?\\s+${REMINDER_SET_VERB_RAW}|یاد[اآ]ور(?:ی)?(?:\\s+${REMINDER_FOR_ME})?\\s+${REMINDER_SET_VERB_RAW}|${REMINDER_FOR_ME}\\s+${REMINDER_SET_VERB_RAW}|(?:می[\\u200c\\s]?ذاری|می[\\u200c\\s]?گذاری)\\s+${REMINDER_FOR_ME}|بیدارم کن|صدام کن|منو صدا کن|صدا کن|زنگ بزن بهم)[:،]?\\s*`,
  'g',
);

function normalizeReminderText(text: string): string {
  return normalizeAssistantText(text).replace(/یاداور(?=\s|$)/g, 'یاداوری').replace(/بزار(?=\s|$)/g, 'بذار');
}

function hasClockTime(text: string): boolean {
  return new RegExp(`ساعت\\s*(?:\\d|[۰-۹]|${HOUR_WORD_PATTERN})`).test(normalizeReminderText(text));
}

/** «فردا ساعت هفت بیدارم کن، ساعت هفت و نیم یادم بنداز نون رو بذارم بیرون،
 * ساعت هشت یادم بنداز داروی مادرم رو بدم» -> three timed reminders.
 * Day context (امروز/فردا/پس‌فردا) carries across clauses. */
export function parseReminderRequests(commandRaw: string): AssistantReminderRequest[] {
  const norm = normalizeReminderText(commandRaw);
  if (!REMINDER_TRIGGER.test(norm)) return [];

  // Split clauses on commas / sequencing words, then split again before a
  // repeated «ساعت» so comma-less dictation still separates requests.
  // «هفت و نیم» is safe: we never split on a bare «و».
  const splitClauses: string[] = [];
  for (const part of commandRaw.split(/(?:[،؛,]|\s+بعدش\s+|\s+سپس\s+|\s+بعد\s+(?=ساعت))/)) {
    const sub = part.split(/(?=(?:امروز|فردا|پس\s*فردا)?\s*ساعت\s+(?:\d|[۰-۹]|یک|دو|سه|چهار|پنج|شش|شیش|هفت|هشت|نه|ده|یازده|دوازده))/).filter((s) => s.trim().length > 2);
    splitClauses.push(...(sub.length ? sub : [part]));
  }
  // «برام یه یادآور بذار برای ساعت ده و نیم امشب قرصمو بخورم» splits into a
  // trigger clause with no time and a time clause with no trigger; rejoin
  // such complementary halves (either order) into one request. A clause
  // that already carries both trigger and time is never merged, so real
  // multi-reminder sentences stay separate.
  const clauses: string[] = [];
  for (const clause of splitClauses) {
    const prev = clauses[clauses.length - 1];
    const prevTrigger = prev !== undefined && REMINDER_TRIGGER.test(normalizeReminderText(prev));
    const prevTime = prev !== undefined && hasClockTime(prev);
    const clauseTrigger = REMINDER_TRIGGER.test(normalizeReminderText(clause));
    const clauseTime = hasClockTime(clause);
    if (prev !== undefined && ((prevTrigger && !prevTime && clauseTime && !clauseTrigger) || (prevTime && !prevTrigger && clauseTrigger && !clauseTime))) {
      clauses[clauses.length - 1] = `${prev} ${clause}`;
    } else {
      clauses.push(clause);
    }
  }

  const results: AssistantReminderRequest[] = [];
  let dayOffset: number | null = null;
  let dayLabel = '';
  for (const clause of clauses) {
    const cNorm = normalizeReminderText(clause);
    if (/پس\s*فردا/.test(cNorm)) { dayOffset = 2; dayLabel = 'پس‌فردا'; }
    else if (/فردا/.test(cNorm)) { dayOffset = 1; dayLabel = 'فردا'; }
    else if (/امروز|امشب/.test(cNorm)) { dayOffset = 0; dayLabel = /امشب/.test(cNorm) ? 'امشب' : 'امروز'; }
    if (!REMINDER_TRIGGER.test(cNorm)) continue;

    const ascii = persianDigitsToAscii(clause);
    const timeMatch = ascii.match(new RegExp(`ساعت\\s*(\\d{1,2}|${HOUR_WORD_PATTERN})(?:\\s*[:٫.]\\s*(\\d{1,2}))?(?:\\s+و\\s+(نیم|ربع|(\\d{1,2})\\s*دقیقه))?`));
    if (!timeMatch) continue;
    let hour = /^\d+$/.test(timeMatch[1]) ? Number(timeMatch[1]) : PERSIAN_HOUR_WORDS[timeMatch[1]];
    let minute = timeMatch[2] ? Number(timeMatch[2]) : 0;
    if (timeMatch[3] === 'نیم') minute = 30;
    else if (timeMatch[3] === 'ربع') minute = 15;
    else if (timeMatch[4]) minute = Number(timeMatch[4]);
    if (/(عصر|شب|بعد از ظهر|بعدازظهر)/.test(cNorm) && hour < 12) hour += 12;
    if (hour > 23 || minute > 59) continue;

    const isWake = /بیدارم کن|صدام کن|صدا کن/.test(cNorm);
    let title = clause
      .replace(/^(لطفاً|لطفا|میشه|می‌شه)\s+/i, '')
      // «یادآور بذار برای ساعت…»: the «برای» belongs to the clock, not the title.
      .replace(/برای(?=\s+ساعت)/g, ' ')
      .replace(/(پس\s*فردا|فردا|امروز|امشب)/g, ' ')
      .replace(new RegExp(`ساعت\\s*(?:[\\d۰-۹]{1,2}|${HOUR_WORD_PATTERN})(?:\\s*[:٫.]\\s*[\\d۰-۹]{1,2})?(?:\\s+و\\s+(?:نیم|ربع|[\\d۰-۹]{1,2}\\s*دقیقه))?\\s*(?:صبح|عصر|شب|ظهر|بعد از ظهر)?`), ' ')
      .replace(REMINDER_TRIGGER_RAW, ' ')
      .replace(/^\s*(رفیقو|رفیق|همصدا)\s+/, '')
      .replace(/^\s*(که|برای|هم|برام|برای من|واسم|یه|یک)\s+/, '')
      .replace(/[؟?!.,،؛:]+\s*$/, '')
      .replace(/\s+/g, ' ')
      .trim();
    // Multi-reminder dictation splits before the next «ساعت», so the
    // connector that introduced it («…بخرم برای» / «…بیارمش و») lands at
    // the end of this title. Drop trailing connectors, repeatedly.
    title = title.replace(/(?:\s+(?:برای|و|که|هم|بعدش|بعد|سپس|برام|واسم))+$/, '').trim();
    if (isWake && title.length < 2) title = 'بیدار شدن';
    if (title.length < 2) continue;

    const offset = dayOffset ?? 0;
    const date = new Date();
    date.setDate(date.getDate() + offset);
    // A bare time already past today means tomorrow, never a dead reminder.
    if (offset === 0 && dayOffset === null && (hour < date.getHours() || (hour === date.getHours() && minute <= date.getMinutes()))) {
      date.setDate(date.getDate() + 1);
      dayLabel = 'فردا';
    }
    const dateKey = [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
    const time = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
    // «امشب ساعت ده و نیم», never the doubled «امشب … شب».
    const dayPart = dayLabel === 'امشب' ? '' : hour >= 18 ? ' شب' : hour >= 12 ? ' عصر' : '';
    const spokenTime = spokenClock(hour, minute) + dayPart;
    results.push({title, time, dateKey, spokenLabel: `${dayLabel || 'امروز'} ${spokenTime}`});
  }
  return results;
}


/**
 * Multi-step photo chain, like the reference video: «دوربین رو باز کن، عکس
 * بگیر، بعد ببرش اینستاگرام و استوری کن» or «عکس آخر رو سیاه‌سفید کن و
 * استوری کن». Only what Android officially allows without Accessibility:
 * the camera app opens and the user taps the shutter, edits are applied by
 * Refigho itself to its own last photo, and sharing goes through the
 * official SEND / Instagram ADD_TO_STORY intents — the final share tap
 * stays with the user inside the target app.
 */
import type {AssistantChainStep} from '../types/app.ts';
export type {AssistantChainStep};

const SHARE_TARGETS: {pattern: RegExp; query: string; displayName: string}[] = [
  {pattern: /اینستاگرام|اینستا|instagram/, query: 'اینستاگرام', displayName: 'اینستاگرام'},
  {pattern: /تلگرام|telegram/, query: 'تلگرام', displayName: 'تلگرام'},
  {pattern: /واتساپ|واتس اپ|whatsapp/, query: 'واتساپ', displayName: 'واتساپ'},
  {pattern: /روبیکا|rubika/, query: 'روبیکا', displayName: 'روبیکا'},
  {pattern: /ایتا|eitaa/, query: 'ایتا', displayName: 'ایتا'},
  {pattern: /بله|bale/, query: 'بله', displayName: 'بله'},
];

const EDIT_OPS: {pattern: RegExp; op: string; label: string}[] = [
  {pattern: /سیاه\s*(و\s*)?سفید/, op: 'grayscale', label: 'سیاه‌وسفیدش می‌کنم'},
  {pattern: /بچرخون|چرخش|چرخونش|روتیت/, op: 'rotate90', label: 'می‌چرخونمش'},
  {pattern: /مربع|برش\s*(بزن|کن)/, op: 'crop_square', label: 'مربعی برشش می‌زنم'},
  {pattern: /روشن\s*تر|نورشو زیاد|نور عکس رو زیاد/, op: 'brighten', label: 'روشن‌ترش می‌کنم'},
  {pattern: /تیره\s*تر|نورشو کم|نور عکس رو کم/, op: 'darken', label: 'تیره‌ترش می‌کنم'},
  {pattern: /آینه|اینه|برعکسش کن|قرینه/, op: 'flip', label: 'آینه‌ای‌ش می‌کنم'},
];

export function detectPhotoChainCommand(raw: string): AssistantChainStep[] | null {
  const text = normalizeAssistantText(raw)
    .replace(/^(لطفا|میشه|رفیقو|رفیق)\s+/, '')
    .trim();
  if (!text) return null;

  const hasPhotoWord = /عکس|دوربین|تصویر/.test(text);
  const takeMatch = text.match(/عکس\s*(بگیر|بنداز|ثبت کن)|دوربین\s*(رو|را)?\s*(باز کن|بیار)|شاتر\s*(رو|را)?\s*بزن/);
  const storyMatch = text.match(/استوری\s*(کن|کنش|بذار|بزار|بگذار|ش کن)?/);
  const wantsStory = Boolean(storyMatch) && /(استوری\s*(کن|کنش|بذار|بزار|بگذار)|ببر.*استوری|عکس.*استوری)/.test(text);
  const shareVerb = /(ببرش|ببر|بفرستش|بفرست|اشتراک\s*(بذار|بزار|گذاری)|شیر\s*کن|منتشر\s*کن|پست\s*(کن|بذار|بزار))/.test(text);
  const target = SHARE_TARGETS.find((t) => t.pattern.test(text));
  // «ببرم تو اینستا» means "take ME to Instagram" (open the app), not
  // "take the photo": sharing needs a photo word, a story, or the
  // object pronoun in «ببرش/بفرستش».
  const wantsShare = wantsStory || (shareVerb && hasPhotoWord) || (/(ببرش|بفرستش)/.test(text) && Boolean(target));
  const editHits = EDIT_OPS.filter((e) => e.pattern.test(text));
  const wantsEdit = editHits.length > 0 && (hasPhotoWord || wantsShare || /ادیت|ویرایش/.test(text));

  // A bare «عکس بگیر» / «دوربین رو باز کن» stays with the existing
  // take_photo branch; this detector only owns share/edit/chain intents.
  if (!wantsShare && !wantsEdit) return null;
  // Questions about a story/photo are conversation, not commands.
  if (/(چیه|چطور|چگونه|چرا|کی بود|کجاست)/.test(text) && !takeMatch) return null;

  const captionMatch = raw.match(/کپشن(?:ش)?\s*(?:بنویس\s*)?[:：]?\s*(.+?)(?=\s+(?:بعدش|بعد|سپس|و استوری|استوری کن|بفرست)|$)/);
  const caption = captionMatch?.[1]?.replace(/[«»"]/g, '').trim() || undefined;

  const steps: (AssistantChainStep & {at: number})[] = [];
  if (takeMatch) {
    steps.push({kind: 'take_photo', label: 'دوربین رو باز می‌کنم؛ دکمه عکس رو خودت بزن', at: takeMatch.index ?? 0});
  }
  if (wantsEdit) {
    const at = Math.min(...editHits.map((e) => text.search(e.pattern)).filter((i) => i >= 0));
    steps.push({
      kind: 'edit_photo',
      ops: editHits.map((e) => e.op),
      label: editHits.map((e) => e.label).join(' و '),
      at,
    });
  }
  if (wantsShare) {
    const mode = wantsStory ? 'story' : /پست\s*(کن|بذار|بزار)/.test(text) ? 'post' : 'share';
    const shareTarget = target ?? SHARE_TARGETS[0];
    steps.push({
      kind: 'share_photo',
      query: shareTarget.query,
      displayName: shareTarget.displayName,
      mode,
      caption,
      label: mode === 'story'
        ? `عکس رو می‌برم ${shareTarget.displayName} برای استوری؛ دکمه انتشارش رو خودت بزن`
        : `عکس رو می‌برم ${shareTarget.displayName}؛ ارسال نهایی با خودته`,
      at: storyMatch?.index ?? text.length,
    });
  }
  steps.sort((a, b) => a.at - b.at);
  return steps.map(({at: _at, ...step}) => step);
}

/**
 * Split one utterance holding several requests into its separate commands,
 * in spoken order: «ساعت چنده؟ امروز چندمه؟ یادت باشه که قهوه دوست دارم،
 * چراغ قوه رو روشن کن، صداشو زیاد کن» -> five commands. A boundary is only
 * accepted where the next clause clearly starts a new request (a known
 * command starter), so ordinary sentences, memory facts («قهوه و چای دوست
 * دارم»), SMS bodies and the photo chain stay in one piece. The caller
 * executes the clauses one by one and narrates each step, instead of the
 * first matching branch (memory, reminders...) swallowing the rest.
 */
const COMMAND_STARTER = new RegExp(
  '^(?:لطفاً|لطفا|رفیقو|رفیق)?\\s*(?:' +
    [
      'ساعت\\s+(?:چنده|چیه|چند\\s+است)',
      'امروز\\s+(?:چندمه|چه\\s+روزی|چنده)',
      'تاریخ\\s+امروز',
      // Timed reminder clause: «برای ساعت نه صبح یادآور بذار…» /
      // «ساعت ده یادآور بذار…» (یادآور within the next few words).
      '(?:برای\\s+)?ساعت\\s+\\S+(?:\\s+و\\s+(?:نیم|ربع))?(?:\\s+\\S+){0,2}?\\s+(?:یاد[اآ]ور|یادم\\s+بنداز)',
      'یاد[اآ]ور(?:ی)?\\s+(?:بذار|بزار|بگذار|کن)',
      'یادم\\s+بنداز',
      'یادت\\s+باشه',
      'به\\s+خاطر\\s+بسپار',
      'فراموش\\s+کن',
      'چی\\s+یادته',
      'آب[‌\\s]?و?هوا',
      'اب\\s+و\\s+هوا',
      'هواشناسی',
      'دمای\\s+هوا',
      'چراغ\\s*قوه',
      'فلش\\s+(?:رو|را)',
      'صدا(?:شو|\\s+رو|\\s+را)?\\s+(?:زیاد|کم)\\s+کن',
      'صدا\\s+را\\s+(?:زیاد|کم)',
      'بلندتر\\s+کن',
      'آروم[‌\\s]?تر\\s+کن',
      'نور\\s+صفحه',
      'روشنایی\\s+صفحه',
      'گوشی\\s+(?:رو|را)\\s+(?:سایلنت|بی[‌\\s]?صدا)',
      'سایلنت\\s+کن',
      'روی\\s+ویبره',
      'عکس\\s+(?:بگیر|بنداز)',
      'فیلم\\s+بگیر',
      'ضبط\\s+صدا',
      'صدا\\s+ضبط\\s+کن',
      'رادیو\\s+\\S+(?:\\s+\\S+)?\\s+(?:رو\\s+|را\\s+)?(?:باز\\s+کن|بذار|بزار|پخش\\s+کن)',
      'رادیو\\s+(?:بذار|بزار|پخش\\s+کن)',
      '(?:آهنگ|اهنگ|موزیک|موسیقی)(?:\\s+\\S+){0,3}?\\s+(?:بذار|بزار|پخش\\s+کن)',
      '(?:اینستاگرام|اینستا|تلگرام|واتساپ|روبیکا|ایتا|بله|سروش|آپارات|فیلیمو|نماوا|یوتیوب|دیوار|شیپور|اسنپ|تپسی|مایکت|کافه[‌\\s]?بازار|گالری|تنظیمات)\\s+(?:رو|را)\\s+(?:باز\\s+کن|اجرا\\s+کن)',
      '(?:چت|کانال|گروه|پیج|صفحه)\s+\S+(?:\s+\S+){0,4}?\s+(?:تو|توی|در)\s+(?:تلگرام|بله|ایتا|روبیکا|اینستاگرام|اینستا)',
      '(?:اینستاگرام|اینستا|تلگرام|بله|ایتا|روبیکا)\s+(?:چت|کانال|گروه|پیج|صفحه)\s+\S+',
      'سایت\s+\S+(?:\s+\S+)?\s+(?:رو\s+|را\s+)?(?:باز\s+کن|باز\s+بکن)',
      '(?:تو|توی|در)\s+گوگل\s+(?:سرچ|جستجو|جست‌وجو)',
      'گوگل\s+(?:کن|بکن)\s+\S+',
      'به\\s+\\S+(?:\\s+\\S+)?\\s+(?:زنگ\\s+بزن|تماس\\s+بگیر|پیامک\\s+بده)',
      'پیامک\\s+(?:بده|بفرست)',
      'تماس\\s+بگیر',
      'زنگ\\s+بزن',
      'تایمر\\s+\\S+',
      'آلارم\\s+(?:بذار|بزار|تنظیم)',
      'رفیقو\\s+(?:رو|را)\\s+آپدیت\\s+کن',
      'خودت\\s+رو\\s+آپدیت\\s+کن',
      'سلام(?:\\s+رفیقو|\\s+رفیق)?(?=$|[،,؟?])',
    ].join('|') +
    ')',
);

function startsNewCommand(clause: string): boolean {
  return COMMAND_STARTER.test(clause.trim());
}

/** A clause that already reads as a finished request, so a following
 * command starter is a new request even without punctuation between. */
const FINISHED_CLAUSE = /(?:کن|بذار|بزار|بگیر|بده|بزن|چنده|چندمه|چطوره|دارم|دوست\s+دارم|باز\s+کن|روشن\s+کن|خاموش\s+کن|زیاد\s+کن|کم\s+کن|است|هست|بخورم|بخرم|بیارمش|بدم|برم|باشه)\s*$/;

export function splitAssistantCommands(raw: string): string[] {
  const text = raw.trim().replace(/\s+/g, ' ');
  if (!text) return [];

  const clauses: string[] = [];
  let current = '';
  // Walk word by word; a new clause starts at a word where the remainder
  // begins a known command and what came before is a finished request or
  // ends with a separator (، ؟ ؛ بعد و ...).
  const words = text.split(' ');
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const remainder = words.slice(i).join(' ');
    const bareWord = word.replace(/^[،,؛;؟?.!]+|[،,؛;؟?.!]+$/g, '');
    const isConnector = /^(و|بعدش|بعد|سپس|همچنین)$/.test(bareWord);
    const afterConnector = words.slice(i + 1).join(' ');

    if (current.trim() && i > 0) {
      // Separator word («…، بعد چراغ قوه…» / «… و صداشو زیاد کن»):
      // drop the connector itself, start the next clause after it.
      if (isConnector && startsNewCommand(afterConnector) && !smsBodyGuard(current)) {
        clauses.push(cleanClause(current));
        current = '';
        continue;
      }
      const prevEndedWithSeparator = /[،,؛;؟?.!]$/.test(words[i - 1]);
      if (
        startsNewCommand(remainder) &&
        !smsBodyGuard(current) &&
        (prevEndedWithSeparator || FINISHED_CLAUSE.test(cleanClause(current))) &&
        // Inside a reminder title («یادآور بذار که چراغ قوه رو روشن کنم»)
        // a command-looking phrase is the reminder's subject, not a new
        // request — unless punctuation separated it.
        // …but a new timed-reminder clause («…نان بخرم برای ساعت ده
        // یادآور بزار…») is always a separate request.
        !(prevEndedWithSeparator === false && reminderGuard(current) && !/^(?:برای\s+)?ساعت\s+\S+(?:\s+و\s+(?:نیم|ربع))?(?:\s+\S+){0,2}?\s+(?:یاد[اآ]ور|یادم\s+بنداز)/.test(remainder))
      ) {
        clauses.push(cleanClause(current));
        current = '';
      }
    }
    current = current ? `${current} ${word}` : word;
  }
  if (current.trim()) clauses.push(cleanClause(current));
  return clauses.filter((c) => c.length > 0);
}

function cleanClause(clause: string): string {
  return clause
    .trim()
    .replace(/^[،,؛;؟?.!\s]+/, '')
    .replace(/[،,؛;؟?.!\s]+$/, '')
    .replace(/\s+(و|بعدش|بعد|سپس)$/, '')
    .trim();
}

/** «به محمد پیامک بده بگو سلام، چراغ قوه رو روشن کن»: everything after
 * «بگو» is the message body and must never be split off as a command. */
function smsBodyGuard(current: string): boolean {
  return /(پیامک|مسیج|اس\s*ام\s*اس)/.test(current) && /(بگو|بنویس|متنش)/.test(current);
}

function reminderGuard(current: string): boolean {
  return /(یاد[اآ]ور|یادم\s+بنداز|بیدارم\s+کن)/.test(current) && !/[،,؛;؟?]/.test(current.slice(current.search(/یاد[اآ]ور|یادم\s+بنداز|بیدارم\s+کن/)));
}
