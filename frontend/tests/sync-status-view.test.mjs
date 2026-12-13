import assert from 'node:assert/strict';
import test from 'node:test';

import { describeConnectedSync, describeSyncStatus } from '../src/features/sync/status-view.ts';

test('the automatic status reads as a short indicator', () => {
  assert.equal(describeSyncStatus({ phase: 'idle' }), undefined);
  assert.equal(describeSyncStatus({ phase: 'syncing', archiveId: 'a' }).state, 'syncing');
  assert.equal(describeSyncStatus({ phase: 'synced', archiveId: 'a', revision: 3, pending: false }).short, 'Sincronizzato');
  // Pending local changes are never shown as fully synced.
  assert.equal(describeSyncStatus({ phase: 'synced', archiveId: 'a', revision: 3, pending: true }).state, 'pending');
  const offline = describeSyncStatus({ phase: 'error', archiveId: 'a', reason: 'unavailable' });
  assert.deepEqual([offline.state, offline.tone, offline.needsAction], ['offline', 'warning', false]);
  const conflict = describeSyncStatus({ phase: 'error', archiveId: 'a', reason: 'conflict' });
  assert.deepEqual([conflict.state, conflict.tone, conflict.needsAction], ['conflict', 'negative', true]);
  assert.equal(describeSyncStatus({ phase: 'error', reason: 'revoked' }).state, 'revoked');
});

test('the sync page prefers what it knows now over the automatic status', () => {
  const base = { archiveId: 'a', busy: false, conflict: false, revoked: false, pending: false, status: { phase: 'idle' } };
  assert.equal(describeConnectedSync(base).state, 'linked');
  assert.equal(describeConnectedSync({ ...base, pending: true }).state, 'pending');
  assert.equal(describeConnectedSync({ ...base, busy: true, conflict: true }).state, 'syncing');
  assert.equal(describeConnectedSync({ ...base, conflict: true, revoked: true }).state, 'conflict');
  assert.equal(describeConnectedSync({ ...base, revoked: true }).state, 'revoked');
  const synced = { phase: 'synced', archiveId: 'a', revision: 2, pending: false };
  assert.equal(describeConnectedSync({ ...base, status: synced }).state, 'synced');
  // A manual change after the last automatic run is still to send.
  assert.equal(describeConnectedSync({ ...base, pending: true, status: synced }).state, 'pending');
  // An offline error from the automatic sync shows even with pending changes.
  assert.equal(describeConnectedSync({ ...base, pending: true, status: { phase: 'error', archiveId: 'a', reason: 'unavailable' } }).state, 'offline');
  // The status of another archive does not count.
  assert.equal(describeConnectedSync({ ...base, status: { ...synced, archiveId: 'b' } }).state, 'linked');
});
