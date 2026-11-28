import React, {useCallback, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {RefighoPetCanvas} from './components/pet/RefighoPetCanvas';
import type {PetBehavior} from './services/petStateService';

const FloatingPet: React.FC = () => {
  const [behavior, setBehavior] = useState<PetBehavior>('idle');
  const [nonce, setNonce] = useState(0);

  const handleTap = useCallback(() => {
    setBehavior('wave');
    setNonce((value) => value + 1);
  }, []);

  const handleSettled = useCallback(() => {
    setBehavior('idle');
  }, []);

  return (
    <main
      aria-label="پت شناور سه‌بعدی رفیقو"
      style={{width: '100%', height: '100%', overflow: 'hidden', background: 'transparent'}}
    >
      <RefighoPetCanvas
        mode="active"
        behavior={behavior}
        behaviorNonce={nonce}
        isSpeaking={false}
        onTapPet={handleTap}
        onBehaviorSettled={handleSettled}
      />
    </main>
  );
};

const rootElement = document.getElementById('root');
if (rootElement) createRoot(rootElement).render(<FloatingPet />);
