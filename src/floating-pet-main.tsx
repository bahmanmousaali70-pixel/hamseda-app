import React, {useCallback, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {RefighoPetCanvas} from './components/pet/RefighoPetCanvas';
import {buildTapReaction, type PetBehavior, type PetHitZone} from './services/petStateService';

declare global {
  interface Window {
    RefighoFloatingPet?: {speak: (text: string) => void};
  }
}

const FloatingPet: React.FC = () => {
  const [behavior, setBehavior] = useState<PetBehavior>('idle');
  const [nonce, setNonce] = useState(0);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const speakingTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleTap = useCallback((zone: PetHitZone) => {
    const reaction = buildTapReaction(zone, 'رفیق', false);
    setBehavior(reaction.behavior);
    setNonce((value) => value + 1);
    setIsSpeaking(true);
    window.RefighoFloatingPet?.speak(reaction.text);
    if (speakingTimer.current) clearTimeout(speakingTimer.current);
    speakingTimer.current = setTimeout(() => setIsSpeaking(false), 4200);
  }, []);

  const handleSettled = useCallback(() => {
    setBehavior('idle');
  }, []);

  React.useEffect(() => () => {
    if (speakingTimer.current) clearTimeout(speakingTimer.current);
  }, []);

  return (
    <main aria-label="پت شناور سه‌بعدی رفیقو" style={{width: '100%', height: '100%', overflow: 'hidden', background: 'transparent'}}>
      <RefighoPetCanvas mode="active" behavior={behavior} behaviorNonce={nonce} isSpeaking={isSpeaking} onTapPet={handleTap} onBehaviorSettled={handleSettled} />
    </main>
  );
};

const rootElement = document.getElementById('root');
if (rootElement) createRoot(rootElement).render(<FloatingPet />);
