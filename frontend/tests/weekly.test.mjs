import assert from 'node:assert/strict';
import test from 'node:test';

import { parseAccountingDate } from '../src/domain/ledger/accounting-date.ts';
import { dayOffset } from '../src/domain/ledger/forecast.ts';
import { parseMoney } from '../src/domain/ledger/money.ts';
import { alertThresholds, currentAlerts, keysToKeep, newAlerts, nextSunday, sentKeys, weekStart, weeklySummary } from '../src/features/insights/weekly.ts';

const today = parseAccountingDate('2026-11-18'); // a Wednesday
const ago = days => dayOffset(today, -days);
const none = { people: [], shares: [], receipts: [] };
const accounts = [
  { id: 'card', name: 'Carta', currency: 'EUR', type: 'asset', archived: false },
  { id: 'usd', name: 'Dollari', currency: 'USD', type: 'asset', archived: false },
];
const opening = (id, amount, currency = 'EUR') => ({ id: `open-${id}`, type: 'opening', accountId: id, date: ago(200), amount: parseMoney(amount, currency) });
const expense = (id, date, amount, categoryId = 'food', accountId = 'card', currency = 'EUR') =>
  ({ id, type: 'expense', accountId, date, amount: parseMoney(amount, currency), categoryId });
const input = (movements, extra = {}) => ({
  accounts, movements: [opening('card', '5000'), opening('usd', '500', 'USD'), ...movements], reimbursements: none, budgets: [],
  recurrences: [], occurrenceExceptions: [], today, currency: 'EUR', ...extra,
});
const ofType = (alerts, type) => alerts.filter(alert => alert.type === type);

test('weeks start on Monday and the summary is on Sunday', () => {
  assert.equal(weekStart(today), '2026-11-16');
  assert.equal(weekStart(parseAccountingDate('2026-11-16')), '2026-11-16');
  assert.equal(weekStart(parseAccountingDate('2026-11-22')), '2026-11-16');
  assert.equal(nextSunday(today), '2026-11-22');
  assert.equal(nextSunday(parseAccountingDate('2026-11-22')), '2026-11-22');
});

test('budget alerts at 80 % and 100 %, only the highest, per currency, di tasca tua', () => {
  const budget = (id, category, limit, currency = 'EUR') => ({ id, month: '2026-11', currency, category_id: category, limit_minor: limit, ends_month: null });
  const budgets = [budget('food', 'food', 10000), budget('home', 'home', 10000), budget('fun', 'fun', 10000), budget('usd', null, 1000, 'USD')];
  const movements = [expense('a', ago(1), '79.99'), expense('b', ago(1), '80', 'home'), expense('c', ago(2), '100', 'fun'),
    expense('d', ago(2), '10', 'x', 'usd', 'USD')];
  const alerts = ofType(currentAlerts(input(movements, { budgets })), 'budget');
  assert.deepEqual(alerts.map(alert => [alert.budgetId, alert.level]).sort(), [['fun', 100], ['home', 80], ['usd', 100]]);
  // Half of the 100 € is owed back: 50 € di tasca tua, below 80 %.
  const reimbursements = { people: [{ id: 'p', name: 'Persona prova', preferred_treatment: 'shared' }],
    shares: [{ id: 's', expense_id: 'c', person_id: 'p', minor_units: 5000, treatment: 'shared' }], receipts: [] };
  assert.deepEqual(ofType(currentAlerts(input(movements, { budgets, reimbursements })), 'budget').map(alert => alert.budgetId).sort(), ['home', 'usd']);
});

test('an expense is unusual above three times the median of its category, with enough history', () => {
  const history = [expense('h1', ago(20), '10'), expense('h2', ago(40), '12'), expense('h3', ago(60), '8')];
  const [alert] = ofType(currentAlerts(input([...history, expense('n', ago(1), '30.01')])), 'unusual');
  assert.deepEqual([alert.movementId, alert.typical, alert.amount], ['n', 1000n, 3001n]);
  assert.equal(ofType(currentAlerts(input([...history, expense('n', ago(1), '30')])), 'unusual').length, 0);
  // Two samples only: no judgement. Older than a week: not news. Another currency: another history.
  assert.equal(ofType(currentAlerts(input([history[0], history[1], expense('n', ago(1), '90')])), 'unusual').length, 0);
  assert.equal(ofType(currentAlerts(input([...history, expense('n', ago(7), '90')])), 'unusual').length, 0);
  assert.equal(ofType(currentAlerts(input([...history, expense('n', ago(1), '90', 'food', 'usd', 'USD')])), 'unusual').length, 0);
});

