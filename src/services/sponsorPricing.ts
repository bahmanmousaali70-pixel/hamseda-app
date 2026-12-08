import type {SponsorPackageTier} from '../types/app';

export type SponsorPricing = Record<SponsorPackageTier, number>;

export const DEFAULT_SPONSOR_PRICING: SponsorPricing = {
  starter: 149000,
  standard: 590000,
  featured: 990000,
  exclusive: 1790000,
};

const SPONSOR_PRICING_STORAGE_KEY = 'refigho_sponsor_pricing_v1';

export function formatSponsorPriceLabel(amount: number): string {
  return `${Math.max(0, Math.round(amount)).toLocaleString('fa-IR')} تومان`;
}

function normalizeSponsorPricing(value: unknown): SponsorPricing {
  const raw = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const result = {...DEFAULT_SPONSOR_PRICING};
  (Object.keys(result) as SponsorPackageTier[]).forEach((tier) => {
    const amount = Number(raw[tier]);
    if (Number.isFinite(amount) && amount >= 1000 && amount <= 1000000000) {
      result[tier] = Math.round(amount);
    }
  });
  return result;
}

export async function loadSponsorPricing(): Promise<SponsorPricing> {
  try {
    const raw = localStorage.getItem(SPONSOR_PRICING_STORAGE_KEY);
    return raw ? normalizeSponsorPricing(JSON.parse(raw)) : {...DEFAULT_SPONSOR_PRICING};
  } catch {
    return {...DEFAULT_SPONSOR_PRICING};
  }
}

/** Local-only reference prices. Checkout always uses the price returned by Myket. */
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
