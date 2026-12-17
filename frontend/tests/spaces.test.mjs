import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import test from 'node:test';

import { memberSpendingBreakdown, spaceMemberRows } from '../src/domain/ledger/spaces.ts';
import { parseBackup } from '../src/features/local-ledger/backup.ts';
import { SyncHttpError } from '../src/features/sync/channel.ts';
import {
  applySharedSpaceBackup, deriveSpaceInvitation, extractSharedSpaceBackup, openSpaceInvitation, prepareOwnershipTransfer, prepareSpaceCreation,
  prepareSpaceInvitation, prepareSpaceRevocation, revokedState, SpaceConflictError, SpaceRevokedError, syncSpace,
} from '../src/features/sync/shared-space.ts';
import { csvHeader, importFile, openLedger } from './audit-ledger-helpers.mjs';

const randomness = { id: randomUUID, random: size => new Uint8Array(randomBytes(size)) };
const digest = value => createHash('sha256').update(value).digest('hex');

/**
 * In-memory stand-in for backend/src/space-store.ts with the same rules: it keeps only envelopes and digests, a
 * viewer cannot write, only the owner invites/changes roles/revokes, and a revocation rotates the key.
 */
function fakeServer() {
  const spaces = new Map();
  const members = new Map();
  const seen = [];
  const fail = (status, code) => { throw new SyncHttpError(status, code); };
  const memberOf = token => {
    const member = [...members.values()].find(item => item.token === digest(token) && item.status === 'active');
    return member ?? fail(401, 'invalid_device');
  };
  return {
    seen,
    spaces,
    create(input) {
      seen.push(JSON.stringify(input));
      spaces.set(input.id, { id: input.id, revision: 0, keyVersion: 1, envelope: input.envelope });
      members.set(input.memberId, { id: input.memberId, space: input.id, role: 'owner', status: 'active', token: digest(input.token), key: input.key });
    },
    claim({ claim, token }) {
      const member = [...members.values()].find(item => item.claim === digest(claim)) ?? fail(401, 'invalid_space_invite');
      if (member.status !== 'invited' || !member.invite) fail(401, 'invalid_space_invite');
      Object.assign(member, { status: 'active', token: digest(token) });
      return { spaceId: member.space, memberId: member.id, role: member.role, invite: member.invite };
    },
    members,
    channel(token) {
      return {
        pull: async () => {
          const member = memberOf(token);
          const space = spaces.get(member.space);
          return { ...space, memberId: member.id, role: member.role, key: member.key,
            ...(member.role === 'owner' ? { anchored: true, handoff: member.handoff ?? null } : {}),
            members: [...members.values()].filter(item => item.space === space.id).map(({ id, role, status }) => ({ id, role, status })) };
        },
        push: async write => {
          seen.push(JSON.stringify(write));
          const member = memberOf(token);
          if (member.role === 'viewer') fail(403, 'space_read_only');
          const space = spaces.get(member.space);
          if (write.expected !== space.revision) fail(409, 'archive_changed');
          Object.assign(space, { revision: space.revision + 1, envelope: write.envelope });
          return { revision: space.revision };
        },
        invite: async input => {
          seen.push(JSON.stringify(input));
          const owner = memberOf(token);
          if (owner.role !== 'owner') fail(403, 'space_owner_required');
          members.set(input.memberId, { id: input.memberId, space: owner.space, role: input.role, status: 'invited', claim: digest(input.claim), key: input.key, invite: input.invite });
        },
        ack: async input => {
          const member = memberOf(token);
          if (input.invite) member.invite = null;
          if (input.handoff) member.handoff = null;
        },
        transfer: async ({ memberId, handoff }) => {
          seen.push(JSON.stringify(handoff));
          const owner = memberOf(token);
          if (owner.role !== 'owner') fail(403, 'space_owner_required');
          Object.assign(members.get(memberId), { role: 'owner', handoff });
          owner.role = 'editor';
        },
        role: async ({ memberId, role }) => {
          const owner = memberOf(token);
          if (owner.role !== 'owner') fail(403, 'space_owner_required');
          members.get(memberId).role = role;
        },
        revoke: async input => {
          seen.push(JSON.stringify(input));
          const owner = memberOf(token);
          if (owner.role !== 'owner') fail(403, 'space_owner_required');
          const space = spaces.get(owner.space);
          if (input.expected !== space.revision || input.keyVersion !== space.keyVersion + 1) fail(409, 'archive_changed');
          Object.assign(members.get(input.memberId), { status: 'revoked', token: null, key: null });
          for (const { memberId, key } of input.keys) members.get(memberId).key = key;
          Object.assign(space, { revision: space.revision + 1, keyVersion: input.keyVersion, envelope: input.envelope });
          return { revision: space.revision };
        },
      };
    },
  };
}