test('a balance going below zero within 7 days, from movements already dated and from the calendar', () => {
  const rent = (startsOn, amount) => ({ id: 'rent', account_id: 'card', name: 'Affitto', kind: 'expense', frequency: 'once', starts_on: startsOn,
    amount_minor: amount, estimated: 0, subscription_months: null, ends_before: null, recurrence_ends_before: null, cadence: null });
  const [alert] = ofType(currentAlerts(input([], { recurrences: [rent(dayOffset(today, 6), 500001)] })), 'low_balance');
  assert.deepEqual([alert.accountId, alert.min, alert.date], ['card', -1n, dayOffset(today, 6)]);
  assert.equal(ofType(currentAlerts(input([], { recurrences: [rent(dayOffset(today, 7), 500001)] })), 'low_balance').length, 0);
  assert.equal(ofType(currentAlerts(input([], { recurrences: [rent(dayOffset(today, 6), 500000)] })), 'low_balance').length, 0);
  const future = expense('later', dayOffset(today, 3), '5000.01');
  assert.equal(ofType(currentAlerts(input([future])), 'low_balance')[0].date, dayOffset(today, 3));
  // Already below zero today: nothing new to announce.
  assert.equal(ofType(currentAlerts(input([expense('big', ago(1), '6000')], { recurrences: [rent(dayOffset(today, 2), 100)] })), 'low_balance').length, 0);
});

test('a refund still awaited after more than 30 days, not before', () => {
  const people = [{ id: 'p', name: 'Persona prova', preferred_treatment: 'shared' }];
  const share = expenseId => ({ id: `s-${expenseId}`, expense_id: expenseId, person_id: 'p', minor_units: 2000, treatment: 'shared' });
  const movements = [expense('old', ago(31), '40'), expense('new', ago(30), '40'), expense('paid', ago(40), '40'),
    { id: 'in', type: 'income', accountId: 'card', date: ago(35), amount: parseMoney('20', 'EUR') }];
  const reimbursements = { people, shares: [share('old'), share('new'), share('paid')], receipts: [{ payment_id: 'in', share_id: 's-paid', minor_units: 2000 }] };
  assert.deepEqual(ofType(currentAlerts(input(movements, { reimbursements })), 'refund_waiting').map(alert => [alert.expenseId, alert.remaining]), [['old', 2000n]]);
});

test('the week against the usual one, the category that grew, and no duplicate alerts', () => {
  const history = [];
  for (let week = 1; week <= alertThresholds.averageWeeks; week++) {
    history.push(expense(`f${week}`, ago(7 * week), '40'), expense(`b${week}`, ago(7 * week + 1), '5', 'bar'));
  }
  const summary = weeklySummary(input([...history, expense('w1', ago(0), '40'), expense('w2', ago(6), '30', 'bar')]));
  assert.equal(summary.spent, 7000n);
  assert.equal(summary.average, 4500n);
  assert.deepEqual(summary.grown, { categoryId: 'bar', current: 3000n, usual: 500n });
  // Small changes are noise.
  assert.equal(weeklySummary(input([...history, expense('w1', ago(0), '40'), expense('w2', ago(6), '5.50', 'bar')])).grown, undefined);
  const alerts = currentAlerts(input([...history, expense('n', ago(1), '500')]));
  assert.equal(new Set(alerts.map(alert => alert.key)).size, alerts.length);
  const sent = new Set(alerts.map(alert => alert.key));
  assert.deepEqual(newAlerts(alerts, sent, () => true), []);
  assert.deepEqual(newAlerts(alerts, new Set(), type => type !== 'unusual').filter(alert => alert.type === 'unusual'), []);
});

test('alert settings of this device: all types on, notifications off, sent keys kept short and unique', async () => {
  const { createAlertSettingsStore, maxSentKeys, parseAlertSettings } = await import('../src/features/alerts/settings-core.ts');
  const defaults = parseAlertSettings(null);
  assert.equal(defaults.notify, false);
  assert.ok(Object.values(defaults.types).every(Boolean));
  assert.deepEqual(parseAlertSettings('{rotto'), defaults);
  assert.equal(parseAlertSettings(JSON.stringify({ types: { unusual: false, nonsense: true }, dismissedWeek: 'ieri' })).types.unusual, false);
  let stored = null;
  const store = createAlertSettingsStore({ read: () => stored, write: value => { stored = value; } });
  store.markAlertsSent(['a', 'b']);
  store.markAlertsSent(['a']);
  assert.deepEqual(store.getAlertSettings().sent, ['b', 'a']);
  store.markAlertsSent(Array.from({ length: maxSentKeys + 5 }, (_, index) => `k${index}`));
  assert.equal(store.getAlertSettings().sent.length, maxSentKeys);
  store.dismissWeek('2026-11-16');
  assert.equal(parseAlertSettings(stored).dismissedWeek, '2026-11-16');
});

