import {apiUrl, fetchWithRetry, safeReadJsonResponse} from './apiConfig';
import {deviceAuthHeaders} from './deviceId';
import {auth} from './firebaseClient';
import type {CoinGatedFeatureKey, SponsorAdItem, SponsorPackageTier, SponsorAdPlacement} from '../types/app';
import {sponsorAdminGet, sponsorAdminSend, sponsorPublicGet} from './sponsorApiClient';

export const SPONSOR_CONTACT_PROFILE_URL = 'https://tapnfc.ir/bahman-mousaali';

export {
  DEFAULT_SPONSOR_PRICING,
  formatSponsorPriceLabel,
  loadSponsorPricing,
  saveSponsorPricing,
  subscribeSponsorPricing,
} from './sponsorPricing';
export type {SponsorPricing} from './sponsorPricing';

export const SPONSOR_PACKAGE_PRESETS: Record<
  SponsorPackageTier,
  {
    id: SponsorPackageTier;
    label: string;
    shortLabel: string;
    durationDays: number;
    priority: number;
    hint: string;
  }
> = {
  starter: {
    id: 'starter',
    label: 'تبلیغ آزمایشی یک‌روزه',
    shortLabel: 'آزمایشی ۱ روزه',
    durationDays: 1,
    priority: 3,
    hint: 'جایگاه پایه برای آزمون تبلیغ با بودجه محدود',
  },
  standard: {
    id: 'standard',
    label: 'تبلیغ اقتصادی هفت‌روزه',
    shortLabel: 'اقتصادی ۷ روزه',
    durationDays: 7,
    priority: 5,
    hint: 'نمایش متعادل با اولویت استاندارد',
  },
  featured: {
    id: 'featured',
    label: 'تبلیغ ویژه چهارده‌روزه',
    shortLabel: 'ویژه ۱۴ روزه',
    durationDays: 14,
    priority: 8,
    hint: 'اولویت بالاتر در چرخه نمایش و گزارش عملکرد',
  },
  exclusive: {
    id: 'exclusive',
    label: 'اسپانسر انحصاری سی‌روزه',
    shortLabel: 'انحصاری ۳۰ روزه',
    durationDays: 30,
    priority: 10,
    hint: 'جایگاه انحصاری و اولویت ویژه برای برند',
  },
};

export const STARTER_COINS = 0;
export const DAILY_BONUS_COINS = 0;
export const DEFAULT_AD_REWARD_COINS = 0;
export const DEFAULT_AD_DURATION_SECONDS = 10;

export interface SponsorPlacementSettings {
  today: boolean;
  footer: boolean;
  bannerWidth: number;
  bannerHeight: number;
}
export const DEFAULT_SPONSOR_PLACEMENTS: SponsorPlacementSettings = {today: true, footer: true, bannerWidth: 100, bannerHeight: 176};

export function subscribeSponsorPlacementSettings(
  onUpdate: (settings: SponsorPlacementSettings) => void,
  onError?: (message: string) => void
): () => void {
  let stopped = false;
  const refresh = async () => {
    try {
      const result = await sponsorPublicGet<{settings?: Partial<SponsorPlacementSettings>}>('/settings');
      if (stopped) return;
      const value = result.settings ?? {};
      onUpdate({
        today: typeof value.today === 'boolean' ? value.today : DEFAULT_SPONSOR_PLACEMENTS.today,
        footer: typeof value.footer === 'boolean' ? value.footer : DEFAULT_SPONSOR_PLACEMENTS.footer,
        bannerWidth: typeof value.bannerWidth === 'number' ? Math.max(65, Math.min(100, Math.round(value.bannerWidth))) : DEFAULT_SPONSOR_PLACEMENTS.bannerWidth,
        bannerHeight: typeof value.bannerHeight === 'number' ? Math.max(80, Math.min(260, Math.round(value.bannerHeight))) : DEFAULT_SPONSOR_PLACEMENTS.bannerHeight,
      });
    } catch (error) {
      if (!stopped) onError?.(formatSponsorErrorFa(error, 'خواندن تنظیمات جایگاه تبلیغات ناموفق بود.'));
    }
  };
  void refresh();
  const timer = window.setInterval(() => { void refresh(); }, 30000);
  return () => { stopped = true; window.clearInterval(timer); };
}

export async function saveSponsorPlacementSettings(settings: SponsorPlacementSettings): Promise<boolean> {
  const payload = {
    today: Boolean(settings.today),
    footer: Boolean(settings.footer),
    bannerWidth: Math.max(65, Math.min(100, Math.round(settings.bannerWidth || DEFAULT_SPONSOR_PLACEMENTS.bannerWidth))),
    bannerHeight: Math.max(80, Math.min(260, Math.round(settings.bannerHeight || DEFAULT_SPONSOR_PLACEMENTS.bannerHeight))),
  };
  await sponsorAdminSend<{ok: boolean}>('/admin/settings/placements', 'PUT', payload);
  return true;
}

const WALLET_STORAGE_KEY = 'hamseda_coin_wallet_v1';
const WALLET_TOKEN_STORAGE_KEY = 'hamseda_coin_wallet_token_v1';

export const COIN_COSTS: Record<CoinGatedFeatureKey, {cost: number; label: string}> = {
  ai_morning_message: {cost: 5, label: 'تولید پیام روز هوشمند'},
  ai_special_message: {cost: 5, label: 'ساخت پیام مناسبتی هوشمند'},
  ai_movies_discover: {cost: 5, label: 'پیشنهادگر هوشمند فیلم و سریال'},
  ai_music_discover: {cost: 5, label: 'جستجوی آنلاین پلی‌لیست موسیقی'},
  ai_assistant_online: {cost: 3, label: 'پرسش‌وپاسخ آنلاین دستیار هوشمند'},
  ai_studio_voice: {cost: 5, label: 'ساخت صدای استودیویی فارسی'},
  ai_phonetic: {cost: 2, label: 'تحلیل هوشمند تلفظ دوزبانه'},
};

