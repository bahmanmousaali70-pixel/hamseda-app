import React from 'react';

export type RefighoMood = 'idle' | 'listening' | 'speaking' | 'thinking' | 'happy';

/**
 * Refigho companion, drawn from scratch as a luxury animated character
 * (inspired by the app icon, not a static photo): glossy emerald robot with
 * gold trim, headphones, blinking eyes, talking mouth, gesturing arms and
 * a living halo. Moods: idle breathing, listening (hand to ear + waves),
 * speaking (both hands gesture + mouth moves), thinking (hand to chin +
 * orbiting dots), happy (hands up, waving, sparkles). All motion is CSS
 * (rf4-* classes in index.css) and stops under prefers-reduced-motion.
 */
export const RefighoCharacter: React.FC<{mood: RefighoMood; name: string; size?: number}> = ({mood, name, size = 132}) => (
  <div
    className={`refigho-character rf4 mood-${mood}`}
    style={{width: size, height: size}}
    role="img"
    aria-label={`شخصیت زنده ${name}`}
  >
    <span className="rf4-halo" aria-hidden="true" />
    <span className="rf4-ring" aria-hidden="true" />
    {mood === 'listening' && (
      <>
        <span className="rf2-wave rf2-wave-1" aria-hidden="true" />
        <span className="rf2-wave rf2-wave-2" aria-hidden="true" />
        <span className="rf2-wave rf2-wave-3" aria-hidden="true" />
      </>
    )}
    {mood === 'thinking' && (
      <span className="rf2-orbit" aria-hidden="true">
        <i /><i /><i />
      </span>
    )}
    {mood === 'happy' && (
      <span className="rf3-sparkles" aria-hidden="true">
        <i /><i /><i /><i />
      </span>
    )}

    <svg className="rf4-svg" viewBox="0 0 220 220" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="rf4-body" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="55%" stopColor="#e6f4f1" />
          <stop offset="100%" stopColor="#bfe3da" />
        </linearGradient>
        <linearGradient id="rf4-face" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#173a5e" />
          <stop offset="100%" stopColor="#0a1f38" />
        </linearGradient>
        <linearGradient id="rf4-teal" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#2dd4bf" />
          <stop offset="100%" stopColor="#0e7490" />
        </linearGradient>
        <linearGradient id="rf4-gold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#f6d98a" />
          <stop offset="55%" stopColor="#c9a24b" />
          <stop offset="100%" stopColor="#f59e0b" />
        </linearGradient>
        <radialGradient id="rf4-cheek" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#fda4af" stopOpacity="0.85" />
          <stop offset="100%" stopColor="#fda4af" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* arms behind body */}
      <g className="rf4-arm rf4-arm-left">
        <path d="M64 150 Q34 146 22 122" fill="none" stroke="url(#rf4-body)" strokeWidth="19" strokeLinecap="round" />
        <path d="M64 150 Q34 146 22 122" fill="none" stroke="#0e7490" strokeWidth="19" strokeLinecap="round" opacity="0.14" />
        <circle cx="21" cy="118" r="14" fill="#ffffff" stroke="#bae6fd" strokeWidth="3" />
        <path d="M13 110 q-5 -9 2 -12 M21 106 q-1 -10 7 -11 M29 110 q5 -8 11 -5" fill="none" stroke="#ffffff" strokeWidth="6.5" strokeLinecap="round" />
      </g>
      <g className="rf4-arm rf4-arm-right">
        <path d="M156 150 Q186 146 198 122" fill="none" stroke="url(#rf4-body)" strokeWidth="19" strokeLinecap="round" />
        <path d="M156 150 Q186 146 198 122" fill="none" stroke="#0e7490" strokeWidth="19" strokeLinecap="round" opacity="0.14" />
        <circle cx="199" cy="118" r="14" fill="#ffffff" stroke="#bae6fd" strokeWidth="3" />
        <path d="M207 110 q5 -9 -2 -12 M199 106 q1 -10 -7 -11 M191 110 q-5 -8 -11 -5" fill="none" stroke="#ffffff" strokeWidth="6.5" strokeLinecap="round" />
      </g>

      <g className="rf4-body-group">
        {/* body */}
        <path d="M72 196 Q70 150 92 140 L128 140 Q150 150 148 196 Q110 206 72 196 Z" fill="url(#rf4-body)" stroke="#99d5c8" strokeWidth="2" />
        <ellipse cx="110" cy="170" rx="24" ry="19" fill="url(#rf4-teal)" />
        <g className="rf4-chest-eq" stroke="#f6d98a" strokeWidth="4" strokeLinecap="round">
          <line x1="94" y1="164" x2="94" y2="176" />
          <line x1="103" y1="158" x2="103" y2="182" />
          <line x1="112" y1="162" x2="112" y2="178" />
          <line x1="121" y1="166" x2="121" y2="174" />
        </g>
        {/* gold swoosh scarf */}
        <path d="M66 198 Q110 178 158 190 Q150 206 108 208 Q76 208 66 198 Z" fill="url(#rf4-gold)" opacity="0.95" />

        <g className="rf4-head">
          {/* headphones */}
          <path d="M48 92 Q50 34 110 32 Q170 34 172 92" fill="none" stroke="url(#rf4-teal)" strokeWidth="11" strokeLinecap="round" />
          <rect x="34" y="82" width="24" height="44" rx="12" fill="url(#rf4-teal)" stroke="#f6d98a" strokeWidth="2.5" />
          <rect x="162" y="82" width="24" height="44" rx="12" fill="url(#rf4-teal)" stroke="#f6d98a" strokeWidth="2.5" />
          {/* head shell */}
          <rect x="52" y="36" width="116" height="104" rx="46" fill="url(#rf4-body)" stroke="#99d5c8" strokeWidth="2" />
          <ellipse cx="86" cy="52" rx="30" ry="11" fill="#ffffff" opacity="0.75" />
          {/* face screen */}
          <rect x="64" y="54" width="92" height="72" rx="34" fill="url(#rf4-face)" stroke="url(#rf4-gold)" strokeWidth="2.5" />
          <ellipse cx="92" cy="66" rx="24" ry="8" fill="#ffffff" opacity="0.14" />
          {/* cheeks */}
          <ellipse cx="80" cy="102" rx="10" ry="7" fill="url(#rf4-cheek)" />
          <ellipse cx="140" cy="102" rx="10" ry="7" fill="url(#rf4-cheek)" />
          {/* eyes */}
          <g className="rf4-eyes" stroke="#ffffff" strokeWidth="6" strokeLinecap="round" fill="none">
            <path d="M80 88 Q90 78 100 88" />
            <path d="M120 88 Q130 78 140 88" />
          </g>
          {/* mouth */}
          <path className="rf4-mouth-smile" d="M98 104 Q110 114 122 104" fill="none" stroke="#fbbf24" strokeWidth="5.5" strokeLinecap="round" />
          <ellipse className="rf4-mouth-talk" cx="110" cy="107" rx="9" ry="7" fill="#f59e0b" />
          {/* antenna */}
          <line x1="110" y1="36" x2="110" y2="20" stroke="url(#rf4-gold)" strokeWidth="5" strokeLinecap="round" />
          <circle className="rf4-antenna-dot" cx="110" cy="16" r="7" fill="url(#rf4-gold)" />
        </g>
      </g>
    </svg>

    {mood === 'speaking' && (
      <span className="rf2-eq" aria-hidden="true">
        <i /><i /><i /><i /><i />
      </span>
    )}
    <span className="rf2-shadow" aria-hidden="true" />
  </div>
);
