import React, {useEffect, useRef, useState} from 'react';
import {
  CheckCircle2,
  Clock,
  Coins,
  Bot,
  EyeOff,
  Megaphone,
  ShieldCheck,
  Sparkles,
  Timer,
  ShoppingCart,
  Loader2,
} from 'lucide-react';
import {
  COIN_COSTS,
  DAILY_BONUS_COINS,
  DEFAULT_AD_REWARD_COINS,
  STARTER_COINS,
  type WalletSnapshot,
} from '../services/sponsorAdsService';
import {buyMyketCampaign, buyMyketCoinPack, loadMyketCampaignStore, loadMyketCoinStore, type MyketCampaignOrderDetails, type MyketCampaignStore, type MyketCoinStore} from '../services/myketIap';
import {toPersianDigits} from '../data/persianLibrary';
import {SponsorAdminPanel} from './SponsorAdminPanel';
import type {SponsorAdItem} from '../types/app';

interface SponsorTariffViewProps {
  adminUnlocked: boolean;
  onUnlockAdmin: () => void;
  onHideAdmin: () => void;
  onOpenRewardModal: () => void;
  onPreviewAd?: (ad: SponsorAdItem) => void;
  onStatusToast: (msg: string) => void;
  coins: number;
  onWalletUpdated: (wallet: WalletSnapshot) => void;
}



