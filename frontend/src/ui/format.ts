import { currencyDecimals } from '@/domain/ledger/money';
import type { Money } from '@/domain/ledger/money';

export type Language = 'it' | 'en';
const locales = { it: 'it-IT', en: 'en-GB' } as const;
const formatters = new Map<string, Intl.NumberFormat>();

function currencyFormat(language: Language, currency: string) {
  const key = `${language}:${currency}`;
  let format = formatters.get(key);
  if (!format) {
    const digits = currencyDecimals[currency as keyof typeof currencyDecimals] ?? 2;
    format = new Intl.NumberFormat(locales[language], {
      style: 'currency', currency, currencyDisplay: 'narrowSymbol', minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: 'always',
    });
    formatters.set(key, format);
  }
  return format;
}

export type AmountParts = { sign: '' | '+' | '−'; main: string; fraction: string };

/**
 * Splits an amount into the bright part and the dimmed decimals, e.g. "3.102," + "77 €".
 * `signed` adds an explicit + for positive values.
 */
export function amountParts({ minorUnits, currency }: Money, language: Language = 'it', signed = false): AmountParts {
  const digits = currencyDecimals[currency] ?? 2;
  const value = Math.abs(minorUnits) / 10 ** digits;
  const parts = currencyFormat(language, currency).formatToParts(value);
  let main = '';
  let fraction = '';
  let seenFraction = false;
  for (const part of parts) {
    if (part.type === 'minusSign' || part.type === 'plusSign') continue;
    if (part.type === 'fraction') seenFraction = true;
    if (seenFraction) fraction += part.value;
    else main += part.value;
  }
  const sign = minorUnits < 0 ? '−' : signed && minorUnits > 0 ? '+' : '';
  return { sign, main: main.replace(/\s+$/, ''), fraction: fraction.replace(/^\s+/, ' ').trimEnd() };
}

export function formatAmount(money: Money, language: Language = 'it', signed = false) {
  const { sign, main, fraction } = amountParts(money, language, signed);
  return `${sign}${main}${fraction}`;
}

export function formatCompact(value: number, language: Language = 'it') {
  return new Intl.NumberFormat(locales[language], { notation: 'compact', maximumFractionDigits: 1 }).format(value);
}

const capitalize = (text: string) => text.charAt(0).toLocaleUpperCase() + text.slice(1);

export function monthLabel(month: string, language: Language = 'it', withYear = true) {
  return capitalize(new Intl.DateTimeFormat(locales[language], { month: 'long', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC' })
    .format(new Date(`${month}-01T00:00:00Z`)));
}

export function dayLabel(date: string, language: Language = 'it') {
  return capitalize(new Intl.DateTimeFormat(locales[language], { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
    .format(new Date(`${date}T00:00:00Z`)));
}

export function shortDate(date: string, language: Language = 'it') {
  return new Intl.DateTimeFormat(locales[language], { day: 'numeric', month: 'short', timeZone: 'UTC' })
    .format(new Date(`${date}T00:00:00Z`));
}

export function shiftMonth(month: string, delta: number) {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + delta);
  return date.toISOString().slice(0, 7);
}

export function shiftDay(date: string, delta: number) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + delta);
  return value.toISOString().slice(0, 10);
}

/** Turns what the person typed ("1.234,50" in Italian, "1,234.50" in English) into "1234.50" for parseMoney. */
export function normalizeAmountInput(text: string, language: Language = 'it') {
  const compact = text.trim().replace(/\s/g, '');
  return (language === 'it' ? compact.replace(/\./g, '').replace(',', '.') : compact.replace(/,/g, '')).replace(/\.$/, '');
}
