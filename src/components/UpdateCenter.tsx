import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {Bell, CheckCircle2, Download, RefreshCw, ShieldCheck, Square} from 'lucide-react';
import {cancelRefighoWebUpdate, installRefighoWebUpdate, isNativeUpdaterAvailable, type UpdateProgress, type WebUpdateMode} from '../services/nativeUpdater';

type ReleaseAsset = {name: string; browser_download_url: string; size: number};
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

export const UpdateCenter: React.FC = () => {
  const [release, setRelease] = useState<Release | null>(null);
  const [busy, setBusy] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [progress, setProgress] = useState<UpdateProgress>({received: 0, total: 0, percent: -1});
  const [cancelled, setCancelled] = useState(false);
  const [error, setError] = useState('');
  const [checked, setChecked] = useState(false);
  const current = document.querySelector('meta[name="app-version"]')?.getAttribute('content') || '0.0.0';
  const native = isNativeUpdaterAvailable();

  const check = useCallback(async () => {
    setBusy(true); setError('');
    try {
      const response = await fetch('https://api.github.com/repos/' + REPO + '/releases?per_page=20', {
        headers: {Accept: 'application/vnd.github+json'},
        cache: 'no-store',
      });
      if (!response.ok) throw new Error('دریافت اطلاعات نسخه جدید از سرور ممکن نشد.');
      const releases = await response.json() as Release[];
      const latest = releases.find(item =>
        item.prerelease && item.tag_name.startsWith('dev-v') &&
        item.assets?.some(asset => asset.name === 'refigho-web-full.zip') &&
        item.assets?.some(asset => asset.name === 'refigho-web-delta.zip')
      );
      setRelease(latest || null);
      setChecked(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'خطا در بررسی به‌روزرسانی');
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => { void check(); }, [check]);

  const update = useMemo(() => {
    if (!release || compareVersions(release.tag_name.replace(/^dev-v/, ''), current) <= 0) return null;
    const body = release.body || '';
    const baseVersion = bodyValue(body, 'Web delta base');
    const deltaSha = bodyValue(body, 'Web delta SHA-256');
    const compatibleBase = current.replace(/\\D/g, '');
    const compatibleDelta = release.assets?.find(asset => asset.name === 'refigho-web-delta-' + current + '.zip');
    const compatibleSha = bodyValue(body, 'Web delta ' + compatibleBase + ' SHA-256');
    const delta = baseVersion === current
      ? release.assets?.find(asset => asset.name === 'refigho-web-delta.zip')
      : compatibleDelta;
    const sha256 = baseVersion === current ? deltaSha : compatibleSha;
    if (delta && /^[a-f0-9]{64}$/i.test(sha256)) {
      return {asset: delta, sha256, mode: 'delta' as WebUpdateMode, baseVersion: current};
    }
    return null;
  }, [release, current]);

  const install = async () => {
    if (!update || !release) return;
    setInstalling(true); setCancelled(false); setProgress({received: 0, total: 0, percent: -1}); setError('');
    try {
      await installRefighoWebUpdate({
        url: update.asset.browser_download_url,
        sha256: update.sha256,
        version: release.tag_name.replace(/^dev-v/, ''),
        mode: update.mode,
        baseVersion: update.baseVersion,
      }, setProgress);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'نصب بسته به‌روزرسانی ناموفق بود.';
      if (!cancelled && !message.includes('متوقف شد')) setError(message);
    } finally {
      setInstalling(false);
    }
  };

  const apk = release?.assets?.find(asset => asset.name.endsWith('.apk'));
  const formatBytes = (bytes: number) => bytes < 1024 * 1024 ? (bytes / 1024).toFixed(0) + ' کیلوبایت' : (bytes / (1024 * 1024)).toFixed(2) + ' مگابایت';
  const stopDownload = async () => { setCancelled(true); try { await cancelRefighoWebUpdate(); } catch { /* active install promise handles the result */ } };
  return (
    <section className="rounded-2xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 space-y-3" dir="rtl">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Bell className="w-5 h-5 text-emerald-800 dark:text-amber-300"/>
          <div><b className="text-sm">مرکز به‌روزرسانی رفیقو</b><p className="text-[11px] text-slate-500">نسخه فعلی: {current}</p></div>
        </div>
        <button onClick={() => void check()} disabled={busy || installing} className="inline-flex items-center gap-2 rounded-lg border border-emerald-300 dark:border-emerald-800 px-3 py-2 text-xs font-bold hover:bg-white/70 dark:hover:bg-black/20 disabled:opacity-60" aria-label="بررسی به‌روزرسانی">
          <RefreshCw className={'w-4 h-4 ' + (busy ? 'animate-spin' : '')}/>
          بررسی به‌روزرسانی
        </button>
      </div>
      {busy && <p className="text-xs text-slate-500">در حال بررسی نسخه جدید…</p>}
      {!busy && update && (
        <div className="space-y-2">
          <p className="text-sm font-bold text-emerald-800 dark:text-emerald-200">بسته به‌روزرسانی {release?.tag_name.replace('dev-v', '')} آماده است.</p>
          <p className="text-xs text-slate-600 dark:text-slate-300">فقط فایل دلتا دریافت می‌شود؛ اگر نسخه پایه سازگار نباشد، بسته کامل به‌صورت خودکار دانلود نخواهد شد.</p>
          {native ? (
            <button onClick={() => void install()} disabled={installing} className="inline-flex items-center gap-2 rounded-xl bg-emerald-800 text-white px-4 py-2.5 text-sm font-bold disabled:opacity-60">
              <Download className="w-4 h-4"/>{installing ? 'در حال دریافت دلتا…' : 'دریافت و نصب دلتا'}
            </button>
          ) : (
            <a className="inline-flex items-center gap-2 rounded-xl bg-emerald-800 text-white px-4 py-2.5 text-sm font-bold" href={release?.html_url} target="_blank" rel="noreferrer">
              <Download className="w-4 h-4"/> مشاهده نسخه
            </a>
          )}
          {installing && (
            <div className="space-y-2 rounded-xl bg-white/70 dark:bg-black/20 p-3">
              <div className="flex items-center justify-between text-xs">
                <b>{progress.percent >= 0 ? progress.percent + '٪' : 'در حال اتصال…'}</b>
                <span className="text-slate-500">{formatBytes(progress.received)}{progress.total > 0 ? ' از ' + formatBytes(progress.total) : ''}</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.max(0, progress.percent)}>
                <div className="h-full rounded-full bg-emerald-600 transition-all" style={{width: Math.max(0, progress.percent) + '%'}}/>
              </div>
              <button onClick={() => void stopDownload()} className="inline-flex items-center gap-2 rounded-lg border border-rose-300 px-3 py-2 text-xs font-bold text-rose-700 dark:text-rose-300">
                <Square className="w-3.5 h-3.5"/> توقف دانلود
              </button>
            </div>
          )}
        </div>
      )}
      {!busy && checked && !update && (
        <p className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-700"/> {release ? 'برای نسخه فعلی، دلتا با نسخه پایه سازگار پیدا نشد؛ بسته کامل خودکار دانلود نمی‌شود.' : 'هنوز بسته به‌روزرسانی منتشر نشده است.'}</p>
      )}
      {error && <p className="text-xs text-rose-600">{error}</p>}
      <div className="flex items-start gap-2 rounded-xl bg-white/60 dark:bg-black/10 p-3">
        <ShieldCheck className="w-4 h-4 mt-0.5 shrink-0 text-emerald-700"/>
        <p className="text-[11px] text-slate-600 dark:text-slate-300">پیش از اعمال، بسته با SHA-256 اعتبارسنجی می‌شود و تنظیمات و اطلاعات شخصی شما حفظ می‌ماند. تغییرات رابط و منطق وب با بسته افزایشی دریافت می‌شوند؛ تغییرات کد بومی اندروید، مجوزها و سرویس‌ها همچنان به APK کامل نیاز دارند.</p>
      </div>
      {apk && <p className="text-[10px] text-slate-500">برای تغییرات بومی اندروید، APK کامل همین نسخه در <a className="underline" href={release?.html_url} target="_blank" rel="noreferrer">صفحه انتشار</a> قرار می‌گیرد.</p>}
    </section>
  );
};
