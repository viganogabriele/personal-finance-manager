import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';

import { largestPartIndex } from '../../domain/ledger/category-parts.ts';
import type { Movement } from '../../domain/ledger/ledger.ts';
import type { SyncEnvelope } from '../../domain/ledger/sync-envelope.ts';
import { backupTables, parseBackup, serializeBackup } from '../local-ledger/backup.ts';
import type { BackupRow, BackupTables } from '../local-ledger/backup.ts';
import { openSyncBytes, sealSyncBytes } from '../local-ledger/sync-encryption.ts';
import type { LedgerArchive } from '../local-ledger/archive.ts';
import { SyncHttpError } from './channel.ts';
import type { SpaceMemberInfo, SpaceSnapshot } from './channel.ts';
import { encodeDeviceToken } from './device-token.ts';
import { mac, newMemberKeyPair, newSigningKeyPair, openWithPrivateKey, proofMessage, publicKeyOf, sameMac, sealToPublicKey, sign, signingPublicKeyOf, verifySignature } from './space-crypto.ts';
import { ArchiveMergeConflict, backupsEqual, mergeArchives, resolveRowConflicts } from './merge.ts';
import type { SpaceLink, SpaceLinkState, SpaceWrite } from './space-link.ts';

/**
 * P8-01 · Shared spaces.
 *
 * A space has its own copy on the owner's server: only the space, its members' labels, the accounts moved into it,
 * their movements and the categories those movements use. It is sealed with a random 256-bit space key; the server keeps
 * that key wrapped once per member, with a member key the server never sees. The personal archive never leaves the
 * device through this channel:
 *
 * - accounts that are not in the space, and their movements, are never extracted;
 * - a transfer between a private account and a space account reaches the space as a plain income or expense on the
 *   space account, with the same id, amount, date and author, without the private account, the note or the tag;
 * - categories travel by name with a canonical look, so each member keeps its own ids, colours and icons;
 * - roles and statuses come from the server, which enforces them; the copy only carries the labels.
 */

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

export type SpaceTransport = {
  pull: () => Promise<SpaceSnapshot>;
  push: (write: SpaceWrite) => Promise<{ revision: number }>;
  /** Deletes the hand-over envelope from the server once its content is stored here. */
  ack?: (input: { handoff: true }) => Promise<unknown>;
  /** Owner: gives a registered member the current space key. */
  grant?: (input: { memberId: string; keyVersion: number; key: SyncEnvelope; proof: string }) => Promise<unknown>;
  /** Owner: a new space key (with a revocation, after a hand-over or after an owner device was lost). */
  rotate?: (input: SpaceRotation) => Promise<{ revision: number }>;
};

export type SpaceRotation = {
  id: string; memberId?: string; expected: number; keyVersion: number; envelope: SyncEnvelope; signature: string; epoch: number;
  keys: { memberId: string; key: SyncEnvelope }[]; publicKey?: string; identity?: string; identitySignature?: string;
};
export type SpaceRandomness = { id: () => string; random: (size: number) => Uint8Array };
type LocalSpaces = Pick<LedgerArchive, 'spaceSyncSnapshot' | 'applySpaceSync' | 'patchSpaceLinkState'>;
const isPrivateTransfer = (row: BackupRow) => typeof row.payload === 'string' && (JSON.parse(row.payload) as { privateTransfer?: unknown }).privateTransfer === true;

function emptyTables(): BackupTables {
  return Object.fromEntries(backupTables.map(table => [table, []])) as unknown as BackupTables;
}


/** The id a category has inside every shared copy: its kind and name, so members can each keep their own. */
export const sharedCategoryId = (type: unknown, name: unknown) => `space-category:${String(type)}:${String(name)}`;

const touches = (row: BackupRow, ids: ReadonlySet<string>) =>
  ids.has(String(row.account_id)) || (row.other_account_id !== null && ids.has(String(row.other_account_id)));

/**
 * Extracts ONLY what belongs to one shared space. Broker import bookkeeping (`broker_imports`, fingerprints of the
 * importer's own files) never does: each member keeps its own. Nothing about other accounts is included: a transfer from or to a
 * private account becomes an income or expense on the space account (see the module comment).
 */
export function extractSharedSpaceBackup(fullBackup: string, spaceId: string): string {
  const source = parseBackup(fullBackup);
  const out = emptyTables();
  out.spaces = source.spaces.filter(row => row.id === spaceId);
  if (out.spaces.length === 0) return serializeBackup(out);
  out.space_members = source.space_members.filter(row => row.space_id === spaceId);
  out.accounts = source.accounts.filter(row => row.space_id === spaceId);
  const accountIds = new Set(out.accounts.map(row => String(row.id)));
  out.securities = source.securities.filter(row => accountIds.has(String(row.account_id)));
  const securityIds = new Set(out.securities.map(row => String(row.id)));
  const categories = new Map(source.categories.map(row => [String(row.id), row]));
  const shared = new Map<string, BackupRow>();
  const share = (id: string) => {
    const category = categories.get(id);
    if (!category) throw new Error('Movement references an unknown category');
    const sharedId = sharedCategoryId(category.type, category.name);
    shared.set(sharedId, { id: sharedId, name: category.name, type: category.type, icon: null, color: null, archived: 0, sort_order: 0 });
    return sharedId;
  };

  for (const row of source.movements) {
    if (!touches(row, accountIds)) continue;
    const movement = JSON.parse(String(row.payload)) as Movement & Record<string, unknown>;
    const common = { revision: row.revision, created_by: row.created_by,
      security_id: row.security_id !== null && securityIds.has(String(row.security_id)) ? row.security_id : null };
    if (movement.type === 'transfer' && !(accountIds.has(movement.fromAccountId) && accountIds.has(movement.toAccountId))) {
      const incoming = accountIds.has(movement.toAccountId);
      // `privateTransfer`: only the author can change it (from its own transfer); other members cannot edit it.
      const projected = {
        id: movement.id, date: movement.date, type: incoming ? 'income' : 'expense',
        accountId: incoming ? movement.toAccountId : movement.fromAccountId,
        amount: incoming ? movement.toAmount : movement.fromAmount, privateTransfer: true,
      };
      out.movements.push({ id: row.id, account_id: projected.accountId, other_account_id: null, category_id: null,
        payload: JSON.stringify(projected), tag: '', ...common, security_id: null });
      continue;
    }
    let payload = movement;
    let categoryId: string | null = null;
    if ((movement.type === 'expense' || movement.type === 'income') && movement.categoryId) {
      const parts = movement.categoryParts?.map(part => ({ ...part, categoryId: share(part.categoryId) }));
      categoryId = parts ? parts[largestPartIndex(parts)]!.categoryId : share(movement.categoryId);
      payload = { ...movement, categoryId, ...(parts ? { categoryParts: parts } : {}) };
    }
    out.movements.push({ ...row, category_id: categoryId, payload: JSON.stringify(payload), ...common });
  }
  out.categories = [...shared.values()];
  return serializeBackup(out);
}

