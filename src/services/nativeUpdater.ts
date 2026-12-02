import {Capacitor, registerPlugin, type PluginListenerHandle} from '@capacitor/core';

export type WebUpdateMode = 'full' | 'delta';

export type UpdateProgress = {received: number; total: number; percent: number};

export type WebUpdateStatus = {
  installedVersion: string;
  binaryVersion: string;
  hasWebOverride: boolean;
};

export type ApkUpdateStatus = {
  binaryVersion: string;
  preparedTag: string;
  preparedVersion: string;
  preparedReady: boolean;
  canRequestPackageInstalls: boolean;
  workerActive: boolean;
};

export type ApkInstallTriggerResult = {
  action: 'installer_opened' | 'checking' | 'permission_required';
  preparedReady: boolean;
  preparedVersion: string;
};

export type ReleaseAsset = {name: string; browser_download_url: string; size: number};

export type GitHubReleaseItem = {
  tag_name: string;
  html_url: string;
  body?: string;
  assets?: ReleaseAsset[];
  prerelease: boolean;
  created_at: string;
};

export type ResolvedWebUpdateCandidate = {
  delta: {asset: ReleaseAsset; sha256: string; mode: 'delta'; baseVersion: string} | null;
  manualFull: {asset: ReleaseAsset; sha256: string; mode: 'full'} | null;
};

interface RefighoUpdaterPlugin {
  getStatus(): Promise<WebUpdateStatus>;
  installBundle(options: {
    url: string;
    sha256: string;
    version: string;
    mode: WebUpdateMode;
    baseVersion?: string;
  }): Promise<{version: string; mode: WebUpdateMode; path: string}>;
  cancelDownload(): Promise<void>;
  getApkUpdateStatus(): Promise<ApkUpdateStatus>;
  installOrCheckApkUpdate(): Promise<ApkInstallTriggerResult>;
  addListener(eventName: 'downloadProgress', listenerFunc: (progress: UpdateProgress) => void): Promise<PluginListenerHandle>;
}

const RefighoUpdater = registerPlugin<RefighoUpdaterPlugin>('RefighoUpdater');

export function isNativeUpdaterAvailable(): boolean {
  return Capacitor.isNativePlatform();
}

export function normalizeAppVersion(raw: string | null | undefined): string {
  const cleaned = (raw || '').trim().replace(/^dev-v/i, '').replace(/^v/i, '');
  const match = cleaned.match(/(\d+\.\d+\.\d+)/);
  return match ? match[1] : '0.0.0';
}

export function versionParts(value: string): number[] {
  const match = value.match(/(\d+)\.(\d+)\.(\d+)/);
  return match ? match.slice(1).map(Number) : [0, 0, 0];
}

export function compareVersions(a: string, b: string): number {
  const x = versionParts(a);
  const y = versionParts(b);
  for (let i = 0; i < 3; i++) {
    if (x[i] !== y[i]) return x[i] > y[i] ? 1 : -1;
  }
  return 0;
}

export function extractReleaseBodyValue(body: string, key: string): string {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = body.match(new RegExp('^' + escaped + ':\\s*(.+)$', 'im'));
  return match?.[1]?.trim() || '';
}

export function findLatestWebUpdateRelease(releases: GitHubReleaseItem[]): GitHubReleaseItem | null {
  const candidates = releases.filter(
    (item) =>
      item.prerelease &&
      item.tag_name.startsWith('dev-v') &&
      item.assets?.some((asset) => asset.name === 'refigho-web-full.zip')
  );
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => compareVersions(b.tag_name.replace(/^dev-v/, ''), a.tag_name.replace(/^dev-v/, '')));
  return candidates[0];
}

