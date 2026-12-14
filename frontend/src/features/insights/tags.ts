import { allocate, categorySlices } from '../../domain/ledger/category-parts.ts';
import type { Movement } from '../../domain/ledger/ledger.ts';
import type { CurrencyCode } from '../../domain/ledger/money.ts';
import { expenseOutcomes, ownShareMovements } from '../../domain/ledger/reimbursements.ts';
import type { Reimbursements } from '../../domain/ledger/reimbursements.ts';
import { tagWords } from '../quick-add/note-tags.ts';

import type { Period } from './summary.ts';

/**
 * P7-03 · Analisi per etichetta. A movement's tags are the words of its `tag` text. Two spellings are the same tag
 * when they differ only in case or accents (#Vacanza, #vacanza, #vacanzà); a movement with two tags counts in both,
 * never twice in the same one. Totals are per currency and never mix currencies.
 */

const keys = new Map<string, string>();

/** The identity of a tag: lower case, without accents. Cached: lists call it for every word of every movement. */
export function tagKey(word: string) {
  const cached = keys.get(word);
  if (cached !== undefined) return cached;
  const key = computeTagKey(word);
  if (keys.size > 5000) keys.clear();
  keys.set(word, key);
  return key;
}

function computeTagKey(word: string) {
  let text = word.replace(/^#+/, '').toLowerCase();
  try {
    // Hermes (iPhone) has String.prototype.normalize; the guard keeps an older engine working, accents included.
    text = text.normalize('NFD').replace(/[̀-ͯ]/g, '');
  } catch {
    // Keep the lower-case text.
  }
  return text;
}

/** The distinct tags of a stored tag text, in order, each with its key and the spelling found. */
export function movementTags(tag: string): { key: string; label: string }[] {
  const seen = new Map<string, string>();
  for (const word of tagWords(tag)) {
    const key = tagKey(word);
    if (key && !seen.has(key)) seen.set(key, word);
  }
  return [...seen].map(([key, label]) => ({ key, label }));
}

export type TagEntry = { movement: Movement; tag: string };
export type TagAmounts = { paid: bigint; own: bigint; income: bigint };
export type TagTotals = {
  key: string;
  /** The spelling of the most recent movement. */
  label: string;
  count: number;
  byCurrency: Map<CurrencyCode, TagAmounts>;
};

const zero = (): TagAmounts => ({ paid: 0n, own: 0n, income: 0n });

function inPeriod(date: string, period: Period | null) {
  return !period || (date >= period.from && date <= period.to);
}

/**
 * Every tag used in the period, with how many movements carry it and, for expenses and income, what was paid, what was really yours ("di tasca tua", after
 * the refunds promised) and the income without the deposits that repay an expense; largest spending first.
 */
export function tagSummary(entries: readonly TagEntry[], data: Reimbursements, period: Period | null): TagTotals[] {
  const movements = entries.map(entry => entry.movement);
  const outcomes = expenseOutcomes(movements, data);
  const personal = new Map(ownShareMovements(movements, data).map(movement => [movement.id, movement]));
  const totals = new Map<string, TagTotals & { labelDate: string }>();
  for (const { movement, tag } of entries) {
    // Every movement with the tag counts; only expenses and income have amounts (a transfer moves money, it is not spent).
    if (!inPeriod(movement.date, period)) continue;
    for (const { key, label } of movementTags(tag)) {
      const row = totals.get(key) ?? { key, label, labelDate: '', count: 0, byCurrency: new Map() };
      if (movement.date >= row.labelDate) {
        row.label = label;
        row.labelDate = movement.date;
      }
      row.count += 1;
      totals.set(key, row);
      if (movement.type !== 'expense' && movement.type !== 'income') continue;
      const amounts = row.byCurrency.get(movement.amount.currency) ?? zero();
      if (movement.type === 'expense') {
        amounts.paid += BigInt(movement.amount.minorUnits);
        amounts.own += outcomes.get(movement.id)?.own ?? BigInt(movement.amount.minorUnits);
      } else {
        const projected = personal.get(movement.id);
        amounts.income += projected && projected.type === 'income' ? BigInt(projected.amount.minorUnits) : 0n;
      }
      row.byCurrency.set(movement.amount.currency, amounts);
      totals.set(key, row);
    }
  }
  return [...totals.values()].map(({ labelDate: _date, ...row }) => row).sort((a, b) => {
    const spent = (row: TagTotals) => [...row.byCurrency.values()].reduce((sum, item) => sum + item.paid, 0n);
    const earned = (row: TagTotals) => [...row.byCurrency.values()].reduce((sum, item) => sum + item.income, 0n);
    const bySpent = spent(b) - spent(a);
    if (bySpent !== 0n) return bySpent > 0n ? 1 : -1;
    const byIncome = earned(b) - earned(a);
    if (byIncome !== 0n) return byIncome > 0n ? 1 : -1;
    return a.label.localeCompare(b.label);
  });
}

/** The entries carrying a tag (by key), newest first. */
export function entriesWithTag<T extends TagEntry>(entries: readonly T[], key: string): T[] {
  return entries.filter(entry => movementTags(entry.tag).some(tag => tag.key === key))
    .sort((a, b) => b.movement.date.localeCompare(a.movement.date));
}

/** "Di tasca tua" per category inside one tag's expenses of a currency (split expenses count their parts). */
export function tagCategories(entries: readonly TagEntry[], data: Reimbursements, currency: CurrencyCode) {
  const movements = entries.map(entry => entry.movement);
  const outcomes = expenseOutcomes(movements, data);
  const totals = new Map<string | null, bigint>();
  let sum = 0n;
  for (const movement of movements) {
    if (movement.type !== 'expense' || movement.amount.currency !== currency) continue;
    const own = outcomes.get(movement.id)?.own ?? BigInt(movement.amount.minorUnits);
    const slices = categorySlices(movement);
    const shares = allocate(own, slices.map(slice => BigInt(slice.minorUnits)));
    slices.forEach((slice, index) => totals.set(slice.categoryId, (totals.get(slice.categoryId) ?? 0n) + shares[index]!));
    sum += own;
  }
  return [...totals].filter(([, amount]) => amount > 0n)
    .map(([categoryId, amount]) => ({ categoryId, amount, share: sum > 0n ? Number(amount) / Number(sum) : 0 }))
    .sort((a, b) => (a.amount === b.amount ? 0 : a.amount > b.amount ? -1 : 1));
}

/** Spending ("di tasca tua") and income of one currency per month, from the first to the last month with a movement. */
export function tagMonths(entries: readonly TagEntry[], data: Reimbursements, currency: CurrencyCode) {
  const movements = entries.map(entry => entry.movement);
  const personal = ownShareMovements(movements, data).filter(movement =>
    (movement.type === 'expense' || movement.type === 'income') && movement.amount.currency === currency);
  if (personal.length === 0) return [];
  const months = personal.map(movement => movement.date.slice(0, 7)).sort();
  const result: { key: string; expense: bigint; income: bigint }[] = [];
  const date = new Date(`${months[0]}-01T00:00:00Z`);
  const last = months[months.length - 1]!;
  while (date.toISOString().slice(0, 7) <= last) {
    result.push({ key: date.toISOString().slice(0, 7), expense: 0n, income: 0n });
    date.setUTCMonth(date.getUTCMonth() + 1);
  }
  const index = new Map(result.map((item, position) => [item.key, position]));
  for (const movement of personal) {
    if (movement.type !== 'expense' && movement.type !== 'income') continue;
    const bucket = result[index.get(movement.date.slice(0, 7))!]!;
    bucket[movement.type] += BigInt(movement.amount.minorUnits);
  }
  return result;
}

/**
 * The tag text after renaming the tag `fromKey` to `to` (one word, without "#"): when the movement already has the
 * target tag the two become one (merge). Other tags keep their place and spelling.
 */
export function renameTagText(tag: string, fromKey: string, to: string) {
  const target = to.replace(/^#+/, '').trim();
  const targetKey = tagKey(target);
  const words: string[] = [];
  const keys = new Set<string>();
  for (const word of tagWords(tag)) {
    const key = tagKey(word);
    const next = key === fromKey ? target : word;
    const nextKey = key === fromKey ? targetKey : key;
    if (!nextKey || keys.has(nextKey)) continue;
    keys.add(nextKey);
    words.push(next);
  }
  return words.join(' ');
}

/** A valid new name for a tag: one word, no spaces, commas, semicolons or "#" inside. */
export function validTagName(name: string) {
  const word = name.trim().replace(/^#+/, '');
  return word.length > 0 && word.length <= 60 && !/[\s,;#]/.test(word) && tagKey(word) !== '';
}

/** How many movements a rename would change. */
export function tagRenameCount(entries: readonly TagEntry[], fromKey: string, to: string) {
  return entries.filter(entry => renameTagText(entry.tag, fromKey, to) !== entry.tag
    && movementTags(entry.tag).some(tag => tag.key === fromKey)).length;
}
