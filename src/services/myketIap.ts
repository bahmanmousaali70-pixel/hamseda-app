import {Capacitor, registerPlugin} from '@capacitor/core';
import {doc, runTransaction, serverTimestamp} from 'firebase/firestore';
import {auth, db, ensureAnonymousDeviceIdentity} from './firebaseClient';
import {syncWalletWithServer, writeWalletSnapshot, type WalletSnapshot} from './sponsorAdsService';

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

const DEFAULT_COIN_CATALOG: MyketCoinPack[] = [
  {sku: 'refigho_coins_100', coins: 100, title: 'بسته ۱۰۰ سکه'},
  {sku: 'refigho_coins_300', coins: 300, title: 'بسته ۳۰۰ سکه'},
  {sku: 'refigho_coins_700', coins: 700, title: 'بسته ۷۰۰ سکه'},
  {sku: 'refigho_coins_1500', coins: 1500, title: 'بسته ۱۵۰۰ سکه'},
];
const DEFAULT_CAMPAIGN_CATALOG: MyketCampaignProduct[] = [
  {sku: 'refigho_campaign_starter_7d', campaignId: 'starter', title: 'کمپین آشنایی ۷ روزه', durationDays: 7, packageTier: 'starter', priority: 3, rewardCoins: 30, priceLabel: '۹۵۰٬۰۰۰ تومان'},
  {sku: 'refigho_campaign_standard_30d', campaignId: 'standard', title: 'کمپین استاندارد ۳۰ روزه', durationDays: 30, packageTier: 'standard', priority: 5, rewardCoins: 30, priceLabel: '۲٬۹۰۰٬۰۰۰ تومان'},
  {sku: 'refigho_campaign_featured_30d', campaignId: 'featured', title: 'کمپین ویژه اولویت‌دار ۳۰ روزه', durationDays: 30, packageTier: 'featured', priority: 9, rewardCoins: 45, priceLabel: '۵٬۸۰۰٬۰۰۰ تومان'},
  {sku: 'refigho_campaign_exclusive_30d', campaignId: 'exclusive', title: 'اسپانسر انحصاری ۳۰ روزه', durationDays: 30, packageTier: 'exclusive', priority: 10, rewardCoins: 50, priceLabel: '۹٬۰۰۰٬۰۰۰ تومان'},
];

function getCatalog(): MyketCoinPack[] { return DEFAULT_COIN_CATALOG; }
function getCampaignCatalog(): MyketCampaignProduct[] { return DEFAULT_CAMPAIGN_CATALOG; }

function parsePurchase(receipt: MyketPurchaseReceipt): Record<string, unknown> {
  let purchase: Record<string, unknown>;
  try { purchase = JSON.parse(receipt.originalJson) as Record<string, unknown>; }
  catch { throw new Error('اطلاعات رسید دریافتی از مایکت قابل خواندن نیست.'); }
  const productId = purchase.productId || purchase.sku;
  if (productId !== receipt.sku || purchase.packageName !== 'com.refigho.app' || Number(purchase.purchaseState) !== 0) {
    throw new Error('اطلاعات محصول یا وضعیت خرید با رسید مایکت مطابقت ندارد.');
  }
  if (typeof receipt.signature !== 'string' || !receipt.signature.trim()) {
    throw new Error('امضای رسید خرید از مایکت دریافت نشد.');
  }
  return purchase;
}

async function receiptHash(receipt: MyketPurchaseReceipt): Promise<{hash: string; purchase: Record<string, unknown>}> {
  const purchase = parsePurchase(receipt);
  const token = typeof purchase.token === 'string' ? purchase.token :
    typeof purchase.purchaseToken === 'string' ? purchase.purchaseToken : '';
  if (!token) throw new Error('شناسه یکتای خرید در رسید مایکت وجود ندارد.');
  const bytes = new TextEncoder().encode(token);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  return {hash, purchase};
}

