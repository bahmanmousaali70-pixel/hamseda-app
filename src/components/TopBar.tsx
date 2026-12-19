import React, {useRef, useState} from 'react';
import type {AppSettings} from '../types/app';
import {
  AudioLines,
  Car,
  Download,
  HeartHandshake,
  HelpCircle,
  ImagePlus,
  LayoutGrid,
  Megaphone,
  Mic,
  Moon,
  MoreVertical,
  Music2,
  PhoneCall,
  RefreshCw,
  Settings,
  Sun,
  Trash2,
  Volume2,
  VolumeX,
  Users,
  X,
} from 'lucide-react';
import {APP_THEMES, getThemeMeta} from '../data/themes';
import {toPersianDigits, VOICE_PERSONAS} from '../data/persianLibrary';
import type {VoiceName} from '../types/app';
import type {OfflineEngineId} from '../services/speechEngine';
import type {AppTab, DeviceOwner} from '../types/app';
import {usePWAInstall} from '../hooks/usePWAInstall';
import {RefighoCharacter} from './RefighoCharacter';
import {openVoiceInputSettingsNative} from '../services/nativeAndroidBridge';
import {FACE_LABELS, PERSONA_LABELS, type AssistantFace, type AssistantPersona} from '../services/assistantMemory';
import {fileToAssistantPhotoDataUrl, removeAssistantPhoto, setAssistantPhoto, useAssistantPhoto} from '../services/assistantPhoto';

interface TopBarProps {
  activeTab: AppTab;
  deviceOwner: DeviceOwner;
  selfName: string;
  assistantName: string;
  theme: AppSettings['theme'];
  masterSpeakerEnabled: boolean;
  onSelectTheme: (theme: AppSettings['theme']) => void;
  onToggleMasterSpeaker: () => void;
  onRefreshApp: () => void;
  onSelectTab: (tab: AppTab) => void;
  onQuickPlayMorning: () => void;
  onOpenDriveMode: () => void;
  onOpenOnboarding?: () => void;
  onSecretLogoTap?: () => void;
  defaultVoice: VoiceName;
  onSelectVoice: (voice: VoiceName) => void;
  preferOfflineSpeech: boolean;
  onChangePreferOfflineSpeech: (enabled: boolean) => void;
  preferredOfflineEngine: OfflineEngineId;
  onChangePreferredOfflineEngine: (engineId: OfflineEngineId) => void;
  onRenameAssistant: (name: string) => void;
  assistantPersona: AssistantPersona;
  assistantFace: AssistantFace;
  onChangeAssistantPersona: (persona: AssistantPersona) => void;
  onChangeAssistantFace: (face: AssistantFace) => void;
}

const DESKTOP_NAV_ITEMS: {id: AppTab; label: string; subtitle: string; icon: React.FC<{className?: string}>}[] = [
  {id: 'today', label: 'امروزِ ما', subtitle: 'اهداف، لیست خرید، مخارج و عادت‌ها', icon: Sun},
  {id: 'family', label: 'سلامت خانواده', subtitle: 'پرونده سلامت و مراقبت‌های ضروری', icon: Users},
  {id: 'assistant', label: 'دستیار صوتی', subtitle: 'گفت‌وگو و فرمان‌های صوتی', icon: Mic},
  {id: 'night', label: 'رسانه و پخش', subtitle: 'موسیقی، رادیو، پادکست، فیلم و پیام‌ساز', icon: Music2},
  {id: 'gratitude', label: 'شکرگذاری', subtitle: 'دفتر قدردانی و یادداشت مهر', icon: HeartHandshake},
  {id: 'voice', label: 'کتابخانه صوتی', subtitle: 'صداهای آفلاین، کلون صدا و دانلود', icon: AudioLines},
  {id: 'caller', label: 'تماس و پیامک', subtitle: 'اعلام نام تماس‌گیرنده و پیامک', icon: PhoneCall},
  {id: 'tariffs', label: 'تعرفه تبلیغات', subtitle: 'تعرفه‌های حمایت و ثبت تبلیغ غیرمزاحم', icon: Megaphone},
  {id: 'sync', label: 'تنظیمات', subtitle: 'همگام‌سازی ابری، زمان‌بندی و نصب', icon: Settings},
];