async function account(archive, id, name, minorUnits) {
  await archive.saveAccountDetails({ id, name, kind: 'bank', description: '', favorite: false, include: true,
    icon: 'wallet', color: '#45D09E', balance: { currency: 'EUR', minorUnits }, date: '2026-12-01', manualRate: '' });
}

async function owner(t, server) {
  const { archive } = await openLedger(t);
  const createdAt = '2026-12-01T10:00:00.000Z';
  const { request, link } = prepareSpaceCreation({ name: 'Casa', ownerLabel: 'Alice', origin: 'https://quadra.example', createdAt,
    archiveKey: randomBytes(32) }, randomness);
  server.create(request);
  await archive.createLinkedSpace({ space: { id: link.spaceId, name: 'Casa', createdAt }, owner: { label: 'Alice' }, link });
  return { archive, spaceId: link.spaceId, memberId: link.memberId, token: link.token };
}

async function invite(server, ownerSide, label, role) {
  const link = (await ownerSide.archive.spaceLinks())[0];
  const channel = server.channel(ownerSide.token);
  const invitation = await prepareSpaceInvitation({ pull: channel.pull, push: channel.push }, link, randomness);
  await ownerSide.archive.saveSpaceLink({ ...link, state: { ...link.state, ownerKeys: { ...link.state.ownerKeys, [invitation.memberId]: invitation.memberKey } } });
  await channel.invite({ ...invitation.request, role });
  await ownerSide.archive.saveSpaceMember({ spaceId: ownerSide.spaceId, memberId: invitation.memberId, label, role, status: 'invited' });
  return invitation.code;
}

async function join(t, server, code) {
  const { archive, db } = await openLedger(t);
  const { claim } = deriveSpaceInvitation(code);
  const token = randomBytes(32).toString('base64url');
  const joined = server.claim({ claim, token });
  const memberKey = openSpaceInvitation(code, joined.spaceId, joined.invite);
  await archive.saveSpaceLink({ spaceId: joined.spaceId, memberId: joined.memberId, origin: 'https://quadra.example', token,
    memberKey: Buffer.from(memberKey).toString('hex'), state: { revision: 0, base: null, attempt: null } });
  await server.channel(token).ack({ invite: true });
  return { archive, db, spaceId: joined.spaceId, memberId: joined.memberId, token };
}

const sync = (server, side, options) => {
  const channel = server.channel(side.token);
  return syncSpace(side.archive, { pull: channel.pull, push: channel.push, ack: channel.ack }, side.spaceId, randomness, options);
};

