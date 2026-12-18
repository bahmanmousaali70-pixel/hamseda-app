import {assetUrl} from '../services/deviceId';
import React from 'react';

export type RefighoMood = 'idle' | 'listening' | 'speaking' | 'thinking';

/**
 * Refigho companion built on the real app icon: circular gold/emerald
 * framed portrait with a living halo, gentle float, and a clear visual
 * sign per mood (sound waves while listening, equalizer while speaking,
 * orbiting dots while thinking, calm breathing when idle).
 */
export const RefighoCharacter: React.FC<{mood: RefighoMood; name: string; size?: number}> = ({mood, name, size = 132}) => (
  <div
    className={`refigho-character mood-${mood}`}
    style={{width: size, height: size}}
    role="img"
    aria-label={`شخصیت ${name}`}
  >
    <span className="rf2-halo" aria-hidden="true" />
    <span className="rf2-ring rf2-ring-outer" aria-hidden="true" />
    <span className="rf2-ring rf2-ring-inner" aria-hidden="true" />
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
    <span className="rf2-portrait">
      <img src={assetUrl('refigho-icon.png')} alt="" draggable={false} />
      <span className="rf2-shine" aria-hidden="true" />
    </span>
    {mood === 'speaking' && (
      <span className="rf2-eq" aria-hidden="true">
        <i /><i /><i /><i /><i />
      </span>
    )}
    <span className="rf2-shadow" aria-hidden="true" />
  </div>
);
