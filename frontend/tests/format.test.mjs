import assert from 'node:assert/strict';
import test from 'node:test';

import { amountParts, dayLabel, formatAmount, formatCompact, monthLabel, normalizeAmountInput, shortDate } from '../src/ui/format.ts';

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
