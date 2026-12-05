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

export interface MyketIapPlugin {
  initialize(): Promise<{success: boolean; state: string}>;
  queryInventory(options: {skus: string[]}): Promise<MyketInventoryResult>;
  purchase(options: {sku: string; developerPayload?: string}): Promise<MyketPurchaseReceipt>;
  consume(options: {sku: string}): Promise<{success: boolean; sku: string; consumed: boolean}>;
}
export const MyketIap = registerPlugin<MyketIapPlugin>('MyketIap');

interface MyketCatalogResponse { available?: boolean; packs?: Array<{sku: string; coins: number; title: string}>; }
interface MyketIntentResponse { developerPayload?: string; error?: string; }
interface MyketVerifyResponse {
  success?: boolean; alreadyCredited?: boolean; earnedCoins?: number;
  wallet?: WalletSnapshot; walletToken?: string; error?: string;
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
async function verifyReceipt(receipt: MyketPurchaseReceipt): Promise<MyketVerifyResponse> {
  return authorizedPost<MyketVerifyResponse>('/api/myket/verify', {
    receipt: {sku: receipt.sku, originalJson: receipt.originalJson, signature: receipt.signature, developerPayload: receipt.developerPayload},
  });
}
async function verifyThenConsume(receipt: MyketPurchaseReceipt): Promise<MyketPurchaseResult> {
  const verified = await verifyReceipt(receipt);
  if (!verified.success) throw new Error(verified.error || 'تایید خرید مایکت ناموفق بود.');
  const wallet = saveVerifiedWallet(verified);
  let consumePending = false;
  try {
    const consumed = await MyketIap.consume({sku: receipt.sku});
    consumePending = !consumed.success || !consumed.consumed;
  } catch {
    // The next inventory restore safely retries this idempotent receipt before consuming.
    consumePending = true;
  }
  return {wallet, alreadyCredited: Boolean(verified.alreadyCredited), consumePending};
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
      catch (error) { console.warn('Myket pending purchase recovery deferred:', error); }
    }
    return {available: true, packs: pricedPacks, restoredWallet};
  } catch (error) {
    return {available: true, packs, warning: error instanceof Error ? error.message : 'اتصال به برنامه مایکت برقرار نشد.'};
  }
}
export async function buyMyketCoinPack(sku: string): Promise<MyketPurchaseResult> {
  if (!Capacitor.isNativePlatform()) throw new Error('برای خرید سکه، رفیقو را از نسخه نصب‌شده با مایکت باز کنید.');
  const packs = await fetchCatalog();
  if (!packs.some((pack) => pack.sku === sku)) throw new Error('این بسته در فهرست معتبر خرید مایکت وجود ندارد.');
  await MyketIap.initialize();
  const intent = await authorizedPost<MyketIntentResponse>('/api/myket/intent', {sku});
  if (!intent.developerPayload) throw new Error(intent.error || 'درخواست امن خرید ساخته نشد.');
  const receipt = await MyketIap.purchase({sku, developerPayload: intent.developerPayload});
  return verifyThenConsume(receipt);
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