/** Removes rows that point at accounts or movements no longer in the archive (after an account left a space). */
export function pruneDanglingRows(tables: BackupTables) {
  const accounts = new Set(tables.accounts.map(row => String(row.id)));
  const hasAccount = (value: unknown) => accounts.has(String(value));
  tables.movements = tables.movements.filter(row => hasAccount(row.account_id) && (row.other_account_id === null || hasAccount(row.other_account_id)));
  tables.securities = tables.securities.filter(row => hasAccount(row.account_id));
  const securities = new Set(tables.securities.map(row => String(row.id)));
  tables.movements = tables.movements.map(row =>
    row.security_id !== null && !securities.has(String(row.security_id)) ? { ...row, security_id: null } : row);
  const movements = new Set(tables.movements.map(row => String(row.id)));
  const hasMovement = (value: unknown) => movements.has(String(value));
  tables.movement_links = tables.movement_links.filter(row => hasMovement(row.movement_id));
  tables.import_rows = tables.import_rows.map(row =>
    row.movement_id !== null && !hasMovement(row.movement_id) ? { ...row, state: 'undone', movement_id: null } : row);
  tables.reconciliations = tables.reconciliations.filter(row =>
    hasAccount(row.account_id) && (row.movement_id === null || hasMovement(row.movement_id)));
  tables.savings_goals = tables.savings_goals.filter(row => hasAccount(row.account_id));
  const goals = new Set(tables.savings_goals.map(row => String(row.id)));
  tables.savings_allocations = tables.savings_allocations.filter(row => goals.has(String(row.goal_id)) && hasMovement(row.movement_id));
  tables.reimbursement_shares = tables.reimbursement_shares.filter(row => hasMovement(row.expense_id));
  const shares = new Set(tables.reimbursement_shares.map(row => String(row.id)));
  tables.reimbursement_receipts = tables.reimbursement_receipts.filter(row => hasMovement(row.payment_id) && shares.has(String(row.share_id)));
  tables.payment_drafts = tables.payment_drafts.map(row =>
    row.movement_id !== null && !hasMovement(row.movement_id) ? { ...row, status: 'discarded', movement_id: null } : row);
  tables.recurrences = tables.recurrences.filter(row => hasAccount(row.account_id));
  const rules = new Set(tables.recurrences.map(row => String(row.id)));
  tables.occurrence_exceptions = tables.occurrence_exceptions.filter(row => rules.has(String(row.recurrence_id))).map(row =>
    row.movement_id !== null && !hasMovement(row.movement_id) ? { ...row, movement_id: null } : row);
  tables.personal_loans = tables.personal_loans.filter(row => hasAccount(row.account_id) && hasMovement(row.account_id));
  tables.reference_rates = tables.reference_rates.filter(row => hasAccount(row.account_id));
  tables.account_valuations = tables.account_valuations.filter(row => hasAccount(row.account_id));
  tables.forecast_scenarios = tables.forecast_scenarios.filter(row => hasAccount(row.account_id));
  // P8-04: rows already imported from the broker stay with the member who imported them (they never enter the shared
  // copy); here they only lose what no longer exists.
  const securityAccounts = new Map(tables.securities.map(row => [String(row.id), String(row.account_id)]));
  tables.broker_imports = tables.broker_imports.filter(row => hasAccount(row.account_id)).map(row => ({
    ...row,
    security_id: row.security_id !== null && securityAccounts.get(String(row.security_id)) === String(row.account_id) ? row.security_id : null,
    movement_id: row.movement_id !== null && hasMovement(row.movement_id) ? row.movement_id : null,
  }));
}

/**
 * Applies a shared copy to a member's full archive. Accounts outside the space, and every movement that touches one of
 * them (the member's own transfers to or from the space), stay exactly as they are on this device. An account that is
 * no longer in the copy (someone took it out of the space) becomes a private account here, with its history.
 */
export function applySharedSpaceBackup(localFullBackup: string, sharedSpaceBackup: string, spaceId: string, options: { rejoin?: boolean } = {}): string {
  const local = parseBackup(localFullBackup);
  const shared = parseBackup(sharedSpaceBackup);
  if (shared.accounts.some(row => row.space_id !== spaceId) || shared.spaces.some(row => row.id !== spaceId)) {
    throw new Error('The shared copy contains data of another space');
  }
  // An account that is private on this device (or in another space) is never taken into this space from the outside,
  // and nothing on it is replaced or deleted: whoever made it private decides. The next extract leaves it out, so the
  // shared copy drops it again.
  const privateIds = privateAccountIds(local, shared, spaceId, options.rejoin === true);
  const sharedAccounts = shared.accounts.filter(row => !privateIds.has(String(row.id)));
  const sharedMovements = shared.movements.filter(row => !touches(row, privateIds));
  const spaceAccountIds = new Set(sharedAccounts.map(row => String(row.id)));
  // An account that left the space stays here as a private copy, frozen at the last shared state: nothing is deleted.
  const ownAccounts = local.accounts.filter(row => !spaceAccountIds.has(String(row.id)))
    .map(row => row.space_id === spaceId ? { ...row, space_id: null } : row);
  const ownIds = new Set(ownAccounts.map(row => String(row.id)));
  const sharedById = new Map(sharedMovements.map(row => [String(row.id), row]));
  // This person's own transfers stay as they are here; only their author, recorded in the space, is taken when this
  // copy has none (a copy made before the account joined the space), so the next extract does not send it back empty.
  const kept = local.movements.filter(row => !touches(row, spaceAccountIds) || touches(row, ownIds)).map(row => {
    const twin = sharedById.get(String(row.id));
    return twin && row.created_by === null && twin.created_by !== null ? { ...row, created_by: twin.created_by } : row;
  });
  const keptIds = new Set(kept.map(row => String(row.id)));

  const byName = new Map(local.categories.map(row => [JSON.stringify([row.type, row.name]), String(row.id)]));
  const usedIds = new Set(local.categories.map(row => String(row.id)));
  const categoryIds = new Map<string, string>();
  const added: BackupRow[] = [];
  for (const row of shared.categories) {
    const known = byName.get(JSON.stringify([row.type, row.name]));
    if (known) {
      categoryIds.set(String(row.id), known);
      continue;
    }
    let id = String(row.id);
    for (let index = 2; usedIds.has(id); index++) id = `${row.id}:${index}`;
    usedIds.add(id);
    categoryIds.set(String(row.id), id);
    added.push({ ...row, id, icon: null, color: null, archived: 0 });
  }
  const local_ = (id: string) => categoryIds.get(id) ?? id;
  const incoming = sharedMovements.filter(row => !keptIds.has(String(row.id))).map(row => {
    if (row.category_id === null) return row;
    const movement = JSON.parse(String(row.payload)) as Extract<Movement, { type: 'expense' | 'income' }>;
    const payload = {
      ...movement,
      ...(movement.categoryId ? { categoryId: local_(movement.categoryId) } : {}),
      ...(movement.categoryParts ? { categoryParts: movement.categoryParts.map(part => ({ ...part, categoryId: local_(part.categoryId) })) } : {}),
    };
    return { ...row, category_id: local_(String(row.category_id)), payload: JSON.stringify(payload) };
  });

  const merged: BackupTables = {
    ...local,
    spaces: [...local.spaces.filter(row => row.id !== spaceId), ...shared.spaces],
    space_members: [...local.space_members.filter(row => row.space_id !== spaceId), ...shared.space_members],
    accounts: [...ownAccounts, ...sharedAccounts],
    securities: [...local.securities.filter(row => !spaceAccountIds.has(String(row.account_id))),
      ...shared.securities.filter(row => spaceAccountIds.has(String(row.account_id)))],
    categories: [...local.categories, ...added],
    movements: [...kept, ...incoming],
  };
  pruneDanglingRows(merged);
  return serializeBackup(merged);
}

