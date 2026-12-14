import assert from 'node:assert/strict';
import test from 'node:test';

import { parseAccountingDate } from '../src/domain/ledger/accounting-date.ts';
import { parsePhrase } from '../src/features/quick-add/phrase.ts';

// Wednesday 18 November 2026.
const today = parseAccountingDate('2026-11-18');
const accounts = [
  { id: 'cc', name: 'Conto Corrente', currency: 'EUR' },
  { id: 'card', name: 'Carta Credito', currency: 'EUR' },
  { id: 'cash', name: 'Contanti', currency: 'EUR' },
  { id: 'usd', name: 'Revolut USD', currency: 'USD' },
  { id: 'old', name: 'Vecchio conto', currency: 'EUR', archived: true },
];
const expense = ['Spesa alimentare', 'Ristoranti', 'Bar e caffè', 'Trasporti', 'Auto', 'Casa', 'Bollette', 'Salute', 'Svago', 'Abbigliamento',
  'Viaggi', 'Regali', 'Abbonamenti'];
const income = ['Stipendio', 'Rimborsi', 'Interessi', 'Freelance'];
const categories = [...expense.map(name => ({ id: name, name, type: 'expense' })), ...income.map(name => ({ id: name, name, type: 'income' }))];
const people = [{ id: 'marco', name: 'Marco' }, { id: 'anna', name: 'Anna Bianchi' }];
const rules = [{ key: 'panificio rossi', categoryId: 'Spesa alimentare' }, { key: 'tabacchi', categoryId: 'Svago' }];

const context = language => ({ language, today, accounts, categories, people, rules });

