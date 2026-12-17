import { parseAccountingDate } from './accounting-date.ts';
import type { AccountingDate } from './accounting-date.ts';
import type { LedgerAccount } from './ledger.ts';
import { currencyDecimals, parseCurrencyCode } from './money.ts';
import type { CurrencyCode } from './money.ts';
import { currencySymbol, groupDigits, normalizeAmountInput } from '../../ui/format.ts';
import type { Language } from '../../ui/format.ts';

export type PriceSource = 'manual' | 'twelvedata' | 'eodhd';

/** Quantities and unit prices keep six decimals (fund units, prices such as 82,1234 €). */
export const MICROS = 1_000_000;
const MICRO_DECIMALS = 6;

export type SecurityHolding = Readonly<{
  id: string;
  accountId: string;
  isin: string;
  name: string;
  ticker: string | null;
  currency: CurrencyCode;
  /** Exact quantity in 10^-6 units (e.g. 12.5 shares = 12_500_000). */
  quantityMicros: number;
  /** Last unit price in 10^-6 of the currency's main unit (82,1234 € = 82_123_400). */
  lastPriceMicros: number | null;
  lastPriceDate: AccountingDate | null;
  priceSource: PriceSource | null;
  archived: boolean;
}>;

/** Error raised by the securities domain: `code` says what is wrong, so the screen can explain it in the user's language. */
export class SecurityInputError extends Error {
  readonly code: 'isin' | 'quantity' | 'price' | 'amount' | 'name';
  constructor(code: SecurityInputError['code']) {
    super(`Invalid ${code}`);
    this.code = code;
  }
}

const ISIN_PATTERN = /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/;

export function normalizeIsin(raw: string): string {
  const value = raw.trim().toUpperCase().replace(/\s+/g, '');
  if (!ISIN_PATTERN.test(value)) throw new SecurityInputError('isin');
  return value;
}

/** "12.345678" (canonical, from normalizeAmountInput) → exact integer with six decimals. */
function canonicalToMicros(canonical: string): number {
  const [whole, fraction = ''] = canonical.split('.');
  const micros = Number(whole) * MICROS + Number(fraction.padEnd(MICRO_DECIMALS, '0'));
  if (!Number.isSafeInteger(micros) || micros < 0) throw new RangeError('Out of range');
  return micros;
}

/** Reads a number written by a person (comma or dot, per language) with up to six decimals. */
function readMicros(raw: string, language: Language) {
  const canonical = normalizeAmountInput(raw, language, 'EUR', MICRO_DECIMALS);
  if (!/^\d+(?:\.\d{1,6})?$/.test(canonical)) throw new RangeError('Negative or malformed');
  return canonicalToMicros(canonical);
}

/** Parses a human-entered quantity (comma or dot) into exact integer micros (10^-6), up to six decimals. */
export function parseQuantityMicros(raw: string, language: Language = 'it'): number {
  try {
    return readMicros(raw, language);
  } catch {
    throw new SecurityInputError('quantity');
  }
}

/** Parses a unit price with up to six decimals (82,1234) into micros of the currency's main unit. */
export function parsePriceMicros(raw: string, language: Language = 'it'): number {
  try {
    return readMicros(raw, language);
  } catch {
    throw new SecurityInputError('price');
  }
}

/** Half-up division of non-negative or negative BigInts (half away from zero). */
function divideHalfUp(value: bigint, divisor: bigint) {
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  const result = (absolute * 2n + divisor) / (divisor * 2n);
  return negative ? -result : result;
}

export function priceMicrosToMinor(priceMicros: number, currency: CurrencyCode): number {
  const decimals = currencyDecimals[currency];
  return Number(divideHalfUp(BigInt(priceMicros) * 10n ** BigInt(decimals), BigInt(MICROS)));
}

export function priceMinorToMicros(priceMinor: number, currency: CurrencyCode): number {
  return priceMinor * 10 ** (MICRO_DECIMALS - currencyDecimals[currency]);
}

