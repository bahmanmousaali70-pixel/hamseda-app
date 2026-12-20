import React from 'react';
import {assetUrl} from '../services/deviceId';

export type RefighoMood = 'idle' | 'listening' | 'speaking' | 'thinking' | 'happy';

/**
 * شخصیت پیش‌فرض نسخه عمومی: همان ربات چندبعدی آیکن رفیقو، روی صحنه‌ای
 * شیشه‌ای و عمیق. ثابت است و نمی‌پرد؛ فقط نور و موج حالت‌ها تغییر می‌کند.
 * عکس دلخواه کاربر همچنان گزینه است و فقط روی خود گوشی می‌ماند.
 */
const PhotoAvatar: React.FC<{mood: RefighoMood; name: string; size: number; photoUrl: string}> = ({mood, name, size, photoUrl}) => (
  <div
    className={`refigho-character rf-photo-clean mood-${mood}`}
    style={{width: size, height: size}}
    role="img"
    aria-label={`آواتار ${name}`}
  >
    <span className="rf-photo-halo" aria-hidden="true" />
    <span className="rf-photo-ring" aria-hidden="true" />
    {mood === 'listening' && (
      <>
        <span className="rf2-wave rf2-wave-1" aria-hidden="true" />
        <span className="rf2-wave rf2-wave-2" aria-hidden="true" />
      </>
    )}
    <span className="rf-photo-disc" aria-hidden="true">
      <img src={photoUrl} alt="" draggable={false} />
      <span className="rf2-shine" />
    </span>
    {mood === 'thinking' && (
      <span className="rf-photo-typing" aria-hidden="true"><i /><i /><i /></span>
    )}
    {mood === 'speaking' && (
      <span className="rf2-eq" aria-hidden="true"><i /><i /><i /><i /><i /></span>
    )}
    <span className="rf2-shadow" aria-hidden="true" />
  </div>
);

export const RefighoCharacter: React.FC<{mood: RefighoMood; name: string; size?: number; face?: 'mint'|'violet'|'gold'|'sky'; photoUrl?: string | null}> = ({mood, name, size = 132, photoUrl}) => {
  if (photoUrl) {
    return <PhotoAvatar mood={mood} name={name} size={size} photoUrl={photoUrl} />;
  }
  return (
    <div
      className={`refigho-character rf-hero mood-${mood}`}
      style={{width: size, height: size}}
      role="img"
      aria-label={`شخصیت ${name}`}
    >
      <span className="rf-hero-glow" aria-hidden="true" />
      <span className="rf-hero-orbit" aria-hidden="true" />
      {mood === 'listening' && (
        <>
          <span className="rf2-wave rf2-wave-1" aria-hidden="true" />
          <span className="rf2-wave rf2-wave-2" aria-hidden="true" />
        </>
      )}
      <span className="rf-hero-frame" aria-hidden="true">
        <img src={assetUrl('refigho-character.jpg')} alt="" draggable={false} />
        <span className="rf-hero-glass" />
      </span>
      {mood === 'thinking' && (
        <span className="rf-photo-typing" aria-hidden="true"><i /><i /><i /></span>
      )}
      {mood === 'speaking' && (
        <span className="rf2-eq" aria-hidden="true"><i /><i /><i /><i /><i /></span>
      )}
      <span className="rf-hero-floor" aria-hidden="true" />
    </div>
  );
};
