import {Capacitor, registerPlugin} from '@capacitor/core';
import {apiUrl} from './apiConfig';
import {deviceAuthHeaders} from './deviceId';
import {formatSponsorPriceLabel, DEFAULT_SPONSOR_PRICING} from './sponsorPricing';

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
  pendingOrders?: number;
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
  myketOrderId: string;
  /** True only after the server verified the Myket RSA receipt and stored the order. */
  serverConfirmed: boolean;
  verificationError?: string;
}

export interface MyketIapPlugin {
  initialize(): Promise<{success: boolean; state: string}>;
  queryInventory(options: {skus: string[]}): Promise<MyketInventoryResult>;
  purchase(options: {sku: string; developerPayload?: string}): Promise<MyketPurchaseReceipt>;
  consume(options: {sku: string}): Promise<{success: boolean; sku: string; consumed: boolean}>;
}
export const MyketIap = registerPlugin<MyketIapPlugin>('MyketIap');

const DEFAULT_CAMPAIGN_CATALOG: MyketCampaignProduct[] = [
  {sku: 'refigho_campaign_starter_7d', campaignId: 'starter', title: 'تبلیغ آزمایشی ۱ روزه', durationDays: DEFAULT_SPONSOR_PRICING.starter.durationDays, packageTier: 'starter', priority: 3, priceLabel: '۱۴۹٬۰۰۰ تومان'},
  {sku: 'refigho_campaign_standard_30d', campaignId: 'standard', title: 'تبلیغ اقتصادی ۷ روزه', durationDays: DEFAULT_SPONSOR_PRICING.standard.durationDays, packageTier: 'standard', priority: 5, priceLabel: '۵۹۰٬۰۰۰ تومان'},
  {sku: 'refigho_campaign_featured_30d', campaignId: 'featured', title: 'تبلیغ ویژه ۱۴ روزه', durationDays: DEFAULT_SPONSOR_PRICING.featured.durationDays, packageTier: 'featured', priority: 8, priceLabel: '۹۹۰٬۰۰۰ تومان'},
  {sku: 'refigho_campaign_exclusive_30d', campaignId: 'exclusive', title: 'اسپانسر انحصاری ۳۰ روزه', durationDays: DEFAULT_SPONSOR_PRICING.exclusive.durationDays, packageTier: 'exclusive', priority: 10, priceLabel: '۱٬۷۹۰٬۰۰۰ تومان'},
];

function getCampaignCatalog(): MyketCampaignProduct[] {
  return DEFAULT_CAMPAIGN_CATALOG.map((item) => ({
    ...item,
    priceLabel: formatSponsorPriceLabel(DEFAULT_SPONSOR_PRICING[item.packageTier].price),
  }));
}

/**
 * The server catalog is authoritative for title/duration: it is the same
 * catalog the receipt verifier uses to create the order. The price actually
 * charged still comes from the Myket SDK. Falls back to bundled defaults
 * only when the server is unreachable.
 */
