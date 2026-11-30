import type { Money } from '@/domain/ledger/money';

export const palette = {
  background: '#171820',
  text: '#efedf5',
  secondary: '#b8b4c4',
  border: '#343341',
  panel: '#272638',
  lavender: '#cbb6e8',
  accent: '#d8ed94',
  accentText: '#1e2617',
  positive: '#a6cf96',
  warning: '#f5c4b4',
  warningPanel: '#392d30',
};

export const dateFormat = new Intl.DateTimeFormat('it-IT', { dateStyle: 'short', timeZone: 'UTC' });
const integerFormat = new Intl.NumberFormat('it-IT', { useGrouping: 'always' });

export function formatDelta({ minorUnits, currency }: Money) {
  const absolute = Math.abs(minorUnits);
  const cents = absolute % 100;
  const wholeUnits = integerFormat.format((absolute - cents) / 100);
  const sign = minorUnits < 0 ? '−' : minorUnits > 0 ? '+' : '';
  return `${sign}${wholeUnits},${String(cents).padStart(2, '0')} ${currency}`;
}

export function today() {
  const date = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function amountInput(money: Money) {
  return formatDelta(money).replace(/^\+/, '').replaceAll('.', '').split(' ')[0].replace('−', '-');
}
