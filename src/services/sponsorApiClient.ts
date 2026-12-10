const SPONSOR_API_BASE = 'https://tapnfc.ir/refigho-api';

let adminCsrfToken = '';

type SponsorApiError = {error?: string};

async function requestJson<T>(
  path: string,
  init: RequestInit = {},
  requireAdmin = false
): Promise<T> {
  const headers = new Headers(init.headers || {});
  headers.set('Accept', 'application/json');
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  if (requireAdmin) {
    if (!adminCsrfToken) throw new Error('نشست مدیریت منقضی شده است؛ دوباره وارد شوید.');
    headers.set('X-CSRF-Token', adminCsrfToken);
  }

  let response: Response;
  try {
    response = await fetch(`${SPONSOR_API_BASE}${path.startsWith('/') ? path : `/${path}`}`, {
      ...init,
      headers,
      credentials: 'include',
      cache: 'no-store',
    });
  } catch {
    throw new Error('ارتباط با سرور تبلیغات برقرار نشد؛ اتصال اینترنت را بررسی کنید.');
  }

  const raw = await response.text();
  let data: (T & SponsorApiError) | null = null;
  try {
    data = raw ? JSON.parse(raw) as T & SponsorApiError : null;
  } catch {
    throw new Error('پاسخ سرور تبلیغات معتبر نیست.');
  }

  if (response.status === 401) adminCsrfToken = '';
  if (!response.ok || !data) {
    throw new Error(data?.error || `خطای سرور تبلیغات (${response.status}).`);
  }
  return data;
}

export async function sponsorAdminSession(): Promise<{authenticated: boolean; csrfToken?: string}> {
  const result = await requestJson<{authenticated: boolean; csrfToken?: string}>('/admin/session');
  adminCsrfToken = result.authenticated && result.csrfToken ? result.csrfToken : '';
  return result;
}

export async function sponsorAdminLogin(password: string): Promise<void> {
  const result = await requestJson<{ok: boolean; csrfToken?: string}>('/admin/login', {
    method: 'POST',
    body: JSON.stringify({password}),
  });
  if (!result.ok || !result.csrfToken) throw new Error('ورود مدیر کامل نشد.');
  adminCsrfToken = result.csrfToken;
}

export async function sponsorAdminLogout(): Promise<void> {
  await requestJson<{ok: boolean}>('/admin/logout', {method: 'POST'}, true);
  adminCsrfToken = '';
}

export function sponsorPublicGet<T>(path: string): Promise<T> {
  return requestJson<T>(path);
}

export function sponsorAdminGet<T>(path: string): Promise<T> {
  return requestJson<T>(path, {method: 'GET'}, true);
}

export function sponsorAdminSend<T>(path: string, method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', body?: unknown): Promise<T> {
  return requestJson<T>(path, {
    method,
    ...(body === undefined ? {} : {body: JSON.stringify(body)}),
  }, true);
}

export async function sponsorAdminUpload(file: File): Promise<{mediaUrl: string; mediaType: 'image' | 'video'}> {
  if (!adminCsrfToken) throw new Error('نشست مدیریت منقضی شده است؛ دوباره وارد شوید.');
  const form = new FormData();
  form.append('media', file);
  let response: Response;
  try {
    response = await fetch(`${SPONSOR_API_BASE}/admin/media/upload`, {
      method: 'POST',
      headers: {'Accept': 'application/json', 'X-CSRF-Token': adminCsrfToken},
      body: form,
      credentials: 'include',
      cache: 'no-store',
    });
  } catch {
    throw new Error('ارتباط با سرور برای بارگذاری رسانه برقرار نشد.');
  }
  const raw = await response.text();
  let data: {ok?: boolean; mediaUrl?: string; mediaType?: 'image' | 'video'; error?: string} | null = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { throw new Error('پاسخ بارگذاری رسانه معتبر نیست.'); }
  if (response.status === 401) adminCsrfToken = '';
  if (!response.ok || !data?.ok || !data.mediaUrl) {
    throw new Error(data?.error || `بارگذاری رسانه ناموفق بود (${response.status}).`);
  }
  return {mediaUrl: data.mediaUrl, mediaType: data.mediaType === 'video' ? 'video' : 'image'};
}

export function clearSponsorAdminSession(): void {
  adminCsrfToken = '';
}