export interface AdQuotaStatus {
  usedInWindow: number;
  maxPerWindow: number;
  remainingInWindow: number;
  windowHours: number;
  nextAvailableAt: number | null;
  remainingMs: number;
}

export type SocialSponsorMissionId = 'instagram_tapnfc' | 'bale_tapnfc';

export interface SocialSponsorMissionInfo {
  id: SocialSponsorMissionId;
  platform: 'instagram' | 'bale';
  title: string;
  subtitle: string;
  handleDisplay: string;
  url: string;
  rewardCoins: number;
  minAwaySeconds: number;
}

export const SOCIAL_SPONSOR_MISSIONS: SocialSponsorMissionInfo[] = [
  {
    id: 'instagram_tapnfc',
    platform: 'instagram',
    title: 'بازدید صفحه اینستاگرام اسپانسر (TapNFC)',
    subtitle: 'صفحه را باز کنید و به رفیقو برگردید؛ دریافت پاداش یک‌بار برای هر کاربر است.',
    handleDisplay: '@tapnfc.ir',
    url: 'https://instagram.com/tapnfc.ir',
    rewardCoins: 150,
    minAwaySeconds: 0,
  },
  {
    id: 'bale_tapnfc',
    platform: 'bale',
    title: 'بازدید کانال رسمی بله (TapNFC)',
    subtitle: 'کانال را باز کنید و به رفیقو برگردید؛ دریافت پاداش یک‌بار برای هر کاربر است.',
    handleDisplay: 'ble.ir/join/3FruE362Hv',
    url: 'https://ble.ir/join/3FruE362Hv',
    rewardCoins: 150,
    minAwaySeconds: 0,
  },
];

export interface WalletSnapshot {
  coins: number;
  lastDailyBonusDate: string;
  totalAdsWatched: number;
  adQuota?: AdQuotaStatus;
  claimedSocialMissions?: string[];
}

export interface MyketCampaignOrder {
  id: string;
  orderId: string;
  uid: string;
  sku: string;
  campaignId: string;
  title: string;
  priceLabel: string;
  durationDays: number;
  packageTier: SponsorPackageTier;
  brandName: string;
  adTitle: string;
  description: string;
  targetUrl: string;
  imageUrl: string;
  contactName: string;
  contactPhone: string;
  status: 'awaiting_admin_review' | 'in_progress' | 'completed' | 'rejected';
  createdAt: number;
}

export class SponsorAdCooldownError extends Error {
  adQuota: AdQuotaStatus;
  constructor(message: string, adQuota: AdQuotaStatus) {
    super(message);
    this.name = 'SponsorAdCooldownError';
    this.adQuota = adQuota;
  }
}

export function formatCooldownDurationFa(remainingMs: number): string {
  const safeMs = Math.max(0, Math.round(remainingMs));
  const totalSec = Math.ceil(safeMs / 1000);
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const toFa = (n: number) => String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
  const pad2 = (n: number) => toFa(Number(n)).padStart(2, '۰');
  return `${toFa(hours)}:${pad2(mins)}:${pad2(secs)}`;
}

const pendingReceiptByFeature = new Map<CoinGatedFeatureKey, string>();
const lastMetricCooldownByKey = new Map<string, number>();

function getTodayDateKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function normalizeSponsorUrlInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^[a-z0-9.-]+\.[a-z]{2,}([/:?#].*)?$/i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return trimmed;
}

export function sanitizeHttpUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || /[\s\u0000-\u001f]/.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.username || parsed.password) return null;
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

export function formatSponsorErrorFa(err: unknown, fallback = 'خطا در عملیات تبلیغات.'): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  if (!raw) return fallback;
  let extracted = raw;
  let diagnostic: {
    error?: string;
    errorCode?: string;
    operationType?: string;
    path?: string | null;
    authInfo?: {email?: string | null; emailVerified?: boolean | null; isAnonymous?: boolean | null};
  } | null = null;
  try {
    const parsed = JSON.parse(raw) as {
      error?: string;
      errorCode?: string;
      operationType?: string;
      path?: string | null;
      authInfo?: {email?: string | null; emailVerified?: boolean | null; isAnonymous?: boolean | null};
    };
    if (parsed && typeof parsed === 'object') {
      diagnostic = parsed;
      if (typeof parsed.error === 'string') extracted = parsed.error;
    }
  } catch {
    // Firebase may return a plain Error instead of the structured diagnostic.
  }
  const lower = `${diagnostic?.errorCode || ''} ${extracted}`.toLowerCase();
  if (lower.includes('permission-denied') || lower.includes('insufficient permissions')) {
    const user = auth.currentUser;
    const isExpectedOwner = Boolean(
      user && !user.isAnonymous &&
      user.email?.toLowerCase() === 'mehdi.secret7@gmail.com' &&
      user.emailVerified
    );
    if (!isExpectedOwner) {
      return 'نشست مدیر معتبر نیست؛ با حساب تأییدشده mehdi.secret7@gmail.com وارد شوید.';
    }
    const operation = diagnostic?.operationType === 'update' ? 'ذخیره تغییرات' :
      diagnostic?.operationType === 'create' ? 'ثبت اطلاعات' :
      diagnostic?.operationType === 'delete' ? 'حذف اطلاعات' : 'این عملیات';
    const path = diagnostic?.path ? ` مسیر: ${diagnostic.path}.` : '';
    const code = diagnostic?.errorCode || 'permission-denied';
    return `فایربیس اجازه ${operation} را نداد؛ این خطا به‌تنهایی به معنی ناهماهنگی نسخه قوانین نیست.${path} کد خطا: ${code}. توکن مدیر پیش از ذخیره تازه‌سازی شده است؛ اگر ادامه داشت، همین جزئیات مسیر و عملیات برای بررسی قوانین لازم است.`;
  }
  if (lower.includes('unavailable') || lower.includes('offline') || lower.includes('network')) {
    return 'ارتباط با سرور فایربیس برقرار نشد؛ اتصال اینترنت یا فیلترشکن را بررسی کنید.';
  }
  return extracted.length > 220 ? fallback : extracted;
}