test('the same episode never notifies twice, a new one does; 100 % closes the 80 % of the month', () => {
  const rent = (id, startsOn, amount) => ({ id, account_id: 'card', name: 'Affitto', kind: 'expense', frequency: 'once', starts_on: startsOn,
    amount_minor: amount, estimated: 0, subscription_months: null, ends_before: null, recurrence_ends_before: null, cadence: null });
  const first = currentAlerts(input([], { recurrences: [rent('a', dayOffset(today, 5), 500001)] })).filter(alert => alert.type === 'low_balance');
  // A later, deeper payment entering the window is still the same episode: same key.
  const later = currentAlerts(input([], { recurrences: [rent('a', dayOffset(today, 5), 500001), rent('b', dayOffset(today, 6), 1000)] }))
    .filter(alert => alert.type === 'low_balance');
  assert.equal(first[0].key, later[0].key);
  let sent = sentKeys(first);
  assert.deepEqual(newAlerts(later, new Set(sent), () => true), []);
  // The balance recovers: the key is forgotten, so the next time it goes below zero it notifies again.
  sent = keysToKeep(sent, [], today);
  assert.deepEqual(sent, []);
  // A 100 % budget also remembers its 80 %, and this month's budget keys stay even when no longer true.
  const budget = { type: 'budget', key: 'budget:b:2026-11:100', budgetId: 'b', categoryId: null, currency: 'EUR', spent: 1n, limit: 1n, level: 100 };
  assert.deepEqual(sentKeys([budget]), ['budget:b:2026-11:100', 'budget:b:2026-11:80']);
  assert.deepEqual(keysToKeep(['budget:b:2026-11:80', 'budget:b:2026-10:80', 'unusual:x:'], [], today), ['budget:b:2026-11:80']);
  // The most urgent first.
  const order = newAlerts([{ ...budget, level: 80, key: 'k80' }, { type: 'refund_waiting', key: 'r' }, first[0], budget], new Set(), () => true);
  assert.deepEqual(order.map(alert => alert.key), [first[0].key, budget.key, 'k80', 'r']);
});

test('the usual week counts only the weeks with data, and unusual uses your share', () => {
  const twoWeeks = [expense('a', ago(7), '40'), expense('b', ago(14), '40')];
  const summary = weeklySummary(input([...twoWeeks, expense('w', ago(1), '40')]));
  assert.equal(summary.average, 4000n);
  assert.equal(weeklySummary(input([expense('w', ago(1), '40')])).average, 0n);
  // A 120 € dinner of which 90 € are owed back is 30 € for you: not unusual against 10 € dinners.
  const history = [expense('h1', ago(20), '10'), expense('h2', ago(40), '12'), expense('h3', ago(60), '8')];
  const reimbursements = { people: [{ id: 'p', name: 'Persona prova', preferred_treatment: 'shared' }],
    shares: [{ id: 's', expense_id: 'n', person_id: 'p', minor_units: 9000, treatment: 'shared' }], receipts: [] };
  assert.equal(ofType(currentAlerts(input([...history, expense('n', ago(1), '120')], { reimbursements })), 'unusual').length, 0);
  assert.equal(ofType(currentAlerts(input([...history, expense('n', ago(1), '120')])), 'unusual').length, 1);
});

test('alert notifications redact amounts and sensitive names while the lock is on', async () => {
  const { alertText } = await import('../src/features/alerts/text.ts');
  const ctx = amounts => ({
    t: (message, ...values) => values.length ? message.replace(/\{(\d+)\}/g, (_, i) => String(values[Number(i)])) : message,
    language: 'it',
    amounts,
    categoryName: () => 'Affitto Segreto',
    accountName: () => 'Conto Personale',
    personName: () => 'Persona Prova',
  });
  const cases = [
    { type: 'budget', key: 'b1', budgetId: 'b', categoryId: 'c', currency: 'EUR', spent: 9000n, limit: 10000n, level: 80 },
    { type: 'budget', key: 'b2', budgetId: 'b', categoryId: 'c', currency: 'EUR', spent: 11000n, limit: 10000n, level: 100 },
    { type: 'unusual', key: 'u1', movementId: 'm', categoryId: 'c', currency: 'EUR', amount: 15000n, typical: 3000n, date: today },
    { type: 'low_balance', key: 'l1', accountId: 'a', currency: 'EUR', min: -500n, date: today },
    { type: 'refund_waiting', key: 'r1', expenseId: 'e', personId: 'p', currency: 'EUR', remaining: 4000n, since: ago(40) },
  ];
  for (const alert of cases) {
    const hidden = alertText(alert, ctx(false));
    const shown = alertText(alert, ctx(true));
    assert.equal(hidden.title.includes('Affitto Segreto'), false);
    assert.equal(hidden.title.includes('Conto Personale'), false);
    assert.equal(hidden.title.includes('Persona Prova'), false);
    assert.equal(hidden.body.includes('€'), false);
    assert.equal(shown.body.includes('€'), true);
    assert.ok(shown.title.includes('Affitto Segreto') || shown.title.includes('Conto Personale') || shown.title.includes('Persona Prova'));
  }
});