/**
 * Accounts this device keeps out of the space. When it rejoins (no verified base: a new link, or a restored or adopted
 * archive), an account that is private here but shared in the copy is a stale copy and is taken back, unless this
 * device has movements on it that the space never had: then someone made it private on purpose, and it stays so.
 */
function privateAccountIds(local: BackupTables, shared: BackupTables, spaceId: string, rejoin: boolean) {
  const ids = new Set(local.accounts.filter(row => row.space_id !== spaceId).map(row => String(row.id)));
  if (!rejoin) return ids;
  const sharedIds = new Set(shared.movements.map(row => String(row.id)));
  for (const account of shared.accounts) {
    const id = String(account.id);
    if (!ids.has(id)) continue;
    const own = new Set([id]);
    if (local.movements.every(row => !touches(row, own) || sharedIds.has(String(row.id)))) ids.delete(id);
  }
  return ids;
}

/**
 * The shared copy as this device takes part in it: without the accounts that are private here (and what is on them).
 * It is the base of the next merge, so an account kept private here is neither taken in nor removed for the others.
 */
export function visibleSharedCopy(sharedSpaceBackup: string, localFullBackup: string, spaceId: string, rejoin = false) {
  const local = parseBackup(localFullBackup);
  const tables = parseBackup(sharedSpaceBackup);
  const privateIds = privateAccountIds(local, tables, spaceId, rejoin);
  if (!tables.accounts.some(row => privateIds.has(String(row.id)))) return sharedSpaceBackup;
  tables.accounts = tables.accounts.filter(row => !privateIds.has(String(row.id)));
  tables.movements = tables.movements.filter(row => !touches(row, privateIds));
  tables.securities = tables.securities.filter(row => !privateIds.has(String(row.account_id)));
  const used = new Set(tables.movements.flatMap(row => {
    const movement = JSON.parse(String(row.payload)) as Movement;
    return movement.type === 'expense' || movement.type === 'income'
      ? [movement.categoryId, ...(movement.categoryParts ?? []).map(part => part.categoryId)].filter(Boolean) : [];
  }));
  tables.categories = tables.categories.filter(row => used.has(String(row.id)));
  return serializeBackup(tables);
}

/**
 * Roles and statuses come from the server, which enforces them: whatever a member wrote in the copy is replaced, and
 * rows of members the server does not know are dropped. Labels stay as written.
 */
export function normalizeSpaceMembers(spaceBackup: string, spaceId: string, members: readonly SpaceMemberInfo[]) {
  const tables = parseBackup(spaceBackup);
  const server = new Map(members.map(member => [member.id, member]));
  tables.space_members = tables.space_members.filter(row => row.space_id === spaceId && server.has(String(row.member_id))).map(row => {
    const member = server.get(String(row.member_id))!;
    return { ...row, role: member.role, status: member.status === 'expired' ? 'revoked' : member.status };
  });
  return serializeBackup(tables);
}

function sealText(text: string, key: Uint8Array, nonce: Uint8Array, spaceId: string, revision: number): SyncEnvelope {
  const bytes = encoder.encode(text);
  try { return sealSyncBytes(bytes, key, nonce, spaceId, { revision }); }
  finally { bytes.fill(0); }
}

export function sealSharedSpaceBackup(spaceBackup: string, spaceKey: Uint8Array, nonce: Uint8Array, spaceId: string, revision: number) {
  parseBackup(spaceBackup);
  return sealText(spaceBackup, spaceKey, nonce, spaceId, revision);
}

export function openSharedSpaceBackup(snapshot: { id: string; revision: number; envelope: SyncEnvelope }, spaceKey: Uint8Array) {
  const bytes = openSyncBytes(snapshot.envelope, spaceKey, snapshot.id, { revision: snapshot.revision });
  try {
    const backup = decoder.decode(bytes);
    const tables = parseBackup(backup);
    if (tables.spaces.some(row => row.id !== snapshot.id) || tables.accounts.some(row => row.space_id !== snapshot.id)) {
      throw new Error('The shared copy contains data of another space');
    }
    return backup;
  } finally { bytes.fill(0); }
}

/**
 * An invitation code is 256 random bits the owner hands over outside the server (a message, a QR code, in person).
 * Two values come from it: the claim, which the server checks (it stores only its digest), and the invitation secret,
 * which only the owner and the invitee know: the invitee proves its new public key with it, and the owner proves the
 * first space key it grants. The code carries no key: once the invitation is claimed, a copy of the code is useless.
 */
export function deriveSpaceInvitation(code: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(code.trim())) throw new Error('Invalid space invitation');
  const secret = encoder.encode(code.trim());
  try {
    return {
      claim: encodeDeviceToken(hmac(sha256, secret, encoder.encode('quadra-space-claim'))),
      auth: hmac(sha256, secret, encoder.encode('quadra-space-invite-auth')),
    };
  } finally { secret.fill(0); }
}

/**
 * What the invitee sends with its claim: two fresh key pairs of its own (X25519 to receive the space key, Ed25519 to be
 * able to become owner one day). The private keys never leave this device. The registration proof is bound to the
 * space, the member id and the expiry the server announced for this invitation.
 */
export function prepareSpaceClaim(code: string, invitation: { spaceId: string; memberId: string; expiresAt: string }, randomness: SpaceRandomness) {
  const { claim, auth } = deriveSpaceInvitation(code);
  try {
    const pair = newMemberKeyPair(randomness.random);
    const signing = newSigningKeyPair(randomness.random);
    try {
      return {
        claim, publicKey: pair.publicKey, signingKey: signing.publicKey,
        proof: mac(auth, proofMessage.register(invitation.spaceId, invitation.memberId, invitation.expiresAt, pair.publicKey, signing.publicKey)),
        memberKey: bytesToHex(pair.privateKey), signingPrivateKey: bytesToHex(signing.privateKey), inviteAuth: bytesToHex(auth),
      };
    } finally { pair.privateKey.fill(0); signing.privateKey.fill(0); }
  } finally { auth.fill(0); }
}

