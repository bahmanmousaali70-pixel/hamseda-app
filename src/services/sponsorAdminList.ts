import type {SponsorAdItem} from '../types/app';

export type SponsorAdStatus = 'live' | 'pending' | 'finished';
export type SponsorAdStatusFilter = 'all' | SponsorAdStatus;
export type SponsorAdSortKey = 'newest' | 'endingSoon' | 'mostClicks' | 'mostImpressions' | 'priority';

export const SPONSOR_AD_STATUS_LABELS: Record<SponsorAdStatus, string> = {
  live: 'در حال پخش',
  pending: 'در انتظار',
  finished: 'تمام‌شده',
};

export function getSponsorAdStatus(ad: SponsorAdItem, now = Date.now()): SponsorAdStatus {
  if (ad.expiresAt && ad.expiresAt > 0 && ad.expiresAt <= now) return 'finished';
  const hasDestination = ad.rewarded
    ? Boolean((ad.mediaUrl || ad.imageUrl || '').trim())
    : Boolean((ad.linkUrl || '').trim());
  return ad.active && hasDestination ? 'live' : 'pending';
}

export function getSponsorAdDaysRemaining(ad: SponsorAdItem, now = Date.now()): number | null {
  if (!ad.expiresAt || ad.expiresAt <= 0) return null;
  return Math.ceil((ad.expiresAt - now) / 86400000);
}

/** 0..100 percent of the contract period already elapsed, null when unknown. */
export function getSponsorAdElapsedPercent(ad: SponsorAdItem, now = Date.now()): number | null {
  if (!ad.expiresAt || ad.expiresAt <= 0) return null;
  const start = ad.createdAt && ad.createdAt > 0
    ? ad.createdAt
    : (ad.durationDays ? ad.expiresAt - ad.durationDays * 86400000 : 0);
  if (!start || ad.expiresAt <= start) return null;
  const pct = ((now - start) / (ad.expiresAt - start)) * 100;
  return Math.max(0, Math.min(100, Math.round(pct)));
}

function normalizeSearchText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[\u064b-\u0652]/g, '')
    .trim();
}

export function filterSponsorAds(
  ads: SponsorAdItem[],
  filter: SponsorAdStatusFilter,
  query: string,
  now = Date.now()
): SponsorAdItem[] {
  const q = normalizeSearchText(query);
  return ads.filter((ad) => {
    if (filter !== 'all' && getSponsorAdStatus(ad, now) !== filter) return false;
    if (!q) return true;
    const haystack = normalizeSearchText(
      [ad.title, ad.description, ad.brandLabel || '', ad.linkUrl || ''].join(' ')
    );
    return q.split(/\s+/).every((part) => haystack.includes(part));
  });
}

export function sortSponsorAds(ads: SponsorAdItem[], sortKey: SponsorAdSortKey): SponsorAdItem[] {
  const list = [...ads];
  switch (sortKey) {
    case 'endingSoon':
      return list.sort((a, b) => {
        const ea = a.expiresAt && a.expiresAt > 0 ? a.expiresAt : Number.POSITIVE_INFINITY;
        const eb = b.expiresAt && b.expiresAt > 0 ? b.expiresAt : Number.POSITIVE_INFINITY;
        return ea - eb;
      });
    case 'mostClicks':
      return list.sort((a, b) => b.clicks - a.clicks);
    case 'mostImpressions':
      return list.sort((a, b) => b.impressions - a.impressions);
    case 'priority':
      return list.sort((a, b) => (b.priority ?? 5) - (a.priority ?? 5));
    case 'newest':
    default:
      return list.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
  }
}

export interface SponsorAdminSummary {
  total: number;
  live: number;
  pending: number;
  finished: number;
  impressions: number;
  clicks: number;
  ctrPercent: number;
}

export function summarizeSponsorAds(ads: SponsorAdItem[], now = Date.now()): SponsorAdminSummary {
  const summary: SponsorAdminSummary = {
    total: ads.length, live: 0, pending: 0, finished: 0,
    impressions: 0, clicks: 0, ctrPercent: 0,
  };
  for (const ad of ads) {
    summary[getSponsorAdStatus(ad, now)] += 1;
    summary.impressions += ad.impressions || 0;
    summary.clicks += ad.clicks || 0;
  }
  summary.ctrPercent = summary.impressions > 0
    ? Math.round((summary.clicks / summary.impressions) * 1000) / 10
    : 0;
  return summary;
}
