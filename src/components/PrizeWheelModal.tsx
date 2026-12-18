import React, {useEffect, useMemo, useRef, useState} from 'react';
import {Coins, Loader2, Sparkles, X} from 'lucide-react';
import {toPersianDigits} from '../data/persianLibrary';
import {toPersianError} from '../services/deviceId';
import type {WalletSnapshot} from '../services/sponsorAdsService';

export interface PrizeWheelStatus {
  enabled: boolean;
  prizes: Array<{coins: number; probability: number}>;
  nextAvailableAt: number;
  canSpin: boolean;
}

interface PrizeWheelModalProps {
  open: boolean;
  status: PrizeWheelStatus | null;
  loading: boolean;
  currentCoins: number;
  onClose: () => void;
  onSpin: () => Promise<{prizeCoins: number; wallet: WalletSnapshot}>;
  onFinished: (result: {prizeCoins: number; wallet: WalletSnapshot}) => void;
}

const SEGMENT_COLORS = [
  '#059669', '#d97706', '#0f766e', '#b45309',
  '#047857', '#f59e0b', '#115e59', '#92400e',
];

function polar(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad)};
}

function segmentPath(cx: number, cy: number, r: number, start: number, end: number) {
  const s = polar(cx, cy, r, start);
  const e = polar(cx, cy, r, end);
  const large = end - start > 180 ? 1 : 0;
  return `M ${cx} ${cy} L ${s.x} ${s.y} A ${r} ${r} 0 ${large} 1 ${e.x} ${e.y} Z`;
}

