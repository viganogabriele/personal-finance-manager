import { currencyDecimals } from '../domain/ledger/money.ts';
import type { CurrencyCode, ExactMoney, Money } from '../domain/ledger/money.ts';

/**
 * Number and date formatting written by hand instead of Intl: Hermes on iPhone (Expo Go) lacks parts of
 * Intl.NumberFormat (e.g. formatToParts) and has patchy DateTimeFormat support, and the output must be
 * identical on every platform.
 */
export type Language = 'it' | 'en';

const separators = { it: { group: '.', decimal: ',' }, en: { group: ',', decimal: '.' } } as const;
const symbols: Record<string, string> = { EUR: '€', USD: '$', GBP: '£', JPY: '¥', INR: '₹' };
const months = {
  it: ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
} as const;
const weekdays = {
  it: ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'],
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
} as const;

/** Localized currency name ("euro", "US Dollar"), or undefined where Intl.DisplayNames is missing (Hermes). */
export function currencyName(code: string, language: Language = 'it') {
  try {
    if (typeof Intl.DisplayNames !== 'function') return undefined;
    return new Intl.DisplayNames([language], { type: 'currency' }).of(code);
  } catch {
    return undefined;
  }
}

export function currencySymbol(currency: string) {
  return symbols[currency] ?? currency;
}

/** 1234567 → "1.234.567" (it) or "1,234,567" (en). */
export function groupDigits(value: number | bigint, language: Language = 'it') {
  const digits = String(typeof value === 'bigint' ? (value < 0n ? -value : value) : Math.trunc(Math.abs(value)));
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, separators[language].group);
}

export type AmountParts = { sign: '' | '+' | '−'; main: string; fraction: string };

/**
 * Splits an amount into the bright part and the dimmed decimals, e.g. "3.102," + "77 €".
 * `signed` adds an explicit + for positive values. Italian puts the symbol after ("1.234,56 €"), English before ("€1,234.56").
 */
export function amountParts(money: Money | ExactMoney, language: Language = 'it', signed = false): AmountParts {
  const { currency } = money;
  const minorUnits = BigInt(money.minorUnits);
  const precision = currencyDecimals[currency];
  const scale = 10n ** BigInt(precision);
  const absolute = minorUnits < 0n ? -minorUnits : minorUnits;
  const whole = absolute / scale;
  const fraction = precision ? String(absolute % scale).padStart(precision, '0') : '';
  const { decimal } = separators[language];
  const symbol = currencySymbol(money.currency);
  const number = groupDigits(whole, language);
  const sign = money.minorUnits < 0 ? '−' : signed && money.minorUnits > 0 ? '+' : '';
  if (language === 'it') return { sign, main: `${number}${fraction ? decimal : ''}`, fraction: `${fraction} ${symbol}` };
  const prefix = symbol.length > 1 ? `${symbol} ` : symbol;
  return { sign, main: `${prefix}${number}${fraction ? decimal : ''}`, fraction };
}

export function formatAmount(money: Money | ExactMoney, language: Language = 'it', signed = false) {
  const { sign, main, fraction } = amountParts(money, language, signed);
  return `${sign}${main}${fraction}`;
}

export function formatCompact(value: number, language: Language = 'it', decimals = 1) {
  const absolute = Math.abs(value);
  const decimal = separators[language].decimal;
  const short = (scaled: number, suffix: string) => `${(Math.round(scaled * 10) / 10).toString().replace('.', decimal)}${suffix}`;
  // Round first, then choose the unit: 999 950 is "1 Mln", not "1000 k".
  const rounded = (scaled: number) => Math.round(scaled * 10) / 10;
  const sign = value < 0 && Number(absolute.toFixed(decimals)) !== 0 ? '−' : '';
  if (absolute >= 1_000_000 || rounded(absolute / 1_000) >= 1_000) return `${sign}${short(absolute / 1_000_000, language === 'it' ? ' Mln' : 'M')}`;
  if (absolute >= 1_000 || Number(absolute.toFixed(decimals)) >= 1_000) return `${sign}${short(absolute / 1_000, language === 'it' ? ' k' : 'K')}`;
  return `${sign}${String(Number(absolute.toFixed(decimals))).replace('.', decimal)}`;
}

/**
 * Whole amount for a chart axis: "8.000 €", "−500 €", "1,2 Mln €" (it) / "€8,000" (en). `minorUnits` may be fractional
 * (round tick values).
 */
