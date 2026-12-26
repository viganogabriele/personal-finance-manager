import { isInvestmentAccount } from '../../domain/ledger/investments.ts';
import type { LedgerAccount, Movement } from '../../domain/ledger/ledger.ts';
import type { CurrencyCode, Money } from '../../domain/ledger/money.ts';
import { ownShareMovements } from '../../domain/ledger/reimbursements.ts';
import type { Reimbursements } from '../../domain/ledger/reimbursements.ts';
import { formatAmount, monthLabel } from '../../ui/format.ts';
import type { Language } from '../../ui/format.ts';
import { flowTotals, monthPeriod, primaryCurrency } from '../insights/summary.ts';

/** The same shape as expo-app-intents' AppIntentEntity, kept here so the catalogs stay testable in Node. */
export type IntentEntity = { id: string; title: string; subtitle?: string; synonyms?: string[]; metadata?: Record<string, string> };

/**
 * P3-03 · What Siri and Shortcuts can read without starting Quadra: the open accounts (with their balance), separate
 * expense and income categories, and this month's spending ("di tasca tua"). With the app lock on no amount is
 * published, so "Saldo del conto" answers "Apri Quadra".
 */
export function intentCatalogs(input: {
  accounts: readonly LedgerAccount[];
  balances: ReadonlyMap<string, Money>;
  categories: readonly { id: string; name: string; type: 'expense' | 'income'; archived?: boolean | number }[];
  movements: readonly Movement[];
  reimbursements: Reimbursements;
  preferredCurrency?: string;
  today: string;
  language: Language;
  locked: boolean;
}) {
  const money = (value: Money) => formatAmount(value, input.language);
  const account: IntentEntity[] = input.accounts.filter(item => !item.archived).map(item => {
    const balance = input.balances.get(item.id);
    return {
      id: item.id, title: item.name, subtitle: item.currency,
      ...(input.locked || !balance ? {} : { metadata: { balance: money(balance) } }),
    };
  });
  const category: IntentEntity[] = input.categories.filter(item => item.type === 'expense' && !item.archived)
    .map(item => ({ id: item.id, title: item.name }));
  const incomeCategory: IntentEntity[] = input.categories.filter(item => item.type === 'income' && !item.archived)
    .map(item => ({ id: item.id, title: item.name }));
  const currency: CurrencyCode = primaryCurrency(input.accounts.filter(item => !isInvestmentAccount(item)), input.preferredCurrency);
  const month = input.today.slice(0, 7);
  const spent = flowTotals(ownShareMovements(input.movements, input.reimbursements), monthPeriod(month), currency).expense;
  const summary: IntentEntity[] = [{
    id: 'month', title: monthLabel(month, input.language),
    // The month travels with the figure: Siri does not call last month's total "this month".
    ...(input.locked ? {} : { metadata: { spent: formatAmount(spent, input.language), month } }),
  }];
  return { account, category, incomeCategory, summary };
}

/**
 * Resolves a movement opened from a deep link or Siri intent without letting a mismatched category flip the movement
 * kind (e.g. an expense category sent to "Add income" must never save an expense).
 */
export function resolveIntentMovement(input: {
  startKind?: string;
  categoryId?: string;
  accountId?: string;
  amount?: string | number;
  categories: readonly { id: string; name: string; type: 'expense' | 'income'; archived?: boolean | number }[];
  accounts: readonly (LedgerAccount & { kind?: string | null; spaceId?: string | null })[];
  readOnlySpaceIds?: ReadonlySet<string>;
}) {
  const expectedKind = input.startKind === 'income' || input.startKind === 'expense' ? input.startKind : undefined;
  const category = input.categoryId
    ? input.categories.find(item => item.id === input.categoryId && !item.archived && (!expectedKind || item.type === expectedKind))
    : undefined;
  const kind: 'expense' | 'income' = expectedKind ?? category?.type ?? 'expense';
  const account = input.accountId
    ? input.accounts.find(item => item.id === input.accountId && !item.archived && !isInvestmentAccount(item)
      && !(item.spaceId && input.readOnlySpaceIds?.has(item.spaceId)))
    : undefined;
  const numericAmount = typeof input.amount === 'number' ? input.amount : Number(typeof input.amount === 'string' ? input.amount.trim() : NaN);
  const amountValid = Number.isFinite(numericAmount) && numericAmount > 0;
  return {
    kind,
    category,
    account,
    accountValid: Boolean(account),
    allowAutosave: Boolean(category && category.type === kind && account && amountValid),
  };
}

/** The add-expense action's parameters, as the native intent sends them ("18.4", ids, optional note). */
export function addExpenseParams(params: Record<string, unknown>) {
  const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
  const amount = Number(text(params.amount));
  return {
    amount: Number.isFinite(amount) && amount > 0 ? amount : undefined,
    categoryId: text(params.categoryId) || undefined,
    accountId: text(params.accountId) || undefined,
    note: text(params.note) || undefined,
  };
}
