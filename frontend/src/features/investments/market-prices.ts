import type { AccountingDate } from '../../domain/ledger/accounting-date.ts';
import { currencyDecimals } from '../../domain/ledger/money.ts';
import type { CurrencyCode } from '../../domain/ledger/money.ts';
import type { PriceSource } from '../../domain/ledger/securities.ts';

export type MarketPriceProvider = Exclude<PriceSource, 'manual'>;

export type PriceProviderSettings = {
  provider: MarketPriceProvider;
  apiKey: string;
};

const STORAGE_KEY = 'quadra-market-price-provider-v1';
let memorySettings: PriceProviderSettings = { provider: 'twelvedata', apiKey: '' };

/**
 * Reads device-local market price API settings (DP4).
 * The API key is never stored in the repo, backup, or sync archive.
 */
export function readPriceProviderSettings(): PriceProviderSettings {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PriceProviderSettings>;
        const provider: MarketPriceProvider = parsed.provider === 'eodhd' ? 'eodhd' : 'twelvedata';
        return { provider, apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '' };
      }
    }
  } catch {
    // Fall back to in-memory settings.
  }
  return memorySettings;
}

export function savePriceProviderSettings(next: PriceProviderSettings) {
  memorySettings = { provider: next.provider, apiKey: next.apiKey.trim() };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(memorySettings));
    }
  } catch {
    // Storage unavailable.
  }
}

function decimalToMinor(value: string | number, currency: CurrencyCode): number | null {
  const str = String(value).trim();
  if (!/^\d+(?:\.\d+)?$/.test(str)) return null;
  const decimals = currencyDecimals[currency];
  const [whole, frac = ''] = str.split('.');
  const padded = frac.slice(0, decimals).padEnd(decimals, '0');
  const minor = Number(whole) * (10 ** decimals) + Number(padded);
  return Number.isSafeInteger(minor) && minor >= 0 ? minor : null;
}

export type FetchedPrice = {
  priceMinor: number;
  date: AccountingDate;
  source: MarketPriceProvider;
  ticker: string | null;
};

/**
 * On-demand free market quote lookup by ISIN (DP4).
 * - Default: Twelve Data free tier (no credit card required, personal use allowed, European ISIN support).
 * - Alternative: EODHD free tier.
 * - Zero web scraping; returns null on any error or missing API key so the app always keeps the last saved price and date.
 */
export async function fetchSecurityPriceByIsin(input: {
  isin: string;
  ticker?: string | null;
  currency: CurrencyCode;
  today: AccountingDate;
  provider: MarketPriceProvider;
  apiKey: string;
  fetchImpl?: typeof fetch;
}): Promise<FetchedPrice | null> {
  const key = input.apiKey.trim();
  if (!key) return null;
  const http = input.fetchImpl ?? fetch;

  try {
    if (input.provider === 'twelvedata') {
      let symbol = input.ticker?.trim() || '';
      if (!symbol) {
        const searchRes = await http(
          `https://api.twelvedata.com/symbol_search?isin=${encodeURIComponent(input.isin)}&apikey=${encodeURIComponent(key)}`,
        );
        if (!searchRes.ok) return null;
        const searchJson = await searchRes.json() as { data?: { symbol?: string; exchange?: string }[] };
        symbol = searchJson.data?.[0]?.symbol?.trim() ?? '';
        if (!symbol) return null;
      }
      const priceRes = await http(
        `https://api.twelvedata.com/price?symbol=${encodeURIComponent(symbol)}&apikey=${encodeURIComponent(key)}`,
      );
      if (!priceRes.ok) return null;
      const priceJson = await priceRes.json() as { price?: string };
      const priceMinor = priceJson.price !== undefined ? decimalToMinor(priceJson.price, input.currency) : null;
      if (priceMinor === null) return null;
      return { priceMinor, date: input.today, source: 'twelvedata', ticker: symbol };
    }

    // EODHD free API
    let symbol = input.ticker?.trim() || '';
    if (!symbol) {
      const searchRes = await http(
        `https://eodhd.com/api/search/${encodeURIComponent(input.isin)}?api_token=${encodeURIComponent(key)}&fmt=json`,
      );
      if (!searchRes.ok) return null;
      const list = await searchRes.json() as { Code?: string; Exchange?: string }[];
      const first = list?.[0];
      if (!first?.Code) return null;
      symbol = first.Exchange ? `${first.Code}.${first.Exchange}` : first.Code;
    }
    const quoteRes = await http(
      `https://eodhd.com/api/real-time/${encodeURIComponent(symbol)}?api_token=${encodeURIComponent(key)}&fmt=json`,
    );
    if (!quoteRes.ok) return null;
    const quote = await quoteRes.json() as { close?: number | string };
    const priceMinor = quote.close !== undefined ? decimalToMinor(quote.close, input.currency) : null;
    if (priceMinor === null) return null;
    return { priceMinor, date: input.today, source: 'eodhd', ticker: symbol };
  } catch {
    return null;
  }
}
