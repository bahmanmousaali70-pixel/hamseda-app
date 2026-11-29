import React, {useCallback, useEffect, useState} from 'react';
import {Check, RefreshCw, ShieldCheck, Sparkles, X} from 'lucide-react';
import {
  getNativeCapabilities,
  openAppInfoSettings,
  openAssistantSettingsNative,
  openBatteryAndAutostartSettingsNative,
  openXiaomiOtherPermissions,
  requestNativePermissionsAndMiuiSetup,
  type NativeCapabilities,
} from '../services/nativeAndroidBridge';

interface ActivationGuideModalProps {
  open: boolean;
  onClose: () => void;
  backgroundKeepAlive: boolean;
  onToggleKeepAlive: (enabled: boolean) => void | Promise<void>;
  onRequestNativePermissions: () => Promise<void>;
}

type StepId = 'permissions' | 'assistant' | 'appInfo' | 'xiaomi' | 'battery' | 'keepAlive';

const steps: {id: StepId; title: string; description: string}[] = [
  {id: 'permissions', title: 'تنظیم دستیار پیش‌فرض و مجوزها', description: 'مجوزهای اصلی موردنیاز رفیقو و انتخاب دستیار پیش‌فرض را از مسیر تنظیمات اندروید انجام بده.'},
  {id: 'assistant', title: 'رفتن مستقیم به تنظیمات دستیار', description: 'در صورت نیاز، رفیقو را در تنظیمات دستیار گوشی انتخاب کن.'},
  {id: 'appInfo', title: 'تنظیمات محدودشده برنامه', description: 'صفحه اطلاعات برنامه را باز کن و محدودیت‌هایی را که مانع اجرای قابلیت‌های اصلی می‌شوند بررسی کن.'},
  {id: 'xiaomi', title: 'مجوزهای دیگر شیائومی', description: 'در گوشی‌های شیائومی، مجوزهای لازم برای پنجره‌ها و اجرای پس‌زمینه را بررسی کن.'},
  {id: 'battery', title: 'باتری بدون محدودیت و Autostart', description: 'برای جلوگیری از متوقف شدن سرویس‌های مجاز رفیقو، محدودیت باتری را بردار و شروع خودکار را فعال کن.'},
  {id: 'keepAlive', title: 'اعلان و اجرای پس‌زمینه رفیقو', description: 'سرویس پس‌زمینه رفیقو را روشن کن تا اعلان‌ها و قابلیت‌های مجاز هنگام بسته بودن برنامه کار کنند.'},
];

const STORAGE_KEY = 'refigho_activation_steps_v2';

