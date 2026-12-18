import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import test from 'node:test';

import { memberSpendingBreakdown, spaceMemberRows } from '../src/domain/ledger/spaces.ts';
import { parseBackup } from '../src/features/local-ledger/backup.ts';
import { SyncHttpError } from '../src/features/sync/channel.ts';
import {
  extractSharedSpaceBackup, prepareOwnershipTransfer, prepareSpaceClaim, prepareSpaceCreation, prepareSpaceInvitation,
  prepareSpaceRotation, rotateSpaceKey, SpaceAwaitingError, SpaceConflictError, SpaceRevokedError, syncSpace,
} from '../src/features/sync/shared-space.ts';
import { openWithPrivateKey } from '../src/features/sync/space-crypto.ts';
import { detachedAccountId } from '../src/features/sync/space-detach.ts';
import { csvHeader, importFile, openLedger } from './audit-ledger-helpers.mjs';

const randomness = { id: randomUUID, random: size => new Uint8Array(randomBytes(size)) };
const digest = value => createHash('sha256').update(value).digest('hex');

/**
 * In-memory stand-in for backend/src/space-store.ts with the same rules: it keeps only envelopes, public keys and
 * digests; a viewer cannot write; only the owner invites, grants, changes roles, rotates and hands over; a hand-over
 * cancels pending members and asks for a rotation; each rotation must cover exactly the members holding the key.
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
  const inSpace = space => [...members.values()].filter(item => item.space === space);
  const dropPending = space => {
    for (const member of inSpace(space.id)) {
      if (member.role !== 'owner' && (member.status === 'invited' || (member.status === 'active' && !member.keys.has(space.keyVersion)))) {
        Object.assign(member, { status: 'revoked', token: null, publicKey: null });
      }
    }
  };
  return {
    seen,
    spaces,
    members,
    create(input) {
      seen.push(JSON.stringify(input));
      spaces.set(input.id, { id: input.id, revision: 0, keyVersion: 1, envelope: input.envelope, proofs: {}, rotationRequired: null,
        ownerChain: [{ epoch: 0, memberId: input.memberId, identity: input.signingKey, signature: null }] });
      members.set(input.memberId, { id: input.memberId, space: input.id, role: 'owner', status: 'active', token: digest(input.token),
        publicKey: input.publicKey, signingKey: input.signingKey, keys: new Map([[1, { envelope: input.key, grantProof: null }]]) });
    },
    peek({ claim }) {
      const member = [...members.values()].find(item => item.claim === digest(claim) && item.status === 'invited') ?? fail(401, 'invalid_space_invite');
      return { spaceId: member.space, memberId: member.id, expiresAt: member.expiresAt };
    },
    claim({ claim, token, publicKey, signingKey, proof }) {
      const member = [...members.values()].find(item => item.claim === digest(claim)) ?? fail(401, 'invalid_space_invite');
      if (member.status !== 'invited') fail(401, 'invalid_space_invite');
      Object.assign(member, { status: 'active', token: digest(token), publicKey, signingKey, proof });
      return { spaceId: member.space, memberId: member.id, role: member.role };
    },
    channel(token) {
      const owner = () => { const member = memberOf(token); if (member.role !== 'owner') fail(403, 'space_owner_required'); return member; };
      return {
        pull: async () => {
          const member = memberOf(token);
          const space = spaces.get(member.space);
          const all = inSpace(space.id);
          return {
            id: space.id, revision: space.revision, keyVersion: space.keyVersion, envelope: space.envelope, memberId: member.id, role: member.role,
            keys: [...member.keys].sort(([a], [b]) => a - b).map(([version, key]) => ({ version, ...key })), proofs: { ...space.proofs },
            ownerChain: space.ownerChain.map(entry => ({ ...entry })), rotationPending: space.rotationRequired === 'device',
            ...(member.role === 'owner' ? {
              anchored: true, handoff: member.handoff ?? null, rotationRequired: space.rotationRequired,
              pending: all.filter(item => item.status === 'active' && !item.keys.has(space.keyVersion) && item.publicKey)
                .map(item => ({ memberId: item.id, publicKey: item.publicKey, signingKey: item.signingKey, proof: item.proof, expiresAt: item.expiresAt })),
              publicKeys: Object.fromEntries(all.filter(item => item.publicKey).map(item => [item.id, item.publicKey])),
            } : {}),
            members: all.map(item => ({ id: item.id, role: item.role, status: item.status, granted: item.keys.has(space.keyVersion) })),
          };
        },
        push: async write => {
          seen.push(JSON.stringify(write));
          const member = memberOf(token);
          if (member.role === 'viewer') fail(403, 'space_read_only');
          const space = spaces.get(member.space);
          if (space.rotationRequired === 'device' && member.role !== 'owner') fail(409, 'space_rotation_pending');
          if (write.expected !== space.revision) fail(409, 'archive_changed');
          Object.assign(space, { revision: space.revision + 1, envelope: write.envelope });
          return { revision: space.revision };
        },
        invite: async input => {
          seen.push(JSON.stringify(input));
          const me = owner();
          members.set(input.memberId, { id: input.memberId, space: me.space, role: input.role, status: 'invited', claim: digest(input.claim), keys: new Map(),
            expiresAt: new Date(Date.now() + 86400000).toISOString() });
        },
        grant: async input => {
          seen.push(JSON.stringify(input));
          const me = owner();
          const space = spaces.get(me.space);
          const member = members.get(input.memberId);
          if (input.keyVersion !== space.keyVersion || member.status !== 'active' || member.keys.has(input.keyVersion)) fail(409, 'member_not_waiting');
          member.keys.set(input.keyVersion, { envelope: input.key, grantProof: input.proof });
        },
        ack: async input => {
          const member = memberOf(token);
          if (input.handoff) member.handoff = null;
        },
        transfer: async ({ memberId, handoff, identitySignature }) => {
          seen.push(JSON.stringify(handoff));
          const me = owner();
          const space = spaces.get(me.space);
          const target = members.get(memberId);
          if (!target || target.status !== 'active' || !target.keys.has(space.keyVersion)) fail(404, 'member_not_found');
          Object.assign(target, { role: 'owner', handoff });
          me.role = 'editor';
          space.ownerChain.push({ epoch: space.ownerChain.length, memberId, identity: target.signingKey, signature: identitySignature });
          dropPending(space);
          space.rotationRequired = 'transfer';
        },
        role: async ({ memberId, role }) => {
          owner();
          members.get(memberId).role = role;
        },
        rotate: async input => {
          seen.push(JSON.stringify(input));
          const me = owner();
          const space = spaces.get(me.space);
          if (input.expected !== space.revision || input.keyVersion !== space.keyVersion + 1) fail(409, 'archive_changed');
          if (space.rotationRequired === 'device' && !input.publicKey) fail(409, 'owner_key_rotation_required');
          if (input.publicKey) space.ownerChain.push({ epoch: space.ownerChain.length, memberId: me.id, identity: input.identity, signature: input.identitySignature });
          if (input.epoch !== space.ownerChain.length - 1) fail(409, 'owner_identity_changed');
          if (input.memberId) Object.assign(members.get(input.memberId), { status: 'revoked', token: null, publicKey: null });
          if (input.publicKey) { dropPending(space); Object.assign(me, { publicKey: input.publicKey, signingKey: input.identity }); }
          const required = inSpace(space.id).filter(item => item.status === 'active' && item.keys.has(space.keyVersion)).map(item => item.id).sort();
          assert.deepEqual(input.keys.map(item => item.memberId).sort(), required);
          for (const { memberId, key } of input.keys) members.get(memberId).keys.set(input.keyVersion, { envelope: key, grantProof: null });
          space.proofs[input.keyVersion] = { epoch: input.epoch, signature: input.signature };
          Object.assign(space, { revision: space.revision + 1, keyVersion: input.keyVersion, envelope: input.envelope, rotationRequired: null });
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

const transportOf = (server, token) => {
  const channel = server.channel(token);
  return { pull: channel.pull, push: channel.push, ack: channel.ack, grant: channel.grant, rotate: channel.rotate };
};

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
  const invitation = prepareSpaceInvitation(randomness);
  const link = (await ownerSide.archive.spaceLinks())[0];
  await ownerSide.archive.patchSpaceLinkState(ownerSide.spaceId, { invites: { ...link.state.invites, [invitation.memberId]: invitation.auth } });
  await server.channel(ownerSide.token).invite({ memberId: invitation.memberId, claim: invitation.claim, role });
  await ownerSide.archive.saveSpaceMember({ spaceId: ownerSide.spaceId, memberId: invitation.memberId, label, role, status: 'invited' });
  return invitation.code;
}

/** The invitee claims with its own key pair; the owner's next sync checks the proof and grants the space key. */
const claimFor = (server, code) => {
  const { claim } = prepareSpaceClaim(code, { spaceId: '', memberId: '', expiresAt: '' }, randomness);
  return prepareSpaceClaim(code, server.peek({ claim }), randomness);
};

