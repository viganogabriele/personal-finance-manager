import { parseAccountingDate } from '../../domain/ledger/accounting-date.ts';
import type { AccountingDate } from '../../domain/ledger/accounting-date.ts';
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

/** Decimal from a JSON quote ("104.35", 104.35, "82.12345678") → micros of the main unit, rounded half-up. */
export function quoteToMicros(value: unknown): number | null {
  const text = typeof value === 'number' ? (Number.isFinite(value) ? value.toFixed(8) : '') : typeof value === 'string' ? value.trim() : '';
  const match = text.match(/^(\d+)(?:\.(\d+))?$/);
  if (!match) return null;
  const fraction = (match[2] ?? '').padEnd(7, '0');
  const micros = BigInt(match[1]!) * 1_000_000n + BigInt(fraction.slice(0, 6)) + (Number(fraction[6]) >= 5 ? 1n : 0n);
  const result = Number(micros);
  return Number.isSafeInteger(result) ? result : null;
}

/**
 * The currency a quote is expressed in, normalized: London lines quote in pence ("GBp", "GBX"), which is GBP divided by 100.
 */
export function quoteCurrency(raw: unknown): { currency: string; divisor: number } | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const value = raw.trim();
  if (value === 'GBp' || value.toUpperCase() === 'GBX' || value === 'GBx') return { currency: 'GBP', divisor: 100 };
  if (value === 'ZAc' || value.toUpperCase() === 'ZAC') return { currency: 'ZAR', divisor: 100 };
  if (value === 'ILA' || value === 'ILa') return { currency: 'ILS', divisor: 100 };
  return { currency: value.toUpperCase(), divisor: 1 };
}

function inHoldingCurrency(micros: number, quote: { currency: string; divisor: number }) {
  return quote.divisor === 1 ? micros : Math.round(micros / quote.divisor);
}

export type FetchedPrice = {
  priceMicros: number;
  date: AccountingDate;
  source: MarketPriceProvider;
  ticker: string | null;
};

export type PriceLookup =
  | ({ ok: true } & FetchedPrice)
  | { ok: false; reason: 'noKey' | 'notFound' | 'network' }
  | { ok: false; reason: 'currency'; quoteCurrency: string };

function quoteDate(value: unknown, fallback: AccountingDate): AccountingDate {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) {
    try {
      return parseAccountingDate(value.slice(0, 10));
    } catch {
      return fallback;
    }
  }
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    try {
      return parseAccountingDate(new Date(value * 1000).toISOString().slice(0, 10));
    } catch {
      return fallback;
    }
  }
  return fallback;
}

/** Twelve Data stores the line as "SYMBOL:MIC" so later updates ask for the same exchange. */
function splitTicker(ticker: string) {
  const [symbol = '', exchange = ''] = ticker.split(':');
  return { symbol, exchange };
}

const sameCurrency = (raw: unknown, currency: CurrencyCode) => quoteCurrency(raw)?.currency === currency;

/**
 * On-demand free market quote lookup by ISIN (DP4).
 * - Default: Twelve Data free tier (no credit card required, personal use allowed, European ISIN support).
 * - Alternative: EODHD free tier.
 * - Zero web scraping. The quote currency must be the holding's currency (pence are converted to pounds): otherwise the
 *   price is refused and the app keeps the last saved price and date.
 */
