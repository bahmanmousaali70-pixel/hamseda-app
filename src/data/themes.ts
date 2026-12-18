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
  {id:'emerald-pearl',label:'فضای عمیق',hint:'پیش‌فرض · سرمه‌ای کیهانی، فیروزه و بنفش نئونی',isDark:true,accentColor:'#22D3EE',secondaryColor:'#8B5CF6',bgPreview:'#070B18',themeColorMeta:'#070B18'},
  {id:'velvet-night',label:'یاقوت شب',hint:'شرابی عمیق، یاقوت و کهربا',isDark:true,accentColor:'#F43F5E',secondaryColor:'#FFB25E',bgPreview:'#160A12',themeColorMeta:'#160A12'},
  {id:'plum-noir',label:'بنفش و نعنایی',hint:'بنفش مخملی با نعنایی تازه',isDark:true,accentColor:'#8B5CF6',secondaryColor:'#6EE7B7',bgPreview:'#100B24',themeColorMeta:'#100B24'},
  {id:'nordic-linen',label:'آبی کاشی',hint:'کبالت کاشی ایرانی و مرجان',isDark:true,accentColor:'#38BDF8',secondaryColor:'#FB7185',bgPreview:'#06182E',themeColorMeta:'#06182E'},
  {id:'espresso-sand',label:'مروارید روشن',hint:'روشن و تمیز، نیلی و بنفش ملایم',isDark:false,accentColor:'#4F46E5',secondaryColor:'#A855F7',bgPreview:'#F6F7FB',themeColorMeta:'#F6F7FB'},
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
