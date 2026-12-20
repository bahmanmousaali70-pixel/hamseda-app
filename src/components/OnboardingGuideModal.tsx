import {assetUrl} from '../services/deviceId';
import React, {useEffect, useMemo, useState} from 'react';
import {createPortal} from 'react-dom';
import {
  BellRing,
  BatteryCharging,
  Check,
  ChevronLeft,
  Circle,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Download,
  Volume2,
  VolumeX,
  Square,
  X,
} from 'lucide-react';

interface OnboardingGuideModalProps {
  open: boolean;
  initialMyName: string;
  initialPartnerName: string;
  onOpenStep: (step: number) => void | Promise<void>;
  onSpeakText: (text: string, title: string, replace?: boolean) => Promise<void>;
  onStopSpeaking: () => void;
  onComplete: (names: {myName?: string; partnerName?: string}, openVoiceLibrary?: boolean) => void;
}

const GUIDE_STEPS = [
  {
    id: 1,
    title: 'دستیار پیش‌فرض گوشی (اختیاری)',
    description: 'اگر می‌خواهی رفیقو تماس و پیامک را با صدا اعلام کند، آن را دستیار پیش‌فرض گوشی کن. بدون این مرحله هم بقیه برنامه کامل کار می‌کند.',
    spoken: 'گام اول، دستیار پیش‌فرض گوشی. اگر من را دستیار پیش‌فرض کنی، می‌توانم تماس و پیامک را با صدا برایت اعلام کنم. این مرحله اختیاری است و بدون آن هم بقیه برنامه کامل کار می‌کند.',
    action: 'انتخاب دستیار پیش‌فرض',
    icon: Smartphone,
  },
  {
    id: 2,
    title: 'مجوزهای قابلیت‌هایی که می‌خواهی',
    description: 'اندروید برای هر قابلیت جداگانه اجازه می‌خواهد. فقط همان‌هایی را تأیید کن که استفاده می‌کنی؛ رد کردن هرکدام مشکلی برای بقیه برنامه ایجاد نمی‌کند.',
    spoken: 'گام دوم، مجوزها. اندروید برای هر قابلیت جداگانه اجازه می‌خواهد؛ مثلاً میکروفون برای شنیدن صدایت و مخاطبین برای پیدا کردن شماره‌ها. فقط همان‌هایی را تأیید کن که می‌خواهی استفاده کنی.',
    action: 'درخواست مجوزهای اصلی',
    icon: ShieldCheck,
  },
  {
    id: 3,
    title: 'اگر اندروید محدودیت گذاشت',
    description: 'بعضی گوشی‌ها اول کار محدودیت می‌گذارند. اگر پیامی دیدی، از این دکمه به تنظیمات برنامه برو و محدودیت را بردار.',
    spoken: 'گام سوم، محدودیت اندروید. بعضی گوشی‌ها اول کار برای برنامه‌های تازه محدودیت می‌گذارند. اگر چنین پیامی دیدی، از این دکمه به تنظیمات برنامه برو و محدودیت را بردار تا قابلیت‌ها درست کار کنند.',
    action: 'باز کردن تنظیمات برنامه',
    icon: ShieldCheck,
  },
  {
    id: 4,
    title: 'گوشی شیائومی داری؟',
    description: 'برای پنجره یادآور و آلارم، نمایش پنجره بازشو را فعال کن. گوشی‌ات شیائومی نیست؟ این مرحله را رد کن.',
    spoken: 'گام چهارم، گوشی شیائومی. شیائومی برای پنجره یادآور و آلارم اجازه جداگانه می‌خواهد. اگر گوشی‌ات شیائومی نیست، این گام را رد کن.',
    action: 'باز کردن مجوزهای شیائومی',
    icon: Smartphone,
  },
  {
    id: 5,
    title: 'باتری و اجرای خودکار',
    description: 'اگر یادآورها دیر می‌رسند، محدودیت باتری رفیقو را بردار و اجرای خودکار را روشن کن.',
    spoken: 'گام پنجم، باتری و اجرای خودکار. اگر گوشی محدودیت باتری بگذارد، یادآورها دیر می‌رسند یا اصلاً نمی‌رسند. با برداشتن این محدودیت، یادآورها سر وقت اعلام می‌شوند.',
    action: 'تنظیم باتری و Autostart',
    icon: BatteryCharging,
  },
  {
    id: 7,
    title: 'دانلود کتابخانه صوتی آفلاین',
    description: 'برای اینکه رفیقو بدون اینترنت هم با صدای طبیعی حرف بزند، مدل صدای آفلاین را یک بار دانلود کن. پیشنهاد ویژه ما موتور چهارم Pocket TTS فارسی است که دو مدل دانلود دارد: مدل سبک q4 حدود ۱۶۹ مگابایت و مدل دقیق ۱۶ بیتی با کیفیت بالاتر. بقیه صداهای آفلاین هم در کتابخانه صوتی هستند: Mana حدود ۶۳٫۵ مگابایت، Amir حدود ۶۰٫۶ مگابایت و AvaCore که همراه برنامه نصب است و دانلود نمی‌خواهد. نگین صدای آنلاین گرم و صمیمی است و دانلود نمی‌خواهد؛ برای حرف زدن بدون اینترنت، یکی از مدل‌های آفلاین بالا را دانلود کن.',
    spoken: 'گام ششم، کتابخانه صوتی آفلاین. اگر مدل صدا را یک بار دانلود کنی، بدون اینترنت هم با صدای طبیعی حرف می‌زنم. پیشنهاد من موتور چهارم فارسی است؛ اگر حجمش زیاد است، این گام را فعلاً رد کن و بعداً انجام بده.',
    action: 'دانلود از کتابخانه صوتی',
    icon: Download,
    featured: true,
  },
  {
    id: 6,
    title: 'اعلان‌ها',
    description: 'برای یادآور و خبرهای برنامه، اعلان رفیقو را مجاز کن. هر وقت هم خواستی، از تنظیمات برنامه اعلان‌های رفیقو را خاموش یا دوباره روشن کن؛ خاموش باشد هیچ اعلانی از رفیقو نمی‌بینی.',
    spoken: 'گام آخر، اعلان‌ها. با اجازه اعلان، یادآور و خبرهای برنامه را می‌بینی. هر وقت خواستی از تنظیمات برنامه اعلان‌های رفیقو را خاموش یا روشن کن.',
    action: 'روشن و خاموش کردن اعلان‌ها',
    icon: BellRing,
  },
] as const;

