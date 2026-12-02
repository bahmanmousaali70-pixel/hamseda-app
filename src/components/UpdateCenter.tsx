import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {Bell, CheckCircle2, Download, RefreshCw, ShieldCheck, Square} from 'lucide-react';
import {
  cancelRefighoWebUpdate,
  clearWebServiceWorkersAndCaches,
  compareVersions,
  findLatestWebUpdateRelease,
  getApkUpdateStatusNative,
  getRefighoWebUpdateStatus,
  installOrCheckApkUpdateNative,
  installRefighoWebUpdate,
  isNativeUpdaterAvailable,
  normalizeAppVersion,
  resolveWebUpdateCandidate,
  type ApkUpdateStatus,
  type GitHubReleaseItem,
  type UpdateProgress,
  type WebUpdateMode,
} from '../services/nativeUpdater';

const REPO = 'bahmanmousaali70-pixel/hamseda-app';

function readMetaAppVersion(): string {
  if (typeof document === 'undefined') return '0.0.0';
  return normalizeAppVersion(document.querySelector('meta[name="app-version"]')?.getAttribute('content'));
}

export const UpdateCenter: React.FC = () => {
  const [release, setRelease] = useState<GitHubReleaseItem | null>(null);
  const [current, setCurrent] = useState<string>(() => readMetaAppVersion());
  const [busy, setBusy] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [installingMode, setInstallingMode] = useState<WebUpdateMode>('delta');
  const [progress, setProgress] = useState<UpdateProgress>({received: 0, total: 0, percent: -1});
  const [cancelled, setCancelled] = useState(false);
  const [error, setError] = useState('');
  const [installedVersion, setInstalledVersion] = useState('');
  const [checked, setChecked] = useState(false);
  const [apkStatus, setApkStatus] = useState<ApkUpdateStatus | null>(null);
  const [apkBusy, setApkBusy] = useState(false);
  const [apkHint, setApkHint] = useState('');
  const native = isNativeUpdaterAvailable();

  const check = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      const [status, nativeApkStatus, response] = await Promise.all([
        getRefighoWebUpdateStatus(),
        getApkUpdateStatusNative(),
        fetch('https://api.github.com/repos/' + REPO + '/releases?per_page=100', {
          headers: {Accept: 'application/vnd.github+json'},
          cache: 'no-store',
        }),
      ]);

      const metaVer = readMetaAppVersion();
      if (status?.hasWebOverride && status.installedVersion) {
        const nativeVer = normalizeAppVersion(status.installedVersion);
        if (metaVer !== '0.0.0' && compareVersions(nativeVer, metaVer) > 0) {
          // Bundle is staged on disk but WebView hadn't loaded it yet; clear SW/cache & display real loaded version.
          await clearWebServiceWorkersAndCaches();
          setCurrent(metaVer);
        } else if (nativeVer !== '0.0.0') {
          setCurrent(nativeVer);
        }
      } else if (metaVer !== '0.0.0') {
        setCurrent(metaVer);
      } else if (status?.binaryVersion) {
        setCurrent(normalizeAppVersion(status.binaryVersion));
      }
      setApkStatus(nativeApkStatus);

      if (!response.ok) throw new Error('دریافت اطلاعات نسخه جدید از سرور ممکن نشد.');
      const releases = (await response.json()) as GitHubReleaseItem[];
      const latest = findLatestWebUpdateRelease(releases);
      setRelease(latest);
      setChecked(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'خطا در بررسی به‌روزرسانی');
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void check();
  }, [check]);

  const resolved = useMemo(() => resolveWebUpdateCandidate(release, current), [release, current]);
  const deltaUpdate = resolved.delta;
  const manualFull = resolved.manualFull;
  const latestVersion = release ? release.tag_name.replace(/^dev-v/, '') : '';
  const apk = release?.assets?.find((asset) => asset.name.endsWith('.apk'));
  const isWebUpToDate = Boolean(release && compareVersions(latestVersion, current) <= 0);
  const installedApkVersion = normalizeAppVersion(apkStatus?.binaryVersion);
  const isApkOutdated = Boolean(native && apk && installedApkVersion !== '0.0.0' && release && compareVersions(latestVersion, installedApkVersion) > 0);

  const installCandidate = async (candidate: {
    asset: {browser_download_url: string};
    sha256: string;
    mode: WebUpdateMode;
    baseVersion?: string;
  }) => {
    if (!release) return;
    setInstalling(true);
    setInstallingMode(candidate.mode);
    setCancelled(false);
    setInstalledVersion('');
    setProgress({received: 0, total: 0, percent: -1});
    setError('');
    try {
      const targetVersion = release.tag_name.replace(/^dev-v/, '');
      await clearWebServiceWorkersAndCaches();
      await installRefighoWebUpdate(
        {
          url: candidate.asset.browser_download_url,
          sha256: candidate.sha256,
          version: targetVersion,
          mode: candidate.mode,
          baseVersion: candidate.baseVersion,
        },
        setProgress
      );
      await clearWebServiceWorkersAndCaches();
      setInstalledVersion(targetVersion);
      window.setTimeout(() => {
        try {
          window.location.replace(`${window.location.origin}/?v=${encodeURIComponent(targetVersion)}&t=${Date.now()}`);
        } catch {
          window.location.reload();
        }
      }, 950);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'نصب بسته به‌روزرسانی ناموفق بود.';
      if (!cancelled && !message.includes('متوقف شد')) setError(message);
    } finally {
      setInstalling(false);
    }
  };

  const formatBytes = (bytes: number) =>
    bytes < 1024 * 1024 ? (bytes / 1024).toFixed(0) + ' کیلوبایت' : (bytes / (1024 * 1024)).toFixed(2) + ' مگابایت';
  const stopDownload = async () => {
    setCancelled(true);
    try {
      await cancelRefighoWebUpdate();
    } catch {
      /* active install promise handles the result */
    }
  };

  return (
    <section className="rounded-2xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 space-y-3" dir="rtl">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Bell className="w-5 h-5 text-emerald-800 dark:text-amber-300" />
          <div>
            <b className="text-sm">مرکز به‌روزرسانی رفیقو</b>
            <p className="text-[11px] text-slate-500">
              نسخه وب فعال: {current}
              {apkStatus?.binaryVersion ? ` · نسخه اندروید نصب‌شده: ${installedApkVersion}` : native ? ' · نسخه اندروید نصب‌شده: در دسترس نیست' : ''}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void check()}
          disabled={busy || installing}
          className="inline-flex items-center gap-2 rounded-lg border border-emerald-300 dark:border-emerald-800 px-3 py-2 text-xs font-bold hover:bg-white/70 dark:hover:bg-black/20 disabled:opacity-60 cursor-pointer"
          aria-label="بررسی به‌روزرسانی"
        >
          <RefreshCw className={'w-4 h-4 ' + (busy ? 'animate-spin' : '')} />
          بررسی به‌روزرسانی
        </button>
      </div>

      {busy && <p className="text-xs text-slate-500">در حال بررسی نسخه جدید و بسته دلتا…</p>}

      {installedVersion && (
        <div className="rounded-xl border border-emerald-400/50 bg-emerald-600/15 px-3.5 py-2.5 text-xs font-bold text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>بسته وب نسخه {installedVersion} آماده شد؛ در حال پاک‌سازی کش و اجرای نسخه جدید…</span>
        </div>
      )}

      {!busy && deltaUpdate && release && (
        <div className="space-y-2">
          <p className="text-sm font-bold text-emerald-800 dark:text-emerald-200">
            نسخه دلتا {latestVersion} آماده نصب است ({formatBytes(deltaUpdate.asset.size)}).
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            دلتای افزایشی برای نسخه پایه <strong dir="ltr">{deltaUpdate.baseVersion}</strong> شناسایی شد؛ فقط فایل‌های تغییرکرده دانلود می‌شوند و بسته کامل به‌صورت خودکار دریافت نمی‌شود.
          </p>
          {native ? (
            <button
              type="button"
              onClick={() => void installCandidate(deltaUpdate)}
              disabled={installing}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-800 text-white px-4 py-2.5 text-sm font-bold disabled:opacity-60 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              {installing && installingMode === 'delta' ? 'در حال دریافت دلتا…' : 'دریافت و نصب دلتا'}
            </button>
          ) : (
            <a
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-800 text-white px-4 py-2.5 text-sm font-bold"
              href={release.html_url}
              target="_blank"
              rel="noreferrer"
            >
              <Download className="w-4 h-4" /> مشاهده نسخه {latestVersion}
            </a>
          )}
        </div>
      )}

      {!busy && checked && !deltaUpdate && (
        <div className="space-y-2">
          <p className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            {!release
              ? 'هنوز بسته به‌روزرسانی منتشر نشده است.'
              : isWebUpToDate
                ? `بخش وب رفیقو به‌روز است؛ نسخه وب فعال ${current} است.`
                : `نسخه وب ${latestVersion} منتشر شده است، اما برای نسخه وب فعال (${current}) بسته دلتای منطبق یافت نشد؛ بسته کامل وب خودکار دانلود نمی‌شود.`}
          </p>
          {native && release && !isWebUpToDate && manualFull && (
            <button
              type="button"
              onClick={() => void installCandidate(manualFull)}
              disabled={installing}
              className="inline-flex items-center gap-2 rounded-xl border border-emerald-700 text-emerald-800 dark:text-emerald-200 px-3.5 py-2 text-xs font-bold hover:bg-emerald-700/10 disabled:opacity-60 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              {installing && installingMode === 'full'
                ? 'در حال دریافت بسته کامل…'
                : `دریافت دستی بسته کامل وب (${formatBytes(manualFull.asset.size)})`}
            </button>
          )}
        </div>
      )}

      {installing && (
        <div className="space-y-2 rounded-xl bg-white/70 dark:bg-black/20 p-3">
          <div className="flex items-center justify-between text-xs">
            <b>{progress.percent >= 0 ? progress.percent + '٪' : 'در حال اتصال…'}</b>
            <span className="text-slate-500">
              {formatBytes(progress.received)}
              {progress.total > 0 ? ' از ' + formatBytes(progress.total) : ''}
            </span>
          </div>
          <div
            className="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.max(0, progress.percent)}
          >
            <div
              className="h-full rounded-full bg-emerald-600 transition-all"
              style={{width: Math.max(0, progress.percent) + '%'}}
            />
          </div>
          <button
            type="button"
            onClick={() => void stopDownload()}
            className="inline-flex items-center gap-2 rounded-lg border border-rose-300 px-3 py-2 text-xs font-bold text-rose-700 dark:text-rose-300 cursor-pointer"
          >
            <Square className="w-3.5 h-3.5" /> توقف دانلود
          </button>
        </div>
      )}

      {error && <p className="text-xs text-rose-600">{error}</p>}

      <div className="flex items-start gap-2 rounded-xl bg-white/60 dark:bg-black/10 p-3">
        <ShieldCheck className="w-4 h-4 mt-0.5 shrink-0 text-emerald-700" />
        <p className="text-[11px] text-slate-600 dark:text-slate-300">
          پیش از اعمال، بسته با SHA-256 اعتبارسنجی می‌شود و تنظیمات و اطلاعات شخصی شما حفظ می‌ماند. تغییرات رابط و منطق وب با بسته افزایشی دریافت می‌شوند؛ تغییرات کد بومی اندروید، مجوزها و سرویس‌ها همچنان به APK کامل نیاز دارند.
        </p>
      </div>
      {isApkOutdated && apkStatus && (
        <div className="rounded-xl border border-amber-300/70 dark:border-amber-800/70 bg-amber-50/80 dark:bg-amber-950/30 p-3 space-y-2">
          <div className="text-xs font-bold text-amber-950 dark:text-amber-200">
            {apkStatus.preparedReady
              ? `فایل نصب اصلی اندروید (نسخه ${apkStatus.preparedVersion}) آماده است`
              : `نسخه اندروید نصب‌شده شما ${installedApkVersion} است؛ بسته اندروید ${latestVersion} منتشر شده است`}
          </div>
          <p className="text-[11px] leading-5 text-slate-600 dark:text-slate-300">
            نسخه وب و نسخه اندروید مستقل هستند. نسخه وب می‌تواند با دلتا به‌روز شود؛ برای تغییرات بومی اندروید باید بسته APK این انتشار نصب شود.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={apkBusy}
              onClick={async () => {
                setApkBusy(true);
                setApkHint('');
                setError('');
                try {
                  const res = await installOrCheckApkUpdateNative();
                  if (res?.action === 'permission_required') {
                    setApkHint('لطفاً مجوز «نصب از منابع ناشناس» را برای رفیقو روشن کنید و دوباره همین دکمه را بزنید.');
                  } else if (res?.action === 'installer_opened') {
                    setApkHint(`صفحه نصب اندروید برای نسخه ${res.preparedVersion} باز شد.`);
                  } else {
                    setApkHint('در حال دانلود و آماده‌سازی فایل نصب اصلی APK... لطفاً چند لحظه منتظر بمانید.');
                    let attempts = 0;
                    const poll = async () => {
                      attempts += 1;
                      const st = await getApkUpdateStatusNative();
                      if (st) setApkStatus(st);
                      if (st?.preparedReady) {
                        setApkBusy(false);
                        setApkHint(`نسخه ${st.preparedVersion} آماده است؛ در حال بازکردن نصب‌کننده اندروید…`);
                        try {
                          const launch = await installOrCheckApkUpdateNative();
                          if (launch?.action === 'permission_required') {
                            setApkHint('برای نمایش پنجره نصب اندروید، مجوز «نصب برنامه‌های ناشناس» را فعال کن و دوباره دکمه نصب را بزن.');
                          } else if (launch?.action === 'installer_opened') {
                            setApkHint(`پنجره نصب اندروید برای نسخه ${launch.preparedVersion} باز شد.`);
                          } else {
                            setApkHint('فایل آماده است؛ برای بازکردن پنجره نصب، دوباره دکمه نصب را بزن.');
                          }
                        } catch (launchError) {
                          setError(launchError instanceof Error ? launchError.message : 'بازکردن نصب‌کننده اندروید ناموفق بود.');
                        }
                        return;
                      }
                      if (attempts < 180 && st?.workerActive) {
                        window.setTimeout(() => void poll(), 3000);
                      } else {
                        setApkBusy(false);
                        if (!st?.preparedReady) {
                          setApkHint('دانلود در پس‌زمینه ادامه دارد؛ به محض آماده‌شدن اعلان یا صفحه نصب نمایش داده می‌شود.');
                        }
                      }
                    };
                    window.setTimeout(() => void poll(), 2500);
                    return;
                  }
                } catch (e) {
                  setError(e instanceof Error ? e.message : 'خطا در شروع نصب اصلی APK');
                }
                setApkBusy(false);
              }}
              className="inline-flex items-center gap-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white px-4 py-2 text-xs font-bold cursor-pointer"
            >
              <Download className="w-4 h-4" />
              {apkBusy
                ? 'در حال آماده‌سازی نصب اصلی…'
                : apkStatus.preparedReady
                  ? `باز کردن نصب اصلی نسخه ${apkStatus.preparedVersion}`
                  : `دریافت و نصب اصلی APK (${latestVersion})`}
            </button>
            {apk && (
              <a
                className="text-[11px] underline text-slate-600 dark:text-slate-300"
                href={release?.html_url}
                target="_blank"
                rel="noreferrer"
              >
                دانلود مستقیم از صفحه انتشار
              </a>
            )}
          </div>
          {apkHint && <p className="text-[11px] font-medium text-amber-900 dark:text-amber-200">{apkHint}</p>}
        </div>
      )}
      {(!native || !apkStatus) && apk && (
        <p className="text-[10px] text-slate-500">
          برای تغییرات بومی اندروید، APK کامل همین نسخه در{' '}
          <a className="underline" href={release?.html_url} target="_blank" rel="noreferrer">
            صفحه انتشار
          </a>{' '}
          قرار می‌گیرد.
        </p>
      )}
    </section>
  );
};