export function readWalletSnapshot(): WalletSnapshot {
  const today = getTodayDateKey();
  try {
    const raw = localStorage.getItem(WALLET_STORAGE_KEY);
    if (!raw) {
      const initial: WalletSnapshot = {
        coins: STARTER_COINS,
        lastDailyBonusDate: today,
        totalAdsWatched: 0,
      };
      localStorage.setItem(WALLET_STORAGE_KEY, JSON.stringify(initial));
      return initial;
    }
    const parsed = JSON.parse(raw) as Partial<WalletSnapshot>;
    const coins =
      typeof parsed.coins === 'number' && Number.isFinite(parsed.coins)
        ? Math.max(0, Math.min(1_000_000, Math.round(parsed.coins)))
        : STARTER_COINS;
    const totalAdsWatched =
      typeof parsed.totalAdsWatched === 'number' && Number.isFinite(parsed.totalAdsWatched)
        ? Math.max(0, Math.round(parsed.totalAdsWatched))
        : 0;
    const lastBonus = typeof parsed.lastDailyBonusDate === 'string' ? parsed.lastDailyBonusDate : today;
    const claimedSocialMissions = Array.isArray(parsed.claimedSocialMissions)
      ? parsed.claimedSocialMissions.filter((x): x is string => typeof x === 'string')
      : [];

    return {
      coins,
      lastDailyBonusDate: lastBonus,
      totalAdsWatched,
      claimedSocialMissions,
    };
  } catch {
    return {coins: STARTER_COINS, lastDailyBonusDate: today, totalAdsWatched: 0, claimedSocialMissions: []};
  }
}

export function writeWalletSnapshot(next: WalletSnapshot): void {
  try {
    localStorage.setItem(WALLET_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

function readWalletToken(): string {
  try {
    return localStorage.getItem(WALLET_TOKEN_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

function writeWalletToken(token: string): void {
  try {
    if (token) {
      localStorage.setItem(WALLET_TOKEN_STORAGE_KEY, token);
    }
  } catch {
    // ignore storage errors
  }
}


export async function syncWalletWithServer(): Promise<WalletSnapshot | null> {
  try {
    const res = await fetchWithRetry(apiUrl('/api/wallet/bootstrap'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...deviceAuthHeaders(),
      },
      body: JSON.stringify({walletToken: readWalletToken()}),
    });
    const parsed = await safeReadJsonResponse<{wallet?: WalletSnapshot; walletToken?: string}>(res);
    if (!res.ok || parsed.isHtml || !parsed.data?.wallet || !parsed.data?.walletToken) {
      return null;
    }
    writeWalletToken(parsed.data.walletToken);
    writeWalletSnapshot(parsed.data.wallet);
    return parsed.data.wallet;
  } catch {
    return null;
  }
}

export async function spendCoinsOnServer(feature: CoinGatedFeatureKey): Promise<{
  ok: boolean;
  wallet?: WalletSnapshot;
  error?: string;
}> {
  const res = await fetchWithRetry(apiUrl('/api/wallet/spend'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...deviceAuthHeaders(),
    },
    body: JSON.stringify({
      feature,
      walletToken: readWalletToken(),
      idempotencyKey: typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    }),
  });
  const parsed = await safeReadJsonResponse<{
    wallet?: WalletSnapshot;
    walletToken?: string;
    spendReceiptToken?: string;
    error?: string;
  }>(res);

  if (parsed.isHtml || !parsed.data) {
    throw new Error('پاسخ معتبری از سرور کیف پول دریافت نشد.');
  }

  if (parsed.data.walletToken) {
    writeWalletToken(parsed.data.walletToken);
  }
  if (parsed.data.wallet) {
    writeWalletSnapshot(parsed.data.wallet);
  }

  if (res.status === 402 || !res.ok) {
    return {
      ok: false,
      wallet: parsed.data.wallet,
      error: parsed.data.error,
    };
  }

  if (parsed.data.spendReceiptToken) {
    pendingReceiptByFeature.set(feature, parsed.data.spendReceiptToken);
  }
  return {
    ok: true,
    wallet: parsed.data.wallet,
  };
}

export async function getAuthenticatedHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {'Content-Type': 'application/json'};
  try {
    Object.assign(headers, deviceAuthHeaders());
  } catch {
    // caller handles 401 cleanly
  }
  return headers;
}

export async function getCoinProtectedHeaders(feature: CoinGatedFeatureKey): Promise<Record<string, string>> {
  const headers = await getAuthenticatedHeaders();
  const receipt = pendingReceiptByFeature.get(feature);
  if (receipt) {
    pendingReceiptByFeature.delete(feature);
    headers['X-Coin-Receipt'] = receipt;
  }
  return headers;
}

export async function startSponsorAdSession(adId: string): Promise<{
  sessionToken: string;
  rewardCoins: number;
  durationSeconds: number;
  mediaType?: 'image' | 'video';
  mediaUrl?: string;
  adQuota?: AdQuotaStatus;
}> {
  const res = await fetchWithRetry(apiUrl('/api/ads/session/start'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...deviceAuthHeaders(),
    },
    body: JSON.stringify({
      adId,
      walletToken: readWalletToken(),
    }),
  });
  const parsed = await safeReadJsonResponse<{
    code?: string;
    adQuota?: AdQuotaStatus;
    wallet?: WalletSnapshot;
    walletToken?: string;
    sessionToken?: string;
    rewardCoins?: number;
    durationSeconds?: number;
    mediaType?: 'image' | 'video';
    mediaUrl?: string;
    error?: string;
  }>(res);
  if (parsed.data?.walletToken) writeWalletToken(parsed.data.walletToken);
  if (parsed.data?.wallet) writeWalletSnapshot(parsed.data.wallet);
  if (res.status === 429) {
    // CDN may replace the 429 JSON body with HTML; still treat as cooldown, never a generic error.
    const quota = parsed.data?.adQuota ?? {
      usedInWindow: 1, maxPerWindow: 5, remainingInWindow: 4, windowHours: 24,
      nextAvailableAt: Date.now() + 3 * 60 * 60 * 1000, remainingMs: 3 * 60 * 60 * 1000,
    };
    throw new SponsorAdCooldownError(
      parsed.data?.error || 'سهمیه یا فاصله مجاز تبلیغ تکمیل است؛ نوبت بعدی بعد از پایان فاصله ۳ ساعته باز می‌شود.',
      quota
    );
  }
  if (parsed.isHtml || !res.ok || !parsed.data?.sessionToken) {
    throw new Error(parsed.data?.error || 'امکان شروع تایمر امن حامی وجود نداشت.');
  }
  return {
    sessionToken: parsed.data.sessionToken,
    rewardCoins: parsed.data.rewardCoins ?? DEFAULT_AD_REWARD_COINS,
    durationSeconds: parsed.data.durationSeconds ?? DEFAULT_AD_DURATION_SECONDS,
    mediaType: parsed.data.mediaType === 'video' ? 'video' : 'image',
    mediaUrl: typeof parsed.data.mediaUrl === 'string' ? parsed.data.mediaUrl : '',
    adQuota: parsed.data.adQuota,
  };
}

export async function reportSponsorAdProgress(sessionToken: string, elapsedSeconds: number): Promise<void> {
  const res = await fetchWithRetry(apiUrl('/api/ads/session/progress'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...deviceAuthHeaders(),
    },
    body: JSON.stringify({
      sessionToken,
      elapsedSeconds: Math.max(0, Math.min(20, Math.floor(elapsedSeconds))),
      walletToken: readWalletToken(),
    }),
  });
  const parsed = await safeReadJsonResponse<{error?: string}>(res);
  if (parsed.isHtml || !res.ok) throw new Error(parsed.data?.error || 'ثبت پیشرفت ویدئو ناموفق بود.');
}

export async function claimSponsorAdSession(sessionToken: string): Promise<{
  wallet: WalletSnapshot;
  earnedCoins: number;
}> {
  const res = await fetchWithRetry(apiUrl('/api/ads/session/claim'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...deviceAuthHeaders(),
    },
    body: JSON.stringify({
      sessionToken,
      walletToken: readWalletToken(),
    }),
  });
  const parsed = await safeReadJsonResponse<{
    code?: string;
    adQuota?: AdQuotaStatus;
    wallet?: WalletSnapshot;
    walletToken?: string;
    earnedCoins?: number;
    error?: string;
  }>(res);
  if (parsed.data?.walletToken) writeWalletToken(parsed.data.walletToken);
  if (parsed.data?.wallet) writeWalletSnapshot(parsed.data.wallet);
  if (res.status === 429) {
    // CDN may replace the 429 JSON body with HTML; still treat as cooldown, never a generic error.
    const quota = parsed.data?.adQuota ?? {
      usedInWindow: 1, maxPerWindow: 5, remainingInWindow: 4, windowHours: 24,
      nextAvailableAt: Date.now() + 3 * 60 * 60 * 1000, remainingMs: 3 * 60 * 60 * 1000,
    };
    throw new SponsorAdCooldownError(
      parsed.data?.error || 'سهمیه یا فاصله مجاز تبلیغ تکمیل است؛ نوبت بعدی بعد از پایان فاصله ۳ ساعته باز می‌شود.',
      quota
    );
  }
  if (parsed.isHtml || !res.ok || !parsed.data?.wallet || !parsed.data?.walletToken) {
    throw new Error(parsed.data?.error || 'تایید پاداش سکه از سرور انجام نشد.');
  }
  return {
    wallet: parsed.data.wallet,
    earnedCoins: parsed.data.earnedCoins ?? DEFAULT_AD_REWARD_COINS,
  };
}

