import assert from 'node:assert/strict';
import test from 'node:test';

import { createLockStore } from '../src/features/lock/core.ts';

const memory = new Map();
const webDeps = {
  read: () => memory.get('quadra-lock') ?? null, write: value => memory.set('quadra-lock', value), deviceAuth: false,
  authenticate: async () => false, random: bytes => bytes.fill(3),
};
const store = createLockStore(webDeps);

test('without a code the Web lock is off and nothing is locked', () => {
  const lock = store.getLock();
  assert.deepEqual([lock.active, lock.locked, lock.opened], [false, false, true]);
  store.appHidden(0);
  store.appVisible(10_000_000);
  assert.equal(store.getLock().locked, false);
});

test('a saved code turns the lock on, stores only a hash and locks after the chosen time', async () => {
  await store.saveLockCode('246810');
  assert.equal(memory.get('quadra-lock').includes('246810'), false);
  assert.deepEqual([store.getLock().active, store.getLock().locked], [true, false]);
  assert.equal(store.notificationsMayShowAmounts(), false);
  store.setLockDelay(60);
  store.appHidden(1_000);
  store.appVisible(30_000);
  assert.equal(store.getLock().locked, false);
  store.appHidden(100_000);
  store.appVisible(160_000);
  assert.equal(store.getLock().locked, true);
  assert.deepEqual(await store.unlockWithCode('246810'), { ok: true });
  assert.equal(store.getLock().locked, false);
});

test('wrong codes count across calls and then make the next try wait', async () => {
  for (let index = 0; index < 4; index += 1) assert.deepEqual(await store.checkLockCode('000000', 1_000), { ok: false, waitUntil: 0 });
  assert.deepEqual(await store.checkLockCode('000000', 1_000), { ok: false, waitUntil: 31_000 });
  // While waiting even the right code is refused.
  assert.deepEqual(await store.checkLockCode('246810', 2_000), { ok: false, waitUntil: 31_000 });
  assert.deepEqual(await store.checkLockCode('246810', 31_000), { ok: true });
  assert.equal(store.getLock().settings.failures, 0);
});

test('turning the lock off keeps the delay and forgets the code', () => {
  store.disableLock();
  const { settings, active } = store.getLock();
  assert.deepEqual([active, settings.enabled, settings.code, settings.delay], [false, false, undefined, 60]);
});

test('after a reload with the lock on, the Web starts locked and does not render the content', async () => {
  await store.saveLockCode('135790');
  const reloaded = createLockStore(webDeps);
  assert.deepEqual([reloaded.getLock().locked, reloaded.getLock().opened], [true, false]);
  assert.deepEqual(await reloaded.unlockWithCode('135790'), { ok: true });
  assert.deepEqual([reloaded.getLock().locked, reloaded.getLock().opened], [false, true]);
});

test('iPhone: the app switcher preview is covered and Face ID itself never locks the app again', async () => {
  let saved = null;
  let answer = true;
  const phone = createLockStore({ read: () => saved, write: value => { saved = value; }, deviceAuth: true,
    authenticate: async () => answer, random: () => {} });
  phone.enableDeviceLock();
  assert.deepEqual([phone.getLock().active, phone.getLock().locked], [true, false]);
  phone.appInactive();
  assert.equal(phone.getLock().covered, true);
  phone.appHidden(0);
  phone.appVisible(1);
  assert.deepEqual([phone.getLock().covered, phone.getLock().locked], [false, true]);
  answer = false;
  assert.equal(await phone.unlockWithDevice('Sblocca', 'Annulla'), false);
  assert.equal(phone.getLock().locked, true);
  answer = true;
  assert.equal(await phone.unlockWithDevice('Sblocca', 'Annulla'), true);
  assert.equal(phone.getLock().locked, false);
  // A fresh start with the lock on is locked from the first frame.
  const restarted = createLockStore({ read: () => saved, write: () => {}, deviceAuth: true, authenticate: async () => true, random: () => {} });
  assert.deepEqual([restarted.getLock().locked, restarted.getLock().opened], [true, false]);
});

test('delay 0 locks immediately on appHidden, and backgrounding during auth still tracks hiddenAt', async () => {
  let saved = null;
  let resolveAuth;
  const phone = createLockStore({
    read: () => saved,
    write: value => { saved = value; },
    deviceAuth: true,
    authenticate: () => new Promise(resolve => { resolveAuth = resolve; }),
    random: () => {},
  });
  phone.enableDeviceLock();
  phone.setLockDelay(0);
  // Delay 0 locks right when entering background (no race window before appVisible).
  phone.appHidden(1_000);
  assert.deepEqual([phone.getLock().locked, phone.getLock().covered], [true, true]);
  phone.appVisible(1_500);
  assert.deepEqual([phone.getLock().locked, phone.getLock().covered], [true, false]);

  // Backgrounding during biometric prompt records hiddenAt, so returning after the delay relocks.
  const unlockPromise = phone.unlockWithDevice('Sblocca', 'Annulla');
  phone.appHidden(5_000);
  resolveAuth(true);
  await unlockPromise;
  // A successful unlock forgets hiddenAt so it doesn't immediately re-lock on return.
  phone.appVisible(6_000);
  assert.equal(phone.getLock().locked, false);

  // If auth fails while backgrounded, hiddenAt stays recorded and relocks on return.
  phone.setLockDelay(60);
  const failedAuth = phone.confirmWithDevice('Conferma', 'Annulla');
  phone.appHidden(10_000);
  resolveAuth(false);
  await failedAuth;
  phone.appVisible(70_000);
  assert.equal(phone.getLock().locked, true);
});

test('Audit #33: Web PIN lockout counter stays synced across two open tabs', async () => {
  let storage = null;
  const random = buf => buf.fill(7);
  const tab1 = createLockStore({ read: () => storage, write: v => { storage = v; }, deviceAuth: false, authenticate: async () => false, random });
  await tab1.saveLockCode('246810');
  const tab2 = createLockStore({ read: () => storage, write: v => { storage = v; }, deviceAuth: false, authenticate: async () => false, random });

  // Exhaust 5 failed tries in tab 1 -> triggers lockout.
  for (let i = 0; i < 5; i++) await tab1.checkLockCode('000000', 1000);
  const blocked = await tab2.checkLockCode('246810', 1500);
  assert.equal(blocked.ok, false);
  assert.ok(blocked.waitUntil > 1500);
});
