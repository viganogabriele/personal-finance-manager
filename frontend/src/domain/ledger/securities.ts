import { parseAccountingDate } from './accounting-date.ts';
import type { AccountingDate } from './accounting-date.ts';
import type { LedgerAccount } from './ledger.ts';
import { currencyDecimals, parseCurrencyCode } from './money.ts';
import type { CurrencyCode } from './money.ts';
import { currencySymbol, groupDigits, normalizeAmountInput } from '../../ui/format.ts';
import type { Language } from '../../ui/format.ts';

/** 'broker' = trade price read from the broker's file (stored as manual, labelled apart). */
export type PriceSource = 'manual' | 'twelvedata' | 'eodhd' | 'broker';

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


/** FNV-1a 64-bit: a short stable id from a text (two devices importing the same row get the same ids). */
export function stableHash(text: string) {
  let hash = 0xcbf29ce484222325n;
  for (let index = 0; index < text.length; index++) {
    hash ^= BigInt(text.charCodeAt(index));
    hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return hash.toString(16).padStart(16, '0');
}

/** Id of a security created by a broker import: the same account and ISIN always give the same id. */
export function importedSecurityId(accountId: string, isin: string) {
  return `sec-${stableHash(`${accountId}|${isin}`)}`;
}

/** Id of the movement booked for an imported row. */
export function importedMovementId(fingerprint: string) {
  return `broker-${stableHash(fingerprint)}`;
}

/** buy/sell change the quantity; dividend is income; tax (withholding) and fee (commissions, stamp duty) are costs. */
export type BrokerCsvAction = 'buy' | 'sell' | 'dividend' | 'tax' | 'fee';

export type BrokerCsvRow = Readonly<{
  line: number;
  date: AccountingDate;
  /** Null only for costs not tied to a security (stamp duty on the account). */
  isin: string | null;
  name: string;
  action: BrokerCsvAction;
  quantityMicros: number;
  priceMicros: number | null;
  /**
   * Money of the row in minor units, positive: what was paid or received. For costs it is the cost; a dividend written
   * with a minus sign is refused (never turned into income).
   */
  amountMinor: number;
  currency: CurrencyCode;
}>;

export type BrokerIssueCode =
  | 'columns' | 'date' | 'dateOrder' | 'isin' | 'quantity' | 'price' | 'amount' | 'currency' | 'negativeDividend'
  | 'amountMismatch' | 'amountDiffers' | 'currencyMismatch' | 'oversell' | 'unknownSecurity' | 'ignored';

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

/** Lowercase, accents stripped, punctuation turned into single spaces: "Quantità" → "quantita", "Prezzo (EUR)" → "prezzo eur". */
function normalizeHeader(raw: string) {
  return raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

const englishHeaders = new Set([
  'trade date', 'operation date', 'execution date', 'date', 'isin code', 'name', 'security', 'instrument', 'description', 'product',
  'type', 'transaction type', 'action', 'side', 'quantity', 'qty', 'shares', 'units', 'price', 'unit price', 'amount', 'net amount',
  'total', 'currency', 'ccy',
]);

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

const taxWords = ['ritenuta', 'ritenute', 'imposta', 'imposte', 'tassa', 'tasse', 'tax', 'taxes', 'withholding', 'capital gain', 'plusvalenza'];
const feeWords = ['commissione', 'commissioni', 'commission', 'commissions', 'fee', 'fees', 'bollo', 'tobin', 'spese', 'costi', 'costo', 'ftt'];
const dividendWords = ['dividendo', 'dividendi', 'dividend', 'dividends', 'cedola', 'cedole', 'coupon', 'distribuzione', 'provento', 'proventi'];

/** What a row does, or null when it is something else (a transfer, a deposit): those rows are listed as ignored. */
export function brokerAction(raw: string): BrokerCsvAction | null {
  const normalized = normalizeHeader(raw);
  const has = (words: readonly string[]) => words.some(word => ` ${normalized} `.includes(` ${word} `));
  // Costs first: "Ritenuta su dividendo" is a tax, "Commissioni acquisto" a fee, never a dividend or a purchase.
  if (has(taxWords)) return 'tax';
  if (has(feeWords)) return 'fee';
  if (['a', 'b', 'buy', 'acquisto', 'acquistato', 'purchase', 'acq'].includes(normalized)) return 'buy';
  if (['v', 's', 'sell', 'vendita', 'venduto', 'sale', 'ven'].includes(normalized)) return 'sell';
  if (has(dividendWords)) return 'dividend';
  if (has(['acquisto', 'buy', 'purchase', 'sottoscrizione', 'bought'])) return 'buy';
  if (has(['vendita', 'sell', 'sale', 'rimborso', 'redemption', 'sold'])) return 'sell';
  return null;
}

export type NumberFormat = 'comma' | 'dot';
export type DateOrder = 'dmy' | 'mdy';

/** Number of a broker file in its own format: sign kept, six decimals (any further digit rounds half-up). */
function readFileNumber(raw: string, format: NumberFormat): { negative: boolean; micros: number } | null {
  let value = raw.trim().replace(/[\s€$£'"]/g, '').replace(/^\((.*)\)$/, '-$1');
  const negative = /^[-\u2212]/.test(value) || /-$/.test(value);
  value = value.replace(/^[+\-\u2212]/, '').replace(/-$/, '');
  const decimal = format === 'comma' ? ',' : '.';
  const group = format === 'comma' ? '.' : ',';
  const [whole = '', fraction = '', ...extra] = value.split(decimal);
  if (extra.length || !/^\d*$/.test(fraction)) return null;
  if (whole.includes(group) && !new RegExp(`^\\d{1,3}(\\${group}\\d{3})+$`).test(whole)) return null;
  const digits = whole.split(group).join('');
  if (!/^\d+$/.test(digits || (fraction ? '0' : ''))) return null;
  const head = (fraction + '0000000').slice(0, MICRO_DECIMALS + 1);
  const micros = BigInt(digits || '0') * BigInt(MICROS) + BigInt(head.slice(0, MICRO_DECIMALS)) + (Number(head[MICRO_DECIMALS]) >= 5 ? 1n : 0n);
  const result = Number(micros);
  return Number.isSafeInteger(result) ? { negative, micros: result } : null;
}

/** Decides comma or dot decimals from the values themselves; the header language and delimiter only break ties. */
export function detectNumberFormat(samples: readonly string[], fallback: NumberFormat): NumberFormat {
  let comma = 0;
  let dot = 0;
  for (const sample of samples) {
    const value = sample.replace(/[^\d.,]/g, '');
    const lastComma = value.lastIndexOf(',');
    const lastDot = value.lastIndexOf('.');
    if (lastComma >= 0 && lastDot >= 0) {
      if (lastComma > lastDot) comma++;
      else dot++;
    } else if (lastComma >= 0) {
      // "1,234" could be a thousand in a dot file: only a decimal when it cannot be a group.
      if (!/^\d{1,3}(,\d{3})+$/.test(value)) comma++;
    } else if (lastDot >= 0) {
      if (!/^\d{1,3}(\.\d{3})+$/.test(value)) dot++;
    }
  }
  if (comma !== dot) return comma > dot ? 'comma' : 'dot';
  return fallback;
}

const slashDate = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/;

function readFileDate(raw: string, order: DateOrder): AccountingDate {
  const value = raw.trim();
  try {
    const iso = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (iso) return parseAccountingDate(`${iso[1]}-${iso[2]}-${iso[3]}`);
    const parts = value.match(slashDate);
    if (parts) {
      const [day, month] = order === 'dmy' ? [parts[1]!, parts[2]!] : [parts[2]!, parts[1]!];
      return parseAccountingDate(`${parts[3]}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`);
    }
  } catch {
    // Reported below.
  }
  throw new BrokerRowError('date', value);
}

export type BrokerCsvParse = {
  rows: BrokerCsvRow[];
  /** Blocking problems: the file is not imported while there is one. */
  errors: BrokerIssue[];
  /** Shown in the preview, never blocking: amounts that include fees, rows that are not trades. */
  warnings: BrokerIssue[];
  missingColumns: BrokerColumn[];
  numberFormat: NumberFormat;
  dateOrder: DateOrder | null;
  /** Dates such as 03/04/2026 could be either order and nothing in the file tells: the person chooses. */
  dateOrderAmbiguous: boolean;
  headerLine: number;
};

function findHeader(lines: readonly string[]) {
  let best: { index: number; delimiter: string; columns: Record<BrokerColumn, number>; score: number } | null = null;
  for (let index = 0; index < Math.min(lines.length, 30); index++) {
    const delimiter = detectDelimiter(lines[index]!);
    const columns = matchBrokerColumns(splitCsvLine(lines[index]!, delimiter));
    const score = Object.values(columns).filter(position => position >= 0).length;
    const complete = columns.date >= 0 && columns.action >= 0 && (columns.quantity >= 0 || columns.amount >= 0);
    if (complete) return { index, delimiter, columns, complete };
    if (!best || score > best.score) best = { index, delimiter, columns, score };
  }
  return best && { ...best, complete: false };
}

/**
 * Parses a broker CSV export (Italian or English headers; comma, semicolon or tab; comma or dot decimals detected per
 * file; lines before the header skipped). Rows without a currency column use `defaultCurrency`.
 */
export function parseBrokerCsv(csvText: string, defaultCurrency: CurrencyCode = 'EUR', options: { dateOrder?: DateOrder } = {}): BrokerCsvParse {
  const lines = csvText.replace(/^\uFEFF/, '').split(/\r?\n/);
  const empty: BrokerCsvParse = { rows: [], errors: [], warnings: [], missingColumns: [], numberFormat: 'comma', dateOrder: null, dateOrderAmbiguous: false, headerLine: 1 };
  if (!lines.some(line => line.trim())) return empty;
  const header = findHeader(lines);
  if (!header) return empty;
  const { columns, delimiter } = header;
  if (!header.complete) {
    const missingColumns: BrokerColumn[] = (['date', 'action'] as const).filter(column => columns[column] < 0);
    if (columns.quantity < 0 && columns.amount < 0) missingColumns.push('amount');
    return { ...empty, missingColumns, headerLine: header.index + 1, errors: [{ line: header.index + 1, code: 'columns', detail: missingColumns.join(', ') }] };
  }

  const body = lines.map((text, index) => ({ line: index + 1, text })).slice(header.index + 1).filter(item => item.text.trim());
  const records = body.map(item => ({ line: item.line, fields: splitCsvLine(item.text, delimiter) }));
  const field = (fields: string[], column: BrokerColumn) => (columns[column] >= 0 ? fields[columns[column]] ?? '' : '').trim();

  const headerNames = splitCsvLine(lines[header.index]!, delimiter).map(normalizeHeader).filter(Boolean);
  const english = headerNames.filter(name => englishHeaders.has(name)).length > headerNames.length / 2;
  const fallback: NumberFormat = delimiter === ',' || english ? 'dot' : 'comma';
  const numberFormat = detectNumberFormat(records.flatMap(({ fields }) => [field(fields, 'quantity'), field(fields, 'price'), field(fields, 'amount')]).filter(Boolean), fallback);

  const slashDates = records.map(({ fields }) => field(fields, 'date').match(slashDate)).filter(Boolean) as RegExpMatchArray[];
  const firstOver12 = slashDates.some(parts => Number(parts[1]) > 12);
  const secondOver12 = slashDates.some(parts => Number(parts[2]) > 12);
  let dateOrder: DateOrder | null = null;
  let dateOrderAmbiguous = false;
  if (slashDates.length) {
    if (firstOver12 && !secondOver12) dateOrder = 'dmy';
    else if (secondOver12 && !firstOver12) dateOrder = 'mdy';
    else if (!firstOver12 && !secondOver12) {
      dateOrderAmbiguous = true;
      // An Italian file writes day/month; an English one could be either: the person decides.
      dateOrder = options.dateOrder ?? (english || numberFormat === 'dot' ? null : 'dmy');
    } else dateOrder = options.dateOrder ?? 'dmy';
  }
  if (slashDates.length && dateOrder === null) {
    return { ...empty, numberFormat, dateOrderAmbiguous, headerLine: header.index + 1, errors: [{ line: header.index + 1, code: 'dateOrder' }] };
  }

  const rows: BrokerCsvRow[] = [];
  const errors: BrokerIssue[] = [];
  const warnings: BrokerIssue[] = [];
  const number = (raw: string, code: BrokerIssueCode) => {
    const value = readFileNumber(raw, numberFormat);
    if (!value) throw new BrokerRowError(code, raw);
    return value;
  };

  for (const { line, fields } of records) {
    try {
      const actionText = field(fields, 'action');
      const action = brokerAction(actionText);
      if (!action) {
        warnings.push({ line, code: 'ignored', detail: actionText || '—' });
        continue;
      }
      const date = readFileDate(field(fields, 'date'), dateOrder ?? 'dmy');
      const isinText = field(fields, 'isin');
      let isin: string | null = null;
      if (isinText || (action !== 'tax' && action !== 'fee')) {
        try {
          isin = normalizeIsin(isinText);
        } catch {
          throw new BrokerRowError('isin', isinText);
        }
      }
      const currencyText = field(fields, 'currency').toUpperCase();
      let currency: CurrencyCode;
      try {
        currency = currencyText ? parseCurrencyCode(currencyText) : defaultCurrency;
      } catch {
        throw new BrokerRowError('currency', currencyText);
      }
      const name = field(fields, 'name') || isin || actionText;
      const quantityText = field(fields, 'quantity');
      const quantity = quantityText ? number(quantityText, 'quantity') : null;
      const quantityMicros = quantity ? quantity.micros : 0;
      const priceText = field(fields, 'price');
      const price = priceText ? number(priceText, 'price') : null;
      if (price?.negative) throw new BrokerRowError('price', priceText);
      const priceMicros = price ? price.micros : null;
      const amountText = field(fields, 'amount');
      const amount = amountText ? number(amountText, 'amount') : null;
      const amountMinor = amount ? priceMicrosToMinor(amount.micros, currency) : null;

      if (action === 'buy' || action === 'sell') {
        if (quantityMicros <= 0 || (action === 'buy' && quantity?.negative)) throw new BrokerRowError('quantity', quantityText);
        const expected = securityMarketValueMinor(quantityMicros, priceMicros, currency);
        if (amountMinor !== null && expected !== null && expected > 0) {
          // Far from quantity × price means a misread file (decimals, columns): blocking. A little off is fees: a note.
          if (amountMinor * 2 < expected || amountMinor > expected * 2) throw new BrokerRowError('amountMismatch', amountText);
          if (Math.abs(amountMinor - expected) * 100 > expected) warnings.push({ line, code: 'amountDiffers', detail: amountText });
        }
        const total = amountMinor ?? expected;
        if (total === null) throw new BrokerRowError('amount', amountText);
        rows.push({ line, date, isin, name, action, quantityMicros, priceMicros, amountMinor: total, currency });
        continue;
      }
      if (amountMinor === null || amountMinor === 0) throw new BrokerRowError('amount', amountText);
      if (action === 'dividend' && amount!.negative) throw new BrokerRowError('negativeDividend', amountText);
      // Costs are written with either sign depending on the broker: what counts is how much was paid.
      rows.push({ line, date, isin, name, action, quantityMicros: 0, priceMicros: null, amountMinor, currency });
    } catch (failure) {
      if (failure instanceof BrokerRowError) errors.push({ line, code: failure.code, detail: failure.detail });
      else errors.push({ line, code: 'amount' });
    }
  }
  return { rows, errors, warnings, missingColumns: [], numberFormat, dateOrder, dateOrderAmbiguous, headerLine: header.index + 1 };
}

/** Stable key of an imported row: the same row of the same file always gets the same key, so it is never applied twice. */
export function brokerRowFingerprint(accountId: string, row: BrokerCsvRow, occurrence: number) {
  return JSON.stringify([accountId, row.date, row.isin, row.action, row.quantityMicros, row.priceMicros, row.amountMinor, row.currency, occurrence]);
}

export type BrokerImportItem = Readonly<{
  row: BrokerCsvRow;
  fingerprint: string;
  duplicate: boolean;
  /** Dividend: withholding of the same day and security subtracted from it (booked net). */
  taxMinor?: number;
  /** Withholding: line of the dividend it is subtracted from. */
  nettedInto?: number;
}>;

export type BrokerImportPlan = Readonly<{
  items: BrokerImportItem[];
  /** Parse errors and checks against the account (currency, selling more than held). Any error blocks the whole import. */
  errors: BrokerIssue[];
  warnings: BrokerIssue[];
  fresh: number;
  duplicates: number;
}>;

/**
 * Decides what an import would do, without changing anything: the same function runs for the preview and, inside the
 * transaction, for the import itself. Rows already imported (same fingerprint) are skipped; rows in another currency than
 * the account, or selling more than is held, are errors. A withholding on the same day and security as a dividend of the
 * file is subtracted from it, so Interessi count what was really received.
 */
export function planBrokerImport(input: {
  accountId: string;
  accountCurrency: CurrencyCode;
  holdings: readonly SecurityHolding[];
  imported: ReadonlySet<string>;
  parsed: Pick<BrokerCsvParse, 'rows' | 'errors'> & Partial<Pick<BrokerCsvParse, 'warnings'>>;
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
    const held = row.isin ? currencies.get(row.isin) : undefined;
    if (row.currency !== input.accountCurrency || (held && held !== row.currency)) {
      errors.push({ line: row.line, code: 'currencyMismatch', detail: row.currency });
      continue;
    }
    if (duplicate) {
      items.push({ row, fingerprint, duplicate });
      continue;
    }
    const quantity = row.isin ? quantities.get(row.isin) : undefined;
    if (row.action === 'sell' && (quantity === undefined || quantity < row.quantityMicros)) {
      errors.push({ line: row.line, code: quantity === undefined ? 'unknownSecurity' : 'oversell', detail: row.isin ?? '' });
      continue;
    }
    items.push({ row, fingerprint, duplicate });
    if (row.isin && (row.action === 'buy' || row.action === 'sell' || row.action === 'dividend')) currencies.set(row.isin, row.currency);
    if (row.isin && row.action === 'buy') quantities.set(row.isin, (quantity ?? 0) + row.quantityMicros);
    if (row.isin && row.action === 'sell') quantities.set(row.isin, quantity! - row.quantityMicros);
  }
  // Withholdings on a new dividend of the same day and security are netted into it.
  const result = items.map(item => ({ ...item })) as (BrokerImportItem & { taxMinor?: number; nettedInto?: number })[];
  for (const tax of result) {
    if (tax.duplicate || tax.row.action !== 'tax' || !tax.row.isin) continue;
    const sameDayDividends = result.filter(item => !item.duplicate && item.row.action === 'dividend' && item.row.isin === tax.row.isin && item.row.date === tax.row.date);
    const dividend = sameDayDividends.find(item => item.taxMinor === undefined && item.row.amountMinor > tax.row.amountMinor)
      ?? sameDayDividends.find(item => item.row.amountMinor - (item.taxMinor ?? 0) > tax.row.amountMinor)
      ?? sameDayDividends[0];
    if (!dividend) continue;
    tax.nettedInto = dividend.row.line;
    dividend.taxMinor = (dividend.taxMinor ?? 0) + tax.row.amountMinor;
  }
  for (const dividend of result) {
    if (dividend.taxMinor !== undefined && dividend.taxMinor >= dividend.row.amountMinor) {
      errors.push({ line: dividend.row.line, code: 'amount', detail: String(dividend.row.amountMinor - dividend.taxMinor) });
    }
  }
  errors.sort((a, b) => a.line - b.line);
  const fresh = result.filter(item => !item.duplicate).length;
  return { items: result, errors, warnings: [...(input.parsed.warnings ?? [])].sort((a, b) => a.line - b.line), fresh, duplicates: result.length - fresh };
}
