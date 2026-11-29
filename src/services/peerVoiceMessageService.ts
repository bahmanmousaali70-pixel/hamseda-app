import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import {auth, db} from './firebaseClient';

const MAX_NOTE_BYTES = 512 * 1024;
const CHUNK_BYTES = 16 * 1024;
const SIGNAL_TTL_MS = 2 * 60 * 1000;
const ICE_SERVERS: RTCConfiguration = {
  iceServers: [{urls: 'stun:stun.l.google.com:19302'}],
};

function waitForIceGathering(pc: RTCPeerConnection, timeoutMs = 15000): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      cleanup();
      reject(new Error('برقراری مسیر مستقیم شبکه زمان‌بر شد؛ اتصال اینترنت هر دو گوشی را بررسی کن.'));
    }, timeoutMs);
    const onChange = () => {
      if (pc.iceGatheringState === 'complete') {
        cleanup();
        resolve();
      }
    };
    const cleanup = () => {
      window.clearTimeout(timeout);
      pc.removeEventListener('icegatheringstatechange', onChange);
    };
    pc.addEventListener('icegatheringstatechange', onChange);
  });
}

function createSignalId(): string {
  if (typeof crypto.randomUUID === 'function') return `voice_${crypto.randomUUID().replace(/-/g, '')}`;
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return `voice_${Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('')}`;
}

export async function sendPeerVoiceNote(
  spaceId: string,
  audio: Blob,
  onStatus?: (message: string) => void
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('اتصال امن گوشی برقرار نیست؛ دوباره وارد فضای مشترک شو.');
  if (!audio.size || audio.size > MAX_NOTE_BYTES) throw new Error('حجم پیام صوتی بیشتر از حد مجاز است.');
  if (!audio.type.startsWith('audio/')) throw new Error('قالب ضبط صوت پشتیبانی نمی‌شود.');

  const members = await getDocs(collection(db, 'spaces', spaceId, 'members'));
  const partner = members.docs.find(item => item.id !== uid);
  if (!partner) throw new Error('هنوز گوشی دومی به این فضای مشترک متصل نشده است.');

  const signalId = createSignalId();
  const signalRef = doc(db, 'spaces', spaceId, 'voiceSignals', signalId);
  const pc = new RTCPeerConnection(ICE_SERVERS);
  const channel = pc.createDataChannel('refigho-voice-note', {ordered: true});
  let unsubscribe: Unsubscribe | null = null;

  try {
    const answerReady = new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error('گوشی همراه پاسخ نداد؛ لازم است رفیقو روی گوشی دوم باز باشد.')), 45000);
      unsubscribe = onSnapshot(signalRef, snapshot => {
        const data = snapshot.data();
        if (data?.status === 'answered' && typeof data.answerSdp === 'string') {
          window.clearTimeout(timeout);
          void pc.setRemoteDescription({type: 'answer', sdp: data.answerSdp}).then(resolve).catch(reject);
        }
      }, error => {
        window.clearTimeout(timeout);
        reject(error);
      });
    });

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await waitForIceGathering(pc);
    await setDoc(signalRef, {
      fromUid: uid,
      toUid: partner.id,
      status: 'offer',
      offerSdp: pc.localDescription?.sdp ?? '',
      mimeType: audio.type,
      byteSize: audio.size,
      createdAt: serverTimestamp(),
      expiresAt: Date.now() + SIGNAL_TTL_MS,
    });
    onStatus?.('در انتظار اتصال مستقیم گوشی همراه…');
    await answerReady;

    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error('اتصال مستقیم برقرار نشد. هر دو گوشی را به اینترنت پایدار وصل کن.')), 20000);
      channel.onopen = async () => {
        try {
          channel.send(`META|${audio.type}|${audio.size}`);
          const bytes = await audio.arrayBuffer();
          for (let offset = 0; offset < bytes.byteLength; offset += CHUNK_BYTES) {
            channel.send(bytes.slice(offset, Math.min(offset + CHUNK_BYTES, bytes.byteLength)));
          }
        } catch (error) {
          window.clearTimeout(timeout);
          reject(error);
        }
      };
      channel.onmessage = event => {
        if (event.data === 'ACK') {
          window.clearTimeout(timeout);
          resolve();
        } else if (typeof event.data === 'string' && event.data.startsWith('ERROR|')) {
          window.clearTimeout(timeout);
          reject(new Error(event.data.slice(6)));
        }
      };
      channel.onerror = () => {
        window.clearTimeout(timeout);
        reject(new Error('ارتباط صوتی قطع شد.'));
      };
    });
    onStatus?.('پیام صوتی مستقیم ارسال شد؛ فایل صوتی روی سرور ذخیره نشد.');
  } finally {
    unsubscribe?.();
    try { await deleteDoc(signalRef); } catch { /* expired signals are ignored */ }
    channel.close();
    pc.close();
  }
}

