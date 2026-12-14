import type { CategoryPart, Movement } from './ledger.ts';
import { moneyFromMinorUnits } from './money.ts';

/**
 * P7-02 · one expense or income split across several categories ("Dividi per categoria").
 *
 * The movement stays one movement: it moves the account once, by its whole amount. The parts live in its payload
 * (`categoryParts`), so editing, duplicating, syncing and restoring a movement carry them along with it, and the
 * movement's own `categoryId` is the largest part, so every reader of a single category keeps working. Reports that
 * count by category (Analisi, budgets, the category grid, filters) read the parts through `categorySlices`.
 */

export type FlowMovement = Extract<Movement, { type: 'expense' | 'income' }>;
export type CategorySlice = { categoryId: string | null; minorUnits: number };

function fail(): never {
  throw new Error('Category parts must be two or more distinct categories that add up to the amount');
}

/** Index of the largest part; the first one wins a tie, so the choice never depends on anything but the order. */
export function largestPartIndex(parts: readonly CategoryPart[]) {
  let best = 0;
  for (let index = 1; index < parts.length; index++) if (parts[index]!.minorUnits > parts[best]!.minorUnits) best = index;
  return best;
}

/** Throws unless the movement has no parts, or valid ones: two or more, distinct, positive, adding up to the amount. */
export function assertCategoryParts(movement: Movement) {
  if (!('categoryParts' in movement) || movement.categoryParts === undefined) return;
  if (movement.type !== 'expense' && movement.type !== 'income') fail();
  const parts = movement.categoryParts;
  if (!Array.isArray(parts) || parts.length < 2) fail();
  const seen = new Set<string>();
  let sum = 0;
  for (const part of parts) {
    if (!part || typeof part.categoryId !== 'string' || !part.categoryId.trim() || seen.has(part.categoryId) ||
        !Number.isSafeInteger(part.minorUnits) || part.minorUnits <= 0) fail();
    seen.add(part.categoryId);
    sum += part.minorUnits;
  }
  if (sum !== movement.amount.minorUnits || movement.categoryId !== parts[largestPartIndex(parts)]!.categoryId) fail();
}

/**
 * The movement with these parts: parts of the same category are added together and empty ones dropped; with fewer
 * than two left the movement goes back to a single category. The amount is not changed: the parts must add up to it.
 */
export function withCategoryParts<T extends FlowMovement>(movement: T, parts: readonly CategoryPart[] | undefined): T {
  const { categoryParts: _previous, ...base } = movement;
  const merged = new Map<string, number>();
  for (const part of parts ?? []) {
    if (part.minorUnits === 0) continue;
    merged.set(part.categoryId, (merged.get(part.categoryId) ?? 0) + part.minorUnits);
  }
  const list = [...merged].map(([categoryId, minorUnits]) => ({ categoryId, minorUnits }));
  if (list.length === 0) return base as T;
  if (list.length === 1) return { ...base, categoryId: list[0]!.categoryId } as T;
  const result = { ...base, categoryId: list[largestPartIndex(list)]!.categoryId, categoryParts: list } as unknown as T;
  assertCategoryParts(result);
  return result;
}

/** What each category holds of a movement: its parts, or the whole amount in its single category (or none). */
export function categorySlices(movement: FlowMovement): CategorySlice[] {
  if (movement.categoryParts?.length) return movement.categoryParts.map(part => ({ categoryId: part.categoryId, minorUnits: part.minorUnits }));
  return [{ categoryId: movement.categoryId ?? null, minorUnits: movement.amount.minorUnits }];
}

/** Categories of a movement in their order, the largest part's first only when it has no parts. */
export function movementCategoryIds(movement: Movement): string[] {
  if (movement.type !== 'expense' && movement.type !== 'income') return [];
  return categorySlices(movement).flatMap(slice => (slice.categoryId ? [slice.categoryId] : []));
}

/**
 * Splits `total` in proportion to `weights` with whole minor units that add up exactly to `total`: each share is rounded
 * down and the units left go to the largest remainders (the earlier weight on a tie).
 */
export function allocate(total: bigint, weights: readonly bigint[]): bigint[] {
  const sum = weights.reduce((acc, weight) => acc + weight, 0n);
  if (sum <= 0n) return weights.map(() => 0n);
  const shares = weights.map(weight => (total * weight) / sum);
  let left = total - shares.reduce((acc, share) => acc + share, 0n);
  const order = weights.map((weight, index) => ({ index, remainder: (total * weight) % sum }))
    .sort((a, b) => (a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1));
  for (const { index } of order) {
    if (left <= 0n) break;
    shares[index]! += 1n;
    left -= 1n;
  }
  return shares;
}

/**
 * The movement at another amount, its parts scaled in proportion (used for "di tasca tua": a refund of half an 80 €
 * split as 60 + 20 leaves 30 + 10). Returns the movement unchanged when the amount is the same.
 */
export function scaleMovement<T extends FlowMovement>(movement: T, minorUnits: number): T {
  if (minorUnits === movement.amount.minorUnits) return movement;
  const amount = moneyFromMinorUnits(minorUnits, movement.amount.currency);
  if (!movement.categoryParts?.length) return { ...movement, amount };
  const shares = allocate(BigInt(minorUnits), movement.categoryParts.map(part => BigInt(part.minorUnits)));
  return withCategoryParts({ ...movement, amount }, movement.categoryParts.map((part, index) => ({
    categoryId: part.categoryId, minorUnits: Number(shares[index]),
  })));
}

/**
 * The part of a movement that belongs to one category (null: without category), as a movement of its own with that
 * amount, or null when the category has no part of it. A filter for "Casa" shows 20 € of the 80 € receipt.
 */
export function narrowToCategory<T extends FlowMovement>(movement: T, categoryId: string | null): T | null {
  const slice = categorySlices(movement).find(item => item.categoryId === categoryId);
  if (!slice) return null;
  if (!movement.categoryParts?.length) return movement;
  const { categoryParts: _parts, ...base } = movement;
  return { ...base, categoryId: categoryId ?? undefined, amount: moneyFromMinorUnits(slice.minorUnits, movement.amount.currency) } as T;
}

/** Renames a category inside the parts (merging two categories): parts that end up in the same category add up. */
export function replaceCategory<T extends FlowMovement>(movement: T, sourceId: string, targetId: string): T {
  if (!movement.categoryParts?.length) {
    return movement.categoryId === sourceId ? { ...movement, categoryId: targetId } : movement;
  }
  if (!movement.categoryParts.some(part => part.categoryId === sourceId)) return movement;
  return withCategoryParts(movement, movement.categoryParts.map(part => (
    part.categoryId === sourceId ? { ...part, categoryId: targetId } : part
  )));
}