export async function startSocialMissionSession(missionId: SocialSponsorMissionId): Promise<{
  missionToken: string;
  missionId: SocialSponsorMissionId;
  rewardCoins: number;
  minAwaySeconds: number;
}> {
  const res = await fetchWithRetry(apiUrl('/api/social-missions/start'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...deviceAuthHeaders(),
    },
    body: JSON.stringify({
      missionId,
      walletToken: readWalletToken(),
    }),
  });
  const parsed = await safeReadJsonResponse<{
    code?: string;
    missionToken?: string;
    missionId?: SocialSponsorMissionId;
    rewardCoins?: number;
    minAwaySeconds?: number;
    wallet?: WalletSnapshot;
    walletToken?: string;
    error?: string;
  }>(res);
  if (parsed.data?.walletToken) writeWalletToken(parsed.data.walletToken);
  if (parsed.data?.wallet) writeWalletSnapshot(parsed.data.wallet);
  if (parsed.isHtml || !res.ok || !parsed.data?.missionToken) {
    throw new Error(parsed.data?.error || 'امکان شروع بررسی عضویت وجود نداشت.');
  }
  return {
    missionToken: parsed.data.missionToken,
    missionId: parsed.data.missionId ?? missionId,
    rewardCoins: parsed.data.rewardCoins ?? 150,
    minAwaySeconds: parsed.data.minAwaySeconds ?? 0,
  };
}

export async function claimSocialMissionSession(missionToken: string): Promise<{
  wallet: WalletSnapshot;
  earnedCoins: number;
  missionId: SocialSponsorMissionId;
}> {
  const res = await fetchWithRetry(apiUrl('/api/social-missions/claim'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...deviceAuthHeaders(),
    },
    body: JSON.stringify({
      missionToken,
      walletToken: readWalletToken(),
    }),
  });
  const parsed = await safeReadJsonResponse<{
    wallet?: WalletSnapshot;
    walletToken?: string;
    earnedCoins?: number;
    missionId?: SocialSponsorMissionId;
    error?: string;
  }>(res);
  if (parsed.data?.walletToken) writeWalletToken(parsed.data.walletToken);
  if (parsed.data?.wallet) writeWalletSnapshot(parsed.data.wallet);
  if (parsed.isHtml || !res.ok || !parsed.data?.wallet || !parsed.data?.walletToken) {
    throw new Error(parsed.data?.error || 'تایید و ثبت سکه عضویت انجام نشد.');
  }
  return {
    wallet: parsed.data.wallet,
    earnedCoins: parsed.data.earnedCoins ?? 150,
    missionId: parsed.data.missionId ?? 'instagram_tapnfc',
  };
}

