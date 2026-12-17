import type { PriceProviderSettings } from './market-prices';

// Web: the key of the free price source stays in this browser only (never in the archive, backup or sync).
const key = 'quadra-market-price-provider-v1';
const fallback: PriceProviderSettings = { provider: 'twelvedata', apiKey: '' };

export async function loadPriceProviderSettings(): Promise<PriceProviderSettings> {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PriceProviderSettings>;
    return { provider: parsed.provider === 'eodhd' ? 'eodhd' : 'twelvedata', apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '' };
  } catch {
    return fallback;
  }
}

export async function storePriceProviderSettings(next: PriceProviderSettings) {
  try {
    localStorage.setItem(key, JSON.stringify({ provider: next.provider, apiKey: next.apiKey.trim() }));
  } catch {
    // Storage unavailable: the setting lasts for this session.
  }
}
