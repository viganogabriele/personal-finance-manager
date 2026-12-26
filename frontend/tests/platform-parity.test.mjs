import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { normalizeSharedText, parseDraftParams } from '../src/features/android-share/parse-share.ts';
import { claimSharedPhoto, clearSharedPhotos, registerSharedPhoto } from '../src/features/android-share/share-store.ts';

const require = createRequire(import.meta.url);
const frontend = fileURLToPath(new URL('..', import.meta.url));
const { shortcutsXml } = require(join(frontend, 'plugins/with-android-shortcuts.js'));
const { addShareIntentFilters } = require(join(frontend, 'plugins/with-android-system.js'));

function pngDimensions(relativePath) {
  const bytes = readFileSync(join(frontend, relativePath));
  assert.deepEqual([...bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], `${relativePath}: invalid PNG signature`);
  assert.equal(bytes.subarray(12, 16).toString('ascii'), 'IHDR', `${relativePath}: missing IHDR`);
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
}

test('Android shortcuts XML declares expense, income and receipt shortcuts with icons and targetPackage', () => {
  const pkg = 'io.github.viganogabriele.quadra';
  const xml = shortcutsXml(pkg);
  for (const id of ['new_expense', 'new_income', 'scan_receipt']) {
    assert.ok(xml.includes(`android:shortcutId="${id}"`), `missing shortcut ${id}`);
  }
  for (const icon of ['@drawable/ic_shortcut_expense', '@drawable/ic_shortcut_income', '@drawable/ic_shortcut_receipt']) {
    assert.ok(xml.includes(`android:icon="${icon}"`), `missing icon ${icon}`);
  }
  assert.equal(xml.split(`android:targetPackage="${pkg}"`).length - 1, 3);
  assert.ok(xml.includes(`android:targetClass="${pkg}.MainActivity"`));
  assert.ok(xml.includes('quadra://receipt'));
});

test('Android share target plugin adds text/plain and image/* intent filters idempotently', () => {
  const manifest = { manifest: { application: [{ activity: [{ $: { 'android:name': '.MainActivity' } }] }] } };
  addShareIntentFilters(manifest);
  addShareIntentFilters(manifest);
  const filters = manifest.manifest.application[0].activity[0]['intent-filter'];
  assert.equal(filters.length, 2);
  const types = filters.map(filter => filter.data[0].$['android:mimeType']).sort();
  assert.deepEqual(types, ['image/*', 'text/plain']);
});

test('normalizeSharedText collapses whitespace, caps length and drops empty values', () => {
  assert.equal(normalizeSharedText('   \n\t  '), undefined);
  assert.equal(normalizeSharedText('  12,50   Bar\nCentrale  '), '12,50 Bar Centrale');
  assert.equal(normalizeSharedText('a'.repeat(300))?.length, 240);
});

test('parseDraftParams handles valid links, txId dedupe, missing fields and arrays', () => {
  const now = new Date('2026-12-26T10:00:00.000Z');
  assert.equal(parseDraftParams({}, now), undefined);
  const draft = parseDraftParams({
    merchant: ['Bar Test', 'Ignored'],
    amount: '4,50 €',
    currency: 'EUR',
    card: 'Visa 1234',
    date: '2026-12-25',
    txId: 'tx-99',
  }, now);
  assert.ok(draft);
  assert.equal(draft.source, 'wallet');
  assert.equal(draft.externalId, 'transaction:tx-99');
  assert.equal(draft.details.merchant, 'Bar Test');
  assert.equal(draft.details.cardAlias, 'Visa 1234');
  assert.equal(draft.details.date, '2026-12-25');
  assert.deepEqual(draft.details.amount, { currency: 'EUR', minorUnits: 450 });

  const unclear = parseDraftParams({ merchant: 'Negozio', amount: 'non valido', date: 'bad' }, now);
  assert.ok(unclear);
  assert.equal(unclear.details.amount, null);
  assert.equal(unclear.details.reportedAmount, 'non valido');
  assert.equal(unclear.details.date, null);
});

test('all Quadra brand icons and splash images match expected pixel dimensions', () => {
  const expected = [
    ['assets/images/icon.png', [1024, 1024]],
    ['assets/images/android-icon-foreground.png', [512, 512]],
    ['assets/images/android-icon-background.png', [512, 512]],
    ['assets/images/android-icon-monochrome.png', [432, 432]],
    ['assets/images/notification-icon.png', [96, 96]],
    ['assets/images/splash-icon.png', [512, 512]],
    ['assets/images/splash-icon-dark.png', [512, 512]],
    ['assets/images/favicon.png', [48, 48]],
    ['assets/web/icon-192.png', [192, 192]],
    ['assets/web/icon-512.png', [512, 512]],
    ['assets/web/icon-maskable-512.png', [512, 512]],
  ];
  for (const [relativePath, dims] of expected) {
    assert.deepEqual(pngDimensions(relativePath), dims, `wrong dimensions for ${relativePath}`);
  }
});

test('share-store issues one-time opaque tokens and rejects arbitrary paths or arrays', () => {
  clearSharedPhotos();
  let released = 0;
  const token = registerSharedPhoto('file:///data/user/0/quadra/cache/quadra-shares/photo.jpg', () => { released += 1; });
  assert.ok(!token.includes('file://'));
  assert.equal(claimSharedPhoto(['array']), undefined);
  assert.equal(claimSharedPhoto('file:///etc/passwd'), undefined);
  assert.equal(claimSharedPhoto('https://example.com/x.jpg'), undefined);
  assert.equal(claimSharedPhoto('unknown-token'), undefined);
  const entry = claimSharedPhoto(token);
  assert.ok(entry);
  assert.equal(entry.uri, 'file:///data/user/0/quadra/cache/quadra-shares/photo.jpg');
  entry.release?.();
  assert.equal(released, 1);
  // Consumed once: cannot be replayed.
  assert.equal(claimSharedPhoto(token), undefined);
});
