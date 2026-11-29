import React, {useCallback, useEffect, useRef, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {RefighoPetCanvas} from './components/pet/RefighoPetCanvas';
import {buildTapReaction, type PetBehavior, type PetHitZone} from './services/petStateService';

declare global {
  interface Window {
    RefighoFloatingPet?: {speak: (text: string) => void; onInteraction: () => void; listen: () => void; getAuthContext: () => string};
    RefighoVoice?: {onTranscript: (text: string) => void; onError: (message: string) => void; onState: (state: string, message: string) => void};
    RefighoPetOverlay?: {knock: (hard: boolean) => void};
  }
}

const FloatingPet: React.FC = () => {
  const [behavior, setBehavior] = useState<PetBehavior>('idle');
  const [nonce, setNonce] = useState(0);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [showCracks, setShowCracks] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState('');
  const voiceHistory = useRef<{role: 'user' | 'assistant'; text: string}[]>([]);
  const listenTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoListenTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speakingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const crackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTapAt = useRef(0);

  const speak = useCallback((text: string) => {
    setIsSpeaking(true);
    window.RefighoFloatingPet?.speak(text);
    if (speakingTimer.current) clearTimeout(speakingTimer.current);
    speakingTimer.current = setTimeout(() => setIsSpeaking(false), Math.min(32000, Math.max(3500, text.length * 78)));
  }, []);

  const trigger = useCallback((next: PetBehavior) => {
    setBehavior(next);
    setNonce((value) => value + 1);
  }, []);

  const handleTap = useCallback((zone: PetHitZone) => {
    const now = Date.now();
    if (autoListenTimer.current) clearTimeout(autoListenTimer.current);
    window.RefighoFloatingPet?.onInteraction();
    if (now - lastTapAt.current < 780) {
      if (listenTimer.current) clearTimeout(listenTimer.current);
      trigger('knock_glass_hard');
      setShowCracks(true);
      if (crackTimer.current) clearTimeout(crackTimer.current);
      crackTimer.current = setTimeout(() => setShowCracks(false), 2800);
      // Glass impact is a visual interaction, not spoken dialogue. Keep it independent from TTS.
    } else {
      const reaction = buildTapReaction(zone, 'رفیق', false);
      trigger(reaction.behavior);
      speak('جانم! دارم گوش می‌کنم. بگو ببینم چی شده؟');
      if (listenTimer.current) clearTimeout(listenTimer.current);
      listenTimer.current = setTimeout(() => window.RefighoFloatingPet?.listen(), 1700);
    }
    lastTapAt.current = now;
  }, [speak, trigger]);

  const handleSettled = useCallback(() => {
    setBehavior('idle');
  }, []);



  useEffect(() => {
    const handleTranscript = async (transcript: string) => {
      const clean = transcript.trim();
      if (!clean) return;
      setVoiceStatus('در حال پاسخ...');
      voiceHistory.current.push({role: 'user', text: clean});
      try {
        const raw = window.RefighoFloatingPet?.getAuthContext() || '{}';
        const auth = JSON.parse(raw) as {token?: string; apiBase?: string; assistantName?: string; userName?: string};
        if (!auth.token) throw new Error('برای گفت‌وگوی آنلاین، برنامه را یک‌بار باز کن تا اتصال امن رفیقو تازه شود.');
        const response = await fetch(`${auth.apiBase || 'https://refigho.ai.studio'}/api/assistant-chat`, {
          method: 'POST',
          headers: {'Content-Type': 'application/json', Authorization: `Bearer ${auth.token}`},
          body: JSON.stringify({
            assistantName: auth.assistantName || 'رفیقو',
            selfName: auth.userName || 'دوست من',
            userMessage: clean,
            history: voiceHistory.current.slice(-12),
          }),
        });
        const data = await response.json() as {replyText?: string; error?: string};
        if (!response.ok || !data.replyText?.trim()) throw new Error(data.error || 'پاسخی دریافت نکردم.');
        const reply = data.replyText.trim();
        voiceHistory.current.push({role: 'assistant', text: reply});
        setVoiceStatus('رفیقو پاسخ داد');
        speak(reply);
        if (autoListenTimer.current) clearTimeout(autoListenTimer.current);
        autoListenTimer.current = setTimeout(() => window.RefighoFloatingPet?.listen(), Math.min(32000, Math.max(4500, reply.length * 82)));
      } catch (error) {
        const message = error instanceof Error ? error.message : 'ارتباط گفت‌وگو برقرار نشد.';
        setVoiceStatus('گفت‌وگو متوقف شد');
        speak(message);
      }
    };
    window.RefighoVoice = {
      onTranscript: (text) => { void handleTranscript(text); },
      onError: (message) => { setVoiceStatus(''); speak(message); },
      onState: (_state, message) => setVoiceStatus(message),
    };
    return () => { window.RefighoVoice = undefined; };
  }, [speak]);

  useEffect(() => {
    window.RefighoPetOverlay = {
      knock: (hard: boolean) => {
        trigger(hard ? 'knock_glass_hard' : 'knock_glass');
        if (hard) {
          setShowCracks(true);
          if (crackTimer.current) clearTimeout(crackTimer.current);
          crackTimer.current = setTimeout(() => setShowCracks(false), 3200);
          // Do not vocalize an imitation of glass impact; the visual crack effect is independent.
        } else {
          // A glass knock must not be spoken through the selected assistant voice.
        }
      },
    };
    return () => { window.RefighoPetOverlay = undefined; };
  }, [speak, trigger]);


  useEffect(() => () => {
    if (speakingTimer.current) clearTimeout(speakingTimer.current);
    if (crackTimer.current) clearTimeout(crackTimer.current);
    if (listenTimer.current) clearTimeout(listenTimer.current);
    if (autoListenTimer.current) clearTimeout(autoListenTimer.current);
  }, []);

  return (
    <main
      aria-label="پت شناور سه‌بعدی رفیقو"
      style={{position: 'relative', width: '100%', height: '100%', overflow: 'hidden', background: 'transparent'}}
    >
      <RefighoPetCanvas
        mode="active"
        behavior={behavior}
        behaviorNonce={nonce}
        isSpeaking={isSpeaking}
        onTapPet={handleTap}
        onBehaviorSettled={handleSettled}
      />
      {voiceStatus && (
        <div style={{position: 'absolute', left: 8, right: 8, bottom: 5, zIndex: 5, borderRadius: 12, padding: '5px 8px', background: 'rgba(4,20,48,.86)', color: '#fff', fontSize: 10, textAlign: 'center', pointerEvents: 'none'}}>
          {voiceStatus}
        </div>
      )}
      {showCracks && (
        <svg
          aria-hidden="true"
          viewBox="0 0 176 214"
          preserveAspectRatio="none"
          style={{position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', filter: 'drop-shadow(0 0 2px rgba(255,255,255,.9))'}}
        >
          <g fill="none" stroke="rgba(220,248,255,.94)" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round">
            <path d="M88 105 L72 88 L60 68 L44 57 L34 39 M72 88 L78 65 L72 48 L78 29 M60 68 L43 72 L27 65 M72 88 L54 96 L42 112 L24 119 M88 105 L105 87 L119 69 L138 60 L151 43 M105 87 L100 65 L108 46 L104 28 M119 69 L137 77 L154 73 M88 105 L105 118 L119 139 L137 151 L149 173 M105 118 L101 142 L110 163 L106 188 M119 139 L139 132 L157 139 M88 105 L71 121 L58 141 L39 151 L27 171 M71 121 L76 145 L68 166 L72 190 M58 141 L40 134 L22 141" />
            <path d="M88 105 L82 92 L91 78 L85 65 M88 105 L99 111 L93 126 L101 139" strokeWidth=".8" />
          </g>
          <circle cx="88" cy="105" r="5" fill="rgba(255,255,255,.38)" />
        </svg>
      )}
    </main>
  );
};

const rootElement = document.getElementById('root');
if (rootElement) createRoot(rootElement).render(<FloatingPet />);
