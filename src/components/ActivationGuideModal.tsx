import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {Check, ChevronLeft, Circle, RefreshCw, ShieldCheck, Sparkles, X} from 'lucide-react';
import {
  getNativeCapabilities,
  openAppInfoSettings,
  openAssistantSettingsNative,
  openBatteryAndAutostartSettingsNative,
  openXiaomiOtherPermissions,
  requestAssistantRoleNative,
  requestFloatingPetMicrophonePermission,
  requestFloatingPetPermission,
  requestNativePermissionsAndMiuiSetup,
  type NativeCapabilities,
} from '../services/nativeAndroidBridge';

interface ActivationGuideModalProps {
  open: boolean;
  onClose: () => void;
  backgroundKeepAlive: boolean;
  onToggleKeepAlive: (enabled: boolean) => void | Promise<void>;
}

type StepId = 'contacts' | 'phone' | 'callLog' | 'sms' | 'notifications' | 'notificationListener' | 'battery' | 'backgroundKeepAlive' | 'alarms' | 'assistant' | 'overlay' | 'microphone' | 'dnd' | 'camera';

const steps: {id: StepId; title: string; description: string; optional?: boolean}[] = [
  {id: 'contacts', title: 'دسترسی مخاطبین', description: 'برای خواندن نام مخاطب هنگام تماس و انتخاب مخاطب‌های موردنظر.'},
  {id: 'phone', title: 'دسترسی تماس تلفنی', description: 'برای تشخیص تماس ورودی و اجرای امکانات مرتبط با تماس.'},
  {id: 'callLog', title: 'دسترسی اطلاعات تماس', description: 'برای تکمیل تشخیص شماره تماس در حالت دستیار سیستم؛ فقط در صورت استفاده از این قابلیت.', optional: true},
  {id: 'sms', title: 'دسترسی پیامک', description: 'برای دریافت پیامک ورودی و اجرای قابلیت‌های اعلام و مدیریت پیامک.'},
  {id: 'notifications', title: 'اعلان‌های رفیقو', description: 'برای نمایش یادآورها، وضعیت سرویس پس‌زمینه و پیام‌های مهم برنامه.'},
  {id: 'notificationListener', title: 'دسترسی مشاهده اعلان‌ها', description: 'برای قابلیت‌هایی که با اعلان‌های سایر برنامه‌ها کار می‌کنند؛ فقط در صورت استفاده فعال کنید.'},
  {id: 'battery', title: 'محدودیت باتری و اجرای پس‌زمینه', description: 'برای اینکه اندروید سرویس‌های مجاز رفیقو را هنگام قفل بودن گوشی متوقف نکند.'},
  {id: 'backgroundKeepAlive', title: 'اعلان و سرویس پس‌زمینه رفیقو', description: 'برای روشن ماندن سرویس پس‌زمینه و دریافت اعلان‌های مهم؛ کنترل روشن/خاموش آن از همین راهنما و تنظیمات برنامه در دسترس است.'},
  {id: 'alarms', title: 'زمان‌بندی دقیق یادآورها', description: 'برای اجرای یادآورهایی که باید در ساعت مشخص فعال شوند.'},
  {id: 'assistant', title: 'انتخاب رفیقو به‌عنوان دستیار گوشی', description: 'برای فراخوانی رفیقو از کلید یا فرمان دستیار اندروید؛ اختیاری.' , optional: true},
  {id: 'overlay', title: 'نمایش پت شناور روی برنامه‌ها', description: 'برای نمایش رفیقو روی صفحه اصلی و روی سایر برنامه‌ها؛ فقط اگر پت شناور را می‌خواهید.', optional: true},
  {id: 'microphone', title: 'میکروفون و تعامل صوتی', description: 'برای شنیدن صدای شما و گفت‌وگوی صوتی با دستیار یا پت شناور.', optional: true},
  {id: 'dnd', title: 'مدیریت مزاحم نشوید', description: 'برای اعمال حالت‌های سکوت و تنظیمات صوتی زمان‌بندی‌شده؛ اختیاری.', optional: true},
  {id: 'camera', title: 'دوربین', description: 'فقط برای قابلیت‌های تصویری که خودتان اجرا می‌کنید؛ اختیاری.', optional: true},
];

