import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

import { parseAccountingDate } from '../src/domain/ledger/accounting-date.ts';
import { withCategoryParts } from '../src/domain/ledger/category-parts.ts';
import { parseMoney } from '../src/domain/ledger/money.ts';
import {
  entriesWithTag, movementTags, renameTagText, tagCategories, tagKey, tagMonths, tagRenameCount, tagSummary, validTagName,
} from '../src/features/insights/tags.ts';
import { LedgerArchive } from '../src/features/local-ledger/archive.ts';

const none = { people: [], shares: [], receipts: [] };
const day = value => parseAccountingDate(value);
const expense = (id, date, amount, currency = 'EUR', categoryId = 'food') =>
  ({ id, type: 'expense', accountId: currency === 'EUR' ? 'card' : 'usd', date: day(date), amount: parseMoney(amount, currency), categoryId });
const income = (id, date, amount) => ({ id, type: 'income', accountId: 'card', date: day(date), amount: parseMoney(amount, 'EUR'), categoryId: 'salary' });

test('tags are the same whatever the case or the accents, and count once per movement', () => {
  assert.equal(tagKey('#Vacanzà'), 'vacanza');
  assert.deepEqual(movementTags('Vacanza vacanza viaggio,VACANZÀ'), [{ key: 'vacanza', label: 'Vacanza' }, { key: 'viaggio', label: 'viaggio' }]);
  assert.deepEqual(movementTags(''), []);
});

test('totals per tag and currency: a movement with two tags counts in both, the total equals the filtered movements', () => {
  const entries = [
    { movement: expense('a', '2026-08-01', '400', 'EUR', 'travel'), tag: 'vacanza' },
    { movement: expense('b', '2026-08-02', '200', 'EUR', 'food'), tag: 'Vacanza cibo' },
    { movement: expense('c', '2026-08-03', '30', 'USD', 'food'), tag: 'vacanza' },
    { movement: income('d', '2026-08-04', '50'), tag: 'vacanza' },
    { movement: expense('e', '2026-09-01', '15'), tag: 'cibo' },
    { movement: { id: 't', type: 'transfer', fromAccountId: 'card', toAccountId: 'save', date: day('2026-08-05'),
      fromAmount: parseMoney('99', 'EUR'), toAmount: parseMoney('99', 'EUR') }, tag: 'vacanza' },
  ];
  const rows = tagSummary(entries, none, null);
  assert.deepEqual(rows.map(row => [row.key, row.count]), [['vacanza', 5], ['cibo', 2]]);
  const vacation = rows[0];
  assert.equal(vacation.label, 'vacanza');
  assert.deepEqual(vacation.byCurrency.get('EUR'), { paid: 60000n, own: 60000n, income: 5000n });
  assert.deepEqual(vacation.byCurrency.get('USD'), { paid: 3000n, own: 3000n, income: 0n });
  const filtered = entriesWithTag(entries, 'vacanza').filter(entry => entry.movement.type === 'expense' && entry.movement.amount.currency === 'EUR');
  assert.equal(filtered.reduce((sum, entry) => sum + BigInt(entry.movement.amount.minorUnits), 0n), vacation.byCurrency.get('EUR').paid);
  // A period keeps only its movements.
  const august = tagSummary(entries, none, { from: '2026-08-01', to: '2026-08-31' });
  assert.equal(august.find(row => row.key === 'cibo').count, 1);
  // Categories inside a tag, splits by their parts; months from first to last.
  assert.deepEqual(tagCategories(entriesWithTag(entries, 'vacanza'), none, 'EUR').map(row => [row.categoryId, row.amount]),
    [['travel', 40000n], ['food', 20000n]]);
  assert.deepEqual(tagMonths(entriesWithTag(entries, 'cibo'), none, 'EUR').map(row => [row.key, row.expense]),
    [['2026-08', 20000n], ['2026-09', 1500n]]);
});