export class SpaceRevokedError extends Error {
  constructor() { super('Space access revoked'); }
}

/** The member joined, and waits for the owner to check its key and give it the space key. */
export class SpaceAwaitingError extends Error {
  constructor() { super('Waiting for the owner to confirm this member'); }
}

/** An owner device was revoked: members keep their changes here until the owner sets a new key. */
export class SpaceRotationPendingError extends Error {
  constructor() { super('Waiting for the owner to change the space key'); }
}

/** Two members changed the same rows; the member chooses which version to keep (see syncSpace `resolve`). */
export class SpaceConflictError extends Error {
  readonly rows: number;
  constructor(rows: number) {
    super('Concurrent changes to the same rows of the space');
    this.rows = rows;
  }
}

/** This device lacks a member's checked public key, so it cannot give that member a new space key. */
export class MissingMemberKeyError extends Error {
  readonly memberId: string | null;
  constructor(memberId: string | null = null) {
    super('This device does not have the public key of a member');
    this.memberId = memberId;
  }
}

/** This device is owner on the server but does not hold the owner keys (the hand-over or the vault did not reach it). */
export class OwnerKeysMissingError extends Error {
  constructor() { super('This device does not have the owner keys'); }
}

export class SpaceAlreadyJoinedError extends Error {
  constructor() { super('This device is already in this space'); }
}

export class UnverifiedSpaceKeyError extends Error {
  constructor(reason: string) { super(`Unverified space key: ${reason}`); }
}

export function memberKeyOf(link: Pick<SpaceLink, 'memberKey'>) {
  if (!link.memberKey || !/^[0-9a-f]{64}$/.test(link.memberKey)) throw new Error('This device is not linked to the space');
  return hexToBytes(link.memberKey);
}

const equalBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((value, index) => value === b[index]);
type Pinned = NonNullable<SpaceLinkState['ownerChain']>;

/**
 * The owner identities this member accepts: the one it pinned (at its first grant, or the last one it checked), then
 * each newer one only if the previous identity signed it. A chain the server rewrote, or a link with a bad signature,
 * stops the sync.
 */
function verifiedOwnerChain(server: SpaceSnapshot, pinned: Pinned | null | undefined) {
  const identities = new Map<number, string>();
  if (!pinned) return { identities, pinned: null };
  identities.set(pinned.epoch, pinned.identity);
  let current = pinned;
  for (const entry of [...server.ownerChain].sort((a, b) => a.epoch - b.epoch)) {
    if (entry.epoch < current.epoch) continue;
    if (entry.epoch === current.epoch) {
      if (entry.identity !== current.identity) throw new UnverifiedSpaceKeyError('owner identity changed');
      continue;
    }
    if (entry.epoch !== current.epoch + 1
        || !verifySignature(current.identity, proofMessage.owner(server.id, entry.epoch, entry.memberId, entry.identity), entry.signature)) {
      throw new UnverifiedSpaceKeyError('owner identity not signed by the previous one');
    }
    current = { epoch: entry.epoch, memberId: entry.memberId, identity: entry.identity };
    identities.set(current.epoch, current.identity);
  }
  return { identities, pinned: current };
}

/**
 * The current space key, accepted only if the pinned owner identity vouches for it: the first grant is proven with the
 * invitation secret (which also names the owner identity to pin), every newer key is signed by the owner identity of
 * its epoch, and epochs never go back. Knowing an older key (a revoked member does) is not enough to slip in a new one.
 */
function trustedSpaceKey(server: SpaceSnapshot, link: SpaceLink, privateKey: Uint8Array) {
  const scope = (version: number) => ({ spaceKey: version, member: link.memberId });
  const keys = [...server.keys].sort((a, b) => a.version - b.version);
  let known = link.state.spaceKey ? { version: link.state.spaceKey.version, key: hexToBytes(link.state.spaceKey.key) } : null;
  let pinned: Pinned | null = link.state.ownerChain ?? null;
  if (known && known.version > server.keyVersion) throw new UnverifiedSpaceKeyError('previous key version');
  if (!known || !pinned) {
    const first = keys[0];
    if (!first) throw new SpaceAwaitingError();
    if (!link.state.inviteAuth || !first.grantProof) throw new UnverifiedSpaceKeyError('missing grant proof');
    const key = openWithPrivateKey(first.envelope, privateKey, link.spaceId, scope(first.version));
    const auth = hexToBytes(link.state.inviteAuth);
    try {
      // The grant names the owner identity; the invitation secret proves it, so the server cannot swap it.
      const named = server.ownerChain.find(entry => sameMac(mac(auth, proofMessage.grant(link.spaceId, link.memberId, first.version, key, entry.epoch, entry.identity)),
        first.grantProof));
      if (!named) throw new UnverifiedSpaceKeyError('grant proof');
      pinned = { epoch: named.epoch, memberId: named.memberId, identity: named.identity };
    } finally { auth.fill(0); }
    known = { version: first.version, key };
  }
  const chain = verifiedOwnerChain(server, pinned);
  let epoch = pinned.epoch;
  for (const entry of keys) {
    if (entry.version < known.version) continue;
    const key = openWithPrivateKey(entry.envelope, privateKey, link.spaceId, scope(entry.version));
    if (entry.version === known.version) {
      if (!equalBytes(key, known.key)) throw new UnverifiedSpaceKeyError('different key for a known version');
      continue;
    }
    const proof = server.proofs[String(entry.version)];
    const identity = proof && chain.identities.get(proof.epoch);
    if (!proof || !identity || proof.epoch < epoch
        || !verifySignature(identity, proofMessage.rotate(link.spaceId, entry.version, key, proof.epoch), proof.signature)) {
      throw new UnverifiedSpaceKeyError('rotation not signed by the owner');
    }
    epoch = proof.epoch;
    known = { version: entry.version, key };
  }
  if (known.version !== server.keyVersion) throw new SpaceAwaitingError();
  return { ...known, chain };
}

/**
 * The owner's private keys in use: after a lost response to an owner key replacement, the new ones (kept aside before
 * sending) are taken as soon as the server shows the new public key.
 */
function ownerKeysInUse(server: SpaceSnapshot, link: SpaceLink) {
  const pending = link.state.pendingOwnerKey;
  if (pending && link.state.pendingSigningKey && server.role === 'owner' && server.publicKeys?.[link.memberId] === publicKeyOf(hexToBytes(pending))) {
    return { memberKey: pending, signingKey: link.state.pendingSigningKey };
  }
  if (!link.memberKey) throw new Error('This device is not linked to the space');
  return { memberKey: link.memberKey, signingKey: link.state.signingKey };
}

