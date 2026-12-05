import React, {useState} from 'react';
import type {AppSettings} from '../types/app';
import {
  AudioLines,
  Car,
  Coins,
  Download,
  HeartHandshake,
  HelpCircle,
  LayoutGrid,
  Megaphone,
  Mic,
  Moon,
  Music2,
  PhoneCall,
  RefreshCw,
  Settings,
  Sun,
  Volume2,
  VolumeX,
  Users,
  X,
} from 'lucide-react';
import {APP_THEMES, getThemeMeta} from '../data/themes';
import {toPersianDigits} from '../data/persianLibrary';
import type {AppTab, DeviceOwner} from '../types/app';
import {usePWAInstall} from '../hooks/usePWAInstall';

interface TopBarProps {
  activeTab: AppTab;
  deviceOwner: DeviceOwner;
  selfName: string;
  assistantName: string;
  theme: AppSettings['theme'];
  coins: number;
  masterSpeakerEnabled: boolean;
  onSelectTheme: (theme: AppSettings['theme']) => void;
  onOpenSponsorReward: () => void;
  onToggleMasterSpeaker: () => void;
  onRefreshApp: () => void;
  onSelectTab: (tab: AppTab) => void;
  onQuickPlayMorning: () => void;
  onOpenDriveMode: () => void;
  onOpenOnboarding?: () => void;
  onSecretLogoTap?: () => void;
}

const DESKTOP_NAV_ITEMS: {id: AppTab; label: string; subtitle: string; icon: React.FC<{className?: string}>}[] = [
  {id: 'today', label: 'خانه', subtitle: 'نمای کلی روز و برنامه‌ها', icon: Sun},
  {id: 'assistant', label: 'دستیار', subtitle: 'گفت‌وگو و فرمان‌های صوتی', icon: Mic},
  {id: 'night', label: 'رسانه', subtitle: 'موسیقی، رادیو و پادکست', icon: Music2},
  {id: 'caller', label: 'تماس‌ها', subtitle: 'اعلام تماس و پیامک', icon: PhoneCall},
];

const MOBILE_PRIMARY_TABS: {id: Exclude<AppTab, 'gratitude' | 'voice' | 'tariffs' | 'admin' | 'sync' | 'family'>; label: string; icon: React.FC<{className?: string}>}[] = [
  {id: 'today', label: 'خانه', icon: Sun},
  {id: 'assistant', label: 'دستیار', icon: Mic},
  {id: 'night', label: 'رسانه', icon: Music2},
  {id: 'caller', label: 'تماس', icon: PhoneCall},
];

