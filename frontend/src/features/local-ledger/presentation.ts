import { decimalParts } from '@/domain/ledger/money';
import type { Money } from '@/domain/ledger/money';

export const palette = {
  background: '#101010',
  text: '#f5f2ed',
  secondary: '#b4afa7',
  border: '#383632',
  panel: '#1c1b19',
  lavender: '#eee1d4',
  accent: '#eeb284',
  accentText: '#26180e',
  positive: '#bbd7b8',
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
