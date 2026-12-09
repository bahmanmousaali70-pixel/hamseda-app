import React, {useEffect, useState} from 'react';
import {SectionHelp} from './SectionHelp';
import {
  CalendarClock,
  CheckCircle2,
  Crown,
  Edit3,
  Eye,
  ExternalLink,
  Loader2,
  Lock,
  LogOut,
  MousePointerClick,
  Pause,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {toPersianDigits} from '../data/persianLibrary';
import {
  ADMIN_EMAIL,
  auth,
  isVerifiedAdminUser,
  onAuthStateChanged,
  signInAdminWithGoogle,
  signOutAdminToAnonymous,
  type User,
} from '../services/firebaseClient';
import {
  createSponsorAd,
  DEFAULT_AD_DURATION_SECONDS,
  deleteSponsorAd,
  formatSponsorErrorFa,
  isSponsorAdLive,
  normalizeSponsorUrlInput,
  sanitizeHttpUrl,
  SPONSOR_PACKAGE_PRESETS,
  subscribeAllSponsorAdsAdmin,
  updateSponsorAd,
  DEFAULT_SPONSOR_PRICING,
  formatSponsorPriceLabel,
  saveSponsorPricing,
  subscribeSponsorPricing,
  DEFAULT_SPONSOR_PLACEMENTS,
  saveSponsorPlacementSettings,
  subscribeSponsorPlacementSettings,
} from '../services/sponsorAdsService';
import type {SponsorPlacementSettings} from '../services/sponsorAdsService';
import type {SponsorAdItem, SponsorPackageTier, SponsorAdPlacement} from '../types/app';
import type {SponsorPricing} from '../services/sponsorAdsService';

interface SponsorAdminPanelProps {
  onStatusToast: (msg: string) => void;
  onPreviewAd?: (ad: SponsorAdItem) => void;
}

const PACKAGE_TIER_ORDER: SponsorPackageTier[] = ['starter', 'standard', 'featured', 'exclusive'];

function getDaysRemainingLabel(ad: SponsorAdItem): {text: string; expired: boolean} {
  if (!ad.expiresAt || ad.expiresAt <= 0) {
    return {text: 'بدون تاریخ انقضا', expired: false};
  }
  const diffMs = ad.expiresAt - Date.now();
  if (diffMs <= 0) {
    return {text: 'منقضی شده', expired: true};
  }
  const days = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
  return {text: `${toPersianDigits(days)} روز مانده`, expired: false};
}

export const SponsorAdminPanel: React.FC<SponsorAdminPanelProps> = ({onStatusToast, onPreviewAd}) => {
  const [currentUser, setCurrentUser] = useState<User | null>(auth.currentUser);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [ads, setAds] = useState<SponsorAdItem[]>([]);
  const [loadingAds, setLoadingAds] = useState(false);
  const [sponsorPricing, setSponsorPricing] = useState<SponsorPricing>(DEFAULT_SPONSOR_PRICING);
  const [pricingSaving, setPricingSaving] = useState(false);
  const [placements, setPlacements] = useState<SponsorPlacementSettings>(DEFAULT_SPONSOR_PLACEMENTS);
  const [placementsSaving, setPlacementsSaving] = useState(false);

  // Ad Form State
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [linkUrl, setLinkUrl] = useState('https://');
  const [packageTier, setPackageTier] = useState<SponsorPackageTier>('standard');
  const [placement, setPlacement] = useState<SponsorAdPlacement>('today');
  const [priority, setPriority] = useState<number>(SPONSOR_PACKAGE_PRESETS.standard.priority);
  const [durationDays, setDurationDays] = useState<number>(7);
  const [bannerWidth, setBannerWidth] = useState<number>(100);
  const [bannerHeight, setBannerHeight] = useState<number>(160);
  const [brandLabel, setBrandLabel] = useState('');
  const [recalculateExpiryOnSave, setRecalculateExpiryOnSave] = useState(true);
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formFeedback, setFormFeedback] = useState<{type: 'error' | 'success'; text: string} | null>(null);
  const [previewImgStatus, setPreviewImgStatus] = useState<'idle' | 'ok' | 'broken'>('idle');

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setCurrentUser(u);
    });
    return () => unsub();
  }, []);

  const isAdmin = isVerifiedAdminUser(currentUser);

  useEffect(() => {
    if (!isAdmin) {
      setAds([]);
      return;
    }
    setLoadingAds(true);
    const unsub = subscribeAllSponsorAdsAdmin(
      (list) => {
        setAds(list);
        setLoadingAds(false);
      },
      (msg) => {
        setLoadingAds(false);
        onStatusToast(msg);
      }
    );
    return () => unsub();
  }, [isAdmin, onStatusToast]);

  useEffect(() => {
    if (!isAdmin) return;
    const unsubPricing = subscribeSponsorPricing(setSponsorPricing, onStatusToast);
    const unsubPlacements = subscribeSponsorPlacementSettings(setPlacements, onStatusToast);
    return () => { unsubPricing(); unsubPlacements(); };
  }, [isAdmin, onStatusToast]);

  const handleSavePlacements = async () => {
    setPlacementsSaving(true);
    try {
      const syncedForEveryone = await saveSponsorPlacementSettings(placements);
      onStatusToast(syncedForEveryone
        ? 'جایگاه و اندازه بنر برای همه کاربران ذخیره شد.'
        : 'جایگاه تبلیغ برای همه ذخیره شد؛ اندازه بنر فعلاً روی همین گوشی ذخیره شده است. برای همگام‌سازی اندازه در همه گوشی‌ها، قوانین فایربیس باید به‌روزرسانی شوند.');
    } catch (error) {
      onStatusToast(formatSponsorErrorFa(error, 'ذخیره تنظیمات تبلیغات ناموفق بود.'));
    } finally {
      setPlacementsSaving(false);
    }
  };

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setDescription('');
    setImageUrl('');
    setLinkUrl('https://');
    setPackageTier('standard');
    setPlacement('today');
    setPriority(SPONSOR_PACKAGE_PRESETS.standard.priority);
    setDurationDays(7);
    setBannerWidth(100);
    setBannerHeight(160);
    setBrandLabel('');
    setRecalculateExpiryOnSave(true);
    setActive(true);
    setPreviewImgStatus('idle');
  };

  const applyPackagePreset = (tier: SponsorPackageTier) => {
    const preset = SPONSOR_PACKAGE_PRESETS[tier];
    setPackageTier(tier);
    setDurationDays(sponsorPricing[tier]?.durationDays ?? preset.durationDays);
    setPriority(preset.priority);
    setRecalculateExpiryOnSave(true);
  };

  const handleSaveSponsorPricing = async () => {
    const values = Object.values(sponsorPricing);
    if (values.some((value) =>
      !Number.isFinite(value.price) || value.price < 1000 || value.price > 1000000000 ||
      !Number.isFinite(value.durationDays) || value.durationDays < 0 || value.durationDays > 365 ||
      !value.displayTitle.trim() || value.displayTitle.length > 60
    )) {
      onStatusToast('قیمت هر تعرفه باید بین ۱٬۰۰۰ تا ۱٬۰۰۰٬۰۰۰٬۰۰۰ تومان و مدت آن بین صفر تا ۳۶۵ روز باشد.');
      return;
    }
    setPricingSaving(true);
    try {
      await saveSponsorPricing(sponsorPricing);
      onStatusToast('قیمت و مدت تعرفه‌ها روی این دستگاه ذخیره شد. برای تغییر مبلغ پرداخت واقعی، قیمت محصول متناظر را هم در پنل مایکت تغییر بده.');
    } catch (error) {
      onStatusToast(formatSponsorErrorFa(error, 'ذخیره تعرفه‌ها ناموفق بود.'));
    } finally {
      setPricingSaving(false);
    }
  };

  const handleGoogleAdminLogin = async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await signInAdminWithGoogle();
      onStatusToast('ورود مدیر با حساب گوگل تایید شد. پنل مدیریت اسپانسر فعال گردید.');
    } catch (err) {
      const code = (err as {code?: string})?.code;
      let msg = err instanceof Error ? err.message : 'ورود ادمین تایید نشد.';
      if (code === 'auth/popup-closed-by-user') {
        msg = 'پنجره ورود گوگل بسته شد.';
      } else if (code === 'auth/popup-blocked') {
        msg = 'مرورگر پنجره ورود گوگل را مسدود کرد؛ لطفاً اجازه پاپ‌آپ بدهید یا صفحه را در مرورگر کروم باز کنید.';
      } else if (code === 'auth/unauthorized-domain') {
        const origin = typeof window !== 'undefined' ? window.location.origin : '';
        msg = `دامنه فعلی (${origin}) در فهرست Authorized Domains فایربیس ثبت نشده است.`;
      }
      setAuthError(msg);
      onStatusToast(msg);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleAdminSignOut = async () => {
    setAuthBusy(true);
    try {
      await signOutAdminToAnonymous();
      resetForm();
      setFormFeedback(null);
      onStatusToast('خروج از حالت مدیریت انجام شد؛ دستگاه به حالت عادی برگشت.');
    } catch {
      onStatusToast('خطا در خروج از پنل مدیریت.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSaveAd = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormFeedback(null);
    const cleanTitle = title.trim();
    const cleanDesc = description.trim();
    if (cleanTitle.length < 2 || cleanDesc.length < 2) {
      const msg = 'لطفاً عنوان برند و متن معرفی (حداقل ۲ حرف) را وارد کنید.';
      setFormFeedback({type: 'error', text: msg});
      onStatusToast(msg);
      return;
    }

    const normalizedLink = normalizeSponsorUrlInput(linkUrl);
    const safeLink = sanitizeHttpUrl(normalizedLink);
    if (!safeLink) {
      const msg = 'لینک مقصد معتبر نیست؛ مثلاً بنویسید: https://tapnfc.ir';
      setFormFeedback({type: 'error', text: msg});
      onStatusToast(msg);
      return;
    }

    const normalizedImg = normalizeSponsorUrlInput(imageUrl);
    const safeImg = normalizedImg ? sanitizeHttpUrl(normalizedImg) : '';
    if (normalizedImg && !safeImg) {
      const msg = 'لینک تصویر بنر نامعتبر است؛ اگر تصویر ندارید این فیلد را خالی بگذارید یا آدرس https://... بگذارید.';
      setFormFeedback({type: 'error', text: msg});
      onStatusToast(msg);
      return;
    }

    const cleanDays = Math.max(0, Math.min(365, Math.round(durationDays || 0)));
    const nextExpiresAt = cleanDays > 0 ? Date.now() + cleanDays * 24 * 60 * 60 * 1000 : 0;

    setSaving(true);
    try {
      if (editingId) {
        await updateSponsorAd(editingId, {
          title: cleanTitle,
          description: cleanDesc,
          imageUrl: safeImg || '',
          linkUrl: safeLink,
          durationSeconds: DEFAULT_AD_DURATION_SECONDS,
          rewardCoins: 0,
          packageTier,
          placement,
          priority,
          durationDays: cleanDays,
          ...(recalculateExpiryOnSave ? {expiresAt: nextExpiresAt} : {}),
          brandLabel: brandLabel.trim(),
          bannerWidth,
          bannerHeight,
          active,
        });
        const msg = `تغییرات بنر «${cleanTitle}» ذخیره شد و فوراً برای کاربران فعال است.`;
        setFormFeedback({type: 'success', text: msg});
        onStatusToast(msg);
      } else {
        await createSponsorAd({
          title: cleanTitle,
          description: cleanDesc,
          imageUrl: safeImg || '',
          linkUrl: safeLink,
          durationSeconds: DEFAULT_AD_DURATION_SECONDS,
          rewardCoins: 0,
          packageTier,
          placement,
          priority,
          durationDays: cleanDays,
          expiresAt: nextExpiresAt,
          brandLabel: brandLabel.trim(),
          bannerWidth,
          bannerHeight,
          active,
        });
        const msg = `بنر «${cleanTitle}» (${SPONSOR_PACKAGE_PRESETS[packageTier].shortLabel}) ثبت و منتشر شد!`;
        setFormFeedback({type: 'success', text: msg});
        onStatusToast(msg);
      }
      resetForm();
    } catch (err) {
      const readable = formatSponsorErrorFa(err, 'خطا در ذخیره آگهی اسپانسر.');
      setFormFeedback({type: 'error', text: readable});
      onStatusToast(readable);
    } finally {
      setSaving(false);
    }
  };

  const startEditing = (ad: SponsorAdItem) => {
    setEditingId(ad.id);
    setTitle(ad.title);
    setDescription(ad.description);
    setImageUrl(ad.imageUrl);
    setLinkUrl(ad.linkUrl);
    setPackageTier(ad.packageTier ?? 'standard');
    setPlacement(ad.placement ?? 'today');
    setPriority(ad.priority ?? SPONSOR_PACKAGE_PRESETS[ad.packageTier ?? 'standard'].priority);
    setDurationDays(ad.durationDays ?? 0);
    setBannerWidth(ad.bannerWidth ?? 100);
    setBannerHeight(ad.bannerHeight ?? 160);
    setBrandLabel(ad.brandLabel ?? '');
    setRecalculateExpiryOnSave(false);
    setActive(ad.active);
    setFormFeedback(null);
  };

  const handleToggleActive = async (ad: SponsorAdItem) => {
    try {
      await updateSponsorAd(ad.id, {active: !ad.active});
      onStatusToast(ad.active ? 'آگهی متوقف شد.' : 'آگهی فعال شد.');
    } catch (err) {
      onStatusToast(formatSponsorErrorFa(err, 'خطا در تغییر وضعیت آگهی.'));
    }
  };

  const handleExtendDays = async (ad: SponsorAdItem, extraDays = 30) => {
    try {
      const baseMs = ad.expiresAt && ad.expiresAt > Date.now() ? ad.expiresAt : Date.now();
      const nextExp = baseMs + extraDays * 24 * 60 * 60 * 1000;
      const nextDurationDays = Math.min(365, (ad.durationDays || 0) + extraDays);
      await updateSponsorAd(ad.id, {
        expiresAt: nextExp,
        durationDays: nextDurationDays,
        active: true,
      });
      onStatusToast(`مدت نمایش «${ad.title}» به میزان ${toPersianDigits(extraDays)} روز تمدید شد.`);
    } catch (err) {
      onStatusToast(formatSponsorErrorFa(err, 'خطا در تمدید قرارداد آگهی.'));
    }
  };

  const handleResetStats = async (ad: SponsorAdItem) => {
    try {
      await updateSponsorAd(ad.id, {impressions: 0, clicks: 0});
      onStatusToast(`آمار بازدید و کلیک «${ad.title}» صفر شد.`);
    } catch (err) {
      onStatusToast(formatSponsorErrorFa(err, 'خطا در صفر کردن آمار آگهی.'));
    }
  };

  const handleDelete = async (ad: SponsorAdItem) => {
    try {
      await deleteSponsorAd(ad.id);
      if (editingId === ad.id) resetForm();
      onStatusToast('آگهی حذف شد.');
    } catch (err) {
      onStatusToast(formatSponsorErrorFa(err, 'خطا در حذف آگهی.'));
    }
  };

  const liveExclusiveAd = ads.find((a) => isSponsorAdLive(a) && a.packageTier === 'exclusive');

  return (
    <section className="luxury-card p-6 sm:p-7 space-y-5 border border-amber-400/35">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold text-amber-700 dark:text-amber-300">
            <ShieldCheck className="w-4 h-4" />
            <span>مدیریت امن تبلیغات اسپانسری (محافظت‌شده در قوانین ابری Firebase)</span>
          </div>
          <h2 className="mt-1 text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
            پنل اختصاصی ثبت، زمان‌بندی، اولویت و اسپانسر انحصاری
          </h2>
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={handleAdminSignOut}
            disabled={authBusy}
            className="min-h-[42px] px-4 rounded-xl border border-[var(--luxury-border)] bg-[var(--luxury-subtle)] text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-2 cursor-pointer self-start"
          >
            <LogOut className="w-4 h-4" />
            <span>خروج ادمین</span>
          </button>
        )}
      </div>

      {!isAdmin ? (
        <div className="space-y-3">
          <div className="rounded-2xl luxury-surface-subtle p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                <Lock className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <div className="text-sm font-bold text-slate-900 dark:text-white">
                  دسترسی صرفاً برای مالک اصلی رفیقو
                </div>
                <p className="text-xs leading-6 text-slate-600 dark:text-slate-300">
                  بدون رمز ثابت در کد؛ امنیت نوشتن و ویرایش تبلیغات مستقیماً روی سرور فایربیس فقط برای ایمیل تاییدشده{' '}
                  <span className="font-mono-num font-bold" dir="ltr">
                    {ADMIN_EMAIL}
                  </span>{' '}
                  قفل شده است.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleGoogleAdminLogin}
              disabled={authBusy}
              className="min-h-[46px] px-5 rounded-xl bg-emerald-800 hover:bg-emerald-900 dark:bg-emerald-600 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shrink-0 cursor-pointer disabled:opacity-60"
            >
              {authBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
              <span>ورود ادمین با گوگل</span>
            </button>
          </div>

          {authError && (
            <div className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs leading-6 text-rose-800 dark:text-rose-200">
              {authError}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="flex items-center gap-2 font-bold text-emerald-900 dark:text-emerald-200">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>نشست ادمین تایید شد ({currentUser?.email})</span>
            </span>
            <span className="text-emerald-700 dark:text-emerald-300 font-bold">
              {toPersianDigits(ads.filter((a) => isSponsorAdLive(a)).length)} آگهی در حال نمایش
            </span>
          </div>

          <section className="rounded-2xl luxury-surface-subtle p-4 sm:p-5 space-y-2">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">روند دریافت سفارش‌های تبلیغاتی</h3>
            <p className="text-xs leading-6 text-slate-600 dark:text-slate-300">پس از پرداخت مایکت، خریدار پیش‌نویس ایمیل را به نشانی زیر ارسال می‌کند. پیش از شروع تبلیغ، شماره سفارش و پرداخت را در پنل مایکت بررسی کن؛ سپس از همین پنل آگهی را بساز، زمان‌بندی کن، فعال یا متوقف کن و آمارش را مدیریت کن.</p>
            <a href="mailto:bahman.mousaali70@gmail.com" className="inline-flex text-sm font-bold text-amber-700 dark:text-amber-300" dir="ltr">bahman.mousaali70@gmail.com</a>
          </section>

          {liveExclusiveAd && (
            <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/70 px-4 py-3 flex items-start gap-2.5 text-xs leading-6 text-amber-900 dark:text-amber-200">
              <Crown className="w-4 h-4 shrink-0 mt-1 text-amber-600 dark:text-amber-300" />
              <div>
                <strong>حالت اسپانسر انحصاری فعال است:</strong> برند{' '}
                <strong>{liveExclusiveAd.brandLabel?.trim() || liveExclusiveAd.title}</strong> هم‌اکنون در فوتر تمام کاربران نمایش داده می‌شود و سایر آگهی‌های رقیب تا پایان این قرارداد پنهان شده‌اند.
              </div>
            </div>
          )}

          import React, {useEffect, useState} from 'react';
import {SectionHelp} from './SectionHelp';
import {
  CalendarClock,
  CheckCircle2,
  Crown,
  Edit3,
  Eye,
  ExternalLink,
  Loader2,
  Lock,
  LogOut,
  MousePointerClick,
  Pause,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {toPersianDigits} from '../data/persianLibrary';
import {
  ADMIN_EMAIL,
  auth,
  isVerifiedAdminUser,
  onAuthStateChanged,
  signInAdminWithGoogle,
  signOutAdminToAnonymous,
  type User,
} from '../services/firebaseClient';
import {
  createSponsorAd,
  DEFAULT_AD_DURATION_SECONDS,
  deleteSponsorAd,
  formatSponsorErrorFa,
  isSponsorAdLive,
  normalizeSponsorUrlInput,
  sanitizeHttpUrl,
  SPONSOR_PACKAGE_PRESETS,
  subscribeAllSponsorAdsAdmin,
  updateSponsorAd,
  DEFAULT_SPONSOR_PRICING,
  formatSponsorPriceLabel,
  saveSponsorPricing,
  subscribeSponsorPricing,
  DEFAULT_SPONSOR_PLACEMENTS,
  saveSponsorPlacementSettings,
  subscribeSponsorPlacementSettings,
} from '../services/sponsorAdsService';
import type {SponsorPlacementSettings} from '../services/sponsorAdsService';
import type {SponsorAdItem, SponsorPackageTier, SponsorAdPlacement} from '../types/app';
import type {SponsorPricing} from '../services/sponsorAdsService';

interface SponsorAdminPanelProps {
  onStatusToast: (msg: string) => void;
  onPreviewAd?: (ad: SponsorAdItem) => void;
}

const PACKAGE_TIER_ORDER: SponsorPackageTier[] = ['starter', 'standard', 'featured', 'exclusive'];

function getDaysRemainingLabel(ad: SponsorAdItem): {text: string; expired: boolean} {
  if (!ad.expiresAt || ad.expiresAt <= 0) {
    return {text: 'بدون تاریخ انقضا', expired: false};
  }
  const diffMs = ad.expiresAt - Date.now();
  if (diffMs <= 0) {
    return {text: 'منقضی شده', expired: true};
  }
  const days = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
  return {text: `${toPersianDigits(days)} روز مانده`, expired: false};
}

export const SponsorAdminPanel: React.FC<SponsorAdminPanelProps> = ({onStatusToast, onPreviewAd}) => {
  const [currentUser, setCurrentUser] = useState<User | null>(auth.currentUser);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [ads, setAds] = useState<SponsorAdItem[]>([]);
  const [loadingAds, setLoadingAds] = useState(false);
  const [sponsorPricing, setSponsorPricing] = useState<SponsorPricing>(DEFAULT_SPONSOR_PRICING);
  const [pricingSaving, setPricingSaving] = useState(false);
  const [placements, setPlacements] = useState<SponsorPlacementSettings>(DEFAULT_SPONSOR_PLACEMENTS);
  const [placementsSaving, setPlacementsSaving] = useState(false);

  // Ad Form State
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [linkUrl, setLinkUrl] = useState('https://');
  const [packageTier, setPackageTier] = useState<SponsorPackageTier>('standard');
  const [placement, setPlacement] = useState<SponsorAdPlacement>('today');
  const [priority, setPriority] = useState<number>(SPONSOR_PACKAGE_PRESETS.standard.priority);
  const [durationDays, setDurationDays] = useState<number>(7);
  const [bannerWidth, setBannerWidth] = useState<number>(100);
  const [bannerHeight, setBannerHeight] = useState<number>(160);
  const [brandLabel, setBrandLabel] = useState('');
  const [recalculateExpiryOnSave, setRecalculateExpiryOnSave] = useState(true);
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formFeedback, setFormFeedback] = useState<{type: 'error' | 'success'; text: string} | null>(null);
  const [previewImgStatus, setPreviewImgStatus] = useState<'idle' | 'ok' | 'broken'>('idle');

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setCurrentUser(u);
    });
    return () => unsub();
  }, []);

  const isAdmin = isVerifiedAdminUser(currentUser);

  useEffect(() => {
    if (!isAdmin) {
      setAds([]);
      return;
    }
    setLoadingAds(true);
    const unsub = subscribeAllSponsorAdsAdmin(
      (list) => {
        setAds(list);
        setLoadingAds(false);
      },
      (msg) => {
        setLoadingAds(false);
        onStatusToast(msg);
      }
    );
    return () => unsub();
  }, [isAdmin, onStatusToast]);

  useEffect(() => {
    if (!isAdmin) return;
    const unsubPricing = subscribeSponsorPricing(setSponsorPricing, onStatusToast);
    const unsubPlacements = subscribeSponsorPlacementSettings(setPlacements, onStatusToast);
    return () => { unsubPricing(); unsubPlacements(); };
  }, [isAdmin, onStatusToast]);

  const handleSavePlacements = async () => {
    setPlacementsSaving(true);
    try {
      const syncedForEveryone = await saveSponsorPlacementSettings(placements);
      onStatusToast(syncedForEveryone
        ? 'جایگاه و اندازه بنر برای همه کاربران ذخیره شد.'
        : 'جایگاه تبلیغ برای همه ذخیره شد؛ اندازه بنر فعلاً روی همین گوشی ذخیره شده است. برای همگام‌سازی اندازه در همه گوشی‌ها، قوانین فایربیس باید به‌روزرسانی شوند.');
    } catch (error) {
      onStatusToast(formatSponsorErrorFa(error, 'ذخیره تنظیمات تبلیغات ناموفق بود.'));
    } finally {
      setPlacementsSaving(false);
    }
  };

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setDescription('');
    setImageUrl('');
    setLinkUrl('https://');
    setPackageTier('standard');
    setPlacement('today');
    setPriority(SPONSOR_PACKAGE_PRESETS.standard.priority);
    setDurationDays(7);
    setBannerWidth(100);
    setBannerHeight(160);
    setBrandLabel('');
    setRecalculateExpiryOnSave(true);
    setActive(true);
    setPreviewImgStatus('idle');
  };

  const applyPackagePreset = (tier: SponsorPackageTier) => {
    const preset = SPONSOR_PACKAGE_PRESETS[tier];
    setPackageTier(tier);
    setDurationDays(sponsorPricing[tier]?.durationDays ?? preset.durationDays);
    setPriority(preset.priority);
    setRecalculateExpiryOnSave(true);
  };

  const handleSaveSponsorPricing = async () => {
    const values = Object.values(sponsorPricing);
    if (values.some((value) =>
      !Number.isFinite(value.price) || value.price < 1000 || value.price > 1000000000 ||
      !Number.isFinite(value.durationDays) || value.durationDays < 0 || value.durationDays > 365 ||
      !value.displayTitle.trim() || value.displayTitle.length > 60
    )) {
      onStatusToast('قیمت هر تعرفه باید بین ۱٬۰۰۰ تا ۱٬۰۰۰٬۰۰۰٬۰۰۰ تومان و مدت آن بین صفر تا ۳۶۵ روز باشد.');
      return;
    }
    setPricingSaving(true);
    try {
      await saveSponsorPricing(sponsorPricing);
      onStatusToast('قیمت و مدت تعرفه‌ها روی این دستگاه ذخیره شد. برای تغییر مبلغ پرداخت واقعی، قیمت محصول متناظر را هم در پنل مایکت تغییر بده.');
    } catch (error) {
      onStatusToast(formatSponsorErrorFa(error, 'ذخیره تعرفه‌ها ناموفق بود.'));
    } finally {
      setPricingSaving(false);
    }
  };

  const handleGoogleAdminLogin = async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await signInAdminWithGoogle();
      onStatusToast('ورود مدیر با حساب گوگل تایید شد. پنل مدیریت اسپانسر فعال گردید.');
    } catch (err) {
      const code = (err as {code?: string})?.code;
      let msg = err instanceof Error ? err.message : 'ورود ادمین تایید نشد.';
      if (code === 'auth/popup-closed-by-user') {
        msg = 'پنجره ورود گوگل بسته شد.';
      } else if (code === 'auth/popup-blocked') {
        msg = 'مرورگر پنجره ورود گوگل را مسدود کرد؛ لطفاً اجازه پاپ‌آپ بدهید یا صفحه را در مرورگر کروم باز کنید.';
      } else if (code === 'auth/unauthorized-domain') {
        const origin = typeof window !== 'undefined' ? window.location.origin : '';
        msg = `دامنه فعلی (${origin}) در فهرست Authorized Domains فایربیس ثبت نشده است.`;
      }
      setAuthError(msg);
      onStatusToast(msg);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleAdminSignOut = async () => {
    setAuthBusy(true);
    try {
      await signOutAdminToAnonymous();
      resetForm();
      setFormFeedback(null);
      onStatusToast('خروج از حالت مدیریت انجام شد؛ دستگاه به حالت عادی برگشت.');
    } catch {
      onStatusToast('خطا در خروج از پنل مدیریت.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSaveAd = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormFeedback(null);
    const cleanTitle = title.trim();
    const cleanDesc = description.trim();
    if (cleanTitle.length < 2 || cleanDesc.length < 2) {
      const msg = 'لطفاً عنوان برند و متن معرفی (حداقل ۲ حرف) را وارد کنید.';
      setFormFeedback({type: 'error', text: msg});
      onStatusToast(msg);
      return;
    }

    const normalizedLink = normalizeSponsorUrlInput(linkUrl);
    const safeLink = sanitizeHttpUrl(normalizedLink);
    if (!safeLink) {
      const msg = 'لینک مقصد معتبر نیست؛ مثلاً بنویسید: https://tapnfc.ir';
      setFormFeedback({type: 'error', text: msg});
      onStatusToast(msg);
      return;
    }

    const normalizedImg = normalizeSponsorUrlInput(imageUrl);
    const safeImg = normalizedImg ? sanitizeHttpUrl(normalizedImg) : '';
    if (normalizedImg && !safeImg) {
      const msg = 'لینک تصویر بنر نامعتبر است؛ اگر تصویر ندارید این فیلد را خالی بگذارید یا آدرس https://... بگذارید.';
      setFormFeedback({type: 'error', text: msg});
      onStatusToast(msg);
      return;
    }

    const cleanDays = Math.max(0, Math.min(365, Math.round(durationDays || 0)));
    const nextExpiresAt = cleanDays > 0 ? Date.now() + cleanDays * 24 * 60 * 60 * 1000 : 0;

    setSaving(true);
    try {
      if (editingId) {
        await updateSponsorAd(editingId, {
          title: cleanTitle,
          description: cleanDesc,
          imageUrl: safeImg || '',
          linkUrl: safeLink,
          durationSeconds: DEFAULT_AD_DURATION_SECONDS,
          rewardCoins: 0,
          packageTier,
          placement,
          priority,
          durationDays: cleanDays,
          ...(recalculateExpiryOnSave ? {expiresAt: nextExpiresAt} : {}),
          brandLabel: brandLabel.trim(),
          bannerWidth,
          bannerHeight,
          active,
        });
        const msg = `تغییرات بنر «${cleanTitle}» ذخیره شد و فوراً برای کاربران فعال است.`;
        setFormFeedback({type: 'success', text: msg});
        onStatusToast(msg);
      } else {
        await createSponsorAd({
          title: cleanTitle,
          description: cleanDesc,
          imageUrl: safeImg || '',
          linkUrl: safeLink,
          durationSeconds: DEFAULT_AD_DURATION_SECONDS,
          rewardCoins: 0,
          packageTier,
          placement,
          priority,
          durationDays: cleanDays,
          expiresAt: nextExpiresAt,
          brandLabel: brandLabel.trim(),
          bannerWidth,
          bannerHeight,
          active,
        });
        const msg = `بنر «${cleanTitle}» (${SPONSOR_PACKAGE_PRESETS[packageTier].shortLabel}) ثبت و منتشر شد!`;
        setFormFeedback({type: 'success', text: msg});
        onStatusToast(msg);
      }
      resetForm();
    } catch (err) {
      const readable = formatSponsorErrorFa(err, 'خطا در ذخیره آگهی اسپانسر.');
      setFormFeedback({type: 'error', text: readable});
      onStatusToast(readable);
    } finally {
      setSaving(false);
    }
  };

  const startEditing = (ad: SponsorAdItem) => {
    setEditingId(ad.id);
    setTitle(ad.title);
    setDescription(ad.description);
    setImageUrl(ad.imageUrl);
    setLinkUrl(ad.linkUrl);
    setPackageTier(ad.packageTier ?? 'standard');
    setPlacement(ad.placement ?? 'today');
    setPriority(ad.priority ?? SPONSOR_PACKAGE_PRESETS[ad.packageTier ?? 'standard'].priority);
    setDurationDays(ad.durationDays ?? 0);
    setBannerWidth(ad.bannerWidth ?? 100);
    setBannerHeight(ad.bannerHeight ?? 160);
    setBrandLabel(ad.brandLabel ?? '');
    setRecalculateExpiryOnSave(false);
    setActive(ad.active);
    setFormFeedback(null);
  };

  const handleToggleActive = async (ad: SponsorAdItem) => {
    try {
      await updateSponsorAd(ad.id, {active: !ad.active});
      onStatusToast(ad.active ? 'آگهی متوقف شد.' : 'آگهی فعال شد.');
    } catch (err) {
      onStatusToast(formatSponsorErrorFa(err, 'خطا در تغییر وضعیت آگهی.'));
    }
  };

  const handleExtendDays = async (ad: SponsorAdItem, extraDays = 30) => {
    try {
      const baseMs = ad.expiresAt && ad.expiresAt > Date.now() ? ad.expiresAt : Date.now();
      const nextExp = baseMs + extraDays * 24 * 60 * 60 * 1000;
      const nextDurationDays = Math.min(365, (ad.durationDays || 0) + extraDays);
      await updateSponsorAd(ad.id, {
        expiresAt: nextExp,
        durationDays: nextDurationDays,
        active: true,
      });
      onStatusToast(`مدت نمایش «${ad.title}» به میزان ${toPersianDigits(extraDays)} روز تمدید شد.`);
    } catch (err) {
      onStatusToast(formatSponsorErrorFa(err, 'خطا در تمدید قرارداد آگهی.'));
    }
  };

  const handleResetStats = async (ad: SponsorAdItem) => {
    try {
      await updateSponsorAd(ad.id, {impressions: 0, clicks: 0});
      onStatusToast(`آمار بازدید و کلیک «${ad.title}» صفر شد.`);
    } catch (err) {
      onStatusToast(formatSponsorErrorFa(err, 'خطا در صفر کردن آمار آگهی.'));
    }
  };

  const handleDelete = async (ad: SponsorAdItem) => {
    try {
      await deleteSponsorAd(ad.id);
      if (editingId === ad.id) resetForm();
      onStatusToast('آگهی حذف شد.');
    } catch (err) {
      onStatusToast(formatSponsorErrorFa(err, 'خطا در حذف آگهی.'));
    }
  };

  const liveExclusiveAd = ads.find((a) => isSponsorAdLive(a) && a.packageTier === 'exclusive');

  return (
    <section className="luxury-card p-6 sm:p-7 space-y-5 border border-amber-400/35">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold text-amber-700 dark:text-amber-300">
            <ShieldCheck className="w-4 h-4" />
            <span>مدیریت امن تبلیغات اسپانسری (محافظت‌شده در قوانین ابری Firebase)</span>
          </div>
          <h2 className="mt-1 text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
            پنل اختصاصی ثبت، زمان‌بندی، اولویت و اسپانسر انحصاری
          </h2>
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={handleAdminSignOut}
            disabled={authBusy}
            className="min-h-[42px] px-4 rounded-xl border border-[var(--luxury-border)] bg-[var(--luxury-subtle)] text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-2 cursor-pointer self-start"
          >
            <LogOut className="w-4 h-4" />
            <span>خروج ادمین</span>
          </button>
        )}
      </div>

      {!isAdmin ? (
        <div className="space-y-3">
          <div className="rounded-2xl luxury-surface-subtle p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                <Lock className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <div className="text-sm font-bold text-slate-900 dark:text-white">
                  دسترسی صرفاً برای مالک اصلی رفیقو
                </div>
                <p className="text-xs leading-6 text-slate-600 dark:text-slate-300">
                  بدون رمز ثابت در کد؛ امنیت نوشتن و ویرایش تبلیغات مستقیماً روی سرور فایربیس فقط برای ایمیل تاییدشده{' '}
                  <span className="font-mono-num font-bold" dir="ltr">
                    {ADMIN_EMAIL}
                  </span>{' '}
                  قفل شده است.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleGoogleAdminLogin}
              disabled={authBusy}
              className="min-h-[46px] px-5 rounded-xl bg-emerald-800 hover:bg-emerald-900 dark:bg-emerald-600 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shrink-0 cursor-pointer disabled:opacity-60"
            >
              {authBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
              <span>ورود ادمین با گوگل</span>
            </button>
          </div>

          {authError && (
            <div className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs leading-6 text-rose-800 dark:text-rose-200">
              {authError}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="flex items-center gap-2 font-bold text-emerald-900 dark:text-emerald-200">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>نشست ادمین تایید شد ({currentUser?.email})</span>
            </span>
            <span className="text-emerald-700 dark:text-emerald-300 font-bold">
              {toPersianDigits(ads.filter((a) => isSponsorAdLive(a)).length)} آگهی در حال نمایش
            </span>
          </div>

          <section className="rounded-2xl luxury-surface-subtle p-4 sm:p-5 space-y-2">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">روند دریافت سفارش‌های تبلیغاتی</h3>
            <p className="text-xs leading-6 text-slate-600 dark:text-slate-300">پس از پرداخت مایکت، خریدار پیش‌نویس ایمیل را به نشانی زیر ارسال می‌کند. پیش از شروع تبلیغ، شماره سفارش و پرداخت را در پنل مایکت بررسی کن؛ سپس از همین پنل آگهی را بساز، زمان‌بندی کن، فعال یا متوقف کن و آمارش را مدیریت کن.</p>
            <a href="mailto:bahman.mousaali70@gmail.com" className="inline-flex text-sm font-bold text-amber-700 dark:text-amber-300" dir="ltr">bahman.mousaali70@gmail.com</a>
          </section>

          {liveExclusiveAd && (
            <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/70 px-4 py-3 flex items-start gap-2.5 text-xs leading-6 text-amber-900 dark:text-amber-200">
              <Crown className="w-4 h-4 shrink-0 mt-1 text-amber-600 dark:text-amber-300" />
              <div>
                <strong>حالت اسپانسر انحصاری فعال است:</strong> برند{' '}
                <strong>{liveExclusiveAd.brandLabel?.trim() || liveExclusiveAd.title}</strong> هم‌اکنون در فوتر تمام کاربران نمایش داده می‌شود و سایر آگهی‌های رقیب تا پایان این قرارداد پنهان شده‌اند.
              </div>
            </div>
          )}

          <details className="rounded-2xl luxury-surface-subtle border border-amber-400/35 p-4 sm:p-5 space-y-3">
            <summary className="cursor-pointer list-none"><div><h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">تنظیمات جایگاه نمایش تبلیغات <SectionHelp title="جایگاه و اندازه بنر" description="محل نمایش تبلیغ و اندازه تصویر بنر را تعیین کن. پس از ذخیره، تنظیمات برای نمایش بنر اعمال می‌شود." /></h3><p className="text-[11px] leading-5 text-slate-500 dark:text-slate-400">مشخص کن تبلیغات فعال در کدام بخش‌های برنامه اجازه نمایش داشته باشند. تغییرات پس از ذخیره برای همه کاربران اعمال می‌شود.</p></div><span className="text-[10px] font-bold text-amber-700 dark:text-amber-300">نمایش تنظیمات</span></summary>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="flex items-center gap-3 rounded-xl border border-[var(--luxury-border)] bg-[var(--luxury-surface)] p-3 cursor-pointer"><input type="checkbox" checked={placements.today} onChange={(e) => setPlacements((v) => ({...v, today: e.target.checked}))} className="w-4 h-4 accent-emerald-700" /><span className="text-xs font-bold text-slate-800 dark:text-slate-100">بنر صفحه امروز</span></label>
              <label className="flex items-center gap-3 rounded-xl border border-[var(--luxury-border)] bg-[var(--luxury-surface)] p-3 cursor-pointer"><input type="checkbox" checked={placements.footer} onChange={(e) => setPlacements((v) => ({...v, footer: e.target.checked}))} className="w-4 h-4 accent-emerald-700" /><span className="text-xs font-bold text-slate-800 dark:text-slate-100">حامی در پایین برنامه (فوتر)</span></label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block rounded-xl border border-[var(--luxury-border)] bg-[var(--luxury-surface)] p-3 text-xs font-bold text-slate-700 dark:text-slate-200">
                عرض بنر: {toPersianDigits(placements.bannerWidth)}٪
                <input type="range" min={65} max={100} step={1} value={placements.bannerWidth} onChange={(e) => setPlacements((v) => ({...v, bannerWidth: Number(e.target.value)}))} className="mt-2 w-full accent-emerald-700"/>
              </label>
              <label className="block rounded-xl border border-[var(--luxury-border)] bg-[var(--luxury-surface)] p-3 text-xs font-bold text-slate-700 dark:text-slate-200">
                ارتفاع بنر: {toPersianDigits(placements.bannerHeight)} پیکسل
                <input type="range" min={80} max={260} step={4} value={placements.bannerHeight} onChange={(e) => setPlacements((v) => ({...v, bannerHeight: Number(e.target.value)}))} className="mt-2 w-full accent-emerald-700"/>
              </label>
            </div>
            <button type="button" onClick={handleSavePlacements} disabled={placementsSaving} className="min-h-[42px] w-full sm:w-auto px-5 rounded-xl bg-emerald-800 hover:bg-emerald-900 dark:bg-emerald-600 text-white text-xs font-bold disabled:opacity-60">{placementsSaving ? 'در حال ذخیره…' : 'ذخیره جایگاه‌های تبلیغات'}</button>
          </details>

          <details className="rounded-2xl luxury-surface-subtle border border-[var(--luxury-border)] p-4 sm:p-5 space-y-3">
            <summary className="cursor-pointer list-none"><div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">مدیریت تعرفه‌ها و قیمت‌گذاری <SectionHelp title="کارت‌های تعرفه" description="عنوان نمایشی هر کارت، مدت و قیمت مرجع را ویرایش کن. قیمت واقعی پرداخت همچنان از محصول فروشگاه مایکت خوانده می‌شود." /></h3>
                <p className="text-[11px] leading-5 text-slate-500 dark:text-slate-400">برای هر پکیج، مدت نمایش و قیمت مرجع را جداگانه تنظیم کن. این مقادیر روی همین دستگاه ذخیره می‌شوند.</p></div><span className="text-[10px] font-bold text-amber-700 dark:text-amber-300">نمایش تعرفه‌ها</span></div></summary>
            <div className="flex justify-end">
              <button type="button" onClick={() => setSponsorPricing({...DEFAULT_SPONSOR_PRICING})} className="text-[11px] font-bold text-amber-700 dark:text-amber-300">بازگشت به تعرفه‌های اولیه</button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
              {PACKAGE_TIER_ORDER.map((tier) => (
                <label key={tier} className="block rounded-xl border border-[var(--luxury-border)] bg-[var(--luxury-surface)] p-3">
                  <span className="block text-[10px] text-slate-500 mb-1">عنوان کارت</span>
                  <input
                    type="text"
                    maxLength={60}
                    value={sponsorPricing[tier].displayTitle}
                    onChange={(event) => setSponsorPricing((current) => ({
                      ...current,
                      [tier]: {...current[tier], displayTitle: event.target.value.slice(0, 60)}
                    }))}
                    className="mb-2 w-full min-h-[40px] rounded-lg border border-[var(--luxury-border)] bg-[var(--luxury-surface-subtle)] px-3 text-sm font-bold text-slate-900 dark:text-white"
                  />
                  <span className="block text-[10px] text-slate-500 mb-1">مدت نمایش (روز)</span>
                  <input
                    type="number"
                    min={0}
                    max={365}
                    step={1}
                    inputMode="numeric"
                    value={sponsorPricing[tier].durationDays}
                    onChange={(event) => setSponsorPricing((current) => ({
                      ...current,
                      [tier]: {...current[tier], durationDays: Math.max(0, Math.min(365, Number(event.target.value) || 0))}
                    }))}
                    className="w-full min-h-[40px] rounded-lg border border-[var(--luxury-border)] bg-[var(--luxury-surface-subtle)] px-3 text-sm font-bold text-slate-900 dark:text-white mb-2"
                  />
                  <span className="block text-[10px] text-slate-500 mb-1">قیمت مرجع (تومان)</span>
                  <input
                    type="number"
                    min={1000}
                    max={1000000000}
                    step={1000}
                    inputMode="numeric"
                    value={sponsorPricing[tier].price}
                    onChange={(event) => setSponsorPricing((current) => ({
                      ...current,
                      [tier]: {...current[tier], price: Math.max(0, Number(event.target.value) || 0)}
                    }))}
                    className="w-full min-h-[40px] rounded-lg border border-[var(--luxury-border)] bg-[var(--luxury-surface-subtle)] px-3 text-sm font-bold text-slate-900 dark:text-white"
                  />
                  <span className="mt-1 block text-[10px] text-slate-500">{formatSponsorPriceLabel(sponsorPricing[tier].price)}</span>
                </label>
              ))}
            </div>
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/20 px-3 py-2 text-[11px] leading-6 text-amber-800 dark:text-amber-200">
              نکته مهم: مدت و قیمت این بخش، تعرفه مرجع و پیش‌فرض فرم ثبت تبلیغ هستند و فقط روی همین دستگاه ذخیره می‌شوند. مبلغ پرداخت واقعی مشتری همچنان از محصول مایکت می‌آید؛ برای تغییر مبلغ خرید باید قیمت همان محصول را هم در پنل مایکت عوض کنی.
            </div>
            <button type="button" onClick={handleSaveSponsorPricing} disabled={pricingSaving} className="min-h-[44px] px-5 rounded-xl bg-emerald-800 hover:bg-emerald-900 dark:bg-emerald-600 text-white text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-60">
              {pricingSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
              ذخیره تعرفه‌های مرجع
            </button>
          </details>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Create/Edit Form */}
            <form onSubmit={handleSaveAd} className="lg:col-span-6 space-y-3.5 rounded-2xl luxury-surface-subtle p-4 sm:p-5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  {editingId ? 'ویرایش بنر اسپانسر' : 'افزودن بنر جدید اسپانسر'}
                </h3>
                {editingId && (
                  <button
                    type="button"
                    onClick={resetForm}
                    className="text-xs font-bold text-amber-700 dark:text-amber-300 hover:underline cursor-pointer"
                  >
                    انصراف از ویرایش
                  </button>
                )}
              </div>

              {/* 1-Click Tariff Presets */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  انتخاب سریع پکیج تعرفه (پیش‌تنظیم خودکار مدت و اولویت)
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {PACKAGE_TIER_ORDER.map((tierId) => {
                    const preset = SPONSOR_PACKAGE_PRESETS[tierId];
                    const selected = packageTier === tierId;
                    return (
                      <button
                        key={tierId}
                        type="button"
                        onClick={() => applyPackagePreset(tierId)}
                        className={`min-h-[38px] px-2 py-1.5 rounded-xl border text-[11px] font-bold transition-all cursor-pointer ${
                          selected
                            ? 'border-emerald-700 bg-emerald-800 text-white dark:border-amber-400 dark:bg-emerald-700'
                            : 'border-[var(--luxury-border)] bg-[var(--luxury-surface)] text-slate-700 dark:text-slate-200 hover:brightness-95'
                        }`}
                      >
                        {preset.shortLabel}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {SPONSOR_PACKAGE_PRESETS[packageTier].hint}
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  عنوان برند یا کمپین
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="مثلاً: تخفیف ویژه کافه کتاب سرو"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-[var(--luxury-border)] bg-[var(--luxury-surface)] text-sm text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  متن معرفی کوتاه تبلیغ
                </label>
                <textarea
                  rows={2}
                  required
                  maxLength={300}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="متن جذاب و محترمانه برای معرفی محصول یا خدمت اسپانسر..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--luxury-border)] bg-[var(--luxury-surface)] text-sm text-slate-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    لینک مستقیم عکس بنر (jpg/png — اختیاری)
                  </label>
                  <input
                    type="text"
                    inputMode="url"
                    dir="ltr"
                    value={imageUrl}
                    onChange={(e) => {
                      setImageUrl(e.target.value);
                      setPreviewImgStatus('idle');
                    }}
                    placeholder="https://example.com/banner.jpg"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-[var(--luxury-border)] bg-[var(--luxury-surface)] text-xs font-mono-num text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    لینک مقصد کلیک (الزامی)
                  </label>
                  <input
                    type="text"
                    inputMode="url"
                    dir="ltr"
                    value={linkUrl}
                    onChange={(e) => setLinkUrl(e.target.value)}
                    placeholder="https://sponsor-site.ir"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-[var(--luxury-border)] bg-[var(--luxury-surface)] text-xs font-mono-num text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              {(() => {
                const candidateImg = sanitizeHttpUrl(normalizeSponsorUrlInput(imageUrl));
                if (!candidateImg) return null;
                return (
                  <div className="rounded-xl border border-[var(--luxury-border)] bg-[var(--luxury-surface)] p-2.5 space-y-1.5">
                    {previewImgStatus !== 'broken' && (
                      <img
                        src={candidateImg}
                        alt="پیش‌نمایش بنر"                        referrerPolicy="no-referrer"
                        onLoad={() => setPreviewImgStatus('ok')}
                        onError={() => setPreviewImgStatus('broken')}
                        className="w-full max-h-36 object-cover rounded-lg"
                      />
                    )}
                    {previewImgStatus === 'broken' && (
                      <div className="text-[11px] leading-5 text-amber-700 dark:text-amber-300">
                        نکته: این آدرس یک فایل مستقیم تصویر (jpg/png/webp) نیست یا اجازه بارگذاری تصویر ندارد؛ بنر به‌صورت کارت رنگی متنی نمایش داده خواهد شد.
                      </div>
                    )}
                  </div>
                );
              })()}

              <div className="rounded-2xl border border-amber-400/25 bg-[var(--luxury-surface)] p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-extrabold text-slate-900 dark:text-white">اندازه اختصاصی همین بنر</h4>
                    <p className="text-[10px] text-slate-500">تنظیمات هر بنر مستقل از بنرهای دیگر ذخیره می‌شود.</p>
                  </div>
                  <span className="text-[10px] font-bold text-amber-700 dark:text-amber-300">{toPersianDigits(bannerWidth)}٪ × {toPersianDigits(bannerHeight)} پیکسل</span>
                </div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  عرض: {toPersianDigits(bannerWidth)}٪
                  <input type="range" min={65} max={100} step={1} value={bannerWidth} onChange={(e) => setBannerWidth(Number(e.target.value))} className="mt-2 w-full accent-amber-600"/>
                </label>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  ارتفاع تصویر: {toPersianDigits(bannerHeight)} پیکسل
                  <input type="range" min={80} max={260} step={4} value={bannerHeight} onChange={(e) => setBannerHeight(Number(e.target.value))} className="mt-2 w-full accent-amber-600"/>
                </label>
                <div className="mx-auto max-w-full overflow-hidden rounded-xl border border-amber-300/30 bg-[#11100d] text-white shadow-lg transition-all duration-150" style={{width: bannerWidth + '%'}}>
                  {sanitizeHttpUrl(normalizeSponsorUrlInput(imageUrl)) ? <img src={sanitizeHttpUrl(normalizeSponsorUrlInput(imageUrl)) || ''} alt="پیش‌نمایش زنده بنر" className="block w-full object-cover" style={{height: bannerHeight + 'px'}}/> : <div className="flex items-center justify-center bg-gradient-to-r from-amber-950 to-slate-900 px-3 text-center text-xs font-bold" style={{height: bannerHeight + 'px'}}>پیش‌نمایش تصویر بنر</div>}
                  <div className="p-3">
                    <div className="text-[9px] font-bold text-amber-200">حامی رفیقو</div>
                    <div className="truncate text-xs font-extrabold">{title || 'عنوان برند یا کمپین'}</div>
                    <p className="mt-1 line-clamp-2 text-[10px] leading-5 text-zinc-300">{description || 'متن معرفی تبلیغ در این قسمت نمایش داده می‌شود.'}</p>
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">جایگاه نمایش تبلیغ</label>
                <select value={placement} onChange={(e) => setPlacement(e.target.value as SponsorAdPlacement)} className="w-full min-h-[44px] rounded-xl border border-[var(--luxury-border)] bg-[var(--luxury-surface)] px-3 text-xs text-slate-900 dark:text-white">
                  <option value="today">بنر صفحه امروز</option>
                  <option value="footer">فوتر برنامه</option>
                  <option value="both">هر دو جایگاه</option>
                </select>
                <p className="mt-1 text-[10px] leading-5 text-slate-500">جایگاه بنر و فوتر را مستقل از مدت و اولویت قرارداد انتخاب کن.</p>
                <div className="grid grid-cols-2 gap-2 mt-2">
                  <div className="rounded-lg border border-[var(--luxury-border)] bg-[var(--luxury-surface)] p-2 text-center">
                    <div className="text-[9px] font-bold text-slate-500">پیش‌نمایش صفحه امروز</div>
                    <div className="mx-auto mt-2 rounded-md bg-gradient-to-r from-amber-800 to-slate-900 p-2 text-[9px] font-bold text-white" style={{width: placement === 'footer' ? '42%' : '100%'}}>بنر تبلیغاتی</div>
                  </div>
                  <div className="rounded-lg border border-[var(--luxury-border)] bg-[var(--luxury-surface)] p-2 text-center">
                    <div className="text-[9px] font-bold text-slate-500">پیش‌نمایش فوتر</div>
                    <div className="mt-2 rounded-md border border-dashed border-amber-400/50 bg-slate-900 p-2 text-[9px] font-bold text-white" style={{opacity: placement === 'today' ? 0.35 : 1}}>حامی رفیقو · تبلیغ</div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    اولویت صف (۱ تا ۱۰)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={priority}
                    onChange={(e) => setPriority(Math.max(1, Math.min(10, Number(e.target.value) || 5)))}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--luxury-border)] bg-[var(--luxury-surface)] text-xs font-mono-num text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    مدت (روز · ۰=دائم)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={365}
                    value={durationDays}
                    onChange={(e) => {
                      setDurationDays(Math.max(0, Math.min(365, Number(e.target.value) || 0)));
                      setRecalculateExpiryOnSave(true);
                    }}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--luxury-border)] bg-[var(--luxury-surface)] text-xs font-mono-num text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              {packageTier === 'exclusive' && (
                <div className="rounded-xl border border-amber-400/50 bg-amber-50/70 dark:bg-amber-950/25 p-3 space-y-1.5">
                  <label className="block text-xs font-bold text-amber-900 dark:text-amber-200">
                    نام کوتاه برند برای نمایش انحصاری در فوتر کل برنامه
                  </label>
                  <input
                    type="text"
                    maxLength={60}
                    value={brandLabel}
                    onChange={(e) => setBrandLabel(e.target.value)}
                    placeholder="مثلاً: فروشگاه تردلند یا برند حامی"
                    className="w-full min-h-[40px] px-3 rounded-xl border border-amber-300 dark:border-amber-700/70 bg-[var(--luxury-surface)] text-xs text-slate-900 dark:text-white"
                  />
                  <p className="text-[10px] text-amber-800 dark:text-amber-300">
                    تا پایان اعتبار این قرارداد، نام این برند جایگزین فوتر پیش‌فرض شده و آگهی‌های غیرانحصاری نمایش داده نمی‌شوند.
                  </p>
                </div>
              )}

              {editingId && (
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={recalculateExpiryOnSave}
                    onChange={(e) => setRecalculateExpiryOnSave(e.target.checked)}
                    className="w-4 h-4 accent-emerald-700"
                  />
                  <span>
                    تاریخ انقضا از همین لحظه ({durationDays > 0 ? `${toPersianDigits(durationDays)} روز آینده` : 'بدون محدودیت'}) محاسبه شود
                  </span>
                </label>
              )}

              <label className="flex items-center gap-2.5 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={active}
                  onChange={(e) => setActive(e.target.checked)}
                  className="w-4 h-4 accent-emerald-700"
                />
                <span>این آگهی بلافاصله برای کاربران فعال و قابل نمایش باشد</span>
              </label>

              {formFeedback && (
                <div
                  className={`rounded-xl border px-3.5 py-2.5 text-xs leading-6 font-semibold ${
                    formFeedback.type === 'error'
                      ? 'border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200'
                      : 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
                  }`}
                >
                  {formFeedback.text}
                </div>
              )}

              <button
                type="submit"
                disabled={saving}
                className="w-full min-h-[46px] rounded-xl bg-emerald-800 hover:bg-emerald-900 dark:bg-emerald-600 text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                <span>{editingId ? 'ذخیره تغییرات بنر' : 'ثبت و انتشار بنر جدید'}</span>
              </button>
            </form>

            {/* Existing Ads List & Stats */}
            <div className="lg:col-span-6 space-y-3">
              <div className="text-xs font-bold text-slate-600 dark:text-slate-300">
                آگهی‌های ثبت‌شده ({toPersianDigits(ads.length)})
              </div>
              {loadingAds ? (
                <div className="py-10 flex items-center justify-center text-slate-500 gap-2 text-xs">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>در حال بارگذاری تبلیغات از سرور...</span>
                </div>
              ) : ads.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[var(--luxury-border)] p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  هنوز آگهی اسپانسری ثبت نشده است؛ فعلاً بنر پیش‌فرض TapNFC.ir نمایش داده می‌شود.
                </div>
              ) : (
                <div className="space-y-3 max-h-[620px] overflow-y-auto pr-0.5">
                  {ads.map((ad) => {
                    const tierMeta = SPONSOR_PACKAGE_PRESETS[ad.packageTier ?? 'standard'];
                    const remaining = getDaysRemainingLabel(ad);
                    const ctr =
                      ad.impressions > 0 ? Math.round((ad.clicks / ad.impressions) * 1000) / 10 : 0;
                    const liveNow = isSponsorAdLive(ad);

                    return (
                      <div
                        key={ad.id}
                        className={`rounded-2xl border p-4 space-y-3 bg-[var(--luxury-surface)] ${
                          ad.packageTier === 'exclusive' && liveNow
                            ? 'border-amber-400/75 ring-1 ring-amber-400/30'
                            : 'border-[var(--luxury-border)]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                                {ad.title}
                              </span>
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                                  liveNow
                                    ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300'
                                    : remaining.expired
                                      ? 'bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300'
                                      : 'bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-slate-400'
                                }`}
                              >
                                {liveNow ? 'در حال پخش' : remaining.expired ? 'منقضی شده' : 'متوقف'}
                              </span>
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-800 dark:text-amber-200 inline-flex items-center gap-1">
                                {ad.packageTier === 'exclusive' ? (
                                  <Crown className="w-3 h-3" />
                                ) : (
                                  <Sparkles className="w-3 h-3" />
                                )}
                                <span>{tierMeta.shortLabel}</span>
                              </span>
                              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-[var(--luxury-subtle)] text-slate-600 dark:text-slate-300">
                                اولویت {toPersianDigits(ad.priority ?? tierMeta.priority)}
                              </span>
                            </div>
                            <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                              {ad.description}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                          <span className="inline-flex items-center gap-1">
                            <Eye className="w-3.5 h-3.5" />
                            <span>{toPersianDigits(ad.impressions)} نمایش</span>
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <MousePointerClick className="w-3.5 h-3.5" />
                            <span>
                              {toPersianDigits(ad.clicks)} کلیک ({toPersianDigits(ctr)}٪)
                            </span>
                          </span>
                          <span className="inline-flex items-center gap-1 text-[10px]">
                            اولویت {toPersianDigits(ad.priority ?? 5)} · {toPersianDigits(ad.durationDays ?? 0)} روز
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <CalendarClock className="w-3.5 h-3.5" />
                            <span>{remaining.text}</span>
                          </span>
                          <a
                            href={sanitizeHttpUrl(ad.linkUrl) || '#'}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-emerald-700 dark:text-amber-300 hover:underline mr-auto"
                            dir="ltr"
                          >
                            <span>{ad.linkUrl.replace(/^https?:\/\//i, '').slice(0, 24)}</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[var(--luxury-border)]">
                          {onPreviewAd && (
                            <button
                              type="button"
                              onClick={() => onPreviewAd(ad)}
                              className="min-h-[36px] px-2.5 rounded-lg bg-emerald-700/10 dark:bg-amber-400/15 text-xs font-bold text-emerald-800 dark:text-amber-300 flex items-center gap-1 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>پیش‌نمایش</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleToggleActive(ad)}
                            className="min-h-[36px] px-2.5 rounded-lg bg-[var(--luxury-subtle)] text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1 cursor-pointer"
                          >
                            {ad.active ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                            <span>{ad.active ? 'توقف' : 'فعال'}</span>
                          </button>
                          {[1, 7, 14, 30].map((days) => (
                            <button
                              key={days}
                              type="button"
                              onClick={() => handleExtendDays(ad, days)}
                              className="min-h-[36px] px-2.5 rounded-lg bg-[var(--luxury-subtle)] text-xs font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-1 cursor-pointer"
                            >
                              {days === 30 && <CalendarClock className="w-3.5 h-3.5" />}
                              <span>+{toPersianDigits(days)} روز</span>
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() => handleResetStats(ad)}
                            className="min-h-[36px] px-2.5 rounded-lg bg-[var(--luxury-subtle)] text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1 cursor-pointer"
                            title="صفر کردن آمار نمایش و کلیک"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>ریست آمار</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => startEditing(ad)}
                            className="min-h-[36px] px-2.5 rounded-lg bg-[var(--luxury-subtle)] text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>ویرایش</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(ad)}
                            className="min-h-[36px] px-2.5 rounded-lg text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center gap-1 cursor-pointer mr-auto"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>حذف</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
