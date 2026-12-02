import React, {useEffect, useMemo, useState} from 'react';
import {CalendarDays, Clock3, Cloud, CloudDrizzle, CloudRain, CloudSnow, MapPin, Search, Sun} from 'lucide-react';
import {toPersianDigits} from '../data/persianLibrary';

type Place={name:string;country?:string;latitude:number;longitude:number;timezone?:string};
type Current={temperature_2m:number;apparent_temperature:number;relative_humidity_2m:number;wind_speed_10m:number;weather_code:number;is_day:number};
const fa=(v:number)=>toPersianDigits(Math.round(v));
function jalali(date:Date){const p=new Intl.DateTimeFormat('en-US-u-ca-persian',{year:'numeric',month:'numeric',day:'numeric'}).formatToParts(date);return {y:Number(p.find(x=>x.type==='year')?.value),m:Number(p.find(x=>x.type==='month')?.value),d:Number(p.find(x=>x.type==='day')?.value)};}
function makeCells(anchor:Date){const p=jalali(anchor);const first=new Date(anchor);first.setDate(first.getDate()-p.d+1);first.setDate(first.getDate()-((first.getDay()+1)%7));return Array.from({length:42},(_,i)=>{const date=new Date(first);date.setDate(first.getDate()+i);const v=jalali(date);return {day:v.d,inMonth:v.y===p.y&&v.m===p.m,today:date.toDateString()===new Date().toDateString()};});}
function weatherMeta(code:number,day:number){if(code===0)return {label:'آفتابی',Icon:Sun};if(code<=3)return {label:code===3?'ابری':'نیمه‌ابری',Icon:Cloud};if(code<=48)return {label:'مه‌آلود',Icon:Cloud};if(code<=57)return {label:'بارش سبک',Icon:CloudDrizzle};if(code<=67||code>=80&&code<=82||code>=95)return {label:'بارانی',Icon:CloudRain};if(code<=77||code>=85&&code<=86)return {label:'برفی',Icon:CloudSnow};return {label:day?'وضعیت هوا':'شب',Icon:Cloud};}
export const TodayEssentials:React.FC=()=>{
 const [anchor,setAnchor]=useState(new Date());const [now,setNow]=useState(new Date());
 const [city,setCity]=useState('گلبهار مشهد');const [place,setPlace]=useState<Place|null>(null);const [weather,setWeather]=useState<Current|null>(null);const [busy,setBusy]=useState(false);const [error,setError]=useState('');
 const [clockInput,setClockInput]=useState('');const [clocks,setClocks]=useState<Place[]>([]);
 useEffect(()=>{const id=window.setInterval(()=>setNow(new Date()),30000);return()=>window.clearInterval(id);},[]);
 const cells=useMemo(()=>makeCells(anchor),[anchor]);const month=new Intl.DateTimeFormat('fa-IR-u-ca-persian',{month:'long',year:'numeric'}).format(anchor);
 const weekdays=['ش','ی','د','س','چ','پ','ج'];
 const findPlace=async(q:string)=>{const r=await fetch('https://geocoding-api.open-meteo.com/v1/search?name='+encodeURIComponent(q)+'&count=10&language=fa&format=json');if(!r.ok)throw new Error('جست‌وجوی شهر ناموفق بود.');const data=await r.json();const found=(data.results??[]) as Place[];return found.find(x=>x.timezone)||found[0]||null;};
 const searchWeather=async()=>{if(!city.trim())return;setBusy(true);setError('');try{const found=await findPlace(city.trim());if(!found)throw new Error('شهر پیدا نشد؛ نام شهر یا کشور را دقیق‌تر بنویس.');const r=await fetch('https://api.open-meteo.com/v1/forecast?latitude='+found.latitude+'&longitude='+found.longitude+'&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day&timezone=auto');if(!r.ok)throw new Error('دریافت آب‌وهوا ناموفق بود.');const data=await r.json();setPlace(found);setWeather(data.current as Current);}catch(e){setError(e instanceof Error?e.message:'خطا در دریافت اطلاعات');}finally{setBusy(false);}};
 const addClock=async()=>{if(!clockInput.trim())return;setBusy(true);setError('');try{const found=await findPlace(clockInput.trim());if(!found?.timezone)throw new Error('منطقه زمانی شهر پیدا نشد.');setClocks(old=>old.some(x=>x.timezone===found.timezone)?old:[...old,found]);setClockInput('');}catch(e){setError(e instanceof Error?e.message:'جست‌وجو ناموفق بود.');}finally{setBusy(false);}};
 const meta=weather?weatherMeta(weather.weather_code,weather.is_day):null;const WeatherIcon=meta?.Icon??Cloud;
 const deviceTime=new Intl.DateTimeFormat('fa-IR',{hour:'2-digit',minute:'2-digit',hour12:false}).format(now);
 return <div className="space-y-4">
  <section className="luxury-card p-5 space-y-4">
   <div className="flex items-center justify-between gap-2"><h2 className="font-bold flex items-center gap-2 text-slate-900 dark:text-white"><CalendarDays className="w-5 h-5 text-emerald-700"/>تقویم شمسی</h2><div className="flex gap-1"><button type="button" onClick={()=>setAnchor(new Date())} className="px-3 py-2 rounded-lg border text-xs">امروز</button><button type="button" aria-label="ماه قبل" onClick={()=>setAnchor(d=>new Date(d.getFullYear(),d.getMonth(),d.getDate()-35))} className="px-3 py-2 rounded-lg border">‹</button><button type="button" aria-label="ماه بعد" onClick={()=>setAnchor(d=>new Date(d.getFullYear(),d.getMonth(),d.getDate()+35))} className="px-3 py-2 rounded-lg border">›</button></div></div>
   <div className="text-center font-bold text-emerald-800 dark:text-amber-300">{month}</div>
   <div className="grid grid-cols-7 gap-1">{weekdays.map((d,i)=><div key={i} className="text-center text-xs text-slate-500 py-1">{d}</div>)}{cells.map((c,i)=><div key={i} className={'min-h-10 rounded-lg flex items-center justify-center text-sm '+(c.today?'bg-emerald-800 text-white font-bold':c.inMonth?'bg-slate-50 dark:bg-emerald-950/30 text-slate-800 dark:text-slate-100':'text-slate-300 dark:text-slate-600')}>{fa(c.day)}</div>)}</div>
   <p className="text-[11px] text-slate-500">تقویم شمسی با تاریخ دستگاه هماهنگ است.</p>
  </section>
  <section className="luxury-card p-5 space-y-3">
   <h2 className="font-bold flex items-center gap-2 text-slate-900 dark:text-white"><Cloud className="w-5 h-5 text-sky-600"/>گزارش آب‌وهوا</h2>
   <form onSubmit={e=>{e.preventDefault();void searchWeather();}} className="flex gap-2"><input value={city} onChange={e=>setCity(e.target.value)} placeholder="نام شهر یا کشور" className="min-w-0 flex-1 min-h-11 px-3 rounded-xl border border-slate-200 dark:border-emerald-900 bg-transparent text-sm"/><button disabled={busy} className="px-4 rounded-xl bg-emerald-800 text-white disabled:opacity-50"><Search className="w-4 h-4"/></button></form>
   {busy&&<p className="text-xs text-slate-500">در حال جست‌وجو…</p>}{error&&<p className="text-xs text-rose-600">{error}</p>}
   {weather&&place&&meta&&<div className="rounded-2xl bg-sky-50 dark:bg-sky-950/30 p-4 space-y-3"><div className="flex justify-between items-center"><div><div className="font-bold">{place.name}{place.country?', '+place.country:''}</div><div className="text-sm text-slate-600 dark:text-slate-300">{meta.label}</div></div><WeatherIcon className="w-10 h-10 text-sky-600"/></div><div className="text-3xl font-extrabold">{fa(weather.temperature_2m)}°</div><div className="grid grid-cols-3 gap-2 text-xs text-slate-600 dark:text-slate-300"><span>حسّی {fa(weather.apparent_temperature)}°</span><span>رطوبت {fa(weather.relative_humidity_2m)}٪</span><span>باد {fa(weather.wind_speed_10m)} km/h</span></div></div>}
  </section>
  <section className="luxury-card p-5 space-y-3">
   <h2 className="font-bold flex items-center gap-2 text-slate-900 dark:text-white"><Clock3 className="w-5 h-5 text-amber-600"/>اختلاف ساعت</h2>
   <div className="flex items-center justify-between rounded-xl bg-slate-50 dark:bg-emerald-950/30 p-3"><span className="text-sm">ساعت گوشی</span><strong className="text-xl tabular-nums" dir="ltr">{deviceTime}</strong></div>
   <form onSubmit={e=>{e.preventDefault();void addClock();}} className="flex gap-2"><input value={clockInput} onChange={e=>setClockInput(e.target.value)} placeholder="افزودن شهر یا کشور" className="min-w-0 flex-1 min-h-11 px-3 rounded-xl border border-slate-200 dark:border-emerald-900 bg-transparent text-sm"/><button disabled={busy} className="px-4 rounded-xl bg-emerald-800 text-white disabled:opacity-50"><MapPin className="w-4 h-4"/></button></form>
   {clocks.map(p=><div key={p.timezone} className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-emerald-900 p-3"><span className="text-sm">{p.name}{p.country?', '+p.country:''}</span><strong className="text-xl tabular-nums" dir="ltr">{new Intl.DateTimeFormat('fa-IR',{hour:'2-digit',minute:'2-digit',hour12:false,timeZone:p.timezone}).format(now)}</strong></div>)}
   <p className="text-[11px] text-slate-500">ساعت شهرها بر اساس منطقه زمانی رسمی محاسبه می‌شود.</p>
  </section>
 </div>;
};
