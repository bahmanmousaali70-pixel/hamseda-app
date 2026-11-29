import React, {useEffect, useRef, useState} from 'react';
import {Mic, MicOff, Play, Send, Volume2} from 'lucide-react';
import {sendPeerVoiceNote, subscribeToPeerVoiceNotes} from '../services/peerVoiceMessageService';

interface PeerVoiceNotePanelProps {
  spaceId: string;
  deviceUid: string;
  visible?: boolean;
}

export function PeerVoiceNotePanel({spaceId, deviceUid, visible = true}: PeerVoiceNotePanelProps) {
  const [recording, setRecording] = useState(false);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [sending, setSending] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [incoming, setIncoming] = useState<{id: string; audio: Blob; receivedAt: number}[]>([]);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const stopTimerRef = useRef<number | null>(null);
  const recordingStartedAtRef = useRef(0);

  useEffect(() => {
    const unsubscribe = subscribeToPeerVoiceNotes(spaceId, voice => {
      setIncoming(items => [...items, voice].slice(-5));
      setStatus('یک پیام صوتی مستقیم دریافت شد.');
    }, err => setError(err.message));
    return () => {
      unsubscribe();
      if (stopTimerRef.current !== null) window.clearTimeout(stopTimerRef.current);
      try { recorderRef.current?.stop(); } catch { /* recorder may already be stopped */ }
      streamRef.current?.getTracks().forEach(track => track.stop());
    };
  }, [spaceId, deviceUid]);

  const startRecording = async () => {
    setError('');
    setStatus('');
    setAudioBlob(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('ضبط صوت در این نسخه از مرورگر داخلی پشتیبانی نمی‌شود.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({audio: {
        echoCancellation: true, noiseSuppression: true, autoGainControl: true,
      }});
      streamRef.current = stream;
      const mimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']
        .find(type => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, mimeType ? {mimeType} : undefined);
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      recorder.onstop = () => {
        const blob = new Blob(chunks, {type: recorder.mimeType || 'audio/webm'});
        stream.getTracks().forEach(track => track.stop());
        streamRef.current = null;
        recorderRef.current = null;
        setRecording(false);
        const durationMs = Date.now() - recordingStartedAtRef.current;
        if (durationMs < 5000) setError('برای پیام صوتی، حداقل ۵ ثانیه ضبط کن.');
        else if (blob.size > 0) setAudioBlob(blob);
        else setError('صدایی ضبط نشد؛ دوباره امتحان کن.');
      };
      recorderRef.current = recorder;
      recordingStartedAtRef.current = Date.now();
      recorder.start(250);
      setRecording(true);
      setStatus('در حال ضبط… حداکثر ۱۰ ثانیه');
      stopTimerRef.current = window.setTimeout(() => {
        if (recorder.state !== 'inactive') recorder.stop();
      }, 10000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'اجازه استفاده از میکروفون داده نشد.');
    }
  };

  const stopRecording = () => {
    if (stopTimerRef.current !== null) window.clearTimeout(stopTimerRef.current);
    stopTimerRef.current = null;
    if (recorderRef.current && recorderRef.current.state !== 'inactive') recorderRef.current.stop();
  };

  const send = async () => {
    if (!audioBlob || sending) return;
    setSending(true);
    setError('');
    try {
      await sendPeerVoiceNote(spaceId, audioBlob, setStatus);
      setAudioBlob(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ارسال مستقیم پیام صوتی انجام نشد.');
    } finally {
      setSending(false);
    }
  };

  const play = async (blob: Blob) => {
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    audio.onended = () => URL.revokeObjectURL(url);
    audio.onerror = () => URL.revokeObjectURL(url);
    try { await audio.play(); } catch { URL.revokeObjectURL(url); setError('پخش صدا انجام نشد؛ دوباره روی پخش بزن.'); }
  };

  return (
    <section hidden={!visible} className="rounded-2xl border border-slate-200 dark:border-emerald-900 bg-white dark:bg-[#121E1C] p-4 sm:p-5 space-y-3">
      <div className="flex items-center gap-2">
        <Volume2 className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
        <h3 className="font-bold text-sm text-slate-900 dark:text-white">پیام صوتی مستقیم بین دو گوشی</h3>
      </div>
      <p className="text-xs leading-6 text-slate-500 dark:text-slate-400">
        پیام صوتی ۵ تا ۱۰ ثانیه‌ای با کانال رمزگذاری‌شده WebRTC مستقیم بین دو گوشی منتقل می‌شود؛ فایل صدا در سرور ذخیره نمی‌شود و فقط اطلاعات اتصال (نه محتوای صوت) موقتاً در Firestore ردوبدل می‌شود. برای دریافت، رفیقو باید روی هر دو گوشی باز، آنلاین و به همین فضای مشترک متصل باشد.
      </p>
      <div className="flex flex-wrap gap-2">
        {!recording ? (
          <button type="button" onClick={startRecording} disabled={sending} className="min-h-[42px] px-4 rounded-xl bg-emerald-700 text-white text-xs font-semibold flex items-center gap-2 disabled:opacity-50">
            <Mic className="w-4 h-4" /> ضبط پیام صوتی
          </button>
        ) : (
          <button type="button" onClick={stopRecording} className="min-h-[42px] px-4 rounded-xl bg-rose-600 text-white text-xs font-semibold flex items-center gap-2">
            <MicOff className="w-4 h-4" /> پایان ضبط
          </button>
        )}
        {audioBlob && <button type="button" onClick={send} disabled={sending} className="min-h-[42px] px-4 rounded-xl bg-sky-700 text-white text-xs font-semibold flex items-center gap-2 disabled:opacity-50"><Send className="w-4 h-4" /> {sending ? 'در حال ارسال…' : 'ارسال به گوشی همراه'}</button>}
      </div>
      {audioBlob && <div className="text-xs text-slate-600 dark:text-slate-300">پیام ضبط شد ({Math.max(1, Math.round(audioBlob.size / 1024))} کیلوبایت). برای ارسال مستقیم تأیید کن.</div>}
      {status && <p className="text-xs text-emerald-700 dark:text-emerald-400">{status}</p>}
      {error && <p role="alert" className="text-xs text-rose-600">{error}</p>}
      {incoming.length > 0 && <div className="border-t border-slate-200 dark:border-emerald-900 pt-3 space-y-2">
        <p className="text-xs font-bold text-slate-800 dark:text-slate-100">پیام‌های صوتی دریافت‌شده</p>
        {incoming.map((item, index) => <div key={item.id} className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 dark:bg-[#0B1312] p-3">
          <span className="text-xs text-slate-600 dark:text-slate-300">پیام صوتی {incoming.length - index}</span>
          <button type="button" onClick={() => void play(item.audio)} className="min-h-[36px] px-3 rounded-lg bg-emerald-700 text-white text-xs flex items-center gap-2"><Play className="w-3.5 h-3.5" /> پخش صدا</button>
        </div>)}
      </div>}
    </section>
  );
}