test('two members share one account through the space key while private accounts never leave the device', async t => {
  const server = fakeServer();
  const alice = await owner(t, server);
  await account(alice.archive, 'acc-casa', 'Conto Casa', 50000);
  await alice.archive.assignAccountSpace('acc-casa', alice.spaceId);
  await account(alice.archive, 'acc-alice', 'Privato Alice', 100000);
  // A transfer from a private account to the shared one, with a private note.
  await alice.archive.saveMovement({ id: 'mov-cross', type: 'transfer', date: '2026-12-02', fromAccountId: 'acc-alice', toAccountId: 'acc-casa',
    fromAmount: { currency: 'EUR', minorUnits: 20000 }, toAmount: { currency: 'EUR', minorUnits: 20000 }, note: 'Nota segreta di Alice' }, 'segreto', '');
  const code = await invite(server, alice, 'Bob', 'editor');
  await sync(server, alice);

  const bob = await join(t, server, code);
  await account(bob.archive, 'acc-bob', 'Privato Bob', 80000);
  await sync(server, bob);

  // Bob sees Conto Casa (500 + 200 from Alice) and none of Alice's private data.
  let bobSnap = await bob.archive.snapshot();
  assert.equal(bobSnap.balances.get('acc-casa').minorUnits, 70000);
  assert.equal(bobSnap.accounts.some(item => item.id === 'acc-alice'), false);
  const projected = bobSnap.entries.find(entry => entry.movement.id === 'mov-cross');
  assert.equal(projected.movement.type, 'income');
  assert.equal(projected.movement.note, undefined);
  assert.equal(projected.tag, '');
  assert.equal(projected.movement.createdBy, alice.memberId);
  const bobBackup = await bob.archive.exportBackup();
  for (const secret of ['acc-alice', 'Privato Alice', 'Nota segreta di Alice', 'segreto']) assert.equal(bobBackup.includes(secret), false, secret);

  // Both record expenses on the same account; each movement records its author.
  const food = await alice.archive.createCategory('Spesa', 'expense');
  await alice.archive.saveMovement({ id: 'mov-alice', type: 'expense', date: '2026-12-06', accountId: 'acc-casa', categoryId: food,
    amount: { currency: 'EUR', minorUnits: 4500 }, note: 'Supermercato' }, '', 'Spesa');
  await alice.archive.saveMovement({ id: 'mov-alice-private', type: 'expense', date: '2026-12-06', accountId: 'acc-alice', categoryId: food,
    amount: { currency: 'EUR', minorUnits: 1200 }, note: 'Caffè privato' }, '', 'Spesa');
  await bob.archive.createCategory('Spesa', 'expense');
  await bob.archive.saveMovement({ id: 'mov-bob', type: 'expense', date: '2026-12-07', accountId: 'acc-casa',
    amount: { currency: 'EUR', minorUnits: 6000 }, note: 'Luce' }, '', 'Spesa');
  await sync(server, alice);
  await sync(server, bob);
  await sync(server, alice);

  const aliceSnap = await alice.archive.snapshot();
  bobSnap = await bob.archive.snapshot();
  assert.equal(aliceSnap.balances.get('acc-casa').minorUnits, 70000 - 4500 - 6000);
  assert.equal(bobSnap.balances.get('acc-casa').minorUnits, 70000 - 4500 - 6000);
  assert.equal(aliceSnap.balances.get('acc-alice').minorUnits, 100000 - 20000 - 1200);
  assert.equal(aliceSnap.entries.find(entry => entry.movement.id === 'mov-cross').movement.type, 'transfer');
  assert.equal(aliceSnap.entries.find(entry => entry.movement.id === 'mov-cross').movement.note, 'Nota segreta di Alice');
  assert.equal(bobSnap.accounts.some(item => item.id === 'acc-alice'), false);
  assert.equal(aliceSnap.accounts.some(item => item.id === 'acc-bob'), false);
  // Each member keeps its own category ids; both "Spesa" categories line up by name.
  assert.equal(bobSnap.categories.filter(item => item.name === 'Spesa').length, 1);
  assert.equal(bobSnap.entries.find(entry => entry.movement.id === 'mov-alice').movement.categoryId,
    bobSnap.categories.find(item => item.name === 'Spesa').id);
  assert.equal(bobSnap.entries.find(entry => entry.movement.id === 'mov-bob').movement.createdBy, bob.memberId);
  assert.equal(aliceSnap.entries.find(entry => entry.movement.id === 'mov-bob').movement.createdBy, bob.memberId);

  // "Chi ha speso cosa" has one row per member, with labels from the shared copy.
  const breakdown = memberSpendingBreakdown(aliceSnap.entries.map(entry => entry.movement), aliceSnap.accounts, aliceSnap.spaceMembers, alice.spaceId);
  assert.deepEqual(breakdown.map(row => [row.label, row.spentMinor]), [['Bob', 6000], ['Alice', 4500]]);

  // The server only ever saw ciphertext.
  for (const payload of server.seen) {
    for (const plain of ['Casa', 'Conto Casa', 'Privato', 'Supermercato', 'Alice', 'Bob', 'Luce']) assert.equal(payload.includes(plain), false, plain);
  }
});

