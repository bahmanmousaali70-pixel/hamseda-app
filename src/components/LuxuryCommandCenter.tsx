import React from 'react';
import {AppTab} from '../types/app';
import {Activity, Bot, CalendarDays, Coins, Contact, Heart, Headphones, MoonStar, Radio, Settings2, Shield, Sparkles, Users, Wallet, Mic, Car, Music2, Bell, CloudSun} from 'lucide-react';

interface Props {
  name:string; assistantName:string; online:boolean; speaking:boolean; coins:number;
  onOpen:(tab:AppTab)=>void; onDrive:()=>void; onQuickPlayMorning:()=>void; onOpenOnboarding:()=>void;
}
const groups:{title:string;items:{label:string;hint:string;icon:React.ComponentType<{size?:number}>;tab:AppTab}[]}[]=[
 {title:'دستیار و ارتباط',items:[
  {label:'دستیار هوشمند',hint:'فرمان صوتی و گفتگو',icon:Bot,tab:'assistant'},
  {label:'تماس و پیامک',hint:'اعلان و مدیریت تماس',icon:Contact,tab:'caller'},
  {label:'کتابخانه صدا',hint:'صداها و گوینده‌ها',icon:Headphones,tab:'voice'},
  {label:'فضای خانواده',hint:'همراهی و هماهنگی',icon:Users,tab:'family'}]},
 {title:'زندگی روزمره',items:[
  {label:'برنامه و کارها',hint:'هدف، عادت و یادآور',icon:CalendarDays,tab:'today'},
  {label:'قدردانی و خاطرات',hint:'ثبت لحظه‌های خوب',icon:Heart,tab:'gratitude'},
  {label:'شب و سرگرمی',hint:'موسیقی و پیشنهادها',icon:MoonStar,tab:'night'},
  {label:'همگام‌سازی و امنیت',hint:'داده‌ها و دسترسی‌ها',icon:Shield,tab:'sync'}]},
];
export const LuxuryCommandCenter:React.FC<Props>=({name,assistantName,online,speaking,coins,onOpen,onDrive,onQuickPlayMorning,onOpenOnboarding})=>(
 <section className="lux-home" dir="rtl">
  <header className="lux-header">
   <div className="lux-brand"><div className="lux-brand-icon"><Sparkles size={22}/></div><div><strong>{assistantName}</strong><small>PERSONAL INTELLIGENCE SYSTEM</small></div></div>
   <div className="lux-header-meta"><span className={online?'lux-online':'lux-offline'}><i/>{online?'آنلاین':'آفلاین'}</span><span className="lux-coins"><Coins size={15}/>{coins.toLocaleString('fa-IR')}</span></div>
  </header>
  <div className="lux-hero">
   <div className="lux-hero-copy"><span className="lux-overline">YOUR PRIVATE COMMAND CENTER</span><h1>خوش اومدی، {name||'رفیق'}</h1><p>{speaking?'رفیقو در حال صحبت با توست':'همه چیز، همین‌جا؛ یکپارچه و در اختیار تو'}</p>
    <div className="lux-hero-actions"><button onClick={()=>onOpen('assistant')}><Mic size={17}/> گفتگو با رفیقو</button><button onClick={onQuickPlayMorning}><Music2 size={16}/> پیام و موسیقی صبحگاهی</button></div>
   </div>
   <div className="lux-emblem"><div className="lux-emblem-ring"/><div className="lux-emblem-core"><Bot size={58}/><span>R</span></div><div className="lux-emblem-caption">REFIGHO / AI</div></div>
  </div>
  <div className="lux-section-title"><div><small>ALL SYSTEMS • ONE SPACE</small><h2>همه امکانات رفیقو</h2></div><span>محیط یکپارچه</span></div>
  <div className="lux-groups">{groups.map(group=><div className="lux-group" key={group.title}><h3>{group.title}</h3><div className="lux-grid">{group.items.map(item=>{const Icon=item.icon;return <button key={item.tab} className="lux-tile" onClick={()=>onOpen(item.tab)}><span className="lux-tile-icon"><Icon size={21}/></span><span className="lux-tile-text"><b>{item.label}</b><small>{item.hint}</small></span><span className="lux-tile-arrow">‹</span></button>})}</div></div>)}</div>
  <div className="lux-utility-row"><button onClick={onDrive}><Car size={17}/> حالت رانندگی</button><button onClick={onOpenOnboarding}><Activity size={17}/> راه‌اندازی و مجوزها</button><button onClick={()=>onOpen('sync')}><Settings2 size={17}/> تنظیمات</button><button onClick={()=>onOpen('night')}><Radio size={17}/> رسانه و رادیو</button></div>
  <footer className="lux-footer"><span>رفیقو</span><i/> SMART • PRIVATE • ALWAYS WITH YOU <i/><span>۲۰۲۶ — ۵۰۰۰</span></footer>
 </section>
);
