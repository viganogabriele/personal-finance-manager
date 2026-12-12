import type { Language } from '../../i18n/messages.ts';

/** A suggested first category; `chosen` ones are ticked from the start. */
export type StarterCategory = { key: string; type: 'expense' | 'income'; names: Record<Language, string>; chosen: boolean };

/**
 * The categories offered to someone who starts from zero (P6-01): a brand-new archive has none, so the first expense
 * could not be put anywhere. The names get their icon from the name (appearance.ts); everything can be renamed later.
 */
export const starterCategories: readonly StarterCategory[] = [
  { key: 'groceries', type: 'expense', names: { it: 'Spesa alimentare', en: 'Groceries' }, chosen: true },
  { key: 'restaurants', type: 'expense', names: { it: 'Ristoranti', en: 'Restaurants' }, chosen: true },
  { key: 'coffee', type: 'expense', names: { it: 'Bar e caffè', en: 'Coffee' }, chosen: true },
  { key: 'transport', type: 'expense', names: { it: 'Trasporti', en: 'Transport' }, chosen: true },
  { key: 'home', type: 'expense', names: { it: 'Casa', en: 'Home' }, chosen: true },
  { key: 'bills', type: 'expense', names: { it: 'Bollette', en: 'Bills' }, chosen: true },
  { key: 'health', type: 'expense', names: { it: 'Salute', en: 'Health' }, chosen: true },
  { key: 'leisure', type: 'expense', names: { it: 'Svago', en: 'Leisure' }, chosen: true },
  { key: 'subscriptions', type: 'expense', names: { it: 'Abbonamenti', en: 'Subscriptions' }, chosen: true },
  { key: 'clothing', type: 'expense', names: { it: 'Abbigliamento', en: 'Clothing' }, chosen: false },
  { key: 'car', type: 'expense', names: { it: 'Auto', en: 'Car' }, chosen: false },
  { key: 'travel', type: 'expense', names: { it: 'Viaggi', en: 'Travel' }, chosen: false },
  { key: 'gifts', type: 'expense', names: { it: 'Regali', en: 'Gifts' }, chosen: false },
  { key: 'pets', type: 'expense', names: { it: 'Animali', en: 'Pets' }, chosen: false },
  { key: 'taxes', type: 'expense', names: { it: 'Tasse', en: 'Taxes' }, chosen: false },
  { key: 'salary', type: 'income', names: { it: 'Stipendio', en: 'Salary' }, chosen: true },
  { key: 'other-income', type: 'income', names: { it: 'Altre entrate', en: 'Other income' }, chosen: true },
  { key: 'gifts-received', type: 'income', names: { it: 'Regali ricevuti', en: 'Gifts received' }, chosen: false },
  { key: 'interest', type: 'income', names: { it: 'Interessi', en: 'Interest' }, chosen: false },
];

/** The starter list is offered only to an archive with accounts and no category at all, archived ones included. */
export function needsStarterCategories(snapshot: { accounts: readonly unknown[]; categories: readonly unknown[] }) {
  return snapshot.accounts.length > 0 && snapshot.categories.length === 0;
}

export const defaultStarterKeys = () => new Set(starterCategories.filter(item => item.chosen).map(item => item.key));