const MORE_DRAWER_TABS: {id: AppTab; label: string; subtitle: string; icon: React.FC<{className?: string}>}[] = [
  {id: 'family', label: 'سلامت خانواده', subtitle: 'پرونده سلامت و مراقبت‌های ضروری', icon: Users},
  {id: 'gratitude', label: 'شکرگزاری و انرژی', subtitle: 'دفتر قدردانی و پیام‌های انرژی‌بخش', icon: HeartHandshake},
  {id: 'voice', label: 'کتابخانه صوتی', subtitle: 'صداهای آفلاین و مدیریت فایل‌های صوتی', icon: AudioLines},
  {id: 'sync', label: 'تنظیمات و همگام‌سازی', subtitle: 'اتصال گوشی‌ها، مجوزها و به‌روزرسانی', icon: Settings},
  {id: 'tariffs', label: 'حمایت و تعرفه‌ها', subtitle: 'حمایت از رفیقو و تعرفه تبلیغات', icon: Megaphone},
];

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  deviceOwner: _deviceOwner,
  selfName,
  assistantName,
  theme,
  coins,
  masterSpeakerEnabled,
  onSelectTheme,
  onOpenSponsorReward,
  onToggleMasterSpeaker,
  onRefreshApp,
  onSelectTab,
  onQuickPlayMorning,
  onOpenDriveMode,
  onOpenOnboarding,
  onSecretLogoTap,
}) => {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [showMoreSheet, setShowMoreSheet] = useState(false);
  const [showThemeMenu, setShowThemeMenu] = useState(false);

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
      <header className="refigho-topbar orbit-topbar sticky top-0 z-30 border-b luxury-header backdrop-blur-xl">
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
              <img
                src="/refigho-icon.png"
                alt="لوگوی رفیقو"
                className="w-8 h-8 rounded-xl object-cover shrink-0 shadow-xs"
              />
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

          <nav className="hidden lg:flex order-3 w-full min-w-0 flex-wrap items-center justify-center gap-2 2xl:order-none 2xl:w-auto 2xl:flex-1 refigho-premium-nav" aria-label="ناوبری اصلی">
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
            <button type="button" onClick={() => setShowMoreSheet(true)}
              className="refigho-more-trigger inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-bold"
              aria-expanded={showMoreSheet}>
              <LayoutGrid className="w-4 h-4" /> همه بخش‌ها
            </button>
          </nav>

          <div className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={onOpenSponsorReward}
              title="افزایش سکه رایگان · مشاهده حامی (+۳۰) یا عضویت در اینستاگرام و بله (+۳۰۰ سکه)"
              className="min-h-[40px] px-2.5 sm:px-3 rounded-xl border border-amber-400/55 bg-amber-50/95 dark:bg-amber-950/45 text-amber-800 dark:text-amber-200 flex items-center gap-1.5 text-xs font-extrabold cursor-pointer shrink-0 shadow-xs hover:brightness-95 transition-all"
            >
              <Coins className="w-4 h-4 text-amber-600 dark:text-amber-300 shrink-0" />
              <span className="font-mono-num tabular-nums">{toPersianDigits(coins)}</span>
              <span className="text-[10px] sm:text-[11px] font-extrabold text-emerald-800 dark:text-amber-100 border-r border-amber-400/45 pr-1.5 whitespace-nowrap">
                افزایش سکه +
              </span>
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
              {showThemeMenu && (
                <div className="absolute left-0 top-[calc(100%+10px)] z-[70] w-72 rounded-2xl border border-[var(--luxury-border)] bg-[var(--luxury-surface)] p-2.5 shadow-2xl">
                  <div className="px-2 pb-2 text-xs font-extrabold text-slate-700 dark:text-amber-100">
                    انتخاب پوسته رفیقو (۶ تم کامل)
                  </div>
                  {APP_THEMES.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => { onSelectTheme(t.id); setShowThemeMenu(false); }}
                      className={`w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-right transition-colors cursor-pointer ${theme === t.id ? 'bg-amber-100/80 dark:bg-amber-400/15 ring-1 ring-amber-500/50' : 'hover:bg-slate-100 dark:hover:bg-white/5'}`}
                    >
                      <span className="w-5 h-5 rounded-full shrink-0 border border-black/15 shadow-sm" style={{background: `linear-gradient(135deg, ${t.accentColor}, ${t.secondaryColor})`}} />
                      <span className="flex-1 min-w-0">
                        <span className="block text-xs font-bold text-slate-800 dark:text-slate-100">{t.label}</span>
                        <span className="block text-[10px] text-slate-500 dark:text-slate-400">{t.hint}</span>
                      </span>
                      {theme === t.id && <span className="text-[10px] font-black text-amber-700 dark:text-amber-300">فعال</span>}
                    </button>
                  ))}
                </div>
              )}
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
              className="min-h-[40px] px-2.5 py-2 rounded-xl border border-[var(--luxury-border)] bg-[var(--luxury-surface)] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-emerald-950/40 text-xs font-semibold flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer"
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

      {/* Mobile Clear 5-Slot Thumb Dock */}
      <nav
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 luxury-dock backdrop-blur-xl border-t shadow-[0_-10px_30px_rgba(0,0,0,0.08)] pb-safe"
        aria-label="ناوبری پایین"
      >
        <div className="grid grid-cols-5 items-stretch h-[68px] w-full min-w-0 px-1">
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
          className="fixed inset-0 z-50 flex items-end lg:items-center lg:justify-center bg-black/55 backdrop-blur-md p-0 lg:p-6"
          onClick={() => setShowMoreSheet(false)}
        >
          <div
            className="w-full lg:max-w-3xl max-h-[88dvh] overflow-y-auto rounded-t-3xl lg:rounded-3xl bg-[var(--luxury-bg)] border border-[var(--luxury-border)] p-5 sm:p-7 pb-8 space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-12 h-1.5 rounded-full bg-slate-300 dark:bg-emerald-900 mx-auto lg:hidden" />
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-black tracking-tight text-slate-900 dark:text-white">دنیای رفیقو</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  همه قابلیت‌ها، مرتب و دسته‌بندی‌شده در یک جا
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                    className={`w-full min-h-[76px] px-4 py-3 rounded-2xl border flex items-center gap-3.5 text-right transition-all cursor-pointer hover:-translate-y-0.5 hover:shadow-lg ${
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
