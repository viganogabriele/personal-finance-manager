import { currencyCodes } from '@/domain/ledger/money';
import type { CurrencyCode, Money } from '@/domain/ledger/money';
import { categoryLook } from '@/features/categories/appearance';
import { accountAppearance } from '@/features/insights/rows';
import { currencyNames } from '@/features/local-ledger/currency-names';
import { personColor } from '@/features/preferences/person-appearance';
import type { Language } from '@/i18n/messages';
import { Amount, PersonAvatar } from '@/ui/components';
import { monthLabel, shiftMonth } from '@/ui/format';
import type { PickerOption } from '@/ui/picker';

/**
 * The rows of the shared picker for the things the app chooses most: accounts, categories, people, currencies and months.
 * Every screen builds its picker from here, so the same account looks the same everywhere (icon, colour, balance).
 */

type AccountLike = { id: string; name: string; currency: string; type?: string; icon?: string | null; color?: string | null; archived?: boolean | number };

export function accountOptions(accounts: readonly AccountLike[], { balances, all, keep }: {
  balances?: ReadonlyMap<string, Money>;
  /** First row meaning "no filter", e.g. "Tutti i conti". */
  all?: string;
  /** An archived account still shown because it is the current choice. */
  keep?: string;
} = {}): PickerOption[] {
  const rows: PickerOption[] = accounts.filter(account => !account.archived || account.id === keep).map(account => {
    const look = accountAppearance({ name: account.name, type: account.type as never, icon: account.icon ?? undefined, color: account.color ?? undefined });
    const balance = balances?.get(account.id);
    return {
      value: account.id, label: account.name, subtitle: account.currency, icon: look.icon, tint: look.color, keywords: account.currency,
      right: balance ? <Amount value={balance} size={13} style={{ marginLeft: 4 }} /> : undefined,
    };
  });
  return all ? [{ value: '', label: all, icon: 'wallet' }, ...rows] : rows;
}

type CategoryLike = { id: string; name: string; type: 'expense' | 'income'; icon?: string | null; color?: string | null; archived?: boolean | number };

export function categoryOptions(categories: readonly CategoryLike[], { kind, all, none, keep, sections }: {
  kind?: 'expense' | 'income' | '';
  all?: string;
  /** Row for movements without a category, with value 'none'. */
  none?: string;
  keep?: string;
  /** Section titles when both kinds are listed. */
  sections?: { expense: string; income: string };
} = {}): PickerOption[] {
  const rows: PickerOption[] = categories.filter(item => (!kind || item.type === kind) && (!item.archived || item.id === keep)).map(item => {
    const look = categoryLook(item);
    return { value: item.id, label: item.name, icon: look.icon, tint: look.color, section: sections && !kind ? sections[item.type] : undefined };
  });
  if (sections && !kind) rows.sort((a, b) => (a.section === sections.expense ? 0 : 1) - (b.section === sections.expense ? 0 : 1));
  return [
    ...(all ? [{ value: '', label: all, icon: 'grid' as const }] : []),
    ...(none ? [{ value: 'none', label: none, icon: 'close' as const }] : []),
    ...rows,
  ];
}

type PersonLike = { id: string; name: string; color?: string | null };

export function personOptions(people: readonly PersonLike[], { all }: { all?: string } = {}): PickerOption[] {
  const rows: PickerOption[] = people.map(person => ({
    value: person.id, label: person.name, leading: <PersonAvatar name={person.name} tint={personColor(person)} size={36} />,
  }));
  return all ? [{ value: '', label: all, icon: 'people' }, ...rows] : rows;
}

const commonCurrencies: CurrencyCode[] = ['EUR', 'USD', 'GBP', 'CHF', 'JPY', 'CAD', 'AUD', 'CNY'];

/**
 * Currencies grouped in sections: `first` (e.g. the main currency, then recent ones) on top, every other ISO code after.
 * Names come from the app's own table (Hermes has no Intl.DisplayNames), and the search matches them too.
 */
export function currencyOptions(language: Language, { only, first, sections, all }: {
  /** Restrict to these codes (e.g. the currencies of the accounts). */
  only?: readonly string[];
  /** Codes shown on top, each with its section title. Default: the common currencies. */
  first?: readonly { codes: readonly string[]; section: string }[];
  /** Section title for the other codes, and for the common ones when `first` is not given. */
  sections?: { common: string; all: string };
  all?: string;
} = {}): PickerOption[] {
  const describe = (code: string, section?: string): PickerOption => {
    const name = (currencyNames as Record<string, Record<Language, string> | undefined>)[code]?.[language];
    return { value: code, label: code, subtitle: name && name !== code ? name : undefined, keywords: name, section };
  };
  if (only) return [...(all ? [{ value: '', label: all }] : []), ...only.map(code => describe(code))];
  const top = first ?? [{ codes: commonCurrencies, section: sections?.common ?? '' }];
  const seen = new Set<string>();
  const rows: PickerOption[] = [];
  for (const group of top) for (const code of group.codes) if (!seen.has(code)) { seen.add(code); rows.push(describe(code, group.section || undefined)); }
  for (const code of currencyCodes) if (!seen.has(code)) rows.push(describe(code, sections?.all));
  return all ? [{ value: '', label: all }, ...rows] : rows;
}

/** Months from `to` back to `from` (both 'YYYY-MM'), newest first, grouped by year. Months of other years carry the year. */
export function monthOptions(from: string, to: string, current: string, language: Language): PickerOption[] {
  const rows: PickerOption[] = [];
  for (let month = to; month >= from && rows.length < 120; month = shiftMonth(month, -1)) {
    const year = month.slice(0, 4);
    rows.push({ value: month, label: monthLabel(month, language, year !== current.slice(0, 4)), section: year });
  }
  return rows;
}
