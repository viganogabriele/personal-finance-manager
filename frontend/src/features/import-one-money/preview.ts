import { type AccountingDate, parseAccountingDate } from '../../domain/ledger/accounting-date.ts';
import { calculateBalances, getMovementPostings, type LedgerAccount, type Movement } from '../../domain/ledger/ledger.ts';
import { type CurrencyCode, type Money, currencyDecimals, parseCurrencyCode, parseMoney } from '../../domain/ledger/money.ts';
import { normalizeAmountInput } from '../../ui/format.ts';
import { detectCsvDelimiter, readCsvRows } from './csv.ts';

import { columns, mappedValues, validMapping } from './column-mapping.ts';
import type { CsvMapping } from './column-mapping.ts';

type Column = (typeof columns)[number];
type ImportMovementType = 'expense' | 'income' | 'transfer';
type AccountName = Pick<LedgerAccount, 'name' | 'currency'>;
type ExistingAccount = Pick<LedgerAccount, 'id' | 'name' | 'currency'> & Partial<Pick<LedgerAccount, 'archived' | 'type' | 'openedOn'>>;
type ImportAccountChoice = { id: string; archived: boolean };
export type ImportAccountChoices = Readonly<Record<number, Partial<Record<AmbiguousAccount['column'], ImportAccountChoice>>>>;

type PreviewAccount = AccountName & { id: string } & (
  | { status: 'existing'; accountId: string }
  | { status: 'proposed' }
);
type PreviewCategory = { id: string; name: string; type: 'expense' | 'income' };

type Source = { line: number; fields: readonly string[] };
type ImportRow = Source & {
  date: AccountingDate;
  accountName: string;
  amount: Money;
  tag: string;
  note: string;
} & (
  | { type: 'expense' | 'income'; categoryName: string; secondaryAmount?: Money }
  | { type: 'transfer'; destinationName: string; secondaryAmount: Money }
);

type FieldErrorCode =
  | 'required_value'
  | 'invalid_movement_type'
  | 'invalid_date'
  | 'unsupported_currency'
  | 'invalid_amount';
type RowIssue =
  | { code: FieldErrorCode; column: Column }
  | { code: 'malformed_csv' | 'unclosed_quote' | 'wrong_column_count' | 'invalid_movement' };
type AmbiguousAccount = AccountName & {
  column: 'DAL CONTO' | 'AL CONTO/ALLA CATEGORIA';
  candidates: readonly ExistingAccount[];
};
type PreviewRow =
  | { status: 'ready'; source: ImportRow; movement: Movement }
  | { status: 'review'; source: ImportRow; ambiguousAccounts: readonly AmbiguousAccount[] }
  | { status: 'invalid'; source: { line: number; fields?: readonly string[] }; issue: RowIssue };

type AccountDelta = { accountId: string; amount: Money };
export type OneMoneyPreview =
  | {
      status: 'invalid_header';
      line: number;
      issue: 'missing_header' | 'invalid_header' | 'malformed_csv' | 'unclosed_quote';
    }
  | {
      status: 'preview';
      rows: readonly PreviewRow[];
      accounts: readonly PreviewAccount[];
      categories: readonly PreviewCategory[];
      counts: Record<ImportMovementType | 'review' | 'invalid', number>;
      period: { from: AccountingDate; to: AccountingDate } | null;
      totals: { status: 'ready'; deltas: readonly AccountDelta[] } | { status: 'out_of_range' };
    };

class FieldError extends Error {
  readonly code: FieldErrorCode;
  readonly column: Column;

  constructor(code: FieldErrorCode, column: Column) {
    super(code);
    this.code = code;
    this.column = column;
  }
}

function readField<T>(field: string, column: Column, code: FieldErrorCode, parse: (value: string) => T): T {
  const value = field.trim();
  if (value === '') {
    throw new FieldError('required_value', column);
  }
  try {
    return parse(value);
  } catch {
    throw new FieldError(code, column);
  }
}

function parseItalianDate(value: string): AccountingDate {
  // 1Money writes dd.MM.yyyy; a file re-saved from a spreadsheet may use dd/MM/yyyy or ISO yyyy-MM-dd.
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return parseAccountingDate(value);
  const parts = /^(\d{2})[./](\d{2})[./](\d{4})$/.exec(value);
  if (!parts) {
    throw new Error('Expected dd.MM.yyyy');
  }
  const [, day, month, year] = parts;
  return parseAccountingDate(`${year}-${month}-${day}`);
}

function parseMovementType(value: string): ImportMovementType {
  switch (value) {
    case 'Spesa':
      return 'expense';
    case 'Entrata':
      return 'income';
    case 'Trasferimento':
      return 'transfer';
    default:
      throw new Error('Unknown movement type');
  }
}

