import assert from 'node:assert/strict';
import test from 'node:test';

import { moneyFromMinorUnits } from '../src/domain/ledger/money.ts';
import { analysisModel, monthBudgets } from '../src/features/insights/analysis-model.ts';
import { change, cumulative, periodCurve, periodDays, periodNotes } from '../src/features/insights/notes.ts';

let next = 0;
const expense = (units, date, categoryId, note) => ({ id: `e${next++}`, type: 'expense', accountId: 'card', date, categoryId, note,
  amount: moneyFromMinorUnits(units, 'EUR') });
const income = (units, date, categoryId = 'salary') => ({ id: `i${next++}`, type: 'income', accountId: 'card', date, categoryId,
  amount: moneyFromMinorUnits(units, 'EUR') });
const november = { from: '2026-11-01', to: '2026-11-30' };
const october = { from: '2026-10-01', to: '2026-10-31' };
const noRefunds = { people: [], shares: [], receipts: [] };

test('the cumulative curve adds every day of the period', () => {
  assert.deepEqual(cumulative([1n, 0n, 2n]), [1, 1, 3]);
  const curve = periodCurve([expense(500, '2026-11-02', 'food'), expense(300, '2026-11-02', 'food'), expense(200, '2026-11-30', 'home')], november, 'EUR');
  assert.equal(curve.length, 30);
  assert.equal(curve[0], 0);
  assert.equal(curve[1], 800);
  assert.equal(curve[29], 1000);
});

test('days of a period: the period in progress counts today', () => {
  assert.deepEqual(periodDays({ from: '2026-12-01', to: '2026-12-31' }, '2026-12-03'), { days: 31, elapsed: 3 });
  assert.deepEqual(periodDays(november, '2026-12-03'), { days: 30, elapsed: 30 });
  assert.deepEqual(periodDays({ from: '2027-01-01', to: '2027-01-31' }, '2026-12-03'), { days: 31, elapsed: 0 });
  assert.equal(change(150n, 100n), 0.5);
  assert.equal(change(150n, 0n), undefined);
});

test('notes compare the period with the previous one and never invent anything', () => {
  const movements = [
    // Food doubles against October, home falls, travel appears.
    expense(10000, '2026-10-05', 'food'), expense(20000, '2026-11-05', 'food'),
    expense(30000, '2026-10-03', 'home'), expense(5000, '2026-11-03', 'home'),
    expense(40000, '2026-11-20', 'travel', 'Volo'),
  ];
  const notes = periodNotes({ movements, period: november, previous: october, previousFull: october, currency: 'EUR', today: '2026-12-03', limit: 10 });
  // The largest expense is the whole of the new travel category: it is not repeated.
  assert.deepEqual(notes.map(note => note.kind), ['up', 'down', 'new']);
  assert.equal(notes[0].categoryId, 'food');
  assert.equal(notes[0].ratio, 1);
  assert.equal(notes[1].categoryId, 'home');
  assert.equal(notes[1].previous, 30000n);
  assert.equal(notes[2].categoryId, 'travel');
  // Nothing to compare with for "everything", nor when the previous period was empty: only the largest expense.
  const alone = periodNotes({ movements, period: november, previous: null, currency: 'EUR', today: '2026-12-03' });
  assert.deepEqual(alone.map(note => [note.kind, note.amount, note.note]), [['largest', 40000n, 'Volo']]);
  assert.deepEqual(periodNotes({ movements, period: november, previous: { from: '2026-09-01', to: '2026-09-30' }, currency: 'EUR', today: '2026-12-03' })
    .map(note => note.kind), ['largest']);
  // A period in progress compares categories only after its first week.
  assert.ok(!periodNotes({ movements, period: november, previous: october, currency: 'EUR', today: '2026-11-05', limit: 10 }).some(note => note.kind === 'up'));
});