export async function getPrizeWheelStatus(): Promise<{
  enabled: boolean;
  prizes: Array<{coins: number; probability: number}>;
  nextAvailableAt: number;
  canSpin: boolean;
}> {
  const res = await fetchWithRetry(apiUrl('/api/rewards/wheel/status'), {
    method: 'GET',
    headers: {...deviceAuthHeaders()},
    cache: 'no-store',
  });
  const parsed = await safeReadJsonResponse<{
    enabled?: boolean;
    prizes?: Array<{coins: number; probability: number}>;
    nextAvailableAt?: number;
    canSpin?: boolean;
    error?: string;
  }>(res);
  if (parsed.isHtml || !res.ok || !parsed.data) {
    throw new Error(parsed.data?.error || 'دریافت وضعیت گردونه شانس ناموفق بود.');
  }
  return {
    enabled: Boolean(parsed.data.enabled),
    prizes: Array.isArray(parsed.data.prizes) ? parsed.data.prizes : [],
    nextAvailableAt: Number(parsed.data.nextAvailableAt || 0),
    canSpin: Boolean(parsed.data.canSpin),
  };
}

export async function spinPrizeWheel(requestKey = crypto.randomUUID()): Promise<{
  wallet: WalletSnapshot;
  prizeCoins: number;
  alreadySpun: boolean;
}> {
  const res = await fetchWithRetry(apiUrl('/api/rewards/wheel/spin'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...deviceAuthHeaders(),
    },
    body: JSON.stringify({requestKey, walletToken: readWalletToken()}),
  });
  const parsed = await safeReadJsonResponse<{
    wallet?: WalletSnapshot;
    walletToken?: string;
    prizeCoins?: number;
    alreadySpun?: boolean;
    error?: string;
  }>(res);
  if (parsed.data?.walletToken) writeWalletToken(parsed.data.walletToken);
  if (parsed.data?.wallet) writeWalletSnapshot(parsed.data.wallet);
  if (parsed.isHtml || !res.ok || !parsed.data?.wallet || typeof parsed.data.prizeCoins !== 'number') {
    throw new Error(parsed.data?.error || 'چرخاندن گردونه شانس ناموفق بود.');
  }
  return {
    wallet: parsed.data.wallet,
    prizeCoins: parsed.data.prizeCoins,
    alreadySpun: Boolean(parsed.data.alreadySpun),
  };
}

export const HOUSE_SPONSOR_AD: SponsorAdItem = {
  id: 'house-tapnfc',
  title: 'حمایت ویژه رفیقو · TapNFC.ir',
  description: 'کارت ویزیت هوشمند، منوی دیجیتال و تگ‌های NFC اختصاصی برای معرفی حرفه‌ای کسب‌وکار شما.',
  imageUrl: '',
  linkUrl: 'https://tapnfc.ir',
  rewardCoins: DEFAULT_AD_REWARD_COINS,
  durationSeconds: DEFAULT_AD_DURATION_SECONDS,
  active: true,
  impressions: 0,
  clicks: 0,
  createdByUid: 'house',
};

function getTimestampMillis(val: unknown): number {
  if (val && typeof val === 'object' && 'toMillis' in val && typeof (val as {toMillis?: unknown}).toMillis === 'function') {
    return (val as {toMillis: () => number}).toMillis();
  }
  return 0;
}


function mapDocToSponsorAd(id: string, data: Record<string, unknown>): SponsorAdItem {
  const tierRaw = typeof data.packageTier === 'string' ? data.packageTier : undefined;
  const packageTier: SponsorPackageTier =
    tierRaw === 'starter' || tierRaw === 'standard' || tierRaw === 'featured' || tierRaw === 'exclusive'
      ? tierRaw : 'standard';
  const defaultPriority = SPONSOR_PACKAGE_PRESETS[packageTier].priority;
  return {
    id: typeof data.id === 'string' ? data.id : id,
    title: String(data.title || 'آگهی حامی رفیقو'),
    description: String(data.description || ''),
    imageUrl: typeof data.imageUrl === 'string' ? data.imageUrl : '',
    mediaType: data.mediaType === 'video' ? 'video' : 'image',
    mediaUrl: typeof data.mediaUrl === 'string' ? data.mediaUrl : '',
    rewarded: Boolean(data.rewarded),
    linkUrl: typeof data.linkUrl === 'string' ? data.linkUrl : '',
    rewardCoins: typeof data.rewardCoins === 'number' ? data.rewardCoins : DEFAULT_AD_REWARD_COINS,
    durationSeconds: typeof data.durationSeconds === 'number' ? data.durationSeconds : DEFAULT_AD_DURATION_SECONDS,
    active: Boolean(data.active),
    packageTier,
    placement: data.placement === 'footer' || data.placement === 'both' ? data.placement : 'today',
    priority: typeof data.priority === 'number' ? Math.max(1, Math.min(10, Math.round(data.priority))) : defaultPriority,
    durationDays: typeof data.durationDays === 'number' ? Math.max(0, Math.round(data.durationDays)) : 0,
    expiresAt: typeof data.expiresAt === 'number' ? data.expiresAt : Number(data.expiresAt || 0),
    brandLabel: typeof data.brandLabel === 'string' ? data.brandLabel : '',
    bannerWidth: typeof data.bannerWidth === 'number' ? Math.max(65, Math.min(100, Math.round(data.bannerWidth))) : 100,
    bannerHeight: typeof data.bannerHeight === 'number' ? Math.max(80, Math.min(260, Math.round(data.bannerHeight))) : 160,
    impressions: typeof data.impressions === 'number' ? data.impressions : 0,
    clicks: typeof data.clicks === 'number' ? data.clicks : 0,
    createdByUid: String(data.createdByUid || 'php-admin'),
    createdAt: (() => {
      const raw = data.createdAt ?? data.created_at;
      if (typeof raw === 'number') return raw > 0 && raw < 1e12 ? raw * 1000 : raw;
      if (typeof raw === 'string' && raw) return Date.parse(raw.replace(' ', 'T') + (raw.includes('Z') ? '' : 'Z')) || 0;
      return 0;
    })(),
  };
}

