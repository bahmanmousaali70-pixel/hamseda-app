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
  X,
} from 'lucide-react';

interface OnboardingGuideModalProps {
  open: boolean;
  initialMyName: string;
  initialPartnerName: string;
  initialMyName: string;
  initialPartnerName: string;
  onOpenStep: (step: number) => void | Promise<void>;
  onComplete: (names: {myName?: string; partnerName?: string}, openVoiceLibrary?: boolean) => void;
}

const GUIDE_STEPS = [
  {
    id: 1,
    title: 'تنظیم دستیار پیش‌فرض و مجوزهای لازم',
    description: 'رفیقو را با انتخاب خودتان به‌عنوان دستیار پیش‌فرض اندروید ثبت کنید. سپس فقط مجوزهای موردنیاز قابلیت‌هایی را که می‌خواهید فعال کنید، بررسی و تأیید کنید.',
    action: 'تنظیم دستیار و مجوزها',
    icon: ShieldCheck,
  },
  {
    id: 2,
    title: 'ورود مستقیم به تنظیمات دستیار',
    description: 'در صفحه دستیار دیجیتال گوشی، رفیقو را انتخاب کنید تا اندروید آن را به‌عنوان دستیار شما بشناسد.',
    action: 'باز کردن تنظیمات دستیار',
    icon: Smartphone,
  },
  {
    id: 3,
    title: 'تنظیمات محدودشده برنامه',
    description: 'اگر اندروید برای فعال‌سازی قابلیت‌های مجاز رفیقو محدودیتی نشان می‌دهد، از صفحه اطلاعات برنامه تنظیمات لازم را بررسی کنید.',
    action: 'باز کردن تنظیمات برنامه',
    icon: ShieldCheck,
  },
  {
    id: 4,
    title: 'مجوزهای دیگر شیائومی؛ پنجره بازشو و پس‌زمینه',
    description: 'در گوشی‌های شیائومی، مجوز نمایش پنجره‌های بازشو (Pop-up windows) و نمایش پنجره بازشو هنگام اجرای برنامه در پس‌زمینه را بررسی کنید. فقط گزینه‌های مرتبط با عملکرد موردنیاز رفیقو را فعال کنید.',
    action: 'باز کردن مجوزهای دیگر شیائومی',
    icon: Smartphone,
  },
  {
    id: 5,
    title: 'باتری بدون محدودیت و اجرای خودکار (Autostart)',
    description: 'برای جلوگیری از توقف ناخواسته سرویس پس‌زمینه، در صورت نیاز محدودیت باتری رفیقو را بردارید و اجرای خودکار را فعال کنید.',
    action: 'تنظیم باتری و Autostart',
    icon: BatteryCharging,
  },
  {
    id: 6,
    title: 'اعلان‌ها و اجرای پس‌زمینه رفیقو',
    description: 'اعلان‌های رفیقو را در تنظیمات اندروید مجاز کنید و در صفحه تنظیمات رفیقو، گزینه سرویس پس‌زمینه را مطابق نیازتان روشن کنید.',
    action: 'رفتن به تنظیمات اعلان و پس‌زمینه',
    icon: BellRing,
  },
] as const;

const PROGRESS_KEY = 'refigho_setup_guide_completed_v1';

