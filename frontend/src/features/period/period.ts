import { parseAccountingDate } from '../../domain/ledger/accounting-date.ts';
import type { Language } from '../../i18n/messages.ts';
import { monthLabel, shiftDay, shiftMonth, shortDate, shortDayLabel } from '../../ui/format.ts';
import { monthPeriod } from '../insights/summary.ts';
import type { Period } from '../insights/summary.ts';

/**
 * The period the screens look at, like 1Money's: a day, a week (Monday to Sunday), a month, a year, a custom range or
 * everything. `anchor` is any date inside the period (YYYY-MM-DD); `range` is used only by the custom range.
 * Pure: the period picker, Categorie, Movimenti and Analisi share it, and the Node tests import it.
 */
export type PeriodMode = 'day' | 'week' | 'month' | 'year' | 'range' | 'all';
export type PeriodSelection = { mode: PeriodMode; anchor: string; range: Period };

export const periodModes: readonly PeriodMode[] = ['day', 'week', 'month', 'year', 'range', 'all'];

export function thisMonth(today: string): PeriodSelection {
  return { mode: 'month', anchor: today, range: monthPeriod(today.slice(0, 7)) };
}

function weekOf(date: string): Period {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  const from = shiftDay(date, -((weekday + 6) % 7));
  return { from, to: shiftDay(from, 6) };
}

/** The dates the selection covers; null for "everything". */
export function resolvePeriod(selection: PeriodSelection): Period | null {
  const { mode, anchor, range } = selection;
  switch (mode) {
    case 'day': return { from: anchor, to: anchor };
    case 'week': return weekOf(anchor);
    case 'month': return monthPeriod(anchor.slice(0, 7));
    case 'year': return { from: `${anchor.slice(0, 4)}-01-01`, to: `${anchor.slice(0, 4)}-12-31` };
    case 'range': return range.from <= range.to ? range : { from: range.to, to: range.from };
    case 'all': return null;
  }
}

/** Whether ‹ › can move the selection (not for a custom range or everything). */
export function canShift(selection: PeriodSelection) {
  return selection.mode !== 'range' && selection.mode !== 'all';
}

/** The previous (‑1) or next (+1) day, week, month or year. */
export function shiftSelection(selection: PeriodSelection, delta: number): PeriodSelection {
  const { mode, anchor } = selection;
  if (!canShift(selection)) return selection;
  const next = mode === 'day' ? shiftDay(anchor, delta)
    : mode === 'week' ? shiftDay(weekOf(anchor).from, delta * 7)
      : `${shiftMonth(anchor.slice(0, 7), delta * (mode === 'year' ? 12 : 1))}-01`;
  return { ...selection, anchor: next };
}

/** True when the selection is the day, week, month or year that contains today (‹ › stop at the future otherwise). */
export function isCurrent(selection: PeriodSelection, today: string) {
  const period = resolvePeriod(selection);
  return !!period && selection.mode !== 'range' && period.from <= today && today <= period.to;
}

/**
 * The same span just before, to compare with ("vs novembre"). A period still in progress is compared with the same
 * number of days of the previous one (3 December → 1–3 November). Null for a custom range longer than a year or "everything".
 */