async function join(t, server, code, ownerSide) {
  const { archive, db } = await openLedger(t);
  const prepared = claimFor(server, code);
  const token = randomBytes(32).toString('base64url');
  const joined = server.claim({ claim: prepared.claim, token, publicKey: prepared.publicKey, signingKey: prepared.signingKey, proof: prepared.proof });
  await archive.saveSpaceLink({ spaceId: joined.spaceId, memberId: joined.memberId, origin: 'https://quadra.example', token,
    memberKey: prepared.memberKey, state: { revision: 0, base: null, attempt: null, inviteAuth: prepared.inviteAuth, awaiting: true,
      signingKey: prepared.signingPrivateKey } });
  const side = { archive, db, spaceId: joined.spaceId, memberId: joined.memberId, token };
  await assert.rejects(sync(server, side), SpaceAwaitingError);
  await sync(server, ownerSide);
  return side;
}

const sync = (server, side, options) => syncSpace(side.archive, transportOf(server, side.token), side.spaceId, randomness, options);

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

  const bob = await join(t, server, code, alice);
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
  const carlo = await join(t, server, code, alice);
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
  const bob = await join(t, server, bobCode, alice);
  const carlo = await join(t, server, carloCode, alice);
  await sync(server, bob);
  await sync(server, carlo);
  const oldKey = server.spaces.get(alice.spaceId).keyVersion;

  const before = server.spaces.get(alice.spaceId).keyVersion;
  await rotateSpaceKey(alice.archive, transportOf(server, alice.token), alice.spaceId, randomness, { revoke: bob.memberId });
  assert.equal(server.spaces.get(alice.spaceId).keyVersion, before + 1);

  await assert.rejects(sync(server, bob), SpaceRevokedError);
  assert.equal((await bob.archive.snapshot()).spaceIdentities[0].problem, 'revoked');
  // Carlo opens the new key with his own private key and keeps writing.
  await carlo.archive.saveMovement({ id: 'mov-carlo', type: 'expense', date: '2026-12-08', accountId: 'acc-casa',
    amount: { currency: 'EUR', minorUnits: 1000 } }, '', '');
  await sync(server, carlo);
  await sync(server, alice);
  assert.equal((await alice.archive.snapshot()).balances.get('acc-casa').minorUnits, 49000);
  const rows = spaceMemberRows((await alice.archive.snapshot()).spaceMembers, alice.spaceId);
  assert.equal(rows.find(row => row.memberId === bob.memberId).status, 'revoked');
  // Bob's private key (plus a dump of the database) opens none of the new key envelopes.
  const bobKey = Buffer.from((await bob.archive.spaceLinks())[0].memberKey, 'hex');
  for (const member of server.members.values()) {
    const entry = member.keys.get(before + 1);
    if (entry) assert.throws(() => openWithPrivateKey(entry.envelope, bobKey, alice.spaceId, { spaceKey: before + 1, member: member.id }));
  }
});

