import React, {useMemo, useState} from 'react';
import {BellRing, CalendarDays, CalendarHeart, ChevronLeft, ChevronRight, ClipboardList, FileText, HeartPulse, ShoppingBasket, Smartphone, Volume2, Wallet} from 'lucide-react';
import type {BillReminderItem, ExpenseEntry, GoalItem, HomeChoreItem, MealPlanEntry, MedicationItem, PackingItem, PartnerAlertMode, QuickVaultNote, ScheduledAnnouncement, ShoppingItem, SpecialEventItem} from '../types/app';

type FeedKind = 'all' | 'shopping' | 'finance' | 'health' | 'events' | 'notes' | 'plans';
interface FeedEntry {id:string; kind:Exclude<FeedKind,'all'>; title:string; detail:string; date?:string; status?:string; done?:boolean; amount?:number; quantity?:number}
type QuickAddKind='shopping'|'bill'|'expense'|'med'|'note'|'event';
interface Props {
  onQuickAdd:(item:{kind:QuickAddKind;title:string;quantity:number;amount:number;detail:string})=>void;
  shoppingItems:ShoppingItem[]; expenses:ExpenseEntry[]; bills:BillReminderItem[];
  meds:MedicationItem[]; events:SpecialEventItem[]; notes:QuickVaultNote[];
  packing: PackingItem[]; chores:HomeChoreItem[]; meals:MealPlanEntry[];
  goals:GoalItem[]; schedules:ScheduledAnnouncement[];
  isSpacePaired?:boolean; partnerName?:string; autoAlertOnAdd?:boolean;
  onToggleAutoAlertOnAdd?:(enabled:boolean)=>void; onSendPartnerAlert?:(mode:PartnerAlertMode)=>void;
  onTestLocalAlert?:(mode:PartnerAlertMode)=>void; notifPermission?:NotificationPermission;
  onRequestNotificationPermission?:()=>void;
}
const jalaliParts=(date:Date)=>{const parts=new Intl.DateTimeFormat('en-US-u-ca-persian',{year:'numeric',month:'numeric',day:'numeric'}).formatToParts(date);return {year:Number(parts.find(x=>x.type==='year')?.value),month:Number(parts.find(x=>x.type==='month')?.value),day:Number(parts.find(x=>x.type==='day')?.value)};};
const calendarCells=(anchor:Date)=>{const current=jalaliParts(anchor);const first=new Date(anchor);first.setDate(first.getDate()-current.day+1);first.setDate(first.getDate()-((first.getDay()+1)%7));return Array.from({length:42},(_,i)=>{const date=new Date(first);date.setDate(first.getDate()+i);const p=jalaliParts(date);return {day:p.day,inMonth:p.year===current.year&&p.month===current.month,today:date.toDateString()===new Date().toDateString()};});};
const dateLabel=(value?:string)=>{if(!value)return '';const d=new Date(value.length===10?value+'T12:00:00':value);if(Number.isNaN(d.getTime()))return value;return new Intl.DateTimeFormat('fa-IR-u-ca-persian',{year:'numeric',month:'short',day:'numeric'}).format(d);};
const kindLabel:Record<Exclude<FeedKind,'all'>,string>={shopping:'خرید و خانه',finance:'مالی و قبوض',health:'سلامت و دارو',events:'مناسبت‌ها',notes:'یادداشت‌ها',plans:'برنامه‌ها'};
const kindIcon={shopping:ShoppingBasket,finance:Wallet,health:HeartPulse,events:CalendarHeart,notes:FileText,plans:ClipboardList};
export const UnifiedTodayFeed:React.FC<Props>=({shoppingItems,expenses,bills,meds,events,notes,packing,chores,meals,goals,schedules,onQuickAdd,isSpacePaired=false,partnerName='همراه',autoAlertOnAdd=false,onToggleAutoAlertOnAdd,onSendPartnerAlert,onTestLocalAlert,notifPermission,onRequestNotificationPermission})=>{
 const [newKind,setNewKind]=useState<QuickAddKind>('shopping');
 const [newTitle,setNewTitle]=useState('');
 const [newQuantity,setNewQuantity]=useState('1');
 const [newAmount,setNewAmount]=useState('');
 const [newDetail,setNewDetail]=useState('');
 const [formError,setFormError]=useState('');
 const submitQuickAdd=(e:React.FormEvent)=>{e.preventDefault();if(!newTitle.trim()){setFormError('عنوان یا درخواست را بنویس.');return;}if((newKind==='bill'||newKind==='expense')&&(!newAmount.trim()||Number(newAmount)<0)){setFormError('مبلغ را وارد کن.');return;}onQuickAdd({kind:newKind,title:newTitle.trim(),quantity:Math.max(1,Number(newQuantity)||1),amount:Number(newAmount)||0,detail:newDetail.trim()});setNewTitle('');setNewQuantity('1');setNewAmount('');setNewDetail('');setFormError('');};
 const [filter,setFilter]=useState<FeedKind>('all');
 const [calendarAnchor,setCalendarAnchor]=useState(new Date());
 const monthTitle=new Intl.DateTimeFormat('fa-IR-u-ca-persian',{month:'long',year:'numeric'}).format(calendarAnchor);
 const cells=useMemo(()=>calendarCells(calendarAnchor),[calendarAnchor]);
 const entries=useMemo(()=>{
  const rows:FeedEntry[]=[];
  shoppingItems.forEach(x=>rows.push({id:'shop:'+x.id,kind:'shopping',title:x.title,detail:x.note||'فهرست خرید',status:x.checked?'انجام‌شده':'در انتظار',done:x.checked,quantity:x.quantity}));
  packing.forEach(x=>rows.push({id:'pack:'+x.id,kind:'shopping',title:x.title,detail:'وسایل سفر',status:x.checked?'آماده':'باقی‌مانده',done:x.checked}));
  chores.forEach(x=>rows.push({id:'chore:'+x.id,kind:'shopping',title:x.title,detail:x.area||'کار خانه',date:x.nextDueDateKey,status:'موعد انجام'}));
  expenses.forEach(x=>rows.push({id:'expense:'+x.id,kind:'finance',title:x.title,detail:'هزینه ثبت‌شده',date:x.dateKey,amount:x.amount}));
  bills.forEach(x=>rows.push({id:'bill:'+x.id,kind:'finance',title:x.title,detail:x.note||'پرداخت و قبض',date:x.dueDateKey,status:x.paid?'پرداخت‌شده':'پرداخت‌نشده',done:x.paid,amount:x.amount}));
  meds.forEach(x=>rows.push({id:'med:'+x.id,kind:'health',title:x.name,detail:x.dosage|| (x.kind==='appointment'?'نوبت':'دارو'),date:x.time,status:x.enabled?'فعال':'غیرفعال'}));
  events.forEach(x=>rows.push({id:'event:'+x.id,kind:'events',title:x.title,detail:x.kind==='birthday'?'تولد':x.kind==='anniversary'?'سالگرد ازدواج':'مناسبت',date:`${x.jalaliYear?x.jalaliYear+'/' : ''}${x.jalaliMonth}/${x.jalaliDay}`}));
  notes.forEach(x=>rows.push({id:'note:'+x.id,kind:'notes',title:x.title,detail:x.value||'یادداشت'}));
  goals.forEach(x=>rows.push({id:'goal:'+x.id,kind:'plans',title:x.title,detail:'برنامه روز',date:x.dateKey,status:x.completed?'تکمیل‌شده':'در انتظار',done:x.completed}));
  schedules.filter(x=>x.enabled).forEach(x=>rows.push({id:'schedule:'+x.id,kind:'plans',title:x.title,detail:'یادآوری زمان‌بندی‌شده',date:x.time,status:x.days==='daily'?'هر روز':x.days==='weekdays'?'روزهای کاری':'آخر هفته'}));
  meals.filter(x=>x.lunch||x.dinner||x.ingredients).forEach(x=>rows.push({id:'meal:'+x.id,kind:'shopping',title:x.dayLabel,detail:[x.lunch&&'ناهار: '+x.lunch,x.dinner&&'شام: '+x.dinner,x.ingredients&&'مواد لازم: '+x.ingredients].filter(Boolean).join(' · ')}));
  return rows;
 },[shoppingItems,expenses,bills,meds,events,notes,packing,chores,goals,schedules,meals]);
 const visible=filter==='all'?entries:entries.filter(x=>x.kind===filter);
 const counts=useMemo(()=>({all:entries.length,shopping:entries.filter(x=>x.kind==='shopping').length,finance:entries.filter(x=>x.kind==='finance').length,health:entries.filter(x=>x.kind==='health').length,events:entries.filter(x=>x.kind==='events').length,notes:entries.filter(x=>x.kind==='notes').length,plans:entries.filter(x=>x.kind==='plans').length}),[entries]);
 return <section className="luxury-card p-4 sm:p-5 space-y-4">
  <div className="rounded-2xl border border-slate-100 dark:border-emerald-900/60 p-3 space-y-3">
   <div className="flex items-center justify-between gap-2"><h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white"><CalendarDays className="h-4 w-4 text-emerald-700"/>تقویم شمسی</h3><div className="flex items-center gap-2"><button type="button" aria-label="ماه قبل" onClick={()=>setCalendarAnchor(d=>new Date(d.getFullYear(),d.getMonth(),d.getDate()-35))} className="rounded-lg border p-1.5"><ChevronRight className="h-4 w-4"/></button><span className="min-w-28 text-center text-xs font-bold">{monthTitle}</span><button type="button" aria-label="ماه بعد" onClick={()=>setCalendarAnchor(d=>new Date(d.getFullYear(),d.getMonth(),d.getDate()+35))} className="rounded-lg border p-1.5"><ChevronLeft className="h-4 w-4"/></button></div></div>
   <div className="grid grid-cols-7 gap-1">{['ش','ی','د','س','چ','پ','ج'].map((d,i)=><span key={i} className="py-1 text-center text-[10px] text-slate-500">{d}</span>)}{cells.map((cell,i)=><span key={i} className={'flex min-h-8 items-center justify-center rounded-lg text-xs '+(cell.today?'bg-emerald-800 font-bold text-white':cell.inMonth?'bg-slate-50 text-slate-800 dark:bg-emerald-950/40 dark:text-slate-100':'text-slate-300 dark:text-slate-700')}>{new Intl.NumberFormat('fa-IR').format(cell.day)}</span>)}</div>
  </div>
  <form onSubmit={submitQuickAdd} className="rounded-2xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-950/20 p-4 space-y-3">
   <div className="flex items-center justify-between gap-2"><h3 className="font-extrabold text-sm text-slate-900 dark:text-white">ثبت مورد جدید</h3><span className="text-[11px] text-slate-500">ذخیره در فید یکپارچه</span></div>
   <label className="block space-y-1"><span className="text-xs font-bold">دسته‌بندی</span><select value={newKind} onChange={e=>setNewKind(e.target.value as QuickAddKind)} className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-emerald-900 bg-white dark:bg-slate-900 px-3 text-sm"><option value="shopping">خرید، خانه و سفر</option><option value="bill">قبض و پرداخت</option><option value="expense">هزینه و امور مالی</option><option value="med">دارو و سلامت</option><option value="event">مناسبت</option><option value="note">یادداشت</option></select></label>
   <label className="block space-y-1"><span className="text-xs font-bold">عنوان یا درخواست</span><input value={newTitle} onChange={e=>setNewTitle(e.target.value)} placeholder="مثلاً خرید شیر، پرداخت قبض برق…" className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-emerald-900 bg-white dark:bg-slate-900 px-3 text-sm"/></label>
   {newKind==='shopping'&&<label className="block space-y-1"><span className="text-xs font-bold">تعداد</span><input type="number" min="1" value={newQuantity} onChange={e=>setNewQuantity(e.target.value)} className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-emerald-900 bg-white dark:bg-slate-900 px-3 text-sm"/></label>}
   {(newKind==='bill'||newKind==='expense')&&<label className="block space-y-1"><span className="text-xs font-bold">مبلغ (تومان)</span><input type="number" min="0" value={newAmount} onChange={e=>setNewAmount(e.target.value)} placeholder="مبلغ را وارد کن" className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-emerald-900 bg-white dark:bg-slate-900 px-3 text-sm"/></label>}
   <label className="block space-y-1"><span className="text-xs font-bold">جزئیات بیشتر</span><textarea value={newDetail} onChange={e=>setNewDetail(e.target.value)} rows={2} placeholder="توضیحات، زمان یا یادداشت اختیاری…" className="w-full rounded-xl border border-slate-200 dark:border-emerald-900 bg-white dark:bg-slate-900 p-3 text-sm"/></label>
   {formError&&<p className="text-xs text-rose-600">{formError}</p>}
   <button type="submit" className="w-full min-h-11 rounded-xl bg-emerald-800 px-4 py-2 text-sm font-bold text-white">افزودن به فید من</button>
  </form>
  {onSendPartnerAlert&&<section className="rounded-2xl border border-amber-200 dark:border-emerald-900/60 bg-amber-50/50 dark:bg-emerald-950/20 p-4 space-y-3">
   <div className="flex items-start justify-between gap-3"><div><h3 className="flex items-center gap-2 text-sm font-extrabold text-slate-900 dark:text-white"><BellRing className="h-4 w-4 text-amber-600"/>اعلان صوتی و هشدار به گوشی دوم</h3><p className="mt-1 text-xs leading-6 text-slate-600 dark:text-slate-300">{isSpacePaired?'دو گوشی متصل هستند؛ هشدار برای گوشی '+partnerName+' ارسال می‌شود و در حالت صوتی، فهرست خرید با صدای فارسی خوانده خواهد شد.':'برای استفاده، ابتدا دو گوشی را در بخش همگام‌سازی و ابزارها با کد اتصال جفت کن.'}</p></div></div>
   {notifPermission==='default'&&onRequestNotificationPermission&&<button type="button" onClick={onRequestNotificationPermission} className="min-h-10 rounded-xl border border-amber-300 px-3 text-xs font-bold text-amber-800 dark:text-amber-300">فعال‌سازی مجوز اعلان</button>}
   <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
    <button type="button" onClick={()=>onSendPartnerAlert('alarm')} disabled={!isSpacePaired} className="min-h-11 rounded-xl border border-slate-200 dark:border-emerald-800 bg-white dark:bg-slate-900 px-3 text-xs font-bold disabled:opacity-40 flex items-center justify-center gap-2"><Volume2 className="h-4 w-4"/>آلارم صوتی</button>
    <button type="button" onClick={()=>onSendPartnerAlert('vibrate')} disabled={!isSpacePaired} className="min-h-11 rounded-xl border border-slate-200 dark:border-emerald-800 bg-white dark:bg-slate-900 px-3 text-xs font-bold disabled:opacity-40 flex items-center justify-center gap-2"><Smartphone className="h-4 w-4"/>فقط ویبره</button>
    <button type="button" onClick={()=>onSendPartnerAlert('both')} disabled={!isSpacePaired} className="min-h-11 rounded-xl bg-emerald-800 px-3 text-xs font-bold text-white disabled:opacity-40 flex items-center justify-center gap-2"><BellRing className="h-4 w-4"/>آلارم و ویبره</button>
   </div>
   <div className="flex flex-col gap-3 border-t border-amber-200/70 dark:border-emerald-900/60 pt-3 sm:flex-row sm:items-center sm:justify-between">
    {onToggleAutoAlertOnAdd&&<label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200"><input type="checkbox" checked={autoAlertOnAdd} onChange={e=>onToggleAutoAlertOnAdd(e.target.checked)} className="h-4 w-4 accent-emerald-700"/>ارسال خودکار هشدار با افزودن خرید</label>}
    {onTestLocalAlert&&<button type="button" onClick={()=>onTestLocalAlert('both')} className="min-h-10 rounded-xl border border-slate-200 dark:border-emerald-800 bg-white dark:bg-slate-900 px-3 text-xs font-bold">تست صدا و ویبره روی همین گوشی</button>}
   </div>
  </section>}
  <div className="flex items-center justify-between gap-3"><div><h2 className="text-lg font-extrabold text-slate-900 dark:text-white">همه موارد من</h2><p className="text-xs text-slate-500 dark:text-slate-400 mt-1">خرید، پرداخت، سلامت، مناسبت و برنامه‌ها در یک فهرست</p></div><span className="rounded-full bg-emerald-100 dark:bg-emerald-950 px-3 py-1 text-xs font-bold text-emerald-800 dark:text-emerald-300">{entries.length} مورد</span></div>
  <label className="block space-y-1"><span className="text-xs font-bold text-slate-600 dark:text-slate-300">نمایش دسته‌بندی</span><select value={filter} onChange={e=>setFilter(e.target.value as FeedKind)} className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-emerald-900 bg-white dark:bg-slate-900 px-3 text-sm"><option value="all">همه موارد · {counts.all}</option>{(['shopping','finance','health','events','notes','plans'] as Exclude<FeedKind,'all'>[]).map(k=><option key={k} value={k}>{kindLabel[k]} · {counts[k]}</option>)}</select></label>
  {visible.length===0?<p className="rounded-xl bg-slate-50 dark:bg-emerald-950/30 p-5 text-center text-sm text-slate-500">هنوز موردی در این دسته ثبت نشده است.</p>:<div className="space-y-2">{visible.map(entry=>{const Icon=kindIcon[entry.kind];return <article key={entry.id} className="flex items-start gap-3 rounded-xl border border-slate-100 dark:border-emerald-900/60 p-3"><div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/60 p-2 text-emerald-800 dark:text-emerald-300"><Icon className="w-4 h-4"/></div><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h3 className="text-sm font-bold text-slate-900 dark:text-white">{entry.title}</h3>{entry.status&&<span className={`text-[10px] rounded-full px-2 py-1 ${entry.done?'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300':'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'}`}>{entry.status}</span>}</div><p className="mt-1 text-xs leading-6 text-slate-500 dark:text-slate-400">{entry.detail}</p><div className="mt-1 flex flex-wrap gap-3 text-[11px] text-slate-500 dark:text-slate-400">{entry.date&&<span>{dateLabel(entry.date)}</span>}{entry.amount!==undefined&&<span>{new Intl.NumberFormat('fa-IR').format(entry.amount)} تومان</span>}{entry.quantity!==undefined&&<span>تعداد: {new Intl.NumberFormat('fa-IR').format(entry.quantity)}</span>}<span>{kindLabel[entry.kind]}</span></div></div></article>})}</div>}
 </section>;
};
