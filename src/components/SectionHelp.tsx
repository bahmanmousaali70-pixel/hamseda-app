import React, {useState} from 'react';
import {CircleHelp, X} from 'lucide-react';

interface SectionHelpProps {
  title: string;
  description: string;
}

export const SectionHelp: React.FC<SectionHelpProps> = ({title, description}) => {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-flex shrink-0 align-middle">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label={`راهنمای ${title}`}
        aria-expanded={open}
        className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-slate-300/80 bg-white/80 text-slate-500 transition hover:border-amber-400 hover:text-amber-700 dark:border-white/15 dark:bg-white/5 dark:text-slate-300 dark:hover:text-amber-300"
      >
        <CircleHelp className="h-4 w-4" />
      </button>
      {open && (
        <div role="dialog" aria-label={`راهنمای ${title}`} className="absolute right-0 top-9 z-[90] w-64 max-w-[calc(100vw-2rem)] rounded-xl border border-amber-300/40 bg-white p-3 text-right text-slate-800 shadow-2xl dark:border-amber-200/20 dark:bg-[#14211f] dark:text-slate-100">
          <div className="mb-1 flex items-center justify-between gap-2">
            <strong className="text-xs">{title}</strong>
            <button type="button" onClick={() => setOpen(false)} aria-label="بستن راهنما" className="rounded-md p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <p className="text-[11px] leading-6 text-slate-600 dark:text-slate-300">{description}</p>
        </div>
      )}
    </span>
  );
};