test('the server role wins: a viewer cannot write, and its local edits to the space are undone', async t => {
  const server = fakeServer();
  const alice = await owner(t, server);
  await account(alice.archive, 'acc-casa', 'Conto Casa', 50000);
  await alice.archive.assignAccountSpace('acc-casa', alice.spaceId);
  const code = await invite(server, alice, 'Carlo', 'viewer');
  await sync(server, alice);
  const carlo = await join(t, server, code);
  assert.equal((await sync(server, carlo)).role, 'viewer');

  await carlo.archive.saveMovement({ id: 'mov-carlo', type: 'expense', date: '2026-12-07', accountId: 'acc-casa',
    amount: { currency: 'EUR', minorUnits: 999 } }, '', '');
  // Even a client that ignores its role is refused by the server.
  const channel = server.channel(carlo.token);
  await assert.rejects(channel.push({ id: 'x', expected: 1, envelope: server.spaces.get(alice.spaceId).envelope }),
    error => error instanceof SyncHttpError && error.status === 403);
  await sync(server, carlo);
  const carloSnap = await carlo.archive.snapshot();
  assert.equal(carloSnap.entries.some(entry => entry.movement.id === 'mov-carlo'), false);
  assert.equal(carloSnap.balances.get('acc-casa').minorUnits, 50000);

  // An editor that rewrites roles in the copy changes nothing: roles come from the server.
  await carlo.archive.saveSpaceMember({ spaceId: alice.spaceId, memberId: carlo.memberId, label: 'Carlo', role: 'owner', status: 'active' });
  await sync(server, carlo);
  assert.equal(spaceMemberRows((await carlo.archive.snapshot()).spaceMembers, alice.spaceId).find(row => row.memberId === carlo.memberId).role, 'viewer');

  // Only the owner manages members.
  await assert.rejects(channel.role({ memberId: carlo.memberId, role: 'editor' }), error => error.status === 403);
  await server.channel(alice.token).role({ memberId: carlo.memberId, role: 'editor' });
  await sync(server, alice);
  await sync(server, carlo);
  assert.equal(spaceMemberRows((await alice.archive.snapshot()).spaceMembers, alice.spaceId).find(row => row.memberId === carlo.memberId).role, 'editor');
});

