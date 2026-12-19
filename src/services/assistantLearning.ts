// Same normalization rules as utils/deviceIdentity.normalizeAssistantText,
// kept local so this module stays dependency-free and unit-testable.
export function normalizeLearnedText(raw: string): string {
  return raw
    .trim()
    .replace(/[يىئ]/g, 'ی')
    .replace(/[ك]/g, 'ک')
    .replace(/[أإآ]/g, 'ا')
    .replace(/[ةۀ]/g, 'ه')
    .replace(/[ؤ]/g, 'و')
    .replace(/[\u064b-\u0652\u0640]/g, '')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[؟?!.,،؛:«»"'()\[\]{}<>|/\\_-]+/g, ' ')
    .replace(/[\u200c\u200d\s]+/g, ' ')
    .trim()
    .toLowerCase();
}
const normalizeAssistantText = normalizeLearnedText;

/**
 * Hidden on-device learning of each user's own way of speaking.
 *
 * Every command Refigho successfully understands is stored locally (never
 * sent to a server) together with generated similar phrasings — colloquial
 * and dialect variants of the same request. The next time the user says
 * the same thing in their own words, even a phrasing the deterministic
 * parser does not know, the learned entry maps it back to the canonical
 * command and it executes immediately, offline and free.
 *
 * Safety: call/SMS phrases are learned only as command text, so the
 * existing explicit confirmation in the UI still applies. Download and
 * open-URL actions are never learned. If the numbers in a new phrase
 * differ from the learned one (a different time, amount or date), the
 * entry is not reused — a stale slot must never execute.
 */

const KEY = 'refigho_learned_expressions_v1';
const MAX_ENTRIES = 120;
const MAX_VARIANTS = 12;

export interface LearnedExpression {
  /** Normalized phrase the user actually said. */
  phrase: string;
  /** Command text the deterministic parser understands. */
  canonical: string;
  action: string;
  /** Generated similar phrasings (normalized). */
  variants: string[];
  count: number;
  at: number;
}

/** Actions that must never be replayed from learning. */
const NEVER_LEARN = new Set(['answer', 'web_search', 'download_url', 'open_url', 'ask_sms_body']);

/**
 * Similar-dialogue generator: for each request, several equivalent
 * phrasings a Persian speaker might use — formal, colloquial and common
 * dialect forms — so one success teaches the whole family.
 */
const SYNONYM_SWAPS: [RegExp, string[]][] = [
  [/بذار/g, ['بزار', 'بگذار', 'بنه']],
  [/باز کن/g, ['بازش کن', 'واز کن', 'وا کن']],
  [/روشن کن/g, ['روشنش کن']],
  [/خاموش کن/g, ['خاموشش کن']],
  [/زنگ بزن/g, ['تماس بگیر', 'بزنگ', 'تلفن بزن']],
  [/پیامک بده/g, ['پیام بده', 'اس ام اس بده']],
  [/یاداور بذار/g, ['یادم بنداز', 'یاداوری بذار']],
  [/یادم بنداز/g, ['یاداور بذار', 'یادم بیار']],
  [/ساعت چنده/g, ['ساعت چند است', 'ساعت چنده الان']],
  [/رادیو بذار/g, ['رادیو رو بذار', 'رادیو پخش کن']],
  [/اهنگ بذار/g, ['موزیک بذار', 'اهنگ پخش کن']],
  [/صدا را زیاد کن/g, ['صداشو زیاد کن', 'صدا رو ببر بالا', 'بلندترش کن']],
  [/صدا را کم کن/g, ['صداشو کم کن', 'صدا رو بیار پایین', 'ارومترش کن']],
  [/عکس بگیر/g, ['یه عکس بگیر', 'عکس بنداز']],
  [/قطع کن/g, ['قطعش کن', 'ببندش']],
];

const FILLER = /^(?:لطفا|لطفاً|برام|یه|یک|رفیقو|میشه|میشود)\s+/;

export function generateSimilarPhrasings(raw: string): string[] {
  const base = normalizeAssistantText(raw);
  if (!base) return [];
  const out = new Set<string>([base]);
  const withoutFiller = base.replace(FILLER, '').trim();
  if (withoutFiller && withoutFiller !== base) out.add(withoutFiller);
  for (const seed of [...out]) {
    for (const [pattern, replacements] of SYNONYM_SWAPS) {
      if (!pattern.test(seed)) continue;
      pattern.lastIndex = 0;
      for (const replacement of replacements) {
        out.add(seed.replace(pattern, replacement));
        if (out.size >= MAX_VARIANTS) break;
      }
      pattern.lastIndex = 0;
      if (out.size >= MAX_VARIANTS) break;
    }
    if (out.size >= MAX_VARIANTS) break;
  }
  return [...out].slice(0, MAX_VARIANTS);
}

export function loadLearnedExpressions(): LearnedExpression[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((v) => v && typeof v.phrase === 'string' && typeof v.canonical === 'string')
      .slice(-MAX_ENTRIES);
  } catch {
    return [];
  }
}