function walletFromData(data: Record<string, unknown>): WalletSnapshot {
  return {
    coins: typeof data.coins === 'number' ? data.coins : 0,
    lastDailyBonusDate: typeof data.lastDailyDate === 'string' ? data.lastDailyDate : '',
    totalAdsWatched: typeof data.adsWatched === 'number' ? data.adsWatched : 0,
    claimedSocialMissions: Array.isArray(data.claimedSocialMissions)
      ? data.claimedSocialMissions.filter((item): item is string => typeof item === 'string')
      : [],
  };
}

async function creditCoinPurchase(receipt: MyketPurchaseReceipt, pack: MyketCoinPack): Promise<{wallet: WalletSnapshot; alreadyCredited: boolean}> {
  const user = auth.currentUser ?? await ensureAnonymousDeviceIdentity();
  // Bootstrap only initializes/refreshes the existing wallet. The Myket receipt is
  // not sent to Cloud Run; the credit itself is committed directly to Firestore.
  await syncWalletWithServer();
  const {hash, purchase} = await receiptHash(receipt);
  const walletRef = doc(db, 'refighoWallets', user.uid);
  const receiptRef = doc(db, 'myketCoinReceipts', hash);
  const result = await runTransaction(db, async (transaction) => {
    const receiptSnap = await transaction.get(receiptRef);
    const walletSnap = await transaction.get(walletRef);
    if (!walletSnap.exists()) throw new Error('کیف پول هنوز در فایربیس ساخته نشده است؛ خرید را از بخش بازیابی دوباره بررسی کنید.');
    const walletData = walletSnap.data() as Record<string, unknown>;
    if (receiptSnap.exists()) {
      return {wallet: walletFromData(walletData), alreadyCredited: true};
    }
    const currentCoins = typeof walletData.coins === 'number' ? walletData.coins : 0;
    const nextCoins = Math.min(1000000, currentCoins + pack.coins);
    transaction.update(walletRef, {coins: nextCoins, updatedAt: serverTimestamp()});
    transaction.set(receiptRef, {
      uid: user.uid,
      sku: pack.sku,
      coins: pack.coins,
      purchaseTokenHash: hash,
      myketOrderId: typeof purchase.orderId === 'string' ? purchase.orderId : '',
      createdAt: serverTimestamp(),
    });
    return {wallet: {...walletFromData(walletData), coins: nextCoins}, alreadyCredited: false};
  });
  writeWalletSnapshot(result.wallet);
  return result;
}

function campaignStorageKeyFromPayload(payload: string): string | null {
  try {
    const parsed = JSON.parse(payload) as {v?: number; ref?: string};
    if (parsed.v !== 1 || typeof parsed.ref !== 'string' || !/^[a-f0-9]{24}$/.test(parsed.ref)) return null;
    return 'refigho_myket_campaign_' + parsed.ref;
  } catch { return null; }
}
function campaignDetailsFromPayload(payload: string): MyketCampaignOrderDetails | null {
  const key = campaignStorageKeyFromPayload(payload);
  if (!key) return null;
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) as MyketCampaignOrderDetails : null;
  } catch { return null; }
}

function validateCampaignDetails(details: MyketCampaignOrderDetails): MyketCampaignOrderDetails {
  const clean = {
    brandName: details.brandName.trim().slice(0, 100),
    adTitle: details.adTitle.trim().slice(0, 120),
    description: details.description.trim().slice(0, 1500),
    targetUrl: details.targetUrl.trim().slice(0, 1000),
    imageUrl: (details.imageUrl || '').trim().slice(0, 1000),
    contactName: details.contactName.trim().slice(0, 100),
    contactPhone: details.contactPhone.trim().slice(0, 40),
  };
  if (!clean.brandName || !clean.adTitle || !clean.description || !/^https?:\/\//i.test(clean.targetUrl) || !clean.contactName || !clean.contactPhone) {
    throw new Error('اطلاعات سفارش ناقص است؛ نام برند، عنوان، توضیحات، لینک معتبر و اطلاعات تماس را کامل کنید.');
  }
  return clean;
}