test('revoking a member rotates the space key: the others keep syncing, the revoked one is refused', async t => {
  const server = fakeServer();
  const alice = await owner(t, server);
  await account(alice.archive, 'acc-casa', 'Conto Casa', 50000);
  await alice.archive.assignAccountSpace('acc-casa', alice.spaceId);
  const bobCode = await invite(server, alice, 'Bob', 'editor');
  const carloCode = await invite(server, alice, 'Carlo', 'editor');
  await sync(server, alice);
  const bob = await join(t, server, bobCode);
  const carlo = await join(t, server, carloCode);
  await sync(server, bob);
  await sync(server, carlo);
  const oldKey = server.spaces.get(alice.spaceId).keyVersion;

  const channel = server.channel(alice.token);
  const { local, request, next } = await prepareSpaceRevocation(alice.archive, { pull: channel.pull, push: channel.push }, alice.spaceId, bob.memberId, randomness);
  assert.equal(request.keys.some(item => item.memberId === bob.memberId), false);
  assert.deepEqual(request.keys.map(item => item.memberId).sort(), [alice.memberId, carlo.memberId].sort());
  const { revision } = await channel.revoke(request);
  assert.equal(await alice.archive.applySpaceSync(local, revokedState(local.link.state, bob.memberId, revision, next),
    applySharedSpaceBackup(local.backup, next, alice.spaceId)), true);
  assert.equal(server.spaces.get(alice.spaceId).keyVersion, oldKey + 1);

  await assert.rejects(sync(server, bob), SpaceRevokedError);
  assert.equal((await bob.archive.snapshot()).spaceIdentities[0].problem, 'revoked');
  // Carlo unwraps the new key with his own member key and keeps writing.
  await carlo.archive.saveMovement({ id: 'mov-carlo', type: 'expense', date: '2026-12-08', accountId: 'acc-casa',
    amount: { currency: 'EUR', minorUnits: 1000 } }, '', '');
  await sync(server, carlo);
  await sync(server, alice);
  assert.equal((await alice.archive.snapshot()).balances.get('acc-casa').minorUnits, 49000);
  const rows = spaceMemberRows((await alice.archive.snapshot()).spaceMembers, alice.spaceId);
  assert.equal(rows.find(row => row.memberId === bob.memberId).status, 'revoked');
  // Bob's old member key cannot open the new key envelope.
  const linkBob = (await bob.archive.spaceLinks())[0];
  const { unwrapSpaceKey } = await import('../src/features/sync/shared-space.ts');
  const carloView = await server.channel(carlo.token).pull();
  assert.throws(() => unwrapSpaceKey({ ...carloView, memberId: bob.memberId }, Buffer.from(linkBob.memberKey, 'hex')));
});

test('moving an account out of a space stops sharing it: every member keeps a private copy, nothing is deleted', async t => {
  const server = fakeServer();
  const alice = await owner(t, server);
  await account(alice.archive, 'acc-casa', 'Conto Casa', 50000);
  await alice.archive.assignAccountSpace('acc-casa', alice.spaceId);
  const code = await invite(server, alice, 'Bob', 'editor');
  await sync(server, alice);
  const bob = await join(t, server, code);
  await account(bob.archive, 'acc-bob', 'Privato Bob', 80000);
  await sync(server, bob);
  // Bob transfers from his private account and splits a shared expense with a friend (local-only links).
  await bob.archive.saveMovement({ id: 'mov-bob-cross', type: 'transfer', date: '2026-12-03', fromAccountId: 'acc-bob', toAccountId: 'acc-casa',
    fromAmount: { currency: 'EUR', minorUnits: 3000 }, toAmount: { currency: 'EUR', minorUnits: 3000 } }, '', '');
  await bob.archive.saveMovement({ id: 'mov-bob-pizza', type: 'expense', date: '2026-12-04', accountId: 'acc-casa',
    amount: { currency: 'EUR', minorUnits: 4000 }, note: 'Pizza' }, '', '');
  await bob.archive.savePerson({ id: 'p1', name: 'Amico' });
  await bob.archive.saveReimbursementShare('mov-bob-pizza', 'p1', { currency: 'EUR', minorUnits: 2000 }, 'shared');
  await sync(server, bob);
  await sync(server, alice);
  assert.equal((await alice.archive.snapshot()).balances.get('acc-casa').minorUnits, 50000 + 3000 - 4000);

  await alice.archive.assignAccountSpace('acc-casa', null);
  await sync(server, alice);
  await sync(server, bob);
  const bobSnap = await bob.archive.snapshot();
  assert.equal(bobSnap.accounts.find(item => item.id === 'acc-casa').spaceId, null);
  assert.equal(bobSnap.balances.get('acc-casa').minorUnits, 49000);
  assert.equal(bobSnap.entries.find(entry => entry.movement.id === 'mov-bob-cross').movement.type, 'transfer');
  assert.equal(bobSnap.reimbursements.shares.length, 1);
  assert.equal(bobSnap.spaces.length, 1);
  // Later edits on either side no longer travel.
  await alice.archive.saveMovement({ id: 'mov-after', type: 'expense', date: '2026-12-09', accountId: 'acc-casa',
    amount: { currency: 'EUR', minorUnits: 100 } }, '', '');
  await sync(server, alice);
  await sync(server, bob);
  assert.equal((await bob.archive.snapshot()).entries.some(entry => entry.movement.id === 'mov-after'), false);
  // Alice keeps the account, now private, with its whole history.
  const aliceSnap = await alice.archive.snapshot();
  assert.equal(aliceSnap.accounts.find(item => item.id === 'acc-casa').spaceId, null);
  assert.equal(aliceSnap.balances.get('acc-casa').minorUnits, 48900);
});

