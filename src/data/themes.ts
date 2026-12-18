import type {HamsedaThemeId} from '../types/app';

export interface ThemeMeta {
  id: HamsedaThemeId;
  label: string;
  hint: string;
  isDark: boolean;
  accentColor: string;
  secondaryColor: string;
  bgPreview: string;
  themeColorMeta: string;
}

export const APP_THEMES: ThemeMeta[] = [
  {id:'emerald-pearl',label:'زمردی طلایی',hint:'پیش‌فرض · زمرد عمیق و طلای لوکس',isDark:true,accentColor:'#10B981',secondaryColor:'#D4AF37',bgPreview:'#04150F',themeColorMeta:'#04150F'},
  {id:'velvet-night',label:'مشکی طلایی',hint:'مشکی مات و طلای براق',isDark:true,accentColor:'#D4AF37',secondaryColor:'#8A6D1F',bgPreview:'#070707',themeColorMeta:'#070707'},
  {id:'plum-noir',label:'بنفش شب',hint:'بنفش عمیق و ارغوانی لوکس',isDark:true,accentColor:'#A855F7',secondaryColor:'#F472B6',bgPreview:'#12081F',themeColorMeta:'#12081F'},
  {id:'nordic-linen',label:'آبی اقیانوسی',hint:'سرمه‌ای اقیانوسی و فیروزه‌ای',isDark:true,accentColor:'#0EA5E9',secondaryColor:'#22D3EE',bgPreview:'#04121F',themeColorMeta:'#04121F'},
  {id:'espresso-sand',label:'روشن مینیمال',hint:'روشن، ساده و خوانا برای روز',isDark:false,accentColor:'#0B6B53',secondaryColor:'#B48A3E',bgPreview:'#F7F7F4',themeColorMeta:'#F7F7F4'},
];

export const DARK_THEME_IDS: ReadonlySet<string> = new Set(
  APP_THEMES.filter((t) => t.isDark).map((t) => t.id)
);

const LEGACY_THEME_MAP: Record<string, HamsedaThemeId> = {
  light: 'emerald-pearl',
  'ivory-champagne': 'espresso-sand',
  'arctic-silver': 'nordic-linen',
  dark: 'velvet-night',
  'obsidian-gold': 'velvet-night',
  'royal-navy': 'velvet-night',
  graphite: 'velvet-night',
  'midnight-purple': 'plum-noir',
  'rose-sakura': 'espresso-sand',
};

export function normalizeThemeId(raw: unknown): HamsedaThemeId {
  if (typeof raw === 'string') {
    const found = APP_THEMES.find((t) => t.id === raw);
    if (found) return found.id;
    if (LEGACY_THEME_MAP[raw]) return LEGACY_THEME_MAP[raw];
  }
  return 'emerald-pearl';
}

export function getThemeMeta(id: HamsedaThemeId): ThemeMeta {
  return APP_THEMES.find((t) => t.id === id) ?? APP_THEMES[0];
}
