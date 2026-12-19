import React from 'react';

export type RefighoMood = 'idle' | 'listening' | 'speaking' | 'thinking' | 'happy';

/**
 * Refigho companion, like Rocky's avatar: one soft, cute, unified blob body
 * (head and body are a single shape) wearing headphones, with big clear
 * eyes, a warm smile and small stubby hands. The whole body sways, the face
 * tilts, eyes blink and the mouth opens while speaking. All motion is CSS
 * (rf4-* classes in index.css) and stops under prefers-reduced-motion.
 */
export const RefighoCharacter: React.FC<{mood: RefighoMood; name: string; size?: number; face?: 'mint'|'violet'|'gold'|'sky'; photoUrl?: string | null}> = ({mood, name, size = 132, face='mint', photoUrl}) => {
  // Custom gallery photo: same living ring/halo/waves/orbit/eq and the same
  // mood motion as the drawn character — a round portrait that breathes,
  // tilts while listening/thinking and nods while speaking, never a dry
  // static picture.
  if (photoUrl) {
    return (
      <div
        className={`refigho-character rf4 rf-photo-face mood-${mood}`}
        style={{width: size, height: size}}
        role="img"
        aria-label={`چهره ${name}`}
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
        <span className="rf-photo-disc" aria-hidden="true">
          <img src={photoUrl} alt="" draggable={false} />
          <span className="rf2-shine" />
        </span>
        {/* Living arms around the photo: gesture while speaking, hand to
            the ear while listening, both hands typing while thinking,
            waving when happy — the photo itself stays untouched. */}
        <svg className="rf-photo-arms" viewBox="0 0 220 220" aria-hidden="true" focusable="false">
          <g className="rf-photo-arm rf-photo-arm-left">
            <path d="M34 150 Q10 148 6 128" fill="none" stroke="#0e7490" strokeWidth="15" strokeLinecap="round" />
            <circle cx="7" cy="122" r="11" fill="#ffffff" stroke="#f6d98a" strokeWidth="2.5" />
          </g>
          <g className="rf-photo-arm rf-photo-arm-right">
            <path d="M186 150 Q210 148 214 128" fill="none" stroke="#0e7490" strokeWidth="15" strokeLinecap="round" />
            <circle cx="213" cy="122" r="11" fill="#ffffff" stroke="#f6d98a" strokeWidth="2.5" />
          </g>
        </svg>
        {mood === 'thinking' && (
          <span className="rf-photo-typing" aria-hidden="true">
            <i /><i /><i />
          </span>
        )}
        {mood === 'speaking' && (
          <span className="rf2-eq" aria-hidden="true">
            <i /><i /><i /><i /><i />
          </span>
        )}
        <span className="rf2-shadow" aria-hidden="true" />
      </div>
    );
  }
  return (
  <div
    className={`refigho-character rf4 mood-${mood} rf-face-${face}`}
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
        <radialGradient id="rf4-body" cx="38%" cy="26%" r="85%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="45%" stopColor="#eafaf5" />
          <stop offset="78%" stopColor="#bfe9dc" />
          <stop offset="100%" stopColor="#93d8c4" />
        </radialGradient>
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
          <stop offset="0%" stopColor="#fda4af" stopOpacity="0.9" />
          <stop offset="100%" stopColor="#fda4af" stopOpacity="0" />
        </radialGradient>
      </defs>

      <g className="rf4-body-group">
        {/* small feet */}
        <ellipse cx="86" cy="204" rx="17" ry="8" fill="url(#rf4-teal)" />
        <ellipse cx="134" cy="204" rx="17" ry="8" fill="url(#rf4-teal)" />

        {/* small stubby arms with little hands */}
        <g className="rf4-arm rf4-arm-left">
          <path d="M52 138 Q28 140 20 122" fill="none" stroke="#cdeee2" strokeWidth="17" strokeLinecap="round" />
          <circle cx="19" cy="118" r="11" fill="#ffffff" stroke="#a7ddcb" strokeWidth="2.5" />
        </g>
        <g className="rf4-arm rf4-arm-right">
          <path d="M168 138 Q192 140 200 122" fill="none" stroke="#cdeee2" strokeWidth="17" strokeLinecap="round" />
          <circle cx="201" cy="118" r="11" fill="#ffffff" stroke="#a7ddcb" strokeWidth="2.5" />
        </g>

        {/* one soft unified head+body blob */}
        <path
          d="M110 26 C152 26 176 62 176 108 C176 158 150 200 110 200 C70 200 44 158 44 108 C44 62 68 26 110 26 Z"
          fill="url(#rf4-body)"
          stroke="#8fd3bd"
          strokeWidth="2.5"
        />
        <ellipse cx="82" cy="52" rx="30" ry="15" fill="#ffffff" opacity="0.8" transform="rotate(-18 82 52)" />
        {/* soft belly */}
        <ellipse cx="110" cy="168" rx="34" ry="26" fill="#ffffff" opacity="0.55" />
        <g className="rf4-chest-eq" stroke="url(#rf4-gold)" strokeWidth="4.5" strokeLinecap="round">
          <line x1="96" y1="162" x2="96" y2="174" />
          <line x1="105" y1="156" x2="105" y2="180" />
          <line x1="114" y1="160" x2="114" y2="176" />
          <line x1="123" y1="164" x2="123" y2="172" />
        </g>

        <g className="rf4-head">
          {/* headphones over the soft head */}
          <path d="M46 96 Q44 30 110 28 Q176 30 174 96" fill="none" stroke="url(#rf4-teal)" strokeWidth="12" strokeLinecap="round" />
          <rect x="30" y="86" width="27" height="48" rx="13.5" fill="url(#rf4-teal)" stroke="#f6d98a" strokeWidth="2.5" />
          <rect x="163" y="86" width="27" height="48" rx="13.5" fill="url(#rf4-teal)" stroke="#f6d98a" strokeWidth="2.5" />
          <circle cx="43.5" cy="110" r="6" fill="#f6d98a" />
          <circle cx="176.5" cy="110" r="6" fill="#f6d98a" />
          {/* mic boom */}
          <path d="M176 132 Q168 148 146 150" fill="none" stroke="url(#rf4-teal)" strokeWidth="5" strokeLinecap="round" />
          <circle cx="143" cy="150" r="5.5" fill="url(#rf4-gold)" />

          {/* rosy cheeks */}
          <ellipse cx="72" cy="118" rx="13" ry="9" fill="url(#rf4-cheek)" />
          <ellipse cx="148" cy="118" rx="13" ry="9" fill="url(#rf4-cheek)" />

          {/* big clear eyes */}
          <g className="rf4-eyes">
            <ellipse cx="86" cy="98" rx="11" ry="14" fill="#12314e" />
            <ellipse cx="134" cy="98" rx="11" ry="14" fill="#12314e" />
            <circle cx="90" cy="92" r="4.2" fill="#ffffff" />
            <circle cx="138" cy="92" r="4.2" fill="#ffffff" />
            <circle cx="82.5" cy="103" r="2" fill="#ffffff" opacity="0.85" />
            <circle cx="130.5" cy="103" r="2" fill="#ffffff" opacity="0.85" />
          </g>
          {/* brows */}
          <path d="M74 76 Q86 69 98 76" fill="none" stroke="#0e7490" strokeWidth="4.5" strokeLinecap="round" />
          <path d="M122 76 Q134 69 146 76" fill="none" stroke="#0e7490" strokeWidth="4.5" strokeLinecap="round" />

          {/* warm smile / talking mouth */}
          <path className="rf4-mouth-smile" d="M94 122 Q110 137 126 122" fill="none" stroke="#b45309" strokeWidth="6" strokeLinecap="round" />
          <g className="rf4-mouth-talk">
            <ellipse cx="110" cy="127" rx="10" ry="8" fill="#7c2d12" />
            <ellipse cx="110" cy="131" rx="6" ry="3.5" fill="#fda4af" />
          </g>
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
};
