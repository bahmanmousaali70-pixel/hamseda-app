import React, {useEffect} from 'react';
import {createPortal} from 'react-dom';
import {Check, Sparkles, X} from 'lucide-react';
import type {WhatsNewEntry} from '../data/whatsNew';

interface WhatsNewModalProps {
  entry: WhatsNewEntry;
  onClose: () => void;
}

function persianDigits(value: string): string {
  return value.replace(/[0-9]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
}

export const WhatsNewModal: React.FC<WhatsNewModalProps> = ({entry, onClose}) => {
  const version = document.querySelector('meta[name="app-version"]')?.getAttribute('content') || '';

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-end justify-center bg-[#020617]/70 p-4 backdrop-blur-sm sm:items-center"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-label="چه چیزهایی تازه شده"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-md overflow-hidden rounded-[28px] border border-cyan-300/25 bg-gradient-to-b from-[#0b2a5b] via-[#071c42] to-[#04122e] p-6 text-white shadow-[0_30px_80px_rgba(2,12,40,0.65)]"
        onClick={(event) => event.stopPropagation()}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -left-24 h-56 w-56 rounded-full bg-cyan-400/25 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-20 -bottom-24 h-56 w-56 rounded-full bg-orange-400/20 blur-3xl"
        />
        <button
          type="button"
          onClick={onClose}
          aria-label="بستن"
          className="absolute top-4 left-4 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white/80 transition hover:bg-white/20 hover:text-white"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="relative">
          <div className="flex items-center gap-3">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-cyan-300 to-sky-500 text-[#04263b] shadow-lg shadow-cyan-500/30">
              <Sparkles className="h-6 w-6" />
            </span>
            <div>
              <h2 className="text-xl font-extrabold leading-8">{entry.title}</h2>
              <p className="text-sm text-cyan-100/80">
                چه چیزهایی تازه شده
                {version && version !== '0.0.0' ? ` · نسخه ${persianDigits(version)}` : ''}
              </p>
            </div>
          </div>

          <ul className="mt-5 space-y-3">
            {entry.items.map((item) => (
              <li key={item} className="flex items-start gap-2.5 rounded-2xl bg-white/[0.07] px-3.5 py-3 ring-1 ring-white/10">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-400/20 text-emerald-300">
                  <Check className="h-3.5 w-3.5" />
                </span>
                <span className="text-[15px] leading-7 text-slate-50">{item}</span>
              </li>
            ))}
          </ul>

          <button
            type="button"
            onClick={onClose}
            className="mt-6 w-full rounded-2xl bg-gradient-to-l from-orange-400 to-amber-500 py-3.5 text-base font-extrabold text-[#3a1c00] shadow-lg shadow-orange-500/30 transition hover:brightness-110 active:scale-[0.99]"
          >
            فهمیدم
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
