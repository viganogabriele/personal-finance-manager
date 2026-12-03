import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAutomaticSync } from '../src/features/sync/automatic-core.ts';
import { SyncHttpError } from '../src/features/sync/channel.ts';
import { ArchiveMergeConflict } from '../src/features/sync/merge.ts';
import { getAutomaticSyncStatus, subscribeAutomaticSyncStatus } from '../src/features/sync/status.ts';

test('automatic sync reports attempts, retries and explicit recovery without leaking credentials', async () => {
  let fail = new Error('temporary'); let calls = 0; let release;
  const secret = { automatic: true, archiveId: 'synthetic', token: 'secret-token', keyHex: 'secret-key' };
  const sync = createAutomaticSync({ isDemo: () => false, readConnection: async () => secret,
    sync: async () => { calls++; if (fail) throw fail; await new Promise(resolve => { release = resolve; }); return { revision: 2, pending: false }; } });
  const seen = [];
  const stop = subscribeAutomaticSyncStatus(() => seen.push(getAutomaticSyncStatus()));
  const broken = subscribeAutomaticSyncStatus(() => { throw Error('subscriber'); });
  sync.subscribe(() => { throw Error('legacy subscriber'); });
  await sync.run();
  assert.equal(getAutomaticSyncStatus().reason, 'unavailable');
  fail = null;
  const attempt = sync.run();
  while (!release) await new Promise(resolve => setImmediate(resolve));
  assert.equal(getAutomaticSyncStatus().phase, 'syncing');
  release(); await attempt;
  assert.equal(getAutomaticSyncStatus().phase, 'synced');
  assert.equal(calls, 2);
  assert.doesNotMatch(JSON.stringify(seen), /secret-token|secret-key/);
  for (const [error, reason] of [[new SyncHttpError(401, 'revoked'), 'revoked'], [new ArchiveMergeConflict(['movements']), 'conflict']]) {
    fail = error; await sync.run();
    assert.equal(getAutomaticSyncStatus().reason, reason);
    const before = calls; await sync.run(); assert.equal(calls, before);
    sync.clear(); assert.equal(getAutomaticSyncStatus().phase, 'idle');
  }
  stop(); broken();
});