async function submitCampaignOrder(receipt: MyketPurchaseReceipt, campaign: MyketCampaignProduct, details: MyketCampaignOrderDetails): Promise<{orderId: string; alreadySubmitted: boolean}> {
  const user = auth.currentUser ?? await ensureAnonymousDeviceIdentity();
  const {hash, purchase} = await receiptHash(receipt);
  const clean = validateCampaignDetails(details);
  const orderRef = doc(db, 'myketCampaignOrders', hash);
  return runTransaction(db, async (transaction) => {
    const existing = await transaction.get(orderRef);
    const orderId = 'sponsor_' + hash.slice(0, 20);
    if (existing.exists()) {
      if (existing.data().uid !== user.uid) throw new Error('این رسید خرید قبلاً به حساب دیگری متصل شده است.');
      return {orderId: typeof existing.data().orderId === 'string' ? existing.data().orderId : orderId, alreadySubmitted: true};
    }
    transaction.set(orderRef, {
      uid: user.uid,
      orderId,
      sku: campaign.sku,
      campaignId: campaign.campaignId,
      title: campaign.title,
      priceLabel: campaign.priceLabel,
      durationDays: campaign.durationDays,
      packageTier: campaign.packageTier,
      priority: campaign.priority,
      rewardCoins: campaign.rewardCoins,
      brandName: clean.brandName,
      adTitle: clean.adTitle,
      description: clean.description,
      targetUrl: clean.targetUrl,
      imageUrl: clean.imageUrl || '',
      contactName: clean.contactName,
      contactPhone: clean.contactPhone,
      status: 'awaiting_admin_review',
      purchaseTokenHash: hash,
      myketOrderId: typeof purchase.orderId === 'string' ? purchase.orderId : '',
      createdAt: serverTimestamp(),
    });
    return {orderId, alreadySubmitted: false};
  });
}

async function consumeReceipt(receipt: MyketPurchaseReceipt): Promise<boolean> {
  try {
    const consumed = await MyketIap.consume({sku: receipt.sku});
    return !consumed.success || !consumed.consumed;
  } catch { return true; }
}

export async function loadMyketCoinStore(): Promise<MyketCoinStore> {
  const packs = getCatalog();
  if (!Capacitor.isNativePlatform()) return {available: true, packs, warning: 'خرید درون‌برنامه‌ای فقط داخل نسخه اندروید نصب‌شده از مایکت فعال است.'};
  try {
    await MyketIap.initialize();
    const inventory = await MyketIap.queryInventory({skus: packs.map((pack) => pack.sku)});
    const details = new Map<string, MyketSkuDetails>(inventory.skuDetails.map((item) => [item.sku, item] as const));
    let restoredWallet: WalletSnapshot | undefined;
    for (const receipt of inventory.purchases) {
      const pack = packs.find((item) => item.sku === receipt.sku);
      if (!pack) continue;
      try {
        const credited = await creditCoinPurchase(receipt, pack);
        restoredWallet = credited.wallet;
        await consumeReceipt(receipt);
      } catch (error) {
        console.warn('Myket coin purchase recovery deferred:', error);
      }
    }
    return {available: true, packs: packs.map((pack) => ({...pack, price: details.get(pack.sku)?.price})), restoredWallet};
  } catch (error) {
    return {available: true, packs, warning: error instanceof Error ? error.message : 'اتصال به برنامه مایکت برقرار نشد.'};
  }
}