async function readServer(transport: SpaceTransport, link: SpaceLink) {
  let server: SpaceSnapshot;
  try {
    server = await transport.pull();
  } catch (error) {
    if (error instanceof SyncHttpError && error.status === 401) throw new SpaceRevokedError();
    throw error;
  }
  if (server.id !== link.spaceId || server.memberId !== link.memberId) throw new Error('Unexpected space');
  if (server.revision < link.state.revision) throw new Error('The server returned a previous space revision');
  const { memberKey, signingKey } = ownerKeysInUse(server, link);
  const privateKey = memberKeyOf({ memberKey });
  try {
    const trusted = trustedSpaceKey(server, link, privateKey);
    try {
      const remote = normalizeSpaceMembers(openSharedSpaceBackup(server, trusted.key), link.spaceId, server.members);
      return { server, key: trusted.key, remote, memberKey, signingKey, ownerChain: trusted.chain,
        spaceKey: { version: trusted.version, key: bytesToHex(trusted.key) } };
    } catch (error) {
      trusted.key.fill(0);
      throw error;
    }
  } finally { privateKey.fill(0); }
}

type MemberKeys = NonNullable<SpaceLinkState['members']>;

/** Members' public keys handed over by the previous owner, sealed to this member and signed by the previous identity. */
function receiveHandoff(server: SpaceSnapshot, link: SpaceLink, memberKey: string, chain: ReturnType<typeof verifiedOwnerChain>) {
  if (server.role !== 'owner' || !server.handoff) return null;
  const privateKey = memberKeyOf({ memberKey });
  try {
    const bytes = openWithPrivateKey(server.handoff, privateKey, server.id, 'space-handoff');
    try {
      const { members, epoch, signature } = JSON.parse(decoder.decode(bytes)) as { members: MemberKeys; epoch: number; signature: string };
      const identity = chain.identities.get(epoch);
      if (!identity || !verifySignature(identity, proofMessage.handoff(server.id, epoch, JSON.stringify(members)), signature)) {
        throw new UnverifiedSpaceKeyError('hand-over not signed by the previous owner');
      }
      return Object.fromEntries(Object.entries(members).filter(([id, value]) => id !== link.memberId
        && /^[0-9a-f]{64}$/.test(value?.box) && /^[0-9a-f]{64}$/.test(value?.sign)));
    } finally { bytes.fill(0); }
  } finally { privateKey.fill(0); }
}

/**
 * Owner: members that registered with a pending invitation of this device get the current space key, once their
 * registration proof checks out with the invitation secret. The grant proof names this owner's identity, which the new
 * member pins. Their public keys are stored before the grant is sent.
 */
async function grantPending(archive: LocalSpaces, transport: SpaceTransport, link: SpaceLink, server: SpaceSnapshot, key: Uint8Array,
  randomness: SpaceRandomness, pinned: Pinned | null) {
  let granted = false;
  // After a lost owner device, invitation secrets may be in the wrong hands: no grants until the rotation (which ends
  // pending invitations anyway).
  if (server.role !== 'owner' || !transport.grant || !pinned || server.rotationRequired === 'device') return granted;
  let members = { ...link.state.members };
  let invites = { ...link.state.invites };
  for (const pending of server.pending ?? []) {
    const authHex = invites[pending.memberId];
    if (!authHex || !pending.expiresAt) continue;
    const auth = hexToBytes(authHex);
    try {
      if (!sameMac(mac(auth, proofMessage.register(link.spaceId, pending.memberId, pending.expiresAt, pending.publicKey, pending.signingKey)), pending.proof)) continue;
      members = { ...members, [pending.memberId]: { box: pending.publicKey, sign: pending.signingKey } };
      await archive.patchSpaceLinkState(link.spaceId, { members });
      await transport.grant({
        memberId: pending.memberId, keyVersion: server.keyVersion,
        key: sealToPublicKey(key, pending.publicKey, randomness.random, link.spaceId, { spaceKey: server.keyVersion, member: pending.memberId }),
        proof: mac(auth, proofMessage.grant(link.spaceId, pending.memberId, server.keyVersion, key, pinned.epoch, pinned.identity)),
      });
      const { [pending.memberId]: _granted, ...rest } = invites;
      invites = rest;
      await archive.patchSpaceLinkState(link.spaceId, { invites });
      granted = true;
    } finally { auth.fill(0); }
  }
  return granted;
}

/**
 * Transfers between another member's private account and the space reach this device as rows marked
 * `privateTransfer`: only their author changes them. Whatever this device did to them (an edit, a deletion) is replaced
 * by the server's version before merging, so the author's next sync cannot silently undo it either. This device's own
 * transfers are untouched: their rows come from its transfers.
 */
export function protectForeignTransfers(localSlice: string, remote: string, localFullBackup: string) {
  const own = new Set(parseBackup(localFullBackup).movements.filter(row => (JSON.parse(String(row.payload)) as Movement).type === 'transfer')
    .map(row => String(row.id)));
  const local = parseBackup(localSlice);
  const server = parseBackup(remote);
  // Rows on an account this device took out of the space leave with it.
  const accounts = new Set(local.accounts.map(row => String(row.id)));
  const foreign = server.movements.filter(row => !own.has(String(row.id)) && isPrivateTransfer(row) && accounts.has(String(row.account_id)));
  const foreignIds = new Set(foreign.map(row => String(row.id)));
  const before = local.movements.length;
  local.movements = [
    ...local.movements.filter(row => own.has(String(row.id)) || (!foreignIds.has(String(row.id)) && !isPrivateTransfer(row))),
    ...foreign,
  ];
  const changed = before !== local.movements.length || foreign.length > 0;
  if (!changed) return localSlice;
  // Categories of the restored rows come from the server copy.
  const categories = new Set(local.categories.map(row => String(row.id)));
  local.categories.push(...server.categories.filter(row => !categories.has(String(row.id))
    && local.movements.some(movement => movement.category_id === row.id)));
  return serializeBackup(local);
}

export type SpaceSyncOptions = {
  /** After a conflict: keep this device's version of the conflicting rows ('mine') or the server's ('server'). */
  resolve?: 'mine' | 'server';
};

/**
 * Syncs one shared space, with the same pattern as the personal sync: three-way merge from the last verified copy, a
 * sealed write kept until its receipt arrives (retried as is after a lost response), and an optimistic local write.
 * A viewer only receives: its local edits to the space are replaced by the server copy. When two members changed the
 * same rows, the sync stops with SpaceConflictError and records the conflict until the member chooses a side.
 * The owner also grants the space key to new members and, after a hand-over, rotates it.
 */
