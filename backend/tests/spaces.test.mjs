import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import { Pool } from 'pg';

import { syncChannel, SyncHttpError } from '../../frontend/src/features/sync/channel.ts';
import {
  deriveSpaceInvitation, openOwnerVault, prepareOwnershipTransfer, prepareSpaceClaim, prepareSpaceCreation, prepareSpaceInvitation,
  prepareSpaceRotation, rotateSpaceKey, SpaceAwaitingError, SpaceRevokedError, syncSpace,
} from '../../frontend/src/features/sync/shared-space.ts';
import { openWithPrivateKey } from '../../frontend/src/features/sync/space-crypto.ts';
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
  return { channel, transport: { pull: channel.pullSpace, push: channel.pushSpace, ack: channel.ackSpace, grant: channel.grantSpace, rotate: channel.rotateSpace } };
};

async function account(archive, id, name, minorUnits) {
  await archive.saveAccountDetails({ id, name, kind: 'bank', description: '', favorite: false, include: true,
    icon: 'wallet', color: '#45D09E', balance: { currency: 'EUR', minorUnits }, date: '2026-12-01', manualRate: '' });
}

test('a shared space between users on one server: own key pairs, roles, hand-over and rotations', { skip: !databaseUrl }, async t => {
  const { pool, store, origin } = await setup(t);
  const { token: deviceToken } = await store.provisionSealedArchive(randomUUID(), { envelope: envelope(), recovery: envelope() });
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
    const invitation = prepareSpaceInvitation(randomness);
    const current = (await alice.spaceLinks())[0];
    await alice.patchSpaceLinkState(spaceId, { invites: { ...current.state.invites, [invitation.memberId]: invitation.auth } });
    await owner.channel.inviteToSpace({ memberId: invitation.memberId, claim: invitation.claim, role });
    await alice.saveSpaceMember({ spaceId, memberId: invitation.memberId, label, role, status: 'invited' });
    return invitation.code;
  };
  const join = async code => {
    const { archive } = await openLedger(t);
    const { claim } = deriveSpaceInvitation(code);
    const peeked = await syncChannel(origin, '').peekSpace({ claim });
    assert.equal(peeked.spaceId, spaceId);
    const prepared = prepareSpaceClaim(code, peeked, randomness);
    const token = credential();
    const body = { claim: prepared.claim, token, publicKey: prepared.publicKey, signingKey: prepared.signingKey, proof: prepared.proof };
    const joined = await syncChannel(origin, token).claimSpace(body);
    // The same claim with the same credential and key answers again (lost response); anything else is refused.
    assert.deepEqual(await syncChannel(origin, token).claimSpace(body), joined);
    await assert.rejects(syncChannel(origin, token).claimSpace({ ...body, token: credential() }), refused(401, 'invalid_space_invite'));
    await assert.rejects(syncChannel(origin, '').peekSpace({ claim: prepared.claim }), refused(401, 'invalid_space_invite'));
    await archive.saveSpaceLink({ spaceId: joined.spaceId, memberId: joined.memberId, origin, token, memberKey: prepared.memberKey,
      state: { revision: 0, base: null, attempt: null, inviteAuth: prepared.inviteAuth, awaiting: true, signingKey: prepared.signingPrivateKey } });
    const member = remote(origin, token);
    // Nothing to read until the owner checked the registration and granted the key.
    await assert.rejects(syncSpace(archive, member.transport, spaceId, randomness), SpaceAwaitingError);
    await syncSpace(alice, owner.transport, spaceId, randomness);
    await syncSpace(archive, member.transport, spaceId, randomness);
    return { archive, token, memberId: joined.memberId, memberKey: prepared.memberKey, ...member };
  };

  const bob = await join(await invite('Bob', 'editor'));
  const carlo = await join(await invite('Carlo', 'viewer'));
  await account(bob.archive, 'acc-bob', 'Privato Bob', 80000);
  await syncSpace(bob.archive, bob.transport, spaceId, randomness);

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

  // The server enforces roles, whatever the client does.
  const { envelope: current, revision } = await carlo.channel.pullSpace();
  await assert.rejects(carlo.channel.pushSpace({ id: randomUUID(), expected: revision, envelope: current }), refused(403, 'space_read_only'));
  await assert.rejects(bob.channel.inviteToSpace({ memberId: randomUUID(), role: 'editor', claim: credential() }), refused(403, 'space_owner_required'));
  await assert.rejects(bob.channel.setSpaceRole({ memberId: carlo.memberId, role: 'editor' }), refused(403, 'space_owner_required'));
  await assert.rejects(bob.channel.rotateSpace({ id: randomUUID(), memberId: carlo.memberId, expected: revision, keyVersion: 2, envelope: envelope(),
    signature: 'ab'.repeat(64), epoch: 0, keys: [] }), refused(403, 'space_owner_required'));
  await assert.rejects(owner.channel.rotateSpace({ id: randomUUID(), memberId: bob.memberId, expected: revision, keyVersion: 2, envelope: envelope(),
    signature: 'ab'.repeat(64), epoch: 0, keys: [] }), refused(409, 'space_members_changed'));

  // A pending invitation, then a second device of Alice's personal archive opens the owner vault.
  const pendingCode = await invite('Dario', 'viewer');
  await syncSpace(alice, owner.transport, spaceId, randomness);
  const pairing = await syncChannel(origin, deviceToken).invitation();
  const secondDevice = credential();
  const { id: secondDeviceId } = await syncChannel(origin, '').claim(pairing.code, secondDevice);
  const { spaces: owned } = await syncChannel(origin, secondDevice).ownedSpaces();
  assert.deepEqual(owned.map(space => space.id), [spaceId]);
  const vault = openOwnerVault(owned[0].vault, archiveKey, spaceId);
  assert.equal(vault.memberKey, link.memberKey);
  assert.throws(() => openOwnerVault(owned[0].vault, randomBytes(32), spaceId));
  const secondOwner = credential();
  await syncChannel(origin, secondDevice).linkOwnerDevice({ spaceId, token: secondOwner });
  assert.equal((await syncChannel(origin, secondOwner).pullSpace()).role, 'owner');
  await assert.rejects(syncChannel(origin, credential()).linkOwnerDevice({ spaceId, token: credential() }), refused(401));
  // Revoking that personal device (a lost phone) takes its owner powers away at once and asks for a new owner key.
  await syncChannel(origin, deviceToken).revoke(secondDeviceId);
  await assert.rejects(syncChannel(origin, secondOwner).pullSpace(), refused(401));
  assert.equal((await owner.channel.pullSpace()).rotationRequired, 'device');
  const prepared = await prepareSpaceRotation(alice, owner.transport, spaceId, randomness);
  await assert.rejects(
    owner.transport.rotate({ ...prepared.request, publicKey: undefined, identity: undefined, identitySignature: undefined }),
    refused(409, 'owner_key_rotation_required'),
  );
  await rotateSpaceKey(alice, owner.transport, spaceId, randomness, { replaceOwnerKey: true });
  const afterLoss = await owner.channel.pullSpace();
  assert.equal(afterLoss.rotationRequired, null);
  assert.equal(afterLoss.keyVersion, 2);
  // The new owner identity is a new link of the chain, signed by the previous identity.
  assert.equal(afterLoss.ownerChain.length, 2);
  assert.equal(afterLoss.proofs['2'].epoch, 1);
  // The lost device knew the old owner key and Dario's invitation: neither works any more.
  const lostKey = Buffer.from(vault.memberKey, 'hex');
  assert.throws(() => openWithPrivateKey(afterLoss.keys.at(-1).envelope, lostKey, spaceId, { spaceKey: 2, member: link.memberId }));
  const unused = { spaceId, memberId: randomUUID(), expiresAt: createdAt };
  const dario = prepareSpaceClaim(pendingCode, unused, randomness);
  await assert.rejects(syncChannel(origin, credential()).claimSpace({ claim: dario.claim, token: credential(), publicKey: dario.publicKey,
    signingKey: dario.signingKey, proof: dario.proof }),
    refused(401, 'invalid_space_invite'));
  for (const member of [bob, carlo]) await syncSpace(member.archive, member.transport, spaceId, randomness);

  // One more pending invitation, then ownership goes to Bob: the invitation ends with Alice's ownership.
  const leftover = await invite('Elena', 'viewer');
  await syncSpace(alice, owner.transport, spaceId, randomness);
  await owner.channel.transferSpace(prepareOwnershipTransfer((await alice.spaceLinks())[0], bob.memberId, randomness));
  await assert.rejects(owner.channel.setSpaceRole({ memberId: carlo.memberId, role: 'viewer' }), refused(403, 'space_owner_required'));
  assert.equal((await syncChannel(origin, deviceToken).ownedSpaces()).spaces.length, 0);
  const elena = prepareSpaceClaim(leftover, unused, randomness);
  await assert.rejects(syncChannel(origin, credential()).claimSpace({ claim: elena.claim, token: credential(), publicKey: elena.publicKey,
    signingKey: elena.signingKey, proof: elena.proof }),
    refused(401, 'invalid_space_invite'));
  // Bob's next sync stores the hand-over, deletes it from the server and rotates the key.
  await syncSpace(bob.archive, bob.transport, spaceId, randomness);
  const bobView = await bob.channel.pullSpace();
  assert.equal(bobView.handoff, null);
  assert.equal(bobView.rotationRequired, null);
  assert.equal(bobView.keyVersion, 3);
  assert.deepEqual(bobView.ownerChain.map(entry => entry.memberId), [link.memberId, link.memberId, bob.memberId]);
  await syncSpace(alice, owner.transport, spaceId, randomness);
  await syncSpace(carlo.archive, carlo.transport, spaceId, randomness);

  // Bob revokes Alice: she is refused, and nothing she ever knew opens the new key.
  await rotateSpaceKey(bob.archive, bob.transport, spaceId, randomness, { revoke: link.memberId });
  await assert.rejects(owner.channel.pullSpace(), refused(401));
  await assert.rejects(syncSpace(alice, owner.transport, spaceId, randomness), SpaceRevokedError);
  const { rows: keys } = await pool.query(`SELECT key.member_id, key.envelope FROM quadra_space_member_keys AS key
    JOIN quadra_space_members AS member ON member.id = key.member_id WHERE member.space_id = $1 AND key.version = 4`, [spaceId]);
  assert.deepEqual(keys.map(row => row.member_id).sort(), [bob.memberId, carlo.memberId].sort());
  for (const row of keys) {
    for (const known of [link.memberKey, (await alice.spaceLinks())[0].memberKey]) {
      assert.throws(() => openWithPrivateKey(row.envelope, Buffer.from(known, 'hex'), spaceId, { spaceKey: 4, member: row.member_id }));
    }
  }
  await carlo.archive.saveMovement({ id: 'mov-carlo', type: 'expense', date: '2026-12-08', accountId: 'acc-casa',
    amount: { currency: 'EUR', minorUnits: 1000 } }, '', '');
  await assert.rejects(syncSpace(carlo.archive, carlo.transport, spaceId, randomness).then(() => carlo.channel.pushSpace({ id: randomUUID(), expected: 0, envelope: envelope() })),
    refused(403, 'space_read_only'));

  // The database holds envelopes, public keys and digests only.
  const stored = await pool.query(
    `SELECT string_agg(s.envelope::text || coalesce(s.owner_vault::text, ''), '') AS spaces FROM quadra_spaces s WHERE s.id = $1`, [spaceId]);
  const rest = await pool.query(`SELECT
      (SELECT string_agg(coalesce(claim_digest, '') || coalesce(public_key, '') || coalesce(owner_handoff::text, ''), '') FROM quadra_space_members) AS members,
      (SELECT string_agg(envelope::text || coalesce(grant_proof, ''), '') FROM quadra_space_member_keys) AS keys,
      (SELECT string_agg(token_digest, '') FROM quadra_space_credentials) AS credentials`);
  const dump = stored.rows[0].spaces + Object.values(rest.rows[0]).join('');
  for (const plain of ['Casa', 'Alice', 'Bob', 'Supermercato', 'Luce', link.token, bob.token, link.memberKey, bob.memberKey, secondOwner,
    deriveSpaceInvitation(pendingCode).claim]) {
    assert.equal(dump.includes(plain), false, plain);
  }
});
