import { parseAccountingDate } from './accounting-date.ts';
import type { AccountingDate } from './accounting-date.ts';
import type { Movement } from './ledger.ts';
import { currencyDecimals, parseCurrencyCode } from './money.ts';
import type { CurrencyCode } from './money.ts';
import { normalizeAmountInput } from '../../ui/format.ts';

export type PriceSource = 'manual' | 'twelvedata' | 'eodhd';

export type SecurityHolding = Readonly<{
  id: string;
  accountId: string;
  isin: string;
  name: string;
  ticker: string | null;
  currency: CurrencyCode;
  /** Exact quantity in 10^-6 units (e.g. 12.5 shares = 12_500_000). */
  quantityMicros: number;
  lastPriceMinor: number | null;
  lastPriceDate: AccountingDate | null;
  priceSource: PriceSource | null;
  archived: boolean;
}>;

const ISIN_PATTERN = /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/;

export function normalizeIsin(raw: string): string {
  const value = raw.trim().toUpperCase().replace(/\s+/g, '');
  if (!ISIN_PATTERN.test(value)) throw new Error('Invalid ISIN');
  return value;
}

/** Parses a human-entered decimal quantity (comma or dot) into exact integer micros (10^-6). */
export function parseQuantityMicros(raw: string): number {
  const cleaned = normalizeAmountInput(raw);
  if (!/^\d+(?:\.\d{1,6})?$/.test(cleaned)) throw new Error('Invalid quantity');
  const [whole, frac = ''] = cleaned.split('.');
  const micros = Number(whole) * 1_000_000 + Number(frac.padEnd(6, '0'));
  if (!Number.isSafeInteger(micros) || micros < 0) throw new Error('Invalid quantity');
  return micros;
}

export function formatQuantityMicros(micros: number): string {
  const whole = Math.floor(micros / 1_000_000);
  const frac = String(micros % 1_000_000).padStart(6, '0').replace(/0+$/, '');
  return frac ? `${whole},${frac}` : String(whole);
}

/** Exact integer valuation: quantity × price with BigInt half-up rounding, no floating-point drift. */
export function securityMarketValueMinor(quantityMicros: number, lastPriceMinor: number | null): number | null {
  if (lastPriceMinor === null) return null;
  const product = BigInt(quantityMicros) * BigInt(lastPriceMinor);
  return Number((product + 500_000n) / 1_000_000n);
}

export function accountSecuritiesTotalMinor(holdings: readonly SecurityHolding[], accountId: string, currency: CurrencyCode): number {
  let total = 0;
  for (const holding of holdings) {
    if (holding.archived || holding.accountId !== accountId || holding.currency !== currency) continue;
    const value = securityMarketValueMinor(holding.quantityMicros, holding.lastPriceMinor);
    if (value !== null) total += value;
  }
  return total;
}

/**
 * Sums dividends & coupons linked to a security (`movement.securityId != null`) together with
 * I7 interest categories for a given year and currency, never double-counting a movement that matches both.
 */
export function dividendAndInterestTotalMinor(
  movements: readonly Movement[],
  interestCategoryIds: ReadonlySet<string>,
  year: string,
  currency: CurrencyCode,
): number {
  let total = 0;
  for (const movement of movements) {
    if (movement.type !== 'income') continue;
    if (!movement.date.startsWith(`${year}-`) || movement.amount.currency !== currency) continue;
    const isDividend = movement.securityId != null;
    const isInterestCategory = movement.categoryId != null && interestCategoryIds.has(movement.categoryId);
    if (isDividend || isInterestCategory) total += movement.amount.minorUnits;
  }
  return total;
}

export type BrokerCsvAction = 'buy' | 'sell' | 'dividend';

export type BrokerCsvRow = Readonly<{
  line: number;
  date: AccountingDate;
  isin: string;
  name: string;
  action: BrokerCsvAction;
  quantityMicros: number;
  priceMinor: number | null;
  amountMinor: number;
  currency: CurrencyCode;
}>;