export const SponsorTariffView: React.FC<SponsorTariffViewProps> = ({
  adminUnlocked,
  onUnlockAdmin,
  onHideAdmin,
  onOpenRewardModal,
  onPreviewAd,
  onStatusToast,
  coins,
  onWalletUpdated,
}) => {
  const tapCountRef = useRef(0);
  const tapTimerRef = useRef<number | null>(null);
  const [tapProgress, setTapProgress] = useState(0);
  const [coinStore, setCoinStore] = useState<MyketCoinStore>({available: false, packs: []});
  const [coinStoreLoading, setCoinStoreLoading] = useState(true);
  const [buyingSku, setBuyingSku] = useState<string | null>(null);
  const [campaignStore, setCampaignStore] = useState<MyketCampaignStore>({available: false, campaigns: []});
  const [campaignStoreLoading, setCampaignStoreLoading] = useState(true);
  const [buyingCampaignSku, setBuyingCampaignSku] = useState<string | null>(null);
  const [selectedCampaignSku, setSelectedCampaignSku] = useState<string | null>(null);
  const [campaignOrderDetails, setCampaignOrderDetails] = useState<MyketCampaignOrderDetails>({
    brandName: '', adTitle: '', description: '', targetUrl: '', imageUrl: '', contactName: '', contactPhone: '',
  });

  useEffect(() => {
    return () => {
      if (tapTimerRef.current !== null) {
        window.clearTimeout(tapTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    let active = true;
    loadMyketCoinStore()
      .then((store) => {
        if (!active) return;
        setCoinStore(store);
        if (store.restoredWallet) onWalletUpdated(store.restoredWallet);
      })
      .catch((error) => {
        if (active) setCoinStore({available: false, packs: [], warning: error instanceof Error ? error.message : 'دریافت بسته‌های خرید ناموفق بود.'});
      })
      .finally(() => { if (active) setCoinStoreLoading(false); });
    return () => { active = false; };
  }, [onWalletUpdated]);

  useEffect(() => {
    let active = true;
    loadMyketCampaignStore()
      .then((store) => { if (active) setCampaignStore(store); })
      .catch((error) => {
        if (active) setCampaignStore({available: false, campaigns: [], warning: error instanceof Error ? error.message : 'دریافت کمپین‌های تبلیغاتی ناموفق بود.'});
      })
      .finally(() => { if (active) setCampaignStoreLoading(false); });
    return () => { active = false; };
  }, []);

  const handleBuyCoinPack = async (sku: string) => {
    if (buyingSku) return;
    setBuyingSku(sku);
    try {
      const result = await buyMyketCoinPack(sku);
      onWalletUpdated(result.wallet);
      onStatusToast(result.alreadyCredited
        ? 'این خرید قبلاً ثبت شده بود؛ کیف پول با سرور هماهنگ شد.'
        : 'خرید مایکت تایید شد و سکه‌ها به کیف پول اضافه شدند.');
      if (result.consumePending) onStatusToast('سکه‌ها ثبت شدند؛ تکمیل نهایی خرید در نوبت بازیابی انجام می‌شود.');
    } catch (error) {
      onStatusToast(error instanceof Error ? error.message : 'خرید مایکت انجام نشد.');
    } finally {
      setBuyingSku(null);
    }
  };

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
        'وضعیت پرداخت: خریدار اعلام کرده پرداخت را از طریق مایکت انجام داده است؛ رسید باید در پنل مایکت بررسی شود.',
        '',
        `نام کسب‌وکار: ${details.brandName}`,
        `عنوان تبلیغ: ${details.adTitle}`,
        `توضیحات: ${details.description}`,
        `لینک مقصد: ${details.targetUrl}`,
        `لینک تصویر بنر: ${details.imageUrl || 'در سفارش درج نشده؛ در صورت نیاز خریدار فایل را به ایمیل پیوست کند.'}`,
        `نام پاسخ‌گو: ${details.contactName}`,
        `شماره تماس: ${details.contactPhone}`,
      ];
      const subject = encodeURIComponent(`سفارش تبلیغات رفیقو - ${result.orderId}`);
      const body = encodeURIComponent(emailLines.join('\\n'));
      window.location.href = `mailto:bahman.mousaali70@gmail.com?subject=${subject}&body=${body}`;
      onStatusToast(result.alreadySubmitted
        ? `سفارش ${result.orderId} قبلاً ثبت شده و برای بررسی مدیر در صف است.`
        : `پرداخت تایید شد؛ سفارش ${result.orderId} ثبت شد و پس از بررسی، اجرای کمپین آغاز می‌شود.`);
      if (result.consumePending) onStatusToast('سفارش ثبت شده است؛ تکمیل مصرف رسید در بازیابی بعدی انجام می‌شود.');
      setSelectedCampaignSku(null);
      setCampaignOrderDetails({brandName: '', adTitle: '', description: '', targetUrl: '', imageUrl: '', contactName: '', contactPhone: ''});
    } catch (error) {
      onStatusToast(error instanceof Error ? error.message : 'پرداخت کمپین از طریق مایکت انجام نشد.');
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
      {/* Public Hero & Non-Intrusive Ad Philosophy */}
      <section className="luxury-card p-6 sm:p-8 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-2.5 max-w-3xl">
            <div className="inline-flex items-center gap-2 text-xs font-bold text-amber-700 dark:text-amber-300">
              <button
                type="button"
                onClick={handleSecretBadgeTap}
                className="w-8 h-8 rounded-xl bg-amber-700/10 dark:bg-amber-400/15 text-amber-800 dark:text-amber-300 flex items-center justify-center cursor-default select-none"
                aria-label="نشان حامیان رفیقو"
              >
                <ShieldCheck className={`w-4 h-4 ${tapProgress >= 3 ? 'scale-110 transition-transform' : ''}`} />
              </button>
              <span>حمایت هوشمند و تعرفه تبلیغات در رفیقو</span>
            </div>

            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white text-balance">
              معرفی محترمانه کسب‌وکار شما، بدون آزار کاربران
            </h1>
            <p className="text-xs sm:text-sm leading-7 text-slate-600 dark:text-slate-300">
              در رفیقو هیچ بنر مزاحم، پاپ‌آپ ناگهانی یا شلوغی تبلیغاتی در بخش‌های روزمره وجود ندارد. کاربر فقط زمانی که بخواهد برای قابلیت‌های پیشرفته هوش مصنوعی{' '}
              <strong>+{toPersianDigits(DEFAULT_AD_REWARD_COINS)} سکه رایگان</strong> بگیرد، با انتخاب خودش بنر اسپانسر را{' '}
              <strong>۱۰ ثانیه</strong> با تمرکز کامل مشاهده می‌کند و در صورت تمایل روی لینک سایت شما می‌زند.
            </p>
          </div>

          <div className="shrink-0 flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={onOpenRewardModal}
              className="min-h-[46px] px-5 rounded-xl bg-amber-800 hover:bg-amber-900 dark:bg-amber-600 text-white text-xs sm:text-sm font-bold flex items-center gap-2 cursor-pointer shadow-sm"
            >
              <Coins className="w-4 h-4 text-amber-300" />
              <span>دریافت سکه رایگان (مشاهده حامی)</span>
            </button>
          </div>
        </div>

        {/* Model Highlights */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
          <div className="rounded-2xl luxury-surface-subtle p-4 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-extrabold text-amber-800 dark:text-amber-300">
              <Timer className="w-4 h-4" />
              <span>مکث ۱۰ ثانیه‌ای اختیاری</span>
            </div>
            <p className="text-xs leading-6 text-slate-600 dark:text-slate-300">
              تایمر فقط زمانی جلو می‌رود که کاربر صفحه را باز نگه دارد؛ بنابراین برند شما واقعاً دیده و خوانده می‌شود.
            </p>
          </div>

          <div className="rounded-2xl luxury-surface-subtle p-4 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-extrabold text-amber-800 dark:text-amber-300">
              <Clock className="w-4 h-4" />
              <span>محدودیت ضداسپم (۳ ساعت / ۲ بار)</span>
            </div>
            <p className="text-xs leading-6 text-slate-600 dark:text-slate-300">
              هر دستگاه در هر بازه ۳ ساعته حداکثر ۲ تبلیغ می‌بیند تا ارزش سکه‌ها و کیفیت واقعی کلیک‌ها حفظ شود.
            </p>
          </div>

          <div className="rounded-2xl luxury-surface-subtle p-4 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-extrabold text-amber-800 dark:text-amber-300">
              <Sparkles className="w-4 h-4" />
              <span>بخش‌های رایگان همیشه باز</span>
            </div>
            <p className="text-xs leading-6 text-slate-600 dark:text-slate-300">
              شروع با {toPersianDigits(STARTER_COINS)} سکه +{' '}
              {toPersianDigits(DAILY_BONUS_COINS)} سکه هدیه روزانه خودکار؛ همه ابزارهای آفلاین، رادیو، لیست خرید و تماس همیشه رایگان هستند.
            </p>
          </div>
        </div>
      </section>

      {/* Refigho branded coin visual — presentation only */}
      <section className="relative overflow-hidden rounded-[2rem] border border-amber-400/30 bg-[#090909] p-6 sm:p-9 text-white shadow-[0_22px_70px_rgba(0,0,0,0.35)]">
        <div className="pointer-events-none absolute -left-16 -top-20 h-64 w-64 rounded-full bg-amber-400/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -right-10 h-64 w-64 rounded-full bg-yellow-600/10 blur-3xl" />
        <div className="relative grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_220px] items-center gap-7">
          <div className="space-y-3 text-center md:text-right">
            <div className="inline-flex items-center gap-2 rounded-full border border-amber-300/30 bg-amber-300/10 px-3 py-1 text-[11px] font-bold text-amber-200">
              <Sparkles className="h-3.5 w-3.5" /> کیف پول رسمی رفیقو
            </div>
            <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-amber-100">سکه‌های طلایی رفیقو</h2>
            <p className="mx-auto md:mx-0 max-w-xl text-xs sm:text-sm leading-7 text-zinc-300">
              سکه‌های مجازی برای استفاده از قابلیت‌های مشخص هوش مصنوعی رفیقو هستند. تعداد سکه، بسته‌های قابل خرید، قیمت نهایی و روش پرداخت پیش از خرید به کاربر نمایش داده می‌شود و پرداخت خرید سکه فقط از طریق درگاه رسمی مایکت انجام می‌گیرد.
            </p>
            <div className="flex flex-wrap justify-center md:justify-start gap-2 pt-1 text-[11px] font-semibold text-amber-100/90">
              <span className="rounded-full border border-amber-300/20 bg-white/5 px-3 py-1.5">نمایش تعداد و قیمت</span>
              <span className="rounded-full border border-amber-300/20 bg-white/5 px-3 py-1.5">پرداخت درون‌برنامه‌ای مایکت</span>
              <span className="rounded-full border border-amber-300/20 bg-white/5 px-3 py-1.5">نمایش موجودی کیف پول</span>
            </div>
          </div>
          <div className="mx-auto flex h-52 w-52 items-center justify-center [perspective:900px]">
            <div className="refigho-coin-spin relative flex h-40 w-40 items-center justify-center rounded-full border-[7px] border-[#f7d879] bg-[radial-gradient(circle_at_32%_25%,#fff4bd_0%,#f5d36b_18%,#bd8422_48%,#70430c_76%,#f5d36b_100%)] shadow-[0_0_0_5px_rgba(211,161,54,0.18),0_18px_45px_rgba(0,0,0,0.65),inset_0_0_0_3px_rgba(255,255,255,0.45),inset_0_-8px_14px_rgba(74,42,4,0.45)]">
              <div className="absolute inset-[7px] rounded-full border border-[#fff0b0]/80 shadow-[inset_0_0_0_2px_rgba(112,67,12,0.25)]" />
              <div className="relative flex h-24 w-24 flex-col items-center justify-center rounded-full border border-[#fff0b0]/70 bg-[linear-gradient(145deg,#fff0b0,#d39b32_55%,#8a5714)] text-[#241505] shadow-[inset_0_2px_7px_rgba(255,255,255,0.7),0_3px_8px_rgba(75,42,4,0.45)]">
                <Bot className="h-12 w-12 stroke-[1.8]" />
                <span className="mt-0.5 text-[9px] font-black tracking-[0.18em]">REFIGHO</span>
              </div>
              <span className="absolute -bottom-5 rounded-full border border-amber-200/50 bg-[#17110a] px-3 py-1 text-[9px] font-black tracking-[0.22em] text-amber-200 shadow-lg">REFIGHO COIN</span>
            </div>
          </div>
        </div>
        <style>{`@keyframes refighoCoinTurn { 0% { transform: rotateY(0deg) rotateZ(-4deg); } 50% { transform: rotateY(180deg) rotateZ(4deg); } 100% { transform: rotateY(360deg) rotateZ(-4deg); } } .refigho-coin-spin { transform-style: preserve-3d; animation: refighoCoinTurn 9s linear infinite; } @media (prefers-reduced-motion: reduce) { .refigho-coin-spin { animation: none; } }`}</style>
      </section>

      {/* Clear separation: rewarded viewing is not an advertiser campaign purchase. */}
      <section className="rounded-3xl border border-amber-400/25 bg-gradient-to-br from-[#11100d] via-[#17130b] to-[#090909] p-5 sm:p-7 text-white shadow-xl space-y-5">
        <div className="flex items-center gap-2 text-amber-200"><EyeOff className="h-5 w-5" /><h2 className="text-lg font-black">تبلیغ اختیاری برای دریافت سکه هدیه</h2></div>
        <p className="text-xs sm:text-sm leading-7 text-zinc-300">این بخش با خرید کمپین تبلیغاتی تفاوت دارد: کاربر رفیقو می‌تواند داوطلبانه تبلیغ حامی را مشاهده کند و در صورت تکمیل زمان نمایش، پاداش سکه اعلام‌شده را دریافت کند. مشاهده تبلیغ اجباری نیست و استفاده از بخش‌های رایگان برنامه به آن وابسته نیست.</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-2xl border border-amber-200/15 bg-white/5 p-4"><div className="text-[11px] font-bold text-amber-200">۱. انتخاب کاربر</div><p className="mt-2 text-xs leading-6 text-zinc-300">کاربر خودش گزینه دریافت سکه از طریق مشاهده حامی را انتخاب می‌کند.</p></div>
          <div className="rounded-2xl border border-amber-200/15 bg-white/5 p-4"><div className="text-[11px] font-bold text-amber-200">۲. مشاهده تبلیغ</div><p className="mt-2 text-xs leading-6 text-zinc-300">بنر و معرفی برند نمایش داده می‌شود؛ رفتن به لینک مقصد اختیاری است.</p></div>
          <div className="rounded-2xl border border-amber-200/15 bg-white/5 p-4"><div className="text-[11px] font-bold text-amber-200">۳. دریافت پاداش</div><p className="mt-2 text-xs leading-6 text-zinc-300">پس از تکمیل شرایط نمایش، {toPersianDigits(DEFAULT_AD_REWARD_COINS)} سکه به‌عنوان پاداش نمایش داده می‌شود.</p></div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300/20 bg-black/30 px-4 py-3"><span className="text-xs text-zinc-300">پاداش هر مشاهده کامل</span><strong className="text-lg text-amber-200">+{toPersianDigits(DEFAULT_AD_REWARD_COINS)} سکه</strong><button type="button" onClick={onOpenRewardModal} className="min-h-[42px] rounded-xl bg-amber-300 px-4 text-xs font-black text-[#211606] hover:bg-amber-200">مشاهده تبلیغ و دریافت سکه</button></div>
      </section>

      {/* Myket coin store */}
      <section className="luxury-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300">
              <Coins className="w-5 h-5" />
              <h2 className="text-lg font-extrabold">خرید سکه از مایکت</h2>
            </div>
            <p className="text-xs leading-6 text-slate-600 dark:text-slate-300 mt-1">
              موجودی فعلی شما: <strong className="text-amber-700 dark:text-amber-300">{toPersianDigits(coins)} سکه</strong>
              {' '}· خرید بسته سکه فقط از طریق درون‌پرداخت رسمی مایکت انجام می‌شود.
            </p>
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">رسید خرید پیش از واریز سکه در سرور بررسی می‌شود</span>
        </div>

        {coinStoreLoading ? (
          <div className="flex items-center gap-2 text-xs text-slate-500 py-3"><Loader2 className="w-4 h-4 animate-spin" /> در حال دریافت بسته‌های سکه از مایکت...</div>
        ) : coinStore.packs.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {coinStore.packs.map((pack) => (
              <article key={pack.sku} className="rounded-2xl border border-[var(--luxury-border)] bg-[var(--luxury-subtle)] p-4 flex flex-col gap-3">
                <div>
                  <div className="text-sm font-extrabold text-slate-900 dark:text-white">{pack.title}</div>
                  <div className="text-xl font-black text-amber-700 dark:text-amber-300 mt-1">{toPersianDigits(pack.coins)} سکه</div>
                  {pack.price
                    ? <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">قیمت مایکت: {pack.price}</div>
                    : <div className="text-xs text-amber-700 dark:text-amber-300 mt-1">قیمت این محصول هنوز از مایکت دریافت نشده است</div>}
                </div>
                <button
                  type="button"
                  disabled={!!buyingSku || !!coinStore.warning || !pack.price?.trim()}
                  onClick={() => void handleBuyCoinPack(pack.sku)}
                  className="min-h-[44px] rounded-xl bg-amber-800 hover:bg-amber-900 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-extrabold flex items-center justify-center gap-2"
                >
                  {buyingSku === pack.sku
                    ? <Loader2 className="w-4 h-4 animate-spin" />
                    : <Coins className="w-4 h-4" />}
                  {buyingSku === pack.sku
                    ? 'در حال اتصال به مایکت...'
                    : !pack.price?.trim()
                      ? 'فعلاً در مایکت فعال نیست'
                      : 'خرید با مایکت'}
                </button>
              </article>
            ))}
          </div>
        ) : (
          <div className="rounded-xl luxury-surface-subtle px-4 py-3 text-xs leading-6 text-slate-600 dark:text-slate-300">
            بسته‌های خرید هنوز در پیکربندی امن فروشگاه تعریف نشده‌اند؛ تا آن زمان هیچ مبلغی دریافت نمی‌شود و موجودی سکه قابل خرید نیست.
          </div>
        )}
        {coinStore.warning && <p className="text-xs leading-6 text-amber-700 dark:text-amber-300">{coinStore.warning}</p>}
      </section>

      {/* Myket campaign catalog: displayed prices are fetched from the official Myket billing SDK. */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
              کمپین‌های تبلیغاتی و اسپانسری
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              جزئیات و قیمت هر کمپین از فروشگاه رسمی مایکت دریافت می‌شود؛ ثبت سفارش و پرداخت نیز داخل برنامه انجام می‌گیرد.
            </p>
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">پس از پرداخت، سفارش برای بررسی و اجرای تبلیغ ثبت می‌شود.</span>
        </div>

        {campaignStoreLoading ? (
          <div className="flex items-center gap-2 text-xs text-slate-500 py-3"><Loader2 className="w-4 h-4 animate-spin" /> در حال دریافت کمپین‌ها و قیمت از مایکت...</div>
        ) : campaignStore.campaigns.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            {campaignStore.campaigns.map((campaign) => {
              const features: Record<string, string[]> = {
                starter: ['نمایش بنر، عنوان و متن معرفی', 'مدت اجرای ۷ روزه', 'گزارش بازدید و کلیک'],
                standard: ['نمایش در چرخه تبلیغات اسپانسری', 'مدت اجرای ۳۰ روزه', 'امکان اصلاح محتوای تبلیغ با هماهنگی مدیر'],
                featured: ['اولویت بالاتر در صف نمایش', 'پاداش سکه بیشتر برای مشاهده تبلیغ', 'گزارش بازدید و کلیک'],
                exclusive: ['نمایش انحصاری برند در مدت قرارداد', 'عدم نمایش تبلیغ رقیب در دوره کمپین', 'نمایش نام اسپانسر در بخش حمایت'],
              };
              return (
                <article key={campaign.sku} className="luxury-card rounded-2xl p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-3">
                    <div className="text-xs font-bold text-amber-700 dark:text-amber-300">{toPersianDigits(campaign.durationDays)} روز</div>
                    <h3 className="text-base font-extrabold text-slate-900 dark:text-white">{campaign.title}</h3>
                    <div className="rounded-xl luxury-surface-subtle px-3.5 py-2.5 space-y-1">
                      <div className="text-base font-black text-amber-800 dark:text-amber-300">
                        {campaign.price ? `مبلغ قابل پرداخت در مایکت: ${campaign.price}` : 'مبلغ نهایی هنوز در فروشگاه مایکت فعال نشده است'}
                      </div>
                      {!campaign.price && <div className="text-[10px] leading-5 text-amber-700 dark:text-amber-300">تا زمانی که قیمت رسمی این شناسه در فروشگاه مایکت دریافت نشود، دکمه خرید غیرفعال می‌ماند.</div>}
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
                    disabled={!!buyingCampaignSku || !campaign.price?.trim() || !campaignStore.available || !!campaignStore.warning}
                    onClick={() => setSelectedCampaignSku(campaign.sku)}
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
            فهرست کمپین‌ها هنوز در کاتالوگ امن سرور تعریف نشده است؛ تا زمان فعال‌شدن محصولات در مایکت، سفارش و پرداختی انجام نمی‌شود.
          </div>
        )}
        <section className="rounded-3xl border border-amber-400/25 bg-[#0d0d0c] p-5 sm:p-6 text-white space-y-4">
          <div className="flex items-center gap-2 text-amber-200"><ShieldCheck className="h-5 w-5" /><h3 className="text-base font-black">جزئیات خرید کمپین و روند ارائه خدمات</h3></div>
          <p className="text-xs leading-7 text-zinc-300">هر کمپین یک خدمت تبلیغاتی مستقل است. عنوان طرح، مدت اجرا، امکانات و مبلغ قابل پرداخت در کارت همان کمپین نمایش داده می‌شود. مبلغ نهایی، همان قیمت دریافت‌شده از فروشگاه رسمی مایکت است؛ پیش از تأیید پرداخت، صفحه پرداخت مایکت به خریدار نمایش داده می‌شود.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-2xl border border-white/10 bg-white/5 p-4"><strong className="text-xs text-amber-200">۱. انتخاب طرح</strong><p className="mt-2 text-xs leading-6 text-zinc-300">خریدار عنوان کمپین، مدت و امکانات درج‌شده در کارت را بررسی و طرح موردنظر را انتخاب می‌کند.</p></div>
            <div className="rounded-2xl border border-white/10 bg-white/5 p-4"><strong className="text-xs text-amber-200">۲. تکمیل سفارش</strong><p className="mt-2 text-xs leading-6 text-zinc-300">نام کسب‌وکار، عنوان و متن تبلیغ، لینک مقصد، اطلاعات تماس و در صورت نیاز لینک بنر ثبت می‌شود.</p></div>
            <div className="rounded-2xl border border-white/10 bg-white/5 p-4"><strong className="text-xs text-amber-200">۳. پرداخت در مایکت</strong><p className="mt-2 text-xs leading-6 text-zinc-300">پرداخت مبلغ همان کمپین از طریق درون‌پرداخت رسمی مایکت انجام می‌شود؛ بدون پرداخت موفق، سفارش خریداری‌شده ثبت نمی‌شود.</p></div>
            <div className="rounded-2xl border border-white/10 bg-white/5 p-4"><strong className="text-xs text-amber-200">۴. بررسی و اجرا</strong><p className="mt-2 text-xs leading-6 text-zinc-300">محتوا از نظر کامل‌بودن و ضوابط تبلیغاتی بررسی می‌شود؛ پس از تأیید، طبق مشخصات طرح اجرا و وضعیت سفارش در رفیقو پیگیری می‌شود.</p></div>
          </div>
          <div className="rounded-2xl border border-amber-200/15 bg-amber-200/5 p-4 text-xs leading-7 text-amber-50/90"><strong>نکات شفاف برای خریدار:</strong> ثبت سفارش به معنی انتشار فوری یا تضمین تعداد مشخصی بازدید و کلیک نیست. زمان‌بندی و محل نمایش تابع طرح انتخابی و تأیید محتوای ارسالی است. لینک مقصد و تصویر بنر باید متعلق به سفارش‌دهنده یا دارای مجوز استفاده باشد.</div>
        </section>

        {selectedCampaignSku && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void handleBuyCampaign(selectedCampaignSku, campaignOrderDetails);
            }}
            className="luxury-card rounded-2xl p-5 sm:p-6 space-y-4 border border-amber-400/40"
          >
            <div>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">اطلاعات سفارش تبلیغاتی</h3>
              <p className="text-xs leading-6 text-slate-500 dark:text-slate-400">اطلاعات زیر برای بررسی سفارش ثبت می‌شود. پس از انتخاب طرح، پرداخت فقط از طریق درون‌پرداخت مایکت انجام می‌شود و سفارش پرداخت‌شده برای بررسی و اجرای تبلیغ در رفیقو ثبت خواهد شد.</p>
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
                <input required type="url" maxLength={500} value={campaignOrderDetails.targetUrl} onChange={(e) => setCampaignOrderDetails((v) => ({...v, targetUrl: e.target.value}))} className="w-full rounded-xl border border-[var(--luxury-border)] bg-[var(--luxury-surface)] px-3 py-2.5 text-sm" placeholder="https://example.com" dir="ltr" />
              </label>
              <label className="space-y-1 text-xs font-semibold text-slate-700 dark:text-slate-200">
                لینک تصویر بنر (اختیاری)
                <input type="url" maxLength={800} value={campaignOrderDetails.imageUrl || ''} onChange={(e) => setCampaignOrderDetails((v) => ({...v, imageUrl: e.target.value}))} className="w-full rounded-xl border border-[var(--luxury-border)] bg-[var(--luxury-surface)] px-3 py-2.5 text-sm" placeholder="https://example.com/banner.jpg" dir="ltr" />
              </label>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={!!buyingCampaignSku} className="min-h-[44px] px-5 rounded-xl bg-amber-800 hover:bg-amber-900 disabled:opacity-50 text-white text-xs font-extrabold flex items-center gap-2">
                {buyingCampaignSku ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShoppingCart className="w-4 h-4" />}
                پرداخت و ثبت نهایی سفارش با مایکت
              </button>
              <button type="button" disabled={!!buyingCampaignSku} onClick={() => setSelectedCampaignSku(null)} className="min-h-[44px] px-4 rounded-xl border border-[var(--luxury-border)] text-xs font-bold text-slate-600 dark:text-slate-300">انصراف</button>
            </div>
          </form>
        )}
        {campaignStore.warning && <p className="text-xs leading-6 text-amber-700 dark:text-amber-300">{campaignStore.warning}</p>}
      </section>

      {/* Transparent Coin System Overview */}
      <section className="luxury-card p-6 sm:p-7 space-y-4">
        <div className="flex items-center gap-2 text-xs font-bold text-amber-700 dark:text-amber-300">
          <Megaphone className="w-4 h-4" />
          <span>شفافیت کامل سیستم سکه رفیقو</span>
        </div>
        <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
          کدام بخش‌ها با سکه کار می‌کنند و کدام بخش‌ها همیشه رایگان‌اند؟
        </h2>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-2xl luxury-surface-subtle p-4 space-y-2.5">
            <div className="text-xs font-extrabold text-slate-900 dark:text-white">
              ۷ قابلیت هوش مصنوعی متصل به سکه (تامین هزینه سرور):
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {Object.entries(COIN_COSTS).map(([key, item]) => (
                <div
                  key={key}
                  className="rounded-xl border border-[var(--luxury-border)] bg-[var(--luxury-surface)] px-3 py-2 flex items-center justify-between gap-2 text-xs"
                >
                  <span className="font-semibold text-slate-800 dark:text-slate-100">{item.label}</span>
                  <span className="font-mono-num font-extrabold text-amber-700 dark:text-amber-300 shrink-0">
                    {toPersianDigits(item.cost)} سکه
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl luxury-surface-subtle p-4 space-y-2.5">
            <div className="text-xs font-extrabold text-amber-800 dark:text-amber-300">
              بخش‌های کاملاً رایگان و نامحدود (بدون نیاز به سکه):
            </div>
            <ul className="text-xs leading-7 text-slate-700 dark:text-slate-200 space-y-1">
              <li>• برنامه‌ریزی اهداف، عادت‌ها، لیست خرید و آلارم/ویبره بین دو گوشی</li>
              <li>• مدیریت هزینه‌ها، تسویه حساب، اقساط، داروها و پرونده سلامت خانواده</li>
              <li>• اعلام صوتی تماس ورودی و پیامک (موتورهای آفلاین داخل گوشی)</li>
              <li>• پخش رادیوهای زنده ایران و جهان + ۴ موتور صوتی آفلاین</li>
              <li>• فرمان‌های آفلاین دستیار صوتی و همگام‌سازی ابری بین دو گوشی</li>
            </ul>
          </div>
        </div>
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
