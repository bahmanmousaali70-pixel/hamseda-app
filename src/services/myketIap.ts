import {Capacitor, registerPlugin} from '@capacitor/core';
import {apiUrl, safeReadJsonResponse} from './apiConfig';
import {auth, ensureAnonymousDeviceIdentity} from './firebaseClient';
import type {WalletSnapshot} from './sponsorAdsService';

export interface MyketPurchaseReceipt {
  success: true;
  sku: string;
  originalJson: string;
  signature: string;
  developerPayload: string;
}
export interface MyketSkuDetails { sku: string; price: string; title: string; description: string; }
export interface MyketInventoryResult { success: true; purchases: MyketPurchaseReceipt[]; skuDetails: MyketSkuDetails[]; }
export interface MyketCoinPack { sku: string; coins: number; title: string; price?: string; }
export interface MyketCoinStore { available: boolean; packs: MyketCoinPack[]; warning?: string; restoredWallet?: WalletSnapshot; }
export interface MyketPurchaseResult { wallet: WalletSnapshot; alreadyCredited: boolean; consumePending: boolean; }
export interface MyketCampaignProduct {
  sku: string;
  campaignId: 'starter' | 'standard' | 'featured' | 'exclusive';
  title: string;
  durationDays: number;
  packageTier: 'starter' | 'standard' | 'featured' | 'exclusive';
  priority: number;
  rewardCoins: number;
  priceLabel: string;
  price?: string;
}
export interface MyketCampaignStore {
  available: boolean;
  campaigns: MyketCampaignProduct[];
  warning?: string;
  restoredOrders?: number;
}
export interface MyketCampaignOrderDetails {
  brandName: string;
  adTitle: string;
  description: string;
  targetUrl: string;
  imageUrl?: string;
  contactName: string;
  contactPhone: string;
}
export interface MyketCampaignPurchaseResult {
  orderId: string;
  title: string;
  alreadySubmitted: boolean;
  consumePending: boolean;
}

export interface MyketIapPlugin {
  initialize(): Promise<{success: boolean; state: string}>;
  queryInventory(options: {skus: string[]}): Promise<MyketInventoryResult>;
  purchase(options: {sku: string; developerPayload?: string}): Promise<MyketPurchaseReceipt>;
  consume(options: {sku: string}): Promise<{success: boolean; sku: string; consumed: boolean}>;
}
export const MyketIap = registerPlugin<MyketIapPlugin>('MyketIap');

interface MyketCatalogResponse { available?: boolean; packs?: Array<{sku: string; coins: number; title: string}>; }
interface MyketCampaignCatalogResponse { available?: boolean; campaigns?: MyketCampaignProduct[]; }
interface MyketIntentResponse { developerPayload?: string; error?: string; }
interface MyketVerifyResponse {
  success?: boolean;
  purchaseType?: 'coins' | 'campaign';
  alreadyCredited?: boolean;
  alreadySubmitted?: boolean;
  earnedCoins?: number;
  wallet?: WalletSnapshot;
  walletToken?: string;
  order?: {id: string; title: string; status: string};
  error?: string;
}

async function getIdToken(): Promise<string> {
  const user = auth.currentUser ?? (await ensureAnonymousDeviceIdentity());
  return user.getIdToken();
}
async function authorizedPost<T>(path: string, body: unknown): Promise<T> {
  const idToken = await getIdToken();
  const response = await fetch(apiUrl(path), {
    method: 'POST',
    headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + idToken},
    body: JSON.stringify(body),
  });
  const parsed = await safeReadJsonResponse<T & {error?: string}>(response);
  if (!response.ok || parsed.isHtml || !parsed.data) {
    throw new Error(parsed.data?.error || 'ارتباط امن با سرور خرید مایکت برقرار نشد.');
  }
  return parsed.data;
}
async function fetchCatalog(): Promise<MyketCoinPack[]> {
  const response = await fetch(apiUrl('/api/myket/catalog'), {headers: {'Cache-Control': 'no-store'}});
  const parsed = await safeReadJsonResponse<MyketCatalogResponse>(response);
  if (!response.ok || parsed.isHtml || !parsed.data) throw new Error('دریافت فهرست بسته‌های سکه از سرور انجام نشد.');
  if (!Array.isArray(parsed.data.packs)) return [];
  return parsed.data.packs.filter((pack) => pack && typeof pack.sku === 'string' && Number.isInteger(pack.coins) && pack.coins > 0);
}
const DEFAULT_CAMPAIGN_CATALOG: MyketCampaignProduct[] = [
  {sku: 'refigho_campaign_starter_7d', campaignId: 'starter', title: 'کمپین آشنایی ۷ روزه', durationDays: 7, packageTier: 'starter', priority: 3, rewardCoins: 30, priceLabel: '۹۵۰٬۰۰۰ تومان'},
  {sku: 'refigho_campaign_standard_30d', campaignId: 'standard', title: 'کمپین استاندارد ۳۰ روزه', durationDays: 30, packageTier: 'standard', priority: 5, rewardCoins: 30, priceLabel: '۲٬۹۰۰٬۰۰۰ تومان'},
  {sku: 'refigho_campaign_featured_30d', campaignId: 'featured', title: 'کمپین ویژه اولویت‌دار ۳۰ روزه', durationDays: 30, packageTier: 'featured', priority: 9, rewardCoins: 45, priceLabel: '۵٬۸۰۰٬۰۰۰ تومان'},
  {sku: 'refigho_campaign_exclusive_30d', campaignId: 'exclusive', title: 'اسپانسر انحصاری ۳۰ روزه', durationDays: 30, packageTier: 'exclusive', priority: 10, rewardCoins: 50, priceLabel: '۹٬۰۰۰٬۰۰۰ تومان'},
];

