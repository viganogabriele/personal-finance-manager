import type { LedgerAccount, Movement } from '../../domain/ledger/ledger.ts';
import { decimalParts } from '../../domain/ledger/money.ts';
import type { Money } from '../../domain/ledger/money.ts';

type CsvEntry = { movement: Movement; tag: string };

const italianType: Record<Movement['type'], string> = {
  expense: 'Spesa', income: 'Entrata', transfer: 'Trasferimento', opening: 'Saldo iniziale', adjustment: 'Rettifica',
};

function quote(text: string) {
  return `"${text.replaceAll('"', '""')}"`;
}

function safeText(text: string) {
  return /^[\t\n\r]/.test(text) || /^[=+\-@＝＋－＠]/u.test(text.trimStart()) ? `'${text}` : text;
}

function decimal(money: Money) {
  const { whole, fraction } = decimalParts(money);
  return `${money.minorUnits < 0 ? '-' : ''}${whole}${fraction ? '.' + fraction : ''}`;
}

export function exportLedgerCsv(
  accounts: readonly LedgerAccount[],
  categories: readonly { id: string; name: string }[],
  entries: readonly CsvEntry[],
) {
  const accountNames = new Map(accounts.map(account => [account.id, account.name]));
  const categoryNames = new Map(categories.map(category => [category.id, category.name]));
  const rows: string[][] = [[
    'DATA', 'TIPOLOGIA', 'CONTO', 'DESTINAZIONE', 'CATEGORIA', 'IMPORTO', 'VALUTA',
    'IMPORTO DESTINAZIONE', 'VALUTA DESTINAZIONE', 'TAG', 'NOTE',
  ]];
  for (const { movement, tag } of entries) {
    const transfer = movement.type === 'transfer';
    const accountId = transfer ? movement.fromAccountId : movement.accountId;
    const amount = transfer ? movement.fromAmount : movement.amount;
    const category = 'categoryId' in movement && movement.categoryId ? categoryNames.get(movement.categoryId) : undefined;
    rows.push([
      movement.date, italianType[movement.type], safeText(accountNames.get(accountId) ?? ''),
      transfer ? safeText(accountNames.get(movement.toAccountId) ?? '') : '',
      safeText(category ?? ''), decimal(amount), amount.currency,
      transfer ? decimal(movement.toAmount) : '', transfer ? movement.toAmount.currency : '',
      safeText(tag), safeText(movement.note ?? ''),
    ]);
  }
  return rows.map(row => row.map(quote).join(',')).join('\r\n') + '\r\n';
}
