import React, {useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {CircleHelp, X} from 'lucide-react';

interface SectionHelpProps {
  title: string;
  description: string;
}

interface HelpPosition {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
}

export const SectionHelp: React.FC<SectionHelpProps> = ({title, description}) => {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<HelpPosition | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;

    const updatePosition = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const margin = 12;
      const width = Math.min(320, Math.max(0, window.innerWidth - margin * 2));
      const maxHeight = Math.max(120, Math.min(360, window.innerHeight - margin * 2));
      const left = Math.min(
        Math.max(margin, rect.right - width),
        Math.max(margin, window.innerWidth - width - margin)
      );
      const below = window.innerHeight - rect.bottom - margin;
      const top = below >= Math.min(190, maxHeight)
        ? rect.bottom + 8
        : Math.max(margin, rect.top - Math.min(maxHeight, 280) - 8);
      setPosition({top, left, width, maxHeight: Math.min(maxHeight, window.innerHeight - top - margin)});
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);

  return (
    <span className="relative inline-flex min-w-0 shrink-0 align-middle">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label={`راهنمای ${title}`}
        aria-expanded={open}
        className="inline-flex h-11 w-11 touch-manipulation items-center justify-center rounded-full border border-slate-300/80 bg-white/80 text-slate-500 transition hover:border-amber-400 hover:text-amber-700 focus-visible:outline-2 focus-visible:outline-amber-500 dark:border-white/15 dark:bg-white/5 dark:text-slate-300 dark:hover:text-amber-300"
      >
        <CircleHelp className="h-4 w-4" />
      </button>
      {open && position && createPortal(
        <div
          role="dialog"
          aria-label={`راهنمای ${title}`}
          className="fixed z-[120] overflow-y-auto overscroll-contain rounded-xl border border-amber-300/40 bg-white p-3 text-right text-slate-800 shadow-2xl dark:border-amber-200/20 dark:bg-[#14211f] dark:text-slate-100"
          style={{top: position.top, left: position.left, width: position.width, maxHeight: position.maxHeight}}
        >
          <div className="mb-1 flex min-w-0 items-start justify-between gap-2">
            <strong className="min-w-0 break-words text-xs leading-5">{title}</strong>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="بستن راهنما"
              className="min-h-11 min-w-11 shrink-0 rounded-md p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <p className="break-words text-[11px] leading-6 text-slate-600 dark:text-slate-300">{description}</p>
        </div>,
        document.body
      )}
    </span>
  );
};