export function previousPeriod(selection: PeriodSelection, today: string): Period | null {
  const period = resolvePeriod(selection);
  if (!period) return null;
  if (selection.mode === 'range') {
    const days = Math.round((Date.parse(`${period.to}T00:00:00Z`) - Date.parse(`${period.from}T00:00:00Z`)) / 86_400_000) + 1;
    if (days > 366) return null;
    return { from: shiftDay(period.from, -days), to: shiftDay(period.from, -1) };
  }
  const previous = resolvePeriod(shiftSelection(selection, -1))!;
  if (!(period.from <= today && today <= period.to)) return previous;
  // In progress: cut the previous period at the same offset, clamped to its own end (31 March → 28/29 February).
  const offset = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${period.from}T00:00:00Z`)) / 86_400_000);
  const cut = shiftDay(previous.from, offset);
  return { from: previous.from, to: cut < previous.to ? cut : previous.to };
}

type Translate = (text: string, ...values: (string | number)[]) => string;

/** "Dicembre", "Dicembre 2025", "Oggi", "Ieri", "1 dic - 7 dic", "2026", "3 nov - 4 dic", "Tutto il periodo". */
export function periodLabel(selection: PeriodSelection, language: Language, today: string, t: Translate) {
  const period = resolvePeriod(selection);
  const year = today.slice(0, 4);
  switch (selection.mode) {
    case 'all': return t('Tutto il periodo');
    case 'year': return selection.anchor.slice(0, 4);
    case 'month': return monthLabel(selection.anchor.slice(0, 7), language, selection.anchor.slice(0, 4) !== year);
    case 'day':
      if (selection.anchor === today) return t('Oggi');
      if (selection.anchor === shiftDay(today, -1)) return t('Ieri');
      return shortDayLabel(selection.anchor, language, year);
    default: {
      if (selection.mode === 'week' && period && period.from <= today && today <= period.to) return t('Questa settimana');
      const { from, to } = period!;
      if (from === to) return shortDayLabel(from, language, year);
      const withYear = (date: string) => date.slice(0, 4) !== year ? `${shortDate(date, language)} ${date.slice(0, 4)}` : shortDate(date, language);
      return `${withYear(from)} - ${withYear(to)}`;
    }
  }
}

/** The noun used in sentences: "a dicembre", "oggi", "questa settimana", "nel periodo". */
export function periodPhrase(selection: PeriodSelection, language: Language, today: string, t: Translate) {
  const period = resolvePeriod(selection);
  const current = isCurrent(selection, today);
  switch (selection.mode) {
    case 'month': {
      const name = monthLabel(selection.anchor.slice(0, 7), language, selection.anchor.slice(0, 4) !== today.slice(0, 4));
      return t('a {0}', language === 'it' ? name.toLowerCase() : name);
    }
    case 'day': return selection.anchor === today ? t('oggi') : t('il {0}', shortDate(selection.anchor, language));
    case 'week': return current ? t('questa settimana') : t('nella settimana');
    case 'year': return t('nel {0}', selection.anchor.slice(0, 4));
    case 'all': return t('in totale');
    default: return period ? t('nel periodo') : t('in totale');
  }
}

/** Label of the comparison: "vs novembre", "vs ieri", "vs settimana prima", "vs 2025", "vs periodo prima". */
export function comparisonLabel(selection: PeriodSelection, language: Language, t: Translate) {
  switch (selection.mode) {
    case 'month': {
      const name = monthLabel(shiftMonth(selection.anchor.slice(0, 7), -1), language, false);
      return t('vs {0}', language === 'it' ? name.toLowerCase() : name);
    }
    case 'day': return t('vs giorno prima');
    case 'week': return t('vs settimana prima');
    case 'year': return t('vs {0}', String(Number(selection.anchor.slice(0, 4)) - 1));
    default: return t('vs periodo prima');
  }
}

/** Reads a selection from a route parameter, including "week:2026-11-03" for a week. */
export function parsePeriodParam(value: string | undefined, today: string): PeriodSelection | undefined {
  if (!value) return undefined;
  const base = thisMonth(today);
  if (value === 'all') return { ...base, mode: 'all' };

  try {
    if (/^\d{4}$/.test(value)) return { ...base, mode: 'year', anchor: parseAccountingDate(`${value}-01-01`) };
    if (/^\d{4}-\d{2}$/.test(value)) return { ...base, mode: 'month', anchor: parseAccountingDate(`${value}-01`) };
    if (value.startsWith('week:')) return { ...base, mode: 'week', anchor: parseAccountingDate(value.slice(5)) };
    const range = /^(\d{4}-\d{2}-\d{2})\.\.(\d{4}-\d{2}-\d{2})$/.exec(value);
    if (range) {
      const from = parseAccountingDate(range[1]);
      const to = parseAccountingDate(range[2]);
      return { ...base, mode: 'range', anchor: from, range: { from, to } };
    }
    return { ...base, mode: 'day', anchor: parseAccountingDate(value) };
  } catch {
    return undefined;
  }
}

/** The inverse of parsePeriodParam, used when opening Movimenti for the same period as Analisi. */
export function periodParam(selection: PeriodSelection): string {
  switch (selection.mode) {
    case 'all': return 'all';
    case 'year': return selection.anchor.slice(0, 4);
    case 'month': return selection.anchor.slice(0, 7);
    case 'day': return selection.anchor;
    case 'week': return `week:${selection.anchor}`;
    case 'range': {
      const { from, to } = resolvePeriod(selection)!;
      return `${from}..${to}`;
    }
  }
}