function isDone(id: StepId, caps: NativeCapabilities): boolean {
  switch (id) {
    case 'contacts': return caps.contacts;
    case 'phone': return caps.phoneState && Boolean(caps.callPhone);
    case 'callLog': return caps.callLog;
    case 'sms': return caps.sms && Boolean(caps.sendSms);
    case 'notifications': return caps.notifications;
    case 'notificationListener': return caps.notificationListener;
    case 'battery': return caps.batteryIgnored;
    case 'backgroundKeepAlive': return caps.keepAliveRunning;
    case 'alarms': return caps.exactAlarm;
    case 'assistant': return caps.assistantRoleHeld;
    case 'overlay': return caps.overlay;
    case 'microphone': return Boolean(caps.microphone);
    case 'dnd': return Boolean(caps.dndPolicy);
    case 'camera': return Boolean(caps.camera);
  }
}

export const ActivationGuideModal: React.FC<ActivationGuideModalProps> = ({open, onClose, backgroundKeepAlive, onToggleKeepAlive}) => {
  const [caps, setCaps] = useState<NativeCapabilities | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const refresh = useCallback(async () => {
    setBusy(true);
    try {
      const next = await getNativeCapabilities();
      setCaps(next);
      if (!next.isNative) setMessage('برای مشاهده و فعال‌سازی دسترسی‌های گوشی، نسخه اندروید رفیقو را باز کنید.');
      else setMessage('');
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (open) void refresh();
  }, [open, refresh]);

  const completed = useMemo(() => caps ? steps.filter((step) => isDone(step.id, caps)).length : 0, [caps]);
  const percent = Math.round((completed / steps.length) * 100);

  const runStep = async (id: StepId) => {
    setBusy(true);
    setMessage('');
    try {
      if (id === 'assistant') {
        const result = await requestAssistantRoleNative();
        if (!result?.held && !result?.accepted) setMessage(result?.message || 'تنظیم نقش دستیار کامل نشد؛ پس از انتخاب، وضعیت را دوباره بررسی کنید.');
      } else if (id === 'overlay') {
        const result = await requestFloatingPetPermission();
        if (!result.granted) setMessage('اجازه نمایش روی برنامه‌های دیگر را در صفحه بازشده فعال کنید.');
      } else if (id === 'microphone') {
        const result = await requestFloatingPetMicrophonePermission();
        if (!result.granted) setMessage('اجازه میکروفون را در پنجره اندروید تأیید کنید.');
      } else if (id === 'battery') {
        await openBatteryAndAutostartSettingsNative();
        setMessage('تنظیمات باتری و شروع خودکار را بررسی کنید؛ سپس «بررسی دوباره» را بزنید.');
      } else if (id === 'backgroundKeepAlive') {
        await onToggleKeepAlive(!backgroundKeepAlive);
        setMessage(!backgroundKeepAlive ? 'سرویس پس‌زمینه درخواست روشن شدن گرفت؛ وضعیت واقعی را دوباره بررسی می‌کنیم.' : 'درخواست خاموش کردن سرویس پس‌زمینه ثبت شد.');
      } else if (id === 'notificationListener' || id === 'dnd' || id === 'camera' || id === 'notifications') {
        await openAppInfoSettings();
      } else if (id === 'phone' || id === 'contacts' || id === 'callLog' || id === 'sms' || id === 'alarms') {
        await requestNativePermissionsAndMiuiSetup();
      }
      await refresh();
    } catch {
      setMessage('باز کردن تنظیمات ممکن نشد. از تنظیمات اندروید، بخش مجوزهای برنامه را باز کنید.');
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/75 backdrop-blur-md p-2.5 sm:p-4" role="dialog" aria-modal="true" aria-label="راهنمای فعال‌سازی رفیقو">
      <div className="w-full max-w-xl max-h-[94dvh] overflow-hidden rounded-[28px] border border-cyan-300/30 bg-white dark:bg-slate-950 shadow-2xl flex flex-col">
        <header className="shrink-0 px-4 py-4 sm:px-5 border-b border-slate-200 dark:border-slate-800 bg-gradient-to-l from-cyan-50 via-white to-blue-50 dark:from-cyan-950/60 dark:via-slate-950 dark:to-blue-950/40">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <img src="/hamseda-icon.png" alt="رفیقو" className="w-12 h-12 rounded-2xl object-cover border border-cyan-200 shadow-sm"/>
              <div className="min-w-0">
                <div className="text-[11px] font-bold text-cyan-700 dark:text-cyan-300 flex items-center gap-1.5"><Sparkles className="w-3.5 h-3.5"/> راه‌اندازی گام‌به‌گام</div>
                <h2 className="text-lg font-black text-slate-900 dark:text-white">راهنمای فعال‌سازی رفیقو</h2>
                <p className="text-[11px] leading-5 text-slate-600 dark:text-slate-400">هر مورد را انجام بده؛ وضعیت آن خودکار بررسی و علامت‌گذاری می‌شود.</p>
              </div>
            </div>
            <button type="button" onClick={onClose} aria-label="بستن" className="w-10 h-10 shrink-0 rounded-xl grid place-items-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"><X className="w-5 h-5"/></button>
          </div>
          <div className="mt-4 rounded-2xl bg-white/80 dark:bg-slate-900/80 border border-cyan-100 dark:border-slate-800 p-3">
            <div className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200 mb-2">
              <span>پیشرفت فعال‌سازی</span><span className="tabular-nums">{completed} از {steps.length} مورد · {percent}٪</span>
            </div>
            <div className="h-2.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden"><div className="h-full rounded-full bg-gradient-to-l from-cyan-500 to-blue-600 transition-all duration-300" style={{width: percent + '%'}}/></div>
          </div>
        </header>
        <main className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4 space-y-2.5">
          <section className="rounded-2xl border border-emerald-200 dark:border-emerald-900 p-3 space-y-2.5">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">تنظیمات نصب و دسترسی گوشی</h3>
            <p className="text-[11px] leading-5 text-slate-600 dark:text-slate-400">همان مسیرهای تنظیمات اصلی برنامه؛ هر گزینه را باز کن و پس از برگشت، وضعیت را دوباره بررسی کن.</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button type="button" disabled={busy || !caps?.isNative} onClick={async () => { setBusy(true); try { const result = await requestAssistantRoleNative(); if (!result?.held && !result?.accepted) setMessage(result?.message || 'انتخاب دستیار کامل نشد.'); } finally { await refresh(); setBusy(false); } }} className="min-h-11 rounded-xl bg-emerald-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">تنظیم دستیار پیش‌فرض و مجوزها</button>
              <button type="button" disabled={busy || !caps?.isNative} onClick={async () => { setBusy(true); try { const result = await openAssistantSettingsNative(); if (!result.ok) setMessage(result.message || 'تنظیمات دستیار باز نشد.'); } finally { await refresh(); setBusy(false); } }} className="min-h-11 rounded-xl border border-emerald-700 px-3 py-2 text-xs font-bold text-emerald-800 dark:text-emerald-300 disabled:opacity-50">رفتن مستقیم به تنظیمات دستیار</button>
              <button type="button" disabled={busy || !caps?.isNative} onClick={async () => { setBusy(true); try { await openAppInfoSettings(); } finally { await refresh(); setBusy(false); } }} className="min-h-11 rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 dark:border-slate-700 disabled:opacity-50">باز کردن تنظیمات محدودشده برنامه</button>
              <button type="button" disabled={busy || !caps?.isNative} onClick={async () => { setBusy(true); try { await openXiaomiOtherPermissions(); } finally { await refresh(); setBusy(false); } }} className="min-h-11 rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 dark:border-slate-700 disabled:opacity-50">مجوزهای دیگر شیائومی (پاپ‌آپ و پس‌زمینه)</button>
              <button type="button" disabled={busy || !caps?.isNative} onClick={async () => { setBusy(true); try { await openBatteryAndAutostartSettingsNative(); setMessage('تنظیمات باتری و شروع خودکار را بررسی کن؛ سپس وضعیت را دوباره بررسی کن.'); } finally { await refresh(); setBusy(false); } }} className="min-h-11 rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 dark:border-slate-700 disabled:opacity-50">باتری بدون محدودیت و Autostart</button>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-extrabold text-slate-900 dark:text-white">اعلان و اجرای پس‌زمینه رفیقو</div>
                <p className="mt-1 text-[11px] leading-5 text-slate-600 dark:text-slate-400">برای فعال ماندن سرویس‌های مجاز و دریافت اعلان‌های رفیقو.</p>
                <p className="mt-1 text-[11px] font-bold ${backgroundKeepAlive && caps?.keepAliveRunning ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-500 dark:text-slate-400'}">{backgroundKeepAlive ? (caps?.keepAliveRunning ? 'سرویس پس‌زمینه فعال است' : 'روشن درخواست شده؛ وضعیت سرویس در حال بررسی است') : 'سرویس پس‌زمینه خاموش است'}</p>
              </div>
              <button type="button" disabled={busy} onClick={() => void onToggleKeepAlive(!backgroundKeepAlive)} className="min-h-10 shrink-0 rounded-xl bg-cyan-700 px-3 text-xs font-bold text-white disabled:opacity-50">{backgroundKeepAlive ? 'خاموش کردن' : 'روشن کردن'}</button>
            </div>
          </section>
          {steps.map((step, index) => {
            const done = caps ? isDone(step.id, caps) : false;
            return (
              <section key={step.id} className={`rounded-2xl border p-3 transition-colors ${done ? 'border-emerald-300 bg-emerald-50/70 dark:border-emerald-900 dark:bg-emerald-950/20' : 'border-slate-200 bg-slate-50/80 dark:border-slate-800 dark:bg-slate-900/70'}`}>
                <div className="flex items-start gap-3">
                  <div className={`mt-0.5 w-8 h-8 rounded-xl shrink-0 grid place-items-center ${done ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>
                    {done ? <Check className="w-4 h-4"/> : <span className="text-xs font-black">{index + 1}</span>}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center flex-wrap gap-2">
                      <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">{step.title}</h3>
                      {step.optional && <span className="text-[10px] rounded-full px-2 py-0.5 bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-300">اختیاری</span>}
                      {done && <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300">فعال شد</span>}
                    </div>
                    <p className="mt-1 text-[11px] leading-5 text-slate-600 dark:text-slate-400">{step.description}</p>
                    <button type="button" disabled={busy || !caps?.isNative} onClick={() => void runStep(step.id)} className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-cyan-700 hover:bg-cyan-800 disabled:opacity-50 px-3 py-2 text-[11px] font-bold text-white">
                      <ChevronLeft className="w-3.5 h-3.5"/> {step.id === 'backgroundKeepAlive' ? (backgroundKeepAlive ? 'خاموش کردن سرویس' : 'روشن کردن سرویس') : done ? 'باز کردن تنظیمات' : 'فعال‌سازی / بررسی'}
                    </button>
                  </div>
                  <div className="shrink-0 pt-1">{done ? <ShieldCheck className="w-5 h-5 text-emerald-600"/> : <Circle className="w-5 h-5 text-slate-300 dark:text-slate-700"/>}</div>
                </div>
              </section>
            );
          })}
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
