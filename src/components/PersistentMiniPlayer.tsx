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
    : {left: 12, bottom: 76, right: 'auto'};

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
        className="fixed z-[60] flex items-center gap-2 rounded-full border border-cyan-200/25 bg-[#071B22]/95 px-4 py-3 text-white shadow-[0_12px_35px_rgba(2,12,20,0.45)] backdrop-blur-2xl"
        aria-label="ادامه پخش و باز کردن پلیر شناور"
        dir="rtl"
      >
        <span className="touch-none cursor-move rounded-full p-1 text-cyan-200/70" onPointerDown={beginDrag} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag} onClick={(e) => e.stopPropagation()}><GripHorizontal className="h-4 w-4"/></span>
        {isRadio ? <Radio className="h-4 w-4 text-cyan-200" /> : <Disc3 className="h-4 w-4 text-cyan-200" />}
        <span className="max-w-[150px] truncate text-xs font-bold">{activeItem.title}</span>
        {isPlaying && <span className="h-2 w-2 rounded-full bg-emerald-300" />}
        {!isPlaying && <Play className="h-3.5 w-3.5 text-cyan-100"/>}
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
      className="rf-player-in fixed w-[calc(100vw-24px)] max-w-[430px] z-[60] overflow-hidden rounded-[26px] border border-cyan-200/20 bg-[#071B22]/95 text-white shadow-[0_18px_55px_rgba(2,12,20,0.48)] backdrop-blur-2xl"
      role="region"
      aria-label="پخش‌کننده پیوسته رفیقو"
      dir="rtl"
    >
      <div className="relative z-10 flex h-5 items-center justify-center touch-none cursor-move bg-white/[0.025] text-cyan-100/45" onPointerDown={beginDrag} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag}>
        <GripHorizontal className="h-4 w-8"/>
      </div>
      <div className="pointer-events-none absolute -top-16 -left-10 h-36 w-36 rounded-full bg-cyan-400/10 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-20 right-10 h-36 w-36 rounded-full bg-emerald-400/10 blur-3xl" />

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
          <div className="relative h-[68px] w-[68px] shrink-0 overflow-hidden rounded-[18px] border border-cyan-100/20 bg-gradient-to-br from-cyan-300/20 via-teal-300/10 to-amber-200/10 shadow-[0_5px_20px_rgba(34,211,238,0.12)]">
            {activeItem.artworkUrl ? (
              <img src={activeItem.artworkUrl} alt="" className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center">
                {isRadio
                  ? <Radio className={'h-7 w-7 text-cyan-200 ' + (isPlaying ? 'rf-eq-bar' : '')} />
                  : <Disc3 className={'h-7 w-7 text-cyan-200 ' + (isPlaying ? 'animate-spin' : '')} />}
              </div>
            )}
            <span className="absolute inset-0 rounded-[18px] ring-1 ring-inset ring-white/10" />
            {isPlaying && <span className="absolute bottom-1.5 right-1.5 h-2.5 w-2.5 rounded-full border-2 border-[#071B22] bg-emerald-300 shadow-[0_0_10px_rgba(110,231,183,0.9)]" />}
          </div>

          <div className="min-w-0 flex-1">
            <div className="mb-1 flex items-center gap-1.5">
              <span className="rounded-full border border-cyan-200/15 bg-cyan-200/[0.08] px-2 py-0.5 text-[9px] font-bold tracking-wide text-cyan-100/90">
                {isRadio ? <><span className="rf-live-dot ml-1 inline-block h-2 w-2 rounded-full bg-red-400" />زنده</> : 'پخش‌کننده رفیقو'}
              </span>
              {isLoading ? (
                <Loader2 className="h-3 w-3 animate-spin text-amber-200" />
              ) : isPlaying ? (
                <span className="flex h-3 items-end gap-[2px]" aria-label="در حال پخش">
                  <i className="h-2 w-[2px] rf-eq-bar rounded-full bg-cyan-300" />
                  <i className="h-3 w-[2px] rf-eq-bar rounded-full bg-emerald-300 [animation-delay:120ms]" />
                  <i className="h-1.5 w-[2px] rf-eq-bar rounded-full bg-cyan-200 [animation-delay:240ms]" />
                </span>
              ) : <span className="text-[9px] text-white/45">متوقف موقت</span>}
            </div>
            <div className="truncate text-[15px] font-extrabold leading-5 text-white">{activeItem.title}</div>
            <div className="mt-0.5 truncate text-[12px] text-cyan-100/75">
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
            className="flex h-11 w-11 items-center justify-center rounded-full border border-white/10 bg-white/[0.06] text-white/90 transition hover:border-cyan-200/30 hover:bg-cyan-200/10 active:scale-95 disabled:opacity-40"
          >
            <SkipBack className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={togglePlayback}
            aria-label={isPlaying ? 'توقف موقت' : 'ادامه پخش'}
            title={isPlaying ? 'مکث' : 'پخش'}
            className="flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-cyan-200 via-teal-200 to-emerald-300 text-[#06252A] shadow-[0_5px_20px_rgba(45,212,191,0.22)] transition hover:brightness-110 active:scale-95"
          >
            {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 translate-x-[1px]" />}
          </button>
          <button
            type="button"
            onClick={next}
            disabled={isLoading}
            aria-label="آهنگ یا ایستگاه بعدی"
            title="بعدی"
            className="flex h-11 w-11 items-center justify-center rounded-full border border-white/10 bg-white/[0.06] text-white/90 transition hover:border-cyan-200/30 hover:bg-cyan-200/10 active:scale-95 disabled:opacity-40"
          >
            <SkipForward className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={stopPlayback}
            aria-label="توقف کامل پخش"
            title="توقف کامل"
            className="mr-0.5 flex h-11 w-11 items-center justify-center rounded-full border border-rose-200/10 bg-rose-400/[0.08] text-rose-200/80 transition hover:border-rose-300/40 hover:bg-rose-500/20 hover:text-white active:scale-95"
          >
            <Square className="h-3.5 w-3.5 fill-current" />
          </button>
        </div>
      </div>

      <div className="relative flex items-center gap-2 px-4 pb-2.5">
        {!isRadio && (
          <>
            <span className="w-8 shrink-0 text-left text-[9px] tabular-nums text-cyan-100/55">{formatTime(player.musicTimeSec)}</span>
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-gradient-to-l from-cyan-300 via-teal-300 to-emerald-300 transition-[width] duration-300"
                style={{width: progress + '%'}}
              />
            </div>
            <span className="w-8 shrink-0 text-left text-[9px] tabular-nums text-cyan-100/55">{formatTime(player.musicDurationSec)}</span>
          </>
        )}
        {isRadio && (
          <>
            <span className="text-[9px] font-semibold text-emerald-200/80">پخش زنده</span>
            <div className="flex h-3 flex-1 items-center justify-center gap-[3px]" aria-hidden="true">
              {Array.from({length: 24}, (_, index) => (
                <i
                  key={index}
                  className={'w-[2px] rounded-full bg-gradient-to-t from-cyan-400 to-emerald-200 ' + (isPlaying ? 'rf-eq-bar' : '')}
                  style={{height: (4 + ((index * 7) % 9)) + 'px', animationDelay: (index * 37) + 'ms', opacity: isPlaying ? 0.9 : 0.35}}
                />
              ))}
            </div>
            <span className="text-[9px] text-cyan-100/55">رفیقو</span>
          </>
        )}
      </div>
      <button
        type="button"
        onClick={onOpenMediaTab}
        className="relative flex w-full items-center justify-center gap-1 border-t border-white/[0.07] bg-white/[0.025] min-h-[44px] py-2 text-[12px] font-semibold text-cyan-100/55 transition hover:bg-white/[0.06] hover:text-cyan-100/85"
      >
        باز کردن پخش‌کننده کامل <span aria-hidden="true">⌃</span>
      </button>
    </section>
  );
};
