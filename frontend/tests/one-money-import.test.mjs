import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { previewOneMoneyImport } from '../src/features/import-one-money/preview.ts';

const csv = readFileSync(new URL(
  '../../project-docs/personal-finance-manager/fixtures/1money-sample-it.csv',
  import.meta.url,
), 'utf8');
const header = csv.split('\n', 1)[0];

function expense(overrides = {}) {
  const fields = ['29.02.2024', 'Spesa', 'Banca', 'Alimentari', '12.50', 'EUR', '', '', '', ''];
  for (const [index, value] of Object.entries(overrides)) {
    fields[index] = value;
  }
  return fields.map(field => `"${field.replaceAll('"', '""')}"`).join(',');
}

function getPreview(text, existingAccounts) {
  const preview = previewOneMoneyImport(text, existingAccounts);
  assert.equal(preview.status, 'preview');
  return preview;
}

function deltasByAccount(preview) {
  assert.equal(preview.totals.status, 'ready');
  const balances = new Map(preview.totals.deltas.map(({ accountId, amount }) => [accountId, amount]));
  return Object.fromEntries(preview.accounts.map(account => [
    `${account.name} ${account.currency}`, balances.get(account.id).minorUnits,
  ]));
}

test('imports zero- and three-decimal currencies without changing their precision', () => {
  const data = [header, expense({ 4: '123.00', 5: 'JPY' }), expense({ 4: '1.234', 5: 'KWD' })].join('\n');
  const preview = previewOneMoneyImport(data);
  assert.deepEqual(deltasByAccount(preview), { 'Banca JPY': -123, 'Banca KWD': -1234 });
});

test('reads all fixture movements and computes all seven deltas from zero', () => {
  const preview = getPreview(csv);
  assert.equal(preview.rows.length, 12);
  assert.deepEqual(preview.counts, { expense: 7, income: 2, transfer: 3, review: 0, invalid: 0 });
  assert.deepEqual(preview.period, { from: '2026-07-01', to: '2026-07-11' });
  assert.deepEqual(deltasByAccount(preview), {
    'Conto Corrente EUR': 194849,
    'Carta Credito EUR': -10830,
    'Risparmi EUR': -20000,
    'Contanti EUR': -220,
    'Revolut EUR EUR': -10000,
    'Revolut USD USD': 8351,
    'Conto Deposito EUR': 50000,
  });
  assert.ok(preview.accounts.every(account => account.status === 'proposed'));
  assert.equal(preview.categories.length, 9);
  assert.ok(preview.categories.some(({ name, type }) => name === 'Stipendio' && type === 'income'));

  const foreignExpense = preview.rows[6];
  assert.equal(foreignExpense.status, 'ready');
  assert.deepEqual(foreignExpense.movement.amount, { minorUnits: 2499, currency: 'USD' });
  assert.deepEqual(foreignExpense.source.secondaryAmount, { minorUnits: 2290, currency: 'EUR' });
  assert.equal(foreignExpense.source.tag, 'viaggio');
  assert.equal(foreignExpense.source.categoryName, 'Viaggi');
  assert.equal(preview.rows[9].source.note, 'Ordine online, include una virgola nella nota');
});

test('preserves quoted commas, escaped quotes, newlines and the next physical source line', () => {
  const note = 'All’angolo, "offerta"\r\nSeconda riga';
  const preview = getPreview(`\uFEFF${header}\r\n\r\n${expense({ 8: 'tag, intero', 9: note })}\r\n${expense()}\r\n`);
  assert.deepEqual(preview.rows.map(row => row.source.line), [3, 5]);
  assert.equal(preview.rows[0].source.note, note);
  assert.equal(preview.rows[0].source.tag, 'tag, intero');
  assert.equal(preview.rows[0].source.secondaryAmount, undefined);
  assert.equal(preview.rows[0].source.date, '2024-02-29');
  assert.deepEqual(deltasByAccount(preview), { 'Banca EUR': -2500 });
});

test('rejects empty, malformed, reordered and unsupported headers', () => {
  for (const [input, issue] of [
    ['\uFEFF', 'missing_header'],
    ['DATA;TIPOLOGIA', 'invalid_header'],
    [header.replace('"DATA","TIPOLOGIA"', '"TIPOLOGIA","DATA"'), 'invalid_header'],
    ['"DATA"z,TIPOLOGIA', 'malformed_csv'],
    ['"DATA', 'unclosed_quote'],
  ]) {
    assert.deepEqual(previewOneMoneyImport(input), { status: 'invalid_header', issue, line: 1 });
  }
});