export const PrizeWheelModal: React.FC<PrizeWheelModalProps> = ({
  open, status, loading, currentCoins, onClose, onSpin, onFinished,
}) => {
  const [rotation, setRotation] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [prize, setPrize] = useState<number | null>(null);
  const [newCoins, setNewCoins] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);
  const prizes = useMemo(() => status?.prizes ?? [], [status]);
  const segment = prizes.length ? 360 / prizes.length : 360;
  const reducedMotion = typeof window !== 'undefined'
    && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  useEffect(() => {
    if (!open) return;
    setPrize(null);
    setNewCoins(null);
    setError(null);
    return () => { if (timerRef.current) window.clearTimeout(timerRef.current); };
  }, [open]);

  if (!open) return null;

  const handleSpin = async () => {
    if (spinning || !status?.enabled || !status.canSpin || !prizes.length) return;
    setSpinning(true);
    setError(null);
    setPrize(null);
    try {
      const result = await onSpin();
      const index = Math.max(0, prizes.findIndex((p) => p.coins === result.prizeCoins));
      const centerAngle = index * segment + segment / 2;
      const targetMod = (360 - centerAngle) % 360;
      const currentMod = ((rotation % 360) + 360) % 360;
      const delta = (targetMod - currentMod + 360) % 360;
      const duration = reducedMotion ? 0 : 5200;
      setRotation(rotation + (reducedMotion ? delta : 360 * 6 + delta));
      timerRef.current = window.setTimeout(() => {
        setPrize(result.prizeCoins);
        setNewCoins(result.wallet.coins);
        setSpinning(false);
        onFinished(result);
      }, duration + 60);
    } catch (err) {
      setSpinning(false);
      setError(toPersianError(err, 'چرخاندن گردونه ناموفق بود.'));
    }
  };

  const canSpin = Boolean(status?.enabled && status.canSpin && prizes.length) && !spinning && prize === null;

  return (
    <div className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center p-3 sm:p-6" dir="rtl" role="dialog" aria-modal="true" aria-label="گردونه شانس روزانه">
      <button type="button" aria-label="بستن گردونه" disabled={spinning} onClick={onClose}
        className="absolute inset-0 bg-slate-950/70 backdrop-blur-sm cursor-pointer disabled:cursor-wait" />
      <div className="relative w-full max-w-md rounded-[28px] border border-amber-400/40 bg-[var(--luxury-surface)] shadow-2xl p-5 sm:p-6 space-y-4 max-h-[94dvh] overflow-y-auto">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-base sm:text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-amber-500" /> گردونه شانس روزانه
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              هر ۲۴ ساعت یک‌بار · موجودی فعلی: {toPersianDigits(newCoins ?? currentCoins)} سکه
            </p>
          </div>
          <button type="button" onClick={onClose} disabled={spinning} aria-label="بستن"
            className="min-w-[44px] min-h-[44px] rounded-xl border border-[var(--luxury-border)] flex items-center justify-center text-slate-600 dark:text-slate-300 disabled:opacity-40 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="relative mx-auto w-[min(78vw,330px)] aspect-square">
          {/* Pointer */}
          <div className="absolute left-1/2 -translate-x-1/2 -top-1 z-20 drop-shadow-lg" aria-hidden="true">
            <div className="w-0 h-0 border-l-[14px] border-r-[14px] border-t-[24px] border-l-transparent border-r-transparent border-t-amber-400" />
          </div>
          <div className="absolute inset-0 rounded-full bg-gradient-to-b from-amber-300 via-yellow-600 to-amber-800 p-[10px] shadow-[0_18px_45px_rgba(0,0,0,0.35)]">
            <svg viewBox="0 0 320 320" className="w-full h-full rounded-full"
              style={{
                transform: `rotate(${rotation}deg)`,
                transition: spinning && !reducedMotion ? 'transform 5.2s cubic-bezier(0.12, 0.8, 0.08, 1)' : 'none',
              }}
              role="img" aria-label="چرخ گردونه جوایز">
              {prizes.map((p, i) => {
                const start = i * segment;
                const mid = start + segment / 2;
                const label = polar(160, 160, 112, mid);
                const prob = polar(160, 160, 82, mid);
                return (
                  <g key={`${p.coins}-${i}`}>
                    <path d={segmentPath(160, 160, 158, start, start + segment)}
                      fill={SEGMENT_COLORS[i % SEGMENT_COLORS.length]} stroke="#fff7ed" strokeWidth="2.5" />
                    <text x={label.x} y={label.y} textAnchor="middle" dominantBaseline="middle"
                      transform={`rotate(${mid} ${label.x} ${label.y})`}
                      fill="#ffffff" fontSize="19" fontWeight="900"
                      style={{textShadow: '0 1px 3px rgba(0,0,0,.45)'}}>
                      {toPersianDigits(p.coins)}+
                    </text>
                    <text x={prob.x} y={prob.y} textAnchor="middle" dominantBaseline="middle"
                      transform={`rotate(${mid} ${prob.x} ${prob.y})`}
                      fill="rgba(255,255,255,.85)" fontSize="11" fontWeight="700">
                      {toPersianDigits(p.probability)}٪
                    </text>
                  </g>
                );
              })}
              {prizes.map((_, i) => {
                const dot = polar(160, 160, 148, i * segment);
                return <circle key={`dot-${i}`} cx={dot.x} cy={dot.y} r="4.5" fill="#fef3c7" stroke="#b45309" strokeWidth="1.5" />;
              })}
            </svg>
          </div>
          <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-20 w-20 h-20 rounded-full bg-gradient-to-b from-amber-200 to-amber-500 border-4 border-white/80 shadow-xl flex flex-col items-center justify-center text-amber-950">
            <Coins className="w-6 h-6" />
            <span className="text-[10px] font-black">رفیقو</span>
          </div>
        </div>

        {loading && <div className="text-center text-xs text-slate-500">در حال دریافت وضعیت گردونه...</div>}
        {error && <div className="rounded-xl border border-rose-300 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-800 dark:text-rose-200 text-center">{error}</div>}
        {prize !== null && (
          <div className="rounded-2xl bg-amber-500/15 border border-amber-500/40 p-4 text-center space-y-1" role="status">
            <div className="text-lg font-black text-amber-800 dark:text-amber-200">🎉 تبریک! {toPersianDigits(prize)} سکه برنده شدی</div>
            <div className="text-xs font-bold text-slate-600 dark:text-slate-300">موجودی جدید: {toPersianDigits(newCoins ?? currentCoins)} سکه</div>
          </div>
        )}
        {status && !status.canSpin && prize === null && status.nextAvailableAt > 0 && (
          <div className="text-center text-[11px] text-slate-500 dark:text-slate-400">
            نوبت بعدی: {new Date(status.nextAvailableAt).toLocaleString('fa-IR')}
          </div>
        )}

        <button type="button" disabled={!canSpin} onClick={() => void handleSpin()}
          className="w-full min-h-[52px] rounded-2xl bg-gradient-to-l from-amber-500 to-yellow-600 text-slate-950 text-sm font-black flex items-center justify-center gap-2 shadow-lg disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer">
          {spinning ? <Loader2 className="w-5 h-5 animate-spin" /> : <Sparkles className="w-5 h-5" />}
          {spinning ? 'گردونه در حال چرخش...' : prize !== null ? 'جایزه‌ات واریز شد' : status?.canSpin ? 'بچرخون!' : 'گردونه تا نوبت بعدی قفل است'}
        </button>
      </div>
    </div>
  );
};
