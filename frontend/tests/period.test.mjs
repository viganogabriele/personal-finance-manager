import assert from 'node:assert/strict';
import test from 'node:test';

import { comparisonLabel, isCurrent, parsePeriodParam, periodLabel, periodParam, previousPeriod, resolvePeriod, shiftSelection, thisMonth } from '../src/features/period/period.ts';

const t = (text, ...values) => text.replace(/\{(\d+)\}/g, (_, index) => String(values[Number(index)]));
const today = '2026-12-04';

test('every mode covers the expected dates', () => {
  const base = thisMonth(today);
  assert.deepEqual(resolvePeriod(base), { from: '2026-12-01', to: '2026-12-31' });
  assert.deepEqual(resolvePeriod({ ...base, mode: 'day', anchor: '2026-02-28' }), { from: '2026-02-28', to: '2026-02-28' });
  assert.deepEqual(resolvePeriod({ ...base, mode: 'week' }), { from: '2026-11-30', to: '2026-12-06' }, 'weeks start on Monday');
  assert.deepEqual(resolvePeriod({ ...base, mode: 'year' }), { from: '2026-01-01', to: '2026-12-31' });
  assert.deepEqual(resolvePeriod({ ...base, mode: 'range', range: { from: '2026-12-10', to: '2026-12-01' } }), { from: '2026-12-01', to: '2026-12-10' });
  assert.equal(resolvePeriod({ ...base, mode: 'all' }), null);
});

test('‹ › move by one day, week, month or year', () => {
  const base = thisMonth(today);
  assert.equal(resolvePeriod(shiftSelection(base, -1)).from, '2026-11-01');
  assert.equal(resolvePeriod(shiftSelection({ ...base, mode: 'week' }, 1)).from, '2026-12-07');
  assert.equal(shiftSelection({ ...base, mode: 'day', anchor: '2026-03-01' }, -1).anchor, '2026-02-28');
  assert.equal(shiftSelection({ ...base, mode: 'year' }, -1).anchor.slice(0, 4), '2025');
  assert.equal(shiftSelection({ ...base, mode: 'all' }, -1).mode, 'all');
});

test('a period in progress is compared with the same days of the previous one', () => {
  const base = thisMonth(today);
  assert.deepEqual(previousPeriod(base, today), { from: '2026-11-01', to: '2026-11-04' });
  assert.deepEqual(previousPeriod({ ...base, anchor: '2026-10-15' }, today), { from: '2026-09-01', to: '2026-09-30' });
  assert.deepEqual(previousPeriod(thisMonth('2026-03-31'), '2026-03-31'), { from: '2026-02-01', to: '2026-02-28' });
  assert.deepEqual(previousPeriod({ ...base, mode: 'range', range: { from: '2026-12-01', to: '2026-12-10' } }, today), { from: '2026-11-21', to: '2026-11-30' });
  assert.equal(previousPeriod({ ...base, mode: 'all' }, today), null);
  assert.ok(isCurrent(base, today));
  assert.ok(!isCurrent({ ...base, anchor: '2026-11-01' }, today));
});

test('labels and route parameters', () => {
  const base = thisMonth(today);
  assert.equal(periodLabel(base, 'it', today, t), 'Dicembre');
  assert.equal(periodLabel({ ...base, anchor: '2025-12-01' }, 'it', today, t), 'Dicembre 2025');
  assert.equal(periodLabel({ ...base, mode: 'day', anchor: today }, 'it', today, t), 'Oggi');
  assert.equal(periodLabel({ ...base, mode: 'week' }, 'it', today, t), 'Questa settimana');
  assert.equal(periodLabel({ ...base, mode: 'all' }, 'it', today, t), 'Tutto il periodo');
  assert.equal(comparisonLabel(base, 'it', t), 'vs novembre');
  for (const value of ['all', '2025', '2026-11', '2026-11-03', '2026-11-03..2026-11-20']) {
    assert.equal(periodParam(parsePeriodParam(value, today)), value);
  }
  assert.equal(parsePeriodParam('nonsense', today), undefined);
});

test('links preserve weekly navigation even when the week spans two years', () => {
  const week = { ...thisMonth(today), mode: 'week', anchor: '2026-01-01' };
  const param = periodParam(week);
  const linked = parsePeriodParam(param, today);
  assert.equal(param, 'week:2026-01-01');
  assert.equal(linked.mode, 'week');
  assert.deepEqual(resolvePeriod(linked), { from: '2025-12-29', to: '2026-01-04' });
  assert.deepEqual(resolvePeriod(shiftSelection(linked, -1)), { from: '2025-12-22', to: '2025-12-28' });
});

test('links reject impossible calendar dates and keep valid leap days', () => {
  for (const value of ['0000', '2026-00', '2026-99', '2026-02-29', '2026-04-31', 'week:2026-13-01',
    '2026-04-31..2026-05-10', '2026-01-01..2026-02-30']) {
    assert.equal(parsePeriodParam(value, today), undefined, value);
  }
  assert.equal(parsePeriodParam('2024-02-29', today).anchor, '2024-02-29');
});
