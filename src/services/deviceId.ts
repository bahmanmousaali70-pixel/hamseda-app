const DEVICE_ID_KEY = 'refigho_device_id_v1';

export function getLocalDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_ID_KEY);
    if (existing && /^[0-9a-f-]{36}$/i.test(existing)) return existing;
    const id = typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
          const r = (Math.random() * 16) | 0;
          return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
        });
    localStorage.setItem(DEVICE_ID_KEY, id);
    return id;
  } catch {
    return 'device-ephemeral';
  }
}

export function deviceAuthHeaders(): Record<string, string> {
  return {'X-Refigho-Device': getLocalDeviceId()};
}

/** Converts raw Firebase/English errors to Persian for UI. */
export function toPersianError(error: unknown, fallback = 'خطایی رخ داد؛ دوباره تلاش کنید.'): string {
  const msg = error instanceof Error ? error.message : String(error ?? '');
  if (/[\u0600-\u06FF]/.test(msg) && !/Firebase/i.test(msg)) return msg;
  if (/network|Failed to fetch|network-request-failed/i.test(msg)) return 'ارتباط با سرور برقرار نشد؛ اتصال اینترنت را بررسی کنید.';
  if (/Firebase|auth\//i.test(msg)) return 'سرویس همگام‌سازی در دسترس نیست؛ بقیه رفیقو بدون آن کار می‌کند.';
  return fallback;
}

export function assetUrl(path: string): string {
  const base = import.meta.env.BASE_URL || '/';
  return base.replace(/\/?$/, '/') + path.replace(/^\//, '');
}