export async function syncSpace(archive: LocalSpaces, transport: SpaceTransport, spaceId: string, randomness: SpaceRandomness,
  options: SpaceSyncOptions = {}): Promise<{ revision: number; role: SpaceSnapshot['role']; anchored?: boolean; rotationRequired?: 'transfer' | 'device' | null }> {
  for (let retry = 0; retry < 12; retry++) {
    const local = await archive.spaceSyncSnapshot(spaceId);
    const { link } = local;
    const state = link.state;
    const syncedAt = new Date().toISOString();
    if (state.attempt) {
      const { write, local: before, merged } = state.attempt;
      let receipt: { revision: number };
      try {
        receipt = await transport.push(write);
      } catch (error) {
        if (error instanceof SyncHttpError && error.status === 401) {
          await archive.applySpaceSync(local, { ...state, problem: 'revoked' });
          throw new SpaceRevokedError();
        }
        if (error instanceof SyncHttpError && error.status === 409 && error.code === 'space_rotation_pending') {
          // A lost owner device may know the current key: the change stays here until the owner sets a new key.
          await archive.applySpaceSync(local, { ...state, attempt: null, rotationPending: true });
          throw new SpaceRotationPendingError();
        }
        if (!(error instanceof SyncHttpError && ((error.status === 409 && error.code === 'archive_changed') || error.status === 403))) throw error;
        // Someone wrote first, or this member can no longer write: read the server copy again.
        await archive.applySpaceSync(local, { ...state, attempt: null });
        continue;
      }
      if (receipt.revision !== write.expected + 1) throw new Error('Invalid space sync receipt');
      const done = { ...state, revision: receipt.revision, base: visibleSharedCopy(merged, local.backup, spaceId), attempt: null, problem: null,
        conflict: null, lastError: null, syncedAt };
      let current: string;
      try {
        current = mergeArchives(before, extractSharedSpaceBackup(local.backup, spaceId), merged);
      } catch (error) {
        if (!(error instanceof ArchiveMergeConflict)) throw error;
        // This device changed the same rows again while the write was on its way: the next round reports the conflict.
        await archive.applySpaceSync(local, done);
        continue;
      }
      await archive.applySpaceSync(local, done, applySharedSpaceBackup(local.backup, current, spaceId));
      continue;
    }

    let read: Awaited<ReturnType<typeof readServer>>;
    try {
      read = await readServer(transport, link);
    } catch (error) {
      if (error instanceof SpaceRevokedError && state.problem !== 'revoked') await archive.applySpaceSync(local, { ...state, problem: 'revoked' });
      if (error instanceof SpaceAwaitingError && !state.awaiting) await archive.patchSpaceLinkState(spaceId, { awaiting: true });
      throw error;
    }
    const { server, key, remote, memberKey, signingKey, spaceKey, ownerChain } = read;
    try {
      // New members got the key: read everything again from the updated link.
      if (await grantPending(archive, transport, link, server, key, randomness, ownerChain.pinned)) continue;
      const handoff = receiveHandoff(server, link, memberKey, ownerChain);
      const replaced = memberKey !== link.memberKey;
      const keysState: Partial<SpaceLinkState> = {
        spaceKey, ownerChain: ownerChain.pinned ?? undefined, inviteAuth: undefined, awaiting: false,
        pendingOwnerKey: replaced ? undefined : state.pendingOwnerKey, pendingSigningKey: replaced ? undefined : state.pendingSigningKey,
        signingKey, members: handoff ? { ...state.members, ...handoff } : state.members, invites: state.invites,
        // Persisted even when the sync stops on a conflict: the screen shows both, and the rotation runs once it is solved.
        rotationRequired: server.rotationRequired ?? null, rotationPending: server.rotationPending,
      };
      const localSlice = protectForeignTransfers(extractSharedSpaceBackup(local.backup, spaceId), remote, local.backup);
      let merged: string;
      if (server.role === 'viewer' || state.base === null) {
        // Without a verified base (a new member, or after the local archive was replaced by a restore or by adopting the
        // personal server copy) the space copy is adopted as it is: an old local copy never overwrites the others.
        merged = remote;
      } else {
        let mine = localSlice;
        let theirs = remote;
        if (options.resolve) {
          ({ device: mine, server: theirs } = resolveRowConflicts(state.base, localSlice, remote, options.resolve === 'mine' ? 'device' : 'server'));
        }
        try {
          merged = mergeArchives(state.base, mine, theirs);
        } catch (error) {
          if (!(error instanceof ArchiveMergeConflict)) throw error;
          if (options.resolve === 'server') {
            // The rows alone did not reconcile: the server copy is kept as it is, as the member chose.
            merged = remote;
          } else {
            const { rows } = resolveRowConflicts(state.base, localSlice, remote, 'server');
            await archive.applySpaceSync(local, { ...state, ...keysState, conflict: { rows, at: syncedAt } }, local.backup, memberKey);
            throw new SpaceConflictError(rows);
          }
        }
      }
      const settled = { ...state, ...keysState, revision: server.revision, problem: null, conflict: null, lastError: null, syncedAt,
        anchored: server.anchored };
      if (backupsEqual(merged, remote)) {
        const rejoin = state.base === null;
        const done = await archive.applySpaceSync(local, { ...settled, base: visibleSharedCopy(remote, local.backup, spaceId, rejoin), attempt: null },
          applySharedSpaceBackup(local.backup, remote, spaceId, { rejoin }), memberKey);
        // The hand-over is deleted from the server only once its keys are stored here.
        if (!done) continue;
        if (handoff && transport.ack) await transport.ack({ handoff: true });
        if (server.rotationRequired === 'transfer' && transport.rotate) {
          // A new owner rotates the key first: the previous owner keeps editor access, with the new key.
          await rotateSpaceKey(archive, transport, spaceId, randomness);
          continue;
        }
        return { revision: server.revision, role: server.role, anchored: server.anchored, rotationRequired: server.rotationRequired ?? null };
      }
      const write = {
        id: randomness.id(), expected: server.revision,
        envelope: sealSharedSpaceBackup(merged, key, randomness.random(12), spaceId, server.revision + 1),
      };
      if (!await archive.applySpaceSync(local, { ...state, ...keysState, conflict: null, attempt: { local: localSlice, merged, write } },
        local.backup, memberKey)) continue;
      if (handoff && transport.ack) await transport.ack({ handoff: true });
      options = {};
    } finally { key.fill(0); }
  }
  throw new Error('The space kept changing. Retry sync.');
}

/** The initial shared copy of a new space: only the space and its owner. */
export function newSpaceBackup(space: { id: string; name: string; createdAt: string }, owner: { memberId: string; label: string }) {
  const tables = emptyTables();
  tables.spaces = [{ id: space.id, name: space.name, kind: 'shared', created_at: space.createdAt, archived: 0 }];
  tables.space_members = [{ space_id: space.id, member_id: owner.memberId, label: owner.label, role: 'owner', status: 'active', created_at: space.createdAt }];
  return serializeBackup(tables);
}

