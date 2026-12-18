import React, {useEffect, useMemo, useRef, useState} from 'react';
import {Loader2, Sparkles, X} from 'lucide-react';
import {toPersianDigits} from '../data/persianLibrary';
import {assetUrl, toPersianError} from '../services/deviceId';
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

const SEGMENTS = [
  ['#0b3d2e', '#10b981'], ['#451a03', '#d97706'], ['#082f2e', '#14b8a6'],
  ['#3b0764', '#a855f7'], ['#052e16', '#22c55e'], ['#500724', '#ec4899'],
  ['#172554', '#3b82f6'], ['#431407', '#f97316'],
] as const;

function polar(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad)};
}
function segmentPath(cx: number, cy: number, r: number, start: number, end: number) {
  const s = polar(cx, cy, r, start);
  const e = polar(cx, cy, r, end);
  return `M ${cx} ${cy} L ${s.x} ${s.y} A ${r} ${r} 0 ${end - start > 180 ? 1 : 0} 1 ${e.x} ${e.y} Z`;
}

const CONFETTI = Array.from({length: 42}, (_, i) => ({
  left: (i * 37) % 100,
  delay: (i % 12) * 90,
  size: 5 + (i % 4) * 2,
  drift: ((i * 53) % 90) - 45,
  color: ['#fbbf24', '#f59e0b', '#34d399', '#fde68a', '#a78bfa'][i % 5],
  round: i % 3 === 0,
}));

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
    setPrize(null); setNewCoins(null); setError(null);
    return () => { if (timerRef.current) window.clearTimeout(timerRef.current); };
  }, [open]);

  if (!open) return null;

  const handleSpin = async () => {
    if (spinning || !status?.enabled || !status.canSpin || !prizes.length) return;
    setSpinning(true); setError(null); setPrize(null);
    try {
      const result = await onSpin();
      const index = Math.max(0, prizes.findIndex((p) => p.coins === result.prizeCoins));
      const centerAngle = index * segment + segment / 2;
      const targetMod = (360 - centerAngle) % 360;
      const currentMod = ((rotation % 360) + 360) % 360;
      const delta = (targetMod - currentMod + 360) % 360;
      const duration = reducedMotion ? 0 : 5600;
      setRotation(rotation + (reducedMotion ? delta : 360 * 7 + delta));
      timerRef.current = window.setTimeout(() => {
        setPrize(result.prizeCoins);
        setNewCoins(result.wallet.coins);
        setSpinning(false);
        onFinished(result);
      }, duration + 80);
    } catch (err) {
      setSpinning(false);
      setError(toPersianError(err, 'چرخاندن گردونه ناموفق بود.'));
    }
  };

  const canSpin = Boolean(status?.enabled && status.canSpin && prizes.length) && !spinning && prize === null;
  const bulbs = Array.from({length: 24}, (_, i) => polar(160, 160, 151, i * 15));

  return (
    <div className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center p-3 sm:p-6" dir="rtl" role="dialog" aria-modal="true" aria-label="گردونه شانس روزانه">
      <style>{`
        @keyframes refigho-confetti-fall { 0% { transform: translate3d(0,-8vh,0) rotate(0deg); opacity: 1; } 100% { transform: translate3d(var(--drift), 72vh, 0) rotate(720deg); opacity: 0; } }
        @keyframes refigho-bulb { 0%,100% { opacity: .35; } 50% { opacity: 1; } }
        @keyframes refigho-glow { 0%,100% { box-shadow: 0 0 45px rgba(245,158,11,.35), 0 25px 70px rgba(0,0,0,.7); } 50% { box-shadow: 0 0 85px rgba(245,158,11,.65), 0 25px 70px rgba(0,0,0,.7); } }
        @media (prefers-reduced-motion: reduce) { .refigho-confetti, .refigho-bulb, .refigho-glow { animation: none !important; } }
      `}</style>
      <button type="button" aria-label="بستن گردونه" disabled={spinning} onClick={onClose}
        className="absolute inset-0 bg-black/85 backdrop-blur-md cursor-pointer disabled:cursor-wait" />
      <div className="relative w-full max-w-md overflow-hidden rounded-[32px] border border-amber-400/50 bg-[radial-gradient(120%_90%_at_50%_0%,#123528_0%,#071a13_45%,#030b08_100%)] p-5 sm:p-6 space-y-4 max-h-[94dvh] overflow-y-auto shadow-[0_30px_90px_rgba(0,0,0,.8)]">
        {prize !== null && !reducedMotion && (
          <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
            {CONFETTI.map((c, i) => (
              <span key={i} className="refigho-confetti absolute top-0"
                style={{
                  left: `${c.left}%`, width: c.size, height: c.round ? c.size : c.size * 1.8,
                  background: c.color, borderRadius: c.round ? '50%' : 2,
                  ['--drift' as string]: `${c.drift}px`,
                  animation: `refigho-confetti-fall 2.8s ease-in ${c.delay}ms both`,
                }} />
            ))}
          </div>
        )}
        <div className="relative flex items-center justify-between gap-3">
          <div>
            <h3 className="text-lg sm:text-xl font-black text-amber-100 flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-amber-400" /> گردونه شانس روزانه
            </h3>
            <p className="text-xs text-emerald-100/70 mt-1">
              هر ۲۴ ساعت یک‌بار · موجودی: {toPersianDigits(newCoins ?? currentCoins)} سکه
            </p>
          </div>
          <button type="button" onClick={onClose} disabled={spinning} aria-label="بستن"
            className="min-w-[44px] min-h-[44px] rounded-full border border-amber-400/40 bg-white/5 flex items-center justify-center text-amber-100 disabled:opacity-40 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="relative mx-auto w-[min(82vw,348px)] aspect-square">
          <div className="absolute inset-4 rounded-full bg-amber-400/25 blur-3xl" aria-hidden="true" />
          {/* Jewel pointer */}
          <div className="absolute left-1/2 -translate-x-1/2 -top-2 z-30 flex flex-col items-center" aria-hidden="true">
            <div className="w-4 h-4 rotate-45 rounded-[4px] bg-gradient-to-br from-rose-300 via-rose-500 to-rose-700 border border-amber-200 shadow-[0_0_16px_rgba(244,63,94,.8)]" />
            <div className="-mt-1 w-0 h-0 border-l-[15px] border-r-[15px] border-t-[28px] border-l-transparent border-r-transparent border-t-amber-400 drop-shadow-[0_4px_6px_rgba(0,0,0,.6)]" />
          </div>
          {/* Multi-layer gold frame */}
          <div className={`refigho-glow relative h-full w-full rounded-full bg-[conic-gradient(from_210deg,#7c4a03,#fde68a,#b45309,#fff7cc,#92400e,#fbbf24,#7c4a03)] p-[13px] ${reducedMotion ? '' : 'animate-[refigho-glow_3s_ease-in-out_infinite]'}`}>
            <div className="h-full w-full rounded-full bg-gradient-to-b from-[#3a2703] via-[#120c02] to-[#3a2703] p-[5px] shadow-[inset_0_0_25px_rgba(0,0,0,.9)]">
              <svg viewBox="0 0 320 320" className="h-full w-full rounded-full"
                style={{
                  transform: `rotate(${rotation}deg)`,
                  transition: spinning && !reducedMotion ? 'transform 5.6s cubic-bezier(0.1, 0.82, 0.06, 1)' : 'none',
                }}
                role="img" aria-label="چرخ گردونه جوایز">
                <defs>
                  {SEGMENTS.map(([dark, light], i) => (
                    <radialGradient key={i} id={`wheel-seg-${i}`} cx="50%" cy="50%" r="65%">
                      <stop offset="0%" stopColor={light} />
                      <stop offset="55%" stopColor={dark} />
                      <stop offset="100%" stopColor="#020617" />
                    </radialGradient>
                  ))}
                  <radialGradient id="wheel-shine" cx="35%" cy="25%" r="75%">
                    <stop offset="0%" stopColor="rgba(255,255,255,.38)" />
                    <stop offset="45%" stopColor="rgba(255,255,255,.06)" />
                    <stop offset="100%" stopColor="rgba(0,0,0,.35)" />
                  </radialGradient>
                </defs>
                {prizes.map((p, i) => {
                  const start = i * segment;
                  const mid = start + segment / 2;
                  const label = polar(160, 160, 104, mid);
                  return (
                    <g key={`${p.coins}-${i}`}>
                      <path d={segmentPath(160, 160, 158, start, start + segment)}
                        fill={`url(#wheel-seg-${i % SEGMENTS.length})`} stroke="#fbbf24" strokeWidth="2.5" />
                      <text x={label.x} y={label.y} textAnchor="middle" dominantBaseline="middle"
                        transform={`rotate(${mid} ${label.x} ${label.y})`}
                        fill="#fffbeb" fontSize="25" fontWeight="900" stroke="rgba(0,0,0,.45)" strokeWidth="0.7"
                        style={{textShadow: '0 2px 8px rgba(0,0,0,.8)'}}>
                        {toPersianDigits(p.coins)}+
                      </text>
                    </g>
                  );
                })}
                <circle cx="160" cy="160" r="158" fill="url(#wheel-shine)" pointerEvents="none" />
                <circle cx="160" cy="160" r="142" fill="none" stroke="rgba(253,230,138,.55)" strokeWidth="1.5" strokeDasharray="3 7" />
                {bulbs.map((b, i) => (
                  <circle key={i} cx={b.x} cy={b.y} r="5" fill={i % 2 ? '#fde68a' : '#fff7cc'}
                    stroke="#92400e" strokeWidth="1.4"
                    className={reducedMotion ? '' : 'refigho-bulb'}
                    style={reducedMotion ? undefined : {animation: `refigho-bulb 1.1s ease-in-out ${(i % 2) * 0.55}s infinite`}} />
                ))}
              </svg>
            </div>
          </div>
          {/* Luxury hub with logo */}
          <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-20">
            <div className="rounded-full bg-[conic-gradient(from_200deg,#92400e,#fde68a,#b45309,#fff7cc,#92400e)] p-[5px] shadow-[0_10px_30px_rgba(0,0,0,.75),0_0_28px_rgba(251,191,36,.55)]">
              <img src={assetUrl('refigho-icon.png')} alt="لوگوی رفیقو"
                className="h-[74px] w-[74px] rounded-full object-cover border-2 border-amber-100/90" />
            </div>
          </div>
        </div>

        {loading && <div className="relative text-center text-xs text-emerald-100/70">در حال دریافت وضعیت گردونه...</div>}
        {error && <div className="relative rounded-xl border border-rose-400/50 bg-rose-950/60 px-3 py-2 text-xs text-rose-100 text-center">{error}</div>}
        {prize !== null && (
          <div className="relative rounded-2xl bg-gradient-to-l from-amber-500/25 via-yellow-400/15 to-amber-500/25 border border-amber-400/60 p-4 text-center space-y-1 shadow-[0_0_35px_rgba(245,158,11,.35)]" role="status">
            <div className="text-xl font-black text-amber-100">🎉 تبریک! {toPersianDigits(prize)} سکه برنده شدی</div>
            <div className="text-xs font-bold text-emerald-100/85">موجودی جدید: {toPersianDigits(newCoins ?? currentCoins)} سکه</div>
          </div>
        )}
        {status && !status.canSpin && prize === null && status.nextAvailableAt > 0 && (
          <div className="relative text-center text-xs text-emerald-100/70">
            نوبت بعدی: {new Date(status.nextAvailableAt).toLocaleString('fa-IR')}
          </div>
        )}

        <button type="button" disabled={!canSpin} onClick={() => void handleSpin()}
          className="relative w-full min-h-[56px] rounded-2xl bg-gradient-to-l from-amber-600 via-yellow-400 to-amber-600 text-amber-950 text-base font-black flex items-center justify-center gap-2 shadow-[0_12px_35px_rgba(245,158,11,.45)] border border-amber-200/70 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer">
          {spinning ? <Loader2 className="w-5 h-5 animate-spin" /> : <Sparkles className="w-5 h-5" />}
          {spinning ? 'گردونه در حال چرخش...' : prize !== null ? 'جایزه‌ات واریز شد' : status?.canSpin ? 'بچرخون!' : 'گردونه تا نوبت بعدی قفل است'}
        </button>
      </div>
    </div>
  );
};
