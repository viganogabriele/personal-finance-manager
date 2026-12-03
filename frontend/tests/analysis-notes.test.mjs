import assert from 'node:assert/strict';
import test from 'node:test';

import { moneyFromMinorUnits } from '../src/domain/ledger/money.ts';
import { analysisNotes, change, cumulative, monthCurve, monthDays } from '../src/features/insights/notes.ts';

let next = 0;
const expense = (units, date, categoryId, note) => ({ id: `e${next++}`, type: 'expense', accountId: 'card', date, categoryId, note,
  amount: moneyFromMinorUnits(units, 'EUR') });

test('the cumulative curve adds every day of the month', () => {
  assert.deepEqual(cumulative([1n, 0n, 2n]), [1, 1, 3]);
  const curve = monthCurve([expense(500, '2026-11-02', 'food'), expense(300, '2026-11-02', 'food'), expense(200, '2026-11-30', 'home')], '2026-11', 'EUR');
  assert.equal(curve.length, 30);
  assert.equal(curve[0], 0);
  assert.equal(curve[1], 800);
  assert.equal(curve[29], 1000);
});

test('days of a month: the month in progress counts today', () => {
  assert.deepEqual(monthDays('2026-12', '2026-12-03'), { days: 31, elapsed: 3 });
  assert.deepEqual(monthDays('2026-11', '2026-12-03'), { days: 30, elapsed: 30 });
  assert.deepEqual(monthDays('2027-01', '2026-12-03'), { days: 31, elapsed: 0 });
  assert.equal(change(150n, 100n), 0.5);
  assert.equal(change(150n, 0n), undefined);
});

test('notes compare the month with the previous ones and never invent anything', () => {
  const movements = [
    // Food doubles against October.
    expense(10000, '2026-10-05', 'food'), expense(20000, '2026-11-05', 'food'),
    // Home is well below its three-month average.
    expense(30000, '2026-08-03', 'home'), expense(30000, '2026-09-03', 'home'), expense(30000, '2026-10-03', 'home'), expense(5000, '2026-11-03', 'home'),
    // Travel appears for the first time.
    expense(40000, '2026-11-20', 'travel', 'Volo'),
  ];
  const notes = analysisNotes({ movements, month: '2026-11', currency: 'EUR', today: '2026-12-03', refunds: { returned: 3100n, pending: 0n } });
  assert.deepEqual(notes.map(note => note.kind), ['up', 'down', 'new', 'refunds']);
  assert.equal(notes[0].categoryId, 'food');
  assert.equal(notes[0].ratio, 1);
  assert.equal(notes[1].categoryId, 'home');
  assert.equal(notes[1].average, 30000n);
  assert.equal(notes[2].categoryId, 'travel');

  const all = analysisNotes({ movements, month: '2026-11', currency: 'EUR', today: '2026-12-03', limit: 10 });
  const largest = all.find(note => note.kind === 'largest');
  assert.equal(largest.amount, 40000n);
  assert.equal(largest.note, 'Volo');
  // A past month has no pace; the average is over every day of the month.
  assert.ok(!all.some(note => note.kind === 'pace'));
  assert.equal(all.find(note => note.kind === 'average').perDay, 2167n, 'rounded to the nearest cent');
});

test('the month in progress gets a pace against last month; an empty month has no notes', () => {
  const movements = [expense(30000, '2026-11-10', 'food'), expense(3000, '2026-12-01', 'food')];
  // No pace in the first four days: it would be noise.
  assert.ok(!analysisNotes({ movements, month: '2026-12', currency: 'EUR', today: '2026-12-03', limit: 10 }).some(note => note.kind === 'pace'));
  const notes = analysisNotes({ movements, month: '2026-12', currency: 'EUR', today: '2026-12-10', limit: 10 });
  const pace = notes.find(note => note.kind === 'pace');
  assert.equal(pace.projected, 9300n);
  assert.equal(pace.previous, 30000n);
  assert.deepEqual(analysisNotes({ movements: [], month: '2026-12', currency: 'EUR', today: '2026-12-03' }), []);
});

test('a month in progress is never "below the average" after a few days', () => {
  const movements = [expense(30000, '2026-09-03', 'home'), expense(30000, '2026-10-03', 'home'), expense(30000, '2026-11-03', 'home')];
  const notes = analysisNotes({ movements, month: '2026-12', currency: 'EUR', today: '2026-12-03', limit: 10 });
  assert.ok(!notes.some(note => note.kind === 'down'));
});
