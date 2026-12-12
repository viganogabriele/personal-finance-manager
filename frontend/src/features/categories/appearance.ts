import type { IconName } from '@/ui/icon';
import { categoryPalette } from '../../ui/theme.ts';
import { displayCategoryColor } from './palette.ts';

export type CategoryAppearance = { icon: IconName; color: string };

/** Keyword → icon, checked in order against the lower-case category name (Italian and English). */
const rules: [RegExp, IconName][] = [
  [/stipend|salar|paga|busta/, 'salary'],
  [/rimbors|refund/, 'money'],
  [/regal|gift/, 'gift'],
  [/interess|interest|dividend|invest|cedol/, 'chartUp'],
  [/risparm|saving/, 'savings'],
  [/bar\b|caff|coffee/, 'coffee'],
  [/ristor|pizz|cena|pranzo|food|restaurant|delivery|sushi/, 'food'],
  [/spes|aliment|supermerc|grocer|market|conad|esselunga|coop/, 'cart'],
  [/benzin|carbur|fuel|gasolio/, 'fuel'],
  [/auto|macchin|car\b|parchegg|pedagg|autostrad/, 'car'],
  [/trasport|transport|bus|metro|treno|train|taxi|uber|mezzi/, 'bus'],
  [/viagg|vacanz|travel|volo|hotel|airbnb/, 'plane'],
  [/affitt|casa|mutuo|rent|home|condomin/, 'house'],
  [/bollet|\bbill|luce|gas\b|energia|acqua|utilit/, 'bolt'],
  [/telefon|cellular|mobile|phone/, 'phone'],
  [/internet|fibra|wifi/, 'wifi'],
  [/abbonam|subscri|netflix|spotify|streaming/, 'subscription'],
  [/video|film|serie|\btv\b|cinema/, 'film'],
  [/cloud|icloud|drive|archivio online|backup/, 'laptop'],
  [/giornal|news|rivist|quotidian/, 'book'],
  [/salut|medic|farmac|health|dentist|ospedal/, 'health'],
  [/sport|palestr|gym|fitness/, 'sport'],
  [/abbigl|vestit|cloth|scarpe|moda/, 'shirt'],
  [/shopping|acquist|amazon/, 'bag'],
  [/svago|leisure|divertim|cinema|concert|event|tempo libero|uscit/, 'ticket'],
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
 * Icon and colour for a category. The icon is derived from the name so imported 1Money categories look right
 * immediately; the colour is the palette tint stored on the category, shown in the current theme.
 */
export function categoryAppearance(name: string | undefined, kind: 'expense' | 'income' = 'expense',
  chosen?: { icon?: string | null; color?: string | null }): CategoryAppearance {
  const key = (name ?? '').trim().toLocaleLowerCase('it');
  const icon = rules.find(([pattern]) => pattern.test(key))?.[1] ?? (kind === 'income' ? 'money' : 'other');
  // Categories get a palette tint when they are created (archive.ensureCategory); the name hash is only a fallback
  // for rows that still have none, e.g. arriving from an older device.
  const color = key ? categoryPalette[hash(key) % categoryPalette.length] : categoryPalette[8];
  return { icon: (chosen?.icon as IconName | null | undefined) ?? icon, color: chosen?.color ? displayCategoryColor(chosen.color) : color };
}

/** Icon and colour of a stored category, honouring the person's choice. */
export function categoryLook(category: { name: string; type: 'expense' | 'income'; icon?: string | null; color?: string | null } | undefined,
  kind: 'expense' | 'income' = 'expense') {
  return categoryAppearance(category?.name, category?.type ?? kind, category);
}

/** Icons offered when choosing one by hand. */
export const categoryIcons: IconName[] = [
  'cart', 'basket', 'store', 'food', 'coffee', 'wine', 'beer', 'cake', 'car', 'fuel', 'parking', 'taxi', 'bus', 'train', 'bike', 'plane',
  'house', 'building', 'bed', 'key', 'bolt', 'water', 'flame', 'lightbulb', 'phone', 'wifi', 'laptop', 'tv', 'subscription', 'headphones',
  'health', 'pill', 'sport', 'dumbbell', 'shirt', 'bag', 'scissors', 'beauty', 'gift', 'ticket', 'ticketAlt', 'film', 'game', 'music', 'book',
  'palette', 'school', 'pet', 'child', 'baby', 'flower', 'leaf', 'umbrella', 'tools', 'hammer', 'tax', 'insurance', 'mail', 'church', 'heart',
  'bank', 'salary', 'money', 'coins', 'euro', 'savings', 'chartUp', 'trophy', 'globe', 'other',
];
