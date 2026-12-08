import {Capacitor, registerPlugin} from '@capacitor/core';

export interface MyketPurchaseReceipt {
  success: true;
  sku: string;
  originalJson: string;
  signature: string;
  developerPayload: string;
}
export interface MyketSkuDetails { sku: string; price: string; title: string; description: string; }
export interface MyketInventoryResult { success: true; purchases: MyketPurchaseReceipt[]; skuDetails: MyketSkuDetails[]; }
export interface MyketCampaignProduct {
  sku: string;
  campaignId: 'starter' | 'standard' | 'featured' | 'exclusive';
  title: string;
  durationDays: number;
  packageTier: 'starter' | 'standard' | 'featured' | 'exclusive';
  priority: number;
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

const DEFAULT_CAMPAIGN_CATALOG: MyketCampaignProduct[] = [
  {sku: 'refigho_campaign_starter_7d', campaignId: 'starter', title: 'تبلیغ آزمایشی ۱ روزه', durationDays: 1, packageTier: 'starter', priority: 3, priceLabel: 'قیمت رسمی مایکت'},
  {sku: 'refigho_campaign_standard_30d', campaignId: 'standard', title: 'تبلیغ اقتصادی ۷ روزه', durationDays: 7, packageTier: 'standard', priority: 5, priceLabel: 'قیمت رسمی مایکت'},
  {sku: 'refigho_campaign_featured_30d', campaignId: 'featured', title: 'تبلیغ ویژه ۱۴ روزه', durationDays: 14, packageTier: 'featured', priority: 8, priceLabel: 'قیمت رسمی مایکت'},
  {sku: 'refigho_campaign_exclusive_30d', campaignId: 'exclusive', title: 'اسپانسر انحصاری ۳۰ روزه', durationDays: 30, packageTier: 'exclusive', priority: 10, priceLabel: 'قیمت رسمی مایکت'},
];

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

async function consumeReceipt(receipt: MyketPurchaseReceipt): Promise<boolean> {
  try {
    const consumed = await MyketIap.consume({sku: receipt.sku});
    return !consumed.success || !consumed.consumed;
  } catch { return true; }
}

export async function loadMyketCampaignStore(): Promise<MyketCampaignStore> {
  const campaigns = getCampaignCatalog();
  if (!Capacitor.isNativePlatform()) {
    return {available: true, campaigns, warning: 'تعرفه‌ها قابل مشاهده‌اند؛ پرداخت فقط در نسخه اندرویدی نصب‌شده از مایکت انجام می‌شود.'};
  }
  try {
    await MyketIap.initialize();
    const inventory = await MyketIap.queryInventory({skus: campaigns.map((item) => item.sku)});
    const details = new Map<string, MyketSkuDetails>(inventory.skuDetails.map((item) => [item.sku, item] as const));
    return {available: true, campaigns: campaigns.map((item) => ({...item, price: details.get(item.sku)?.price}))};
  } catch (error) {
    return {available: true, campaigns, warning: error instanceof Error ? error.message : 'اتصال به فروشگاه مایکت برقرار نشد.'};
  }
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
  const {hash} = await receiptHash(receipt);
  const orderId = 'sponsor_' + hash.slice(0, 20);
  // No Firestore or Cloud Run write is required: the buyer confirms the prefilled
  // order email after Myket payment, and the owner verifies the receipt manually.
  const consumePending = await consumeReceipt(receipt);
  return {
    orderId,
    title: campaign.title,
    alreadySubmitted: false,
    consumePending,
  };
}

nsumePending});
  }
  return results;
}