export async function fetchActiveRewardedSponsorAds(): Promise<SponsorAdItem[]> {
  const result = await sponsorPublicGet<{ads?: Record<string, unknown>[]}>('/ads');
  return (Array.isArray(result.ads) ? result.ads : [])
    .map((item) => mapDocToSponsorAd(String(item.id || ''), item))
    .filter((ad) => ad.rewarded && isSponsorAdLive(ad));
}

export function isSponsorAdLive(ad: SponsorAdItem, now = Date.now()): boolean {
  if (!ad.active) return false;
  if (ad.rewarded) {
    if (!sanitizeHttpUrl(ad.mediaUrl || ad.imageUrl)) return false;
  } else if (!sanitizeHttpUrl(ad.linkUrl)) return false;
  if (typeof ad.expiresAt === 'number' && ad.expiresAt > 0 && ad.expiresAt < now) return false;
  return true;
}

export function getExclusiveFooterSponsor(
  ads: SponsorAdItem[],
  now = Date.now()
): {label: string; url: string; exclusive: boolean; imageUrl: string; bannerWidth: number; bannerHeight: number} | null {
  const footerAds = ads
    .filter((ad) => isSponsorAdLive(ad, now) && (ad.placement === 'footer' || ad.placement === 'both' || !ad.placement))
    .sort((a, b) => {
      const exclusiveRank = Number(b.packageTier === 'exclusive') - Number(a.packageTier === 'exclusive');
      return exclusiveRank || (b.priority ?? 5) - (a.priority ?? 5);
    });
  const selected = footerAds[0];
  return selected ? {label: selected.brandLabel?.trim() || selected.title, url: selected.linkUrl, exclusive: selected.packageTier === 'exclusive', imageUrl: selected.imageUrl || '', bannerWidth: selected.bannerWidth ?? 100, bannerHeight: selected.bannerHeight ?? 160} : null;
}


export async function fetchActiveSponsorAds(): Promise<SponsorAdItem[]> {
  const result = await sponsorPublicGet<{ads?: Record<string, unknown>[]}>('/ads/placements');
  return (Array.isArray(result.ads) ? result.ads : []).map((item) => mapDocToSponsorAd(String(item.id || ''), item));
}

export function subscribeActiveSponsorAds(
  onUpdate: (ads: SponsorAdItem[]) => void
): () => void {
  let stopped = false;
  const refresh = async () => {
    try {
      const ads = await fetchActiveSponsorAds();
      if (!stopped) onUpdate(ads);
    } catch (error) {
      console.warn('Active sponsor ads refresh failed:', error);
    }
  };
  void refresh();
  const timer = window.setInterval(() => { void refresh(); }, 60000);
  return () => { stopped = true; window.clearInterval(timer); };
}

export function pickSponsorAdForUser(ads: SponsorAdItem[], indexHint = 0): SponsorAdItem {
  const now = Date.now();
  const valid = ads.filter((a) => isSponsorAdLive(a, now));
  if (valid.length === 0) return HOUSE_SPONSOR_AD;

  // If an active non-expired Exclusive contract exists, suppress competitor ads completely
  const exclusiveAds = valid
    .filter((a) => a.packageTier === 'exclusive')
    .sort((a, b) => (b.priority ?? 10) - (a.priority ?? 10));
  if (exclusiveAds.length > 0) {
    return exclusiveAds[Math.abs(indexHint) % exclusiveAds.length];
  }

  // Otherwise sort by priority descending and weight featured/high-priority slots
  const sorted = [...valid].sort((a, b) => (b.priority ?? 5) - (a.priority ?? 5));
  const weighted: SponsorAdItem[] = [];
  for (const ad of sorted) {
    const p = ad.priority ?? 5;
    const copies = p >= 8 ? 3 : p >= 5 ? 2 : 1;
    for (let i = 0; i < copies; i += 1) {
      weighted.push(ad);
    }
  }
  return weighted[Math.abs(indexHint) % weighted.length];
}


export function subscribeAllSponsorAdsAdmin(
  onUpdate: (ads: SponsorAdItem[]) => void,
  onError: (msg: string) => void
): () => void {
  let stopped = false;
  const refresh = async () => {
    try {
      const result = await sponsorAdminSend<{ads?: Record<string, unknown>[]}>('/admin/ads', 'GET');
      if (stopped) return;
      const list = (Array.isArray(result.ads) ? result.ads : [])
        .map((item) => mapDocToSponsorAd(String(item.id || ''), item));
      onUpdate(list);
    } catch (error) {
      if (!stopped) onError(formatSponsorErrorFa(error, 'خطا در دریافت لیست آگهی‌ها'));
    }
  };
  void refresh();
  const timer = window.setInterval(() => { void refresh(); }, 15000);
  return () => { stopped = true; window.clearInterval(timer); };
}

