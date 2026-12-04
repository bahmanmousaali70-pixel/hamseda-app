import {Capacitor, registerPlugin} from '@capacitor/core';

export type WebUpdateMode = 'full' | 'delta';

interface RefighoUpdaterPlugin {
  fetchReleases(): Promise<{json: string}>;
  installBundle(options: {
    url: string;
    sha256: string;
    version: string;
    mode: WebUpdateMode;
    baseVersion?: string;
  }): Promise<{version: string; mode: WebUpdateMode; path: string}>;
}

const RefighoUpdater = registerPlugin<RefighoUpdaterPlugin>('RefighoUpdater');

export async function fetchRefighoReleases(): Promise<unknown[]> {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('نسخه وب امکان دریافت مستقیم فهرست انتشار را ندارد.');
  }
  const response = await RefighoUpdater.fetchReleases();
  const parsed: unknown = JSON.parse(response.json);
  if (!Array.isArray(parsed)) throw new Error('پاسخ فهرست نسخه‌ها معتبر نیست.');
  return parsed;
}

export function isNativeUpdaterAvailable(): boolean {
  return Capacitor.isNativePlatform();
}

export async function installRefighoWebUpdate(options: {
  url: string;
  sha256: string;
  version: string;
  mode: WebUpdateMode;
  baseVersion?: string;
}): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('به‌روزرسانی مستقیم فقط در نسخه نصب‌شده اندروید در دسترس است.');
  }
  await RefighoUpdater.installBundle(options);
}
