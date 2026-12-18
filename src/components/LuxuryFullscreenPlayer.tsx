import React from 'react';
import {
  Bluetooth,
  ChevronDown,
  Disc3,
  Loader2,
  Pause,
  Play,
  Radio,
  SkipBack,
  SkipForward,
  Square,
} from 'lucide-react';
import type {MusicTrack} from '../types/app';

interface LuxuryFullscreenPlayerProps {
  item: MusicTrack;
  mode: 'radio' | 'tracks';
  isPlaying: boolean;
  isLoading: boolean;
  timeSec: number;
  durationSec: number;
  sourceLabel: string;
  onClose: () => void;
  onToggle: () => void;
  onPrev: () => void;
  onNext: () => void;
  onStop: () => void;
  onSeek: (seconds: number) => void;
  onBluetooth: () => void;
}

function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '۰۰:۰۰';
  const total = Math.floor(seconds);
  const fa = (n: number) => String(n).padStart(2, '0').replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
  return `${fa(Math.floor(total / 60))}:${fa(total % 60)}`;
}

/**
 * Fullscreen luxury player, rebuilt from scratch for radio + music.
 * Harmonised with the main theme through the --rf-* variables, so it
 * follows whichever of the five themes is active.
 */
export const LuxuryFullscreenPlayer: React.FC<LuxuryFullscreenPlayerProps> = ({
  item,
  mode,
  isPlaying,
  isLoading,
  timeSec,
  durationSec,
  sourceLabel,
  onClose,
  onToggle,
  onPrev,
  onNext,
  onStop,
  onSeek,
  onBluetooth,
}) => {
  const [artFailed, setArtFailed] = React.useState(false);
  React.useEffect(() => setArtFailed(false), [item.id]);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [onClose]);

  const total = Math.max(1, Math.floor(durationSec || item.durationSec || 180));
  const progress = durationSec > 0 ? Math.min(100, (timeSec / durationSec) * 100) : 0;

  return (
    <section
      className={`rf-full-player ${isPlaying ? 'is-playing' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'radio' ? 'پخش‌کننده تمام‌صفحه رادیو' : 'پخش‌کننده تمام‌صفحه موسیقی'}
      dir="rtl"
    >
      <div className="rf-full-sun" aria-hidden="true" /><div className="rf-full-arch" aria-hidden="true" /><div className="relative mx-auto flex min-h-full w-full max-w-xl flex-col items-center px-6 pb-10 pt-5">
        <div className="flex w-full items-center justify-between">
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن پخش‌کننده تمام‌صفحه"
            className="rf-btn-lux h-12 w-12"
          >
            <ChevronDown className="h-6 w-6" />
          </button>
          <span className="rf-live-badge">
            <span className="dot" aria-hidden="true" />
            {isLoading
              ? 'در حال اتصال…'
              : mode === 'radio'
                ? isPlaying
                  ? 'پخش زنده رادیو'
                  : 'رادیو متوقف است'
                : isPlaying
                  ? 'اکنون در حال پخش'
                  : 'متوقف موقت'}
          </span>
          <span className="w-12" aria-hidden="true" />
        </div>

        <div className="rf-full-cover rf-full-cover-v9 mt-8">
          {item.artworkUrl && !artFailed ? (
            <img
              src={item.artworkUrl}
              alt={item.title}
              referrerPolicy="no-referrer"
              onError={() => setArtFailed(true)}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-[radial-gradient(circle_at_35%_25%,rgba(255,255,255,0.16),transparent_46%)]">
              {mode === 'radio' ? (
                <Radio className={`h-28 w-28 rf-player-accent ${isPlaying ? 'animate-pulse' : ''}`} />
              ) : (
                <Disc3 className={`h-32 w-32 rf-player-accent ${isPlaying ? 'rf-cover-spin' : ''}`} />
              )}
            </div>
          )}
          <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/70 to-transparent" />
          <span className="absolute bottom-3 left-3 right-3 truncate text-center text-[10px] font-black tracking-[0.28em] text-white/90">
            {mode === 'radio' ? 'REFIGHO • LIVE RADIO' : 'REFIGHO • MUSIC'}
          </span>
        </div>

        <div className="mt-8 w-full text-center">
          <h2 className="text-2xl font-black leading-snug sm:text-3xl">{item.title}</h2>
          <p className="mt-2 truncate text-sm rf-player-muted">
            {item.artist || (mode === 'radio' ? 'ایستگاه رادیویی' : 'کتابخانه موسیقی رفیقو')}
            <span className="px-2 rf-player-accent">•</span>
            {sourceLabel}
          </p>
        </div>

        <div
          className={`rf-eq-xl mt-7 w-full ${isPlaying ? 'is-playing' : ''}`}
          role="img"
          aria-label={isPlaying ? 'موج زنده پخش' : 'موج پخش متوقف است'}
        >
          {Array.from({length: 48}, (_, n) => (
            <i key={n} aria-hidden="true" style={{height: `${34 + ((n * 37) % 62)}%`}} />
          ))}
        </div>

        {mode === 'tracks' ? (
          <div className="mt-5 w-full space-y-2">
            <input
              type="range"
              min={0}
              max={total}
              value={Math.floor(timeSec)}
              onChange={(e) => onSeek(Number(e.target.value))}
              aria-label="نوار زمان پخش"
              className="w-full cursor-pointer"
              style={{['--rf-progress' as string]: `${progress}%`}}
            />
            <div className="flex justify-between text-xs font-bold rf-player-muted">
              <span>{formatClock(timeSec)}</span>
              <span>{formatClock(durationSec || item.durationSec || 0)}</span>
            </div>
          </div>
        ) : (
          <p className="mt-5 text-xs font-bold rf-player-muted">
            {isPlaying ? 'شنونده پخش زنده هستید' : 'برای ادامه پخش، دکمه پخش را بزنید'}
          </p>
        )}

        <div className="mt-8 flex w-full items-center justify-center gap-5">
          <button
            type="button"
            onClick={onPrev}
            aria-label={mode === 'radio' ? 'ایستگاه قبلی' : 'آهنگ قبلی'}
            className="rf-btn-lux h-16 w-16"
          >
            <SkipBack className="h-7 w-7" />
          </button>
          <button
            type="button"
            onClick={onToggle}
            aria-label={isPlaying ? 'توقف موقت' : 'ادامه پخش'}
            className={`rf-btn-play h-24 w-24 ${isPlaying ? 'is-playing' : ''}`}
          >
            {isLoading ? (
              <Loader2 className="h-9 w-9 animate-spin" />
            ) : isPlaying ? (
              <Pause className="h-10 w-10" />
            ) : (
              <Play className="h-10 w-10 translate-x-0.5" />
            )}
          </button>
          <button
            type="button"
            onClick={onNext}
            aria-label={mode === 'radio' ? 'ایستگاه بعدی' : 'آهنگ بعدی'}
            className="rf-btn-lux h-16 w-16"
          >
            <SkipForward className="h-7 w-7" />
          </button>
        </div>

        <div className="mt-9 flex w-full items-center justify-between border-t border-white/10 pt-5">
          <button
            type="button"
            onClick={onBluetooth}
            aria-label="اتصال بلوتوث"
            className="rf-btn-lux min-h-12 px-5 text-xs font-bold"
          >
            <Bluetooth className="h-4 w-4" />
            بلوتوث
          </button>
          <button
            type="button"
            onClick={onStop}
            aria-label="توقف کامل پخش"
            className="rf-btn-lux min-h-12 px-5 text-xs font-bold !border-rose-300/30 !text-rose-100"
          >
            <Square className="h-4 w-4" />
            توقف پخش
          </button>
        </div>
      </div>
    </section>
  );
};