export async function createSponsorAd(input: {
  title: string;
  description: string;
  imageUrl: string;
  mediaType?: 'image' | 'video';
  mediaUrl?: string;
  rewarded?: boolean;
  linkUrl: string;
  rewardCoins: number;
  durationSeconds: number;
  active: boolean;
  packageTier?: SponsorPackageTier;
  placement?: SponsorAdPlacement;
  priority?: number;
  durationDays?: number;
  expiresAt?: number;
  brandLabel?: string;
  bannerWidth?: number;
  bannerHeight?: number;
}): Promise<string> {
  const safeLink: string = input.linkUrl.trim() ? (sanitizeHttpUrl(input.linkUrl) ?? '') : '';
  if (!input.rewarded && !safeLink) throw new Error('لینک مقصد باید با https:// یا http:// شروع شود.');
  const safeImage = input.imageUrl.trim() ? sanitizeHttpUrl(input.imageUrl) : '';
  const safeMedia = input.mediaUrl?.trim() ? sanitizeHttpUrl(input.mediaUrl) : '';
  if (input.mediaUrl?.trim() && !safeMedia) throw new Error('نشانی فایل ویدئو معتبر نیست.');
  if (input.rewarded && !safeMedia && !safeImage) throw new Error('برای تبلیغ پاداشی، تصویر یا ویدئو لازم است.');
  const mediaType = input.mediaType === 'video' ? 'video' : 'image';
  const durationSeconds = input.rewarded ? (mediaType === 'image' ? 10 : Math.max(10, Math.min(20, Math.round(input.durationSeconds || 10)))) : Math.max(5, Math.min(60, Math.round(input.durationSeconds || DEFAULT_AD_DURATION_SECONDS)));
  if (input.imageUrl.trim() && !safeImage) throw new Error('نشانی تصویر بنر باید با https:// یا http:// شروع شود.');
  const packageTier = input.packageTier ?? 'standard';
  const durationDays = Math.max(0, Math.min(365, Math.round(input.durationDays ?? 0)));
  const result = await sponsorAdminSend<{ok: boolean; id?: string}>('/admin/ads', 'POST', {
    title: input.title.trim().slice(0, 120),
    description: input.description.trim().slice(0, 300),
    imageUrl: safeImage || '',
    mediaType,
    mediaUrl: safeMedia || '',
    rewarded: Boolean(input.rewarded),
    linkUrl: safeLink.slice(0, 1000),
    rewardCoins: Math.max(0, Math.min(500, Math.round(input.rewardCoins ?? 0))),
    durationSeconds,
    active: Boolean(input.active),
    packageTier,
    placement: input.placement ?? 'today',
    priority: Math.max(1, Math.min(10, Math.round(input.priority ?? SPONSOR_PACKAGE_PRESETS[packageTier].priority))),
    durationDays,
    expiresAt: typeof input.expiresAt === 'number' ? Math.max(0, Math.round(input.expiresAt)) : (durationDays ? Date.now() + durationDays * 86400000 : 0),
    brandLabel: (input.brandLabel || '').trim().slice(0, 60),
    bannerWidth: Math.max(65, Math.min(100, Math.round(input.bannerWidth ?? 100))),
    bannerHeight: Math.max(80, Math.min(260, Math.round(input.bannerHeight ?? 160))),
  });
  if (!result.ok || !result.id) throw new Error('ثبت تبلیغ در سرور کامل نشد.');
  return result.id;
}

export async function updateSponsorAd(adId: string, patch: {
  title?: string;
  description?: string;
  imageUrl?: string;
  mediaType?: 'image' | 'video';
  mediaUrl?: string;
  rewarded?: boolean;
  linkUrl?: string;
  rewardCoins?: number;
  durationSeconds?: number;
  active?: boolean;
  packageTier?: SponsorPackageTier;
  placement?: SponsorAdPlacement;
  priority?: number;
  durationDays?: number;
  expiresAt?: number;
  brandLabel?: string;
  bannerWidth?: number;
  bannerHeight?: number;
  impressions?: number;
  clicks?: number;
}): Promise<void> {
  if (!adId || !/^[A-Za-z0-9_-]{1,100}$/.test(adId)) throw new Error('شناسه تبلیغ معتبر نیست.');
  const fields: Record<string, unknown> = {};
  if (typeof patch.title === 'string') fields.title = patch.title.trim().slice(0, 120);
  if (typeof patch.description === 'string') fields.description = patch.description.trim().slice(0, 300);
  if (typeof patch.imageUrl === 'string') {
    const safe = patch.imageUrl.trim() ? sanitizeHttpUrl(patch.imageUrl) : '';
    if (patch.imageUrl.trim() && !safe) throw new Error('نشانی تصویر نامعتبر است.');
    fields.imageUrl = safe || '';
  }
  if (typeof patch.mediaType === 'string') fields.mediaType = patch.mediaType === 'video' ? 'video' : 'image';
  if (typeof patch.mediaUrl === 'string') {
    const safe = patch.mediaUrl.trim() ? sanitizeHttpUrl(patch.mediaUrl) : '';
    if (patch.mediaUrl.trim() && !safe) throw new Error('نشانی رسانه نامعتبر است.');
    fields.mediaUrl = safe || '';
  }
  if (typeof patch.rewarded === 'boolean') fields.rewarded = patch.rewarded;
  if (typeof patch.linkUrl === 'string') {
    const safe = patch.linkUrl.trim() ? sanitizeHttpUrl(patch.linkUrl) : '';
    if (!safe && !patch.rewarded) throw new Error('لینک مقصد باید معتبر باشد.');
    fields.linkUrl = safe;
  }
  if (typeof patch.rewardCoins === 'number') fields.rewardCoins = Math.max(0, Math.min(500, Math.round(patch.rewardCoins)));
  if (typeof patch.durationSeconds === 'number') fields.durationSeconds = patch.mediaType === 'video' ? Math.max(10, Math.min(20, Math.round(patch.durationSeconds))) : patch.rewarded ? 10 : Math.max(5, Math.min(60, Math.round(patch.durationSeconds)));
  if (typeof patch.active === 'boolean') fields.active = patch.active;
  if (patch.packageTier) fields.packageTier = patch.packageTier;
  if (patch.placement === 'today' || patch.placement === 'footer' || patch.placement === 'both') fields.placement = patch.placement;
  if (typeof patch.priority === 'number') fields.priority = Math.max(1, Math.min(10, Math.round(patch.priority)));
  if (typeof patch.durationDays === 'number') fields.durationDays = Math.max(0, Math.min(365, Math.round(patch.durationDays)));
  if (typeof patch.expiresAt === 'number') fields.expiresAt = Math.max(0, Math.round(patch.expiresAt));
  if (typeof patch.brandLabel === 'string') fields.brandLabel = patch.brandLabel.trim().slice(0, 60);
  if (typeof patch.bannerWidth === 'number') fields.bannerWidth = Math.max(65, Math.min(100, Math.round(patch.bannerWidth)));
  if (typeof patch.bannerHeight === 'number') fields.bannerHeight = Math.max(80, Math.min(260, Math.round(patch.bannerHeight)));
  if (typeof patch.impressions === 'number') fields.impressions = Math.max(0, Math.round(patch.impressions));
  if (typeof patch.clicks === 'number') fields.clicks = Math.max(0, Math.round(patch.clicks));
  if (!Object.keys(fields).length) return;
  await sponsorAdminSend<{ok: boolean}>(`/admin/ads/${encodeURIComponent(adId)}`, 'PATCH', fields);
}