test('a period in progress gets a pace against the whole previous one; an empty period has no notes', () => {
  const movements = [expense(30000, '2026-11-10', 'food'), expense(3000, '2026-12-01', 'food')];
  const december = { from: '2026-12-01', to: '2026-12-31' };
  // No pace in the first four days: it would be noise.
  assert.ok(!periodNotes({ movements, period: december, previousFull: november, currency: 'EUR', today: '2026-12-03', limit: 10 }).some(note => note.kind === 'pace'));
  const pace = periodNotes({ movements, period: december, previousFull: november, currency: 'EUR', today: '2026-12-10', limit: 10 }).find(note => note.kind === 'pace');
  assert.equal(pace.projected, 9300n);
  assert.equal(pace.previous, 30000n);
  assert.deepEqual(periodNotes({ movements: [], period: december, currency: 'EUR', today: '2026-12-03' }), []);
});

test('spending planned after today stays in the period total but out of pace, comparisons and observations', () => {
  const today = '2026-12-07';
  const selection = { mode: 'month', anchor: today, range: { from: '2026-12-01', to: '2026-12-31' } };
  const movements = [
    expense(1000, '2026-11-02', 'food'), expense(1000, '2026-12-02', 'food'),
    expense(10000, '2026-12-20', 'food'), income(50000, '2026-12-25'),
  ];
  const model = analysisModel({ movements, reimbursements: noRefunds, currency: 'EUR', selection, today });
  assert.deepEqual([model.spent, model.earned], [11000n, 50000n]);
  assert.deepEqual(model.compared, { spent: 1000n, earned: 0n });
  assert.equal(model.chart.current.at(-1), 1000);
  assert.equal(model.notes.find(note => note.kind === 'pace').projected, 4428n);
  assert.equal(model.notes.find(note => note.kind === 'largest').date, '2026-12-02');
  assert.equal(model.notes.some(note => note.kind === 'up'), false);

  const custom = analysisModel({ movements, reimbursements: noRefunds, currency: 'EUR', today,
    selection: { ...selection, mode: 'range', range: { from: '2026-12-01', to: '2026-12-20' } } });
  assert.deepEqual(custom.previous, { from: '2026-11-11', to: '2026-11-17' });
});

test('the category change floor is one whole unit in JPY, EUR and KWD', () => {
  for (const [currency, unit] of [['JPY', 1], ['EUR', 100], ['KWD', 1000]]) {
    const make = (minorUnits, date) => ({ ...expense(minorUnits, date, 'food'), amount: { minorUnits, currency } });
    const before = make(unit, '2026-10-01');
    const notes = minor => periodNotes({ movements: [before, make(minor, '2026-11-01')], period: november,
      previous: october, currency, today: '2026-12-07' });
    assert.ok(notes(2 * unit).some(note => note.kind === 'up'), currency);
    assert.ok(!notes(2 * unit - 1).some(note => note.kind === 'up'), currency);
  }
});

test('a shorter previous month limits the percentage and category comparisons to equal days', () => {
  const today = '2026-03-30';
  const selection = { mode: 'month', anchor: today, range: { from: '2026-03-01', to: '2026-03-31' } };
  const movements = [
    expense(1000, '2026-02-02', 'food'), expense(1000, '2026-03-02', 'food'),
    expense(1500, today, 'food'), income(10000, '2026-02-28'), income(10000, '2026-03-28'),
    income(20000, today),
  ];
  const model = analysisModel({ movements, reimbursements: noRefunds, currency: 'EUR', selection, today });
  assert.equal(model.limitedComparisonDays, 28);
  assert.deepEqual(model.compared, model.before);
  assert.deepEqual(model.compared, { spent: 1000n, earned: 10000n });
  assert.equal(model.notes.some(note => note.kind === 'up'), false);
  assert.equal(model.notes.find(note => note.kind === 'largest').date, today);
  assert.equal(model.notes.find(note => note.kind === 'pace').projected, 2583n);
  assert.equal(model.spent, 2500n);
  assert.equal(model.actualSpent, 2500n);
  assert.equal(model.chart.current.at(-1), 2500);
});

