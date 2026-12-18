import React, {useCallback, useEffect, useMemo, useState} from 'react';
import type {PluginListenerHandle} from '@capacitor/core';
import {Bell, CheckCircle2, Download, Pause, Play, RefreshCw, ShieldCheck} from 'lucide-react';
import {IS_MYKET_BUILD, MYKET_APP_INTENT_URL, MYKET_APP_URL} from '../services/distribution';
import {addRefighoDownloadProgressListener, fetchRefighoReleases, getRefighoDownloadState, getRefighoInstalledVersion, installRefighoApkUpdate, installRefighoWebUpdate, isDownloadPausedError, isNativeUpdaterAvailable, pauseRefighoDownload, type RefighoDownloadProgress, type WebUpdateMode} from '../services/nativeUpdater';

type ReleaseAsset = {id?: number; name: string; browser_download_url: string; size: number};
const TAP_UPDATE_BASE = 'https://tapnfc.ir/refigho-api/api/updates';
// github.com DNS is unreliable on Iranian networks: always download through
// the TapNFC proxy first, GitHub only as a fallback.
function proxiedAssetUrl(asset?: ReleaseAsset): string {
  if (!asset) return '';
  return asset.id ? TAP_UPDATE_BASE + '/assets/' + asset.id : asset.browser_download_url;
}
function withProxiedAssets(releases: Release[]): Release[] {
  for (const release of releases) for (const asset of release.assets || [])
    if (asset.id) asset.browser_download_url = TAP_UPDATE_BASE + '/assets/' + asset.id;
  return releases;
}
type Release = {tag_name: string; html_url: string; body?: string; assets?: ReleaseAsset[]; prerelease: boolean; created_at: string};
const REPO = 'bahmanmousaali70-pixel/hamseda-app';

function versionParts(value: string): number[] {
  const match = value.match(/(\d+)\.(\d+)\.(\d+)/);
  return match ? match.slice(1).map(Number) : [0, 0, 0];
}
function compareVersions(a: string, b: string): number {
  const x = versionParts(a), y = versionParts(b);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i] ? 1 : -1;
  return 0;
}
function bodyValue(body: string, key: string): string {
  const match = body.match(new RegExp('^' + key + ':\\s*(.+)$', 'im'));
  return match?.[1]?.trim() || '';
}

function releaseSummary(body: string): string {
  return body
    .split(/\r?\n/)
    .filter(line => !/^(Web delta base|Web delta SHA-256|Web full SHA-256):/i.test(line.trim()))
    .filter(line => !/بسته افزایشی فقط فایل‌های تغییرکرده/.test(line))
    .join('\n')
    .replace(/^نسخه آزمایشی رفیقو[^\n]*\n?/, '')
    .trim();
}

function faNumber(value: number, digits = 1): string {
  return value.toLocaleString('fa-IR', {minimumFractionDigits: digits, maximumFractionDigits: digits});
}
function faMb(bytes: number): string { return faNumber(bytes / (1024 * 1024)) + ' مگابایت'; }
function faSpeed(bytesPerSecond: number): string {
  if (!bytesPerSecond || bytesPerSecond <= 0) return '';
  return bytesPerSecond >= 1024 * 1024
    ? faNumber(bytesPerSecond / (1024 * 1024)) + ' مگابایت/ثانیه'
    : faNumber(bytesPerSecond / 1024, 0) + ' کیلوبایت/ثانیه';
}

const consumedUpdateRequests = new Set<number>();
const scrolledUpdateRequests = new Set<number>();

export interface UpdateCenterProps {
  /** Incremented on each voice request to open this center. */
  requestNonce?: number;
  /** Voice «رفیقو رو آپدیت کن»: after the check, start the download by
   * itself (direct build only; the Myket center ignores this entirely). */
  autoStart?: boolean;
}

