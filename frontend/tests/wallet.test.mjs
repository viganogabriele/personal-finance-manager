import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

import { parsePreference } from '../src/domain/ledger/preferences.ts';
import { cardKey, isDuplicatePayment, parseReportedAmount, parseWalletCards } from '../src/domain/ledger/wallet.ts';
import { LedgerArchive } from '../src/features/local-ledger/archive.ts';
import { receiveWalletDrafts } from '../src/features/local-ledger/wallet-intake.ts';

test('amounts as Shortcuts writes them', () => {
  const read = (text, currency = '') => {
    const money = parseReportedAmount(text, currency);
    return money && [money.minorUnits, money.currency];
  };
  assert.deepEqual(read('€18,40'), [1840, 'EUR']);
  assert.deepEqual(read('18,40 €'), [1840, 'EUR']);
  assert.deepEqual(read('EUR 18.40'), [1840, 'EUR']);
  assert.deepEqual(read('$1,234.56'), [123456, 'USD']);
  assert.deepEqual(read('1.234,56', 'EUR'), [123456, 'EUR']);
  assert.deepEqual(read('18.4', 'eur'), [1840, 'EUR']);
  assert.deepEqual(read('¥1200'), [1200, 'JPY']);
  // A refund and a currency that disagrees with the one given stay for review.
  assert.equal(read('-€5,00'), null);
  assert.equal(read('£12.50', 'EUR'), null);
  assert.deepEqual(read('€12,50', 'eur'), [1250, 'EUR']);
  assert.equal(read('18,40'), null);
  assert.equal(read('gratis', 'EUR'), null);
  assert.equal(read('0,00 €'), null);
});

test('the same payment delivered twice within two minutes is one; equal purchases minutes apart are two', () => {
  const at = minutes => new Date(Date.parse('2026-11-18T08:30:00Z') - minutes * 60_000).toISOString();
  const details = { date: '2026-11-18', amount: { currency: 'EUR', minorUnits: 150 }, accountId: null, merchant: 'Bar Centrale', cardAlias: 'Carta Oro',
    category: '', note: '', reportedAt: at(0) };
  const draft = (minutesAgo, change = {}) => ({ source: 'wallet', original: { ...details, reportedAt: at(minutesAgo), ...change } });
  assert.equal(isDuplicatePayment(details, [draft(1)]), true);
  assert.equal(isDuplicatePayment(details, [draft(2)]), true);
  assert.equal(isDuplicatePayment({ ...details, merchant: 'bar  centrale' }, [draft(1)]), true);
  assert.equal(isDuplicatePayment(details, [draft(3)]), false);
  assert.equal(isDuplicatePayment(details, [draft(1, { amount: { currency: 'EUR', minorUnits: 160 } })]), false);
  assert.equal(isDuplicatePayment(details, [draft(1, { cardAlias: 'Bancomat' })]), false);
  assert.equal(isDuplicatePayment(details, [{ ...draft(1), source: 'manual' }]), false);
  // Without the payment's own time nothing is merged.
  assert.equal(isDuplicatePayment({ ...details, reportedAt: undefined }, [draft(0)]), false);
  assert.equal(isDuplicatePayment(details, [draft(0, { reportedAt: undefined })]), false);
});

test('linked cards are a preference; only valid links are kept', () => {
  assert.equal(cardKey('Carta Oro ••1234'), 'carta oro 1234');
  const value = JSON.stringify({ 'carta oro 1234': 'card' });
  assert.equal(parsePreference('wallet_cards', value), value);
  assert.throws(() => parsePreference('wallet_cards', JSON.stringify({ 'Carta Oro': 'card' })));
  assert.throws(() => parsePreference('wallet_cards', '[1]'));
  assert.throws(() => parsePreference('wallet_cards', '{rotto'));
  assert.deepEqual(parseWalletCards('{rotto'), {});
});

test('a Wallet payment arrives once in "Da rivedere" with the card\'s account', async () => {
  const db = new DatabaseSync(':memory:');
  const archive = new LedgerArchive({
    async execAsync(sql) { db.exec(sql); },
    async getAllAsync(sql, ...params) { return db.prepare(sql).all(...params); },
    async runAsync(sql, ...params) { return db.prepare(sql).run(...params); },
  }, randomUUID);
  try {
    await archive.initialize();
    await archive.saveAccount({ id: 'card', name: 'Carta', currency: 'EUR', type: 'asset' });
    await archive.saveAccount({ id: 'usd', name: 'Dollari', currency: 'USD', type: 'asset' });
    await archive.savePreference('wallet_cards', JSON.stringify({ [cardKey('Carta Oro')]: 'card', [cardKey('Visa viaggi')]: 'usd' }));
    const invocation = (id, params) => ({ id, name: 'quadra.wallet-draft', params });
    const payment = { merchant: 'Esselunga', amount: '€18,40', currency: '', date: '2026-11-18', cardAlias: 'Carta Oro', receivedAt: '2026-11-18T08:30:00Z' };
    const acknowledged = [];
    // Delivered together when the app opens: the same payment twice, the same purchase again an hour later, another card.
    const result = await receiveWalletDrafts([invocation('a', payment), invocation('b', { ...payment, receivedAt: '2026-11-18T08:30:40Z' }),
      invocation('later', { ...payment, receivedAt: '2026-11-18T09:30:00Z' }), invocation('c', { ...payment, cardAlias: 'Visa viaggi' })],
      draft => archive.captureDraft(draft), async id => { acknowledged.push(id); });
    assert.deepEqual(result, { received: 4, pending: 0 });
    assert.deepEqual(acknowledged, ['a', 'b', 'later', 'c']);
    const drafts = await archive.listDrafts();
    // The second delivery is the same payment; an hour later it is a new purchase; another card in another currency gets no account.
    assert.equal(drafts.length, 3);
    const first = drafts.find(draft => draft.externalId === 'invocation:a');
    // The category is left to the review screen, which proposes it from the shop's rule.
    assert.deepEqual([first.details.amount, first.details.accountId, first.details.category], [{ currency: 'EUR', minorUnits: 1840 }, 'card', '']);
    assert.ok(drafts.some(draft => draft.externalId === 'invocation:later'));
    // A duplicate of a discarded payment does not come back.
    await archive.discardDraft(first.id);
    await receiveWalletDrafts([invocation('again', { ...payment, receivedAt: '2026-11-18T08:31:00Z' })], draft => archive.captureDraft(draft), async () => {});
    assert.equal((await archive.listDrafts()).length, 3);
    const other = drafts.find(draft => draft.details.cardAlias === 'Visa viaggi');
    assert.equal(other.details.accountId, null);
  } finally {
    db.close();
  }
});