function trimmedFraction(micros: number, keep: number) {
  const fraction = String(micros % MICROS).padStart(MICRO_DECIMALS, '0');
  let end = MICRO_DECIMALS;
  while (end > keep && fraction[end - 1] === '0') end--;
  return fraction.slice(0, end);
}

export function formatQuantityMicros(micros: number, language: Language = 'it'): string {
  const whole = groupDigits(Math.floor(micros / MICROS), language);
  const fraction = trimmedFraction(micros, 0);
  return fraction ? `${whole}${language === 'it' ? ',' : '.'}${fraction}` : whole;
}

/** Unit price with at least the currency's decimals and up to six: "82,1234 €" (it) or "€82.1234" (en). */
export function formatPriceMicros(micros: number, currency: CurrencyCode, language: Language = 'it'): string {
  const whole = groupDigits(Math.floor(micros / MICROS), language);
  const fraction = trimmedFraction(micros, currencyDecimals[currency]);
  const number = fraction ? `${whole}${language === 'it' ? ',' : '.'}${fraction}` : whole;
  const symbol = currencySymbol(currency);
  if (language === 'it') return `${number} ${symbol}`;
  return `${symbol.length > 1 ? `${symbol} ` : symbol}${number}`;
}

/** Plain decimal for an edit field ("82,1234"), without grouping or symbol. */
export function priceMicrosInput(micros: number, currency: CurrencyCode, language: Language = 'it'): string {
  const fraction = trimmedFraction(micros, currencyDecimals[currency]);
  const whole = String(Math.floor(micros / MICROS));
  return fraction ? `${whole}${language === 'it' ? ',' : '.'}${fraction}` : whole;
}

/**
 * Exact valuation: quantity × price in BigInt, rounded half-up only once, to the currency's minor units.
 * quantity (10^-6) × price (10^-6 of the main unit) = 10^-12 of the main unit.
 */
export function securityMarketValueMinor(quantityMicros: number, lastPriceMicros: number | null, currency: CurrencyCode): number | null {
  if (lastPriceMicros === null) return null;
  const decimals = BigInt(currencyDecimals[currency]);
  const product = BigInt(quantityMicros) * BigInt(lastPriceMicros) * 10n ** decimals;
  return Number(divideHalfUp(product, BigInt(MICROS) * BigInt(MICROS)));
}

export function accountSecuritiesTotalMinor(holdings: readonly SecurityHolding[], accountId: string, currency: CurrencyCode): number {
  let total = 0;
  for (const holding of holdings) {
    if (holding.archived || holding.accountId !== accountId || holding.currency !== currency) continue;
    const value = securityMarketValueMinor(holding.quantityMicros, holding.lastPriceMicros, holding.currency);
    if (value !== null) total += value;
  }
  return total;
}

/**
 * Accounts that hold securities with a market price: investment accounts without a maturity (a brokerage account).
 * Postal bonds and term deposits have a maturity and no market price (DP4): they keep the value written by hand,
 * unless they already hold securities.
 */
export function isSecuritiesAccount(
  account: Pick<LedgerAccount, 'id' | 'kind' | 'maturesOn' | 'maturityMinor'>,
  holdings: readonly Pick<SecurityHolding, 'accountId' | 'archived'>[] = [],
) {
  if (account.kind !== 'investment') return false;
  if (account.maturesOn == null && account.maturityMinor == null) return true;
  return holdings.some(holding => !holding.archived && holding.accountId === account.id);
}

export type BrokerCsvAction = 'buy' | 'sell' | 'dividend';

export type BrokerCsvRow = Readonly<{
  line: number;
  date: AccountingDate;
  isin: string;
  name: string;
  action: BrokerCsvAction;
  quantityMicros: number;
  priceMicros: number | null;
  amountMinor: number;
  currency: CurrencyCode;
}>;

export type BrokerIssueCode =
  | 'columns' | 'date' | 'isin' | 'action' | 'quantity' | 'price' | 'amount' | 'currency'
  | 'currencyMismatch' | 'oversell' | 'unknownSecurity';

