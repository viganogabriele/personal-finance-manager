import { currencyDecimals } from '../../domain/ledger/money.ts';
import { parseReferenceQuote } from '../../domain/ledger/planning.ts';
import type { ReferenceQuote } from '../../domain/ledger/planning.ts';

export const ecbSource = 'https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.it.html';
export const frankfurterSource = 'https://frankfurter.dev/methodology/';
const dailyFeed = 'https://data-api.ecb.europa.eu/service/data/EXR/D..EUR.SP00.A?lastNObservations=1&format=csvdata&detail=dataonly';
const supplementaryFeed = 'https://api.frankfurter.dev/v2/rates?base=EUR';

export function parseEcbRates(csv: string): ReferenceQuote[] {
  const [header, ...lines] = csv.trim().split(/\r?\n/);
  const columns = header.replace(/^\uFEFF/, '').split(',');
  const dateIndex = columns.indexOf('TIME_PERIOD');
  const rateIndex = columns.indexOf('OBS_VALUE');
  const currencyIndex = columns.indexOf('CURRENCY');
  let date = '';
  let quotes: ReferenceQuote[] = [];
  for (const line of lines) {
    const values = line.split(',');
    const timestamp = values[dateIndex];
    const code = values[currencyIndex];
    const value = values[rateIndex];
    if (!timestamp || !value || code === 'EUR' || !Object.hasOwn(currencyDecimals, code) || timestamp < date) continue;
    if (timestamp > date) {
      date = timestamp;
      quotes = [];
    }
    quotes.push(parseReferenceQuote(timestamp, code, value, 'ecb'));
  }
  if (!quotes.length) throw new Error('No ECB rates');
  return quotes;
}

export function parseFrankfurterRates(input: unknown): ReferenceQuote[] {
  if (!Array.isArray(input)) throw new Error('Invalid rates');
  const quotes: ReferenceQuote[] = [];
  for (const row of input) {
    if (!row || row.base !== 'EUR' || row.quote === 'EUR' || typeof row.quote !== 'string'
        || !Object.hasOwn(currencyDecimals, row.quote) || !Number.isFinite(row.rate)) continue;
    try {
      quotes.push(parseReferenceQuote(row.date, row.quote, String(row.rate), 'frankfurter'));
    } catch {
      continue;
    }
  }
  if (!quotes.length) throw new Error('No supplementary rates');
  return quotes;
}

async function fetchRates(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal, credentials: 'omit' });
  if (!response.ok) throw new Error('Reference rate unavailable');
  return response;
}

export async function fetchReferenceQuotes() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const [ecb, supplementary] = await Promise.allSettled([
      fetchRates(dailyFeed, controller.signal).then(response => response.text()).then(parseEcbRates),
      fetchRates(supplementaryFeed, controller.signal).then(response => response.json()).then(parseFrankfurterRates),
    ]);
    const quotes = new Map((supplementary.status === 'fulfilled' ? supplementary.value : []).map(quote => [quote.currency, quote]));
    if (ecb.status === 'fulfilled') for (const quote of ecb.value) quotes.set(quote.currency, quote);
    if (!quotes.size) throw new Error('Reference rate unavailable');
    return [...quotes.values()];
  } finally {
    clearTimeout(timer);
  }
}