test('an extracted copy never names a private account, and it always passes the backup checks', async t => {
  const { archive } = await openLedger(t);
  await archive.confirmImport(importFile(`${csvHeader}\n05.12.2026,Spesa,Conto Personale,Cibo,15.00,EUR,15.00,EUR,,Pranzo`));
  await archive.saveSpace({ id: 'space-1', name: 'Casa', kind: 'shared' });
  await account(archive, 'acc-casa', 'Conto Casa', 1000);
  await archive.assignAccountSpace('acc-casa', 'space-1');
  const personal = (await archive.snapshot()).accounts.find(item => item.name === 'Conto Personale');
  await archive.saveMovement({ id: 'out', type: 'transfer', date: '2026-12-06', fromAccountId: 'acc-casa', toAccountId: personal.id,
    fromAmount: { currency: 'EUR', minorUnits: 500 }, toAmount: { currency: 'EUR', minorUnits: 500 }, note: 'Rimborso privato' }, 'mio', '');
  const slice = extractSharedSpaceBackup(await archive.exportBackup(), 'space-1');
  const tables = parseBackup(slice);
  assert.equal(slice.includes(personal.id), false);
  assert.equal(slice.includes('Conto Personale'), false);
  assert.equal(slice.includes('Rimborso privato'), false);
  assert.equal(slice.includes('Pranzo'), false);
  assert.equal(tables.broker_imports.length, 0);
  assert.deepEqual(tables.movements.map(row => [JSON.parse(row.payload).type]).sort(), [['opening'], ['expense']].sort());
});

test('a version 23 backup (spaces, no links table) restores into the current archive', async t => {
  const { archive } = await openLedger(t);
  await archive.saveSpace({ id: 'space-1', name: 'Casa', kind: 'shared', createdAt: '2026-12-01T10:00:00Z' });
  await archive.saveSpaceMember({ spaceId: 'space-1', memberId: 'm1', label: 'Alice', role: 'owner', status: 'active' });
  await account(archive, 'acc-casa', 'Conto Casa', 1000);
  await archive.assignAccountSpace('acc-casa', 'space-1');
  const v23 = await archive.exportBackup();
  assert.equal(JSON.parse(v23).version, 23);
  const { archive: restored } = await openLedger(t);
  await restored.restoreBackup(v23);
  const snap = await restored.snapshot();
  assert.equal(snap.spaces.length, 1);
  assert.deepEqual(snap.spaceIdentities, []);
  assert.equal(snap.accounts.find(item => item.id === 'acc-casa').spaceId, 'space-1');
});

test('restoring an old personal backup never pushes the old shared copy over what the others wrote', async t => {
  const server = fakeServer();
  const alice = await owner(t, server);
  await account(alice.archive, 'acc-casa', 'Conto Casa', 50000);
  await alice.archive.assignAccountSpace('acc-casa', alice.spaceId);
  const code = await invite(server, alice, 'Bob', 'editor');
  await sync(server, alice);
  const old = await alice.archive.exportBackup();
  const bob = await join(t, server, code);
  await sync(server, bob);
  await bob.archive.saveMovement({ id: 'mov-bob', type: 'expense', date: '2026-12-07', accountId: 'acc-casa',
    amount: { currency: 'EUR', minorUnits: 6000 } }, '', '');
  await sync(server, bob);
  await sync(server, alice);
  const revision = server.spaces.get(alice.spaceId).revision;

  await alice.archive.restoreBackup(old);
  assert.equal((await alice.archive.snapshot()).entries.some(entry => entry.movement.id === 'mov-bob'), false);
  await sync(server, alice);
  assert.equal(server.spaces.get(alice.spaceId).revision, revision);
  assert.equal((await alice.archive.snapshot()).entries.some(entry => entry.movement.id === 'mov-bob'), true);
});