export type BrokerIssue = Readonly<{ line: number; code: BrokerIssueCode; detail?: string }>;

class BrokerRowError extends Error {
  readonly code: BrokerIssueCode;
  readonly detail?: string;
  constructor(code: BrokerIssueCode, detail?: string) {
    super(code);
    this.code = code;
    this.detail = detail;
  }
}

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
  const value = raw.trim().slice(0, 10);
  try {
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return parseAccountingDate(value);
    const dmy = value.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
    if (dmy) return parseAccountingDate(`${dmy[3]}-${dmy[2]!.padStart(2, '0')}-${dmy[1]!.padStart(2, '0')}`);
  } catch {
    // Reported below.
  }
  throw new BrokerRowError('date', raw.trim());
}

/** Number in a broker file: sign ignored, comma or dot, six decimals kept (any further digit rounds half-up). */
function parseBrokerDecimalMicros(raw: string, code: BrokerIssueCode): number {
  let value = raw.trim().replace(/^[+\-−]/, '').replace(/[\s€$£]/g, '');
  let roundUp = false;
  const extra = value.match(/^(.*[.,])(\d{7,})$/);
  if (extra) {
    roundUp = Number(extra[2]![MICRO_DECIMALS]) >= 5;
    value = `${extra[1]}${extra[2]!.slice(0, MICRO_DECIMALS)}`;
  }
  try {
    return readMicros(value, 'it') + (roundUp ? 1 : 0);
  } catch {
    throw new BrokerRowError(code, raw.trim());
  }
}

/** Money total of a row: six decimals read exactly, then rounded half-up once to minor units. */
function parseBrokerMinor(raw: string, currency: CurrencyCode): number {
  return priceMicrosToMinor(parseBrokerDecimalMicros(raw, 'amount'), currency);
}

function parseBrokerAction(raw: string): BrokerCsvAction {
  const normalized = normalizeHeader(raw);
  if (['a', 'b', 'buy', 'acquisto', 'acquistato', 'purchase', 'acq'].includes(normalized)) return 'buy';
  if (['v', 's', 'sell', 'vendita', 'venduto', 'sale', 'ven'].includes(normalized)) return 'sell';
  const words = normalized.split(' ');
  if (words.some(word => ['acquisto', 'buy', 'purchase', 'sottoscrizione'].includes(word))) return 'buy';
  if (words.some(word => ['vendita', 'sell', 'sale', 'rimborso', 'redemption'].includes(word))) return 'sell';
  if (words.some(word => ['dividendo', 'dividendi', 'dividend', 'dividends', 'cedola', 'cedole', 'coupon', 'distribuzione', 'provento', 'proventi'].includes(word))) {
    return 'dividend';
  }
  throw new BrokerRowError('action', raw.trim());
}

