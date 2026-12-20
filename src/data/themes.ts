import type {HamsedaThemeId, RefighoColorMode} from '../types/app';

/**
 * هویت یگانه رفیقو — هم‌رنگ آیکن برنامه
 * آبی عمیق، فیروزه‌ای و کهربایی؛ ظاهر چندبعدی حرفه‌ای، نه یک تم قابل انتخاب.
 * هیچ انتخاب‌گر تم و هیچ تم دیگری در برنامه وجود ندارد.
 */
export const SIGNATURE_THEME_ID: HamsedaThemeId = 'refigho-signature';
export const SIGNATURE_THEME_COLOR = '#04122E';
export const DAY_THEME_COLOR = '#EAF4FF';

/** مقدار نامعتبر یا قدیمی = شب، همان ظاهر تأییدشده فعلی. */
export function normalizeColorMode(raw?: unknown): RefighoColorMode {
  return raw === 'day' ? 'day' : 'night';
}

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

export const SIGNATURE_THEME: ThemeMeta = {
  id: SIGNATURE_THEME_ID,
  label: 'هویت رفیقو',
  hint: 'هویت یگانه رفیقو',
  isDark: true,
  accentColor: '#FF9A1F',
  secondaryColor: '#00D5C8',
  bgPreview: SIGNATURE_THEME_COLOR,
  themeColorMeta: SIGNATURE_THEME_COLOR,
};

/** مقدارهای قدیمی هرچه باشند، به هویت یگانه تبدیل می‌شوند. */
export function normalizeThemeId(_raw?: unknown): HamsedaThemeId {
  return SIGNATURE_THEME_ID;
}

export function getThemeMeta(_id?: HamsedaThemeId): ThemeMeta {
  return SIGNATURE_THEME;
}