async function pair(t) {
  const server = fakeServer();
  const alice = await owner(t, server);
  await account(alice.archive, 'acc-casa', 'Conto Casa', 50000);
  await alice.archive.assignAccountSpace('acc-casa', alice.spaceId);
  const code = await invite(server, alice, 'Bob', 'editor');
  await sync(server, alice);
  const bob = await join(t, server, code);
  await sync(server, bob);
  return { server, alice, bob };
}

test('adopting the personal server copy (or a first connection) never deletes shared rows the others wrote', async t => {
  const { server, alice, bob } = await pair(t);
  const personalCopy = await alice.archive.exportBackup();
  await bob.archive.saveMovement({ id: 'mov-bob', type: 'expense', date: '2026-12-07', accountId: 'acc-casa',
    amount: { currency: 'EUR', minorUnits: 6000 } }, '', '');
  await sync(server, bob);
  await sync(server, alice);
  const revision = server.spaces.get(alice.spaceId).revision;

  // "Adotta la copia del server" of the personal sync: the whole archive becomes the older personal copy.
  const local = await alice.archive.syncSnapshot();
  assert.equal(await alice.archive.applySyncCheckpoint(local, { archiveId: randomUUID(), revision: 3, base: personalCopy, attempt: null },
    personalCopy, true), true);
  assert.equal((await alice.archive.snapshot()).entries.some(entry => entry.movement.id === 'mov-bob'), false);
  await sync(server, alice);
  assert.equal(server.spaces.get(alice.spaceId).revision, revision);
  assert.equal((await alice.archive.snapshot()).entries.some(entry => entry.movement.id === 'mov-bob'), true);
  await sync(server, bob);
  assert.equal((await bob.archive.snapshot()).entries.some(entry => entry.movement.id === 'mov-bob'), true);
});

test('a transfer from a private account is changed only by its author: other members cannot edit or delete it', async t => {
  const { server, alice, bob } = await pair(t);
  await account(alice.archive, 'acc-alice', 'Privato Alice', 100000);
  await alice.archive.saveMovement({ id: 'mov-cross', type: 'transfer', date: '2026-12-02', fromAccountId: 'acc-alice', toAccountId: 'acc-casa',
    fromAmount: { currency: 'EUR', minorUnits: 20000 }, toAmount: { currency: 'EUR', minorUnits: 20000 } }, '', '');
  await sync(server, alice);
  await sync(server, bob);
  const bobSnap = await bob.archive.snapshot();
  const entry = bobSnap.entries.find(item => item.movement.id === 'mov-cross');
  assert.equal(entry.movement.privateTransfer, true);
  await assert.rejects(bob.archive.saveMovement({ ...entry.movement, amount: { currency: 'EUR', minorUnits: 25000 } }, '', '', entry.revision, bobSnap.generation),
    /Only the member who made this transfer/);
  await assert.rejects(bob.archive.deleteMovement('mov-cross', entry.revision, bobSnap.generation), /cannot be deleted/);

  // A client that writes the row anyway (200 → 250) sees it restored, and the author's copy is untouched.
  const row = bob.db.prepare('SELECT payload FROM movements WHERE id = ?').get('mov-cross');
  bob.db.prepare('UPDATE movements SET payload = ? WHERE id = ?')
    .run(JSON.stringify({ ...JSON.parse(row.payload), amount: { currency: 'EUR', minorUnits: 25000 } }), 'mov-cross');
  const revision = server.spaces.get(alice.spaceId).revision;
  await sync(server, bob);
  assert.equal(server.spaces.get(alice.spaceId).revision, revision);
  assert.equal((await bob.archive.snapshot()).balances.get('acc-casa').minorUnits, 70000);

  // The author edits its own transfer: the others receive the change.
  const aliceSnap = await alice.archive.snapshot();
  const own = aliceSnap.entries.find(item => item.movement.id === 'mov-cross');
  await alice.archive.saveMovement({ ...own.movement, fromAmount: { currency: 'EUR', minorUnits: 25000 }, toAmount: { currency: 'EUR', minorUnits: 25000 } },
    '', '', own.revision, aliceSnap.generation);
  await sync(server, alice);
  await sync(server, bob);
  assert.equal((await bob.archive.snapshot()).balances.get('acc-casa').minorUnits, 75000);
});