function saveLearnedExpressions(entries: LearnedExpression[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(entries.slice(-MAX_ENTRIES)));
  } catch {
    /* storage full/unavailable: learning is best-effort */
  }
}

/**
 * Remember that `phrase` (the user's own words) means `canonical`
 * (a command the parser understands). Returns false for actions that
 * must never be replayed.
 */
export function learnExpression(phrase: string, canonical: string, action: string): boolean {
  if (NEVER_LEARN.has(action)) return false;
  const cleanPhrase = normalizeAssistantText(phrase);
  const cleanCanonical = canonical.trim().replace(/\s+/g, ' ').slice(0, 240);
  if (cleanPhrase.length < 3 || !cleanCanonical) return false;
  const entries = loadLearnedExpressions();
  const existing = entries.find((e) => e.phrase === cleanPhrase);
  if (existing) {
    existing.canonical = cleanCanonical;
    existing.action = action;
    existing.count += 1;
    existing.at = Date.now();
    existing.variants = [...new Set([...existing.variants, ...generateSimilarPhrasings(cleanPhrase)])].slice(0, MAX_VARIANTS);
  } else {
    entries.push({
      phrase: cleanPhrase,
      canonical: cleanCanonical,
      action,
      variants: generateSimilarPhrasings(cleanPhrase),
      count: 1,
      at: Date.now(),
    });
  }
  // Keep the most-used, most-recent entries when over capacity.
  entries.sort((a, b) => a.count - b.count || a.at - b.at);
  saveLearnedExpressions(entries);
  return true;
}

const NUMBER_WORDS = new Set([
  'یک', 'دو', 'سه', 'چهار', 'پنج', 'شش', 'هفت', 'هشت', 'نه', 'ده',
  'یازده', 'دوازده', 'سیزده', 'چهارده', 'پانزده', 'شانزده', 'هفده', 'هجده', 'نوزده', 'بیست',
  'سی', 'چهل', 'پنجاه', 'شصت', 'هفتاد', 'هشتاد', 'نود', 'صد', 'نیم', 'ربع',
]);

function slotSignature(normalized: string): string {
  return normalized
    .split(' ')
    .filter((token) => /\d/.test(token) || NUMBER_WORDS.has(token))
    .join(' ');
}

function levenshtein(a: string, b: string): number {
  const rows = a.length + 1;
  const cols = b.length + 1;
  const dist = Array.from({length: rows}, (_, i) => [i, ...Array(cols - 1).fill(0)]);
  for (let j = 0; j < cols; j++) dist[0][j] = j;
  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      dist[i][j] = Math.min(
        dist[i - 1][j] + 1,
        dist[i][j - 1] + 1,
        dist[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
  }
  return dist[a.length][b.length];
}

export function expressionSimilarity(a: string, b: string): number {
  const left = normalizeAssistantText(a);
  const right = normalizeAssistantText(b);
  if (!left || !right) return 0;
  if (left === right) return 1;
  const leftTokens = new Set(left.split(' '));
  const rightTokens = new Set(right.split(' '));
  const shared = [...leftTokens].filter((t) => rightTokens.has(t)).length;
  const jaccard = shared / new Set([...leftTokens, ...rightTokens]).size;
  const editRatio = 1 - levenshtein(left, right) / Math.max(left.length, right.length);
  return Math.max(jaccard, editRatio);
}

/**
 * Find a learned entry for a phrase the parser did not understand.
 * Exact/variant matches always win; fuzzy matches need high similarity
 * and a clear margin over the runner-up, and identical number slots.
 */
export function findLearnedExpression(raw: string): LearnedExpression | null {
  const phrase = normalizeAssistantText(raw);
  if (phrase.length < 3) return null;
  const entries = loadLearnedExpressions();
  if (!entries.length) return null;
  const slots = slotSignature(phrase);

  for (const entry of entries) {
    if (entry.phrase === phrase || entry.variants.includes(phrase)) {
      if (slotSignature(entry.phrase) === slots) return entry;
    }
  }

  if (phrase.split(' ').length < 2) return null;
  const scored = entries
    .filter((entry) => slotSignature(entry.phrase) === slots)
    .map((entry) => ({
      entry,
      score: Math.max(
        expressionSimilarity(phrase, entry.phrase),
        ...entry.variants.map((v) => expressionSimilarity(phrase, v)),
      ),
    }))
    .sort((a, b) => b.score - a.score);
  if (!scored.length || scored[0].score < 0.82) return null;
  if (scored[1] && scored[0].score - scored[1].score < 0.08) return null;
  return scored[0].entry;
}

/** Forget learned expressions: all, or those matching a query. */
export function forgetLearnedExpressions(query = ''): number {
  const entries = loadLearnedExpressions();
  const q = normalizeAssistantText(query);
  const kept = q
    ? entries.filter((e) => !e.phrase.includes(q) && !normalizeAssistantText(e.canonical).includes(q))
    : [];
  saveLearnedExpressions(kept);
  return entries.length - kept.length;
}
