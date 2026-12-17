import { parseAccountingDate } from '../../domain/ledger/accounting-date.ts';
import type { AccountingDate } from '../../domain/ledger/accounting-date.ts';
import type { CurrencyCode } from '../../domain/ledger/money.ts';

export type MarketPriceProvider = 'twelvedata' | 'eodhd';

export type PriceProviderSettings = {
  provider: MarketPriceProvider;
  apiKey: string;
};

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
  | { ok: false; reason: 'noKey' | 'notFound' | 'network' | 'needsTicker' | 'paidOnly' }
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

/** Twelve Data line written as "SYMBOL:MIC" (SWDA:XMIL), so later updates ask for the same exchange. */
function splitTicker(ticker: string) {
  const [symbol = '', exchange = ''] = ticker.split(':');
  return { symbol: symbol.trim(), exchange: exchange.trim() };
}

const sameCurrency = (raw: unknown, currency: CurrencyCode) => quoteCurrency(raw)?.currency === currency;

/** Bloomberg exchange codes returned by OpenFIGI → MIC used by Twelve Data, with the currency usually traded there. */
const figiExchanges: Record<string, { mic: string; currency: string }> = {
  IM: { mic: 'XMIL', currency: 'EUR' }, GY: { mic: 'XETR', currency: 'EUR' }, GR: { mic: 'XFRA', currency: 'EUR' },
  NA: { mic: 'XAMS', currency: 'EUR' }, FP: { mic: 'XPAR', currency: 'EUR' }, BB: { mic: 'XBRU', currency: 'EUR' },
  SM: { mic: 'XMAD', currency: 'EUR' }, ID: { mic: 'XDUB', currency: 'EUR' }, LN: { mic: 'XLON', currency: 'GBP' },
  SW: { mic: 'XSWX', currency: 'CHF' }, US: { mic: '', currency: 'USD' }, UN: { mic: 'XNYS', currency: 'USD' },
  UW: { mic: 'XNAS', currency: 'USD' }, UQ: { mic: 'XNAS', currency: 'USD' },
};

/**
 * ISIN → "SYMBOL:MIC" with OpenFIGI (free, no key, no card). Twelve Data sells ISIN lookups as a paid add-on, so the free
 * path is this mapping or the symbol typed by the person. Null when nothing fits the holding's currency.
 */
export async function tickerFromOpenFigi(isin: string, currency: CurrencyCode, http: typeof fetch): Promise<string | null> {
  const response = await http('https://api.openfigi.com/v3/mapping', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify([{ idType: 'ID_ISIN', idValue: isin }]),
  });
  if (!response.ok) return null;
  const [result] = await response.json() as { data?: { ticker?: string; exchCode?: string }[] }[];
  const lines = (result?.data ?? []).filter(item => item.ticker && item.exchCode && figiExchanges[item.exchCode]);
  const chosen = lines.find(item => figiExchanges[item.exchCode!]!.currency === currency);
  if (!chosen) return null;
  const { mic } = figiExchanges[chosen.exchCode!]!;
  return mic ? `${chosen.ticker}:${mic}` : chosen.ticker!;
}

export type PriceLookupFailure = Exclude<PriceLookup, { ok: true }>;

/**
 * On-demand free market quote (DP4), never scraping.
 * - Twelve Data (free plan): quote by symbol. The symbol is the one typed by the person or found by ISIN through
 *   OpenFIGI; exchanges outside the free plan answer with an error and the app says so.
 * - EODHD (free plan, 20 calls a day): one call, the ISIN search, which also gives the last close and its currency.
 * The quote currency must be the holding's currency (pence become pounds): otherwise the price is refused and the app keeps
 * the last saved price and date.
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
      if (!ticker) {
        try {
          ticker = await tickerFromOpenFigi(input.isin, input.currency, http) ?? '';
        } catch {
          ticker = '';
        }
        if (!ticker) return { ok: false, reason: 'needsTicker' };
      }
      const { symbol, exchange } = splitTicker(ticker);
      const quoteRes = await http(
        `https://api.twelvedata.com/quote?symbol=${encodeURIComponent(symbol)}${exchange ? `&mic_code=${encodeURIComponent(exchange)}` : ''}&apikey=${token}`,
      );
      if (!quoteRes.ok) return { ok: false, reason: 'network' };
      const quote = await quoteRes.json() as { status?: string; code?: number; message?: string; close?: unknown; price?: unknown; currency?: unknown; datetime?: unknown };
      if (quote.status === 'error') {
        return { ok: false, reason: quote.code === 403 || /plan|upgrade|pricing/i.test(quote.message ?? '') ? 'paidOnly' : 'notFound' };
      }
      const currency = quoteCurrency(quote.currency);
      if (!currency) return { ok: false, reason: 'notFound' };
      if (currency.currency !== input.currency) return { ok: false, reason: 'currency', quoteCurrency: String(quote.currency) };
      const micros = quoteToMicros(quote.close ?? quote.price);
      if (micros === null) return { ok: false, reason: 'notFound' };
      return { ok: true, priceMicros: inHoldingCurrency(micros, currency), date: quoteDate(quote.datetime, input.today), source: 'twelvedata', ticker };
    }

    const searchRes = await http(`https://eodhd.com/api/search/${encodeURIComponent(input.isin)}?api_token=${token}&fmt=json`);
    if (!searchRes.ok) return { ok: false, reason: searchRes.status === 402 || searchRes.status === 403 ? 'paidOnly' : 'network' };
    const list = (await searchRes.json() as { Code?: string; Exchange?: string; Currency?: string; previousClose?: unknown; previousCloseDate?: unknown }[]) ?? [];
    const symbolOf = (item: { Code?: string; Exchange?: string }) => (item.Exchange ? `${item.Code}.${item.Exchange}` : item.Code ?? '');
    const cached = input.ticker?.trim().toUpperCase();
    const chosen = list.find(item => item.Code && cached && symbolOf(item).toUpperCase() === cached)
      ?? list.find(item => item.Code && sameCurrency(item.Currency, input.currency)) ?? list.find(item => item.Code);
    if (!chosen?.Code) return { ok: false, reason: 'notFound' };
    const currency = quoteCurrency(chosen.Currency);
    if (!currency) return { ok: false, reason: 'notFound' };
    if (currency.currency !== input.currency) return { ok: false, reason: 'currency', quoteCurrency: String(chosen.Currency) };
    const micros = quoteToMicros(chosen.previousClose);
    if (micros === null) return { ok: false, reason: 'notFound' };
    return { ok: true, priceMicros: inHoldingCurrency(micros, currency), date: quoteDate(chosen.previousCloseDate, input.today), source: 'eodhd', ticker: symbolOf(chosen) };
  } catch {
    return { ok: false, reason: 'network' };
  }
}
