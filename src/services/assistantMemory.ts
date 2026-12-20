export type AssistantPersona = 'warm' | 'playful' | 'calm' | 'professional';
export type AssistantFace = 'mint' | 'violet' | 'gold' | 'sky';
export const PERSONA_LABELS: Record<AssistantPersona,string> = {warm:'گرم و رفیقانه',playful:'شاد و بازیگوش',calm:'آرام و مهربان',professional:'حرفه‌ای و دقیق'};
export const FACE_LABELS: Record<AssistantFace,string> = {mint:'نعنایی',violet:'بنفش',gold:'طلایی',sky:'آسمانی'};
const KEY='refigho_assistant_memory_v1';
export interface MemoryFact {text:string; at:number}
export function loadAssistantMemory(): MemoryFact[] { try { const x=JSON.parse(localStorage.getItem(KEY)||'[]'); return Array.isArray(x)?x.filter(v=>v&&typeof v.text==='string').slice(-40):[]; } catch { return []; } }
export function saveAssistantMemory(facts:MemoryFact[]) { try{localStorage.setItem(KEY,JSON.stringify(facts.slice(-40)));}catch{} }
export function rememberFact(text:string): MemoryFact[] { const clean=text.trim().replace(/\s+/g,' ').slice(0,240); if(!clean)return loadAssistantMemory(); const facts=loadAssistantMemory().filter(f=>f.text!==clean); facts.push({text:clean,at:Date.now()}); saveAssistantMemory(facts); return facts; }
export function forgetMemory(query=''): MemoryFact[] { const q=query.trim(); const facts=q?loadAssistantMemory().filter(f=>!f.text.includes(q)):[]; saveAssistantMemory(facts); return facts; }
/**
 * A memory fact ends where the next request begins: in «یادت باشه که قهوه
 * دوست دارم، چراغ قوه رو روشن کن، صداشو زیاد کن» only «قهوه دوست دارم»
 * is the fact — the flashlight/volume commands are separate requests the
 * multi-command splitter executes next, never part of the stored memory.
 */
function cutFollowingCommands(text:string): string {
  const m=text.match(/^(.*?)(?:[،,؛;؟?]\s*|\s+(?:و|بعدش|بعد|سپس)\s+|\s+)(?=(?:چراغ\s*قوه|صدا(?:شو|\s+رو|\s+را)?\s+(?:زیاد|کم)\s+کن|ساعت\s+چنده|امروز\s+چندمه|آب[‌\s]?و?هوا|اب\s+و\s+هوا|یاد[اآ]ور(?:ی)?\s+(?:بذار|بزار|کن)|یادم\s+بنداز|عکس\s+بگیر|فیلم\s+بگیر|رادیو\s+\S+\s+(?:رو\s+)?(?:باز\s+کن|بذار)|(?:اینستاگرام|تلگرام|واتساپ)\s+(?:رو|را)\s+باز\s+کن|به\s+\S+\s+(?:زنگ\s+بزن|پیامک\s+بده)))/);
  return (m && m[1].trim() ? m[1] : text).trim().replace(/[،,؛;؟?.!]+$/,'').trim();
}
export function extractMemoryCommand(raw:string): {kind:'remember'|'forget'|'list'; text:string}|null {
  const t=raw.trim();
  if(/(چی|چه چیزهایی).*(یادته|به خاطر داری|حافظه)|حافظه‌ات رو بگو|خاطراتت/.test(t)) return {kind:'list',text:''};
  let m=t.match(/(?:یادت باشه|به خاطر بسپار|یادداشت کن|حفظ کن|در حافظه‌ات نگه دار)\s*(?:که|:)?\s*(.+)/);
  if(m) return {kind:'remember',text:cutFollowingCommands(m[1])};
  m=t.match(/(?:فراموش کن|از حافظه‌ات پاک کن|یادت بره)\s*(?:که|:)?\s*(.*)/);
  if(m) return {kind:'forget',text:cutFollowingCommands(m[1]||'')};
  m=t.match(/^(?:اسمم|نامم)\s+(.+?)\s*(?:است|هست)?$/); if(m)return{kind:'remember',text:`نام کاربر ${m[1]} است`};
  m=t.match(/^(?:من\s+)?(.+?)\s+دوست دارم$/); if(m&&m[1].length<80)return{kind:'remember',text:`کاربر ${m[1]} دوست دارد`};
  return null;
}
export function compactMemoryForServer(limit=24): string[] { return loadAssistantMemory().slice(-limit).map(f=>f.text.slice(0,180)); }
