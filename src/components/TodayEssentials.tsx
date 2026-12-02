import React, {useEffect, useState} from 'react';
import {Clock3, Cloud, CloudDrizzle, CloudRain, CloudSnow, MapPin, Search, Sun, Trash2} from 'lucide-react';
import {toPersianDigits} from '../data/persianLibrary';
import {getCurrentLocationNative, isNativeAndroid} from '../services/nativeAndroidBridge';

type Place={name:string;country?:string;latitude:number;longitude:number;timezone?:string};
type Current={temperature_2m:number;apparent_temperature:number;relative_humidity_2m:number;wind_speed_10m:number;weather_code:number;is_day:number};
const fa=(v:number)=>toPersianDigits(Math.round(v));
function weatherMeta(code:number){if(code===0)return {label:'آفتابی',Icon:Sun};if(code<=3)return {label:code===3?'ابری':'نیمه‌ابری',Icon:Cloud};if(code<=48)return {label:'مه‌آلود',Icon:Cloud};if(code<=57)return {label:'بارش سبک',Icon:CloudDrizzle};if(code<=67||code>=80&&code<=82||code>=95)return {label:'بارانی',Icon:CloudRain};if(code<=77||code>=85&&code<=86)return {label:'برفی',Icon:CloudSnow};return {label:'وضعیت هوا',Icon:Cloud};}
async function fetchCurrentWeather(latitude:number,longitude:number){const r=await fetch('https://api.open-meteo.com/v1/forecast?latitude='+latitude+'&longitude='+longitude+'&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day&timezone=auto');if(!r.ok)throw new Error('دریافت آب‌وهوا ناموفق بود.');const data=await r.json();return data.current as Current;}
export const TodayEssentials:React.FC=()=>{
 const [now,setNow]=useState(new Date());
 const [city,setCity]=useState('');
 const [place,setPlace]=useState<Place|null>(null);
 const [weather,setWeather]=useState<Current|null>(null);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [clockInput,setClockInput]=useState('');
 const [clocks,setClocks]=useState<Place[]>([]);
 const [clockResults,setClockResults]=useState<Place[]>([]);
 useEffect(()=>{const id=window.setInterval(()=>setNow(new Date()),30000);return()=>window.clearInterval(id);},[]);
 const findPlace=async(q:string)=>{const r=await fetch('https://geocoding-api.open-meteo.com/v1/search?name='+encodeURIComponent(q)+'&count=10&language=fa&format=json');if(!r.ok)throw new Error('جست‌وجوی شهر ناموفق بود.');const data=await r.json();const found=(data.results??[]) as Place[];return found.find(x=>x.timezone)||found[0]||null;};
 const searchWeather=async()=>{if(!city.trim())return;setBusy(true);setError('');try{const found=await findPlace(city.trim());if(!found)throw new Error('شهر پیدا نشد؛ نام شهر را دقیق‌تر بنویس.');const current=await fetchCurrentWeather(found.latitude,found.longitude);setPlace(found);setWeather(current);}catch(e){setError(e instanceof Error?e.message:'خطا در دریافت اطلاعات');}finally{setBusy(false);}};
 const useMyLocation=async()=>{
  setBusy(true);setError('');
  try{
   let latitude:number,longitude:number;
   if(isNativeAndroid()){
    const position=await getCurrentLocationNative();
    if(!position)throw new Error('سرویس موقعیت مکانی در دسترس نیست.');
    latitude=position.latitude;longitude=position.longitude;
   }else{
    if(!navigator.geolocation)throw new Error('موقعیت مکانی در این دستگاه در دسترس نیست.');
    const position=await new Promise<GeolocationPosition>((resolve,reject)=>navigator.geolocation.getCurrentPosition(resolve,reject,{enableHighAccuracy:true,timeout:15000,maximumAge:120000}));
    latitude=position.coords.latitude;longitude=position.coords.longitude;
   }
   const current=await fetchCurrentWeather(latitude,longitude);
   setPlace({name:'موقعیت فعلی من',latitude,longitude});setWeather(current);setCity('');
  }catch(e){
   const message=e instanceof Error?e.message:'دریافت موقعیت مکانی ناموفق بود.';
   setError(message.includes('LOCATION_PERMISSION_REQUIRED')||message.includes('مجوز')?message+' اگر پنجره مجوز ظاهر شد، گزینه هنگام استفاده از برنامه را انتخاب کن و دوباره بزن.':'موقعیت پیدا نشد: '+message);
  }finally{setBusy(false);}
 };
 const addClock=async()=>{
  if(!clockInput.trim())return;
  setBusy(true);setError('');setClockResults([]);
  try{
   const raw=clockInput.trim();
   const isUs=/^(آمریکا|امریکا|usa|u\.s\.a\.?|united states|ایالات متحده)$/i.test(raw);
   const queries=isUs?['New York','Los Angeles','Chicago','Washington']: [raw];
   const all:Place[]=[];
   for(const q of queries){
    const r=await fetch('https://geocoding-api.open-meteo.com/v1/search?name='+encodeURIComponent(q)+'&count=5&language=en&format=json');
    if(!r.ok)continue;
    const data=await r.json();
    for(const item of (data.results??[]) as Place[])if(item.timezone&&!all.some(x=>x.timezone===item.timezone))all.push(item);
   }
   if(!all.length)throw new Error('شهر یا منطقه زمانی پیدا نشد؛ نام یک شهر مثل نیویورک را وارد کن.');
   if(all.length===1){setClocks(old=>old.some(x=>x.timezone===all[0].timezone)?old:[...old,all[0]]);setClockInput('');}
   else setClockResults(all);
  }catch(e){setError(e instanceof Error?e.message:'جست‌وجو ناموفق بود.');}
  finally{setBusy(false);}
 }
 const meta=weather?weatherMeta(weather.weather_code):null;const WeatherIcon=meta?.Icon??Cloud;
 const deviceTime=new Intl.DateTimeFormat('fa-IR',{hour:'2-digit',minute:'2-digit',hour12:false}).format(now);
 return <div className="space-y-4">
  <section className="luxury-card p-5 space-y-4">
   <div className="flex items-center justify-between gap-2"><h2 className="font-bold flex items-center gap-2 text-slate-900 dark:text-white"><Cloud className="w-5 h-5 text-sky-600"/>آب‌وهوای من</h2>{weather&&<button type="button" onClick={()=>{setWeather(null);setPlace(null);setError('');}} className="inline-flex items-center gap-1 rounded-lg px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"><Trash2 className="w-4 h-4"/>حذف آب‌وهوا</button>}</div>
   <form onSubmit={e=>{e.preventDefault();void searchWeather();}} className="flex flex-wrap gap-2"><input value={city} onChange={e=>setCity(e.target.value)} placeholder="نام شهر برای نمایش آب‌وهوا" className="min-w-0 flex-1 min-h-11 px-3 rounded-xl border border-slate-200 dark:border-emerald-900 bg-transparent text-sm"/><button type="submit" disabled={busy||!city.trim()} aria-label="جست‌وجوی شهر" className="px-4 rounded-xl bg-emerald-800 text-white disabled:opacity-50"><Search className="w-4 h-4"/></button><button type="button" disabled={busy} onClick={useMyLocation} className="inline-flex items-center gap-2 px-3 rounded-xl border border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-200 text-xs font-bold disabled:opacity-50"><MapPin className="w-4 h-4"/>موقعیت من</button></form>
   {busy&&<p className="text-xs text-slate-500">در حال دریافت اطلاعات…</p>}{error&&<p className="text-xs text-rose-600">{error}</p>}
   {weather&&place&&meta&&<div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-sky-500 via-cyan-600 to-blue-800 p-5 text-white shadow-lg"><div className="absolute -left-8 -top-10 h-36 w-36 rounded-full bg-white/10 blur-2xl"/><div className="relative flex items-start justify-between gap-3"><div><div className="text-base font-extrabold">{place.name}{place.country?', '+place.country:''}</div><div className="mt-1 text-sm text-white/80">{meta.label}</div></div><div className="rounded-2xl bg-white/15 p-3 backdrop-blur-sm"><WeatherIcon className="h-10 w-10"/></div></div><div className="relative mt-3 flex items-end gap-2"><strong className="text-6xl font-black tracking-tight">{fa(weather.temperature_2m)}°</strong><span className="mb-2 text-sm text-white/80">دمای فعلی</span></div><div className="relative mt-5 grid grid-cols-3 gap-2 border-t border-white/20 pt-4 text-center"><div><div className="text-xs text-white/70">حس می‌شود</div><strong className="mt-1 block text-sm">{fa(weather.apparent_temperature)}°</strong></div><div><div className="text-xs text-white/70">رطوبت</div><strong className="mt-1 block text-sm">{fa(weather.relative_humidity_2m)}٪</strong></div><div><div className="text-xs text-white/70">سرعت باد</div><strong className="mt-1 block text-sm">{fa(weather.wind_speed_10m)} km/h</strong></div></div></div>}
   {!weather&&!busy&&<p className="rounded-2xl bg-sky-50 dark:bg-sky-950/30 p-4 text-center text-sm text-slate-500 dark:text-slate-300">برای دیدن وضعیت هوا، شهر را جست‌وجو کن یا موقعیت مکانی‌ات را انتخاب کن.</p>}
  </section>
  <section className="luxury-card p-5 space-y-3">
   <h2 className="font-bold flex items-center gap-2 text-slate-900 dark:text-white"><Clock3 className="w-5 h-5 text-amber-600"/>ساعت شهرها</h2>
   <div className="flex items-center justify-between rounded-xl bg-slate-50 dark:bg-emerald-950/30 p-3"><span className="text-sm">ساعت گوشی</span><strong className="text-xl tabular-nums" dir="ltr">{deviceTime}</strong></div>
   <form onSubmit={e=>{e.preventDefault();void addClock();}} className="flex gap-2"><input value={clockInput} onChange={e=>setClockInput(e.target.value)} placeholder="افزودن شهر یا کشور" className="min-w-0 flex-1 min-h-11 px-3 rounded-xl border border-slate-200 dark:border-emerald-900 bg-transparent text-sm"/><button type="submit" disabled={busy||!clockInput.trim()} className="px-4 rounded-xl bg-emerald-800 text-white disabled:opacity-50"><MapPin className="w-4 h-4"/></button></form>
   {clockResults.length>0&&<div className="space-y-2 rounded-xl border border-emerald-200 dark:border-emerald-900 p-3"><p className="text-xs font-bold">شهر را انتخاب کن تا ساعتش اضافه شود:</p>{clockResults.map(p=><button key={p.timezone} type="button" onClick={()=>{setClocks(old=>old.some(x=>x.timezone===p.timezone)?old:[...old,p]);setClockResults([]);setClockInput('');}} className="flex w-full items-center justify-between rounded-lg bg-slate-50 dark:bg-emerald-950/40 p-3 text-right text-sm"><span>{p.name}{p.country?', '+p.country:''}</span><span className="text-xs text-emerald-700">افزودن</span></button>)}</div>}
   {clocks.map(p=><div key={p.timezone} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-emerald-900 p-3"><span className="min-w-0 flex-1 text-sm">{p.name}{p.country?', '+p.country:''}</span><strong className="text-xl tabular-nums" dir="ltr">{new Intl.DateTimeFormat('fa-IR',{hour:'2-digit',minute:'2-digit',hour12:false,timeZone:p.timezone}).format(now)}</strong><button type="button" onClick={()=>setClocks(old=>old.filter(x=>x.timezone!==p.timezone))} aria-label={'حذف ساعت '+p.name} className="rounded-lg p-2 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"><Trash2 className="w-4 h-4"/></button></div>)}
  </section>
 </div>;
};
