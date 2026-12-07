import assert from 'node:assert/strict';
import test from 'node:test';

import {
  evaluateAmountExpression, minorUnitsToDecimal, normalizeTypedExpression, pressCalculatorKey,
} from '../src/features/quick-add/calculator.ts';
import { joinNoteAndTags, normalizeTag, splitNoteAndTags } from '../src/features/quick-add/note-tags.ts';

const evaluate = (text, language = 'it', currency = 'EUR') => evaluateAmountExpression(text, language, currency);

test('the calculator reads amounts with the language separators and keeps integer minor units', () => {
  assert.equal(evaluate('18,40'), 1840);
  assert.equal(evaluate('18.40', 'en'), 1840);
  assert.equal(evaluate('12,50+7,90'), 2040);
  assert.equal(evaluate('20−5,5'), 1450);
  assert.equal(evaluate('12,50×3'), 3750);
  assert.equal(evaluate('10÷4'), 250);
  assert.equal(evaluate('10÷3'), 333);
  assert.equal(evaluate('2+3×4'), 1400);
  assert.equal(evaluate('0,1+0,2'), 30);
  assert.equal(evaluate('1000', 'it', 'JPY'), 1000);
  assert.equal(evaluate('1,234×2', 'it', 'KWD'), 2468);
});

test('a dangling operator is ignored and invalid input has no value', () => {
  assert.equal(evaluate('5+'), 500);
  assert.equal(evaluate('5,'), 500);
  assert.equal(evaluate(''), undefined);
  assert.equal(evaluate('+5'), undefined);
  assert.equal(evaluate('5÷0'), undefined);
  assert.equal(evaluate('1,234', 'it', 'EUR'), undefined);
  assert.ok(evaluate('3−5') < 0);
});

test('keypad keys build the expression one operand at a time', () => {
  const type = (keys, decimals = 2) => keys.reduce((text, key) => pressCalculatorKey(text, key, ',', decimals), '');
  assert.equal(type(['1', '8', 'sep', '4', '0']), '18,40');
  assert.equal(type(['1', 'sep', '2', '3', '4']), '1,23');
  assert.equal(type(['sep', '5']), '0,5');
  assert.equal(type(['0', '0', '7']), '7');
  assert.equal(type(['+', '5']), '5');
  assert.equal(type(['5', '+', '×', '3']), '5×3');
  assert.equal(type(['5', '+', 'sep', '5', 'sep']), '5+0,5');
  assert.equal(type(['1', '2', 'back', 'back', 'back']), '');
  assert.equal(type(['1', 'sep', '5'], 0), '15');
  assert.equal(pressCalculatorKey('1234', '+', ',', 2, 4), '1234');
  assert.equal(pressCalculatorKey('1234', 'sep', ',', 2, 4), '1234');
});

test('what a keyboard types is mapped to calculator operators', () => {
  assert.equal(normalizeTypedExpression('12,5*3'), '12,5×3');
  assert.equal(evaluate(normalizeTypedExpression('10 + 5 * 2')), 2000);
  for (const invalid of ['-5', '4//2', '4//', '(10+5)*2', '12e3', '1a2', '1 2', '1+'.repeat(12) + '1']) {
    assert.equal(evaluate(normalizeTypedExpression(invalid)), undefined, invalid);
  }
});

test('minor units go back to the canonical decimal accepted by parseMoney', () => {
  assert.equal(minorUnitsToDecimal(1840, 'EUR'), '18.40');
  assert.equal(minorUnitsToDecimal(5, 'EUR'), '0.05');
  assert.equal(minorUnitsToDecimal(1000, 'JPY'), '1000');
  assert.equal(minorUnitsToDecimal(2468, 'KWD'), '2.468');
});

test('the single note field splits #words into tags and joins them back', () => {
  assert.deepEqual(splitNoteAndTags('Cena #famiglia con Luca #fuori'), { note: 'Cena con Luca', tag: 'famiglia fuori' });
  assert.deepEqual(splitNoteAndTags('  solo nota '), { note: 'solo nota', tag: '' });
  assert.deepEqual(splitNoteAndTags('#a #a'), { note: '', tag: 'a' });
  assert.deepEqual(splitNoteAndTags('C# non è un tag'), { note: 'C# non è un tag', tag: '' });
  assert.equal(joinNoteAndTags('Cena', 'famiglia fuori'), 'Cena #famiglia #fuori');
  assert.equal(joinNoteAndTags('', 'viaggio'), '#viaggio');
  assert.equal(joinNoteAndTags('Solo nota', ''), 'Solo nota');
  assert.equal(normalizeTag('tag, intero'), 'tag intero');
  assert.deepEqual(splitNoteAndTags(joinNoteAndTags('Ordine online', normalizeTag('casa, regalo'))), { note: 'Ordine online', tag: 'casa regalo' });
});

test('refund shares never exceed the expense and follow the saved default', async () => {
  const { defaultRefundEntry, refundSummary, resolveRefundShares } = await import('../src/features/quick-add/refund-split.ts');
  const entry = (personId, mode, amount = '') => ({ personId, mode, amount });
  assert.deepEqual(defaultRefundEntry('p', 'half'), entry('p', 'half'));
  assert.deepEqual(defaultRefundEntry('p', 'none'), entry('p', 'all'));
  assert.deepEqual(defaultRefundEntry('p', undefined), entry('p', 'all'));
  assert.deepEqual(resolveRefundShares(1840, [entry('a', 'all')], 'it', 'EUR'), [1840]);
  assert.deepEqual(resolveRefundShares(1841, [entry('a', 'half')], 'it', 'EUR'), [920]);
  assert.deepEqual(resolveRefundShares(1000, [entry('a', 'amount', '400,50')], 'it', 'EUR'), [1000]);
  assert.deepEqual(resolveRefundShares(10000, [entry('a', 'amount', '40,50'), entry('b', 'amount', '25')], 'it', 'EUR'), [4050, 2500]);
  assert.deepEqual(resolveRefundShares(10000, [entry('a', 'amount', '70'), entry('b', 'amount', '70')], 'it', 'EUR'), [7000, 3000]);
  assert.deepEqual(resolveRefundShares(10000, [entry('a', 'amount', '60'), entry('b', 'all')], 'it', 'EUR'), [6000, 4000]);
  assert.deepEqual(resolveRefundShares(10000, [entry('a', 'amount', '12.50')], 'en', 'EUR'), [1250]);
  assert.deepEqual(resolveRefundShares(10000, [entry('a', 'amount', 'abc')], 'it', 'EUR'), [0]);
  assert.deepEqual(refundSummary(10000, [4000, 1500]), { paid: 10000, returned: 5500, own: 4500 });
});

test('review: the calculator rounds once per term', async () => {
  const { evaluateAmountExpression } = await import('../src/features/quick-add/calculator.ts');
  assert.equal(evaluateAmountExpression('10÷3×3', 'it', 'EUR'), 1000);
  assert.equal(evaluateAmountExpression('100÷3×3', 'it', 'EUR'), 10000);
  assert.equal(evaluateAmountExpression('10÷3+1', 'it', 'EUR'), 433);
});
