import type { Money } from '../../domain/ledger/money.ts';
import { formatAmount, formatCompact } from '../../ui/format.ts';

export function monthChangeLabel(opening: number, total: Money, language: 'it' | 'en') {
  const change = total.minorUnits - opening;
  if (opening === 0) return formatAmount(total, language, true);
  const percent = Math.abs(change / opening) * 100;
  return `${change > 0 ? '+' : '−'}${formatCompact(percent, language, 1)} %`;
}

/** "2 anni e 3 mesi", "5 mesi", "meno di un mese". */
export function remainingLabel(remaining: { years: number; months: number; past: boolean }, t: (text: string, ...args: string[]) => string) {
  if (remaining.past) return t('scaduto');
  const years = remaining.years === 0 ? '' : remaining.years === 1 ? t('1 anno') : t('{0} anni', String(remaining.years));
  const months = remaining.months === 0 ? '' : remaining.months === 1 ? t('1 mese') : t('{0} mesi', String(remaining.months));
  if (!years && !months) return t('meno di un mese');
  return years && months ? t('{0} e {1}', years, months) : years || months;
}

/** "+9,8 %" or "−1,2 %" (a gain is green, a loss stays neutral: never red). */
export function percentLabel(basisPoints: number | null, language: 'it' | 'en') {
  if (basisPoints === null) return '';
  return `${basisPoints > 0 ? '+' : basisPoints < 0 ? '−' : ''}${formatCompact(Math.abs(basisPoints) / 100, language, 1)} %`;
}