export function resolveWebUpdateCandidate(
  release: GitHubReleaseItem | null,
  currentRaw: string
): ResolvedWebUpdateCandidate {
  const current = normalizeAppVersion(currentRaw);
  if (!release || current === '0.0.0') {
    if (!release) return {delta: null, manualFull: null};
  }
  const targetVer = release.tag_name.replace(/^dev-v/, '');
  if (compareVersions(targetVer, current) <= 0) {
    return {delta: null, manualFull: null};
  }

  const body = release.body || '';
  const isValidSha = (val: string) => /^[a-f0-9]{64}$/i.test(val);

  // 1. Primary N-1 delta bundle
  const primaryBase = normalizeAppVersion(extractReleaseBodyValue(body, 'Web delta base'));
  const primarySha = extractReleaseBodyValue(body, 'Web delta SHA-256');
  const primaryDeltaAsset = release.assets?.find((asset) => asset.name === 'refigho-web-delta.zip');

  let delta: ResolvedWebUpdateCandidate['delta'] = null;
  if (primaryBase !== '0.0.0' && primaryBase === current && primaryDeltaAsset && isValidSha(primarySha)) {
    delta = {
      asset: primaryDeltaAsset,
      sha256: primarySha,
      mode: 'delta',
      baseVersion: current,
    };
  }

  // 2. Per-version compatibility delta bundle (supports exact version, last numeric part like 866, and digits-only 10866)
  if (!delta && current !== '0.0.0') {
    const compatAsset = release.assets?.find((asset) => asset.name === `refigho-web-delta-${current}.zip`);
    if (compatAsset) {
      const lastSegment = current.split('.').pop() || '';
      const digitsOnly = current.replace(/\D/g, '');
      const candidateKeys = [
        `Web delta ${current} SHA-256`,
        ...(lastSegment ? [`Web delta ${lastSegment} SHA-256`] : []),
        ...(digitsOnly ? [`Web delta ${digitsOnly} SHA-256`] : []),
      ];
      for (const key of candidateKeys) {
        const sha = extractReleaseBodyValue(body, key);
        if (isValidSha(sha)) {
          delta = {
            asset: compatAsset,
            sha256: sha,
            mode: 'delta',
            baseVersion: current,
          };
          break;
        }
      }
    }
  }

  // 3. Optional manual full-bundle metadata (never auto-downloaded)
  const fullAsset = release.assets?.find((asset) => asset.name === 'refigho-web-full.zip');
  const fullSha = extractReleaseBodyValue(body, 'Web full SHA-256');
  const manualFull =
    fullAsset && isValidSha(fullSha)
      ? {asset: fullAsset, sha256: fullSha, mode: 'full' as const}
      : null;

  return {delta, manualFull};
}

export async function getRefighoWebUpdateStatus(): Promise<WebUpdateStatus | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    return await RefighoUpdater.getStatus();
  } catch {
    return null;
  }
}

export async function installRefighoWebUpdate(options: {
  url: string;
  sha256: string;
  version: string;
  mode: WebUpdateMode;
  baseVersion?: string;
}, onProgress?: (progress: UpdateProgress) => void): Promise<{version: string; mode: WebUpdateMode; path: string}> {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('به‌روزرسانی مستقیم فقط در نسخه نصب‌شده اندروید در دسترس است.');
  }
  const listener = onProgress ? await RefighoUpdater.addListener('downloadProgress', onProgress) : null;
  try {
    return await RefighoUpdater.installBundle(options);
  } finally {
    if (listener) await listener.remove();
  }
}

export async function cancelRefighoWebUpdate(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  await RefighoUpdater.cancelDownload();
}

export function isWebAssetCacheKey(key: string): boolean {
  return key.startsWith('workbox-') || key.includes('precache');
}

export async function clearWebServiceWorkersAndCaches(): Promise<void> {
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister().catch(() => false)));
    }
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter(isWebAssetCacheKey)
          .map((k) => caches.delete(k).catch(() => false))
      );
    }
  } catch {
    // ignore WebView cache cleanup errors
  }
}

export async function getApkUpdateStatusNative(): Promise<ApkUpdateStatus | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    return await RefighoUpdater.getApkUpdateStatus();
  } catch {
    return null;
  }
}

export async function installOrCheckApkUpdateNative(): Promise<ApkInstallTriggerResult | null> {
  if (!Capacitor.isNativePlatform()) return null;
  return await RefighoUpdater.installOrCheckApkUpdate();
}
