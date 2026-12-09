import type {SponsorPackageTier} from '../types/app';

export interface SponsorTariff {
  price: number;
  durationDays: number;
  displayTitle: string;
}

export type SponsorPricing = Record<SponsorPackageTier, SponsorTariff>;

export const DEFAULT_SPONSOR_PRICING: SponsorPricing = {
  starter: {price: 149000, durationDays: 1, displayTitle: 'طرح شروع'},
  standard: {price: 590000, durationDays: 7, displayTitle: 'طرح استاندارد'},
  featured: {price: 990000, durationDays: 14, displayTitle: 'طرح ویژه'},
  exclusive: {price: 1790000, durationDays: 30, displayTitle: 'اسپانسر انحصاری'},
};

const SPONSOR_PRICING_STORAGE_KEY = 'refigho_sponsor_pricing_v2';

export function formatSponsorPriceLabel(amount: number): string {
  return `${Math.max(0, Math.round(amount)).toLocaleString('fa-IR')} تومان`;
}

function normalizeSponsorPricing(value: unknown): SponsorPricing {
  const raw = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const result = {...DEFAULT_SPONSOR_PRICING};
  (Object.keys(result) as SponsorPackageTier[]).forEach((tier) => {
    const entry = raw[tier];
    // Migrate older locally saved price-only tariffs without losing their prices.
    if (typeof entry === 'number') {
      if (Number.isFinite(entry) && entry >= 1000 && entry <= 1000000000) {
        result[tier] = {...result[tier], price: Math.round(entry)};
      }
      return;
    }
    if (!entry || typeof entry !== 'object') return;
    const item = entry as Record<string, unknown>;
    const price = Number(item.price);
    const days = Number(item.durationDays);
    result[tier] = {
      price: Number.isFinite(price) && price >= 1000 && price <= 1000000000
        ? Math.round(price) : result[tier].price,
      durationDays: Number.isFinite(days) && days >= 0 && days <= 365
        ? Math.round(days) : result[tier].durationDays,
      displayTitle: typeof item.displayTitle === 'string' && item.displayTitle.trim()
        ? item.displayTitle.trim().slice(0, 60) : result[tier].displayTitle,
    };
  });
  return result;
}

export async function loadSponsorPricing(): Promise<SponsorPricing> {
  try {
    const raw = localStorage.getItem(SPONSOR_PRICING_STORAGE_KEY);
    if (raw) return normalizeSponsorPricing(JSON.parse(raw));
    const legacyRaw = localStorage.getItem('refigho_sponsor_pricing_v1');
    if (legacyRaw) {
      const migrated = normalizeSponsorPricing(JSON.parse(legacyRaw));
      localStorage.setItem(SPONSOR_PRICING_STORAGE_KEY, JSON.stringify(migrated));
      return migrated;
    }
    return {...DEFAULT_SPONSOR_PRICING};
  } catch {
    return {...DEFAULT_SPONSOR_PRICING};
  }
}

/** Local-only reference tariffs. Myket checkout still uses the actual Myket product price. */
export function subscribeSponsorPricing(
  onUpdate: (pricing: SponsorPricing) => void,
  _onError: (message: string) => void
): () => void {
  void loadSponsorPricing().then(onUpdate);
  const onLocalUpdate = (event: Event) => {
    const detail = (event as CustomEvent<SponsorPricing>).detail;
    if (detail) onUpdate(normalizeSponsorPricing(detail));
  };
  window.addEventListener('refigho:sponsor-pricing', onLocalUpdate);
  return () => window.removeEventListener('refigho:sponsor-pricing', onLocalUpdate);
}

export async function saveSponsorPricing(prices: SponsorPricing): Promise<void> {
  const normalized = normalizeSponsorPricing(prices);
  try {
    localStorage.setItem(SPONSOR_PRICING_STORAGE_KEY, JSON.stringify(normalized));
    window.dispatchEvent(new CustomEvent('refigho:sponsor-pricing', {detail: normalized}));
  } catch {
    throw new Error('ذخیره تعرفه روی این دستگاه امکان‌پذیر نشد.');
  }
}
