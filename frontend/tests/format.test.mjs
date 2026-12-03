import assert from 'node:assert/strict';
import test from 'node:test';

import { parseMoney } from '../src/domain/ledger/money.ts';
import { amountParts, dayLabel, formatAmount, formatCompact, monthLabel, normalizeAmountInput, shortDate, shortDayLabel } from '../src/ui/format.ts';

const eur = minorUnits => ({ currency: 'EUR', minorUnits });

test('formats amounts the same way with or without a full Intl (Hermes on iPhone has no formatToParts)', () => {
  const cases = () => {
    assert.equal(formatAmount(eur(310277)), '3.102,77 €');
    assert.equal(formatAmount(eur(-8301)), '−83,01 €');
    assert.equal(formatAmount(eur(0), 'it', true), '0,00 €');
    assert.equal(formatAmount(eur(15000), 'it', true), '+150,00 €');
    assert.equal(formatAmount({ currency: 'JPY', minorUnits: 1700 }), '1.700 ¥');
    assert.equal(formatAmount({ currency: 'KWD', minorUnits: 1234 }), '1,234 KWD');
    assert.equal(formatAmount({ currency: 'USD', minorUnits: 8351 }), '83,51 $');
    assert.equal(formatAmount(eur(123456789), 'en'), '€1,234,567.89');
    assert.equal(formatAmount({ currency: 'CHF', minorUnits: 100 }, 'en'), 'CHF 1.00');
    assert.deepEqual(amountParts(eur(310277)), { sign: '', main: '3.102,', fraction: '77 €' });
    assert.equal(formatCompact(1500), '1,5 k');
    assert.equal(formatCompact(220000, 'en'), '220K');
    assert.equal(formatCompact(12), '12');
  };
  cases();
  const originalParts = Intl.NumberFormat.prototype.formatToParts;
  const originalDates = Intl.DateTimeFormat;
  Intl.NumberFormat.prototype.formatToParts = undefined;
  Intl.DateTimeFormat = undefined;
  try {
    cases();
    assert.equal(dayLabel('2026-12-01'), 'Martedì 1 dicembre');
    assert.equal(dayLabel('2026-12-01', 'en'), 'Tuesday, 1 December');
    assert.equal(monthLabel('2026-12'), 'Dicembre 2026');
    assert.equal(monthLabel('2026-03', 'en', false), 'March');
    assert.equal(shortDate('2026-11-30'), '30 nov');
    assert.equal(shortDayLabel('2026-12-03', 'it', '2026'), 'Gio 3 dic');
    assert.equal(shortDayLabel('2026-12-03', 'en', '2026'), 'Thu 3 Dec');
    assert.equal(shortDayLabel('2025-12-31', 'it', '2026'), 'Mer 31 dic 2025');
  } finally {
    Intl.NumberFormat.prototype.formatToParts = originalParts;
    Intl.DateTimeFormat = originalDates;
  }
});

test('reads typed amounts according to the language separators', () => {
  assert.equal(normalizeAmountInput('1.234,50'), '1234.50');
  assert.equal(normalizeAmountInput('25,'), '25');
  assert.equal(normalizeAmountInput('1,234.50', 'en'), '1234.50');
});

test('reads mixed keyboards without accepting ambiguous or out-of-precision amounts', () => {
  for (const language of ['it', 'en']) {
    for (const value of ['12.50', '12,50', '1.234,50', '1,234.50']) {
      const expected = value.length > 5 ? 123450 : 1250;
      assert.equal(parseMoney(normalizeAmountInput(value, language, 'EUR'), 'EUR').minorUnits, expected);
    }
    assert.throws(() => normalizeAmountInput('1,23.45', language, 'EUR'));
    assert.throws(() => normalizeAmountInput('125.5', language, 'JPY'));
    assert.throws(() => normalizeAmountInput('1 25', language, 'EUR'));
  }
  assert.equal(normalizeAmountInput('1.000', 'it', 'JPY'), '1000');
  assert.equal(normalizeAmountInput('1,234', 'it', 'KWD'), '1.234');
  assert.equal(normalizeAmountInput('1.234', 'en', 'KWD'), '1.234');
  assert.throws(() => normalizeAmountInput('1.234', 'it', 'KWD'), /Ambiguous/);
  assert.throws(() => normalizeAmountInput('1,234', 'en', 'KWD'), /Ambiguous/);
  assert.equal(formatAmount({ currency: 'EUR', minorUnits: 9007199254740993n }), '90.071.992.547.409,93 €');
});

test('review: compact amounts switch unit after rounding, and ",50" reads as 0.50', async () => {
  const { formatCompact, normalizeAmountInput } = await import('../src/ui/format.ts');
  assert.equal(formatCompact(999_950, 'it'), '1 Mln');
  assert.equal(formatCompact(999.96, 'it'), '1 k');
  assert.equal(formatCompact(-0.004, 'it'), '0');
  assert.equal(normalizeAmountInput(',5', 'it'), '0.5');
  assert.equal(normalizeAmountInput('.50', 'en'), '0.50');
});
