import React from 'react';
import {
  Disc3,
  GripHorizontal,
  Loader2,
  Pause,
  Play,
  Radio,
  SkipBack,
  SkipForward,
  Square,
  X,
} from 'lucide-react';
import type {PersistentMediaPlayer} from '../hooks/useMediaPlayer';

interface PersistentMiniPlayerProps {
  player: PersistentMediaPlayer;
  visible: boolean;
  onOpenMediaTab: () => void;
}

const formatTime = (seconds: number) => {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return mins + ':' + String(secs).padStart(2, '0');
};

export const PersistentMiniPlayer: React.FC<PersistentMiniPlayerProps> = ({
  player,
  visible,
  onOpenMediaTab,
}) => {
  const [collapsed, setCollapsed] = React.useState(false);
  const [dismissed, setDismissed] = React.useState(false);
  const [position, setPosition] = React.useState<{left: number; top: number} | null>(null);
  const dragRef = React.useRef<{pointerId: number; offsetX: number; offsetY: number} | null>(null);
  const wasDraggedRef = React.useRef(false);
  const isRadio = player.activePlayerMode === 'radio';
  const activeItem = isRadio ? player.activeRadioStation : player.activeMusicTrack;
  const isPlaying = isRadio ? player.isRadioPlaying : player.isMusicPlaying;
  const isLoading = isRadio ? player.isRadioLoading : player.isMusicLoading;
  const currentIndex = isRadio ? player.currentRadioIndex : player.currentMusicIndex;

  React.useEffect(() => { setDismissed(false); }, [activeItem?.id]);
  React.useEffect(() => { if (isPlaying) setDismissed(false); }, [isPlaying]);

  const beginDrag = (event: React.PointerEvent<HTMLElement>) => {
    const panel = event.currentTarget.parentElement;
    if (!panel) return;
    const rect = panel.getBoundingClientRect();
    dragRef.current = {pointerId: event.pointerId, offsetX: event.clientX - rect.left, offsetY: event.clientY - rect.top};
    wasDraggedRef.current = false;
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  };
  const moveDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    wasDraggedRef.current = true;
    const panel = event.currentTarget.parentElement;
    const rect = panel?.getBoundingClientRect();
    const width = rect?.width ?? 220;
    const height = rect?.height ?? 90;
    setPosition({
      left: Math.max(8, Math.min(window.innerWidth - width - 8, event.clientX - drag.offsetX)),
      top: Math.max(8, Math.min(window.innerHeight - height - 8, event.clientY - drag.offsetY)),
    });
  };
  const endDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId === event.pointerId) dragRef.current = null;
  };
  const floatingStyle: React.CSSProperties = position
    ? {left: position.left, top: position.top, bottom: 'auto', right: 'auto'}
    : {left: 12, right: 12, bottom: 'calc(92px + env(safe-area-inset-bottom, 0px))'};

  if (!visible || dismissed) return null;
  if (!activeItem || (!isPlaying && !isLoading && currentIndex < 0)) return null;

  if (collapsed) {
    return (
      <button
        type="button"
        onClick={() => {
          if (wasDraggedRef.current) { wasDraggedRef.current = false; return; }
          setCollapsed(false);
          if (currentIndex >= 0 && !isPlaying) player.togglePlayItem(currentIndex, isRadio ? 'radio' : 'tracks');
        }}
        style={floatingStyle}
        className={`rf-mini-player fixed z-[60] flex items-center gap-2 rounded-full px-4 py-3 backdrop-blur-2xl ${isPlaying ? 'is-playing' : ''}`}
        aria-label="ادامه پخش و باز کردن پلیر شناور"
        dir="rtl"
      >
        <span className="touch-none cursor-move rounded-full p-1 rf-player-muted" onPointerDown={beginDrag} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag} onClick={(e) => e.stopPropagation()}><GripHorizontal className="h-4 w-4"/></span>
        {isRadio ? <Radio className="h-4 w-4 rf-player-accent" /> : <Disc3 className={`h-4 w-4 rf-player-accent ${isPlaying ? 'rf-cover-spin' : ''}`} />}
        <span className="max-w-[150px] truncate text-xs font-bold">{activeItem.title}</span>
        {isPlaying && (
          <span className="rf-eq rf-eq-mini is-playing" aria-label="در حال پخش">
            {Array.from({length: 5}, (_, i) => <i key={i} aria-hidden="true" />)}
          </span>
        )}
        {!isPlaying && <Play className="h-3.5 w-3.5 rf-player-accent"/>}
      </button>
    );
  }

  const progress = !isRadio && player.musicDurationSec > 0
    ? Math.min(100, Math.max(0, (player.musicTimeSec / player.musicDurationSec) * 100))
    : 0;

  const stopPlayback = () => {
    if (isRadio) player.pauseRadioOnly();
    else player.pauseMusicOnly();
    setCollapsed(true);
  };

  const togglePlayback = () => {
    if (currentIndex < 0) return;
    player.togglePlayItem(currentIndex, isRadio ? 'radio' : 'tracks');
  };

  const previous = () => {
    if (isRadio) player.handlePrevRadio();
    else player.handlePrevMusic();
  };

  const next = () => {
    if (isRadio) player.handleNextRadio();
    else player.handleNextMusic();
  };

  return (
    <section
      style={floatingStyle}
      className={`rf-mini-player rf-mini-v9 rf-player-in fixed mx-auto w-[calc(100vw-24px)] max-w-[520px] z-[70] overflow-hidden rounded-[28px] backdrop-blur-2xl ${isPlaying ? 'is-playing' : ''}`}
      role="region"
      aria-label="پخش‌کننده پیوسته رفیقو"
      dir="rtl"
    >
      <div className="relative z-10 flex h-5 items-center justify-center touch-none cursor-move bg-white/[0.03] rf-player-muted" onPointerDown={beginDrag} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag}>
        <GripHorizontal className="h-4 w-8"/>
      </div>

      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="بستن کامل پلیر شناور"
        title="بستن کامل پلیر"
        className="absolute left-2 top-2 z-10 flex h-11 w-11 items-center justify-center rounded-full border border-white/10 bg-black/25 text-white/65 transition hover:border-rose-200/30 hover:bg-rose-400/15 hover:text-rose-100"
      >
        <X className="h-3.5 w-3.5" />
      </button>
      <div className="relative flex items-center gap-3 px-3.5 pt-3.5 pb-2.5">
        <button
          type="button"
          onClick={onOpenMediaTab}
          className="group flex min-w-0 flex-1 items-center gap-3 text-right"
          aria-label="باز کردن صفحه پخش"
        >
          <div className={`rf-cover-wrap shrink-0 ${isPlaying ? 'is-playing' : ''}`}>
            <div className="rf-cover-halo" aria-hidden="true" />
            <div className={`rf-cover-frame ${isPlaying ? 'is-playing' : ''}`} style={{borderRadius: 20, padding: 2}}>
          <div className="rf-cover-inner h-[68px] w-[68px] bg-black/30" style={{borderRadius: 18}}>
            {activeItem.artworkUrl ? (
              <img src={activeItem.artworkUrl} alt="" className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center">
                {isRadio
                  ? <Radio className={'h-7 w-7 rf-player-accent ' + (isPlaying ? 'animate-pulse' : '')} />
                  : <Disc3 className={'h-7 w-7 rf-player-accent ' + (isPlaying ? 'rf-cover-spin' : '')} />}
              </div>
            )}
            {isPlaying && <span className="absolute bottom-1.5 right-1.5 z-10 h-2.5 w-2.5 rounded-full border-2 border-black/60 bg-emerald-300 shadow-[0_0_10px_rgba(110,231,183,0.9)]" />}
          </div>
            </div>
          </div>

          <div className="min-w-0 flex-1">
            <div className="mb-1 flex items-center gap-1.5">
              <span className="rf-player-pill rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide">
                {isRadio ? <><span className="rf-live-dot ml-1 inline-block h-2 w-2 rounded-full bg-red-400" />زنده</> : 'پخش‌کننده رفیقو'}
              </span>
              {isLoading ? (
                <Loader2 className="h-3 w-3 animate-spin text-amber-200" />
              ) : isPlaying ? (
                <span className="rf-eq rf-eq-mini is-playing" aria-label="در حال پخش">
                  {Array.from({length: 7}, (_, i) => <i key={i} aria-hidden="true" />)}
                </span>
              ) : <span className="text-[10px] rf-player-muted">متوقف موقت</span>}
            </div>
            <div className="truncate text-[15px] font-extrabold leading-5 text-white">{activeItem.title}</div>
            <div className="mt-0.5 truncate text-[12px] rf-player-muted">
              {isRadio ? 'پخش زنده • رفیقو' : activeItem.artist || 'کتابخانه موسیقی رفیقو'}
            </div>
          </div>
        </button>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={previous}
            disabled={isLoading}
            aria-label="آهنگ یا ایستگاه قبلی"
            title="قبلی"
            className="rf-btn-lux h-11 w-11"
          >
            <SkipBack className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={togglePlayback}
            aria-label={isPlaying ? 'توقف موقت' : 'ادامه پخش'}
            title={isPlaying ? 'مکث' : 'پخش'}
            className={`rf-btn-play h-14 w-14 ${isPlaying ? 'is-playing' : ''}`}
          >
            {isLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : isPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5 translate-x-[1px]" />}
          </button>
          <button
            type="button"
            onClick={next}
            disabled={isLoading}
            aria-label="آهنگ یا ایستگاه بعدی"
            title="بعدی"
            className="rf-btn-lux h-11 w-11"
          >
            <SkipForward className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={stopPlayback}
            aria-label="توقف کامل پخش"
            title="توقف کامل"
            className="rf-btn-lux mr-0.5 h-11 w-11 !border-rose-300/30 !text-rose-100"
          >
            <Square className="h-3.5 w-3.5 fill-current" />
          </button>
        </div>
      </div>

      <div className="relative flex items-center gap-2 px-4 pb-2.5">
        {!isRadio && (
          <>
            <span className="w-8 shrink-0 text-left text-[10px] tabular-nums rf-player-muted">{formatTime(player.musicTimeSec)}</span>
            <div className="rf-progress-track h-1.5 flex-1 overflow-hidden rounded-full">
              <div
                className="rf-progress-fill h-full rounded-full transition-[width] duration-300"
                style={{width: progress + '%'}}
              />
            </div>
            <span className="w-8 shrink-0 text-left text-[10px] tabular-nums rf-player-muted">{formatTime(player.musicDurationSec)}</span>
          </>
        )}
        {isRadio && (
          <>
            <span className="text-[10px] font-semibold rf-player-accent">پخش زنده</span>
            <div className={`rf-eq rf-eq-mini flex-1 ${isPlaying ? 'is-playing' : ''}`} aria-hidden="true">
              {Array.from({length: 28}, (_, index) => <i key={index} />)}
            </div>
            <span className="text-[10px] rf-player-muted">رفیقو</span>
          </>
        )}
      </div>
      <button
        type="button"
        onClick={onOpenMediaTab}
        className="relative flex w-full items-center justify-center gap-1 border-t border-white/10 bg-white/[0.03] min-h-[44px] py-2 text-[12px] font-semibold rf-player-muted transition hover:bg-white/[0.07] hover:text-white"
      >
        باز کردن پخش‌کننده کامل <span aria-hidden="true">⌃</span>
      </button>
    </section>
  );
};
