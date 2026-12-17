import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import { Pool } from 'pg';

import { syncChannel, SyncHttpError } from '../../frontend/src/features/sync/channel.ts';
import {
  applySharedSpaceBackup, deriveSpaceInvitation, openOwnerVault, openSpaceInvitation, prepareOwnershipTransfer, prepareSpaceCreation,
  prepareSpaceInvitation, prepareSpaceRevocation, revokedState, SpaceRevokedError, syncSpace,
} from '../../frontend/src/features/sync/shared-space.ts';
import { openLedger } from '../../frontend/tests/audit-ledger-helpers.mjs';
import { createSyncServer } from '../src/sync-http.ts';
import { SyncStore } from '../src/sync-store.ts';

const databaseUrl = process.env.QUADRA_TEST_DATABASE_URL;
const randomness = { id: randomUUID, random: size => new Uint8Array(randomBytes(size)) };
const envelope = () => ({ version: 1, nonce: randomBytes(12).toString('hex'), ciphertext: randomBytes(40).toString('hex') });
const credential = () => randomBytes(32).toString('base64url');
const refused = (status, code) => error => error instanceof SyncHttpError && error.status === status && (!code || error.code === code);

async function setup(t) {
  const pool = new Pool({ connectionString: databaseUrl });
  t.after(() => pool.end());
  const store = new SyncStore(pool);
  await store.initialize();
  const server = createSyncServer(store, { allowPlaintext: false });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  return { pool, store, origin };
}

const remote = (origin, token) => {
  const channel = syncChannel(origin, token);
  return { channel, transport: { pull: channel.pullSpace, push: channel.pushSpace, ack: channel.ackSpace } };
};

async function account(archive, id, name, minorUnits) {
  await archive.saveAccountDetails({ id, name, kind: 'bank', description: '', favorite: false, include: true,
    icon: 'wallet', color: '#45D09E', balance: { currency: 'EUR', minorUnits }, date: '2026-12-01', manualRate: '' });
}

