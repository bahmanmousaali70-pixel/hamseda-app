import {Capacitor, registerPlugin} from '@capacitor/core';

export type WebUpdateMode = 'full' | 'delta';

interface RefighoUpdaterPlugin {
  installBundle(options: {
    url: string;
    sha256: string;
    version: string;
    mode: WebUpdateMode;
    baseVersion?: string;
  }): Promise<{version: string; mode: WebUpdateMode; path: string}>;
}

const RefighoUpdater = registerPlugin<RefighoUpdaterPlugin>('RefighoUpdater');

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