function readAmount(
  rawAmount: string,
  rawCurrency: string,
  amountColumn: 'IMPORTO' | 'IMPORTO 2',
  currencyColumn: 'VALUTA' | 'VALUTA 2',
  requirePositive: boolean,
  spreadsheet: boolean,
): Money {
  const currency = readField(rawCurrency, currencyColumn, 'unsupported_currency', parseCurrencyCode);
  return readField(rawAmount, amountColumn, 'invalid_amount', text => {
    const precision = currencyDecimals[currency];
    // Semicolon-delimited spreadsheets use comma decimals. Keep the existing support for quoted
    // three-decimal amounts in 1Money files, where other decimal amounts use a point.
    const fraction = /^-?\d+,(\d+)$/.exec(text)?.[1];
    const commaDecimal = fraction && (spreadsheet ? fraction.length <= precision : precision === 3 && fraction.length === 3);
    const value = commaDecimal ? normalizeAmountInput(text, 'it', currency) : text;
    const parts = value.split('.');
    const padded = parts.length === 2 && /^-?\d+$/.test(parts[0]) && parts[1].length > precision && /^0+$/.test(parts[1].slice(precision));
    const amount = parseMoney(padded
      ? [parts[0], parts[1].slice(0, precision)].filter(Boolean).join('.')
      : value, currency);
    if (requirePositive && amount.minorUnits <= 0) {
      throw new Error('Movement amount must be positive');
    }
    return amount;
  });
}

function parseRow(source: Source, spreadsheet: boolean): ImportRow {
  const [
    dateValue, typeValue, accountValue, targetValue, amountValue, currencyValue,
    secondaryValue, secondaryCurrency, tag, note,
  ] = source.fields;
  const date = readField(dateValue, 'DATA', 'invalid_date', parseItalianDate);
  const type = readField(typeValue, 'TIPOLOGIA', 'invalid_movement_type', parseMovementType);
  const accountName = readField(accountValue, 'DAL CONTO', 'required_value', value => value);
  const targetName = readField(targetValue, 'AL CONTO/ALLA CATEGORIA', 'required_value', value => value);
  const amount = readAmount(amountValue, currencyValue, 'IMPORTO', 'VALUTA', true, spreadsheet);
  const common = { ...source, date, accountName, amount, tag, note };

  if (type === 'transfer') {
    const secondaryAmount = readAmount(secondaryValue, secondaryCurrency, 'IMPORTO 2', 'VALUTA 2', true, spreadsheet);
    return { ...common, type, destinationName: targetName, secondaryAmount };
  }

  const secondaryAmount = secondaryValue.trim() || secondaryCurrency.trim()
    ? readAmount(secondaryValue, secondaryCurrency, 'IMPORTO 2', 'VALUTA 2', false, spreadsheet)
    : undefined;
  return { ...common, type, categoryName: targetName, secondaryAmount };
}

function accountKey(name: string, currency: CurrencyCode): string {
  return JSON.stringify([name.trim().normalize('NFC'), currency]);
}

function indexExistingAccounts(accounts: readonly ExistingAccount[]): Map<string, ExistingAccount[]> {
  const index = new Map<string, ExistingAccount[]>();
  for (const account of accounts) {
    const key = accountKey(account.name, account.currency);
    const matches = index.get(key);
    if (matches) {
      matches.push(account);
    } else {
      index.set(key, [account]);
    }
  }
  return index;
}

function resolveAccount(
  name: string,
  currency: CurrencyCode,
  column: AmbiguousAccount['column'],
  existing: ReadonlyMap<string, readonly ExistingAccount[]>,
  choice?: ImportAccountChoice,
): PreviewAccount | AmbiguousAccount {
  const key = accountKey(name, currency);
  const matches = existing.get(key) ?? [];
  const active = matches.filter(account => !account.archived);
  const account = choice ? matches.find(item => item.id === choice.id && Boolean(item.archived) === choice.archived) : active.length === 1 ? active[0] : undefined;
  if (!account && (matches.length || choice)) return { name, currency, column, candidates: matches };
  if (account) {
    return { id: `existing:${account.id}`, status: 'existing', accountId: account.id, name: account.name, currency };
  }
  return { id: `proposed:${key}`, status: 'proposed', name, currency };
}