test('maps reordered headers and a separate transfer destination while preserving the original row', () => {
  const mappedCsv = 'Conto,Importo,Tipo,Data,Categoria,Valuta,Destinazione,Accredito,Valuta destinazione\n' +
    'Banca,25.00,Spesa,29.02.2024,Alimentari,EUR,,,\n' +
    'Banca,5.00,Trasferimento,29.02.2024,,EUR,Contanti,5.00,EUR\n';
  const mapping = { positions: [3, 2, 0, 4, 1, 5, 7, 8, null, null], transferTarget: 6 };
  const preview = previewOneMoneyImport(mappedCsv, [], mapping);
  assert.equal(preview.status, 'preview');
  assert.deepEqual(deltasByAccount(preview), { 'Banca EUR': -3000, 'Contanti EUR': 500 });
  assert.deepEqual(preview.rows[1].source.fields, ['Banca', '5.00', 'Trasferimento', '29.02.2024', '', 'EUR', 'Contanti', '5.00', 'EUR']);
  const reusedColumn = previewOneMoneyImport(mappedCsv, [], { ...mapping, transferTarget: 0 });
  assert.equal(reusedColumn.issue, 'invalid_header');
});

test('reports malformed rows and field errors, then continues at the next record', () => {
  const preview = getPreview([
    header,
    expense({ 0: '29.02.2023' }),
    expense({ 1: 'Sconosciuto' }),
    expense({ 2: ' ' }),
    expense({ 3: '' }),
    expense({ 4: '1,20' }),
    expense({ 4: '-4.10' }),
    expense({ 4: '3.141' }),
    expense({ 5: 'ZZZ' }),
    expense({ 6: '2.00' }),
    expense({ 7: 'EUR' }),
    'resoconto',
    `${expense()},"colonna extra"`,
    expense().replace('"Spesa"', '"Spesa"x'),
    expense(),
    '"nota senza chiusura',
  ].join('\n'));

  assert.deepEqual(preview.rows.map(row => [row.source.line, row.issue ?? row.status]), [
    [2, { code: 'invalid_date', column: 'DATA' }],
    [3, { code: 'invalid_movement_type', column: 'TIPOLOGIA' }],
    [4, { code: 'required_value', column: 'DAL CONTO' }],
    [5, { code: 'required_value', column: 'AL CONTO/ALLA CATEGORIA' }],
    [6, { code: 'invalid_amount', column: 'IMPORTO' }],
    [7, { code: 'invalid_amount', column: 'IMPORTO' }],
    [8, { code: 'invalid_amount', column: 'IMPORTO' }],
    [9, { code: 'unsupported_currency', column: 'VALUTA' }],
    [10, { code: 'required_value', column: 'VALUTA 2' }],
    [11, { code: 'required_value', column: 'IMPORTO 2' }],
    [12, { code: 'wrong_column_count' }],
    [13, { code: 'wrong_column_count' }],
    [14, { code: 'malformed_csv' }],
    [15, 'ready'],
    [16, { code: 'unclosed_quote' }],
  ]);
  assert.deepEqual(preview.counts, { expense: 1, income: 0, transfer: 0, review: 0, invalid: 14 });
});

test('matches named accounts in the right currency and reports ambiguous transfer sides', () => {
  const existingAccounts = Object.freeze([
    { id: 'eur-1', name: 'Banca', currency: 'EUR' },
    { id: 'eur-2', name: 'Banca', currency: 'EUR' },
    { id: 'usd', name: 'Banca', currency: 'USD' },
  ].map(Object.freeze));
  const preview = getPreview([
    header,
    expense({ 0: '27.02.2024' }),
    expense({ 0: '28.02.2024', 1: 'Trasferimento', 3: 'Banca', 5: 'USD', 6: '20', 7: 'EUR' }),
    expense({ 5: 'USD' }),
  ].join('\n'), existingAccounts);
  const [ambiguousExpense, ambiguousTransfer, validExpense] = preview.rows;

  assert.equal(ambiguousExpense.status, 'review');
  assert.equal(ambiguousExpense.ambiguousAccounts[0].column, 'DAL CONTO');
  assert.equal(ambiguousTransfer.status, 'review');
  assert.deepEqual(ambiguousTransfer.ambiguousAccounts, [{
    name: 'Banca', currency: 'EUR', column: 'AL CONTO/ALLA CATEGORIA', candidates: existingAccounts.slice(0, 2),
  }]);
  assert.equal(validExpense.status, 'ready');
  assert.deepEqual(preview.accounts, [{
    id: validExpense.movement.accountId, accountId: 'usd', name: 'Banca', currency: 'USD', status: 'existing',
  }]);
  assert.deepEqual(preview.counts, { expense: 1, income: 0, transfer: 0, review: 2, invalid: 0 });
  assert.deepEqual(preview.period, { from: '2024-02-27', to: '2024-02-29' });
  assert.deepEqual(deltasByAccount(preview), { 'Banca USD': -1250 });
});