/**
 * What the owner's devices share through the server, sealed with a key only the owner's personal archive has: the
 * owner's private keys (X25519 and the Ed25519 identity), the last space key and owner identity it checked, the members'
 * checked public keys and pending invitation secrets.
 */
export type OwnerVault = {
  memberId: string; memberKey: string; signingKey?: string; spaceKey?: { version: number; key: string }; ownerChain?: Pinned;
  members: MemberKeys; invites: Record<string, string>;
};

function ownerVaultKey(archiveKey: Uint8Array, spaceId: string) {
  if (archiveKey.length !== 32) throw new Error('A sync key must have 256 bits');
  return hmac(sha256, archiveKey, encoder.encode(`quadra-space-owner-vault:${spaceId}`));
}

export function sealOwnerVault(vault: OwnerVault, archiveKey: Uint8Array, nonce: Uint8Array, spaceId: string) {
  const key = ownerVaultKey(archiveKey, spaceId);
  const bytes = encoder.encode(JSON.stringify(vault));
  try { return sealSyncBytes(bytes, key, nonce, spaceId, 'space-owner'); }
  finally { key.fill(0); bytes.fill(0); }
}

export function openOwnerVault(envelope: SyncEnvelope, archiveKey: Uint8Array, spaceId: string): OwnerVault {
  const key = ownerVaultKey(archiveKey, spaceId);
  try {
    const bytes = openSyncBytes(envelope, key, spaceId, 'space-owner');
    try {
      const vault = JSON.parse(decoder.decode(bytes)) as OwnerVault;
      if (typeof vault.memberId !== 'string' || !/^[0-9a-f]{64}$/.test(vault.memberKey) || !vault.members || !vault.invites) {
        throw new Error('Invalid owner vault');
      }
      return vault;
    } finally { bytes.fill(0); }
  } finally { key.fill(0); }
}

/**
 * Two copies of the owner secrets (the sealed vault on the server, this device's link) put together without going back:
 * the private key the server currently knows, the newest checked space key and, above all, the highest owner identity
 * this device checked. A server replaying an older vault cannot lower the pinned identity.
 */
export function mergeOwnerSecrets(candidates: OwnerVault[], publishedBox: string | undefined): OwnerVault {
  const current = candidates.find(item => publicKeyOf(hexToBytes(item.memberKey)) === publishedBox) ?? candidates[0]!;
  const spaceKey = candidates.map(item => item.spaceKey).filter(Boolean).sort((a, b) => b!.version - a!.version)[0];
  const ownerChain = candidates.map(item => item.ownerChain).filter(Boolean).sort((a, b) => b!.epoch - a!.epoch)[0];
  const signer = candidates.find(item => item.signingKey && ownerChain && signingPublicKeyOf(hexToBytes(item.signingKey)) === ownerChain.identity);
  return {
    memberId: current.memberId, memberKey: current.memberKey, signingKey: signer?.signingKey ?? current.signingKey, ownerChain, spaceKey,
    members: Object.assign({}, ...candidates.map(item => item.members)),
    invites: Object.assign({}, ...candidates.map(item => item.invites)),
  };
}

/** The owner secrets a link holds, for the vault. */
export function vaultOf(link: SpaceLink): OwnerVault | null {
  if (!link.memberKey) return null;
  return { memberId: link.memberId, memberKey: link.memberKey, signingKey: link.state.signingKey, spaceKey: link.state.spaceKey,
    ownerChain: link.state.ownerChain, members: { ...link.state.members }, invites: { ...link.state.invites } };
}

/** Everything the owner sends to create a space on the server, and the link this device keeps. */
export function prepareSpaceCreation(input: { name: string; ownerLabel: string; origin: string; createdAt: string; archiveKey: Uint8Array },
  randomness: SpaceRandomness) {
  const spaceId = randomness.id();
  const memberId = randomness.id();
  const token = encodeDeviceToken(randomness.random(32));
  const pair = newMemberKeyPair(randomness.random);
  const signing = newSigningKeyPair(randomness.random);
  const spaceKey = randomness.random(32);
  try {
    const base = newSpaceBackup({ id: spaceId, name: input.name.trim(), createdAt: input.createdAt }, { memberId, label: input.ownerLabel.trim() });
    const link: SpaceLink = { spaceId, memberId, origin: input.origin, token, memberKey: bytesToHex(pair.privateKey),
      state: { revision: 0, base, attempt: null, spaceKey: { version: 1, key: bytesToHex(spaceKey) },
        signingKey: bytesToHex(signing.privateKey), ownerChain: { epoch: 0, memberId, identity: signing.publicKey },
        members: { [memberId]: { box: pair.publicKey, sign: signing.publicKey } }, invites: {}, problem: null, syncedAt: input.createdAt } };
    const request = {
      id: spaceId, memberId, token, publicKey: pair.publicKey, signingKey: signing.publicKey,
      envelope: sealSharedSpaceBackup(base, spaceKey, randomness.random(12), spaceId, 0),
      key: sealToPublicKey(spaceKey, pair.publicKey, randomness.random, spaceId, { spaceKey: 1, member: memberId }),
      vault: sealOwnerVault(vaultOf(link)!, input.archiveKey, randomness.random(12), spaceId),
    };
    return { request, link };
  } finally {
    pair.privateKey.fill(0);
    signing.privateKey.fill(0);
    spaceKey.fill(0);
  }
}

/**
 * The owner prepares an invitation: a fresh code and member id. The invitation secret stays on the owner's devices
 * (this link and the owner vault) until the member registered and got the space key.
 */
export function prepareSpaceInvitation(randomness: SpaceRandomness) {
  const code = encodeDeviceToken(randomness.random(32));
  const { claim, auth } = deriveSpaceInvitation(code);
  try {
    return { code, memberId: randomness.id(), claim, auth: bytesToHex(auth) };
  } finally { auth.fill(0); }
}

/**
 * Ownership hand-over: this owner signs the new owner's identity (its checked Ed25519 key), and hands over the members'
 * checked public keys, sealed to the new owner and signed too. Members accept the new owner only through that
 * signature; the server cannot name another one.
 */