async function fetchCampaignCatalog(): Promise<{campaigns: MyketCampaignProduct[]; backendAvailable: boolean}> {
  try {
    const response = await fetch(apiUrl('/api/myket/campaigns'), {headers: {'Cache-Control': 'no-store'}});
    const parsed = await safeReadJsonResponse<MyketCampaignCatalogResponse>(response);
    if (!response.ok || parsed.isHtml || !parsed.data || !Array.isArray(parsed.data.campaigns)) {
      return {campaigns: DEFAULT_CAMPAIGN_CATALOG, backendAvailable: false};
    }
    return {
      campaigns: parsed.data.campaigns.filter((item) => item && typeof item.sku === 'string' && Number.isInteger(item.durationDays)),
      backendAvailable: true,
    };
  } catch {
    // Keep the tariff information visible during store review even before the updated
    // Cloud Run service is deployed. Checkout remains disabled until the signed backend exists.
    return {campaigns: DEFAULT_CAMPAIGN_CATALOG, backendAvailable: false};
  }
}
function saveVerifiedWallet(result: MyketVerifyResponse): WalletSnapshot {
  if (!result.wallet || typeof result.wallet.coins !== 'number' || !result.walletToken) {
    throw new Error('خرید تایید شد اما پاسخ کیف پول سرور کامل نیست؛ خرید را از بخش بازیابی دوباره بررسی کنید.');
  }
  try {
    localStorage.setItem('hamseda_coin_wallet_token_v1', result.walletToken);
    localStorage.setItem('hamseda_coin_wallet_v1', JSON.stringify(result.wallet));
  } catch { /* The server remains authoritative; local cache is only a display optimization. */ }
  return result.wallet;
}
async function verifyReceipt(receipt: MyketPurchaseReceipt, purchaseType: 'coins' | 'campaign'): Promise<MyketVerifyResponse> {
  return authorizedPost<MyketVerifyResponse>('/api/myket/verify', {
    receipt: {sku: receipt.sku, originalJson: receipt.originalJson, signature: receipt.signature, developerPayload: receipt.developerPayload},
    purchaseType,
  });
}
async function verifyThenConsume(receipt: MyketPurchaseReceipt): Promise<MyketPurchaseResult> {
  const verified = await verifyReceipt(receipt, 'coins');
  if (!verified.success || verified.purchaseType !== 'coins') throw new Error(verified.error || 'تایید خرید مایکت ناموفق بود.');
  const wallet = saveVerifiedWallet(verified);
  let consumePending = false;
  try {
    const consumed = await MyketIap.consume({sku: receipt.sku});
    consumePending = !consumed.success || !consumed.consumed;
  } catch {
    consumePending = true;
  }
  return {wallet, alreadyCredited: Boolean(verified.alreadyCredited), consumePending};
}
async function verifyCampaignThenConsume(receipt: MyketPurchaseReceipt): Promise<MyketCampaignPurchaseResult> {
  const verified = await verifyReceipt(receipt, 'campaign');
  if (!verified.success || verified.purchaseType !== 'campaign' || !verified.order?.id) {
    throw new Error(verified.error || 'تایید رسید و ثبت سفارش تبلیغاتی ناموفق بود.');
  }
  let consumePending = false;
  try {
    const consumed = await MyketIap.consume({sku: receipt.sku});
    consumePending = !consumed.success || !consumed.consumed;
  } catch {
    consumePending = true;
  }
  return {
    orderId: verified.order.id,
    title: verified.order.title || 'کمپین تبلیغاتی',
    alreadySubmitted: Boolean(verified.alreadySubmitted),
    consumePending,
  };
}

