import { decimalParts } from '@/domain/ledger/money';
import type { Money } from '@/domain/ledger/money';

// Legacy screens still use this palette; it maps onto the design tokens in src/ui/theme.ts.
export const palette = {
  background: '#0A0A0A',
  text: '#F5F5F5',
  secondary: '#8C8C8C',
  border: '#242424',
  panel: '#161616',
  lavender: '#F3A07A',
  accent: '#F5F5F5',
  accentText: '#0A0A0A',
  positive: '#3DD68C',
  warning: '#F7A29F',
  warningPanel: '#2A1716',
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
  const { whole, fraction } = decimalParts({ minorUnits, currency });
  const sign = minorUnits < 0 ? '−' : minorUnits > 0 ? '+' : '';
  return `${sign}${format.integer.format(whole)}${fraction ? format.decimal + fraction : ''} ${currency}`;
}

export function today() {
  const date = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function amountInput(money: Money, language: keyof typeof ledgerFormats = 'it') {
  const { whole, fraction } = decimalParts(money);
  return `${money.minorUnits < 0 ? '-' : ''}${whole}${fraction ? ledgerFormats[language].decimal + fraction : ''}`;
}