test('a shared space between users on one server: roles, invitations and revocation with key rotation', { skip: !databaseUrl }, async t => {
  const { pool, store, origin } = await setup(t);
  const personalArchive = randomUUID();
  const { token: deviceToken } = await store.provisionSealedArchive(personalArchive, { envelope: envelope(), recovery: envelope() });
  const archiveKey = randomBytes(32);

  // Only a device of a personal archive on this server can create a space.
  const createdAt = '2026-12-01T10:00:00.000Z';
  const { request, link } = prepareSpaceCreation({ name: 'Casa', ownerLabel: 'Alice', origin, createdAt, archiveKey }, randomness);
  await assert.rejects(syncChannel(origin, credential()).createSpace(request), refused(401));
  await syncChannel(origin, deviceToken).createSpace(request);
  // Retrying after a lost response is harmless; reusing the owner id in another space is a clean conflict.
  await syncChannel(origin, deviceToken).createSpace(request);
  const again = prepareSpaceCreation({ name: 'Altro', ownerLabel: 'Alice', origin, createdAt, archiveKey }, randomness).request;
  await assert.rejects(syncChannel(origin, deviceToken).createSpace({ ...again, memberId: request.memberId }), refused(409, 'member_exists'));
  const { archive: alice } = await openLedger(t);
  await alice.createLinkedSpace({ space: { id: link.spaceId, name: 'Casa', createdAt }, owner: { label: 'Alice' }, link });
  const spaceId = link.spaceId;
  await account(alice, 'acc-casa', 'Conto Casa', 50000);
  await alice.assignAccountSpace('acc-casa', spaceId);
  await account(alice, 'acc-alice', 'Privato Alice', 100000);
  const owner = remote(origin, link.token);
  await syncSpace(alice, owner.transport, spaceId, randomness);

  const invite = async (label, role) => {
    const current = (await alice.spaceLinks())[0];
    const invitation = await prepareSpaceInvitation(owner.transport, current, randomness);
    await alice.saveSpaceLink({ ...current, state: { ...current.state, ownerKeys: { ...current.state.ownerKeys, [invitation.memberId]: invitation.memberKey } } });
    await owner.channel.inviteToSpace({ ...invitation.request, role });
    await alice.saveSpaceMember({ spaceId, memberId: invitation.memberId, label, role, status: 'invited' });
    return invitation.code;
  };
  const join = async code => {
    const { archive } = await openLedger(t);
    const { claim } = deriveSpaceInvitation(code);
    const token = credential();
    const joined = await syncChannel(origin, token).claimSpace({ claim, token });
    // The same claim with the same credential answers again (lost response); with another one it is refused.
    assert.deepEqual(await syncChannel(origin, token).claimSpace({ claim, token }), joined);
    await assert.rejects(syncChannel(origin, token).claimSpace({ claim, token: credential() }), refused(401, 'invalid_space_invite'));
    const memberKey = openSpaceInvitation(code, joined.spaceId, joined.invite);
    await archive.saveSpaceLink({ spaceId: joined.spaceId, memberId: joined.memberId, origin, token,
      memberKey: Buffer.from(memberKey).toString('hex'), state: { revision: 0, base: null, attempt: null } });
    const member = remote(origin, token);
    await member.channel.ackSpace({ invite: true });
    // Once confirmed, the one-time envelope is gone: the code (say, read from a log) opens nothing any more.
    await assert.rejects(syncChannel(origin, token).claimSpace({ claim, token }), refused(401, 'invalid_space_invite'));
    const [{ invite_envelope }] = (await pool.query('SELECT invite_envelope FROM quadra_space_members WHERE id = $1', [joined.memberId])).rows;
    assert.equal(invite_envelope, null);
    return { archive, token, memberId: joined.memberId, ...member };
  };

  const bob = await join(await invite('Bob', 'editor'));
  const carlo = await join(await invite('Carlo', 'viewer'));
  await syncSpace(alice, owner.transport, spaceId, randomness);
  await account(bob.archive, 'acc-bob', 'Privato Bob', 80000);
  await syncSpace(bob.archive, bob.transport, spaceId, randomness);
  await syncSpace(carlo.archive, carlo.transport, spaceId, randomness);

  // Both Alice and Bob write to the same account.
  await alice.saveMovement({ id: 'mov-alice', type: 'expense', date: '2026-12-06', accountId: 'acc-casa',
    amount: { currency: 'EUR', minorUnits: 4500 }, note: 'Supermercato' }, '', '');
  await bob.archive.saveMovement({ id: 'mov-bob', type: 'expense', date: '2026-12-07', accountId: 'acc-casa',
    amount: { currency: 'EUR', minorUnits: 6000 }, note: 'Luce' }, '', '');
  await syncSpace(alice, owner.transport, spaceId, randomness);
  await syncSpace(bob.archive, bob.transport, spaceId, randomness);
  await syncSpace(alice, owner.transport, spaceId, randomness);
  await syncSpace(carlo.archive, carlo.transport, spaceId, randomness);
  for (const archive of [alice, bob.archive, carlo.archive]) {
    assert.equal((await archive.snapshot()).balances.get('acc-casa').minorUnits, 50000 - 4500 - 6000);
  }
  assert.equal((await bob.archive.snapshot()).accounts.some(item => item.id === 'acc-alice'), false);
  assert.equal((await alice.snapshot()).accounts.some(item => item.id === 'acc-bob'), false);

  // The server enforces roles, whatever the client does.
  const { envelope: current, revision } = await carlo.channel.pullSpace();
  await assert.rejects(carlo.channel.pushSpace({ id: randomUUID(), expected: revision, envelope: current }), refused(403, 'space_read_only'));
  const stranger = await prepareSpaceInvitation(bob.transport, (await bob.archive.spaceLinks())[0], randomness).catch(error => error);
  assert.ok(refused(403)(stranger));
  await assert.rejects(bob.channel.inviteToSpace({ memberId: randomUUID(), role: 'editor', claim: credential(), key: envelope(), keyVersion: 1, invite: envelope() }),
    refused(403, 'space_owner_required'));
  await assert.rejects(bob.channel.setSpaceRole({ memberId: carlo.memberId, role: 'editor' }), refused(403, 'space_owner_required'));
  await assert.rejects(bob.channel.revokeFromSpace({ id: randomUUID(), memberId: carlo.memberId, expected: revision, keyVersion: 2, envelope: envelope(), keys: [] }),
    refused(403, 'space_owner_required'));
  // A revocation without the new key for every remaining member is refused.
  await assert.rejects(owner.channel.revokeFromSpace({ id: randomUUID(), memberId: bob.memberId, expected: revision, keyVersion: 2, envelope: envelope(), keys: [] }),
    refused(409, 'space_members_changed'));

  // The owner revokes Bob: one transaction marks him revoked and rotates the key for Alice and Carlo.
  const { local, request: revocation, next } = await prepareSpaceRevocation(alice, owner.transport, spaceId, bob.memberId, randomness);
  const receipt = await owner.channel.revokeFromSpace(revocation);
  await alice.applySpaceSync(local, revokedState(local.link.state, bob.memberId, receipt.revision, next), applySharedSpaceBackup(local.backup, next, spaceId));
  await assert.rejects(bob.channel.pullSpace(), refused(401));
  await assert.rejects(syncSpace(bob.archive, bob.transport, spaceId, randomness), SpaceRevokedError);
  const after = await carlo.channel.pullSpace();
  assert.equal(after.keyVersion, 2);
  assert.equal(after.members.find(member => member.id === bob.memberId).status, 'revoked');
  await syncSpace(carlo.archive, carlo.transport, spaceId, randomness);
  await owner.channel.setSpaceRole({ memberId: carlo.memberId, role: 'editor' });
  await carlo.archive.saveMovement({ id: 'mov-carlo', type: 'expense', date: '2026-12-08', accountId: 'acc-casa',
    amount: { currency: 'EUR', minorUnits: 1000 } }, '', '');
  await syncSpace(carlo.archive, carlo.transport, spaceId, randomness);
  await syncSpace(alice, owner.transport, spaceId, randomness);
  assert.equal((await alice.snapshot()).balances.get('acc-casa').minorUnits, 50000 - 4500 - 6000 - 1000);

  // A second device of Alice's personal archive opens the owner vault and gets its own owner credential.
  const pairing = await syncChannel(origin, deviceToken).invitation();
  const secondDevice = credential();
  const { id: secondDeviceId } = await syncChannel(origin, '').claim(pairing.code, secondDevice);
  const { spaces: owned } = await syncChannel(origin, secondDevice).ownedSpaces();
  assert.deepEqual(owned.map(space => space.id), [spaceId]);
  const vault = openOwnerVault(owned[0].vault, archiveKey, spaceId);
  assert.equal(vault.memberId, link.memberId);
  assert.equal(vault.memberKey, link.memberKey);
  assert.throws(() => openOwnerVault(owned[0].vault, randomBytes(32), spaceId));
  const secondOwner = credential();
  await syncChannel(origin, secondDevice).linkOwnerDevice({ spaceId, token: secondOwner });
  assert.equal((await syncChannel(origin, secondOwner).pullSpace()).role, 'owner');
  await assert.rejects(syncChannel(origin, credential()).linkOwnerDevice({ spaceId, token: credential() }), refused(401));
  // Revoking that personal device (a lost or stolen phone) takes its owner powers away at once.
  await assert.rejects(syncChannel(origin, secondDevice).revoke(randomUUID()), refused(401));
  await syncChannel(origin, deviceToken).revoke(secondDeviceId);
  await assert.rejects(syncChannel(origin, secondOwner).pullSpace(), refused(401));
  assert.equal((await owner.channel.pullSpace()).role, 'owner');

  // Ownership goes to Carlo with the member keys sealed for him; Alice becomes an editor and loses owner powers.
  const aliceLink = (await alice.spaceLinks())[0];
  await owner.channel.transferSpace(prepareOwnershipTransfer(aliceLink, carlo.memberId, randomness));
  const carloView = await carlo.channel.pullSpace();
  assert.equal(carloView.role, 'owner');
  assert.equal(carloView.anchored, false);
  assert.ok(carloView.handoff);
  await assert.rejects(owner.channel.setSpaceRole({ memberId: carlo.memberId, role: 'viewer' }), refused(403, 'space_owner_required'));
  assert.equal((await syncChannel(origin, deviceToken).ownedSpaces()).spaces.length, 0);
  await syncSpace(carlo.archive, carlo.transport, spaceId, randomness);
  assert.ok((await carlo.archive.spaceLinks())[0].state.ownerKeys[link.memberId]);
  assert.equal((await carlo.channel.pullSpace()).handoff, null);

  // The database holds envelopes and digests only.
  const stored = await pool.query(
    `SELECT s.envelope::text || coalesce(s.owner_vault::text, '') AS space,
       string_agg(m.key_envelope::text || coalesce(m.claim_digest, '') || coalesce(m.owner_handoff::text, ''), '') AS members
     FROM quadra_spaces s JOIN quadra_space_members m ON m.space_id = s.id WHERE s.id = $1 GROUP BY s.id`, [spaceId]);
  const credentials = await pool.query('SELECT string_agg(token_digest, \'\') AS all FROM quadra_space_credentials');
  const dump = stored.rows[0].space + stored.rows[0].members + credentials.rows[0].all;
  for (const plain of ['Casa', 'Alice', 'Bob', 'Supermercato', 'Luce', link.token, bob.token, link.memberKey, secondOwner]) {
    assert.equal(dump.includes(plain), false, plain);
  }
});
