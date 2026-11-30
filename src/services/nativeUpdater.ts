import {Capacitor, registerPlugin, type PluginListenerHandle} from '@capacitor/core';

export type WebUpdateMode = 'full' | 'delta';

export type UpdateProgress = {received: number; total: number; percent: number};

interface RefighoUpdaterPlugin {
  installBundle(options: {
    url: string;
    sha256: string;
    version: string;
    mode: WebUpdateMode;
    baseVersion?: string;
  }): Promise<{version: string; mode: WebUpdateMode; path: string}>;
  cancelDownload(): Promise<void>;
  addListener(eventName: 'downloadProgress', listenerFunc: (progress: UpdateProgress) => void): Promise<PluginListenerHandle>;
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
}, onProgress?: (progress: UpdateProgress) => void): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('به‌روزرسانی مستقیم فقط در نسخه نصب‌شده اندروید در دسترس است.');
  }
  const listener = onProgress ? await RefighoUpdater.addListener('downloadProgress', onProgress) : null;
  try { await RefighoUpdater.installBundle(options); }
  finally { if (listener) await listener.remove(); }
}

export async function cancelRefighoWebUpdate(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  await RefighoUpdater.cancelDownload();
}
