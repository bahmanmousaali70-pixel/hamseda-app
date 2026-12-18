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
  {id:'velvet-night',label:'مشکی طلایی',hint:'مشکی مات، طلای شامپاینی و ستاره',isDark:true,accentColor:'#D4AF37',secondaryColor:'#F0D98C',bgPreview:'#050505',themeColorMeta:'#050505'},
  {id:'plum-noir',label:'سحابی بنفش',hint:'بنفش عمیق، سرخابی و صورتی نئونی',isDark:true,accentColor:'#D946EF',secondaryColor:'#EC4899',bgPreview:'#0D0618',themeColorMeta:'#0D0618'},
  {id:'nordic-linen',label:'اقیانوس فضایی',hint:'آبی عمیق، فیروزه یخی و نیلی',isDark:true,accentColor:'#38BDF8',secondaryColor:'#FB7185',bgPreview:'#06182E',themeColorMeta:'#06182E'},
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