test('moving an account out of a space stops sharing it: every member keeps a private copy, nothing is deleted', async t => {
  const server = fakeServer();
  const alice = await owner(t, server);
  await account(alice.archive, 'acc-casa', 'Conto Casa', 50000);
  await alice.archive.assignAccountSpace('acc-casa', alice.spaceId);
  const code = await invite(server, alice, 'Bob', 'editor');
  await sync(server, alice);
  const bob = await join(t, server, code, alice);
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

  const aliceCasa = await alice.archive.assignAccountSpace('acc-casa', null);
  assert.notEqual(aliceCasa, 'acc-casa');
  await sync(server, alice);
  await sync(server, bob);
  const bobCasa = detachedAccountId('acc-casa', alice.spaceId, bob.memberId);
  assert.notEqual(bobCasa, aliceCasa);
  const bobSnap = await bob.archive.snapshot();
  assert.equal(bobSnap.accounts.find(item => item.id === bobCasa).spaceId, null);
  assert.equal(bobSnap.balances.get(bobCasa).minorUnits, 49000);
  assert.equal(bobSnap.entries.some(entry => entry.movement.type === 'transfer' && entry.movement.toAccountId === bobCasa), true);
  assert.equal(bobSnap.reimbursements.shares.length, 1);
  assert.equal(bobSnap.spaces.length, 1);
  // Later edits on either side no longer travel.
  await alice.archive.saveMovement({ id: 'mov-after', type: 'expense', date: '2026-12-09', accountId: aliceCasa,
    amount: { currency: 'EUR', minorUnits: 100 } }, '', '');
  await sync(server, alice);
  await sync(server, bob);
  assert.equal((await bob.archive.snapshot()).entries.some(entry => entry.movement.id === 'mov-after'), false);
  // Alice keeps the account, now private, with its whole history.
  const aliceSnap = await alice.archive.snapshot();
  assert.equal(aliceSnap.accounts.find(item => item.id === aliceCasa).spaceId, null);
  assert.equal(aliceSnap.balances.get(aliceCasa).minorUnits, 48900);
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
  const bob = await join(t, server, code, alice);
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
  const bob = await join(t, server, code, alice);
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

test('the owner hands the space over: pending invitations end, the new owner rotates, the old one can be revoked', async t => {
  const { server, alice, bob } = await pair(t);
  const carloCode = await invite(server, alice, 'Carlo', 'viewer');
  await sync(server, alice);
  const link = (await alice.archive.spaceLinks())[0];
  await server.channel(alice.token).transfer(prepareOwnershipTransfer(link, bob.memberId, randomness));
  // The previous owner cannot use the invitation it created to come back later.
  assert.throws(() => claimFor(server, carloCode), SyncHttpError);
  await sync(server, bob);
  const bobLink = (await bob.archive.spaceLinks())[0];
  assert.equal(bobLink.state.members[alice.memberId].box, server.members.get(alice.memberId).publicKey);
  assert.equal(bobLink.state.ownerChain.memberId, bob.memberId);
  assert.equal(server.members.get(bob.memberId).handoff, null);
  assert.equal(server.spaces.get(bob.spaceId).rotationRequired, null);
  assert.equal(server.spaces.get(bob.spaceId).keyVersion, 2);
  await sync(server, alice);

  await rotateSpaceKey(bob.archive, transportOf(server, bob.token), bob.spaceId, randomness, { revoke: alice.memberId });
  await assert.rejects(sync(server, alice), SpaceRevokedError);
  await assert.rejects(server.channel(alice.token).role({ memberId: bob.memberId, role: 'viewer' }), error => error.status === 401);
  // Everything Alice ever knew (her private key, the old space keys) opens no current key envelope.
  const aliceKey = Buffer.from(link.memberKey, 'hex');
  const entry = server.members.get(bob.memberId).keys.get(3);
  assert.throws(() => openWithPrivateKey(entry.envelope, aliceKey, bob.spaceId, { spaceKey: 3, member: bob.memberId }));
});

test('the hand-over envelope is deleted only after its keys are stored, even when the user writes during the sync', async t => {
  const { server, alice, bob } = await pair(t);
  const link = (await alice.archive.spaceLinks())[0];
  await server.channel(alice.token).transfer(prepareOwnershipTransfer(link, bob.memberId, randomness));
  await bob.archive.saveMovement({ id: 'mov-bob', type: 'expense', date: '2026-12-07', accountId: 'acc-casa',
    amount: { currency: 'EUR', minorUnits: 6000 } }, '', '');
  let edited = false;
  const racing = {
    spaceSyncSnapshot: id => bob.archive.spaceSyncSnapshot(id),
    patchSpaceLinkState: (id, patch) => bob.archive.patchSpaceLinkState(id, patch),
    applySpaceSync: async (expected, state, backup, memberKey) => {
      if (state.attempt && !edited) {
        edited = true; // the user adds a movement while the pull was on the network
        await bob.archive.saveMovement({ id: 'mov-bob-2', type: 'expense', date: '2026-12-08', accountId: 'acc-casa',
          amount: { currency: 'EUR', minorUnits: 100 } }, '', '');
      }
      return bob.archive.applySpaceSync(expected, state, backup, memberKey);
    },
  };
  await syncSpace(racing, transportOf(server, bob.token), bob.spaceId, randomness);
  const bobLink = (await bob.archive.spaceLinks())[0];
  assert.equal(edited, true);
  assert.ok(bobLink.state.members?.[alice.memberId], 'the handed-over keys are stored');
  assert.equal(server.members.get(bob.memberId).handoff, null);
});

test('a revoked owner device: new space key and new owner key pair, pending invitations end', async t => {
  const { server, alice, bob } = await pair(t);
  const code = await invite(server, alice, 'Carlo', 'viewer');
  await sync(server, alice);
  const lost = (await alice.archive.spaceLinks())[0];
  server.spaces.get(alice.spaceId).rotationRequired = 'device';
  // The server refuses a rotation that does not replace the owner key when device rotation is required.
  const prepared = await prepareSpaceRotation(alice.archive, transportOf(server, alice.token), alice.spaceId, randomness, { replaceOwnerKey: false });
  await assert.rejects(transportOf(server, alice.token).rotate({ ...prepared.request, publicKey: undefined, identity: undefined, identitySignature: undefined }),
    error => error.code === 'owner_key_rotation_required');
  await rotateSpaceKey(alice.archive, transportOf(server, alice.token), alice.spaceId, randomness, { replaceOwnerKey: true });
  const current = (await alice.archive.spaceLinks())[0];
  assert.notEqual(current.memberKey, lost.memberKey);
  assert.equal(current.state.pendingOwnerKey, undefined);
  assert.deepEqual(current.state.invites, {});
  assert.throws(() => claimFor(server, code), SyncHttpError);
  // The lost device's private key opens nothing of the new version.
  const version = server.spaces.get(alice.spaceId).keyVersion;
  for (const member of server.members.values()) {
    const entry = member.keys.get(version);
    if (entry) assert.throws(() => openWithPrivateKey(entry.envelope, Buffer.from(lost.memberKey, 'hex'), alice.spaceId, { spaceKey: version, member: member.id }));
  }
  await sync(server, alice);
  await sync(server, bob);
  assert.equal((await bob.archive.snapshot()).balances.get('acc-casa').minorUnits, 50000);
});

test('a key the server makes up is refused: members only accept a chain of keys they can check', async t => {
  const { server, alice, bob } = await pair(t);
  const space = server.spaces.get(alice.spaceId);
  const forged = randomBytes(32);
  const { sealToPublicKey } = await import('../src/features/sync/space-crypto.ts');
  const { sealSharedSpaceBackup } = await import('../src/features/sync/shared-space.ts');
  const bobMember = server.members.get(bob.memberId);
  bobMember.keys.set(2, { envelope: sealToPublicKey(forged, bobMember.publicKey, randomness.random, alice.spaceId, { spaceKey: 2, member: bob.memberId }), grantProof: null });
  space.proofs[2] = { epoch: 0, signature: 'ab'.repeat(64) };
  Object.assign(space, { keyVersion: 2, revision: space.revision + 1,
    envelope: sealSharedSpaceBackup(extractSharedSpaceBackup(await bob.archive.exportBackup(), bob.spaceId), forged, randomness.random(12), bob.spaceId, space.revision + 1) });
  await assert.rejects(sync(server, bob), /Unverified space key/);
});

test('joining: the pending claim survives a crash, and a space this device is already in is refused', async t => {
  const { archive } = await openLedger(t);
  await archive.savePendingSpaceClaim('claim-1', { token: 't', memberKey: 'ab'.repeat(32), origin: 'https://quadra.example', inviteAuth: 'cd'.repeat(32),
    publicKey: 'ef'.repeat(32), proof: '01'.repeat(32) });
  assert.equal((await archive.pendingSpaceClaim('claim-1')).token, 't');
  assert.deepEqual(await archive.spaceLinks(), []);
  await archive.completeSpaceClaim('claim-1', { spaceId: 'space-1', memberId: 'm1', origin: 'https://quadra.example', token: 't', memberKey: 'ab'.repeat(32),
    state: { revision: 0, base: null, attempt: null } });
  assert.equal(await archive.pendingSpaceClaim('claim-1'), null);
  await archive.savePendingSpaceClaim('claim-2', { token: 'u', memberKey: 'ab'.repeat(32), origin: 'https://quadra.example', inviteAuth: 'cd'.repeat(32),
    publicKey: 'ef'.repeat(32), proof: '01'.repeat(32) });
  await assert.rejects(archive.completeSpaceClaim('claim-2', { spaceId: 'space-1', memberId: 'm2', origin: 'https://quadra.example', token: 'u',
    memberKey: 'ab'.repeat(32), state: { revision: 0, base: null, attempt: null } }), /already in this space/);
  assert.equal((await archive.spaceLinks())[0].memberId, 'm1');
});

test('another device of the same person, with a copy older than the space, adopts the space without sending anything back', async t => {
  const server = fakeServer();
  const alice = await owner(t, server);
  await account(alice.archive, 'acc-casa', 'Conto Casa', 50000);
  await account(alice.archive, 'acc-alice', 'Privato Alice', 100000);
  await alice.archive.saveMovement({ id: 'mov-cross', type: 'transfer', date: '2026-12-02', fromAccountId: 'acc-alice', toAccountId: 'acc-casa',
    fromAmount: { currency: 'EUR', minorUnits: 20000 }, toAmount: { currency: 'EUR', minorUnits: 20000 } }, '', '');
  // The second device got the personal archive before the account joined the space.
  const older = await alice.archive.exportBackup();
  await alice.archive.assignAccountSpace('acc-casa', alice.spaceId);
  await sync(server, alice);
  const { archive: second } = await openLedger(t);
  await second.restoreBackup(older);
  const link = (await alice.archive.spaceLinks())[0];
  await second.saveSpaceLink({ ...link, state: { ...link.state, base: null, attempt: null } });
  const revision = server.spaces.get(alice.spaceId).revision;
  const side = { archive: second, spaceId: alice.spaceId, token: alice.token };
  await sync(server, side);
  await sync(server, side);
  assert.equal(server.spaces.get(alice.spaceId).revision, revision);
  // A stale copy (nothing on the account that the space lacks) is taken back into the space, with the author.
  assert.equal((await second.snapshot()).accounts.find(item => item.id === 'acc-casa').spaceId, alice.spaceId);
  assert.equal((await second.snapshot()).entries.find(entry => entry.movement.id === 'mov-cross').movement.createdBy, alice.memberId);
});

test('a revoked member and the server cannot slip a key of their own into the next rotation', async t => {
  const { server, alice, bob } = await pair(t);
  const carloCode = await invite(server, alice, 'Carlo', 'editor');
  await sync(server, alice);
  const carlo = await join(t, server, carloCode, alice);
  await sync(server, carlo);
  await rotateSpaceKey(alice.archive, transportOf(server, alice.token), alice.spaceId, randomness, { revoke: bob.memberId });
  // Before Carlo syncs, the server swaps Carlo's new envelope for a key Bob chose, "proven" with what Bob knows.
  const { sealToPublicKey, sign, proofMessage } = await import('../src/features/sync/space-crypto.ts');
  const { sealSharedSpaceBackup } = await import('../src/features/sync/shared-space.ts');
  const bobLink = (await bob.archive.spaceLinks())[0];
  const forged = new Uint8Array(randomBytes(32));
  const space = server.spaces.get(alice.spaceId);
  const carloMember = server.members.get(carlo.memberId);
  carloMember.keys.set(2, { envelope: sealToPublicKey(forged, carloMember.publicKey, randomness.random, alice.spaceId, { spaceKey: 2, member: carlo.memberId }), grantProof: null });
  space.proofs[2] = { epoch: 0, signature: sign(bobLink.state.signingKey, proofMessage.rotate(alice.spaceId, 2, forged, 0)) };
  space.envelope = sealSharedSpaceBackup(extractSharedSpaceBackup(await carlo.archive.exportBackup(), alice.spaceId), forged, randomness.random(12), alice.spaceId, space.revision);
  await assert.rejects(sync(server, carlo), /Unverified space key: rotation not signed by the owner/);
  // Nor can it name Bob as a new owner.
  space.ownerChain.push({ epoch: 1, memberId: bob.memberId, identity: server.members.get(bob.memberId).signingKey ?? bobLink.state.ownerChain.identity,
    signature: sign(bobLink.state.signingKey, proofMessage.owner(alice.spaceId, 1, bob.memberId, 'ab'.repeat(32))) });
  await assert.rejects(sync(server, carlo), /Unverified space key/);
});

test('an owner device is lost while a conflict is open: both are shown, and the key changes once the conflict is solved', async t => {
  const { server, alice, bob } = await pair(t);
  await alice.archive.saveMovement({ id: 'mov-shared', type: 'expense', date: '2026-12-06', accountId: 'acc-casa',
    amount: { currency: 'EUR', minorUnits: 1000 } }, '', '');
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
  // Now an owner device is revoked: members' writes wait for the new key.
  server.spaces.get(alice.spaceId).rotationRequired = 'device';
  await assert.rejects(sync(server, alice), SpaceConflictError);
  const identity = (await alice.archive.snapshot()).spaceIdentities[0];
  assert.equal(identity.conflict, 1);
  assert.equal(identity.rotationRequired, 'device');
  await edit(bob, 2600);
  await assert.rejects(sync(server, bob), error => error.message.includes('change the space key'));
  assert.equal((await bob.archive.spaceLinks())[0].state.rotationPending, true);
  // The owner solves the conflict, then the rotation goes through (what the app does right after the choice).
  const result = await sync(server, alice, { resolve: 'server' });
  assert.equal(result.rotationRequired, 'device');
  await rotateSpaceKey(alice.archive, transportOf(server, alice.token), alice.spaceId, randomness, { replaceOwnerKey: true });
  assert.equal(server.spaces.get(alice.spaceId).rotationRequired, null);
  assert.equal(server.spaces.get(alice.spaceId).ownerChain.length, 2);
  // Bob checks the new owner identity (signed by the old one) and the new key, then his change goes through.
  await sync(server, bob);
  await sync(server, alice);
  assert.equal((await alice.archive.snapshot()).balances.get('acc-casa').minorUnits, 50000 - 2600);
  assert.equal((await bob.archive.spaceLinks())[0].state.ownerChain.epoch, 1);
});

test('a frozen copy moved back into the space never takes over the account the other member made private', async t => {
  const { server, alice, bob } = await pair(t);
  const aliceCasa = await alice.archive.assignAccountSpace('acc-casa', null);
  await sync(server, alice);
  await sync(server, bob);
  const bobCasa = detachedAccountId('acc-casa', alice.spaceId, bob.memberId);
  await alice.archive.saveMovement({ id: 'mov-private', type: 'expense', date: '2026-12-09', accountId: aliceCasa,
    amount: { currency: 'EUR', minorUnits: 700 }, note: 'segreto' }, '', '');
  await bob.archive.assignAccountSpace(bobCasa, bob.spaceId);
  await sync(server, bob);
  await sync(server, alice);
  const aliceSnap = await alice.archive.snapshot();
  assert.equal(aliceSnap.accounts.find(item => item.id === aliceCasa).spaceId, null);
  assert.equal(aliceSnap.accounts.find(item => item.id === bobCasa).spaceId, alice.spaceId);
  assert.equal(aliceSnap.balances.get(aliceCasa).minorUnits, 49300);
  assert.equal(aliceSnap.entries.some(entry => entry.movement.id === 'mov-private'), true);
  // Alice keeps her detached copy private (her movement never travels) and does not take Bob's re-shared copy away.
  const revision = server.spaces.get(alice.spaceId).revision;
  await sync(server, alice);
  await sync(server, alice);
  assert.equal(server.spaces.get(alice.spaceId).revision, revision);
  await sync(server, bob);
  assert.equal((await bob.archive.snapshot()).accounts.find(item => item.id === bobCasa).spaceId, bob.spaceId);
  assert.equal((await bob.archive.snapshot()).entries.some(entry => entry.movement.id === 'mov-private'), false);
  for (const payload of server.seen) assert.equal(payload.includes('segreto'), false);
});

test('an older owner vault replayed by the server never lowers the owner identity this device pinned', async t => {
  const { mergeOwnerSecrets } = await import('../src/features/sync/shared-space.ts');
  const { newMemberKeyPair, newSigningKeyPair } = await import('../src/features/sync/space-crypto.ts');
  const box = newMemberKeyPair(randomness.random);
  const signing = newSigningKeyPair(randomness.random);
  const hex = bytes => Buffer.from(bytes).toString('hex');
  const base = { memberId: 'a', memberKey: hex(box.privateKey), signingKey: hex(signing.privateKey), members: {}, invites: {} };
  const replayed = { ...base, ownerChain: { epoch: 0, memberId: 'a', identity: signing.publicKey }, spaceKey: { version: 1, key: 'aa'.repeat(32) } };
  const pinned = { ...base, ownerChain: { epoch: 2, memberId: 'a', identity: signing.publicKey }, spaceKey: { version: 4, key: 'bb'.repeat(32) } };
  for (const order of [[replayed, pinned], [pinned, replayed]]) {
    const merged = mergeOwnerSecrets(order, box.publicKey);
    assert.equal(merged.ownerChain.epoch, 2);
    assert.equal(merged.spaceKey.version, 4);
  }
});

test('after a lost owner device, no pending member gets the key before the rotation', async t => {
  const { server, alice } = await pair(t);
  const code = await invite(server, alice, 'Carlo', 'viewer');
  await sync(server, alice);
  const { archive } = await openLedger(t);
  const prepared = claimFor(server, code);
  const token = randomBytes(32).toString('base64url');
  const joined = server.claim({ claim: prepared.claim, token, publicKey: prepared.publicKey, signingKey: prepared.signingKey, proof: prepared.proof });
  server.spaces.get(alice.spaceId).rotationRequired = 'device';
  await sync(server, alice);
  assert.equal(server.members.get(joined.memberId).keys.size, 0);
  await rotateSpaceKey(alice.archive, transportOf(server, alice.token), alice.spaceId, randomness, { replaceOwnerKey: true });
  assert.equal(server.members.get(joined.memberId).status, 'revoked');
  void archive;
});

test('an owner device without a member key names the member, and revoking that member is the way out', async t => {
  const { server, alice, bob } = await pair(t);
  const carloCode = await invite(server, alice, 'Carlo', 'editor');
  await sync(server, alice);
  const carlo = await join(t, server, carloCode, alice);
  await sync(server, carlo);
  const { MissingMemberKeyError } = await import('../src/features/sync/shared-space.ts');
  const link = (await alice.archive.spaceLinks())[0];
  const { [bob.memberId]: _lost, ...members } = link.state.members;
  await alice.archive.patchSpaceLinkState(alice.spaceId, { members });
  server.spaces.get(alice.spaceId).rotationRequired = 'device';
  await assert.rejects(rotateSpaceKey(alice.archive, transportOf(server, alice.token), alice.spaceId, randomness, { replaceOwnerKey: true }),
    error => error instanceof MissingMemberKeyError && error.memberId === bob.memberId);
  // Revoking the member with the missing key works even while a lost-device rotation is mandatory (replaces owner key too).
  await rotateSpaceKey(alice.archive, transportOf(server, alice.token), alice.spaceId, randomness, { revoke: bob.memberId });
  assert.equal(server.spaces.get(alice.spaceId).rotationRequired, null);
  assert.equal(server.spaces.get(alice.spaceId).ownerChain.length, 2);
  await sync(server, carlo);
  await assert.rejects(sync(server, bob), SpaceRevokedError);
});

test('a pending claim that can no longer be used is deleted with its private keys', async t => {
  const { archive } = await openLedger(t);
  await archive.savePendingSpaceClaim('claim-x', { token: 't', memberKey: 'ab'.repeat(32), origin: 'https://quadra.example', inviteAuth: 'cd'.repeat(32),
    publicKey: 'ef'.repeat(32), proof: '01'.repeat(32), signingKey: 'ef'.repeat(32), signingPrivateKey: 'ab'.repeat(32) });
  await archive.removePendingSpaceClaim('claim-x');
  assert.equal(await archive.pendingSpaceClaim('claim-x'), null);
});

test('rejoining after a restore keeps a detached account private when it has movements the space never had', async t => {
  const { server, alice } = await pair(t);
  const aliceCasa = await alice.archive.assignAccountSpace('acc-casa', null);
  await alice.archive.saveMovement({ id: 'mov-private', type: 'expense', date: '2026-12-09', accountId: aliceCasa,
    amount: { currency: 'EUR', minorUnits: 700 }, note: 'segreto' }, '', '');
  // The restore resets the space base before the move reached the space.
  await alice.archive.restoreBackup(await alice.archive.exportBackup());
  await sync(server, alice);
  const snap = await alice.archive.snapshot();
  assert.equal(snap.accounts.find(item => item.id === aliceCasa).spaceId, null);
  assert.equal(snap.entries.some(entry => entry.movement.id === 'mov-private'), true);
  for (const payload of server.seen) assert.equal(payload.includes('segreto'), false);
});

test('re-sharing a frozen copy + restore never pulls the other member’s private copy back into the space (A)', async t => {
  const { server, alice, bob } = await pair(t);
  const aliceCasa = await alice.archive.assignAccountSpace('acc-casa', null);
  await sync(server, alice);
  await sync(server, bob);
  const bobCasa = detachedAccountId('acc-casa', alice.spaceId, bob.memberId);
  await bob.archive.assignAccountSpace(bobCasa, bob.spaceId);
  await sync(server, bob);
  await sync(server, alice);
  assert.equal((await alice.archive.snapshot()).accounts.find(item => item.id === aliceCasa).spaceId, null);
  // Alice restores her own backup: space base resets to null.
  await alice.archive.restoreBackup(await alice.archive.exportBackup());
  await sync(server, alice);
  assert.equal((await alice.archive.snapshot()).accounts.find(item => item.id === aliceCasa).spaceId, null);
  await alice.archive.saveMovement({ id: 'mov-secret', type: 'expense', date: '2026-12-10', accountId: aliceCasa,
    amount: { currency: 'EUR', minorUnits: 900 }, note: 'segreto2' }, '', '');
  await sync(server, alice);
  await sync(server, bob);
  assert.equal((await bob.archive.snapshot()).entries.some(e => e.movement.id === 'mov-secret'), false);
  for (const payload of server.seen) assert.equal(payload.includes('segreto2'), false);
});

test('private edit and private delete on a detached account survive a restore and rejoin (B, C)', async t => {
  const { server, alice, bob } = await pair(t);
  await alice.archive.saveMovement({ id: 'mov-1', type: 'expense', date: '2026-12-05', accountId: 'acc-casa',
    amount: { currency: 'EUR', minorUnits: 1000 }, note: 'orig' }, '', '');
  await alice.archive.saveMovement({ id: 'mov-2', type: 'expense', date: '2026-12-06', accountId: 'acc-casa',
    amount: { currency: 'EUR', minorUnits: 500 }, note: 'to-delete' }, '', '');
  await sync(server, alice);
  await sync(server, bob);
  const aliceCasa = await alice.archive.assignAccountSpace('acc-casa', null);
  // Edit one detached movement and delete another before the move reaches the space.
  {
    const sn = await alice.archive.snapshot();
    const en1 = sn.entries.find(e => e.movement.type === 'expense' && e.movement.note === 'orig');
    await alice.archive.saveMovement({ ...en1.movement, amount: { currency: 'EUR', minorUnits: 1234 }, note: 'edited privately' }, '', '', en1.revision, sn.generation);
  }
  {
    const sn = await alice.archive.snapshot();
    const en2 = sn.entries.find(e => e.movement.type === 'expense' && e.movement.note === 'to-delete');
    await alice.archive.deleteMovement(en2.movement.id, en2.revision, sn.generation);
  }
  await alice.archive.restoreBackup(await alice.archive.exportBackup());
  await sync(server, alice);
  const snap = await alice.archive.snapshot();
  assert.equal(snap.accounts.find(a => a.id === aliceCasa).spaceId, null);
  const privateRows = snap.entries.filter(e => e.movement.accountId === aliceCasa);
  assert.equal(privateRows.some(e => e.movement.note === 'edited privately' && e.movement.amount.minorUnits === 1234), true);
  assert.equal(privateRows.some(e => e.movement.note === 'to-delete'), false);
  for (const payload of server.seen) assert.equal(payload.includes('edited privately'), false);
});

test('a plain space sync preserves owner-side missing-key and vault errors until resolved (D)', async t => {
  const { server, alice, bob } = await pair(t);
  await alice.archive.patchSpaceLinkState(alice.spaceId, { lastError: `missing_key:${bob.memberId}` });
  server.spaces.get(alice.spaceId).rotationRequired = 'device';
  await sync(server, alice);
  assert.equal((await alice.archive.spaceLinks())[0].state.lastError, `missing_key:${bob.memberId}`);
  await alice.archive.patchSpaceLinkState(alice.spaceId, { lastError: 'owner_keys_missing' });
  await sync(server, alice);
  assert.equal((await alice.archive.spaceLinks())[0].state.lastError, 'owner_keys_missing');
  // Revoking Bob resolves missing_key and rotation clears lastError.
  await alice.archive.patchSpaceLinkState(alice.spaceId, { lastError: `missing_key:${bob.memberId}` });
  await rotateSpaceKey(alice.archive, transportOf(server, alice.token), alice.spaceId, randomness, { revoke: bob.memberId });
  assert.equal((await alice.archive.spaceLinks())[0].state.lastError, null);
});

test('transfer between a departing account and another space account never conflicts when re-shared (F)', async t => {
  const { server, alice, bob } = await pair(t);
  await account(alice.archive, 'acc-y', 'Conto Y', 10000);
  await alice.archive.assignAccountSpace('acc-y', alice.spaceId);
  await alice.archive.saveMovement({ id: 'mov-xy', type: 'transfer', date: '2026-12-03', fromAccountId: 'acc-casa', toAccountId: 'acc-y',
    fromAmount: { currency: 'EUR', minorUnits: 1000 }, toAmount: { currency: 'EUR', minorUnits: 1000 } }, '', '');
  await sync(server, alice);
  await sync(server, bob);
  const aliceCasa = await alice.archive.assignAccountSpace('acc-casa', null);
  await sync(server, alice);
  await sync(server, bob);
  const bobCasa = detachedAccountId('acc-casa', alice.spaceId, bob.memberId);
  assert.equal((await bob.archive.snapshot()).balances.get(bobCasa).minorUnits, 49000);
  assert.equal((await bob.archive.snapshot()).balances.get('acc-y').minorUnits, 11000);
  // Bob moves his frozen copy back into the space: Alice syncs repeatedly without conflict or corruption.
  await bob.archive.assignAccountSpace(bobCasa, bob.spaceId);
  await sync(server, bob);
  for (let i = 0; i < 3; i++) await sync(server, alice);
  await sync(server, bob);
  const a = await alice.archive.snapshot();
  assert.equal(a.accounts.find(x => x.id === aliceCasa).spaceId, null);
  assert.equal(a.balances.get(aliceCasa).minorUnits, 49000);
  assert.equal(a.balances.get('acc-y').minorUnits, 11000);
  assert.equal(a.balances.get(bobCasa).minorUnits, 49000);
  const b = await bob.archive.snapshot();
  assert.equal(b.balances.get(bobCasa).minorUnits, 49000);
  assert.equal(b.balances.get('acc-y').minorUnits, 11000);
});

test('when a non-author moves a space account out, cross-space transfers preserve balances on every device', async t => {
  const { server, alice, bob } = await pair(t);
  await account(alice.archive, 'acc-y', 'Conto Y', 10000);
  await alice.archive.assignAccountSpace('acc-y', alice.spaceId);
  await alice.archive.saveMovement({ id: 'mov-xy', type: 'transfer', date: '2026-12-03', fromAccountId: 'acc-casa', toAccountId: 'acc-y',
    fromAmount: { currency: 'EUR', minorUnits: 1000 }, toAmount: { currency: 'EUR', minorUnits: 1000 } }, '', '');
  await sync(server, alice);
  await sync(server, bob);
  // Bob (not the author of mov-xy) detaches acc-casa.
  const bobCasa = await bob.archive.assignAccountSpace('acc-casa', null);
  await sync(server, bob);
  await sync(server, alice);
  const aliceCasa = detachedAccountId('acc-casa', alice.spaceId, alice.memberId);
  const a = await alice.archive.snapshot();
  const b = await bob.archive.snapshot();
  assert.equal(b.balances.get(bobCasa).minorUnits, 49000);
  assert.equal(b.balances.get('acc-y').minorUnits, 11000);
  assert.equal(a.balances.get(aliceCasa).minorUnits, 49000);
  assert.equal(a.balances.get('acc-y').minorUnits, 11000);
  // Subsequent syncs stay clean.
  await sync(server, alice);
  await sync(server, bob);
});

test('restoring a pre-join backup with private edits forks the local copy instead of losing or leaking it', async t => {
  const server = fakeServer();
  const alice = await owner(t, server);
  await account(alice.archive, 'acc-casa', 'Conto Casa', 50000);
  const preJoin = await alice.archive.exportBackup();
  await alice.archive.assignAccountSpace('acc-casa', alice.spaceId);
  await sync(server, alice);
  await alice.archive.restoreBackup(preJoin);
  await alice.archive.saveMovement({ id: 'mov-priv-pre', type: 'expense', date: '2026-12-08', accountId: 'acc-casa',
    amount: { currency: 'EUR', minorUnits: 400 }, note: 'spesa-privata-fork' }, '', '');
  await sync(server, alice);
  const forkedId = detachedAccountId('acc-casa', alice.spaceId, alice.memberId, 'fork');
  const snap = await alice.archive.snapshot();
  assert.equal(snap.accounts.find(a => a.id === 'acc-casa').spaceId, alice.spaceId);
  assert.equal(snap.accounts.find(a => a.id === forkedId).spaceId, null);
  assert.equal(snap.balances.get(forkedId).minorUnits, 49600);
  assert.equal(snap.balances.get('acc-casa').minorUnits, 50000);
  for (const payload of server.seen) assert.equal(payload.includes('spesa-privata-fork'), false);
});