export function axisAmount(minorUnits: number, currency: CurrencyCode, language: Language = 'it') {
  const whole = minorUnits / 10 ** currencyDecimals[currency];
  const sign = whole < 0 && Math.round(Math.abs(whole)) !== 0 ? '−' : '';
  const symbol = currencySymbol(currency);
  const number = Math.abs(whole) >= 1_000_000 ? formatCompact(Math.abs(whole), language, 1) : groupDigits(Math.round(Math.abs(whole)), language);
  return language === 'it' ? `${sign}${number} ${symbol}` : `${sign}${symbol.length > 1 ? `${symbol} ` : symbol}${number}`;
}

/** "3 dic 2025" when the year is not `currentYear`, "3 dic" otherwise. */
export function dateWithYear(date: string, language: Language = 'it', currentYear?: string) {
  return currentYear && date.slice(0, 4) !== currentYear ? `${shortDate(date, language)} ${date.slice(0, 4)}` : shortDate(date, language);
}

const capitalize = (text: string) => text.charAt(0).toLocaleUpperCase() + text.slice(1);

function parseDay(date: string) {
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number);
  return { year, month, day, weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay() };
}

export function monthLabel(month: string, language: Language = 'it', withYear = true) {
  const { year, month: index } = parseDay(`${month}-01`);
  return `${capitalize(months[language][index - 1] ?? '')}${withYear ? ` ${year}` : ''}`;
}

export function dayLabel(date: string, language: Language = 'it') {
  const { month, day, weekday } = parseDay(date);
  const names = `${capitalize(weekdays[language][weekday] ?? '')} ${day} ${months[language][month - 1] ?? ''}`;
  return language === 'it' ? names : `${capitalize(weekdays.en[weekday] ?? '')}, ${day} ${months.en[month - 1] ?? ''}`;
}

/** "Gio 3 dic" / "Thu 3 Dec", with the year when it is not `currentYear`: fits a 390 px row without truncation (AUDIT T-10). */
export function shortDayLabel(date: string, language: Language = 'it', currentYear?: string) {
  const { year, month, day, weekday } = parseDay(date);
  const short = (text: string) => capitalize(text.slice(0, 3));
  const monthText = (months[language][month - 1] ?? '').slice(0, 3);
  const label = `${short(weekdays[language][weekday] ?? '')} ${day} ${language === 'it' ? monthText : capitalize(monthText)}`;
  return currentYear && String(year) !== currentYear ? `${label} ${year}` : label;
}

export function shortDate(date: string, language: Language = 'it') {
  const { month, day } = parseDay(date);
  return `${day} ${(months[language][month - 1] ?? '').slice(0, 3)}`;
}

/** "26/12/01"-style short date used by legacy screens: dd/mm/yy (it) or dd/mm/yyyy (en). */
export function numericDate(value: Date, language: Language = 'it') {
  const pad = (number: number) => String(number).padStart(2, '0');
  const year = value.getUTCFullYear();
  return `${pad(value.getUTCDate())}/${pad(value.getUTCMonth() + 1)}/${language === 'it' ? pad(year % 100) : year}`;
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

/** Returns the canonical decimal accepted by parseMoney. */
export function normalizeAmountInput(text: string, language: Language = 'it', currency: CurrencyCode = 'EUR', precision: number = currencyDecimals[currency]) {
  const value = text.trim().replace(/^−/, '-');
  const { group, decimal } = separators[language];


  function read(decimalMark: string, groupMark: string) {
    const [whole = '', fraction, ...extra] = value.split(decimalMark);
    if (extra.length || (fraction !== undefined && (!precision || !/^\d*$/.test(fraction) || fraction.length > precision))) {
      return undefined;
    }
    const sign = whole.startsWith('-') ? '-' : '';
    const groups = whole.slice(sign.length).split(groupMark);
    const [first = '', ...rest] = groups;
    // ",50" is a natural way to write 0,50.
    if (first === '' && !rest.length && fraction) return `${sign}0.${fraction}`;
    if (!/^\d+$/.test(first) || (rest.length && (first.length > 3 || rest.some(part => !/^\d{3}$/.test(part))))) {
      return undefined;
    }
    return sign + groups.join('') + (fraction ? '.' + fraction : '');
  }

  const local = read(decimal, group);
  const alternate = read(group, decimal);
  // A single three-digit group can also be a decimal for currencies such as KWD.
  // The local decimal mark is explicit; require disambiguation for the local grouping mark.
  if (local !== undefined && alternate !== undefined && local !== alternate && !value.includes(decimal)) {
    throw new Error('Ambiguous amount. Use the local decimal mark or remove thousands separators.');
  }
  if (local !== undefined && (value.includes(decimal) || alternate === undefined)) return local;
  if (alternate !== undefined && (!value.includes(decimal) || value.includes(group) || precision === 0 || value.split(decimal).length > 2)) {
    return alternate;
  }
  throw new Error('Invalid amount or decimal precision.');
}
