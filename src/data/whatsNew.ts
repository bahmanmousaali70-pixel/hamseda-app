// «چه چیزهایی تازه شده» — متن تغییرات هر نسخه به فارسی ساده.
//
// برای آپدیت بعدی فقط یک ورودی تازه بالای همین فهرست اضافه کن؛
// پاپ‌آپ خودش اولین ورود بعد از نصب آن نسخه را نشان می‌دهد و
// تا وقتی ورودی تازه‌ای نیاید دوباره باز نمی‌شود.
export interface WhatsNewEntry {
  /** شناسه یکتای این آپدیت؛ با عوض شدنش پاپ‌آپ دوباره می‌آید. */
  id: string;
  title: string;
  items: string[];
}

export const WHATS_NEW_ENTRIES: WhatsNewEntry[] = [
  {
    id: '2026-12-20-radio-music-ads',
    title: 'رفیقو تازه‌تر شد',
    items: [
      'رادیو و موزیک حالا از سرور داخلی رفیقو پخش می‌شوند؛ بدون VPN هم می‌خوانند.',
      'وقتی رادیو یا موزیک پخش می‌شود، پلیرش در نوار اعلان و روی صفحه قفل گوشی هم می‌آید.',
      'پخش‌کننده شناور مرتب و جمع‌وجور شد.',
      'مدیریت تبلیغات بهتر شد: آمار کلی، جستجو، وضعیت هر تبلیغ و روزهای باقی‌مانده‌اش را یک‌جا می‌بینی.',
      'از این به بعد بعد از هر آپدیت، همین‌جا به فارسی می‌گوییم چه چیزهایی تازه شده.',
    ],
  },
];

export const LATEST_WHATS_NEW: WhatsNewEntry = WHATS_NEW_ENTRIES[0];

export const WHATS_NEW_SEEN_KEY = 'refigho_whats_new_seen_v1';

/**
 * پاپ‌آپ فقط وقتی می‌آید که کاربر قبلاً برنامه را راه انداخته باشد
 * (نصب تازه با راهنمای شروع روبه‌روست، نه این پاپ‌آپ) و این آپدیت
 * را هنوز ندیده باشد.
 */
export function shouldShowWhatsNew(seenId: string | null, onboardingSeen: boolean): boolean {
  return onboardingSeen && seenId !== LATEST_WHATS_NEW.id;
}
