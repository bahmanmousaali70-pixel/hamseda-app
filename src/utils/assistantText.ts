import {normalizeAssistantText} from './deviceIdentity.ts';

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

/** True when a heard transcript is just the assistant's own voice echoed back. */
export function isEchoOfAssistant(heard: string, recentAssistantTexts: string[]): boolean {
  const h = normalizeAssistantText(heard).replace(/[^\u0600-\u06FFa-z0-9 ]/gi, ' ').replace(/\s+/g, ' ').trim();
  if (h.length < 8) return false;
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