export async function loadMyketCampaignStore(): Promise<MyketCampaignStore> {
  const campaigns = getCampaignCatalog();
  if (!Capacitor.isNativePlatform()) {
    return {available: true, campaigns, warning: 'نمایش تعرفه‌ها فعال است؛ پرداخت فقط در نسخه اندرویدی نصب‌شده از مایکت انجام می‌شود.'};
  }
  try {
    await MyketIap.initialize();
    const inventory = await MyketIap.queryInventory({skus: campaigns.map((item) => item.sku)});
    const details = new Map<string, MyketSkuDetails>(inventory.skuDetails.map((item) => [item.sku, item] as const));
    let restoredOrders = 0;
    for (const receipt of inventory.purchases) {
      const campaign = campaigns.find((item) => item.sku === receipt.sku);
      const orderDetails = campaignDetailsFromPayload(receipt.developerPayload);
      if (!campaign || !orderDetails) continue;
      try {
        await submitCampaignOrder(receipt, campaign, orderDetails);
        const storageKey = campaignStorageKeyFromPayload(receipt.developerPayload);
        if (storageKey) localStorage.removeItem(storageKey);
        await consumeReceipt(receipt);
        restoredOrders++;
      } catch (error) {
        console.warn('Myket campaign order recovery deferred:', error);
      }
    }
    return {
      available: true,
      campaigns: campaigns.map((item) => ({...item, price: details.get(item.sku)?.price})),
      restoredOrders,
    };
  } catch (error) {
    return {available: true, campaigns, warning: error instanceof Error ? error.message : 'اتصال به فروشگاه مایکت برقرار نشد.'};
  }
}

export async function buyMyketCoinPack(sku: string): Promise<MyketPurchaseResult> {
  if (!Capacitor.isNativePlatform()) throw new Error('برای خرید سکه، رفیقو را از نسخه نصب‌شده با مایکت باز کنید.');
  const pack = getCatalog().find((item) => item.sku === sku);
  if (!pack) throw new Error('این بسته در فهرست محصولات مایکت وجود ندارد.');
  await MyketIap.initialize();
  const receipt = await MyketIap.purchase({sku});
  const credited = await creditCoinPurchase(receipt, pack);
  const consumePending = await consumeReceipt(receipt);
  return {...credited, consumePending};
}

export async function buyMyketCampaign(sku: string, orderDetails: MyketCampaignOrderDetails): Promise<MyketCampaignPurchaseResult> {
  if (!Capacitor.isNativePlatform()) throw new Error('برای سفارش کمپین، رفیقو را از نسخه نصب‌شده با مایکت باز کنید.');
  const campaign = getCampaignCatalog().find((item) => item.sku === sku);
  if (!campaign) throw new Error('این کمپین در فهرست محصولات مایکت وجود ندارد.');
  const clean = validateCampaignDetails(orderDetails);
  await MyketIap.initialize();
  const ref = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
  const storageKey = 'refigho_myket_campaign_' + ref;
  localStorage.setItem(storageKey, JSON.stringify(clean));
  let receipt: MyketPurchaseReceipt;
  try {
    receipt = await MyketIap.purchase({sku, developerPayload: JSON.stringify({v: 1, ref})});
  } catch (error) {
    // Keep the draft only if a purchase is still present in inventory; otherwise it is safe to clear.
    localStorage.removeItem(storageKey);
    throw error;
  }
  const submitted = await submitCampaignOrder(receipt, campaign, clean);
  localStorage.removeItem(storageKey);
  const consumePending = await consumeReceipt(receipt);
  return {
    orderId: submitted.orderId,
    title: campaign.title,
    alreadySubmitted: submitted.alreadySubmitted,
    consumePending,
  };
}

export async function restoreMyketPurchases(): Promise<MyketPurchaseResult[]> {
  if (!Capacitor.isNativePlatform()) return [];
  const packs = getCatalog();
  await MyketIap.initialize();
  const inventory = await MyketIap.queryInventory({skus: packs.map((pack) => pack.sku)});
  const results: MyketPurchaseResult[] = [];
  for (const receipt of inventory.purchases) {
    const pack = packs.find((item) => item.sku === receipt.sku);
    if (!pack) continue;
    const credited = await creditCoinPurchase(receipt, pack);
    const consumePending = await consumeReceipt(receipt);
    results.push({...credited, consumePending});
  }
  return results;
}