export async function fetchSecurityPriceByIsin(input: {
  isin: string;
  ticker?: string | null;
  currency: CurrencyCode;
  today: AccountingDate;
  provider: MarketPriceProvider;
  apiKey: string;
  fetchImpl?: typeof fetch;
}): Promise<PriceLookup> {
  const key = input.apiKey.trim();
  if (!key) return { ok: false, reason: 'noKey' };
  const http = input.fetchImpl ?? fetch;
  const token = encodeURIComponent(key);

  try {
    if (input.provider === 'twelvedata') {
      let ticker = input.ticker?.trim() || '';
      if (!ticker || !ticker.includes(':')) {
        const searchRes = await http(`https://api.twelvedata.com/symbol_search?isin=${encodeURIComponent(input.isin)}&apikey=${token}`);
        if (!searchRes.ok) return { ok: false, reason: 'network' };
        const searchJson = await searchRes.json() as { data?: { symbol?: string; mic_code?: string; currency?: string }[] };
        const list = (searchJson.data ?? []).filter(item => item.symbol?.trim());
        const chosen = list.find(item => ticker && item.symbol === ticker && sameCurrency(item.currency, input.currency))
          ?? list.find(item => sameCurrency(item.currency, input.currency)) ?? list[0];
        if (!chosen?.symbol) return { ok: false, reason: 'notFound' };
        ticker = chosen.mic_code ? `${chosen.symbol.trim()}:${chosen.mic_code}` : chosen.symbol.trim();
      }
      const { symbol, exchange } = splitTicker(ticker);
      const quoteRes = await http(
        `https://api.twelvedata.com/quote?symbol=${encodeURIComponent(symbol)}${exchange ? `&mic_code=${encodeURIComponent(exchange)}` : ''}&apikey=${token}`,
      );
      if (!quoteRes.ok) return { ok: false, reason: 'network' };
      const quote = await quoteRes.json() as { status?: string; close?: unknown; price?: unknown; currency?: unknown; datetime?: unknown };
      if (quote.status === 'error') return { ok: false, reason: 'notFound' };
      const currency = quoteCurrency(quote.currency);
      if (!currency) return { ok: false, reason: 'notFound' };
      if (currency.currency !== input.currency) return { ok: false, reason: 'currency', quoteCurrency: String(quote.currency) };
      const micros = quoteToMicros(quote.close ?? quote.price);
      if (micros === null) return { ok: false, reason: 'notFound' };
      return { ok: true, priceMicros: inHoldingCurrency(micros, currency), date: quoteDate(quote.datetime, input.today), source: 'twelvedata', ticker };
    }

    // EODHD free API: the search says the line's currency, the real-time endpoint the last price.
    const searchRes = await http(`https://eodhd.com/api/search/${encodeURIComponent(input.isin)}?api_token=${token}&fmt=json`);
    if (!searchRes.ok) return { ok: false, reason: 'network' };
    const list = (await searchRes.json() as { Code?: string; Exchange?: string; Currency?: string; previousClose?: unknown; previousCloseDate?: unknown }[]) ?? [];
    const symbolOf = (item: { Code?: string; Exchange?: string }) => (item.Exchange ? `${item.Code}.${item.Exchange}` : item.Code ?? '');
    const cached = input.ticker?.trim();
    const chosen = list.find(item => item.Code && cached && symbolOf(item) === cached)
      ?? list.find(item => item.Code && sameCurrency(item.Currency, input.currency)) ?? list.find(item => item.Code);
    if (!chosen?.Code) return { ok: false, reason: 'notFound' };
    const currency = quoteCurrency(chosen.Currency);
    if (!currency) return { ok: false, reason: 'notFound' };
    if (currency.currency !== input.currency) return { ok: false, reason: 'currency', quoteCurrency: String(chosen.Currency) };
    const symbol = symbolOf(chosen);
    const quoteRes = await http(`https://eodhd.com/api/real-time/${encodeURIComponent(symbol)}?api_token=${token}&fmt=json`);
    const quote = quoteRes.ok ? await quoteRes.json() as { close?: unknown; timestamp?: unknown } : {};
    const live = quoteToMicros(quote.close);
    const micros = live ?? quoteToMicros(chosen.previousClose);
    if (micros === null) return { ok: false, reason: quoteRes.ok ? 'notFound' : 'network' };
    const date = live !== null ? quoteDate(quote.timestamp, input.today) : quoteDate(chosen.previousCloseDate, input.today);
    return { ok: true, priceMicros: inHoldingCurrency(micros, currency), date, source: 'eodhd', ticker: symbol };
  } catch {
    return { ok: false, reason: 'network' };
  }
}