// [phrase, language, expected]. Fields not listed must be empty (no account, no date…), the type defaults to expense.
const cases = [
  ['constructor 18,40', 'it', { amount: 1840, note: 'constructor' }],
  ['18,40 esselunga ieri carta', 'it', { amount: 1840, category: 'Spesa alimentare', date: '2026-11-17', account: 'card', note: 'esselunga' }],
  ['12 bar', 'it', { amount: 1200, category: 'Bar e caffè' }],
  ['caffè 1,20', 'it', { amount: 120, category: 'Bar e caffè' }],
  ['pizza 25 con Marco diviso con Marco', 'it', { amount: 2500, category: 'Ristoranti', note: 'pizza con Marco', split: 'marco' }],
  ['cena 60 diviso con Marco', 'it', { amount: 6000, category: 'Ristoranti', note: 'cena', split: 'marco' }],
  ['cena 48 a metà con Anna', 'it', { amount: 4800, category: 'Ristoranti', note: 'cena', split: 'anna' }],
  ['benzina 50 oggi', 'it', { amount: 5000, category: 'Auto', note: 'benzina', date: '2026-11-18' }],
  ['treno 12,50 lunedì', 'it', { amount: 1250, category: 'Trasporti', note: 'treno', date: '2026-11-16' }],
  ['stipendio 2300', 'it', { amount: 230000, type: 'income', category: 'Stipendio' }],
  ['entrata 150 freelance conto corrente', 'it', { amount: 15000, type: 'income', category: 'Freelance', account: 'cc' }],
  ['rimborso 35,50 da Luca', 'it', { amount: 3550, type: 'income', category: 'Rimborsi', note: 'da Luca' }],
  ['farmacia 8,90', 'it', { amount: 890, category: 'Salute', note: 'farmacia' }],
  ['affitto 750 conto corrente 1/11', 'it', { amount: 75000, category: 'Casa', note: 'affitto', account: 'cc', date: '2026-11-01' }],
  ['luce 64,30 12 novembre', 'it', { amount: 6430, category: 'Bollette', note: 'luce', date: '2026-11-12' }],
  ['regalo mamma 40 #natale', 'it', { amount: 4000, category: 'Regali', note: 'regalo mamma', tags: ['natale'] }],
  ['spotify 10,99', 'it', { amount: 1099, category: 'Abbonamenti', note: 'spotify' }],
  ['cinema 9 sabato contanti', 'it', { amount: 900, category: 'Svago', note: 'cinema', date: '2026-11-14', account: 'cash' }],
  ['scarpe 79,90 carta', 'it', { amount: 7990, category: 'Abbigliamento', note: 'scarpe', account: 'card' }],
  ['volo 120 #vacanza #estate', 'it', { amount: 12000, category: 'Viaggi', note: 'volo', tags: ['vacanza', 'estate'] }],
  ['€ 3,50 colazione', 'it', { amount: 350, category: 'Bar e caffè', note: 'colazione' }],
  ['3,50€ cornetto e cappuccino', 'it', { amount: 350, category: 'Bar e caffè', note: 'cornetto e cappuccino' }],
  ['€7 panino', 'it', { amount: 700, note: 'panino' }],
  ['20 euro taxi', 'it', { amount: 2000, category: 'Trasporti', note: 'taxi' }],
  ['30 dollari libri', 'it', { amount: 3000, currency: 'USD', account: 'usd', note: 'libri' }],
  ['USD 45 hotel', 'it', { amount: 4500, currency: 'USD', account: 'usd', category: 'Viaggi', note: 'hotel' }],
  ['panificio rossi 4,20', 'it', { amount: 420, category: 'Spesa alimentare', note: 'panificio rossi' }],
  ['tabacchi 5', 'it', { amount: 500, category: 'Svago', note: 'tabacchi' }],
  ['1.250 affitto', 'it', { amount: 125000, category: 'Casa', note: 'affitto' }],
  ['coop 32,15 l\'altro ieri', 'it', { amount: 3215, category: 'Spesa alimentare', note: 'coop', date: '2026-11-16' }],
  ['coop 32,15 altro ieri', 'it', { amount: 3215, category: 'Spesa alimentare', note: 'coop', date: '2026-11-16' }],
  ['palestra 39 venerdì', 'it', { amount: 3900, note: 'palestra', date: '2026-11-13' }],
  ['parcheggio 2 auto', 'it', { amount: 200, category: 'Auto', note: 'parcheggio' }],
  ['casa 15 detersivi', 'it', { amount: 1500, category: 'Casa', note: 'detersivi' }],
  ['dentista 90 28/10', 'it', { amount: 9000, category: 'Salute', note: 'dentista', date: '2026-10-28' }],
  ['bolletta gas 45 contanti', 'it', { amount: 4500, category: 'Bollette', note: 'bolletta gas', account: 'cash' }],
  ['interessi 18,40 conto corrente', 'it', { amount: 1840, type: 'income', category: 'Interessi', account: 'cc' }],
  ['ho speso 22 al ristorante', 'it', { amount: 2200, category: 'Ristoranti', note: 'ristorante' }],
  ['sushi 34 con Anna diviso con Anna', 'it', { amount: 3400, category: 'Ristoranti', note: 'sushi con Anna', split: 'anna' }],
  ['pranzo 14 diviso con Giulia', 'it', { amount: 1400, category: 'Ristoranti', note: 'pranzo', split: 'Giulia' }],
  ['ikea 230,40 15 ottobre', 'it', { amount: 23040, category: 'Casa', note: 'ikea', date: '2026-10-15' }],
  ['aperitivo 16 ieri #amici', 'it', { amount: 1600, category: 'Bar e caffè', note: 'aperitivo', date: '2026-11-17', tags: ['amici'] }],
  ['20 dicembre regali 50', 'it', { amount: 5000, category: 'Regali', date: '2025-12-20' }],
  ['metro 2,20 oggi contanti', 'it', { amount: 220, category: 'Trasporti', note: 'metro', date: '2026-11-18', account: 'cash' }],
  ['netflix 12,99 carta credito', 'it', { amount: 1299, category: 'Abbonamenti', note: 'netflix', account: 'card' }],
  ['vestiti zara 59', 'it', { amount: 5900, category: 'Abbigliamento', note: 'vestiti zara' }],
  ['18.40 groceries yesterday card', 'en', { amount: 1840, category: 'Spesa alimentare', note: 'groceries', date: '2026-11-17', account: 'card' }],
  ['coffee 2.50', 'en', { amount: 250, category: 'Bar e caffè', note: 'coffee' }],
  ['dinner 60 split with Marco', 'en', { amount: 6000, category: 'Ristoranti', note: 'dinner', split: 'marco' }],
  ['salary 2300', 'en', { amount: 230000, type: 'income', category: 'Stipendio' }],
  ['taxi 18 today cash', 'en', { amount: 1800, category: 'Trasporti', note: 'taxi', date: '2026-11-18', account: 'cash' }],
  ['fuel 45.80 monday', 'en', { amount: 4580, category: 'Auto', note: 'fuel', date: '2026-11-16' }],
  ['$30 books', 'en', { amount: 3000, currency: 'USD', account: 'usd', note: 'books' }],
  ['pharmacy 12', 'en', { amount: 1200, category: 'Salute', note: 'pharmacy' }],
  ['rent 750 on november 1', 'en', { amount: 75000, category: 'Casa', note: 'rent', date: '2026-11-01' }],
  ['gift for Anna 35 #birthday', 'en', { amount: 3500, category: 'Regali', note: 'gift for Anna', tags: ['birthday'] }],
  ['refund 20', 'en', { amount: 2000, type: 'income', category: 'Rimborsi' }],
  ['income 500 freelance', 'en', { amount: 50000, type: 'income', category: 'Freelance' }],
  ['lunch 14.50 the day before yesterday', 'en', { amount: 1450, category: 'Ristoranti', note: 'lunch', date: '2026-11-16' }],
  ['movie 11 saturday', 'en', { amount: 1100, category: 'Svago', note: 'movie', date: '2026-11-14' }],
  ['1,250.50 flight', 'en', { amount: 125050, category: 'Viaggi', note: 'flight' }],
  ['bus 1.80 12/11', 'en', { amount: 180, category: 'Trasporti', note: 'bus', date: '2026-11-12' }],
  ['amazon 23,99 carta', 'it', { amount: 2399, note: 'amazon', account: 'card' }],
  ['spesa 45', 'it', { amount: 4500, category: 'Spesa alimentare' }],
  ['bar 1,10 giovedì scorso', 'it', { amount: 110, category: 'Bar e caffè', date: '2026-11-12' }],
];

