import { parseAccountingDate } from '../../domain/ledger/accounting-date.ts';
import type { AccountingDate } from '../../domain/ledger/accounting-date.ts';
import { currencyDecimals, parseMoney } from '../../domain/ledger/money.ts';
import { normalizeAmountInput } from '../../ui/format.ts';

type Confidence = 'high' | 'low' | 'missing';
type Field<T> = { value: T | null; confidence: Confidence };
export type ReceiptLine = { label: string; minorUnits: number; confidence: 'high' | 'low' };
export type ParsedReceipt = {
  checkCurrency?: boolean;
  merchant: Field<string>;
  date: Field<AccountingDate>;
  total: Field<number>;
  lines: ReceiptLine[];
};

const price = /(?:^|\s)(?:EUR\s*|€\s*)?([-−]?\d+(?:[.,]\d{3})*[.,]\d{2})\s*(?:€|EUR)?\s*[A-D]?$/i;
const totalLabel = /^(?:TOTALE|TOTAL)(?:\s+(?:COMPLESSIVO|DA PAGARE|DOCUMENTO|EURO|EUR|€))?\s*[:=]?\s*(?=\d|€|EUR|$)/i;
const metadata = /^(?:SUB[ -]?TOTALE|TOTALE|TOTAL|DI CUI|IVA|IMPONIBILE|CONTANTI|CARTA|CREDITO|PAGAM\w*|RESTO|ARROTONDAMENTO|DOCUMENTO|DATA|ORA|P\.?\s*IVA|PARTITA IVA|CODICE FISCALE|C\.?\s*F\.?\s|VIA|VIALE|PIAZZA|TEL\b|GRAZIE|NUMERO|N\.|DESCRIZIONE|REPARTO|IMPORTO)/i;

function readPrice(line: string) {
  const match = line.match(price);
  if (!match) return;
  try {
    const minorUnits = parseMoney(normalizeAmountInput(match[1]), 'EUR').minorUnits;
    return { minorUnits, offset: match.index ?? 0 };
  } catch {
    return undefined;
  }
}

function readDate(line: string) {
  const match = line.match(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/);
  const iso = line.match(/\b\d{4}-\d{2}-\d{2}\b/);
  try {
    if (iso) return parseAccountingDate(iso[0]);
    if (match) {
      const [, day, month, year] = match;
      return parseAccountingDate(`${year.length === 2 ? '20' + year : year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`);
    }
  } catch { /* Leave unreadable dates for the user. */ }
}

// Look for currency context, not arbitrary three-letter words in the merchant name.
function hasForeignCurrency(row: string) {
  if (/[$£¥₹₩₺₽₫₴₪฿]/u.test(row)) return true;
  const codes = [
    row.match(/\b(?:currency|valuta)\s*[:=]?\s*([a-z]{3})\b/i)?.[1],
    row.match(/^([A-Z]{3})$/)?.[1],
    ...Array.from(row.matchAll(/\b([A-Z]{3})\s*\d+(?:[.,]\d+)*\b/gi), match => match[1]),
    ...Array.from(row.matchAll(/\d+(?:[.,]\d+)*\s*([A-Z]{3})\b/gi), match => match[1]),
  ];
  return codes.some(code => code && code.toUpperCase() !== 'EUR' && Object.hasOwn(currencyDecimals, code.toUpperCase()));
}

export function parseReceipt(text: string, readingConfidence = 100): ParsedReceipt {
  const rows = text.split(/\r?\n/).map(line => line.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const reliable = readingConfidence >= 75;
  const dates = [...new Set(rows.flatMap(row => readDate(row) ?? []))];
  const date = dates[0] ?? null;
  const firstTotal = rows.findIndex(row => totalLabel.test(row));
  const body = firstTotal < 0 ? rows : rows.slice(0, firstTotal);
  const merchant = body.slice(0, 6).find(row =>
    /\p{L}{2}/u.test(row) && !metadata.test(row) && !readPrice(row) && !readDate(row) && !/^\d/.test(row),
  ) ?? null;
  const lines: ReceiptLine[] = body.flatMap(row => {
    const cost = readPrice(row);
    if (!cost || metadata.test(row) || readDate(row)) return [];
    const label = row.slice(0, cost.offset).trim();
    return /\p{L}/u.test(label) ? [{ label, minorUnits: cost.minorUnits, confidence: 'low' }] : [];
  });
  const totals = rows.flatMap((row, index) => {
    const label = row.match(totalLabel);
    if (!label) return [];
    const remainder = row.slice(label[0].length);
    const next = rows[index + 1] ?? '';
    const candidate = readPrice(remainder || (/^(?:EUR |€|\d)/i.test(next) ? next : ''))?.minorUnits;
    return candidate !== undefined && candidate > 0 ? [candidate] : [];
  });
  const sum = lines.reduce((amount, row) => amount + row.minorUnits, 0);
  const reconciled = lines.length > 0 && totals.includes(sum);
  const checkCurrency = rows.some(hasForeignCurrency);
  const total = checkCurrency ? null : reconciled ? sum : totals[0] ?? (sum > 0 ? sum : null);
  const verified = !checkCurrency && reliable && reconciled && totals.every(value => value === total);
  return {
    ...(checkCurrency ? { checkCurrency: true } : {}),
    merchant: { value: merchant, confidence: !merchant ? 'missing' : reliable && merchant === rows[0] ? 'high' : 'low' },
    date: { value: date, confidence: !date ? 'missing' : reliable && dates.length === 1 ? 'high' : 'low' },
    total: { value: total, confidence: total === null ? 'missing' : verified ? 'high' : 'low' },
    lines: lines.map(line => ({ ...line, confidence: verified ? 'high' : 'low' })),
  };
}
