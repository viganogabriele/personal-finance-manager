import type { CategoryPart } from '../../domain/ledger/ledger.ts';
import type { CurrencyCode } from '../../domain/ledger/money.ts';
import type { Language } from '../../ui/format.ts';

import { evaluateAmountExpression } from './calculator.ts';

/**
 * "Dividi per categoria" in the add card (P7-02). Each part is a category and what the person typed; the last part
 * takes the rest by itself, so the parts always add up to the total.
 */
export type PartEntry = { categoryId: string; amount: string };

export type SplitProblem = 'category' | 'amount' | 'over' | null;

export type ResolvedSplit = {
  /** Minor units per part, in order; the last is the rest. */
  amounts: number[];
  /** What the typed parts take beyond the total (positive), shown in red. */
  over: number;
  problem: SplitProblem;
  parts: CategoryPart[] | null;
};

export function resolveCategorySplit(total: number, entries: readonly PartEntry[], language: Language, currency: CurrencyCode): ResolvedSplit {
  const typed = entries.slice(0, -1).map(entry => evaluateAmountExpression(entry.amount, language, currency));
  const sum = typed.reduce<number>((acc, value) => acc + (value ?? 0), 0);
  const rest = total - sum;
  const amounts = [...typed.map(value => value ?? 0), rest];
  const ids = entries.map(entry => entry.categoryId);
  let problem: SplitProblem = null;
  if (ids.some(id => !id) || new Set(ids).size !== ids.length) problem = 'category';
  else if (typed.some(value => value === undefined || value <= 0)) problem = 'amount';
  else if (rest <= 0) problem = 'over';
  return {
    amounts,
    over: rest <= 0 ? -rest : 0,
    problem: entries.length < 2 ? 'category' : problem,
    parts: entries.length >= 2 && problem === null ? entries.map((entry, index) => ({ categoryId: entry.categoryId, minorUnits: amounts[index]! })) : null,
  };
}

/** The split as the person will edit it: every part but the last with its amount written out. */
export function partEntries(parts: readonly CategoryPart[], format: (minorUnits: number) => string): PartEntry[] {
  return parts.map((part, index) => ({ categoryId: part.categoryId, amount: index < parts.length - 1 ? format(part.minorUnits) : '' }));
}