export const ActivationGuideModal: React.FC<ActivationGuideModalProps> = ({
  open, onClose, backgroundKeepAlive, onToggleKeepAlive, onRequestNativePermissions,
}) => {
  const [caps, setCaps] = useState<NativeCapabilities | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [completedIds, setCompletedIds] = useState<StepId[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
      return Array.isArray(saved) ? saved.filter((id): id is StepId => steps.some((step) => step.id === id)) : [];
    } catch { return []; }
  });

  const refresh = useCallback(async () => {
    setBusy(true);
    try {
      const next = await getNativeCapabilities();
      setCaps(next);
      setMessage(next.isNative ? '' : 'برای فعال‌سازی تنظیمات گوشی، نسخه اندروید رفیقو را باز کن.');
    } catch {
      setMessage('وضعیت تنظیمات گوشی دریافت نشد. دوباره بررسی کن.');
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (open) void refresh();
  }, [open, refresh]);

  const markDone = (id: StepId) => {
    setCompletedIds((previous) => {
      const next = previous.includes(id) ? previous.filter((item) => item !== id) : [...previous, id];
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* ignore storage errors */ }
      return next;
    });
  };

  const runStep = async (id: StepId) => {
    setBusy(true);
    setMessage('');
    try {
      if (id === 'permissions') await onRequestNativePermissions();
      else if (id === 'assistant') {
        const result = await openAssistantSettingsNative();
        if (!result.ok) setMessage(result.message || 'تنظیمات دستیار باز نشد.');
      } else if (id === 'appInfo') await openAppInfoSettings();
      else if (id === 'xiaomi') {
        const ok = await openXiaomiOtherPermissions();
        if (!ok) setMessage('این مسیر در این مدل گوشی در دسترس نبود؛ تنظیمات مجوزهای برنامه را بررسی کن.');
      } else if (id === 'battery') await openBatteryAndAutostartSettingsNative();
      else if (id === 'keepAlive') {
        await onToggleKeepAlive(!backgroundKeepAlive);
        setMessage(!backgroundKeepAlive ? 'درخواست روشن شدن سرویس پس‌زمینه ارسال شد.' : 'درخواست خاموش شدن سرویس پس‌زمینه ارسال شد.');
      }
      await refresh();
    } catch {
      setMessage('باز کردن این تنظیمات ممکن نشد. از تنظیمات اندروید، صفحه اطلاعات رفیقو را باز کن.');
    } finally {
      setBusy(false);
    }
  };

  if (!open) return null;
  const completed = completedIds.length;
  const remaining = steps.length - completed;
  const percent = Math.round((completed / steps.length) * 100);

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/75 backdrop-blur-md p-2.5 sm:p-4" role="dialog" aria-modal="true" aria-label="راهنمای نصب رفیقو">
      <div className="w-full max-w-xl max-h-[94dvh] overflow-hidden rounded-[28px] border border-cyan-300/30 bg-white dark:bg-slate-950 shadow-2xl flex flex-col">
        <header className="shrink-0 px-4 py-4 sm:px-5 border-b border-slate-200 dark:border-slate-800 bg-gradient-to-l from-cyan-50 via-white to-blue-50 dark:from-cyan-950/60 dark:via-slate-950 dark:to-blue-950/40">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <img src="/hamseda-icon.png" alt="رفیقو" className="w-12 h-12 rounded-2xl object-cover border border-cyan-200 shadow-sm"/>
              <div className="min-w-0">
                <div className="text-[11px] font-bold text-cyan-700 dark:text-cyan-300 flex items-center gap-1.5"><Sparkles className="w-3.5 h-3.5"/> راه‌اندازی گام‌به‌گام</div>
                <h2 className="text-lg font-black text-slate-900 dark:text-white">راهنمای نصب و فعال‌سازی رفیقو</h2>
                <p className="text-[11px] leading-5 text-slate-600 dark:text-slate-400">فقط همین ۶ تنظیم اصلی؛ پس از انجام هر مورد، آن را علامت بزن.</p>
              </div>
            </div>
            <button type="button" onClick={onClose} aria-label="بستن" className="w-10 h-10 shrink-0 rounded-xl grid place-items-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"><X className="w-5 h-5"/></button>
          </div>
          <div className="mt-4 rounded-2xl bg-white/80 dark:bg-slate-900/80 border border-cyan-100 dark:border-slate-800 p-3">
            <div className="flex items-center justify-between gap-2 text-xs font-bold text-slate-700 dark:text-slate-200 mb-2">
              <span>پیشرفت راه‌اندازی</span>
              <span className="rounded-full bg-emerald-700 px-3 py-1 text-white tabular-nums">{remaining} مورد باقی مانده</span>
            </div>
            <div className="h-2.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden"><div className="h-full rounded-full bg-gradient-to-l from-emerald-500 to-green-600 transition-all duration-300" style={{width: percent + '%'}}/></div>
            <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">{completed} از ۶ مورد انجام‌شده · {percent}٪</p>
          </div>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4 space-y-2.5">
          <section className="rounded-2xl border border-emerald-200 dark:border-emerald-900 p-3 space-y-3">
            {steps.map((step, index) => {
              const done = completedIds.includes(step.id);
              return (
                <div key={step.id} className={`rounded-xl border p-3 ${done ? 'border-emerald-300 bg-emerald-50/70 dark:border-emerald-900 dark:bg-emerald-950/20' : 'border-slate-200 bg-slate-50/80 dark:border-slate-800 dark:bg-slate-900/70'}`}>
                  <div className="flex items-start gap-3">
                    <div className={`w-8 h-8 rounded-xl shrink-0 grid place-items-center font-black text-xs ${done ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>{done ? <Check className="w-4 h-4"/> : index + 1}</div>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">{step.title}</h3>
                      <p className="mt-1 text-[11px] leading-5 text-slate-600 dark:text-slate-400">{step.description}</p>
                      {step.id === 'keepAlive' && <p className="mt-1 text-[11px] font-bold text-slate-600 dark:text-slate-300">{backgroundKeepAlive && caps?.keepAliveRunning ? 'سرویس پس‌زمینه فعال است' : backgroundKeepAlive ? 'روشن درخواست شده؛ وضعیت سرویس هنوز تأیید نشده' : 'سرویس پس‌زمینه خاموش است'}</p>}
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <button type="button" disabled={busy || !caps?.isNative} onClick={() => void runStep(step.id)} className="min-h-10 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 px-3 py-2 text-[11px] font-bold text-white">{step.id === 'keepAlive' ? (backgroundKeepAlive ? 'خاموش کردن سرویس' : 'روشن کردن سرویس') : 'باز کردن تنظیمات'}</button>
                        <button type="button" onClick={() => markDone(step.id)} className={`min-h-10 rounded-lg border px-3 py-2 text-[11px] font-bold ${done ? 'border-emerald-700 text-emerald-800 dark:text-emerald-300' : 'border-slate-300 text-slate-700 dark:border-slate-700 dark:text-slate-200'}`}>{done ? 'لغو علامت انجام' : 'ثبت انجام شد'}</button>
                      </div>
                    </div>
                    {done && <ShieldCheck className="w-5 h-5 shrink-0 text-emerald-600"/>}
                  </div>
                </div>
              );
            })}
          </section>

          <div className="rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/20 p-3">
            <p className="text-xs font-extrabold text-amber-900 dark:text-amber-200">این سه مجوز الزامی نیستند:</p>
            <p className="mt-1 text-[11px] leading-5 text-amber-900 dark:text-amber-200">دسترسی فایل‌ها و رسانه‌ها، دستگاه‌های اطراف و دوربین برای راه‌اندازی اصلی رفیقو لازم نیست؛ آن‌ها را صرفاً برای نصب فعال نکن.</p>
          </div>
          {message && <p className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 p-3 text-xs leading-6 text-amber-900 dark:text-amber-200">{message}</p>}
        </main>

        <footer className="shrink-0 p-3 sm:p-4 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 flex items-center gap-2">
          <button type="button" disabled={busy} onClick={() => void refresh()} className="flex-1 min-h-11 rounded-xl border border-cyan-700/30 text-cyan-800 dark:text-cyan-200 font-bold text-xs flex items-center justify-center gap-2 disabled:opacity-50"><RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`}/> بررسی دوباره</button>
          <button type="button" onClick={onClose} className="flex-1 min-h-11 rounded-xl bg-slate-900 dark:bg-cyan-700 text-white font-bold text-xs">پایان</button>
        </footer>
      </div>
    </div>
  );
};
