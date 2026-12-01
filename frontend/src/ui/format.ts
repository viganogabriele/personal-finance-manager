import { decimalParts } from '../domain/ledger/money.ts';
import type { Money } from '../domain/ledger/money.ts';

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

export function currencySymbol(currency: string) {
  return symbols[currency] ?? currency;
}

/** 1234567 → "1.234.567" (it) or "1,234,567" (en). */
export function groupDigits(value: number, language: Language = 'it') {
  const digits = String(Math.trunc(Math.abs(value)));
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, separators[language].group);
}

export type AmountParts = { sign: '' | '+' | '−'; main: string; fraction: string };

/**
 * Splits an amount into the bright part and the dimmed decimals, e.g. "3.102," + "77 €".
 * `signed` adds an explicit + for positive values. Italian puts the symbol after ("1.234,56 €"), English before ("€1,234.56").
 */
export function amountParts(money: Money, language: Language = 'it', signed = false): AmountParts {
  const { whole, fraction } = decimalParts(money);
  const { decimal } = separators[language];
  const symbol = currencySymbol(money.currency);
  const number = groupDigits(whole, language);
  const sign = money.minorUnits < 0 ? '−' : signed && money.minorUnits > 0 ? '+' : '';
  if (language === 'it') return { sign, main: `${number}${fraction ? decimal : ''}`, fraction: `${fraction} ${symbol}` };
  const prefix = symbol.length > 1 ? `${symbol} ` : symbol;
  return { sign, main: `${prefix}${number}${fraction ? decimal : ''}`, fraction };
}

export function formatAmount(money: Money, language: Language = 'it', signed = false) {
  const { sign, main, fraction } = amountParts(money, language, signed);
  return `${sign}${main}${fraction}`;
}

export function formatCompact(value: number, language: Language = 'it') {
  const absolute = Math.abs(value);
  const decimal = separators[language].decimal;
  const short = (scaled: number, suffix: string) => `${(Math.round(scaled * 10) / 10).toString().replace('.', decimal)}${suffix}`;
  const sign = value < 0 ? '−' : '';
  if (absolute >= 1_000_000) return `${sign}${short(absolute / 1_000_000, language === 'it' ? ' Mln' : 'M')}`;
  if (absolute >= 1_000) return `${sign}${short(absolute / 1_000, language === 'it' ? ' k' : 'K')}`;
  return `${sign}${short(absolute, '')}`;
}

const capitalize = (text: string) => text.charAt(0).toLocaleUpperCase() + text.slice(1);

function parseDay(date: string) {
  const [year, month, day] = date.split('-').map(Number);
  return { year, month, day, weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay() };
}

export function monthLabel(month: string, language: Language = 'it', withYear = true) {
  const { year, month: index } = parseDay(`${month}-01`);
  return `${capitalize(months[language][index - 1])}${withYear ? ` ${year}` : ''}`;
}

export function dayLabel(date: string, language: Language = 'it') {
  const { month, day, weekday } = parseDay(date);
  const names = `${capitalize(weekdays[language][weekday])} ${day} ${months[language][month - 1]}`;
  return language === 'it' ? names : `${capitalize(weekdays.en[weekday])}, ${day} ${months.en[month - 1]}`;
}

export function shortDate(date: string, language: Language = 'it') {
  const { month, day } = parseDay(date);
  return `${day} ${months[language][month - 1].slice(0, 3)}`;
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

/** Turns what the person typed ("1.234,50" in Italian, "1,234.50" in English) into "1234.50" for parseMoney. */
export function normalizeAmountInput(text: string, language: Language = 'it') {
  const compact = text.trim().replace(/\s/g, '');
  return (language === 'it' ? compact.replace(/\./g, '').replace(',', '.') : compact.replace(/,/g, '')).replace(/\.$/, '');
}
