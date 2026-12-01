import type { Money } from '@/domain/ledger/money';

export const palette = {
  background: '#131416',
  text: '#f3f4f0',
  secondary: '#b6b9b7',
  border: '#363a3c',
  panel: '#1c1e21',
  lavender: '#c8c4ff',
  accent: '#d7efa5',
  accentText: '#1c2514',
  positive: '#b9dfad',
  warning: '#f5c4b4',
  warningPanel: '#392d30',
};

const locales = { it: 'it-IT', en: 'en-GB' } as const;

export const ledgerFormats = {
  it: {
    date: new Intl.DateTimeFormat(locales.it, { dateStyle: 'short', timeZone: 'UTC' }),
    integer: new Intl.NumberFormat(locales.it, { useGrouping: 'always' }),
    decimal: ',',
  },
  en: {
    date: new Intl.DateTimeFormat(locales.en, { dateStyle: 'short', timeZone: 'UTC' }),
    integer: new Intl.NumberFormat(locales.en, { useGrouping: 'always' }),
    decimal: '.',
  },
};

export function formatDelta({ minorUnits, currency }: Money, language: keyof typeof ledgerFormats = 'it') {
  const format = ledgerFormats[language];
  const absolute = Math.abs(minorUnits);
  const cents = absolute % 100;
  const wholeUnits = format.integer.format((absolute - cents) / 100);
  const sign = minorUnits < 0 ? '−' : minorUnits > 0 ? '+' : '';
  return `${sign}${wholeUnits}${format.decimal}${String(cents).padStart(2, '0')} ${currency}`;
}

export function today() {
  const date = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function amountInput({ minorUnits }: Money, language: keyof typeof ledgerFormats = 'it') {
  const absolute = Math.abs(minorUnits);
  const cents = absolute % 100;
  const sign = minorUnits < 0 ? '-' : '';
  return `${sign}${(absolute - cents) / 100}${ledgerFormats[language].decimal}${String(cents).padStart(2, '0')}`;
}