const DirectUpdateCenter: React.FC<UpdateCenterProps> = ({requestNonce = 0, autoStart = false}) => {
  const [release, setRelease] = useState<Release | null>(null);
  const [busy, setBusy] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [error, setError] = useState('');
  const [checked, setChecked] = useState(false);
  const [notice, setNotice] = useState('');
  const [installedNativeVersion, setInstalledNativeVersion] = useState('');
  const [downloadProgress, setDownloadProgress] = useState<RefighoDownloadProgress | null>(null);
  const [paused, setPaused] = useState(false);
  const [apkManifestInfo, setApkManifestInfo] = useState<{baseVersion: string; patchSize: number; targetSize: number; mode: string} | null>(null);
  const [partialBytes, setPartialBytes] = useState(0);
  const current = document.querySelector('meta[name="app-version"]')?.getAttribute('content') || '0.0.0';
  const native = isNativeUpdaterAvailable();

  const check = useCallback(async () => {
    setBusy(true); setError('');
    try {
      // On Android, use the native HTTP client to avoid WebView CORS/network fetch failures.
      // The current development release is always within the first 100 GitHub releases.
      if (native) {
        const installed = await getRefighoInstalledVersion();
        setInstalledNativeVersion(installed.version);
      }
      const releases: Release[] = withProxiedAssets(native
        ? await fetchRefighoReleases() as Release[]
        : await (async () => {
            const sources = [
              TAP_UPDATE_BASE + '/releases',
              'https://api.github.com/repos/' + REPO + '/releases?per_page=100&page=1',
            ];
            let lastError: unknown = null;
            for (const source of sources) {
              try {
                const response = await fetch(source, {
                  headers: {Accept: 'application/vnd.github+json'},
                  cache: 'no-store',
                });
                if (!response.ok) throw new Error('دریافت اطلاعات نسخه جدید از سرور ممکن نشد (HTTP ' + response.status + ').');
                return await response.json() as Release[];
              } catch (cause) { lastError = cause; }
            }
            throw lastError instanceof Error ? lastError : new Error('دریافت اطلاعات نسخه جدید ممکن نشد.');
          })());
      const candidates = releases
        .filter(item =>
          item.prerelease && item.tag_name.startsWith('dev-v') &&
          item.assets?.some(asset => asset.name === 'refigho-web-full.zip') &&
          item.assets?.some(asset => asset.name === 'refigho-web-delta.zip') &&
          item.assets?.some(asset => asset.name === 'update-manifest.json') &&
          item.assets?.some(asset => asset.name === 'refigho.apk')
        )
        .sort((a, b) => compareVersions(b.tag_name, a.tag_name));
      const latest = candidates[0] || null;
      setRelease(latest || null);
      setChecked(true);
      const manifestAsset = latest?.assets?.find(asset => asset.name === 'update-manifest.json');
      if (manifestAsset) {
        try {
          const manifestResponse = await fetch(proxiedAssetUrl(manifestAsset), {cache: 'no-store'});
          if (manifestResponse.ok) {
            const info = await manifestResponse.json() as {baseVersion?: string; patchSize?: number; targetSize?: number; mode?: string};
            setApkManifestInfo({baseVersion: info.baseVersion || '', patchSize: info.patchSize || 0, targetSize: info.targetSize || 0, mode: info.mode || ''});
          }
        } catch { /* size line falls back to asset sizes */ }
      }
      const state = await getRefighoDownloadState();
      if (state?.active) setInstalling(true);
      if (state && latest && state.targetVersion === latest.tag_name.replace(/^dev-v/, '')) {
        setPartialBytes(Math.max(state.patchPartBytes || 0, state.fullPartBytes || 0));
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'خطا در بررسی به‌روزرسانی');
    } finally {
      setBusy(false);
    }
  }, [native]);

  useEffect(() => {
    if (!native) return;
    let cancelled = false;
    let handle: PluginListenerHandle | null = null;
    void addRefighoDownloadProgressListener(event => {
      if (!cancelled) setDownloadProgress(event);
    }).then(value => {
      if (cancelled) void value?.remove();
      else handle = value;
    }).catch(() => undefined);
    return () => {
      cancelled = true;
      void handle?.remove();
    };
  }, [native]);

  useEffect(() => { void check(); }, [check]);

  const update = useMemo(() => {
    if (!release || compareVersions(release.tag_name.replace(/^dev-v/, ''), current) <= 0) return null;
    const body = release.body || '';
    const baseVersion = bodyValue(body, 'Web delta base');
    const deltaSha = bodyValue(body, 'Web delta SHA-256');
    const fullSha = bodyValue(body, 'Web full SHA-256');
    const delta = release.assets?.find(asset => asset.name === 'refigho-web-delta.zip');
    const full = release.assets?.find(asset => asset.name === 'refigho-web-full.zip');
    if (baseVersion === current && /^[a-f0-9]{64}$/i.test(deltaSha) && delta) {
      return {asset: delta, sha256: deltaSha, mode: 'delta' as WebUpdateMode, baseVersion};
    }
    if (full && /^[a-f0-9]{64}$/i.test(fullSha)) {
      return {asset: full, sha256: fullSha, mode: 'full' as WebUpdateMode, baseVersion: ''};
    }
    return null;
  }, [release, current]);

  const apkManifest = release?.assets?.find(asset => asset.name === 'update-manifest.json');
  const apkPatch = release?.assets?.find(asset => asset.name === 'refigho.apk.patch');
  const apkFull = release?.assets?.find(asset => asset.name === 'refigho.apk');
  const apkUpdateAvailable = !!release && !!apkManifest && !!apkFull &&
    compareVersions(release.tag_name.replace(/^dev-v/, ''), native ? (installedNativeVersion || current) : current) > 0;

  const installApk = async () => {
    if (!apkManifest || !apkFull) return;
    setInstalling(true); setPaused(false); setError(''); setNotice('');
    try {
      const result = await installRefighoApkUpdate({
        manifestUrl: proxiedAssetUrl(apkManifest),
        patchUrl: apkPatch ? proxiedAssetUrl(apkPatch) : undefined,
        fullUrl: proxiedAssetUrl(apkFull),
      });
      const mb = (result.size / (1024 * 1024)).toFixed(1);
      setNotice('نسخه ' + result.version + ' آماده نصب است (' + (result.mode === 'delta' ? 'دلتا' : 'بسته کامل') + '، ' + mb + ' مگابایت). پنجره نصب اندروید باز شد.');
    } catch (cause) {
      if (isDownloadPausedError(cause)) setPaused(true);
      else setError(cause instanceof Error ? cause.message : 'دریافت یا آماده‌سازی APK ناموفق بود.');
    } finally {
      setInstalling(false);
    }
  };

  const install = async () => {
    if (!update || !release) return;
    setInstalling(true); setPaused(false); setError('');
    try {
      await installRefighoWebUpdate({
        url: update.asset.browser_download_url,
        sha256: update.sha256,
        version: release.tag_name.replace(/^dev-v/, ''),
        mode: update.mode,
        baseVersion: update.baseVersion,
        size: update.asset.size,
      });
    } catch (cause) {
      if (isDownloadPausedError(cause)) { setPaused(true); setInstalling(false); return; }
      // A delta can be valid but target a different installed web base (for
      // example after an APK reinstall). Retry once with the signed full bundle.
      const full = release.assets?.find(asset => asset.name === 'refigho-web-full.zip');
      const fullSha = bodyValue(release.body || '', 'Web full SHA-256');
      if (update.mode === 'delta' && full && /^[a-f0-9]{64}$/i.test(fullSha)) {
        try {
          await installRefighoWebUpdate({
            url: full.browser_download_url,
            sha256: fullSha,
            version: release.tag_name.replace(/^dev-v/, ''),
            mode: 'full',
            size: full.size,
          });
          return;
        } catch (fullCause) {
          const message = fullCause instanceof Error ? fullCause.message : 'خطای نامشخص';
          setError('بسته افزایشی با نسخه نصب‌شده سازگار نبود و نصب بسته کامل هم ناموفق شد: ' + message);
        }
      } else {
        setError(cause instanceof Error ? cause.message : 'نصب بسته به‌روزرسانی ناموفق بود.');
      }
      setInstalling(false);
    }
  };

  const deltaApplies = !!apkManifestInfo && apkManifestInfo.mode === 'bsdiff' &&
    apkManifestInfo.baseVersion === (installedNativeVersion || current) && apkManifestInfo.patchSize > 0;
  const apkDownloadBytes = deltaApplies ? apkManifestInfo!.patchSize
    : (apkManifestInfo?.targetSize || apkFull?.size || 0);
  const pauseDownload = async () => { await pauseRefighoDownload(); };
  const resumeDownload = () => {
    if (downloadProgress?.stage === 'web') void install();
    else void installApk();
  };

  // Voice self-update: once the check finishes, start the same download the
  // button would start (delta APK preferred, web bundle otherwise), exactly
  // once per voice request. Verification and Android's system installer
  // window stay exactly as in the manual flow. Consumed nonces live at
  // module level so remounting this center later in the session can never
  // re-trigger a stale voice request.
  useEffect(() => {
    if (!autoStart || requestNonce === 0 || consumedUpdateRequests.has(requestNonce)) return;
    if (busy || installing || !checked || !native) return;
    consumedUpdateRequests.add(requestNonce);
    if (apkUpdateAvailable) void installApk();
    else if (update) void install();
    // install/installApk are re-created each render; the consumed set is the guard.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart, requestNonce, busy, installing, checked, native, apkUpdateAvailable, update]);

  useEffect(() => {
    if (requestNonce === 0 || scrolledUpdateRequests.has(requestNonce)) return;
    scrolledUpdateRequests.add(requestNonce);
    document.getElementById('refigho-update-center')?.scrollIntoView({behavior: 'smooth', block: 'start'});
  }, [requestNonce]);

  return (
    <section id="refigho-update-center" className="rounded-2xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 space-y-3" dir="rtl">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Bell className="w-5 h-5 text-emerald-800 dark:text-amber-300"/>
          <div><b className="text-sm">مرکز به‌روزرسانی رفیقو</b><p className="text-[11px] text-slate-500">نسخه فعلی: {current}</p></div>
        </div>
        <button onClick={() => void check()} disabled={busy || installing} className="rounded-lg p-2 hover:bg-white/70 dark:hover:bg-black/20" aria-label="بررسی مجدد">
          <RefreshCw className={'w-4 h-4 ' + (busy ? 'animate-spin' : '')}/>
        </button>
      </div>
      {busy && <p className="text-xs text-slate-500">در حال بررسی نسخه جدید…</p>}
      {(installing || paused) && downloadProgress && (
        <div className="space-y-2 rounded-xl bg-white/70 dark:bg-black/20 p-3" aria-live="polite">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span>{paused ? 'دانلود متوقف است' : downloadProgress.stage === 'web' ? 'دریافت فایل‌های برنامه' : downloadProgress.stage === 'apk-delta' ? 'دریافت دلتا APK' : 'دریافت APK کامل'}</span>
            <b className="tabular-nums">{downloadProgress.percent >= 0 ? faNumber(downloadProgress.percent, 0) + '٪' : 'در حال دریافت'}</b>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
            <div className="h-full rounded-full bg-emerald-600 transition-all duration-200" style={{width: (downloadProgress.percent >= 0 ? downloadProgress.percent : 3) + '%'}}/>
          </div>
          <p className="text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
            {faMb(downloadProgress.bytesDownloaded)}
            {downloadProgress.totalBytes > 0 ? ' از ' + faMb(downloadProgress.totalBytes) : ''}
            {!paused && downloadProgress.speedBytesPerSecond ? ' · سرعت ' + faSpeed(downloadProgress.speedBytesPerSecond) : ''}
          </p>
          {installing ? (
            <button onClick={() => void pauseDownload()} className="inline-flex items-center gap-2 rounded-lg border border-emerald-800/40 px-3 py-1.5 text-xs font-bold text-emerald-900 dark:text-emerald-100">
              <Pause className="w-4 h-4"/> توقف دانلود
            </button>
          ) : paused ? (
            <button onClick={resumeDownload} className="inline-flex items-center gap-2 rounded-lg bg-emerald-800 px-3 py-1.5 text-xs font-bold text-white">
              <Play className="w-4 h-4"/> ادامه دانلود از همان‌جا
            </button>
          ) : null}
        </div>
      )}
      {!busy && (apkUpdateAvailable || update) && (
        <div className="space-y-2">
          <p className="text-sm font-bold text-emerald-800 dark:text-emerald-200">بسته به‌روزرسانی {release?.tag_name.replace('dev-v', '')} آماده است.</p>
          <p className="text-xs text-slate-600 dark:text-slate-300">{update?.mode === 'delta' ? 'محتوای وب به‌صورت افزایشی قابل دریافت است.' : 'نسخه نصبی اندروید به‌روزرسانی می‌شود.'}</p>
          {releaseSummary(release?.body || '') && (
            <div className="rounded-xl border border-emerald-200/70 dark:border-emerald-900 bg-white/70 dark:bg-black/20 p-3 space-y-1.5">
              <b className="text-xs text-emerald-900 dark:text-emerald-200">خلاصه تغییرات این نسخه</b>
              <p className="text-xs leading-6 text-slate-700 dark:text-slate-200 whitespace-pre-line">{releaseSummary(release?.body || '')}</p>
            </div>
          )}
          {native && apkUpdateAvailable && apkDownloadBytes > 0 && (
            <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
              حجم دانلود: {faMb(apkDownloadBytes)} ({deltaApplies ? 'دلتا، فقط تغییرات' : 'بسته کامل'})
              {partialBytes > 0 && !installing && !paused ? ' · ' + faMb(partialBytes) + ' از قبل دانلود شده و ادامه پیدا می‌کند' : ''}
            </p>
          )}
          {native && apkUpdateAvailable ? (
            <button onClick={() => void installApk()} disabled={installing} className="inline-flex items-center gap-2 rounded-xl bg-emerald-800 text-white px-4 py-2.5 text-sm font-bold disabled:opacity-60">
              <Download className="w-4 h-4"/>{installing ? 'در حال دریافت و آماده‌سازی APK…' : partialBytes > 0 || paused ? 'ادامه دانلود و بازکردن نصب' : deltaApplies ? 'دریافت دلتا APK و بازکردن نصب' : 'دریافت APK و بازکردن نصب'}
            </button>
          ) : !native ? (
            <a className="inline-flex items-center gap-2 rounded-xl bg-emerald-800 text-white px-4 py-2.5 text-sm font-bold" href={release?.html_url} target="_blank" rel="noreferrer">
              <Download className="w-4 h-4"/> مشاهده نسخه
            </a>
          ) : <p className="text-xs text-amber-700">فایل نصبی این انتشار هنوز آماده یا کامل نیست.</p>}
          {native && update && (
            <button onClick={() => void install()} disabled={installing} className="block text-xs underline text-slate-600 dark:text-slate-300 disabled:opacity-50">
              فقط به‌روزرسانی محتوای داخل برنامه
            </button>
          )}
        </div>
      )}
      {!busy && checked && !apkUpdateAvailable && !update && (
        <p className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-700"/> {release ? 'رفیقو به‌روز است.' : 'هنوز بسته به‌روزرسانی سازگار منتشر نشده است.'}</p>
      )}
      {notice && <p className="text-xs text-emerald-700 dark:text-emerald-300">{notice}</p>}
      {error && <p className="text-xs text-rose-600">{error}</p>}
      <div className="flex items-start gap-2 rounded-xl bg-white/60 dark:bg-black/10 p-3">
        <ShieldCheck className="w-4 h-4 mt-0.5 shrink-0 text-emerald-700"/>
        <p className="text-[11px] text-slate-600 dark:text-slate-300">دلتا APK فقط وقتی استفاده می‌شود که نسخه و اثرانگشت فایل پایه دقیقاً با APK نصب‌شده یکی باشد؛ در غیر این صورت بسته کامل دریافت می‌شود. فایل نهایی از نظر SHA-256، شناسه برنامه، شماره نسخه و امضای دیجیتال بررسی می‌شود و سپس پنجره نصب اندروید باز می‌شود.</p>
      </div>
      {apkFull && <p className="text-[10px] text-slate-500">در صورت ناسازگاری دلتا، APK کامل به‌صورت خودکار جایگزین می‌شود.</p>}
    </section>
  );
};


const MyketUpdateCenter: React.FC<UpdateCenterProps> = ({requestNonce = 0}) => {
  const current = document.querySelector('meta[name="app-version"]')?.getAttribute('content') || '0.0.0';
  // Voice requests only bring the user here; updating stays on Myket's page
  // behind the button below. No self-download in the Myket build, ever.
  useEffect(() => {
    if (requestNonce === 0 || scrolledUpdateRequests.has(requestNonce)) return;
    scrolledUpdateRequests.add(requestNonce);
    document.getElementById('refigho-update-center')?.scrollIntoView({behavior: 'smooth', block: 'start'});
  }, [requestNonce]);
  return (
    <section id="refigho-update-center" className="rounded-2xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 space-y-3" dir="rtl">
      <div className="flex items-center gap-2">
        <Bell className="w-5 h-5 text-emerald-800 dark:text-amber-300"/>
        <div><b className="text-sm">به‌روزرسانی رفیقو</b><p className="text-[11px] text-slate-500">نسخه فعلی: {current}</p></div>
      </div>
      <p className="text-xs leading-6 text-slate-600 dark:text-slate-300">
        نسخه‌های جدید رفیقو از صفحه رسمی برنامه در مایکت منتشر می‌شوند. برای بررسی و نصب به‌روزرسانی، صفحه رفیقو در مایکت را باز کنید.
      </p>
      <a
        className="inline-flex items-center gap-2 rounded-xl bg-emerald-800 text-white px-4 py-2.5 text-sm font-bold"
        href={MYKET_APP_INTENT_URL}
        onClick={(event) => {
          // Fall back to the public web page if the Myket app/intent is unavailable.
          window.setTimeout(() => { window.location.href = MYKET_APP_URL; }, 700);
          void event;
        }}
      >
        <Download className="w-4 h-4"/> مشاهده در مایکت
      </a>
    </section>
  );
};

export const UpdateCenter: React.FC<UpdateCenterProps> = (props) => (IS_MYKET_BUILD ? <MyketUpdateCenter {...props} /> : <DirectUpdateCenter {...props} />);
