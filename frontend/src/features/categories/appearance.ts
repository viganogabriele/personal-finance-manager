import type { IconName } from '@/ui/icon';
import { categoryPalette } from '../../ui/theme.ts';

export type CategoryAppearance = { icon: IconName; color: string };

/** Keyword → icon, checked in order against the lower-case category name (Italian and English). */
const rules: [RegExp, IconName][] = [
  [/stipend|salar|paga|busta/, 'salary'],
  [/rimbors|refund/, 'money'],
  [/regal|gift/, 'gift'],
  [/interess|dividend|invest|cedol/, 'chartUp'],
  [/risparm|saving/, 'savings'],
  [/bar\b|caff|coffee/, 'coffee'],
  [/ristor|pizz|cena|pranzo|food|restaurant|delivery|sushi/, 'food'],
  [/spes|aliment|supermerc|grocer|market|conad|esselunga|coop/, 'cart'],
  [/benzin|carbur|fuel|gasolio/, 'fuel'],
  [/auto|macchin|car\b|parchegg|pedagg|autostrad/, 'car'],
  [/trasport|bus|metro|treno|train|taxi|uber|mezzi/, 'bus'],
  [/viagg|vacanz|travel|volo|hotel|airbnb/, 'plane'],
  [/affitt|casa|mutuo|rent|home|condomin/, 'house'],
  [/bollet|luce|gas\b|energia|acqua|utilit/, 'bolt'],
  [/telefon|cellular|mobile|phone/, 'phone'],
  [/internet|fibra|wifi/, 'wifi'],
  [/abbonam|subscri|netflix|spotify|streaming/, 'subscription'],
  [/salut|medic|farmac|health|dentist|ospedal/, 'health'],
  [/sport|palestr|gym|fitness/, 'sport'],
  [/abbigl|vestit|cloth|scarpe|moda/, 'shirt'],
  [/shopping|acquist|amazon/, 'bag'],
  [/svago|divertim|cinema|concert|event|tempo libero|uscit/, 'ticket'],
  [/gioch|game/, 'game'],
  [/music/, 'music'],
  [/libr|book/, 'book'],
  [/scuol|istruz|univers|corso|educat/, 'school'],
  [/animal|pet|cane|gatto|veterin/, 'pet'],
  [/figli|bambin|child|kid/, 'child'],
  [/bellezz|parrucch|estet|beauty|cura person/, 'beauty'],
  [/manutenz|riparaz|ferrament|tool/, 'tools'],
  [/tass|impost|tax|f24/, 'tax'],
  [/assicur|insur/, 'insurance'],
  [/banc|commission|fee/, 'bank'],
];

function hash(value: string) {
  let result = 0;
  for (const char of value) result = (result * 31 + char.codePointAt(0)!) >>> 0;
  return result;
}

/**
 * Icon and colour for a category. Derived from the name so imported 1Money categories
 * look right immediately; user overrides arrive with P1.3 persistence.
 */
export function categoryAppearance(name: string | undefined, kind: 'expense' | 'income' = 'expense'): CategoryAppearance {
  const key = (name ?? '').trim().toLocaleLowerCase('it');
  const icon = rules.find(([pattern]) => pattern.test(key))?.[1] ?? (kind === 'income' ? 'money' : 'other');
  const color = key ? categoryPalette[hash(key) % categoryPalette.length] : '#8E8E93';
  return { icon, color };
}
