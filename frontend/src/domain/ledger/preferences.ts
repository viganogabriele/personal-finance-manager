import { validWalletCards } from './wallet.ts';
import { parseCurrencyCode } from './money.ts';

/**
 * Personal defaults that make quick entry a single tap. Values are plain text so they travel in the backup;
 * references to accounts, people and categories are soft (the app falls back when the target is gone).
 */
export const preferenceKeys = [
  'default_account',
  'primary_currency',
  'reimbursement_person',
  'reimbursement_share',
  'month_start_day',
  'last_category_expense',
  'last_category_income',
  /** '1' shows the Investimenti placeholder (sidebar item and the Liquidità · Investimenti switch in Conti). */
  'investments_enabled',
  /** Ids of the income categories that count as investment returns (interest), separated by commas. */
  'interest_categories',
  /** P3-02: Wallet cards linked to accounts, as JSON (card key → account id). */
  'wallet_cards',
] as const;

export type PreferenceKey = (typeof preferenceKeys)[number];
export type Preferences = Partial<Record<PreferenceKey, string>>;

/** How much of an expense the default person reimburses. */
export const reimbursementShareChoices = ['all', 'half', 'none'] as const;
export type ReimbursementShareChoice = (typeof reimbursementShareChoices)[number];

export function isPreferenceKey(value: unknown): value is PreferenceKey {
  return typeof value === 'string' && (preferenceKeys as readonly string[]).includes(value);
}

/** Returns the canonical text for a preference value or throws when it is not valid for that key. */
export function parsePreference(key: unknown, value: unknown): string {
  if (!isPreferenceKey(key) || typeof value !== 'string') throw new Error('Invalid preference');
  switch (key) {
    case 'primary_currency':
      return parseCurrencyCode(value.toUpperCase());
    case 'reimbursement_share':
      if (!(reimbursementShareChoices as readonly string[]).includes(value)) throw new Error('Invalid preference');
      return value;
    case 'investments_enabled':
      if (value !== '1' && value !== '0') throw new Error('Invalid preference');
      return value;
    case 'interest_categories':
      if (value.length > 2000 || !/^[^,\s]+(,[^,\s]+)*$/.test(value)) throw new Error('Invalid preference');
      return value;
    case 'wallet_cards':
      try {
        if (!validWalletCards(value)) throw new Error('Invalid preference');
      } catch {
        throw new Error('Invalid preference');
      }
      return value;
    case 'month_start_day': {
      if (!/^\d{1,2}$/.test(value) || Number(value) < 1 || Number(value) > 28) throw new Error('Invalid preference');
      return String(Number(value));
    }
    default:
      if (!value.trim() || value.length > 200) throw new Error('Invalid preference');
      return value;
  }
}

/** Amount of an expense that the default person should reimburse, in minor units. */
export function defaultReimbursementMinor(expenseMinor: number, choice: ReimbursementShareChoice | undefined) {
  if (choice === 'all') return expenseMinor;
  if (choice === 'half') return Math.floor(expenseMinor / 2);
  return 0;
}

/** The category ids saved in the `interest_categories` preference. */
export function parseInterestCategories(value: string | undefined) {
  return new Set((value ?? '').split(',').filter(Boolean));
}
