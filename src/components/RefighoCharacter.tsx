import React from 'react';

export type RefighoMood = 'idle' | 'listening' | 'speaking' | 'thinking';

/**
 * Animated Refigho companion: blinks, breathes, waves, listens with a
 * tilted head and moving mouth while speaking. Pure SVG + CSS.
 */
export const RefighoCharacter: React.FC<{mood: RefighoMood; name: string; size?: number}> = ({mood, name, size = 132}) => (
  <div className={`refigho-character mood-${mood}`} style={{width: size, height: size}} role="img" aria-label={`شخصیت ${name}`}>
    <svg viewBox="0 0 200 200" width={size} height={size} aria-hidden="true">
      <defs>
        <linearGradient id="rf-body" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#0e7a5f" />
          <stop offset="100%" stopColor="#064e3b" />
        </linearGradient>
        <linearGradient id="rf-face" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fffaf0" />
          <stop offset="100%" stopColor="#fdeecb" />
        </linearGradient>
        <radialGradient id="rf-glow" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0%" stopColor="#fbbf24" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#fbbf24" stopOpacity="0" />
        </radialGradient>
      </defs>

      <circle className="rf-halo" cx="100" cy="102" r="88" fill="url(#rf-glow)" />
      <ellipse cx="100" cy="182" rx="46" ry="8" fill="#000" opacity="0.14" />

      <g className="rf-body-group">
        {/* waving arm */}
        <g className="rf-arm-wave">
          <path d="M152 118 Q178 104 182 78" stroke="#0e7a5f" strokeWidth="15" strokeLinecap="round" fill="none" />
          <circle cx="183" cy="72" r="11" fill="#fdeecb" stroke="#b48a3e" strokeWidth="2.5" />
        </g>
        {/* resting arm */}
        <path d="M48 118 Q30 136 34 156" stroke="#0e7a5f" strokeWidth="15" strokeLinecap="round" fill="none" />
        <circle cx="35" cy="160" r="10" fill="#fdeecb" stroke="#b48a3e" strokeWidth="2.5" />

        {/* body */}
        <rect x="46" y="104" width="108" height="72" rx="34" fill="url(#rf-body)" />
        <circle cx="100" cy="136" r="13" fill="#fbbf24" className="rf-heart" />
        <path d="M94 136 l4.5 4.5 L108 130" stroke="#064e3b" strokeWidth="3.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />

        {/* head */}
        <g className="rf-head">
          <rect x="42" y="26" width="116" height="96" rx="44" fill="url(#rf-body)" />
          <rect x="54" y="38" width="92" height="72" rx="34" fill="url(#rf-face)" />
          {/* antenna */}
          <line x1="100" y1="26" x2="100" y2="12" stroke="#b48a3e" strokeWidth="4" strokeLinecap="round" />
          <circle cx="100" cy="10" r="6" fill="#fbbf24" className="rf-antenna-dot" />
          {/* ears / headphones */}
          <rect x="34" y="66" width="12" height="30" rx="6" fill="#b48a3e" />
          <rect x="154" y="66" width="12" height="30" rx="6" fill="#b48a3e" />
          {/* eyes */}
          <g className="rf-eyes">
            <circle cx="80" cy="70" r="7" fill="#12332a" />
            <circle cx="120" cy="70" r="7" fill="#12332a" />
            <circle cx="82.5" cy="67.5" r="2.4" fill="#fff" />
            <circle cx="122.5" cy="67.5" r="2.4" fill="#fff" />
          </g>
          {/* cheeks */}
          <circle cx="66" cy="86" r="6" fill="#f5a97f" opacity="0.65" />
          <circle cx="134" cy="86" r="6" fill="#f5a97f" opacity="0.65" />
          {/* mouth */}
          {mood === 'speaking' ? (
            <ellipse className="rf-mouth-talk" cx="100" cy="90" rx="9" ry="6" fill="#7c3f21" />
          ) : mood === 'listening' ? (
            <circle cx="100" cy="90" r="4.5" fill="#7c3f21" />
          ) : mood === 'thinking' ? (
            <path d="M92 92 Q100 88 108 92" stroke="#7c3f21" strokeWidth="3.4" fill="none" strokeLinecap="round" />
          ) : (
            <path d="M88 86 Q100 97 112 86" stroke="#7c3f21" strokeWidth="3.6" fill="none" strokeLinecap="round" />
          )}
        </g>
      </g>
    </svg>
  </div>
);