function check([phrase, language, expected]) {
  const result = parsePhrase(phrase, context(language));
  const actual = {
    // No type means the card keeps its tab (Spesa by default).
    amount: result.amountMinor, currency: result.currency, type: result.type ?? 'expense', category: result.categoryId, account: result.accountId,
    date: result.date, note: result.note, tags: result.tags, split: result.splitWith?.personId ?? result.splitWith?.name,
  };
  const want = { amount: expected.amount, currency: expected.currency ?? 'EUR', type: expected.type ?? 'expense', category: expected.category,
    account: expected.account, date: expected.date, note: expected.note ?? '', tags: expected.tags ?? [], split: expected.split };
  const wrong = Object.keys(want).filter(key => JSON.stringify(actual[key]) !== JSON.stringify(want[key]));
  return { phrase, wrong, actual, want };
}

test('at least 60 synthetic sentences, 9 out of 10 filled right and never a wrong amount', () => {
  assert.ok(cases.length >= 60);
  const results = cases.map(check);
  const failures = results.filter(item => item.wrong.length);
  for (const item of failures) console.log('×', item.phrase, item.wrong.map(key => `${key}: ${JSON.stringify(item.actual[key])} ≠ ${JSON.stringify(item.want[key])}`).join('; '));
  assert.deepEqual(results.filter(item => item.wrong.includes('amount')).map(item => item.phrase), []);
  assert.ok(failures.length <= cases.length / 10, `${failures.length} of ${cases.length} not right`);
});

test('a sentence never invents: no amount, no date, an archived account is not used', () => {
  const result = parsePhrase('vecchio qualcosa', context('it'));
  assert.equal(result.amountMinor, undefined);
  assert.equal(result.accountId, undefined);
  assert.equal(result.date, undefined);
  assert.equal(result.note, 'vecchio qualcosa');
  assert.equal(parsePhrase('', context('it')).type, undefined);
  // A future day of this year means last year.
  assert.equal(parsePhrase('20/12 bar 2', context('it')).date, '2025-12-20');
  assert.equal(parsePhrase('31/02 bar 2', context('it')).date, undefined);
  // Recognised parts are listed in the order written.
  assert.deepEqual(parsePhrase('18,40 esselunga ieri carta', context('it')).parts.map(part => part.kind), ['amount', 'category', 'date', 'account']);
});

test('the tricky cases: ambiguous numbers give no amount, short months, last weekday, full names, rules as saved', () => {
  const parse = (phrase, extra = {}) => parsePhrase(phrase, { ...context('it'), ...extra });
  for (const phrase of ['3 birre 12', 'pizza per 4 25']) {
    const result = parse(phrase);
    assert.equal(result.amountMinor, undefined, phrase);
    assert.match(result.note, /\d/);
  }
  assert.equal(parse('2 caffè 3,20').amountMinor, 320);
  assert.deepEqual([parse('ristorante 3 mar').amountMinor, parse('ristorante 3 mar').date], [300, undefined]);
  assert.deepEqual([parsePhrase('bar 3 may', context('en')).amountMinor, parsePhrase('bar 3 may', context('en')).date], [300, undefined]);
  assert.deepEqual([parse('bar 3 novembre').amountMinor, parse('bar 3 novembre').date], [undefined, '2026-11-03']);
  assert.deepEqual([parse('bar 3 dic 31').amountMinor, parse('bar 3 dic 31').date], [3100, '2025-12-03']);
  // Wednesday: "mercoledì" is today, "mercoledì scorso" a week ago.
  assert.equal(parse('bar 2 mercoledì').date, '2026-11-18');
  assert.equal(parse('bar 2 mercoledì scorso').date, '2026-11-11');
  assert.equal(parse('cena 30 diviso con Anna Bianchi').note, 'cena');
  const refund = parse('rimborso 20 diviso con Marco');
  assert.deepEqual([refund.type, refund.splitWith, refund.note], ['income', undefined, 'diviso con Marco']);
  // Rules are looked up as they were saved: merchantKey of the words, little words inside included.
  const taught = [{ key: 'l edicola', categoryId: 'Svago' }, { key: 'regalo per mamma', categoryId: 'Regali' }];
  assert.equal(parse("l'edicola 2", { rules: taught }).categoryId, 'Svago');
  assert.equal(parse('regalo per mamma 30', { rules: taught }).categoryId, 'Regali');
  // The card's account reads the amount: 3 in a yen account is 3 yen, not 3 euro.
  const yen = parse('bar 3', { accounts: [...accounts, { id: 'jpy', name: 'Yen', currency: 'JPY' }], defaultAccountId: 'jpy' });
  assert.deepEqual([yen.amountMinor, yen.currency, yen.accountId], [3, 'JPY', undefined]);
  // A word of an account name does not steal a category word: "casa" stays the category.
  const home = parse('affitto casa 750', { accounts: [...accounts, { id: 'home', name: 'Conto casa', currency: 'EUR' }] });
  assert.deepEqual([home.categoryId, home.accountId], ['Casa', undefined]);
});