test('"di tasca tua" in a tag subtracts the refunds promised; a split expense spreads it on its parts', () => {
  const split = withCategoryParts(expense('x', '2026-08-01', '80'), [{ categoryId: 'food', minorUnits: 6000 }, { categoryId: 'home', minorUnits: 2000 }]);
  const data = {
    people: [{ id: 'p', name: 'Persona prova', preferred_treatment: 'shared' }],
    shares: [{ id: 's', expense_id: 'x', person_id: 'p', minor_units: 4000, treatment: 'shared' }],
    receipts: [{ payment_id: 'r', share_id: 's', minor_units: 4000 }],
  };
  const entries = [{ movement: split, tag: 'casa' }, { movement: income('r', '2026-08-02', '40'), tag: 'casa' }];
  const [row] = tagSummary(entries, data, null);
  assert.deepEqual(row.byCurrency.get('EUR'), { paid: 8000n, own: 4000n, income: 0n });
  assert.deepEqual(tagCategories(entries, data, 'EUR').map(item => [item.categoryId, item.amount]), [['food', 3000n], ['home', 1000n]]);
});

test('renaming merges into an existing tag and leaves the others alone', () => {
  assert.equal(renameTagText('vacanze mare', 'vacanze', 'vacanza'), 'vacanza mare');
  assert.equal(renameTagText('vacanza Vacanze', 'vacanze', 'vacanza'), 'vacanza');
  assert.equal(renameTagText('mare', 'vacanze', 'vacanza'), 'mare');
  assert.equal(validTagName('#vacanza'), true);
  assert.equal(validTagName('due parole'), false);
  assert.equal(validTagName(''), false);
  // A lone accent would become an empty tag and delete it from every movement.
  assert.equal(validTagName('\u0301'), false);
  const entries = [{ movement: expense('a', '2026-08-01', '1'), tag: 'vacanze' }, { movement: expense('b', '2026-08-01', '1'), tag: 'mare' }];
  assert.equal(tagRenameCount(entries, 'vacanze', 'vacanza'), 1);
});

test('the archive renames a tag in movements and pending payments in one go', async () => {
  const db = new DatabaseSync(':memory:');
  const archive = new LedgerArchive({
    async execAsync(sql) { db.exec(sql); },
    async getAllAsync(sql, ...params) { return db.prepare(sql).all(...params); },
    async runAsync(sql, ...params) { return db.prepare(sql).run(...params); },
  }, randomUUID);
  try {
    await archive.initialize();
    await archive.saveAccount({ id: 'card', name: 'Carta', currency: 'EUR', type: 'asset' });
    await archive.saveMovement({ ...expense('a', '2026-08-01', '10'), categoryId: undefined }, 'vacanze mare', 'Viaggi');
    await archive.saveMovement({ ...expense('b', '2026-08-02', '20'), categoryId: undefined }, 'Vacanza', 'Viaggi');
    await archive.saveMovement({ ...expense('c', '2026-08-03', '30'), categoryId: undefined }, 'lavoro', 'Viaggi');
    await archive.captureDraft({ source: 'manual', externalId: 'draft', details: { accountId: 'card', date: day('2026-08-04'),
      amount: parseMoney('5', 'EUR'), merchant: 'Bar', category: '', note: '', tag: 'Vacanze' } });
    const before = await archive.snapshot();
    const revision = before.entries.find(entry => entry.movement.id === 'a').revision;
    await assert.rejects(archive.renameTag('vacanze', 'due parole'));
    assert.equal(await archive.renameTag('vacanze', 'vacanza'), 1);
    const after = await archive.snapshot();
    const tags = Object.fromEntries(after.entries.map(entry => [entry.movement.id, entry.tag]));
    // The target already exists as "Vacanza": the merge keeps that spelling.
    assert.deepEqual(tags, { a: 'Vacanza mare', b: 'Vacanza', c: 'lavoro' });
    assert.ok(after.entries.find(entry => entry.movement.id === 'a').revision > revision);
    const [draft] = await archive.listDrafts();
    assert.equal(draft.details.tag, 'Vacanza');
    assert.equal(tagSummary(after.entries, after.reimbursements, null).find(row => row.key === 'vacanza').count, 2);
    // Merging with another spelling keeps the existing one.
    assert.equal(await archive.renameTag('lavoro', 'VACANZA'), 1);
    const merged = await archive.snapshot();
    assert.equal(merged.entries.find(entry => entry.movement.id === 'c').tag, 'Vacanza');
    // A spelling that already exists is kept as given; renaming to the same key unifies the spellings.
    assert.equal(await archive.renameTag('vacanza', 'vacanza'), 3);
    assert.deepEqual((await archive.snapshot()).entries.map(entry => entry.tag).sort(), ['vacanza', 'vacanza', 'vacanza mare']);
  } finally {
    db.close();
  }
});