test('keeps new accounts of the same name in different currencies distinct', () => {
  const preview = getPreview([
    header,
    expense({ 1: 'Trasferimento', 3: 'Banca', 6: '13.30', 7: 'USD' }),
  ].join('\n'));
  assert.equal(preview.rows[0].status, 'ready');
  assert.deepEqual(deltasByAccount(preview), { 'Banca EUR': -1250, 'Banca USD': 1330 });
});

test('applies the ledger transfer rules and keeps identical purchase rows distinct', () => {
  const preview = getPreview([
    header,
    expense({ 1: 'Trasferimento', 3: 'Banca', 6: '12.50', 7: 'EUR' }),
    expense({ 1: 'Trasferimento', 3: 'Altra banca', 6: '10.00', 7: 'EUR' }),
    expense(),
    expense(),
  ].join('\n'));
  assert.deepEqual(preview.rows.map(row => row.issue?.code ?? row.status), [
    'invalid_movement', 'invalid_movement', 'ready', 'ready',
  ]);
  assert.notEqual(preview.rows[2].movement.id, preview.rows[3].movement.id);
  assert.deepEqual(deltasByAccount(preview), { 'Banca EUR': -2500 });
});

test('reports an out-of-range total without rounding valid source amounts', () => {
  const preview = getPreview([
    header,
    expense({ 4: '90071992547409.91' }),
    expense({ 4: '0.01' }),
  ].join('\n'));
  assert.equal(preview.counts.expense, 2);
  assert.deepEqual(preview.totals, { status: 'out_of_range' });
});


test('audits mapped columns, dates, duplicates, currencies and quoted metadata together', () => {
  const mapping = { positions: [3, 2, 0, 4, 1, 5, 6, 7, 8, 9] };
  const row = 'Banca,12.50,Spesa,29.02.2024,Cibo,EUR,,,"tag, prova","nota, prova"';
  const data = ['Conto,Importo,Tipo,Data,Categoria,Valuta,Importo 2,Valuta 2,TAG,NOTE,Extra',
    `${row},ignorata`, '', `${row},ignorata`,
    'Banca,"1,250",Spesa,01.03.2024,Cibo,KWD,,,tag,nota,ignorata',
    'Banca,"1,20",Spesa,2024-03-01,Cibo,EUR,,,tag,nota,ignorata',
    'Banca,1.00,Spesa,31.04.2024,Cibo,ZZZ,,,tag,nota,ignorata'].join('\n');
  const preview = previewOneMoneyImport(data, [], mapping);
  assert.equal(preview.status, 'preview');
  assert.deepEqual(preview.rows.map(row => row.issue?.code ?? row.status), ['ready', 'ready', 'ready', 'invalid_amount', 'invalid_date']);
  assert.deepEqual(preview.rows.map(row => row.source.line), [2, 4, 5, 6, 7]);
  assert.equal(preview.rows[0].source.tag, 'tag, prova');
  assert.equal(preview.rows[0].movement.note, 'nota, prova');
  assert.notEqual(preview.rows[0].movement.id, preview.rows[1].movement.id);
  assert.deepEqual(deltasByAccount(preview), { 'Banca EUR': -2500, 'Banca KWD': -1250 });
});

test('review: a file re-saved with ";" and dd/MM/yyyy or ISO dates still imports', () => {
  const semi = line => line.replaceAll('","', '";"');
  const data = [semi(header), semi(expense({ 0: '29/02/2024' })), semi(expense({ 0: '2024-03-01' }))].join('\n');
  const preview = getPreview(data);
  assert.deepEqual(deltasByAccount(preview), { 'Banca EUR': -2500 });
});