const MOBILE_PRIMARY_TABS: {id: Exclude<AppTab, 'gratitude' | 'voice' | 'tariffs' | 'admin'>; label: string; icon: React.FC<{className?: string}>}[] = [
  {id: 'today', label: 'امروز', icon: Sun},
  {id: 'assistant', label: 'دستیار', icon: Mic},
  {id: 'night', label: 'رسانه', icon: Music2},
  {id: 'caller', label: 'تماس و پیامک', icon: PhoneCall},
  {id: 'sync', label: 'تنظیمات', icon: Settings},
];

const MORE_DRAWER_TABS: {id: AppTab; label: string; subtitle: string; icon: React.FC<{className?: string}>}[] = [
  {id: 'tariffs', label: 'تعرفه تبلیغات و حمایت', subtitle: 'طرح‌های تبلیغاتی کوتاه‌مدت تا بلندمدت', icon: Megaphone},
  {id: 'family', label: 'سلامت خانواده', subtitle: 'پرونده سلامت و یادداشت‌های مراقبتی', icon: Users},
  {id: 'gratitude', label: 'شکرگذاری و انرژی', subtitle: 'ثبت شکرگذاری روزانه و پیام انرژی‌بخش', icon: HeartHandshake},
  {id: 'voice', label: 'کتابخانه صوتی', subtitle: 'صداهای ذخیره‌شده، حذف نویز و کلون صدا', icon: AudioLines},
];

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  deviceOwner: _deviceOwner,
  selfName,
  assistantName,
  theme,
  masterSpeakerEnabled,
  onSelectTheme,
  onToggleMasterSpeaker,
  onRefreshApp,
  onSelectTab,
  onQuickPlayMorning,
  onOpenDriveMode,
  onOpenOnboarding,
  onSecretLogoTap,
  defaultVoice,
  onSelectVoice,
  preferOfflineSpeech,
  onChangePreferOfflineSpeech,
  preferredOfflineEngine,
  onChangePreferredOfflineEngine,
  onRenameAssistant,
  assistantPersona,
  assistantFace,
  onChangeAssistantPersona,
  onChangeAssistantFace,
}) => {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [showMoreSheet, setShowMoreSheet] = useState(false);
  const [showThemeMenu, setShowThemeMenu] = useState(false);
  const [showSettingsMenu, setShowSettingsMenu] = useState(false);
  const [assistantNameDraft, setAssistantNameDraft] = useState('');
  const assistantPhoto = useAssistantPhoto();
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState('');

  const handleAssistantPhotoFile = async (file: File | undefined) => {
    if (!file) return;
    setPhotoBusy(true);
    setPhotoError('');
    try {
      const dataUrl = await fileToAssistantPhotoDataUrl(file);
      if (!setAssistantPhoto(dataUrl)) {
        setPhotoError('حافظه گوشی برای ذخیره عکس جا نداشت؛ یک عکس دیگر انتخاب کن.');
      }
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : 'عکس انتخاب نشد؛ دوباره تلاش کن.');
    } finally {
      setPhotoBusy(false);
      if (photoInputRef.current) photoInputRef.current.value = '';
    }
  };

  const activeThemeMeta = getThemeMeta(theme);
  const isDrawerTabActive =
    activeTab === 'gratitude' ||
    activeTab === 'voice' ||
    activeTab === 'sync' ||
    activeTab === 'family' ||
    activeTab === 'tariffs' ||
    activeTab === 'admin';
  const drawerActiveShortLabel =
    activeTab === 'tariffs' || activeTab === 'admin'
      ? 'تعرفه'
      : activeTab === 'gratitude'
        ? 'شکر'
        : activeTab === 'voice'
          ? 'صوت'
          : activeTab === 'sync'
            ? 'تنظیم'
            : activeTab === 'family'
              ? 'خانواده'
              : 'بخش‌ها';

  return (
    <>
      <header className="rf-shell-header sticky top-0 z-30 border-b luxury-header backdrop-blur-xl">
        <div className="relative w-full max-w-7xl mx-auto px-3 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <div className="flex items-center gap-2.5 min-w-0 shrink-0">
            <button
              type="button"
              onClick={() => {
                onSelectTab('today');
                onSecretLogoTap?.();
              }}
              className="flex items-center gap-2 text-base md:text-lg font-extrabold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-600 rounded-lg px-1"
            >
              <RefighoCharacter mood={activeTab === 'assistant' ? 'happy' : 'idle'} name={assistantName} face={assistantFace} photoUrl={assistantPhoto} size={44} />
              <span>رفیقو</span>
            </button>
            <button
              type="button"
              onClick={() => onSelectTab('sync')}
              title="تغییر هویت گوشی"
              className="hidden sm:inline text-[11px] font-semibold text-emerald-800 dark:text-amber-300 hover:underline whitespace-nowrap cursor-pointer"
            >
              · گوشی {selfName}
            </button>
          </div>

          <nav className="hidden lg:flex order-3 w-full min-w-0 flex-wrap items-center justify-center gap-x-4 gap-y-1 2xl:order-none 2xl:w-auto 2xl:flex-1" aria-label="ناوبری اصلی">
            {DESKTOP_NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  className={`relative py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-600 ${
                    active
                      ? 'text-emerald-900 dark:text-amber-300 font-bold'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span className="absolute inset-x-0 -bottom-[1px] h-[2.5px] bg-gradient-to-r from-emerald-700 via-amber-500 to-emerald-700 dark:from-emerald-400 dark:via-amber-300 dark:to-emerald-400 rounded-full" />
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => { setAssistantNameDraft(assistantName); setShowSettingsMenu(true); }}
              aria-label="تنظیمات و صدای دستیار"
              title="تنظیمات و صدای دستیار"
              className="min-h-[40px] min-w-[40px] px-2 rounded-xl border border-[var(--luxury-border)] bg-[var(--luxury-surface)] text-slate-700 dark:text-slate-200 flex items-center justify-center cursor-pointer shrink-0"
            >
              <MoreVertical className="w-5 h-5" />
            </button>
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowThemeMenu((open) => !open)}
                aria-label="انتخاب پوسته"
                aria-expanded={showThemeMenu}
                title="انتخاب تم و رنگ برنامه"
                className="min-h-[40px] px-2.5 sm:px-3 rounded-xl border border-[#DFDBD0] dark:border-amber-700/50 bg-white/90 dark:bg-[#171512] text-slate-800 dark:text-amber-200 flex items-center justify-center gap-2 text-xs font-bold cursor-pointer shrink-0 shadow-sm"
              >
                <span className="w-3 h-3 rounded-full ring-2 ring-offset-1 ring-current" style={{background: activeThemeMeta.accentColor}} />
                <span className="hidden sm:inline">پوسته</span>
                <Moon className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={onToggleMasterSpeaker}
              title={
                masterSpeakerEnabled
                  ? `سخنگوی خودکار گوشی ${selfName} روشن است (برای حالت دستی کلیک کنید)`
                  : `سخنگوی خودکار گوشی ${selfName} خاموش است / حالت دستی (برای روشن شدن کلیک کنید)`
              }
              className={`min-h-[40px] px-2.5 sm:px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                masterSpeakerEnabled
                  ? 'border-emerald-700/25 dark:border-emerald-700/60 bg-emerald-50/90 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-300'
                  : 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200'
              }`}
            >
              {masterSpeakerEnabled ? (
                <Volume2 className="w-4 h-4 shrink-0" />
              ) : (
                <VolumeX className="w-4 h-4 shrink-0" />
              )}
              <span className="hidden md:inline">{masterSpeakerEnabled ? 'سخنگو' : 'دستی'}</span>
            </button>

            <button
              type="button"
              onClick={onRefreshApp}
              title="بروزرسانی برنامه (رفرش و دریافت آخرین تغییرات)"
              className="hidden sm:flex min-h-[40px] px-2.5 py-2 rounded-xl border border-[var(--luxury-border)] bg-[var(--luxury-surface)] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-emerald-950/40 text-xs font-semibold flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className="w-4 h-4 shrink-0" />
              <span className="hidden xl:inline">بروزرسانی</span>
            </button>

            {onOpenOnboarding && (
              <button
                type="button"
                onClick={onOpenOnboarding}
                aria-label="راهنمای شروع سریع رفیقو"
                title="راهنمای شروع سریع رفیقو"
                className="min-h-[42px] min-w-[42px] w-[42px] shrink-0 px-2 py-2 rounded-xl border border-[var(--luxury-border)] bg-[var(--luxury-surface)] text-emerald-800 dark:text-amber-300 hover:bg-slate-50 dark:hover:bg-emerald-950/40 flex items-center justify-center transition-colors cursor-pointer"
              >
                <HelpCircle className="w-4 h-4 shrink-0" />
              </button>
            )}

            <button
              type="button"
              onClick={() => onSelectTab('assistant')}
              title={`گفت‌وگو با دستیار ${assistantName}`}
              className={`hidden sm:flex min-h-[40px] px-3 py-2 rounded-xl border text-xs font-semibold items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'assistant'
                  ? 'bg-slate-900 border-slate-900 text-white dark:bg-emerald-700 dark:border-emerald-700'
                  : 'border-[#DFDBD0] dark:border-emerald-900/70 bg-white/80 dark:bg-[#111E1B] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-emerald-950/40'
              }`}
            >
              <Mic className="w-4 h-4 shrink-0" />
              <span>صدا زدن {assistantName}</span>
            </button>

            {!isInstalled && isInstallable ? (
              <button
                type="button"
                onClick={install}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-800 hover:bg-emerald-900 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-xs sm:text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-4 h-4 shrink-0" />
                <span>نصب برنامه</span>
              </button>
            ) : !isInstalled && isIOS ? (
              <button
                type="button"
                onClick={() => setShowIOSGuide(true)}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white text-xs sm:text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-4 h-4 shrink-0" />
                <span>نصب آیفون</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onQuickPlayMorning}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-gradient-to-l from-emerald-800 to-emerald-900 hover:from-emerald-900 hover:to-emerald-950 dark:from-emerald-600 dark:to-emerald-700 text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-all whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
              >
                <Volume2 className="w-4 h-4 shrink-0 text-amber-200" />
                <span className="hidden sm:inline">پخش پیام امروز</span>
                <span className="sm:hidden">پیام روز</span>
              </button>
            )}
          </div>
        </div>
      </header>


      {showSettingsMenu && (
        <div className="rf-theme-overlay" role="dialog" aria-label="تنظیمات دستیار" onClick={() => setShowSettingsMenu(false)}>
          <div className="rf-theme-sheet rf-settings-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-3 mb-3">
              <h2 className="text-base font-extrabold">تنظیمات دستیار</h2>
              <button type="button" aria-label="بستن" onClick={() => setShowSettingsMenu(false)} className="min-h-[38px] min-w-[38px] flex items-center justify-center cursor-pointer"><X className="w-5 h-5" /></button>
            </div>
            <p className="text-xs font-bold mb-2 opacity-80">صدای آنلاین دستیار (زن / مرد)</p>
            <div className="grid grid-cols-2 gap-2 mb-4">
              {VOICE_PERSONAS.map((v) => (
                <button key={v.id} type="button" onClick={() => { onChangePreferOfflineSpeech(false); onSelectVoice(v.id); }}
                  className={`min-h-[46px] px-3 rounded-2xl border text-xs font-bold cursor-pointer ${!preferOfflineSpeech && defaultVoice === v.id ? 'border-cyan-300 bg-cyan-400/20' : 'border-[var(--luxury-border)]'}`}>
                  {v.label}
                </button>
              ))}
            </div>
            <p className="text-xs font-bold mb-2 opacity-80">صدای آفلاین</p>
            <div className="grid grid-cols-2 gap-2 mb-4">
              {([['pocket_farsi','Pocket TTS فارسی (خانم/آقا)'],['ava_gyro','AvaCore آفلاین'],['mana_piper','Mana Piper'],['amir_piper','Amir Piper']] as [OfflineEngineId,string][]).map(([id,label]) => (
                <button key={id} type="button" onClick={() => { onChangePreferredOfflineEngine(id); onChangePreferOfflineSpeech(true); }}
                  className={`min-h-[46px] px-3 rounded-2xl border text-xs font-bold cursor-pointer ${preferOfflineSpeech && preferredOfflineEngine === id ? 'border-cyan-300 bg-cyan-400/20' : 'border-[var(--luxury-border)]'}`}>
                  {label}
                </button>
              ))}
            </div>
            <p className="text-xs font-bold mb-2 opacity-80">شخصیت گفت‌وگو</p>
            <div className="grid grid-cols-2 gap-2 mb-4">{(Object.keys(PERSONA_LABELS) as AssistantPersona[]).map((id)=>(<button key={id} type="button" onClick={()=>onChangeAssistantPersona(id)} className={`min-h-[46px] px-3 rounded-2xl border text-xs font-bold cursor-pointer ${assistantPersona===id?'border-cyan-300 bg-cyan-400/20':'border-[var(--luxury-border)]'}`}>{PERSONA_LABELS[id]}</button>))}</div>
            <p className="text-xs font-bold mb-2 opacity-80">چهره دستیار</p>
            <div className="flex items-center gap-3 mb-3">
              <RefighoCharacter mood="happy" name={assistantName} face={assistantFace} photoUrl={assistantPhoto} size={58} />
              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={photoBusy} onClick={() => photoInputRef.current?.click()} className="min-h-[44px] px-3 rounded-2xl bg-cyan-600 text-white text-xs font-bold cursor-pointer flex items-center gap-1.5 disabled:opacity-60">
                    <ImagePlus className="w-4 h-4" />
                    {photoBusy ? 'در حال آماده‌کردن عکس…' : assistantPhoto ? 'تغییر عکس از گالری' : 'انتخاب عکس از گالری'}
                  </button>
                  {assistantPhoto && (
                    <button type="button" onClick={() => { removeAssistantPhoto(); setPhotoError(''); }} className="min-h-[44px] px-3 rounded-2xl border border-rose-400/60 text-rose-300 text-xs font-bold cursor-pointer flex items-center gap-1.5">
                      <Trash2 className="w-4 h-4" />
                      حذف عکس
                    </button>
                  )}
                </div>
                <p className="text-[11px] leading-5 opacity-70 mt-1.5">عکس دلخواهت چهره {assistantName} می‌شود و فقط روی همین گوشی می‌ماند؛ به سرور فرستاده نمی‌شود.</p>
                {photoError && <p className="text-[11px] leading-5 text-rose-300 mt-1" role="alert">{photoError}</p>}
              </div>
              <input ref={photoInputRef} type="file" accept="image/*" className="hidden" aria-label="انتخاب عکس چهره دستیار از گالری" onChange={(e) => void handleAssistantPhotoFile(e.target.files?.[0])} />
            </div>
            <div className="grid grid-cols-4 gap-2 mb-4">{(Object.keys(FACE_LABELS) as AssistantFace[]).map((id)=>(<button key={id} type="button" onClick={()=>{ removeAssistantPhoto(); onChangeAssistantFace(id); }} className={`min-h-[58px] px-1 rounded-2xl border text-[11px] font-bold cursor-pointer flex flex-col items-center justify-center ${!assistantPhoto && assistantFace===id?'border-cyan-300 bg-cyan-400/20':'border-[var(--luxury-border)]'}`}><RefighoCharacter mood="idle" name={assistantName} face={id} size={34} />{FACE_LABELS[id]}</button>))}</div>
            <p className="text-xs font-bold mb-2 opacity-80">نام دستیار</p>
            <div className="flex gap-2 mb-4">
              <input value={assistantNameDraft} onChange={(e) => setAssistantNameDraft(e.target.value)} className="flex-1 min-h-[44px] px-3 rounded-xl border border-[var(--luxury-border)] bg-transparent text-sm" placeholder="مثلاً رفیقو" />
              <button type="button" className="min-h-[44px] px-4 rounded-xl bg-cyan-600 text-white text-xs font-bold cursor-pointer" onClick={() => { if (assistantNameDraft.trim()) onRenameAssistant(assistantNameDraft.trim()); }}>ثبت</button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className="min-h-[46px] rounded-2xl border border-[var(--luxury-border)] text-xs font-bold cursor-pointer" onClick={() => { setShowSettingsMenu(false); setShowThemeMenu(true); }}>پوسته و تم</button>
              <button type="button" className="min-h-[46px] rounded-2xl border border-[var(--luxury-border)] text-xs font-bold cursor-pointer" onClick={() => { setShowSettingsMenu(false); onToggleMasterSpeaker(); }}>{masterSpeakerEnabled ? 'سخنگو: روشن' : 'سخنگو: دستی'}</button>
              <button type="button" className="min-h-[46px] rounded-2xl border border-[var(--luxury-border)] text-xs font-bold cursor-pointer" onClick={() => { setShowSettingsMenu(false); onSelectTab('voice'); }}>کتابخانه صوتی</button>
              <button type="button" className="min-h-[46px] rounded-2xl border border-[var(--luxury-border)] text-xs font-bold cursor-pointer" onClick={() => { setShowSettingsMenu(false); onSelectTab('sync'); }}>همه تنظیمات</button>
              <button type="button" className="min-h-[46px] rounded-2xl border border-[var(--luxury-border)] text-xs font-bold cursor-pointer" onClick={() => { void openVoiceInputSettingsNative(); }}>ورودی گفتار رفیقو</button>
              <button type="button" className="min-h-[46px] rounded-2xl border border-[var(--luxury-border)] text-xs font-bold cursor-pointer" onClick={() => { setShowSettingsMenu(false); onOpenDriveMode(); }}>حالت رانندگی</button>
              <button type="button" className="min-h-[46px] rounded-2xl border border-[var(--luxury-border)] text-xs font-bold cursor-pointer" onClick={() => { setShowSettingsMenu(false); onOpenOnboarding?.(); }}>راهنمای شروع</button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Clear 5-Slot Thumb Dock */}
      <nav
        className="rf-shell-dock lg:hidden fixed bottom-0 left-0 right-0 z-40 luxury-dock backdrop-blur-xl border-t pb-safe"
        aria-label="ناوبری پایین"
      >
        <div className="grid grid-cols-6 items-stretch h-[68px] w-full min-w-0 px-0">
          {MOBILE_PRIMARY_TABS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id && !showMoreSheet;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setShowMoreSheet(false);
                  onSelectTab(item.id);
                }}
                className={`relative min-w-0 w-full overflow-hidden min-h-[54px] flex flex-col items-center justify-center gap-1 rounded-xl transition-all cursor-pointer active:scale-[0.96] ${
                  active
                    ? 'text-emerald-900 dark:text-amber-300 font-bold'
                    : 'text-slate-600 dark:text-slate-400 font-medium hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {active && (
                  <span className="absolute top-0.5 w-8 h-[3px] rounded-full bg-gradient-to-r from-emerald-700 via-amber-500 to-emerald-700 dark:from-emerald-400 dark:via-amber-300 dark:to-emerald-400" />
                )}
                <span
                  className={`w-11 h-7 rounded-xl flex items-center justify-center transition-colors ${
                    active ? 'bg-emerald-800/12 dark:bg-amber-400/15' : ''
                  }`}
                >
                  <Icon className="w-5 h-5" />
                </span>
                <span className="w-full px-0.5 text-[9px] leading-none text-center truncate">{item.label}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setShowMoreSheet((prev) => !prev)}
            className={`relative min-w-0 w-full overflow-hidden min-h-[54px] flex flex-col items-center justify-center gap-1 rounded-xl transition-all cursor-pointer active:scale-[0.96] ${
              showMoreSheet || isDrawerTabActive
                ? 'text-emerald-900 dark:text-amber-300 font-bold'
                : 'text-slate-600 dark:text-slate-400 font-medium hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            {(showMoreSheet || isDrawerTabActive) && (
              <span className="absolute top-0.5 w-8 h-[3px] rounded-full bg-gradient-to-r from-emerald-700 via-amber-500 to-emerald-700 dark:from-emerald-400 dark:via-amber-300 dark:to-emerald-400" />
            )}
            <span
              className={`w-11 h-7 rounded-xl flex items-center justify-center transition-colors ${
                showMoreSheet || isDrawerTabActive ? 'bg-emerald-800/12 dark:bg-amber-400/15' : ''
              }`}
            >
              <LayoutGrid className="w-5 h-5" />
            </span>
            <span className="w-full px-0.5 text-[9px] leading-none text-center truncate">
              {isDrawerTabActive ? drawerActiveShortLabel : 'بخش‌ها'}
            </span>
          </button>
        </div>
      </nav>

      {/* Luxury Category Drawer for Mobile Bottom "بخش‌ها" Button */}
      {showMoreSheet && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex items-end bg-black/50 backdrop-blur-xs"
          onClick={() => setShowMoreSheet(false)}
        >
          <div
            className="w-full rounded-t-3xl bg-[var(--luxury-bg)] border-t border-[var(--luxury-border)] p-5 pb-8 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-emerald-900 mx-auto" />
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">بخش‌های رفیقو</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  دسترسی سریع به دسته‌بندی‌های رفیقو
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowMoreSheet(false)}
                aria-label="بستن فهرست"
                className="min-h-[40px] min-w-[40px] rounded-xl border border-[var(--luxury-border)] flex items-center justify-center text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2.5">
              {MORE_DRAWER_TABS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelectTab(item.id);
                      setShowMoreSheet(false);
                    }}
                    className={`w-full min-h-[60px] px-4 py-3 rounded-2xl border flex items-center gap-3.5 text-right transition-all cursor-pointer ${
                      active
                        ? 'border-emerald-700 bg-emerald-800/10 dark:border-amber-400/50 dark:bg-emerald-950/80'
                        : 'border-[var(--luxury-border)] bg-[var(--luxury-surface)]'
                    }`}
                  >
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                        active
                          ? 'bg-emerald-800 text-amber-200 dark:bg-emerald-700'
                          : 'bg-[#F0EEE8] dark:bg-[#0B1312] text-emerald-800 dark:text-emerald-300'
                      }`}
                    >
                      <Icon className="w-5 h-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-bold text-slate-900 dark:text-white">{item.label}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">{item.subtitle}</div>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-3 gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  onOpenDriveMode();
                  setShowMoreSheet(false);
                }}
                className="min-h-[48px] px-2.5 rounded-xl bg-slate-900 dark:bg-[#162724] text-amber-300 border border-amber-400/35 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Car className="w-4 h-4 shrink-0" />
                <span>رانندگی</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowMoreSheet(false);
                  setShowThemeMenu(true);
                }}
                className="min-h-[48px] px-2.5 rounded-xl border border-[#E6E2D8] dark:border-amber-800/50 bg-white dark:bg-[#171512] text-xs font-bold text-slate-800 dark:text-amber-200 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Moon className="w-4 h-4" />
                <span>انتخاب پوسته</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onQuickPlayMorning();
                  setShowMoreSheet(false);
                }}
                className="min-h-[48px] px-2.5 rounded-xl bg-emerald-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Volume2 className="w-4 h-4 text-amber-200 shrink-0" />
                <span>پیام امروز</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {showThemeMenu && (
        <div className="rf-theme-overlay" role="dialog" aria-modal="true" aria-label="انتخاب پوسته" onClick={() => setShowThemeMenu(false)}>
          <div className="rf-theme-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-3 pb-1">
              <div>
                <h3 className="text-lg font-black">انتخاب پوسته رفیقو</h3>
                <p className="text-xs opacity-70 mt-0.5">یک تم انتخاب کنید؛ همان لحظه اعمال می‌شود.</p>
              </div>
              <button type="button" onClick={() => setShowThemeMenu(false)} aria-label="بستن انتخاب پوسته" className="min-h-[44px] min-w-[44px] rounded-full border border-[var(--luxury-border)] flex items-center justify-center cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="mt-4 grid gap-3">
              {APP_THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={theme === t.id}
                  onClick={() => { onSelectTheme(t.id); setShowThemeMenu(false); }}
                  className={`rf-theme-card ${theme === t.id ? 'is-active' : ''}`}
                >
                  <span className="rf-theme-preview" style={{background: `radial-gradient(circle at 82% 12%, ${t.accentColor}66, transparent 55%), radial-gradient(circle at 12% 92%, ${t.secondaryColor}59, transparent 55%), ${t.bgPreview}`}} aria-hidden="true">
                    <span className="absolute right-2.5 top-2.5 block h-2 w-9 rounded-full" style={{background: t.accentColor}} />
                    <span className="absolute right-2.5 top-5 block h-1.5 w-12 rounded-full" style={{background: t.isDark ? 'rgba(255,255,255,.75)' : 'rgba(23,26,46,.55)'}} />
                    <span className="absolute bottom-2.5 right-2.5 flex items-end gap-1">
                      {[7, 12, 9, 15].map((h, i) => (
                        <i key={i} className="block w-1 rounded-full" style={{height: h, background: `linear-gradient(to top, ${t.accentColor}, ${t.secondaryColor})`}} />
                      ))}
                    </span>
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-[15px] font-black leading-6">{t.label}</span>
                    <span className="block text-xs leading-6 opacity-70">{t.hint}</span>
                  </span>
                  {theme === t.id && <span className="shrink-0 rounded-full px-3 py-1 text-[11px] font-black text-white" style={{background: `linear-gradient(135deg, ${t.accentColor}, ${t.secondaryColor})`}}>فعال</span>}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {showIOSGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#121E1C] p-6 border border-[#E6E2D8] dark:border-emerald-950/80 shadow-xl">
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">نصب روی آیفون و آیپد</h3>
            <p className="mt-3 text-sm leading-7 text-slate-600 dark:text-slate-300">
              ۱. دکمه <strong>اشتراک‌گذاری (Share)</strong> را در نوار پایین مرورگر Safari بزنید.
              <br />
              ۲. گزینه <strong>Add to Home Screen</strong> را انتخاب کنید.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-5 w-full min-h-[44px] rounded-xl bg-emerald-800 text-white text-sm font-semibold cursor-pointer"
            >
              متوجه شدم
            </button>
          </div>
        </div>
      )}
    </>
  );
};