export function prepareOwnershipTransfer(link: SpaceLink, target: string, randomness: SpaceRandomness) {
  const recipient = link.state.members?.[target];
  const pinned = link.state.ownerChain;
  if (!link.memberKey || !link.state.signingKey || !pinned) throw new OwnerKeysMissingError();
  if (!recipient) throw new MissingMemberKeyError(target);
  const members = { ...link.state.members, [link.memberId]: { box: publicKeyOf(hexToBytes(link.memberKey)), sign: pinned.identity } };
  const payload = JSON.stringify(members);
  const bytes = encoder.encode(JSON.stringify({ members, epoch: pinned.epoch,
    signature: sign(link.state.signingKey, proofMessage.handoff(link.spaceId, pinned.epoch, payload)) }));
  try {
    return {
      memberId: target,
      handoff: sealToPublicKey(bytes, recipient.box, randomness.random, link.spaceId, 'space-handoff'),
      identitySignature: sign(link.state.signingKey, proofMessage.owner(link.spaceId, pinned.epoch + 1, target, recipient.sign)),
    };
  } finally { bytes.fill(0); }
}

/**
 * A new space key: the copy sealed with it, the owner identity's signature, and the key sealed to the public key of
 * every member that keeps access (a revoked member is left out). With `replaceOwnerKey` the owner also gets new key
 * pairs (box and identity), kept aside on this device before anything is sent; the previous identity signs the new
 * one. The caller syncs first, so nothing local is pending.
 */
export async function prepareSpaceRotation(archive: LocalSpaces, transport: SpaceTransport, spaceId: string, randomness: SpaceRandomness,
  options: { revoke?: string; replaceOwnerKey?: boolean } = {}) {
  let local = await archive.spaceSyncSnapshot(spaceId);
  if (local.link.state.attempt) throw new Error('Sync the space before changing its key');
  let pair: ReturnType<typeof newMemberKeyPair> | null = null;
  let signing: ReturnType<typeof newSigningKeyPair> | null = null;
  if (options.replaceOwnerKey) {
    pair = newMemberKeyPair(randomness.random);
    signing = newSigningKeyPair(randomness.random);
    await archive.patchSpaceLinkState(spaceId, { pendingOwnerKey: bytesToHex(pair.privateKey), pendingSigningKey: bytesToHex(signing.privateKey) });
    local = await archive.spaceSyncSnapshot(spaceId);
  }
  const { link } = local;
  const { server, key, remote, signingKey, ownerChain } = await readServer(transport, link);
  try {
    if (server.role !== 'owner') throw new SyncHttpError(403, 'space_owner_required');
    const pinned = ownerChain.pinned;
    if (!signingKey || !pinned || pinned.memberId !== link.memberId || signingPublicKeyOf(hexToBytes(signingKey)) !== pinned.identity) {
      throw new OwnerKeysMissingError();
    }
    const target = options.revoke;
    if (target && (target === link.memberId || !server.members.some(member => member.id === target && member.status !== 'revoked'))) {
      throw new Error('Unknown member');
    }
    // Roles and statuses may have changed on the server since the last sync; anything else must already be there.
    if (!backupsEqual(normalizeSpaceMembers(protectForeignTransfers(extractSharedSpaceBackup(local.backup, spaceId), remote, local.backup),
      spaceId, server.members), visibleSharedCopy(remote, local.backup, spaceId))) {
      throw new Error('Sync the space before changing its key');
    }
    const tables = parseBackup(remote);
    if (target) tables.space_members = tables.space_members.map(row => row.member_id === target ? { ...row, status: 'revoked' } : row);
    const next = serializeBackup(tables);
    const nextKey = randomness.random(32);
    const version = server.keyVersion + 1;
    const ownBox = pair ? pair.publicKey : publicKeyOf(hexToBytes(link.memberKey!));
    const epoch = signing ? pinned.epoch + 1 : pinned.epoch;
    const signerKey = signing ? bytesToHex(signing.privateKey) : signingKey;
    const identity = signing ? signing.publicKey : pinned.identity;
    try {
      const keys = server.members.filter(member => member.status === 'active' && member.granted && member.id !== target).map(member => {
        const recipient = member.id === link.memberId ? ownBox : link.state.members?.[member.id]?.box;
        if (!recipient) throw new MissingMemberKeyError(member.id);
        return { memberId: member.id, key: sealToPublicKey(nextKey, recipient, randomness.random, spaceId, { spaceKey: version, member: member.id }) };
      });
      const request: SpaceRotation = {
        id: randomness.id(), ...(target ? { memberId: target } : {}), expected: server.revision, keyVersion: version, keys, epoch,
        signature: sign(signerKey, proofMessage.rotate(spaceId, version, nextKey, epoch)),
        envelope: sealSharedSpaceBackup(next, nextKey, randomness.random(12), spaceId, server.revision + 1),
        ...(pair && signing ? {
          publicKey: pair.publicKey, identity: signing.publicKey,
          identitySignature: sign(signingKey, proofMessage.owner(spaceId, epoch, link.memberId, signing.publicKey)),
        } : {}),
      };
      const { [target ?? '']: _revoked, ...members } = { ...link.state.members, [link.memberId]: { box: ownBox, sign: identity } };
      const state: SpaceLinkState = {
        ...link.state, revision: server.revision + 1, base: visibleSharedCopy(next, local.backup, spaceId), attempt: null, spaceKey: { version, key: bytesToHex(nextKey) },
        signingKey: signerKey, ownerChain: { epoch, memberId: link.memberId, identity },
        members, invites: pair ? {} : link.state.invites, pendingOwnerKey: undefined, pendingSigningKey: undefined, rotationRequired: null,
        problem: null, conflict: null, lastError: null, syncedAt: new Date().toISOString(),
      };
      return { local, request, next, state, memberKey: pair ? bytesToHex(pair.privateKey) : link.memberKey! };
    } finally { nextKey.fill(0); }
  } finally {
    key.fill(0);
    pair?.privateKey.fill(0);
    signing?.privateKey.fill(0);
  }
}

/** Prepares, sends and stores a key rotation. If something changed locally meanwhile, the next sync reads it back. */
export async function rotateSpaceKey(archive: LocalSpaces, transport: SpaceTransport, spaceId: string, randomness: SpaceRandomness,
  options: { revoke?: string; replaceOwnerKey?: boolean } = {}) {
  if (!transport.rotate) throw new Error('Rotation unavailable');
  const { local, request, next, state, memberKey } = await prepareSpaceRotation(archive, transport, spaceId, randomness, options);
  const { revision } = await transport.rotate(request);
  if (revision !== request.expected + 1) throw new Error('Invalid rotation receipt');
  if (!await archive.applySpaceSync(local, { ...state, revision }, applySharedSpaceBackup(local.backup, next, spaceId), memberKey)) {
    // The local archive changed meanwhile: keep the keys, and let the next sync bring the copy.
    await archive.patchSpaceLinkState(spaceId, { spaceKey: state.spaceKey, members: state.members, invites: state.invites, ownerChain: state.ownerChain,
      signingKey: state.signingKey, pendingOwnerKey: options.replaceOwnerKey ? memberKey : undefined,
      pendingSigningKey: options.replaceOwnerKey ? state.signingKey : undefined, rotationRequired: null });
  }
  return revision;
}