export async function deleteSponsorAd(adId: string): Promise<void> {
  if (!adId || !/^[A-Za-z0-9_-]{1,100}$/.test(adId)) throw new Error('شناسه تبلیغ معتبر نیست.');
  await sponsorAdminSend<{ok: boolean}>(`/admin/ads/${encodeURIComponent(adId)}`, 'DELETE');
}

export function subscribeMyketCampaignOrders(
  onUpdate: (orders: MyketCampaignOrder[]) => void,
  onError: (message: string) => void
): () => void {
  let stopped = false;
  const refresh = async () => {
    try {
      const result = await sponsorAdminGet<{orders?: Record<string, unknown>[]}>('/admin/orders');
      if (stopped) return;
      const orders = (Array.isArray(result.orders) ? result.orders : []).map((data) => {
        const id = String(data.id || '');
        const createdRaw = data.created_at ?? data.createdAt;
        const createdAt = typeof createdRaw === 'number' ? createdRaw : (typeof createdRaw === 'string' ? (Date.parse(createdRaw.replace(' ', 'T') + (createdRaw.includes('Z') ? '' : 'Z')) || 0) : 0);
        return {
          id,
          orderId: typeof data.orderId === 'string' ? data.orderId : id,
          uid: typeof data.uid === 'string' ? data.uid : '',
          sku: typeof data.sku === 'string' ? data.sku : '',
          campaignId: typeof data.campaignId === 'string' ? data.campaignId : '',
          title: typeof data.title === 'string' ? data.title : 'کمپین تبلیغاتی',
          priceLabel: typeof data.priceLabel === 'string' ? data.priceLabel : '',
          durationDays: Number(data.durationDays || 0),
          packageTier: (typeof data.packageTier === 'string' ? data.packageTier : 'standard') as SponsorPackageTier,
          brandName: typeof data.brandName === 'string' ? data.brandName : '',
          adTitle: typeof data.adTitle === 'string' ? data.adTitle : '',
          description: typeof data.description === 'string' ? data.description : '',
          targetUrl: typeof data.targetUrl === 'string' ? data.targetUrl : '',
          imageUrl: typeof data.imageUrl === 'string' ? data.imageUrl : '',
          contactName: typeof data.contactName === 'string' ? data.contactName : '',
          contactPhone: typeof data.contactPhone === 'string' ? data.contactPhone : '',
          status: (typeof data.status === 'string' ? data.status : 'awaiting_admin_review') as MyketCampaignOrder['status'],
          createdAt,
        };
      });
      onUpdate(orders);
    } catch (error) {
      if (!stopped) onError(formatSponsorErrorFa(error, 'دریافت سفارش‌های تبلیغاتی ناموفق بود.'));
    }
  };
  void refresh();
  const timer = window.setInterval(() => { void refresh(); }, 15000);
  return () => { stopped = true; window.clearInterval(timer); };
}

export async function updateMyketCampaignOrderStatus(
  orderId: string,
  status: MyketCampaignOrder['status']
): Promise<void> {
  if (!orderId || !/^[a-zA-Z0-9_-]{1,128}$/.test(orderId)) throw new Error('شناسه سفارش معتبر نیست.');
  await sponsorAdminSend<{ok: boolean}>(`/admin/orders/${encodeURIComponent(orderId)}`, 'PATCH', {status});
}


function getSponsorVisitorId(): string {
  const key = 'refigho_sponsor_visitor_v1';
  try {
    let value = localStorage.getItem(key) || '';
    if (!value) {
      value = typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `visitor-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      localStorage.setItem(key, value);
    }
    return value;
  } catch {
    return `visitor-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }
}

export async function recordSponsorAdImpression(adId: string): Promise<void> {
  if (!adId || adId === HOUSE_SPONSOR_AD.id) return;
  const cooldownKey = `imp:${adId}`;
  const now = Date.now();
  if ((lastMetricCooldownByKey.get(cooldownKey) ?? 0) + 11000 > now) return;
  lastMetricCooldownByKey.set(cooldownKey, now);
  try {
    await fetch(`https://tapnfc.ir/refigho-api/metrics/impression/${encodeURIComponent(adId)}`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({deviceId: getSponsorVisitorId()}),
      credentials: 'omit',
    });
  } catch { /* non-fatal analytics failure */ }
}

export async function recordSponsorAdClick(adId: string): Promise<void> {
  if (!adId || adId === HOUSE_SPONSOR_AD.id) return;
  const cooldownKey = `clk:${adId}`;
  const now = Date.now();
  if ((lastMetricCooldownByKey.get(cooldownKey) ?? 0) + 11000 > now) return;
  lastMetricCooldownByKey.set(cooldownKey, now);
  try {
    await fetch(`https://tapnfc.ir/refigho-api/metrics/click/${encodeURIComponent(adId)}`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({deviceId: getSponsorVisitorId()}),
      credentials: 'omit',
    });
  } catch { /* non-fatal analytics failure */ }
}