export async function loadMyketCoinStore(): Promise<MyketCoinStore> {
  const packs = await fetchCatalog();
  if (!packs.length) return {available: false, packs: []};
  if (!Capacitor.isNativePlatform()) return {available: true, packs, warning: 'خرید درون‌برنامه‌ای فقط داخل نسخه اندروید نصب‌شده از مایکت فعال است.'};
  try {
    await MyketIap.initialize();
    const inventory = await MyketIap.queryInventory({skus: packs.map((pack) => pack.sku)});
    const details = new Map<string, MyketSkuDetails>(inventory.skuDetails.map((item) => [item.sku, item] as const));
    const pricedPacks = packs.map((pack) => ({...pack, price: details.get(pack.sku)?.price}));
    let restoredWallet: WalletSnapshot | undefined;
    for (const receipt of inventory.purchases) {
      try { restoredWallet = (await verifyThenConsume(receipt)).wallet; }
      catch (error) { console.warn('Myket pending coin purchase recovery deferred:', error); }
    }
    return {available: true, packs: pricedPacks, restoredWallet};
  } catch (error) {
    return {available: true, packs, warning: error instanceof Error ? error.message : 'اتصال به برنامه مایکت برقرار نشد.'};
  }
}

export async function loadMyketCampaignStore(): Promise<MyketCampaignStore> {
  const catalog = await fetchCampaignCatalog();
  const campaigns = catalog.campaigns;
  if (!campaigns.length) return {available: catalog.backendAvailable, campaigns: []};
  if (!Capacitor.isNativePlatform()) {
    return {available: catalog.backendAvailable, campaigns, warning: 'نمایش تعرفه‌ها فعال است؛ ثبت و پرداخت کمپین فقط در نسخه اندرویدی نصب‌شده از مایکت انجام می‌شود.'};
  }
  try {
    await MyketIap.initialize();
    const inventory = await MyketIap.queryInventory({skus: campaigns.map((item) => item.sku)});
    const details = new Map<string, MyketSkuDetails>(inventory.skuDetails.map((item) => [item.sku, item] as const));
    let restoredOrders = 0;
    if (catalog.backendAvailable) {
      for (const receipt of inventory.purchases) {
        try {
          await verifyCampaignThenConsume(receipt);
          restoredOrders++;
        } catch (error) {
          console.warn('Myket pending campaign recovery deferred:', error);
        }
      }
    }
    return {
      available: catalog.backendAvailable,
      campaigns: campaigns.map((item) => ({...item, price: details.get(item.sku)?.price})),
      restoredOrders,
      warning: catalog.backendAvailable ? undefined : 'تعرفه‌ها نمایش داده می‌شوند؛ برای فعال‌شدن پرداخت کمپین، نسخه جدید سرویس امن رفیقو باید منتشر شود.',
    };
  } catch (error) {
    return {
      available: catalog.backendAvailable,
      campaigns,
      warning: error instanceof Error ? error.message : 'اتصال به فروشگاه مایکت برقرار نشد.',
    };
  }
}

export async function buyMyketCoinPack(sku: string): Promise<MyketPurchaseResult> {
  if (!Capacitor.isNativePlatform()) throw new Error('برای خرید سکه، رفیقو را از نسخه نصب‌شده با مایکت باز کنید.');
  const packs = await fetchCatalog();
  if (!packs.some((pack) => pack.sku === sku)) throw new Error('این بسته در فهرست معتبر خرید مایکت وجود ندارد.');
  await MyketIap.initialize();
  const intent = await authorizedPost<MyketIntentResponse>('/api/myket/intent', {sku, purchaseType: 'coins'});
  if (!intent.developerPayload) throw new Error(intent.error || 'درخواست امن خرید ساخته نشد.');
  const receipt = await MyketIap.purchase({sku, developerPayload: intent.developerPayload});
  return verifyThenConsume(receipt);
}

export async function buyMyketCampaign(sku: string, orderDetails: MyketCampaignOrderDetails): Promise<MyketCampaignPurchaseResult> {
  if (!Capacitor.isNativePlatform()) throw new Error('برای سفارش کمپین، رفیقو را از نسخه نصب‌شده با مایکت باز کنید.');
  const catalog = await fetchCampaignCatalog();
  if (!catalog.backendAvailable) throw new Error('تعرفه‌ها نمایش داده می‌شوند اما پرداخت کمپین تا انتشار نسخه جدید سرویس امن فعال نیست.');
  if (!catalog.campaigns.some((item) => item.sku === sku)) throw new Error('این کمپین در فهرست معتبر سفارش‌های مایکت وجود ندارد.');
  await MyketIap.initialize();
  const intent = await authorizedPost<MyketIntentResponse>('/api/myket/intent', {sku, purchaseType: 'campaign', orderDetails});
  if (!intent.developerPayload) throw new Error(intent.error || 'درخواست امن سفارش کمپین ساخته نشد.');
  const receipt = await MyketIap.purchase({sku, developerPayload: intent.developerPayload});
  return verifyCampaignThenConsume(receipt);
}

export async function restoreMyketPurchases(): Promise<MyketPurchaseResult[]> {
  if (!Capacitor.isNativePlatform()) return [];
  const packs = await fetchCatalog();
  if (!packs.length) return [];
  await MyketIap.initialize();
  const inventory = await MyketIap.queryInventory({skus: packs.map((pack) => pack.sku)});
  const results: MyketPurchaseResult[] = [];
  for (const receipt of inventory.purchases) results.push(await verifyThenConsume(receipt));
  return results;
}