function buildDraft(
  source: ImportRow,
  existing: ReadonlyMap<string, readonly ExistingAccount[]>,
  choices?: ImportAccountChoices[number],
):
  | { status: 'review'; ambiguousAccounts: AmbiguousAccount[] }
  | { status: 'ready'; accounts: PreviewAccount[]; category?: PreviewCategory; movement: Movement } {
  const main = resolveAccount(source.accountName, source.amount.currency, 'DAL CONTO', existing, choices?.['DAL CONTO']);
  // Preview IDs are local to this file and are replaced by ledger IDs at confirmation.
  const id = `1money:${source.line}`;
  const { date, note, type, amount } = source;

  if (type === 'transfer') {
    const destination = resolveAccount(
      source.destinationName, source.secondaryAmount.currency, 'AL CONTO/ALLA CATEGORIA', existing, choices?.['AL CONTO/ALLA CATEGORIA'],
    );
    if ('candidates' in main || 'candidates' in destination) {
      return {
        status: 'review',
        ambiguousAccounts: [main, destination].filter(account => 'candidates' in account),
      };
    }
    return {
      status: 'ready',
      accounts: [main, destination],
      movement: {
        id, date, note, type, fromAccountId: main.id, toAccountId: destination.id,
        fromAmount: amount, toAmount: source.secondaryAmount,
      },
    };
  }

  if ('candidates' in main) {
    return { status: 'review', ambiguousAccounts: [main] };
  }
  const category = { id: JSON.stringify([type, source.categoryName]), name: source.categoryName, type };
  return {
    status: 'ready',
    accounts: [main],
    category,
    movement: { id, date, note, type, accountId: main.id, amount, categoryId: category.id },
  };
}

function calculateDeltas(accounts: readonly PreviewAccount[], movements: readonly Movement[]) {
  try {
    const balances = calculateBalances(accounts, movements);
    const deltas = Array.from(balances, ([accountId, amount]) => ({ accountId, amount }));
    return { status: 'ready', deltas } as const;
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return { status: 'out_of_range' } as const;
  }
}

function extendPeriod(period: { from: AccountingDate; to: AccountingDate } | null, date: AccountingDate) {
  return {
    from: period && period.from < date ? period.from : date,
    to: period && period.to > date ? period.to : date,
  };
}

/** Reads a decoded UTF-8 CSV and prepares a preview without changing the ledger. */
export function previewOneMoneyImport(text: string, existingAccounts: readonly ExistingAccount[] = [], mapping?: CsvMapping, choices?: ImportAccountChoices): OneMoneyPreview {
  const delimiter = detectCsvDelimiter(text);
  const spreadsheet = delimiter === ';';
  const csvRows = readCsvRows(text, delimiter);
  const header = csvRows.next().value;
  if (!header) {
    return { status: 'invalid_header', issue: 'missing_header', line: 1 };
  }
  if ('error' in header) {
    return { status: 'invalid_header', issue: header.error, line: header.line };
  }
  if (mapping ? !validMapping(mapping, header.fields.length) :
    header.fields.length !== columns.length || columns.some((column, index) => column !== header.fields[index])) {
    return { status: 'invalid_header', issue: 'invalid_header', line: header.line };
  }

  const existing = indexExistingAccounts(existingAccounts);
  const accounts = new Map<string, PreviewAccount>();
  const categories = new Map<string, PreviewCategory>();
  const rows: PreviewRow[] = [];
  const readyMovements: Movement[] = [];
  const counts = { expense: 0, income: 0, transfer: 0, review: 0, invalid: 0 };
  let period: { from: AccountingDate; to: AccountingDate } | null = null;

  for (const csvRow of csvRows) {
    if ('error' in csvRow) {
      rows.push({ status: 'invalid', source: { line: csvRow.line }, issue: { code: csvRow.error } });
      counts.invalid++;
      continue;
    }
    if (csvRow.fields.length !== header.fields.length) {
      rows.push({ status: 'invalid', source: csvRow, issue: { code: 'wrong_column_count' } });
      counts.invalid++;
      continue;
    }

    let source: ImportRow;
    try {
      source = mapping
        ? { ...parseRow({ ...csvRow, fields: mappedValues(csvRow.fields, mapping) }, spreadsheet), fields: csvRow.fields }
        : parseRow(csvRow, spreadsheet);
    } catch (error) {
      if (!(error instanceof FieldError)) throw error;
      rows.push({ status: 'invalid', source: csvRow, issue: { code: error.code, column: error.column } });
      counts.invalid++;
      continue;
    }

    const draft = buildDraft(source, existing, choices?.[source.line]);
    if (draft.status === 'review') {
      rows.push({ status: 'review', source, ambiguousAccounts: draft.ambiguousAccounts });
      counts.review++;
      period = extendPeriod(period, source.date);
      continue;
    }

    try {
      getMovementPostings(draft.movement, new Map(draft.accounts.map(account => [account.id, account])));
    } catch {
      rows.push({ status: 'invalid', source, issue: { code: 'invalid_movement' } });
      counts.invalid++;
      continue;
    }

    rows.push({ status: 'ready', source, movement: draft.movement });
    readyMovements.push(draft.movement);
    counts[source.type]++;
    period = extendPeriod(period, source.date);
    for (const account of draft.accounts) accounts.set(account.id, account);
    if (draft.category) categories.set(draft.category.id, draft.category);
  }

  const previewAccounts = [...accounts.values()];
  return {
    status: 'preview',
    rows,
    accounts: previewAccounts,
    categories: [...categories.values()],
    counts,
    period,
    totals: calculateDeltas(previewAccounts, readyMovements),
  };
}