function splitCsvLine(line: string, delimiter: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') { current += '"'; i++; }
      else inQuotes = !inQuotes;
    } else if (ch === delimiter && !inQuotes) {
      fields.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

function parseBrokerDate(raw: string): AccountingDate {
  const value = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return parseAccountingDate(value);
  const dmy = value.match(/^(\d{2})[./-](\d{2})[./-](\d{4})$/);
  if (dmy) return parseAccountingDate(`${dmy[3]}-${dmy[2]}-${dmy[1]}`);
  throw new Error(`Invalid date: ${value}`);
}

function parseBrokerMinor(raw: string, currency: CurrencyCode): number {
  const cleaned = normalizeAmountInput(raw).replace(/^[+-]/, '');
  if (!/^\d+(?:\.\d+)?$/.test(cleaned)) throw new Error(`Invalid amount: ${raw}`);
  const decimals = currencyDecimals[currency];
  const [whole, frac = ''] = cleaned.split('.');
  const padded = frac.slice(0, decimals).padEnd(decimals, '0');
  return Number(whole) * (10 ** decimals) + Number(padded);
}

function parseBrokerAction(raw: string): BrokerCsvAction {
  const normalized = raw.trim().toLowerCase();
  if (['buy', 'acquisto', 'acquistato', 'purchase'].some(k => normalized.includes(k))) return 'buy';
  if (['sell', 'vendita', 'venduto', 'sale'].some(k => normalized.includes(k))) return 'sell';
  if (['dividend', 'dividendo', 'cedola', 'coupon', 'distribuzione'].some(k => normalized.includes(k))) return 'dividend';
  throw new Error(`Unsupported broker action: ${raw}`);
}

/**
 * Parses a generic broker CSV export (Italian or English headers, comma or semicolon delimited)
 * into structured buy/sell/dividend rows ready for preview and import.
 */
export function parseBrokerCsv(csvText: string): { rows: BrokerCsvRow[]; errors: { line: number; message: string }[] } {
  const lines = csvText.replace(/^\uFEFF/, '').split(/\r?\n/).filter(line => line.trim() !== '');
  if (lines.length < 2) return { rows: [], errors: [] };
  const headerLine = lines[0]!;
  const delimiter = headerLine.includes(';') && !headerLine.includes(',') ? ';' : ',';
  const headers = splitCsvLine(headerLine, delimiter).map(h => h.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''));

  const col = (...candidates: string[]) => headers.findIndex(h => candidates.some(c => h === c || h.includes(c)));
  const dateIdx = col('data', 'date');
  const isinIdx = col('isin');
  const nameIdx = col('titolo', 'strumento', 'descrizione', 'name', 'security', 'symbol');
  const actionIdx = col('tipo', 'operazione', 'type', 'action');
  const qtyIdx = col('quantita', 'quantity', 'qty', 'quote');
  const priceIdx = col('prezzo', 'price');
  const amountIdx = col('importo', 'controvalore', 'totale', 'amount', 'total');
  const currencyIdx = col('valuta', 'currency');

  const rows: BrokerCsvRow[] = [];
  const errors: { line: number; message: string }[] = [];

  for (let i = 1; i < lines.length; i++) {
    const fields = splitCsvLine(lines[i]!, delimiter);
    try {
      const date = parseBrokerDate(fields[dateIdx] ?? '');
      const isin = normalizeIsin(fields[isinIdx] ?? '');
      const name = (fields[nameIdx] ?? isin).trim() || isin;
      const action = parseBrokerAction(fields[actionIdx] ?? '');
      const currency = parseCurrencyCode((fields[currencyIdx] ?? 'EUR').trim().toUpperCase());
      const quantityMicros = action === 'dividend' && !(fields[qtyIdx] ?? '').trim()
        ? 0
        : parseQuantityMicros(fields[qtyIdx] ?? '0');
      const priceMinor = (fields[priceIdx] ?? '').trim() ? parseBrokerMinor(fields[priceIdx]!, currency) : null;
      const amountMinor = (fields[amountIdx] ?? '').trim()
        ? parseBrokerMinor(fields[amountIdx]!, currency)
        : (securityMarketValueMinor(quantityMicros, priceMinor) ?? 0);
      rows.push({ line: i + 1, date, isin, name, action, quantityMicros, priceMinor, amountMinor, currency });
    } catch (failure) {
      errors.push({ line: i + 1, message: failure instanceof Error ? failure.message : 'Invalid row' });
    }
  }
  return { rows, errors };
}
