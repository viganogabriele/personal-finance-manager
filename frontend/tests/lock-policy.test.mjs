import assert from 'node:assert/strict';
import test from 'node:test';

import { codeMatches, defaultLockSettings, hashCode, isValidCode, readLockSettings, relockDue, waitAfterFailures } from '../src/features/lock/policy.ts';

test('the app asks again only after the chosen time in the background', () => {
  assert.equal(relockDue(undefined, 10_000, 0), false);
  assert.equal(relockDue(5_000, 5_000, 0), true);
  assert.equal(relockDue(0, 59_999, 60), false);
  assert.equal(relockDue(0, 60_000, 60), true);
  assert.equal(relockDue(0, 299_999, 300), false);
  assert.equal(relockDue(0, 300_000, 300), true);
});

test('five wrong codes are free, then the wait doubles up to one hour', () => {
  assert.deepEqual([0, 4].map(waitAfterFailures), [0, 0]);
  assert.deepEqual([5, 6, 7].map(waitAfterFailures), [30_000, 60_000, 120_000]);
  assert.equal(waitAfterFailures(40), 3_600_000);
});

test('the code is six digits and only its salted hash is kept', async () => {
  assert.equal(isValidCode('123456'), true);
  for (const code of ['12345', '1234567', '12345a', ' 123456']) assert.equal(isValidCode(code), false);
  const salt = new Uint8Array(16).fill(7);
  const stored = await hashCode('482913', salt);
  assert.match(stored.hash, /^[a-f0-9]{64}$/);
  assert.equal(JSON.stringify(stored).includes('482913'), false);
  assert.equal(await codeMatches('482913', stored), true);
  assert.equal(await codeMatches('482914', stored), false);
  assert.equal(await codeMatches('48291', stored), false);
  const other = await hashCode('482913', new Uint8Array(16).fill(8));
  assert.notEqual(other.hash, stored.hash);
});

test('stored settings are read defensively', () => {
  assert.deepEqual(readLockSettings(null), defaultLockSettings);
  assert.deepEqual(readLockSettings('not json'), defaultLockSettings);
  const code = { salt: 'a'.repeat(32), hash: 'b'.repeat(64) };
  assert.deepEqual(readLockSettings(JSON.stringify({ enabled: true, delay: 60, code, failures: 6, blockedUntil: 99 })),
    { enabled: true, delay: 60, code, failures: 6, blockedUntil: 99 });
  assert.deepEqual(readLockSettings(JSON.stringify({ enabled: true, delay: 42, code: { salt: 'x', hash: 'y' }, failures: -3 })),
    { enabled: true, delay: 0, code: undefined, failures: 0, blockedUntil: 0 });
});
