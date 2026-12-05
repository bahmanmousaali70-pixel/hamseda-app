import React from 'react';
import {
  Bot, Mic, MessageCircle, Music2, Radio, PhoneCall, Users,
  CalendarDays, Heart, Settings2, Sparkles, CloudSun, ShieldCheck,
  Headphones, ChevronLeft
} from 'lucide-react';
import type {AppTab} from '../types/app';

type MediaTarget = 'tracks' | 'radio';

interface Year5000HomeProps {
  name: string;
  online: boolean;
  speaking: boolean;
  onOpenTab: (tab: AppTab) => void;
  onTriggerMedia: (tab: MediaTarget) => void;
}

type Shortcut = {label:string;sub:string;icon:React.ComponentType<{size?:number}>;action?:AppTab;media?:MediaTarget;tone:string};

const shortcuts: Shortcut[] = [
  {label:'دستیار هوشمند', sub:'گفتگو و فرمان صوتی', icon:MessageCircle, action:'assistant' as const, tone:'cyan'},
  {label:'موسیقی', sub:'کتابخانه و پخش', icon:Music2, media:'tracks' as const, tone:'violet'},
  {label:'رادیو', sub:'ایستگاه‌های منتخب', icon:Radio, media:'radio' as const, tone:'blue'},
  {label:'تماس‌ها', sub:'مدیریت و اعلان تماس', icon:PhoneCall, action:'caller' as const, tone:'mint'},
  {label:'خانواده', sub:'فضای مشترک و هماهنگی', icon:Users, action:'family' as const, tone:'gold'},
  {label:'برنامه روز', sub:'هدف‌ها و یادآورها', icon:CalendarDays, action:'today' as const, tone:'cyan'},
  {label:'لحظه‌های خوب', sub:'قدردانی و خاطره‌ها', icon:Heart, action:'gratitude' as const, tone:'rose'},
  {label:'تنظیمات و همگام‌سازی', sub:'شخصی‌سازی رفیقو', icon:Settings2, action:'sync' as const, tone:'slate'},
];

export const Year5000Home: React.FC<Year5000HomeProps> = ({
  name, online, speaking, onOpenTab, onTriggerMedia,
}) => (
  <section className="year5-home" dir="rtl" aria-label="مرکز فرماندهی رفیقو">
    <div className="year5-topline">
      <div className="year5-brand"><span className="year5-brand-mark"><Sparkles size={15}/></span><span>رفیقو <small>NEURAL COMPANION</small></span></div>
      <div className="year5-status"><i className={online ? 'is-online' : ''}/>{online ? 'متصل' : 'حالت آفلاین'}</div>
    </div>

    <div className="year5-stage">
      <div className="year5-orbit year5-orbit-a"/><div className="year5-orbit year5-orbit-b"/>
      <div className="year5-halo"/>
      <div className="year5-robot">
        <div className="year5-ear year5-ear-left"/><div className="year5-ear year5-ear-right"/>
        <div className="year5-head">
          <div className="year5-face">
            <span className="year5-eye"/><span className="year5-eye"/>
            <span className="year5-smile"/>
          </div>
        </div>
        <div className="year5-body"><Bot size={34} strokeWidth={1.25}/><span>R</span></div>
      </div>
      <div className="year5-stage-copy">
        <span className="year5-kicker">YOUR PERSONAL AI COMPANION</span>
        <h1>سلام {name || 'رفیق'}،<br/><em>من رفیقو هستم</em></h1>
        <p>{speaking ? 'دارم باهات صحبت می‌کنم…' : 'همیشه آماده‌ام؛ بگو از کجا شروع کنیم.'}</p>
      </div>
      <button className="year5-mic" onClick={() => onOpenTab('assistant')} aria-label="شروع گفتگو با رفیقو">
        <span className="year5-mic-ring"><Mic size={25}/></span><b>شروع گفتگو</b><small>VOICE INTERFACE</small>
      </button>
    </div>

    <div className="year5-section-head"><div><span>QUICK ACCESS</span><h2>مرکز فرماندهی</h2></div><span className="year5-live"><i/> LIVE SYSTEM</span></div>
    <div className="year5-shortcuts">
      {shortcuts.map((item) => {
        const Icon = item.icon;
        const handle = () => item.media ? onTriggerMedia(item.media) : onOpenTab(item.action!);
        return <button key={item.label} className={`year5-shortcut tone-${item.tone}`} onClick={handle}>
          <span className="year5-shortcut-icon"><Icon size={21}/></span>
          <span className="year5-shortcut-copy"><b>{item.label}</b><small>{item.sub}</small></span>
          <ChevronLeft className="year5-shortcut-arrow" size={16}/>
        </button>;
      })}
    </div>

    <div className="year5-bottom-grid">
      <div className="year5-mini-panel"><span className="year5-mini-icon"><CloudSun size={19}/></span><div><small>وضعیت محیط</small><b>آماده دریافت اطلاعات</b></div></div>
      <div className="year5-mini-panel"><span className="year5-mini-icon"><ShieldCheck size={19}/></span><div><small>حریم خصوصی</small><b>کنترل در اختیار توست</b></div></div>
    </div>
    <div className="year5-footer"><Headphones size={13}/> REFIGHO • FUTURE INTERFACE <span>۵۰۰۰</span></div>
  </section>
);
