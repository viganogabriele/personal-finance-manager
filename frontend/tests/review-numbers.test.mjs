import assert from 'node:assert/strict';
import test from 'node:test';
import { investmentValue, investmentValueSeries } from '../src/domain/ledger/investments.ts';

test('N-01: an unvalued investment fee never leaks into liquidity', () => {
  const date = '2026-12-03';
  const paid = () => -500;
  assert.equal(investmentValueSeries([], [{ date, value: paid() }], paid)[0].value, investmentValue([], paid, date).value);
});

import { netWorth } from '../src/features/accounts/net-worth.ts';

function portfolio(currency, minorUnits, value) {
  const amount = { currency, minorUnits: Math.abs(minorUnits) };
  const movement = { id: 'm', date: '2026-11-30', accountId: 'a', type: minorUnits < 0 ? 'expense' : 'opening', amount };
  return {
    accounts: [{ id: 'a', kind: 'investment', currency }], manualRates: [], quotes: [],
    entries: minorUnits ? [{ movement }] : [], balances: new Map([['a', { currency, minorUnits }]]),
    valuations: value === undefined ? [] : [{ account_id: 'a', date: '2026-12-01', value_minor: value }],
  };
}

test('N-01: an investment-only account cannot create a liquid debt', () => {
  const result = netWorth(portfolio('EUR', -500), 'EUR', '2026-12-03');
  assert.equal(result.liquidity.minorUnits, 0);
  assert.equal(result.total.minorUnits, result.investments.value.minorUnits);
});

test('N-02: missing quotes disclose the investment valuation, even without deposits', () => {
  for (const balance of [0, 10000]) {
    const result = netWorth(portfolio('USD', balance, 17500), 'EUR', '2026-12-03');
    assert.deepEqual(result.missing, [{ currency: 'USD', minorUnits: 17500 }]);
    assert.deepEqual(result.investments.missing, result.missing);
  }
});

test('N-03: allocation uses the same dated value as the headline', () => {
  const snapshot = portfolio('EUR', 0, 17500);
  const result = netWorth(snapshot, 'EUR', '2026-12-03');
  assert.equal(result.accountValues.get('a'), result.total.minorUnits);
  assert.equal(result.accountValues.get('a'), 17500);
  assert.equal(netWorth(snapshot, 'EUR', '2026-11-30').accountValues.get('a'), 0);
});

test('N-04: all-time history reaches valuations before the first movement', async () => {
  const { firstAccountDate } = await import('../src/domain/ledger/investments.ts');
  const values = [{ account_id: 'a', date: '2026-01-01' }, { account_id: 'b', date: '2025-01-01' }];
  assert.equal(firstAccountDate('a', undefined, values), '2026-01-01');
  assert.equal(firstAccountDate('a', '2026-05-04', values), '2026-01-01');
  assert.equal(firstAccountDate('a', '2024-01-01', values), '2024-01-01');
});

test('N-06: use positive assets for both the investment ring and its label', async () => {
  const { allocationPercent } = await import('../src/features/accounts/portfolio.ts');
  assert.equal(allocationPercent(-50, 100), 100);
  assert.equal(allocationPercent(-100, 100), 100);
  assert.equal(allocationPercent(-100, 0), null);
  assert.equal(allocationPercent(300, 100), 25);
});

test('N-07: show an absolute change for a zero opening balance', async () => {
  const { monthChangeLabel } = await import('../src/features/accounts/investment-format.ts');
  assert.match(monthChangeLabel(0, { currency: 'EUR', minorUnits: 10000 }, 'it'), /^\+100,00\s*€/);
  assert.equal(monthChangeLabel(10000, { currency: 'EUR', minorUnits: 12500 }, 'it'), '+25 %');
});

test('N-08: movement bars end at the requested month even after a century', async () => {
  const { flowBars } = await import('../src/features/insights/movement-list.ts');
  const movement = { date: '2026-12-01', type: 'expense', amount: { currency: 'EUR', minorUnits: 100 } };
  const { bars } = flowBars([movement], { from: '1926-01-01', to: '2026-12-31' }, 'EUR');
  assert.equal(bars.length, 24);
  assert.equal(bars[0].key, '2025-01');
  assert.equal(bars.at(-1).expense, 100n);
});

test('R-01: an explicit foreign currency requires manual account and amount selection', async () => {
  const { parseReceipt } = await import('../src/features/receipts/parser.ts');
  for (const marker of ['Currency USD', 'Valuta: CHF', '£4.00', 'USD 4.00', '4.00 CAD', 'IVA 4.00 USD', 'JPY 400', '4.00 chf', 'EUR 4.00 USD 4.25']) {
    const result = parseReceipt('Bar\n' + marker + '\nCoffee 4.00\nTOTAL 4.00');
    assert.equal(result.checkCurrency, true);
    assert.equal(result.total.value, null);
  }
  assert.equal(parseReceipt('Bar\nCoffee 4.00\nTOTAL EUR 4.00').total.confidence, 'high');
});

test('UX-04: distinguish small holdings from zero and unavailable allocations', async () => {
  const { allocationLabel } = await import('../src/features/accounts/portfolio.ts');
  assert.deepEqual([null, 0, 0.01, 0.99, 1, 21.8].map(allocationLabel), ['—', '0 %', '<1 %', '<1 %', '1 %', '22 %']);
});

test('UX-06: keep the first valuation and exclude earlier zero days', async () => {
  const { accountHistoryDays } = await import('../src/features/accounts/portfolio.ts');
  assert.equal(accountHistoryDays('2026-01-01', '2026-01-01', true), 1);
  assert.equal(accountHistoryDays('2025-12-31', '2026-01-01', true), 2);
  assert.equal(accountHistoryDays('2026-01-01', '2026-01-01', false), 30);
  assert.equal(accountHistoryDays(undefined, '2026-01-01', false), 30);
});

test('UX-06: portfolio history starts at the first included posting or valuation', async () => {
  const { portfolioHistoryDays } = await import('../src/features/accounts/portfolio.ts');
  const ids = new Set(['fund']);
  const end = '2026-03-01';
  const valuations = [{ account_id: 'other', date: '2025-01-01' }, { account_id: 'fund', date: '2026-03-02' }];
  assert.equal(portfolioHistoryDays(ids, [], valuations, end), 0);
  valuations.push({ account_id: 'fund', date: end });
  assert.equal(portfolioHistoryDays(ids, [], valuations, end), 1);
  const transfer = { type: 'transfer', fromAccountId: 'cash', toAccountId: 'fund', date: '2026-02-28' };
  assert.equal(portfolioHistoryDays(ids, [transfer], valuations, end), 2);
});
