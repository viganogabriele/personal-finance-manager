import { decimalParts } from '@/domain/ledger/money';
import type { Money } from '@/domain/ledger/money';
import { groupDigits, numericDate } from '@/ui/format';
import { color } from '@/ui/theme';

// Legacy screens still use this palette; it maps onto the design tokens in src/ui/theme.ts (dark and light).
export const palette = {
  background: color.bg,
  text: color.text,
  secondary: color.textSecondary,
  border: color.border,
  panel: color.surface,
  lavender: color.accent,
  accent: color.selected,
  accentText: color.onSelected,
  positive: color.positive,
  warning: color.negative,
  warningPanel: color.dangerSurface,
};

export const ledgerFormats = {
  it: { date: { format: (value: Date) => numericDate(value, 'it') }, integer: { format: (value: number) => groupDigits(value, 'it') }, decimal: ',' },
  en: { date: { format: (value: Date) => numericDate(value, 'en') }, integer: { format: (value: number) => groupDigits(value, 'en') }, decimal: '.' },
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