const PROGRESS_KEY = 'refigho_setup_guide_completed_v2';

const SPEAKER_KEY = 'refigho_setup_speaker_v1';
const INTRO_SPOKEN =
  'سلام، من رفیقو هستم. در این چند گام کوتاه، هر تنظیم را برایت توضیح می‌دهم تا بدانی برای چیست و چرا لازم است. هیچ‌کدام اجباری نیست؛ هر گام را خواستی انجام بده و بقیه را رد کن. برای شنیدن توضیح هر گام، دکمه توضیح صوتی همان گام را بزن.';

export const OnboardingGuideModal: React.FC<OnboardingGuideModalProps> = ({
  open,
  onOpenStep,
  onComplete,
  onSpeakText,
  onStopSpeaking,
}) => {
  const [speakerEnabled, setSpeakerEnabled] = useState<boolean>(() => {
    try { return localStorage.getItem(SPEAKER_KEY) !== '0'; } catch { return true; }
  });
  const [speakingId, setSpeakingId] = useState<number | 'intro' | null>(null);
  const openRef = React.useRef(open);
  const wasOpenRef = React.useRef(false);

  const stopSpeaking = React.useCallback(() => {
    setSpeakingId(null);
    onStopSpeaking();
  }, [onStopSpeaking]);

  // سخنگوی راهنما هرگز خودکار حرف نمی‌زند: فقط وقتی راهنما باز است و کاربر
  // خودش دکمه توضیح صوتی را می‌زند. replace همیشه روشن است تا توضیحی در صف
  // نماند و بعد از بستن راهنما بیرون از آن پخش نشود.
  const speak = React.useCallback(async (id: number | 'intro', text: string, title: string) => {
    if (!openRef.current || !speakerEnabled) return;
    setSpeakingId(id);
    try { await onSpeakText(text, title, true); } finally {
      setSpeakingId((cur) => (cur === id ? null : cur));
    }
  }, [onSpeakText, speakerEnabled]);

  useEffect(() => {
    openRef.current = open;
    if (open) {
      wasOpenRef.current = true;
      return;
    }
    if (wasOpenRef.current) {
      wasOpenRef.current = false;
      stopSpeaking();
    }
  }, [open, stopSpeaking]);

  useEffect(() => () => {
    if (wasOpenRef.current) onStopSpeaking();
  }, [onStopSpeaking]);

  const toggleSpeaker = () => {
    setSpeakerEnabled((cur) => {
      const next = !cur;
      try { localStorage.setItem(SPEAKER_KEY, next ? '1' : '0'); } catch { /* ignore */ }
      if (!next) stopSpeaking();
      return next;
    });
  };

  const finish = (names: {myName?: string; partnerName?: string}, openVoiceLibrary?: boolean) => {
    stopSpeaking();
    onComplete(names, openVoiceLibrary);
  };
  const [completed, setCompleted] = useState<number[]>(() => {
    try {
      const value = JSON.parse(localStorage.getItem(PROGRESS_KEY) || '[]');
      return Array.isArray(value) ? value.filter((id) => GUIDE_STEPS.some((step) => step.id === id)) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(PROGRESS_KEY, JSON.stringify(completed));
    } catch {
      // Keep the guide usable if local storage is unavailable.
    }
  }, [completed]);

  const remaining = GUIDE_STEPS.length - completed.length;
  const progressLabel = useMemo(
    () => `انجام‌شده: ${completed.length} از ${GUIDE_STEPS.length} · باقی‌مانده: ${remaining}`,
    [completed.length, remaining]
  );

  if (!open) return null;

  const toggleCompleted = (id: number) => {
    setCompleted((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id]
    );
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[90] box-border flex min-h-[100dvh] min-w-0 items-center justify-center overflow-y-auto overscroll-contain bg-black/70 backdrop-blur-sm p-2 min-[380px]:p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="راهنمای تنظیمات رفیقو"
    >
      <div className="flex max-h-[calc(100dvh-1rem)] w-full min-w-0 max-w-[calc(100vw-1rem)] flex-col overflow-hidden rounded-2xl border border-emerald-500/30 luxury-card shadow-2xl min-[380px]:rounded-3xl sm:max-w-2xl sm:max-h-[calc(100dvh-2rem)]">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b px-3 py-3 min-[380px]:gap-3 sm:px-5 sm:py-4 border-[var(--luxury-border)] bg-gradient-to-l from-emerald-900/15 via-emerald-500/10 to-transparent shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <img src={assetUrl('refigho-icon.png')} alt="لوگوی رفیقو" className="h-9 w-9 shrink-0 rounded-xl object-cover shadow-sm min-[380px]:h-10 min-[380px]:w-10 sm:h-11 sm:w-11" />
            <div className="min-w-0">
              <div className="text-[11px] font-extrabold text-emerald-700 dark:text-emerald-300">خوش آمدی به رفیقو</div>
              <h2 className="break-words text-sm font-extrabold text-slate-900 dark:text-white min-[380px]:text-base sm:text-lg">شروع آسان، بدون اجبار</h2>
            </div>
          </div>
          <button type="button" onClick={() => finish({})} aria-label="بستن راهنما" className="min-h-10 min-w-10 shrink-0 rounded-xl border border-[var(--luxury-border)] text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="min-h-0 space-y-3 overflow-y-auto overscroll-contain p-3 min-[380px]:p-4 sm:p-5">
          <p className="text-xs sm:text-sm leading-6 text-slate-600 dark:text-slate-300">
            رفیقو بدون هیچ مجوزی هم کار می‌کند: برنامه‌ریزی امروز، رسانه و گفت‌وگو همین حالا در دسترس‌اند. مراحل زیر فقط برای قابلیت‌های اضافه‌اند؛ هرکدام را خواستی فعال کن، بقیه را رد کن و بعداً از تنظیمات برگرد. هیچ مجوزی اجباری نیست و هر وقت خواستی از تنظیمات گوشی پسش می‌گیری.
          </p>

          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="سخنگوی راهنمای راه‌اندازی">
            <button type="button" onClick={toggleSpeaker} aria-pressed={speakerEnabled} className="min-h-[42px] px-3 rounded-xl border border-[var(--luxury-border)] text-xs font-bold flex items-center gap-1.5 cursor-pointer">
              {speakerEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              سخنگوی راهنما: {speakerEnabled ? 'روشن' : 'خاموش'}
            </button>
            <button type="button" disabled={!speakerEnabled} onClick={() => void speak('intro', INTRO_SPOKEN, 'معرفی راهنمای راه‌اندازی رفیقو')} className="min-h-[42px] px-3 rounded-xl border border-[var(--luxury-border)] text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50">
              <Volume2 className="w-4 h-4" />
              {speakingId === 'intro' ? 'در حال توضیح…' : 'توضیح صوتی شروع'}
            </button>
            <button type="button" onClick={stopSpeaking} className="min-h-[42px] px-3 rounded-xl border border-[var(--luxury-border)] text-xs font-bold flex items-center gap-1.5 cursor-pointer">
              <Square className="w-4 h-4" />
              قطع صدا
            </button>
          </div>

          <div className="rounded-2xl border border-emerald-300/70 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/35 p-3">
            <div className="flex items-center justify-between gap-3 text-xs font-extrabold text-emerald-800 dark:text-emerald-200">
              <span>پیشرفت راه‌اندازی</span>
              <span>{completed.length} / {GUIDE_STEPS.length}</span>
            </div>
            <div className="mt-2 h-2.5 rounded-full bg-emerald-200 dark:bg-emerald-900 overflow-hidden">
              <div className="h-full rounded-full bg-emerald-600 transition-all" style={{width: `${(completed.length / GUIDE_STEPS.length) * 100}%`}} />
            </div>
          </div>

          {GUIDE_STEPS.map((step, stepIndex) => {
            const Icon = step.icon;
            const isDone = completed.includes(step.id);
            return (
              <section key={step.id} className={`min-w-0 rounded-2xl border p-3 min-[380px]:p-3.5 sm:p-4 space-y-3 ${isDone ? 'border-emerald-300 bg-emerald-50/60 dark:border-emerald-800 dark:bg-emerald-950/20' : ('featured' in step && step.featured ? 'border-amber-400/70 bg-gradient-to-b from-amber-500/15 to-transparent shadow-[0_0_24px_rgba(245,158,11,0.18)]' : 'border-[var(--luxury-border)] bg-[var(--luxury-subtle)]')}`}>
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-xl bg-emerald-700/10 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="break-words text-sm font-extrabold text-slate-900 dark:text-white">{stepIndex + 1}. {step.title}</h3>
                    {'featured' in step && step.featured && (
                      <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-amber-400 px-2 py-0.5 text-[11px] font-extrabold text-amber-950">
                        <Sparkles className="w-3 h-3" /> پیشنهاد ویژه
                      </span>
                    )}
                    <p className="mt-1 break-words text-xs leading-6 text-slate-600 dark:text-slate-300">{step.description}</p>
                  </div>
                  {isDone ? <Check className="w-5 h-5 text-emerald-600 shrink-0" /> : <Circle className="w-5 h-5 text-slate-300 dark:text-slate-600 shrink-0" />}
                </div>
                <div className="grid min-w-0 grid-cols-2 gap-2">
                  <button type="button" disabled={!speakerEnabled} onClick={() => void speak(step.id, step.spoken, `توضیح صوتی: ${step.title}`)} aria-label={`توضیح صوتی ${step.title}`} className="min-h-[42px] w-full min-w-0 whitespace-normal break-words px-3 rounded-xl border border-[var(--luxury-border)] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50">
                    <Volume2 className="w-4 h-4" />
                    {speakingId === step.id ? 'در حال توضیح…' : 'توضیح صوتی'}
                  </button>
                  <button type="button" onClick={() => { stopSpeaking(); void onOpenStep(step.id); }} className="order-first col-span-2 min-h-[42px] w-full min-w-0 whitespace-normal break-words px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer">
                    {step.action}<ChevronLeft className="w-4 h-4" />
                  </button>
                  <button type="button" onClick={() => toggleCompleted(step.id)} className={`min-h-[42px] w-full min-w-0 whitespace-normal break-words px-3 rounded-xl border text-xs font-bold cursor-pointer ${isDone ? 'border-emerald-500 text-emerald-800 dark:text-emerald-200 bg-white/70 dark:bg-emerald-950/40' : 'border-[var(--luxury-border)] text-slate-700 dark:text-slate-200'}`}>
                    {isDone ? 'لغو ثبت' : 'ثبت انجام شد'}
                  </button>
                </div>
              </section>
            );
          })}
        </div>

        <div className="shrink-0 border-t px-3 py-3 min-[380px]:px-4 sm:px-5 sm:py-4 border-[var(--luxury-border)] bg-[var(--luxury-subtle)] flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
          <button type="button" onClick={() => finish({})} className="flex-1 min-h-[44px] rounded-xl bg-emerald-700 hover:bg-emerald-800 px-4 py-3 text-center text-white text-xs sm:text-sm font-extrabold cursor-pointer" aria-live="polite">
            شروع استفاده از رفیقو
          </button>
          <button type="button" onClick={() => finish({})} className="min-h-[44px] w-full sm:w-auto shrink-0 px-4 sm:px-5 rounded-xl border border-[var(--luxury-border)] text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer">
            فعلاً رد کن
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