/** Lowercase, accents stripped, punctuation turned into single spaces: "Quantità" → "quantita", "Prezzo (EUR)" → "prezzo eur". */
function normalizeHeader(raw: string) {
  return raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

/**
 * Header names accepted for each column, in order of preference. A header matches only when it is exactly one of these
 * names once normalized: "Data valuta" (value date) is not the currency and "Data operazione" is not the operation type.
 */
export const brokerColumnAliases = {
  date: ['data operazione', 'data esecuzione', 'data eseguito', 'data contabile', 'data', 'trade date', 'operation date', 'execution date', 'date'],
  isin: ['isin', 'codice isin', 'cod isin', 'isin code'],
  name: ['titolo', 'descrizione titolo', 'nome titolo', 'descrizione', 'strumento', 'nome', 'prodotto', 'name', 'security', 'instrument', 'description', 'product'],
  action: ['operazione', 'tipo operazione', 'tipo', 'segno', 'causale', 'tipologia', 'type', 'transaction type', 'action', 'side'],
  quantity: ['quantita', 'qta', 'quantity', 'qty', 'quote', 'numero quote', 'nominale', 'shares', 'units'],
  price: ['prezzo', 'prezzo unitario', 'prezzo eseguito', 'prezzo medio', 'price', 'unit price'],
  amount: ['controvalore', 'importo', 'controvalore netto', 'importo netto', 'controvalore lordo', 'importo lordo', 'totale', 'amount', 'net amount', 'total'],
  currency: ['valuta', 'divisa', 'currency', 'ccy', 'valuta titolo', 'divisa titolo'],
} as const;

export type BrokerColumn = keyof typeof brokerColumnAliases;

export function matchBrokerColumns(headers: readonly string[]): Record<BrokerColumn, number> {
  const normalized = headers.map(normalizeHeader);
  const used = new Set<number>();
  const result = {} as Record<BrokerColumn, number>;
  for (const column of Object.keys(brokerColumnAliases) as BrokerColumn[]) {
    let index = -1;
    for (const alias of brokerColumnAliases[column]) {
      index = normalized.findIndex((header, position) => header === alias && !used.has(position));
      if (index >= 0) break;
    }
    if (index >= 0) used.add(index);
    result[column] = index;
  }
  return result;
}

function detectDelimiter(header: string) {
  const count = (mark: string) => header.split(mark).length - 1;
  const candidates = [';', '\t', ','].map(mark => [mark, count(mark)] as const);
  const [best] = [...candidates].sort((a, b) => b[1] - a[1]);
  return best && best[1] > 0 ? best[0] : ',';
}

export type BrokerCsvParse = { rows: BrokerCsvRow[]; errors: BrokerIssue[]; missingColumns: BrokerColumn[] };

/**
 * Parses a generic broker CSV export (Italian or English headers, comma, semicolon or tab delimited)
 * into buy/sell/dividend rows ready for preview and import. Rows without a currency column use `defaultCurrency`.
 */
export function parseBrokerCsv(csvText: string, defaultCurrency: CurrencyCode = 'EUR'): BrokerCsvParse {
  const lines = csvText.replace(/^\uFEFF/, '').split(/\r?\n/).filter(line => line.trim() !== '');
  if (lines.length === 0) return { rows: [], errors: [], missingColumns: [] };
  const headerLine = lines[0]!;
  const delimiter = detectDelimiter(headerLine);
  const columns = matchBrokerColumns(splitCsvLine(headerLine, delimiter));
  const missingColumns = (['date', 'isin', 'action'] as const).filter(column => columns[column] < 0) as BrokerColumn[];
  if (columns.quantity < 0 && columns.amount < 0) missingColumns.push('quantity');
  if (missingColumns.length) return { rows: [], errors: [{ line: 1, code: 'columns', detail: missingColumns.join(', ') }], missingColumns };

  const rows: BrokerCsvRow[] = [];
  const errors: BrokerIssue[] = [];
  const field = (fields: string[], column: BrokerColumn) => (columns[column] >= 0 ? fields[columns[column]] ?? '' : '').trim();

  for (let i = 1; i < lines.length; i++) {
    const fields = splitCsvLine(lines[i]!, delimiter);
    const line = i + 1;
    try {
      const date = parseBrokerDate(field(fields, 'date'));
      let isin: string;
      try {
        isin = normalizeIsin(field(fields, 'isin'));
      } catch {
        throw new BrokerRowError('isin', field(fields, 'isin'));
      }
      const name = field(fields, 'name') || isin;
      const action = parseBrokerAction(field(fields, 'action'));
      const currencyText = field(fields, 'currency').toUpperCase();
      let currency: CurrencyCode;
      try {
        currency = currencyText ? parseCurrencyCode(currencyText) : defaultCurrency;
      } catch {
        throw new BrokerRowError('currency', currencyText);
      }
      const quantityText = field(fields, 'quantity');
      const quantityMicros = quantityText ? parseBrokerDecimalMicros(quantityText, 'quantity') : 0;
      if (action !== 'dividend' && quantityMicros <= 0) throw new BrokerRowError('quantity', quantityText);
      const priceText = field(fields, 'price');
      const priceMicros = priceText ? parseBrokerDecimalMicros(priceText, 'price') : null;
      const amountText = field(fields, 'amount');
      const amountMinor = amountText
        ? parseBrokerMinor(amountText, currency)
        : (securityMarketValueMinor(quantityMicros, priceMicros, currency) ?? 0);
      if (action === 'dividend' && amountMinor <= 0) throw new BrokerRowError('amount', amountText);
      rows.push({ line, date, isin, name, action, quantityMicros, priceMicros, amountMinor, currency });
    } catch (failure) {
      if (failure instanceof BrokerRowError) errors.push({ line, code: failure.code, detail: failure.detail });
      else errors.push({ line, code: 'amount' });
    }
  }
  return { rows, errors, missingColumns };
}

/** Stable key of an imported row: the same row of the same file always gets the same key, so it is never applied twice. */
export function brokerRowFingerprint(accountId: string, row: BrokerCsvRow, occurrence: number) {
  return JSON.stringify([accountId, row.date, row.isin, row.action, row.quantityMicros, row.priceMicros, row.amountMinor, row.currency, occurrence]);
}

export type BrokerImportItem = Readonly<{ row: BrokerCsvRow; fingerprint: string; duplicate: boolean }>;

export type BrokerImportPlan = Readonly<{
  items: BrokerImportItem[];
  /** Parse errors and checks against the account (currency, selling more than held). Any error blocks the whole import. */
  errors: BrokerIssue[];
  fresh: number;
  duplicates: number;
}>;

/**
 * Decides what an import would do, without changing anything: the same function runs for the preview and, inside the
 * transaction, for the import itself. Rows already imported (same fingerprint) are skipped; rows in another currency than
 * the account, or selling more than is held, are errors.
 */
export function planBrokerImport(input: {
  accountId: string;
  accountCurrency: CurrencyCode;
  holdings: readonly SecurityHolding[];
  imported: ReadonlySet<string>;
  parsed: Pick<BrokerCsvParse, 'rows' | 'errors'>;
}): BrokerImportPlan {
  const errors: BrokerIssue[] = [...input.parsed.errors];
  const items: BrokerImportItem[] = [];
  const quantities = new Map<string, number>();
  const currencies = new Map<string, CurrencyCode>();
  for (const holding of input.holdings) {
    if (holding.accountId !== input.accountId) continue;
    quantities.set(holding.isin, holding.quantityMicros);
    currencies.set(holding.isin, holding.currency);
  }
  const seen = new Map<string, number>();
  const sorted = [...input.parsed.rows].sort((a, b) => a.date.localeCompare(b.date) || a.line - b.line);
  for (const row of sorted) {
    const base = brokerRowFingerprint(input.accountId, row, 0);
    const occurrence = seen.get(base) ?? 0;
    seen.set(base, occurrence + 1);
    const fingerprint = brokerRowFingerprint(input.accountId, row, occurrence);
    const duplicate = input.imported.has(fingerprint);
    if (row.currency !== input.accountCurrency) {
      errors.push({ line: row.line, code: 'currencyMismatch', detail: row.currency });
      continue;
    }
    const held = currencies.get(row.isin);
    if (held && held !== row.currency) {
      errors.push({ line: row.line, code: 'currencyMismatch', detail: row.currency });
      continue;
    }
    if (duplicate) {
      items.push({ row, fingerprint, duplicate });
      continue;
    }
    const quantity = quantities.get(row.isin);
    if (row.action === 'sell' && (quantity === undefined || quantity < row.quantityMicros)) {
      errors.push({ line: row.line, code: quantity === undefined ? 'unknownSecurity' : 'oversell', detail: row.isin });
      continue;
    }
    items.push({ row, fingerprint, duplicate });
    currencies.set(row.isin, row.currency);
    if (row.action === 'buy') quantities.set(row.isin, (quantity ?? 0) + row.quantityMicros);
    if (row.action === 'sell') quantities.set(row.isin, quantity! - row.quantityMicros);
  }
  errors.sort((a, b) => a.line - b.line);
  const fresh = items.filter(item => !item.duplicate).length;
  return { items, errors, fresh, duplicates: items.length - fresh };
}
