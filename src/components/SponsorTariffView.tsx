import React, {useEffect, useRef, useState} from 'react';
import {
  CheckCircle2,
  Clock,
  EyeOff,
  Megaphone,
  ShieldCheck,
  Sparkles,
  ShoppingCart,
  Loader2,
} from 'lucide-react';
import {buyMyketCampaign, loadMyketCampaignStore, type MyketCampaignOrderDetails, type MyketCampaignStore} from '../services/myketIap';
import {toPersianDigits} from '../data/persianLibrary';
import {DEFAULT_SPONSOR_PRICING, subscribeSponsorPricing} from '../services/sponsorAdsService';
import type {SponsorPricing} from '../services/sponsorAdsService';
import {SponsorAdminPanel} from './SponsorAdminPanel';
import {Capacitor} from '@capacitor/core';
import {Download} from 'lucide-react';
import {IS_MYKET_BUILD, MYKET_APP_URL} from '../services/distribution';
import type {SponsorAdItem, SponsorPackageTier} from '../types/app';

interface SponsorTariffViewProps {
  adminUnlocked: boolean;
  onUnlockAdmin: () => void;
  onHideAdmin: () => void;
  onPreviewAd?: (ad: SponsorAdItem) => void;
  onStatusToast: (msg: string) => void;
}