export const OnboardingGuideModal: React.FC<OnboardingGuideModalProps> = ({
  open,
  onOpenStep,
  onComplete,
}) => {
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
    () => `انجام‌شده: ${completed.length} از ۶ · باقی‌مانده: ${remaining}`,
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
      className="fixed inset-0 z-[90] box-border flex min-h-[100dvh] min-w-0 items-center justify-center overflow-y-auto bg-black/70 backdrop-blur-sm p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="راهنمای تنظیمات رفیقو"
    >
      <div className="w-full min-w-0 max-w-full sm:max-w-2xl max-h-[calc(100dvh-1.5rem)] flex flex-col rounded-3xl luxury-card overflow-hidden shadow-2xl border border-emerald-500/30">
        <div className="px-5 py-4 flex items-center justify-between gap-3 border-b border-[var(--luxury-border)] bg-gradient-to-l from-emerald-900/15 via-emerald-500/10 to-transparent shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <img src="/refigho-icon.png" alt="لوگوی رفیقو" className="w-11 h-11 rounded-2xl object-cover shadow-sm shrink-0" />
            <div className="min-w-0">
              <div className="text-[11px] font-extrabold text-emerald-700 dark:text-emerald-300">راهنمای راه‌اندازی</div>
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">تنظیمات ضروری رفیقو</h2>
            </div>
          </div>
          <button type="button" onClick={() => onComplete({})} aria-label="بستن راهنما" className="min-w-[40px] min-h-[40px] rounded-xl border border-[var(--luxury-border)] text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto space-y-3">
          <p className="text-xs sm:text-sm leading-6 text-slate-600 dark:text-slate-300">
            این شش مرحله را به‌ترتیب بررسی کنید. هر دکمه شما را به بخش مربوط در تنظیمات گوشی یا برنامه می‌برد؛ پس از انجام هر مرحله، آن را ثبت کنید.
          </p>

          <div className="rounded-2xl border border-emerald-300/70 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/35 p-3">
            <div className="flex items-center justify-between gap-3 text-xs font-extrabold text-emerald-800 dark:text-emerald-200">
              <span>پیشرفت راه‌اندازی</span>
              <span>{completed.length} / ۶</span>
            </div>
            <div className="mt-2 h-2.5 rounded-full bg-emerald-200 dark:bg-emerald-900 overflow-hidden">
              <div className="h-full rounded-full bg-emerald-600 transition-all" style={{width: `${(completed.length / GUIDE_STEPS.length) * 100}%`}} />
            </div>
          </div>

          {GUIDE_STEPS.map((step) => {
            const Icon = step.icon;
            const isDone = completed.includes(step.id);
            return (
              <section key={step.id} className={`rounded-2xl border p-3.5 sm:p-4 space-y-3 ${isDone ? 'border-emerald-300 bg-emerald-50/60 dark:border-emerald-800 dark:bg-emerald-950/20' : 'border-[var(--luxury-border)] bg-[var(--luxury-subtle)]'}`}>
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-xl bg-emerald-700/10 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">{step.id}. {step.title}</h3>
                    <p className="mt-1 text-xs leading-6 text-slate-600 dark:text-slate-300">{step.description}</p>
                  </div>
                  {isDone ? <Check className="w-5 h-5 text-emerald-600 shrink-0" /> : <Circle className="w-5 h-5 text-slate-300 dark:text-slate-600 shrink-0" />}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => void onOpenStep(step.id)} className="flex-1 min-h-[42px] px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer">
                    {step.action}<ChevronLeft className="w-4 h-4" />
                  </button>
                  <button type="button" onClick={() => toggleCompleted(step.id)} className={`min-h-[42px] px-3 rounded-xl border text-xs font-bold cursor-pointer ${isDone ? 'border-emerald-500 text-emerald-800 dark:text-emerald-200 bg-white/70 dark:bg-emerald-950/40' : 'border-[var(--luxury-border)] text-slate-700 dark:text-slate-200'}`}>
                    {isDone ? 'لغو ثبت' : 'ثبت انجام شد'}
                  </button>
                </div>
              </section>
            );
          })}
        </div>

        <div className="px-5 py-4 border-t border-[var(--luxury-border)] bg-[var(--luxury-subtle)] flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
          <button type="button" onClick={() => onComplete({})} className="flex-1 min-h-[44px] rounded-xl bg-emerald-700 hover:bg-emerald-800 px-4 py-3 text-center text-white text-xs sm:text-sm font-extrabold cursor-pointer" aria-live="polite">
            ذخیره پیشرفت و بستن · {progressLabel}
          </button>
          <button type="button" onClick={() => onComplete({})} className="min-h-[44px] px-5 rounded-xl border border-[var(--luxury-border)] text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer">
            بستن
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
