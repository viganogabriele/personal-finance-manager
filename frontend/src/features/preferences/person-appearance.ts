import type { Person } from '@/domain/ledger/reimbursements';
import { categoryPalette } from '@/ui/theme';

/** Colour of a person's avatar: the saved one, or a stable pick from the palette for people created before colours existed. */
export function personColor(person: Pick<Person, 'id' | 'color'>): string {
  if (person.color) return person.color;
  let hash = 0;
  for (const char of person.id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return categoryPalette[hash % categoryPalette.length];
}

/** First palette colour not yet used by anyone, so new people look different from the others. */
export function nextPersonColor(people: readonly Pick<Person, 'id' | 'color'>[]): string {
  const used = new Set(people.map(personColor));
  return categoryPalette.find(colour => !used.has(colour)) ?? categoryPalette[people.length % categoryPalette.length];
}