export function subscribeToPeerVoiceNotes(
  spaceId: string,
  onVoice: (voice: {id: string; audio: Blob; receivedAt: number}) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const uid = auth.currentUser?.uid;
  if (!uid) return () => {};
  const seen = new Set<string>();
  const active = new Map<string, RTCPeerConnection>();
  const q = query(collection(db, 'spaces', spaceId, 'voiceSignals'), where('toUid', '==', uid));

  const stop = onSnapshot(q, snapshot => {
    snapshot.docChanges().forEach(change => {
      if (change.type !== 'added') return;
      const signal = change.doc.data();
      const id = change.doc.id;
      if (seen.has(id) || signal.status !== 'offer' || typeof signal.offerSdp !== 'string') return;
      if (typeof signal.expiresAt === 'number' && signal.expiresAt < Date.now()) {
        void deleteDoc(change.doc.ref).catch(() => {});
        return;
      }
      seen.add(id);
      const pc = new RTCPeerConnection(ICE_SERVERS);
      active.set(id, pc);
      pc.ondatachannel = event => {
        const channel = event.channel;
        channel.binaryType = 'arraybuffer';
        let mimeType = 'audio/webm';
        let expectedBytes = 0;
        const chunks: ArrayBuffer[] = [];
        let totalBytes = 0;
        channel.onmessage = async message => {
          if (typeof message.data === 'string' && message.data.startsWith('META|')) {
            const parts = message.data.split('|');
            mimeType = parts[1] || mimeType;
            expectedBytes = Math.min(MAX_NOTE_BYTES, Math.max(0, Number(parts[2]) || 0));
            return;
          }
          if (!(message.data instanceof ArrayBuffer)) return;
          chunks.push(message.data);
          totalBytes += message.data.byteLength;
          if (expectedBytes > 0 && totalBytes >= expectedBytes) {
            const merged = new Uint8Array(totalBytes);
            let offset = 0;
            chunks.forEach(chunk => { merged.set(new Uint8Array(chunk), offset); offset += chunk.byteLength; });
            onVoice({id, audio: new Blob([merged], {type: mimeType}), receivedAt: Date.now()});
            try { channel.send('ACK'); } catch { /* connection may already be closing */ }
            try { await deleteDoc(change.doc.ref); } catch { /* cleanup is best effort */ }
            channel.close();
            pc.close();
            active.delete(id);
          }
        };
      };
      void (async () => {
        try {
          await pc.setRemoteDescription({type: 'offer', sdp: signal.offerSdp});
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await waitForIceGathering(pc);
          await updateDoc(change.doc.ref, {
            answerSdp: pc.localDescription?.sdp ?? '',
            status: 'answered',
            answeredAt: serverTimestamp(),
          });
        } catch (error) {
          onError?.(error instanceof Error ? error : new Error(String(error)));
          try { await deleteDoc(change.doc.ref); } catch { /* cleanup */ }
          pc.close();
          active.delete(id);
        }
      })();
    });
  }, error => onError?.(error instanceof Error ? error : new Error(String(error))));

  return () => {
    stop();
    active.forEach(pc => pc.close());
    active.clear();
  };
}
