import type {SponsorAdItem, SponsorPackageTier} from '../types/app';
import type {SponsorPricing} from './sponsorPricing';
import type {SponsorPlacementSettings, MyketCampaignOrder} from './sponsorAdsService';

type ApiResult<T> = T & {error?: string};
const API_BASE = String(import.meta.env.VITE_SPONSOR_API_BASE_URL || '').trim().replace(/\/+$/, '');
let csrfToken = '';

function endpoint(path: string): string {
  if (!API_BASE) throw new Error('نشانی API تبلیغات تنظیم نشده است. مقدار VITE_SPONSOR_API_BASE_URL را در تنظیمات Build وارد کنید.');
  return API_BASE + (path.startsWith('/') ? path : '/' + path);
}

async function request<T>(path: string, init: RequestInit = {}, write = false): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  if (write && csrfToken) headers.set('X-CSRF-Token', csrfToken);
  const response = await fetch(endpoint(path), {...init, headers, credentials: 'include', cache: 'no-store'});
  const raw = await response.text();
  let data: ApiResult<T>;
  try { data = JSON.parse(raw) as ApiResult<T>; }
  catch { throw new Error('پاسخ API تبلیغات معتبر نیست. نشانی و تنظیمات PHP را بررسی کنید.'); }
  if (!response.ok) {
    if (response.status === 401) csrfToken = '';
    throw new Error(data.error || `خطای API تبلیغات (HTTP ${response.status})`);
  }
  return data;
}

export async function checkSponsorAdminSession(): Promise<boolean> {
  try {
    const result = await request<{authenticated: boolean; csrfToken?: string}>('/admin/session');
    csrfToken = result.csrfToken || '';
    return result.authenticated;
  } catch { return false; }
}

export async function loginSponsorAdmin(username: string, password: string): Promise<void> {
  const result = await request<{ok: boolean; csrfToken: string}>('/admin/login', {
    method: 'POST', body: JSON.stringify({username, password}),
  });
  csrfToken = result.csrfToken;
  if (!csrfToken) throw new Error('نشست امن مدیر ایجاد نشد؛ دوباره تلاش کنید.');
}

export async function logoutSponsorAdmin(): Promise<void> {
  await request('/admin/logout', {method: 'POST', body: '{}'}, true);
  csrfToken = '';
}

export async function getSponsorAdsAdmin(): Promise<SponsorAdItem[]> {
  const result = await request<{ads: SponsorAdItem[]}>('/admin/ads');
  return result.ads || [];
}

export async function createSponsorAd(input: Omit<SponsorAdItem, 'id' | 'impressions' | 'clicks' | 'createdByUid'>): Promise<string> {
  const result = await request<{id: string}>('/admin/ads', {method: 'POST', body: JSON.stringify(input)}, true);
  return result.id;
}

export async function updateSponsorAd(id: string, patch: Partial<SponsorAdItem>): Promise<void> {
  await request('/admin/ads/' + encodeURIComponent(id), {method: 'PATCH', body: JSON.stringify(patch)}, true);
}

export async function deleteSponsorAd(id: string): Promise<void> {
  await request('/admin/ads/' + encodeURIComponent(id), {method: 'DELETE', body: '{}'}, true);
}

export async function getSponsorPricing(): Promise<SponsorPricing> {
  const result = await request<{pricing: SponsorPricing}>('/admin/pricing');
  return result.pricing;
}
export async function saveSponsorPricing(pricing: SponsorPricing): Promise<void> {
  await request('/admin/pricing', {method: 'PUT', body: JSON.stringify(pricing)}, true);
}
export function subscribeSponsorPricing(onUpdate: (value: SponsorPricing) => void, onError: (message: string) => void): () => void {
  let stopped = false;
  const load = async () => { try { const value = await getSponsorPricing(); if (!stopped) onUpdate(value); } catch (e) { if (!stopped) onError(e instanceof Error ? e.message : 'دریافت تعرفه‌ها ناموفق بود.'); } };
  void load();
  const timer = window.setInterval(load, 30000);
  return () => { stopped = true; window.clearInterval(timer); };
}

export async function getSponsorPlacements(): Promise<SponsorPlacementSettings> {
  const result = await request<{settings: SponsorPlacementSettings}>('/admin/placements');
  return result.settings;
}
export async function saveSponsorPlacementSettings(value: SponsorPlacementSettings): Promise<boolean> {
  await request('/admin/placements', {method: 'PUT', body: JSON.stringify(value)}, true);
  return true;
}
export function subscribeSponsorPlacementSettings(onUpdate: (value: SponsorPlacementSettings) => void, onError: (message: string) => void): () => void {
  let stopped = false;
  const load = async () => { try { const value = await getSponsorPlacements(); if (!stopped) onUpdate(value); } catch (e) { if (!stopped) onError(e instanceof Error ? e.message : 'دریافت جایگاه‌ها ناموفق بود.'); } };
  void load();
  const timer = window.setInterval(load, 30000);
  return () => { stopped = true; window.clearInterval(timer); };
}

