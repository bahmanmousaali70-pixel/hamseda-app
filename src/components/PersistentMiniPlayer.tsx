import React from 'react';
import {
  Disc3,
  Loader2,
  Pause,
  Play,
  Radio,
  SkipBack,
  SkipForward,
  X,
} from 'lucide-react';
import type {PersistentMediaPlayer} from '../hooks/useMediaPlayer';

interface PersistentMiniPlayerProps {
  player: PersistentMediaPlayer;
  visible: boolean;
  onOpenMediaTab: () => void;
}

export const PersistentMiniPlayer: React.FC<PersistentMiniPlayerProps> = ({
  player,
  visible,
  onOpenMediaTab,
}) => {
  const [dismissed, setDismissed] = React.useState(false);
  const isRadio = player.activePlayerMode === 'radio';
  const activeItem = isRadio ? player.activeRadioStation : player.activeMusicTrack;
  const isPlaying = isRadio ? player.isRadioPlaying : player.isMusicPlaying;
  const isLoading = isRadio ? player.isRadioLoading : player.isMusicLoading;
  const currentIndex = isRadio ? player.currentRadioIndex : player.currentMusicIndex;

  React.useEffect(() => { setDismissed(false); }, [activeItem?.id]);
  React.useEffect(() => { if (isPlaying) setDismissed(false); }, [isPlaying]);

  if (!visible || dismissed || !activeItem) return null;

  const progress = !isRadio && player.musicDurationSec > 0
    ? Math.min(100, Math.max(0, (player.musicTimeSec / player.musicDurationSec) * 100))
    : 0;

  const togglePlayback = () => {
    if (currentIndex < 0) return;
    player.togglePlayItem(currentIndex, isRadio ? 'radio' : 'tracks');
  };
  const previous = () => { if (isRadio) player.handlePrevRadio(); else player.handlePrevMusic(); };
  const next = () => { if (isRadio) player.handleNextRadio(); else player.handleNextMusic(); };

  return (
    <section
      style={{left: 10, right: 10, bottom: 'calc(92px + env(safe-area-inset-bottom, 0px))'}}
      className={`rf-mini-player rf-player-in fixed z-[70] mx-auto w-[calc(100vw-20px)] max-w-[480px] overflow-hidden backdrop-blur-2xl ${isPlaying ? 'is-playing' : ''}`}
      role="region"
      aria-label="پخش‌کننده پیوسته رفیقو"
      dir="rtl"
    >
      <div className="flex h-[62px] items-center gap-2 px-2.5">
        <button
          type="button"
          onClick={onOpenMediaTab}
          className="flex min-w-0 flex-1 items-center gap-2.5 text-right"
          aria-label="باز کردن صفحه پخش"
        >
          <span className="relative flex h-[42px] w-[42px] shrink-0 items-center justify-center overflow-hidden rounded-full border border-white/15 bg-black/30">
            {activeItem.artworkUrl ? (
              <img src={activeItem.artworkUrl} alt="" className="h-full w-full object-cover" />
            ) : isRadio ? (
              <Radio className={'h-5 w-5 rf-player-accent ' + (isPlaying ? 'animate-pulse' : '')} />
            ) : (
              <Disc3 className={'h-5 w-5 rf-player-accent ' + (isPlaying ? 'rf-cover-spin' : '')} />
            )}
            {isPlaying && <span className="absolute bottom-0.5 right-0.5 h-2 w-2 rounded-full border border-black/60 bg-emerald-300" />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-extrabold leading-5 text-white">{activeItem.title}</span>
            <span className="mt-0.5 flex flex-nowrap items-center gap-1.5 overflow-hidden whitespace-nowrap text-[11px] leading-4 rf-player-muted">
              {isLoading ? (
                <><Loader2 className="h-3 w-3 animate-spin text-amber-200" />در حال اتصال…</>
              ) : isRadio ? (
                <><span className="rf-live-dot inline-block h-1.5 w-1.5 rounded-full bg-red-400" />پخش زنده • رفیقو
                  {isPlaying && (
                    <span className="rf-eq rf-eq-mini is-playing" aria-hidden="true">
                      {Array.from({length: 5}, (_, i) => <i key={i} />)}
                    </span>
                  )}</>
              ) : (
                <span className="truncate">{activeItem.artist || 'کتابخانه موسیقی رفیقو'}</span>
              )}
            </span>
          </span>
        </button>

        <div className="flex shrink-0 items-center gap-1">
          <button type="button" onClick={previous} disabled={isLoading} aria-label="قبلی" title="قبلی" className="rf-btn-lux h-9 w-9">
            <SkipBack className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={togglePlayback}
            aria-label={isPlaying ? 'توقف موقت' : 'ادامه پخش'}
            title={isPlaying ? 'مکث' : 'پخش'}
            className={`rf-btn-play h-11 w-11 ${isPlaying ? 'is-playing' : ''}`}
          >
            {isLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : isPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5 translate-x-[1px]" />}
          </button>
          <button type="button" onClick={next} disabled={isLoading} aria-label="بعدی" title="بعدی" className="rf-btn-lux h-9 w-9">
            <SkipForward className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setDismissed(true)}
            aria-label="بستن پلیر شناور"
            title="بستن"
            className="flex h-7 w-7 items-center justify-center rounded-full text-white/55 transition hover:bg-white/10 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {!isRadio && (
        <div className="absolute inset-x-0 bottom-0 h-[2px] bg-white/10" aria-hidden="true">
          <div className="rf-progress-fill h-full transition-[width] duration-300" style={{width: progress + '%'}} />
        </div>
      )}
    </section>
  );
};