async function loadServerCampaignCatalog(): Promise<MyketCampaignProduct[]> {
  const fallback = getCampaignCatalog();
  try {
    const response = await fetch(apiUrl('/api/myket/campaigns'), {
      headers: {Accept: 'application/json'},
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return fallback;
    const data = await response.json() as {campaigns?: unknown};
    if (!Array.isArray(data.campaigns) || data.campaigns.length === 0) return fallback;
    const bySku = new Map(fallback.map((item) => [item.sku, item] as const));
    const merged = data.campaigns.flatMap((raw) => {
      if (!raw || typeof raw !== 'object') return [];
      const item = raw as Record<string, unknown>;
      const base = typeof item.sku === 'string' ? bySku.get(item.sku) : undefined;
      if (!base) return [];
      return [{
        ...base,
        title: typeof item.title === 'string' && item.title.trim() ? item.title.trim() : base.title,
        durationDays: Number.isInteger(item.durationDays) && Number(item.durationDays) >= 1
          ? Number(item.durationDays)
          : base.durationDays,
        priority: Number.isInteger(item.priority) ? Number(item.priority) : base.priority,
        priceLabel: typeof item.priceLabel === 'string' && item.priceLabel.trim() ? item.priceLabel.trim() : base.priceLabel,
      }];
    });
    return merged.length === fallback.length ? merged : fallback;
  } catch {
    return fallback;
  }
}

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

/** Mirrors the server-side limits in normalizeMyketCampaignOrderDetails. */
function validateCampaignDetails(details: MyketCampaignOrderDetails): MyketCampaignOrderDetails {
  const clean = {
    brandName: details.brandName.trim().slice(0, 80),
    adTitle: details.adTitle.trim().slice(0, 100),
    description: details.description.trim().slice(0, 500),
    targetUrl: details.targetUrl.trim().slice(0, 500),
    imageUrl: (details.imageUrl || '').trim().slice(0, 800),
    contactName: details.contactName.trim().slice(0, 80),
    contactPhone: details.contactPhone.trim().slice(0, 30),
  };
  const isHttps = (value: string) => {
    try { return new URL(value).protocol === 'https:'; } catch { return false; }
  };
  if (clean.brandName.length < 2 || clean.adTitle.length < 2 || clean.description.length < 10 ||
      !isHttps(clean.targetUrl) || (clean.imageUrl && !isHttps(clean.imageUrl)) ||
      clean.contactName.length < 2 || clean.contactPhone.length < 7) {
    throw new Error('اطلاعات سفارش کامل نیست؛ نام کسب‌وکار، عنوان، توضیحات حداقل ۱۰ حرفی، لینک مقصد با https و اطلاعات تماس معتبر لازم است.');
  }
  return clean;
}

async function consumeReceipt(receipt: MyketPurchaseReceipt): Promise<boolean> {
  try {
    const consumed = await MyketIap.consume({sku: receipt.sku});
    return !consumed.success || !consumed.consumed;
  } catch { return true; }
}

async function serverPost<T>(path: string, body: Record<string, unknown>): Promise<T> {
  let response: Response;
  try {
    response = await fetch(apiUrl(path), {
      method: 'POST',
      headers: {'Content-Type': 'application/json', ...deviceAuthHeaders()},
      body: JSON.stringify(body),
      cache: 'no-store',
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new Error('ارتباط با سرور رفیقو برقرار نشد؛ اتصال اینترنت را بررسی کنید و دوباره تلاش کنید.');
  }
  const data = await response.json().catch(() => null) as (T & {error?: string}) | null;
  if (!response.ok || !data) {
    throw new Error(data?.error || `سرور رفیقو پاسخ معتبر نداد (${response.status}).`);
  }
  return data;
}

interface VerifyResponse {
  success?: boolean;
  alreadySubmitted?: boolean;
  order?: {id?: string; title?: string};
}

async function verifyReceiptOnServer(receipt: MyketPurchaseReceipt): Promise<VerifyResponse> {
  const result = await serverPost<VerifyResponse>('/api/myket/verify', {
    receipt: {
      sku: receipt.sku,
      originalJson: receipt.originalJson,
      signature: receipt.signature,
      developerPayload: receipt.developerPayload || '',
    },
  });
  if (result.success !== true || !result.order?.id) {
    throw new Error('ثبت سفارش روی سرور تأیید نشد.');
  }
  return result;
}

export async function loadMyketCampaignStore(): Promise<MyketCampaignStore> {
  const campaigns = await loadServerCampaignCatalog();
  if (!Capacitor.isNativePlatform()) {
    return {available: true, campaigns, warning: 'تعرفه‌ها قابل مشاهده‌اند؛ پرداخت فقط در نسخه اندرویدی نصب‌شده از مایکت انجام می‌شود.'};
  }
  try {
    await MyketIap.initialize();
    const inventory = await MyketIap.queryInventory({skus: campaigns.map((item) => item.sku)});
    const details = new Map<string, MyketSkuDetails>(inventory.skuDetails.map((item) => [item.sku, item] as const));

    // Recovery: a paid-but-unconsumed purchase (app killed, network lost, or
    // server was down after payment) is re-verified here. The signed intent
    // inside the receipt carries the order details, so nothing is lost.
    // Consume only after the server has durably stored the order.
    let restoredOrders = 0;
    let pendingOrders = 0;
    for (const receipt of inventory.purchases || []) {
      if (!campaigns.some((item) => item.sku === receipt.sku)) continue;
      try {
        parsePurchase(receipt);
        await verifyReceiptOnServer(receipt);
        restoredOrders += 1;
        await consumeReceipt(receipt);
      } catch {
        pendingOrders += 1;
      }
    }

    const missingSkus = campaigns.filter((item) => !details.get(item.sku)?.price?.trim());
    const missingWarning = missingSkus.length > 0
      ? 'مایکت هنوز قیمت این طرح‌ها را برنگردانده است؛ محصول در پنل مایکت فعال نیست یا برنامه هنوز منتشر نشده است. خرید تا فعال‌شدن محصول در مایکت باز نمی‌شود.'
      : undefined;
    return {
      available: true,
      campaigns: campaigns.map((item) => ({...item, price: details.get(item.sku)?.price})),
      restoredOrders,
      pendingOrders,
      ...(pendingOrders > 0
        ? {warning: 'یک خرید پرداخت‌شده هنوز روی سرور ثبت نشده است؛ اتصال اینترنت را بررسی کنید و این صفحه را دوباره باز کنید تا ثبت آن کامل شود.'}
        : missingWarning ? {warning: missingWarning} : {}),
    };
  } catch (error) {
    return {available: true, campaigns, warning: error instanceof Error ? error.message : 'اتصال به فروشگاه مایکت برقرار نشد.'};
  }
}

export async function buyMyketCampaign(sku: string, orderDetails: MyketCampaignOrderDetails): Promise<MyketCampaignPurchaseResult> {
  if (!Capacitor.isNativePlatform()) throw new Error('برای سفارش کمپین، رفیقو را از نسخه نصب‌شده با مایکت باز کنید.');
  const campaigns = await loadServerCampaignCatalog();
  const campaign = campaigns.find((item) => item.sku === sku);
  if (!campaign) throw new Error('این کمپین در فهرست محصولات مایکت وجود ندارد.');
  const cleanDetails = validateCampaignDetails(orderDetails);

  await MyketIap.initialize();
  const inventory = await MyketIap.queryInventory({skus: [sku]});
  if (!inventory.skuDetails.some((item) => item.sku === sku && item.price?.trim())) {
    throw new Error('مایکت این محصول را برنگرداند؛ محصول در پنل مایکت فعال نیست یا برنامه هنوز در مایکت منتشر نشده است، برای همین صفحه پرداخت باز نمی‌شود.');
  }

  // Get a server-signed purchase intent BEFORE payment. If the server cannot
  // issue one, do not take the buyer's money for an order we cannot record.
  const intent = await serverPost<{developerPayload?: string}>('/api/myket/intent', {
    sku,
    purchaseType: 'campaign',
    orderDetails: cleanDetails,
  });
  if (!intent.developerPayload) {
    throw new Error('سرور رفیقو شناسه پیگیری خرید صادر نکرد؛ پرداخت شروع نشد. کمی بعد دوباره تلاش کنید.');
  }

  const receipt = await MyketIap.purchase({sku, developerPayload: intent.developerPayload});
  const {hash, purchase} = await receiptHash(receipt);
  const fallbackOrderId = 'sponsor_' + hash.slice(0, 20);
  const myketOrderId = typeof purchase.orderId === 'string' ? purchase.orderId : '';

  try {
    const verified = await verifyReceiptOnServer(receipt);
    const consumePending = await consumeReceipt(receipt);
    return {
      orderId: verified.order?.id || fallbackOrderId,
      title: verified.order?.title || campaign.title,
      alreadySubmitted: Boolean(verified.alreadySubmitted),
      consumePending,
      myketOrderId,
      serverConfirmed: true,
    };
  } catch (error) {
    // Payment succeeded but server registration did not. Do NOT consume: the
    // unconsumed purchase stays in the Myket inventory and loadMyketCampaignStore
    // retries verification on the next visit. The UI also offers an email
    // fallback with the order details.
    return {
      orderId: fallbackOrderId,
      title: campaign.title,
      alreadySubmitted: false,
      consumePending: true,
      myketOrderId,
      serverConfirmed: false,
      verificationError: error instanceof Error ? error.message : 'ثبت سفارش روی سرور انجام نشد.',
    };
  }
}