test('all-time charts use the dates of the selected currency and stop at the last supported month', () => {
  const today = '2026-12-07';
  const selection = { mode: 'all', anchor: today, range: november };
  const usd = { ...expense(500, '2011-01-01', 'food'), amount: moneyFromMinorUnits(500, 'USD') };
  const accountOpening = { ...expense(200, '2015-01-01', 'food'), type: 'opening' };
  const model = analysisModel({ movements: [expense(300, today, 'food'), usd, accountOpening],
    reimbursements: noRefunds, currency: 'EUR', selection, today });
  assert.deepEqual(model.chart.buckets, [{ key: '2026-12', income: 0n, expense: 300n }]);
  assert.equal(periodCurve([], { from: '9999-12-30', to: '9999-12-31' }, 'EUR').length, 2);
});

test('the analysis model answers income, spending and what is left, with the previous period cut at today', () => {
  const movements = [
    income(200000, '2026-11-27'), expense(5000, '2026-11-02', 'food'), expense(9000, '2026-11-20', 'food'),
    income(210000, '2026-12-01'), expense(4000, '2026-12-02', 'food'), expense(1000, '2026-12-03', 'home'),
  ];
  const selection = { mode: 'month', anchor: '2026-12-03', range: { from: '2026-12-01', to: '2026-12-31' } };
  const model = analysisModel({ movements, reimbursements: noRefunds, currency: 'EUR', selection, today: '2026-12-03' });
  assert.equal(model.earned, 210000n);
  assert.equal(model.spent, 5000n);
  assert.equal(model.saved, 205000n);
  // 1–3 November: one expense, no income yet.
  assert.deepEqual(model.before, { spent: 5000n, earned: 0n });
  assert.equal(model.chart.kind, 'cumulative');
  assert.equal(model.chart.current.length, 3);
  assert.equal(model.chart.previous.length, 30);
  assert.deepEqual(model.categories.expense.map(row => [row.categoryId, row.share]), [['food', 0.8], ['home', 0.2]]);

  const year = analysisModel({ movements, reimbursements: noRefunds, currency: 'EUR', selection: { ...selection, mode: 'year' }, today: '2026-12-03' });
  assert.equal(year.chart.kind, 'buckets');
  assert.equal(year.chart.buckets.length, 12);
  assert.deepEqual(year.chart.buckets[10], { key: '2026-11', income: 200000n, expense: 14000n });

  const all = analysisModel({ movements, reimbursements: noRefunds, currency: 'EUR', selection: { ...selection, mode: 'all' }, today: '2026-12-03' });
  assert.equal(all.before, undefined);
  assert.equal(all.spent, 19000n);
  assert.deepEqual(all.chart.buckets.map(item => item.key), ['2026-11', '2026-12']);

  const day = analysisModel({ movements, reimbursements: noRefunds, currency: 'EUR', selection: { ...selection, mode: 'day' }, today: '2026-12-03' });
  assert.equal(day.chart, null);
  assert.equal(day.spent, 1000n);
});

test('monthly budgets: the overall limit is the headline, otherwise category limits add up', () => {
  const personal = [expense(4000, '2026-12-02', 'food'), expense(1000, '2026-12-03', 'home')];
  const budget = (id, category_id, limit_minor) => ({ id, month: '2026-11', currency: 'EUR', category_id, limit_minor, ends_month: null });
  const name = id => id;
  const byCategory = monthBudgets({ budgets: [budget('b1', 'home', 3000), budget('b2', 'food', 5000)], personal, month: '2026-12', currency: 'EUR', name });
  assert.deepEqual(byCategory.statuses.map(item => item.budget.category_id), ['food', 'home']);
  assert.equal(byCategory.limit, 8000n);
  assert.equal(byCategory.spent, 5000n);
  const overall = monthBudgets({ budgets: [budget('b1', 'home', 3000), budget('b3', null, 20000)], personal, month: '2026-12', currency: 'EUR', name });
  assert.equal(overall.statuses[0].budget.category_id, null);
  assert.equal(overall.limit, 20000n);
  assert.equal(overall.spent, 5000n);
});