export const SponsorTariffView: React.FC<SponsorTariffViewProps> = ({
  adminUnlocked,
  onUnlockAdmin,
  onHideAdmin,
  onPreviewAd,
  onStatusToast,
}) => {
  const tapCountRef = useRef(0);
  const tapTimerRef = useRef<number | null>(null);
  const [tapProgress, setTapProgress] = useState(0);
  const [campaignStore, setCampaignStore] = useState<MyketCampaignStore>({available: false, campaigns: []});
  const [sponsorPricing, setSponsorPricing] = useState<SponsorPricing>(DEFAULT_SPONSOR_PRICING);
  const [campaignStoreLoading, setCampaignStoreLoading] = useState(true);
  const [buyingCampaignSku, setBuyingCampaignSku] = useState<string | null>(null);
  const [selectedCampaignSku, setSelectedCampaignSku] = useState<string | null>(null);
  const [webOrderReady, setWebOrderReady] = useState(false);
  const [buyError, setBuyError] = useState<string | null>(null);
  const orderFormRef = useRef<HTMLFormElement | null>(null);
  const isNativeApp = Capacitor.isNativePlatform();
  const formatPrice = (value: string) => toPersianDigits(value).replace(/,/g, '٬');
  const [campaignOrderDetails, setCampaignOrderDetails] = useState<MyketCampaignOrderDetails>({
    brandName: '', adTitle: '', description: '', targetUrl: '', imageUrl: '', contactName: '', contactPhone: '',
  });
  const [pendingEmailDraft, setPendingEmailDraft] = useState<{subject: string; body: string; orderId: string} | null>(() => {
    try {
      const raw = localStorage.getItem('refigho_pending_ad_order_email_v1');
      return raw ? JSON.parse(raw) as {subject: string; body: string; orderId: string} : null;
    } catch {
      return null;
    }
  });

  const openPendingEmail = (draft = pendingEmailDraft) => {
    if (!draft) return;
    window.location.href = `mailto:info.tapnfc@gmail.com?subject=${encodeURIComponent(draft.subject)}&body=${encodeURIComponent(draft.body)}`;
  };

  useEffect(() => {
    return () => {
      if (tapTimerRef.current !== null) {
        window.clearTimeout(tapTimerRef.current);
      }
    };
  }, []);

  useEffect(() => subscribeSponsorPricing(setSponsorPricing, onStatusToast), [onStatusToast]);

  useEffect(() => {
    let active = true;
    loadMyketCampaignStore()
      .then((store) => {
        if (!active) return;
        setCampaignStore(store);
        if (store.restoredOrders) {
          onStatusToast('سفارش پرداخت‌شده قبلی شما روی سرور ثبت شد و در صف بررسی مدیر قرار گرفت.');
        }
      })
      .catch((error) => {
        if (active) setCampaignStore({available: false, campaigns: [], warning: error instanceof Error ? error.message : 'دریافت کمپین‌های تبلیغاتی ناموفق بود.'});
      })
      .finally(() => { if (active) setCampaignStoreLoading(false); });
    return () => { active = false; };
  }, [onStatusToast]);

  const handleBuyCampaign = async (sku: string, details: MyketCampaignOrderDetails) => {
    if (buyingCampaignSku) return;
    setBuyingCampaignSku(sku);
    try {
      const result = await buyMyketCampaign(sku, details);
      const purchasedCampaign = campaignStore.campaigns.find((item) => item.sku === sku);
      const emailLines = [
        'سفارش تبلیغاتی جدید رفیقو',
        '------------------------------',
        `شماره سفارش: ${result.orderId}`,
        `طرح: ${purchasedCampaign?.title || result.title}`,
        `مدت اجرا: ${purchasedCampaign?.durationDays ?? 'نامشخص'} روز`,
        `شناسه محصول مایکت: ${sku}`,
        `شماره تراکنش مایکت: ${result.myketOrderId || 'در رسید خرید موجود نبود'}`, 
        'وضعیت پرداخت: پرداخت از طریق مایکت انجام شده، اما ثبت خودکار سفارش روی سرور کامل نشده است؛ رسید باید در پنل مایکت بررسی شود.',
        '',
        `نام کسب‌وکار: ${details.brandName}`,
        `عنوان تبلیغ: ${details.adTitle}`,
        `توضیحات: ${details.description}`,
        `لینک مقصد: ${details.targetUrl}`,
        `لینک تصویر بنر: ${details.imageUrl || 'در سفارش درج نشده؛ در صورت نیاز خریدار فایل را به ایمیل پیوست کند.'}`,
        `نام پاسخ‌گو: ${details.contactName}`,
        `شماره تماس: ${details.contactPhone}`,
      ];
      if (result.serverConfirmed) {
        // Order is durably registered on the server; no email step needed.
        setPendingEmailDraft(null);
        try { localStorage.removeItem('refigho_pending_ad_order_email_v1'); } catch { /* ignore */ }
        onStatusToast(`پرداخت و ثبت سفارش ${result.orderId} در رفیقو کامل شد؛ پس از بررسی محتوا، تبلیغ طبق طرح انتخابی اجرا می‌شود.`);
      } else {
        // Payment succeeded but server registration failed: keep an email
        // fallback and rely on automatic in-app recovery on the next visit
        // (the purchase is intentionally left unconsumed until registered).
        if (IS_MYKET_BUILD) {
          // Store build: order registration and recovery stay fully in-app;
          // the unconsumed purchase is retried automatically on next visit.
          onStatusToast(`پرداخت مایکت انجام شد و سفارش ${result.orderId} در برنامه نگه داشته شده است؛ ثبت نهایی با باز کردن دوباره این صفحه به‌صورت خودکار انجام می‌شود.`);
        } else {
          const draft = {subject: `سفارش تبلیغات رفیقو - ${result.orderId}`, body: emailLines.join('\n'), orderId: result.orderId};
          setPendingEmailDraft(draft);
          try { localStorage.setItem('refigho_pending_ad_order_email_v1', JSON.stringify(draft)); } catch { /* keep the in-memory draft */ }
          openPendingEmail(draft);
          onStatusToast(`پرداخت مایکت انجام شد، اما ثبت خودکار سفارش کامل نشد${result.verificationError ? ` (${result.verificationError})` : ''}. سفارش در برنامه نگه داشته شده و با باز کردن دوباره این صفحه خودکار ثبت می‌شود؛ برای اطمینان، ایمیل آماده‌شده را هم ارسال کنید.`);
        }
      }
      setSelectedCampaignSku(null);
      setCampaignOrderDetails({brandName: '', adTitle: '', description: '', targetUrl: '', imageUrl: '', contactName: '', contactPhone: ''});
    } catch (error) {
      const message = error instanceof Error ? error.message : 'پرداخت کمپین از طریق مایکت انجام نشد.';
      setBuyError(message);
      onStatusToast(message);
    } finally {
      setBuyingCampaignSku(null);
    }
  };

  // Secret 3-tap trigger known only to the owner on the header shield icon
  const handleSecretBadgeTap = () => {
    if (adminUnlocked) return;
    tapCountRef.current += 1;
    setTapProgress(tapCountRef.current);

    if (tapTimerRef.current !== null) {
      window.clearTimeout(tapTimerRef.current);
    }

    if (tapCountRef.current >= 3) {
      tapCountRef.current = 0;
      setTapProgress(0);
      onUnlockAdmin();
      onStatusToast('بخش مدیریت اسپانسر باز شد؛ با حساب گوگل مجاز وارد شوید.');
      return;
    }

    tapTimerRef.current = window.setTimeout(() => {
      tapCountRef.current = 0;
      setTapProgress(0);
    }, 2600);
  };

  return (
    <div className="space-y-8">
      {/* Public advertising overview */}
      <section className="luxury-card p-6 sm:p-8 space-y-5">
        <div className="flex items-center gap-3 text-amber-700 dark:text-amber-300">
          <span className="w-10 h-10 rounded-xl bg-amber-500/10 flex items-center justify-center"><Megaphone className="w-5 h-5" /></span>
          <span className="text-xs font-bold">سامانه تبلیغات و اسپانسری رفیقو</span>
        </div>
        <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white">تبلیغ هدفمند، شفاف و متناسب با بودجه کسب‌وکار شما</h1>
        <p className="max-w-3xl text-xs sm:text-sm leading-7 text-slate-600 dark:text-slate-300">
          مدت، جایگاه نمایش و اولویت هر سفارش از ابتدا مشخص است. هیچ تبلیغ اجباری یا پنجره مزاحمی نمایش داده نمی‌شود؛ سفارش پس از پرداخت داخل اپ اندروید و بررسی محتوای ارسالی، اجرا خواهد شد.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-2xl luxury-surface-subtle p-4"><div className="flex items-center gap-2 text-xs font-extrabold text-amber-800 dark:text-amber-300"><Clock className="w-4 h-4" /> مدت متنوع</div><p className="mt-2 text-xs leading-6 text-slate-600 dark:text-slate-300">از کمپین کوتاه‌مدت تا قرارداد یک‌ماهه؛ مدت هر طرح پیش از پرداخت نمایش داده می‌شود.</p></div>
          <div className="rounded-2xl luxury-surface-subtle p-4"><div className="flex items-center gap-2 text-xs font-extrabold text-amber-800 dark:text-amber-300"><ShieldCheck className="w-4 h-4" /> پرداخت امن مایکت</div><p className="mt-2 text-xs leading-6 text-slate-600 dark:text-slate-300">پرداخت نهایی داخل اپ اندروید انجام می‌شود؛ سفارش پیش از بررسی پرداخت اجرا نخواهد شد.</p></div>
          <div className="rounded-2xl luxury-surface-subtle p-4"><div className="flex items-center gap-2 text-xs font-extrabold text-amber-800 dark:text-amber-300"><Sparkles className="w-4 h-4" /> اجرای انسانی</div><p className="mt-2 text-xs leading-6 text-slate-600 dark:text-slate-300">محتوا و بنر توسط مدیر بررسی و سپس زمان‌بندی و منتشر می‌شود.</p></div>
        </div>
      </section>

      {/* Myket campaign catalog: displayed prices are fetched from the official Myket billing SDK. */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
              کمپین‌های تبلیغاتی و اسپانسری
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {isNativeApp ? 'جزئیات و قیمت هر طرح را ببینید و سفارش را همین‌جا ثبت و پرداخت کنید.' : 'جزئیات و قیمت هر طرح را ببینید و فرم سفارش را همین‌جا کامل کنید؛ پرداخت نهایی داخل اپ اندروید انجام می‌شود.'}
            </p>
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">پس از پرداخت داخل اپ، سفارش به‌صورت خودکار ثبت و شماره آن نمایش داده می‌شود.</span>
        </div>

        {isNativeApp && !campaignStoreLoading && campaignStore.warning && (
          <div role="alert" className="rounded-2xl border-2 border-amber-500/60 bg-amber-500/15 px-4 py-3 text-sm font-bold leading-7 text-amber-900 dark:text-amber-100">
            {campaignStore.warning}
          </div>
        )}

        {campaignStoreLoading ? (
          <div className="flex items-center gap-2 text-xs text-slate-500 py-3"><Loader2 className="w-4 h-4 animate-spin" /> در حال دریافت طرح‌ها و قیمت‌ها...</div>
        ) : campaignStore.campaigns.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            {campaignStore.campaigns.map((campaign) => {
              const displayTitle = sponsorPricing[campaign.campaignId as SponsorPackageTier]?.displayTitle?.trim() || campaign.title;
              const features: Record<string, string[]> = {
                starter: ['جایگاه پایه در چرخه نمایش', 'مناسب شروع و آزمون تبلیغ', 'گزارش بازدید و کلیک'],
                standard: ['نمایش در چرخه تبلیغات اسپانسری', 'اولویت استاندارد', 'امکان اصلاح محتوای تبلیغ با هماهنگی مدیر'],
                featured: ['اولویت بالاتر در صف نمایش', 'جایگاه برجسته‌تر', 'گزارش بازدید و کلیک'],
                exclusive: ['نمایش انحصاری برند در مدت قرارداد', 'عدم نمایش تبلیغ رقیب در دوره کمپین', 'نمایش نام اسپانسر در بخش حمایت'],
              };
              return (
                <article key={campaign.sku} className="luxury-card rounded-2xl p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-3">
                    <div className="text-xs font-bold text-amber-700 dark:text-amber-300">{toPersianDigits(campaign.durationDays)} روز</div>
                    <h3 className="text-base font-extrabold text-slate-900 dark:text-white">{displayTitle}</h3>
                    <div className="rounded-xl luxury-surface-subtle px-3.5 py-2.5 space-y-1">
                      <div className="text-xl font-black text-amber-800 dark:text-amber-300">
                        {formatPrice(campaign.price || campaign.priceLabel)}
                        <span className="text-sm font-bold"> / {toPersianDigits(campaign.durationDays)} روز</span>
                      </div>
                    </div>
                    <ul className="space-y-2 pt-1">
                      {(features[campaign.campaignId] || []).map((feature) => (
                        <li key={feature} className="flex items-start gap-2 text-xs leading-6 text-slate-700 dark:text-slate-200">
                          <CheckCircle2 className="w-4 h-4 text-amber-600 dark:text-amber-300 shrink-0 mt-1" />
                          <span>{feature}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <button
                    type="button"
                    disabled={!!buyingCampaignSku}
                    onClick={() => {
                      setSelectedCampaignSku(campaign.sku);
                      setWebOrderReady(false);
                      setBuyError(null);
                      if (isNativeApp && campaignStore.warning) onStatusToast(campaignStore.warning);
                      window.setTimeout(() => orderFormRef.current?.scrollIntoView({behavior: 'smooth', block: 'start'}), 80);
                    }}
                    className="min-h-[44px] px-4 rounded-xl bg-amber-800 hover:bg-amber-900 dark:bg-amber-600 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold flex items-center justify-center gap-2"
                  >
                    <ShoppingCart className="w-4 h-4" />
                    ثبت جزئیات سفارش
                  </button>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="rounded-xl luxury-surface-subtle px-4 py-3 text-xs leading-6 text-slate-600 dark:text-slate-300">
            طرح‌های تبلیغاتی در حال حاضر در دسترس نیستند؛ کمی بعد دوباره سر بزنید.
          </div>
        )}
        <section className="rounded-3xl border border-amber-400/25 bg-[#0d0d0c] p-5 sm:p-6 text-white space-y-4">
          <div className="flex items-center gap-2 text-amber-200"><ShieldCheck className="h-5 w-5" /><h3 className="text-base font-black">جزئیات خرید کمپین و روند ارائه خدمات</h3></div>
          <p className="text-xs leading-7 text-zinc-300">هر کمپین یک خدمت تبلیغاتی مستقل است. عنوان طرح، مدت اجرا، امکانات و مبلغ قابل پرداخت در کارت همان کمپین نمایش داده می‌شود. مبلغ هر طرح در کارت آن نوشته شده است؛ پرداخت نهایی داخل اپ اندروید انجام می‌شود.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-2xl border border-white/10 bg-white/5 p-4"><strong className="text-xs text-amber-200">۱. انتخاب طرح</strong><p className="mt-2 text-xs leading-6 text-zinc-300">خریدار عنوان کمپین، مدت و امکانات درج‌شده در کارت را بررسی و طرح موردنظر را انتخاب می‌کند.</p></div>
            <div className="rounded-2xl border border-white/10 bg-white/5 p-4"><strong className="text-xs text-amber-200">۲. تکمیل سفارش</strong><p className="mt-2 text-xs leading-6 text-zinc-300">نام کسب‌وکار، عنوان و متن تبلیغ، لینک مقصد، اطلاعات تماس و در صورت نیاز لینک بنر ثبت می‌شود.</p></div>
            <div className="rounded-2xl border border-white/10 bg-white/5 p-4"><strong className="text-xs text-amber-200">۳. پرداخت در مایکت</strong><p className="mt-2 text-xs leading-6 text-zinc-300">پرداخت مبلغ همان طرح داخل اپ اندروید انجام می‌شود؛ بدون پرداخت موفق، سفارش ثبت نمی‌شود.</p></div>
            <div className="rounded-2xl border border-white/10 bg-white/5 p-4"><strong className="text-xs text-amber-200">۴. بررسی و اجرا</strong><p className="mt-2 text-xs leading-6 text-zinc-300">محتوا از نظر کامل‌بودن و ضوابط تبلیغاتی بررسی می‌شود؛ پس از تأیید، طبق مشخصات طرح اجرا و وضعیت سفارش در رفیقو پیگیری می‌شود.</p></div>
          </div>
          <div className="rounded-2xl border border-amber-200/15 bg-amber-200/5 p-4 text-xs leading-7 text-amber-50/90"><strong>نکات شفاف برای خریدار:</strong> ثبت سفارش به معنی انتشار فوری یا تضمین تعداد مشخصی بازدید و کلیک نیست. زمان‌بندی و محل نمایش تابع طرح انتخابی و تأیید محتوای ارسالی است. پس از تأیید پرداخت و محتوا، زمان اجرای تبلیغ با سفارش‌دهنده هماهنگ می‌شود. لینک مقصد و تصویر بنر باید متعلق به سفارش‌دهنده یا دارای مجوز استفاده باشد.</div>
        </section>

        {!IS_MYKET_BUILD && pendingEmailDraft && (
          <div className="rounded-2xl border border-amber-400/35 bg-amber-50/70 dark:bg-amber-950/25 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-slate-900 dark:text-white">پیش‌نویس سفارش {pendingEmailDraft.orderId}</div>
              <p className="mt-1 text-[11px] leading-5 text-slate-600 dark:text-slate-300">اگر ایمیل را نبستی یا ارسال نکردی، می‌توانی دوباره بازش کنی. فایل بنر را در برنامه ایمیل پیوست کن.</p>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => openPendingEmail()} className="min-h-[40px] rounded-xl bg-amber-700 px-4 text-xs font-bold text-white">بازکردن ایمیل</button>
              <button type="button" onClick={() => { setPendingEmailDraft(null); try { localStorage.removeItem('refigho_pending_ad_order_email_v1'); } catch { /* ignore */ } }} className="min-h-[40px] rounded-xl border border-[var(--luxury-border)] px-3 text-xs font-bold text-slate-600 dark:text-slate-300">پاک کردن</button>
            </div>
          </div>
        )}

        {selectedCampaignSku && (
          <form
            ref={orderFormRef}
            onSubmit={(event) => {
              event.preventDefault();
              if (!isNativeApp) { setWebOrderReady(true); return; }
              void handleBuyCampaign(selectedCampaignSku, campaignOrderDetails);
            }}
            className="luxury-card rounded-2xl p-5 sm:p-6 space-y-4 border border-amber-400/40"
          >
            <div>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">اطلاعات سفارش تبلیغاتی</h3>
              <p className="text-xs leading-6 text-slate-500 dark:text-slate-400">{isNativeApp ? 'اطلاعات زیر پیش از پرداخت روی سرور رفیقو ثبت می‌شود؛ پس از پرداخت موفق، سفارش خودکار در صف بررسی قرار می‌گیرد.' : 'اطلاعات تبلیغ را کامل کنید؛ پرداخت نهایی داخل اپ اندروید انجام می‌شود و پس از پرداخت موفق، سفارش خودکار در صف بررسی قرار می‌گیرد.'}</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1 text-xs font-semibold text-slate-700 dark:text-slate-200">
                نام برند / کسب‌وکار
                <input required minLength={2} maxLength={80} value={campaignOrderDetails.brandName} onChange={(e) => setCampaignOrderDetails((v) => ({...v, brandName: e.target.value}))} className="w-full rounded-xl border border-[var(--luxury-border)] bg-[var(--luxury-surface)] px-3 py-2.5 text-sm" placeholder="نام کسب‌وکار" />
              </label>
              <label className="space-y-1 text-xs font-semibold text-slate-700 dark:text-slate-200">
                عنوان تبلیغ
                <input required minLength={2} maxLength={100} value={campaignOrderDetails.adTitle} onChange={(e) => setCampaignOrderDetails((v) => ({...v, adTitle: e.target.value}))} className="w-full rounded-xl border border-[var(--luxury-border)] bg-[var(--luxury-surface)] px-3 py-2.5 text-sm" placeholder="عنوان کوتاه تبلیغ" />
              </label>
              <label className="space-y-1 text-xs font-semibold text-slate-700 dark:text-slate-200">
                نام شخص پاسخ‌گو
                <input required minLength={2} maxLength={80} value={campaignOrderDetails.contactName} onChange={(e) => setCampaignOrderDetails((v) => ({...v, contactName: e.target.value}))} className="w-full rounded-xl border border-[var(--luxury-border)] bg-[var(--luxury-surface)] px-3 py-2.5 text-sm" placeholder="نام و نام خانوادگی" />
              </label>
              <label className="space-y-1 text-xs font-semibold text-slate-700 dark:text-slate-200">
                شماره تماس
                <input required type="tel" minLength={7} maxLength={30} value={campaignOrderDetails.contactPhone} onChange={(e) => setCampaignOrderDetails((v) => ({...v, contactPhone: e.target.value}))} className="w-full rounded-xl border border-[var(--luxury-border)] bg-[var(--luxury-surface)] px-3 py-2.5 text-sm" placeholder="شماره تماس برای هماهنگی" />
              </label>
              <label className="space-y-1 text-xs font-semibold text-slate-700 dark:text-slate-200 sm:col-span-2">
                توضیحات و متن معرفی
                <textarea required minLength={10} maxLength={500} rows={3} value={campaignOrderDetails.description} onChange={(e) => setCampaignOrderDetails((v) => ({...v, description: e.target.value}))} className="w-full rounded-xl border border-[var(--luxury-border)] bg-[var(--luxury-surface)] px-3 py-2.5 text-sm" placeholder="خدمات یا محصولی که می‌خواهید معرفی شود..." />
              </label>
              <label className="space-y-1 text-xs font-semibold text-slate-700 dark:text-slate-200">
                لینک مقصد تبلیغ
                <input required type="url" maxLength={500} value={campaignOrderDetails.targetUrl} onChange={(e) => setCampaignOrderDetails((v) => ({...v, targetUrl: e.target.value}))} className="w-full rounded-xl border border-[var(--luxury-border)] bg-[var(--luxury-surface)] px-3 py-2.5 text-sm" placeholder="https://example.com" pattern="https://.+" title="لینک مقصد باید با https شروع شود" dir="ltr" />
              </label>
              <label className="space-y-1 text-xs font-semibold text-slate-700 dark:text-slate-200">
                لینک مستقیم تصویر بنر با https (اختیاری)
                <input type="url" maxLength={800} value={campaignOrderDetails.imageUrl || ''} onChange={(e) => setCampaignOrderDetails((v) => ({...v, imageUrl: e.target.value}))} className="w-full rounded-xl border border-[var(--luxury-border)] bg-[var(--luxury-surface)] px-3 py-2.5 text-sm" placeholder="https://example.com/banner.jpg" dir="ltr" />
              </label>
            </div>
            {isNativeApp && campaignStore.warning && (
              <div role="alert" className="rounded-2xl border-2 border-amber-500/60 bg-amber-500/15 px-4 py-3 text-sm font-bold leading-7 text-amber-900 dark:text-amber-100">{campaignStore.warning}</div>
            )}
            {buyError && (
              <div role="alert" className="rounded-2xl border-2 border-rose-500/60 bg-rose-500/15 px-4 py-3 text-sm font-bold leading-7 text-rose-900 dark:text-rose-100">{buyError}</div>
            )}
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={!!buyingCampaignSku} className="min-h-[44px] px-5 rounded-xl bg-amber-800 hover:bg-amber-900 disabled:opacity-50 text-white text-xs font-extrabold flex items-center gap-2">
                {buyingCampaignSku ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShoppingCart className="w-4 h-4" />}
                {isNativeApp ? 'پرداخت و ثبت سفارش' : 'ادامه و نصب اپ برای پرداخت'}
              </button>
              <button type="button" disabled={!!buyingCampaignSku} onClick={() => setSelectedCampaignSku(null)} className="min-h-[44px] px-4 rounded-xl border border-[var(--luxury-border)] text-xs font-bold text-slate-600 dark:text-slate-300">انصراف</button>
            </div>
            {!isNativeApp && webOrderReady && (
              <div className="rounded-2xl border border-amber-400/40 bg-amber-50/80 dark:bg-amber-950/30 p-4 space-y-3">
                <p className="text-sm font-bold leading-7 text-slate-800 dark:text-slate-100">فرم سفارش آماده است. پرداخت نهایی داخل اپ اندروید رفیقو انجام می‌شود؛ اپ را نصب کنید و همین طرح را آنجا انتخاب کنید.</p>
                <a href={MYKET_APP_URL} target="_blank" rel="noreferrer" className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-amber-800 px-5 text-xs font-extrabold text-white hover:bg-amber-900">
                  <Download className="w-4 h-4" /> دانلود اپ از مایکت
                </a>
              </div>
            )}
          </form>
        )}
      </section>

      {/* Hidden Admin Panel — Only visible to owner after secret unlock or verified Google Admin login */}
      {adminUnlocked && (
        <div className="space-y-3 pt-2">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-bold text-amber-700 dark:text-amber-300">
              حالت مدیر فعال شد
            </span>
            <button
              type="button"
              onClick={onHideAdmin}
              className="min-h-[38px] px-3 rounded-xl border border-[var(--luxury-border)] bg-[var(--luxury-surface)] text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer"
            >
              <EyeOff className="w-3.5 h-3.5" />
              <span>مخفی کردن پنل</span>
            </button>
          </div>
          <SponsorAdminPanel onStatusToast={onStatusToast} onPreviewAd={onPreviewAd} />
        </div>
      )}
    </div>
  );
};