export async function getMyketCampaignOrders(): Promise<MyketCampaignOrder[]> {
  const result = await request<{orders: MyketCampaignOrder[]}>('/admin/orders');
  return result.orders || [];
}
export async function updateMyketCampaignOrderStatus(id: string, status: MyketCampaignOrder['status']): Promise<void> {
  await request('/admin/orders/' + encodeURIComponent(id) + '/status', {method: 'PATCH', body: JSON.stringify({status})}, true);
}
export function subscribeMyketCampaignOrders(onUpdate: (orders: MyketCampaignOrder[]) => void, onError: (message: string) => void): () => void {
  let stopped = false;
  const load = async () => { try { const value = await getMyketCampaignOrders(); if (!stopped) onUpdate(value); } catch (e) { if (!stopped) onError(e instanceof Error ? e.message : 'دریافت سفارش‌ها ناموفق بود.'); } };
  void load();
  const timer = window.setInterval(load, 30000);
  return () => { stopped = true; window.clearInterval(timer); };
}

export function subscribeAllSponsorAdsAdmin(onUpdate: (ads: SponsorAdItem[]) => void, onError: (message: string) => void): () => void {
  let stopped = false;
  const load = async () => { try { const value = await getSponsorAdsAdmin(); if (!stopped) onUpdate(value); } catch (e) { if (!stopped) onError(e instanceof Error ? e.message : 'دریافت آگهی‌ها ناموفق بود.'); } };
  void load();
  const timer = window.setInterval(load, 15000);
  return () => { stopped = true; window.clearInterval(timer); };
}

export function isSponsorAdLive(ad: SponsorAdItem, now = Date.now()): boolean {
  return Boolean(ad.active && ad.linkUrl && (!ad.expiresAt || ad.expiresAt >= now));
}
export function formatSponsorErrorFa(error: unknown, fallback = 'خطا در عملیات تبلیغات.'): string {
  const message = error instanceof Error ? error.message : String(error || '');
  return message || fallback;
}
export function normalizeSponsorUrlInput(raw: string): string {
  const value = raw.trim();
  if (!value) return '';
  if (/^https?:\/\//i.test(value)) return value;
  return /^[a-z0-9.-]+\.[a-z]{2,}([/:?#].*)?$/i.test(value) ? 'https://' + value : value;
}
export function sanitizeHttpUrl(raw: string): string | null {
  try { const u = new URL(raw.trim()); return (u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password ? u.href : null; }
  catch { return null; }
}
export const DEFAULT_AD_DURATION_SECONDS = 10;
export const SPONSOR_PACKAGE_PRESETS: Record<SponsorPackageTier, {id:SponsorPackageTier;label:string;shortLabel:string;durationDays:number;priority:number;hint:string}> = {
 starter:{id:'starter',label:'تبلیغ آزمایشی یک‌روزه',shortLabel:'آزمایشی ۱ روزه',durationDays:1,priority:3,hint:'جایگاه پایه برای آزمون تبلیغ با بودجه محدود'},
 standard:{id:'standard',label:'تبلیغ اقتصادی هفت‌روزه',shortLabel:'اقتصادی ۷ روزه',durationDays:7,priority:5,hint:'نمایش متعادل با اولویت استاندارد'},
 featured:{id:'featured',label:'تبلیغ ویژه چهارده‌روزه',shortLabel:'ویژه ۱۴ روزه',durationDays:14,priority:8,hint:'اولویت بالاتر در چرخه نمایش و گزارش عملکرد'},
 exclusive:{id:'exclusive',label:'اسپانسر انحصاری سی‌روزه',shortLabel:'انحصاری ۳۰ روزه',durationDays:30,priority:10,hint:'جایگاه انحصاری و اولویت ویژه برای برند'},
};
export const DEFAULT_SPONSOR_PRICING: SponsorPricing = {
 starter:{price:149000,durationDays:1,displayTitle:'طرح شروع'},
 standard:{price:590000,durationDays:7,displayTitle:'طرح استاندارد'},
 featured:{price:990000,durationDays:14,displayTitle:'طرح ویژه'},
 exclusive:{price:1790000,durationDays:30,displayTitle:'اسپانسر انحصاری'},
};
export function formatSponsorPriceLabel(amount:number):string { return `${Math.max(0,Math.round(amount)).toLocaleString('fa-IR')} تومان`; }
export const DEFAULT_SPONSOR_PLACEMENTS: SponsorPlacementSettings = {today:true,footer:true,bannerWidth:100,bannerHeight:176};

export async function fetchPublicSponsorAds(): Promise<SponsorAdItem[]> {
  const result = await request<{ads: SponsorAdItem[]}>('/ads');
  return result.ads || [];
}
export async function recordPublicSponsorMetric(id: string, metric: 'impression' | 'click'): Promise<void> {
  if (!id || id === 'house-tapnfc') return;
  await request('/ads/' + encodeURIComponent(id) + '/' + metric, {method: 'POST', body: '{}'});
}