test('two members change the same row: the sync stops on a recorded conflict until one version is chosen', async t => {
  const { server, alice, bob } = await pair(t);
  await alice.archive.saveMovement({ id: 'mov-shared', type: 'expense', date: '2026-12-06', accountId: 'acc-casa',
    amount: { currency: 'EUR', minorUnits: 1000 }, note: 'Spesa' }, '', '');
  await sync(server, alice);
  await sync(server, bob);
  const edit = async (side, minorUnits) => {
    const snap = await side.archive.snapshot();
    const entry = snap.entries.find(item => item.movement.id === 'mov-shared');
    await side.archive.saveMovement({ ...entry.movement, amount: { currency: 'EUR', minorUnits } }, entry.tag, '', entry.revision, snap.generation);
  };
  await edit(alice, 1500);
  await edit(bob, 2500);
  await sync(server, bob);
  await assert.rejects(sync(server, alice), error => error instanceof SpaceConflictError && error.rows === 1);
  assert.equal((await alice.archive.snapshot()).spaceIdentities[0].conflict, 1);
  // Both versions are still where they were: nothing was lost.
  assert.equal((await alice.archive.snapshot()).balances.get('acc-casa').minorUnits, 50000 - 1500);

  await sync(server, alice, { resolve: 'mine' });
  assert.equal((await alice.archive.snapshot()).spaceIdentities[0].conflict, null);
  await sync(server, bob);
  assert.equal((await bob.archive.snapshot()).balances.get('acc-casa').minorUnits, 50000 - 1500);

  await edit(alice, 1700);
  await edit(bob, 2700);
  await sync(server, bob);
  await assert.rejects(sync(server, alice), SpaceConflictError);
  await sync(server, alice, { resolve: 'server' });
  assert.equal((await alice.archive.snapshot()).balances.get('acc-casa').minorUnits, 50000 - 2700);
});

test('the owner hands the space over: the new owner gets the member keys and can revoke, the old one cannot', async t => {
  const { server, alice, bob } = await pair(t);
  await invite(server, alice, 'Carlo', 'viewer');
  await sync(server, alice);
  const link = (await alice.archive.spaceLinks())[0];
  await server.channel(alice.token).transfer(prepareOwnershipTransfer(link, bob.memberId, randomness));
  await sync(server, alice);
  await sync(server, bob);
  const bobLink = (await bob.archive.spaceLinks())[0];
  assert.deepEqual(Object.keys(bobLink.state.ownerKeys).sort(), [alice.memberId, link.state.ownerKeys && Object.keys(link.state.ownerKeys).find(id => id !== bob.memberId)].sort());
  assert.equal(server.members.get(bob.memberId).handoff, null);
  // The handed-over keys are sealed for Bob alone.
  for (const payload of server.seen) assert.equal(payload.includes(link.memberKey), false);

  // Bob revokes Alice: the new key reaches Carlo's pending invitation too, which needs the handed-over key.
  const bobChannel = server.channel(bob.token);
  const { local, request, next } = await prepareSpaceRevocation(bob.archive, { pull: bobChannel.pull, push: bobChannel.push }, bob.spaceId, alice.memberId, randomness);
  assert.equal(request.keys.length, 2);
  const { revision } = await bobChannel.revoke(request);
  await bob.archive.applySpaceSync(local, revokedState(local.link.state, alice.memberId, revision, next), applySharedSpaceBackup(local.backup, next, bob.spaceId));
  await assert.rejects(sync(server, alice), SpaceRevokedError);
  await assert.rejects(server.channel(alice.token).role({ memberId: bob.memberId, role: 'viewer' }), error => error.status === 401);
});
