import {Capacitor, registerPlugin, type PluginListenerHandle} from '@capacitor/core';

export type WebUpdateMode = 'full' | 'delta';

export interface RefighoDownloadProgress {
  stage: 'web' | 'apk-delta' | 'apk-full';
  bytesDownloaded: number;
  totalBytes: number;
  percent: number;
  speedBytesPerSecond?: number;
  paused?: boolean;
}

export interface RefighoDownloadState {
  active: boolean;
  patchPartBytes: number;
  fullPartBytes: number;
  targetVersion: string;
  mode?: 'delta' | 'full' | '';
  baseVersion?: string;
}

export interface RefighoApkDeltaStep {
  baseVersion: string;
  targetVersion: string;
  manifestUrl: string;
  patchUrl: string;
}

interface RefighoUpdaterPlugin {
  addListener(eventName: 'downloadProgress', listenerFunc: (event: RefighoDownloadProgress) => void): Promise<PluginListenerHandle>;
  fetchReleases(): Promise<{json: string}>;
  getInstalledAppVersion(): Promise<{version: string; versionCode: number}>;
  downloadAndInstallApk(options: {
    manifestUrl: string;
    patchUrl?: string;
    fullUrl: string;
    steps?: RefighoApkDeltaStep[];
    allowFullDownload?: boolean;
  }): Promise<{version: string; mode: 'delta' | 'full'; size: number; installerOpened: boolean}>;
  pauseDownload(): Promise<{paused: boolean; active: boolean}>;
  getDownloadState(): Promise<RefighoDownloadState>;
  installBundle(options: {
    url: string;
    sha256: string;
    version: string;
    mode: WebUpdateMode;
    baseVersion?: string;
    size?: number;
  }): Promise<{version: string; mode: WebUpdateMode; path: string}>;
}

const RefighoUpdater = registerPlugin<RefighoUpdaterPlugin>('RefighoUpdater');

export async function addRefighoDownloadProgressListener(
  listener: (event: RefighoDownloadProgress) => void
): Promise<PluginListenerHandle | null> {
  if (!Capacitor.isNativePlatform()) return null;
  return await RefighoUpdater.addListener('downloadProgress', listener);
}

export async function fetchRefighoReleases(): Promise<unknown[]> {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('نسخه وب امکان دریافت مستقیم فهرست انتشار را ندارد.');
  }
  const response = await RefighoUpdater.fetchReleases();
  const parsed: unknown = JSON.parse(response.json);
  if (!Array.isArray(parsed)) throw new Error('پاسخ فهرست نسخه‌ها معتبر نیست.');
  return parsed;
}

export async function getRefighoInstalledVersion(): Promise<{version: string; versionCode: number}> {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('نسخه اندروید فقط روی دستگاه نصب‌شده قابل خواندن است.');
  }
  return await RefighoUpdater.getInstalledAppVersion();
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
  size?: number;
}): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('به‌روزرسانی مستقیم فقط در نسخه نصب‌شده اندروید در دسترس است.');
  }
  await RefighoUpdater.installBundle(options);
}


export async function installRefighoApkUpdate(options: {
  manifestUrl: string;
  patchUrl?: string;
  fullUrl: string;
  steps?: RefighoApkDeltaStep[];
  allowFullDownload?: boolean;
}): Promise<{version: string; mode: 'delta' | 'full'; size: number}> {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('نصب مستقیم APK فقط در نسخه اندروید رفیقو در دسترس است.');
  }
  const result = await RefighoUpdater.downloadAndInstallApk(options);
  if (!result.installerOpened) throw new Error('پنجره نصب اندروید باز نشد.');
  return {version: result.version, mode: result.mode, size: result.size};
}

export async function pauseRefighoDownload(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  await RefighoUpdater.pauseDownload();
}

export async function getRefighoDownloadState(): Promise<RefighoDownloadState | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try { return await RefighoUpdater.getDownloadState(); } catch { return null; }
}

export function isDownloadPausedError(cause: unknown): boolean {
  const text = cause instanceof Error ? cause.message : String(cause ?? '');
  const code = (cause as {code?: string} | null)?.code || '';
  return code === 'DOWNLOAD_PAUSED' || /DOWNLOAD_PAUSED|دانلود متوقف شد/.test(text);
}
