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
  /** Deletes a one-time envelope from the server once its content is stored here. */
  ack?: (input: { invite?: true; handoff?: true }) => Promise<unknown>;
};
export type SpaceRandomness = { id: () => string; random: (size: number) => Uint8Array };
type LocalSpaces = Pick<LedgerArchive, 'spaceSyncSnapshot' | 'applySpaceSync'>;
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
export function applySharedSpaceBackup(localFullBackup: string, sharedSpaceBackup: string, spaceId: string): string {
  const local = parseBackup(localFullBackup);
  const shared = parseBackup(sharedSpaceBackup);
  if (shared.accounts.some(row => row.space_id !== spaceId) || shared.spaces.some(row => row.id !== spaceId)) {
    throw new Error('The shared copy contains data of another space');
  }
  const spaceAccountIds = new Set(shared.accounts.map(row => String(row.id)));
  // An account that left the space stays here as a private copy, frozen at the last shared state: nothing is deleted.
  const ownAccounts = local.accounts.filter(row => !spaceAccountIds.has(String(row.id)))
    .map(row => row.space_id === spaceId ? { ...row, space_id: null } : row);
  const ownIds = new Set(ownAccounts.map(row => String(row.id)));
  const kept = local.movements.filter(row => !touches(row, spaceAccountIds) || touches(row, ownIds));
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
  const incoming = shared.movements.filter(row => !keptIds.has(String(row.id))).map(row => {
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
    accounts: [...ownAccounts, ...shared.accounts],
    securities: [...local.securities.filter(row => !spaceAccountIds.has(String(row.account_id))), ...shared.securities],
    categories: [...local.categories, ...added],
    movements: [...kept, ...incoming],
  };
  pruneDanglingRows(merged);
  return serializeBackup(merged);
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

/** The space key wrapped for one member at one key version (the server stores only this). */
export function wrapSpaceKey(spaceKey: Uint8Array, memberKey: Uint8Array, nonce: Uint8Array, spaceId: string, version: number, memberId: string) {
  return sealSyncBytes(spaceKey, memberKey, nonce, spaceId, { spaceKey: version, member: memberId });
}

export function unwrapSpaceKey(snapshot: Pick<SpaceSnapshot, 'id' | 'key' | 'keyVersion' | 'memberId'>, memberKey: Uint8Array) {
  const key = openSyncBytes(snapshot.key, memberKey, snapshot.id, { spaceKey: snapshot.keyVersion, member: snapshot.memberId });
  if (key.length !== 32) throw new Error('Invalid space key');
  return key;
}

/**
 * An invitation code is 256 random bits the owner hands over outside the server (a message, a QR code, in person).
 * Two values come from it: the claim, which the server checks (it stores only its digest), and the invitation key,
 * which opens the one-time envelope holding the new member's random member key. The server never sees the code or the
 * invitation key, and deletes the envelope once the member confirms it: a code read later (a log, a screenshot) opens
 * nothing.
 */
export function deriveSpaceInvitation(code: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(code.trim())) throw new Error('Invalid space invitation');
  const secret = encoder.encode(code.trim());
  try {
    return {
      claim: encodeDeviceToken(hmac(sha256, secret, encoder.encode('quadra-space-claim'))),
      inviteKey: hmac(sha256, secret, encoder.encode('quadra-space-invite')),
    };
  } finally { secret.fill(0); }
}

/** Opens the one-time envelope of an invitation: the member key of the new member. */
export function openSpaceInvitation(code: string, spaceId: string, invite: SyncEnvelope) {
  const { inviteKey } = deriveSpaceInvitation(code);
  try {
    const memberKey = openSyncBytes(invite, inviteKey, spaceId, 'space-invite');
    if (memberKey.length !== 32) throw new Error('Invalid space invitation');
    return memberKey;
  } finally { inviteKey.fill(0); }
}

export class SpaceRevokedError extends Error {
  constructor() { super('Space access revoked'); }
}

/** Two members changed the same rows; the member chooses which version to keep (see syncSpace `resolve`). */
export class SpaceConflictError extends Error {
  readonly rows: number;
  constructor(rows: number) {
    super('Concurrent changes to the same rows of the space');
    this.rows = rows;
  }
}

export function memberKeyOf(link: SpaceLink) {
  if (!link.memberKey || !/^[0-9a-f]{64}$/.test(link.memberKey)) throw new Error('This device is not linked to the space');
  return hexToBytes(link.memberKey);
}

/** Member keys handed over by the previous owner, sealed with this member's key: merged into the owner keys. */
function receiveHandoff(server: SpaceSnapshot, link: SpaceLink) {
  if (server.role !== 'owner' || !server.handoff) return null;
  const memberKey = memberKeyOf(link);
  try {
    const bytes = openSyncBytes(server.handoff, memberKey, server.id, 'space-handoff');
    try {
      const keys = JSON.parse(decoder.decode(bytes)) as Record<string, unknown>;
      const ownerKeys: Record<string, string> = {};
      for (const [id, hex] of Object.entries(keys)) {
        if (id !== link.memberId && typeof hex === 'string' && /^[0-9a-f]{64}$/.test(hex)) ownerKeys[id] = hex;
      }
      return ownerKeys;
    } finally { bytes.fill(0); }
  } finally { memberKey.fill(0); }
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
  const memberKey = memberKeyOf(link);
  try {
    const key = unwrapSpaceKey(server, memberKey);
    try {
      return { server, key, remote: normalizeSpaceMembers(openSharedSpaceBackup(server, key), link.spaceId, server.members) };
    } catch (error) {
      key.fill(0);
      throw error;
    }
  } finally { memberKey.fill(0); }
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
 */
export async function syncSpace(archive: LocalSpaces, transport: SpaceTransport, spaceId: string, randomness: SpaceRandomness,
  options: SpaceSyncOptions = {}) {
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
        if (!(error instanceof SyncHttpError && ((error.status === 409 && error.code === 'archive_changed') || error.status === 403))) throw error;
        // Someone wrote first, or this member can no longer write: read the server copy again.
        await archive.applySpaceSync(local, { ...state, attempt: null });
        continue;
      }
      if (receipt.revision !== write.expected + 1) throw new Error('Invalid space sync receipt');
      const done = { ...state, revision: receipt.revision, base: merged, attempt: null, problem: null, conflict: null, lastError: null, syncedAt };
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
      throw error;
    }
    const { server, key, remote } = read;
    try {
      const handoff = receiveHandoff(server, link);
      const ownerKeys = handoff ? { ...state.ownerKeys, ...handoff } : state.ownerKeys;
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
            await archive.applySpaceSync(local, { ...state, ownerKeys, conflict: { rows, at: syncedAt } });
            throw new SpaceConflictError(rows);
          }
        }
      }
      const settled = { ...state, ownerKeys, revision: server.revision, problem: null, conflict: null, lastError: null, syncedAt, anchored: server.anchored };
      if (backupsEqual(merged, remote)) {
        const done = await archive.applySpaceSync(local, { ...settled, base: remote, attempt: null },
          applySharedSpaceBackup(local.backup, remote, spaceId));
        if (!done) continue;
        if (handoff && transport.ack) await transport.ack({ handoff: true });
        return { revision: server.revision, role: server.role, anchored: server.anchored };
      }
      const write = {
        id: randomness.id(), expected: server.revision,
        envelope: sealSharedSpaceBackup(merged, key, randomness.random(12), spaceId, server.revision + 1),
      };
      await archive.applySpaceSync(local, { ...state, ownerKeys, conflict: null, attempt: { local: localSlice, merged, write } });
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

/** What the owner's devices share through the server, sealed with a key only the owner's personal archive has. */
export type OwnerVault = { memberId: string; memberKey: string; ownerKeys: Record<string, string> };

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
      if (typeof vault.memberId !== 'string' || !/^[0-9a-f]{64}$/.test(vault.memberKey) || !vault.ownerKeys || typeof vault.ownerKeys !== 'object') {
        throw new Error('Invalid owner vault');
      }
      return vault;
    } finally { bytes.fill(0); }
  } finally { key.fill(0); }
}

/** The owner secrets a link holds, for the vault. */
export function vaultOf(link: SpaceLink): OwnerVault | null {
  if (!link.memberKey) return null;
  return { memberId: link.memberId, memberKey: link.memberKey, ownerKeys: { ...link.state.ownerKeys } };
}

/** Everything the owner sends to create a space on the server, and the link this device keeps. */
export function prepareSpaceCreation(input: { name: string; ownerLabel: string; origin: string; createdAt: string; archiveKey: Uint8Array },
  randomness: SpaceRandomness) {
  const spaceId = randomness.id();
  const memberId = randomness.id();
  const token = encodeDeviceToken(randomness.random(32));
  const memberKey = randomness.random(32);
  const spaceKey = randomness.random(32);
  try {
    const base = newSpaceBackup({ id: spaceId, name: input.name.trim(), createdAt: input.createdAt }, { memberId, label: input.ownerLabel.trim() });
    const request = {
      id: spaceId, memberId, token,
      envelope: sealSharedSpaceBackup(base, spaceKey, randomness.random(12), spaceId, 0),
      key: wrapSpaceKey(spaceKey, memberKey, randomness.random(12), spaceId, 1, memberId),
      vault: sealOwnerVault({ memberId, memberKey: bytesToHex(memberKey), ownerKeys: {} }, input.archiveKey, randomness.random(12), spaceId),
    };
    const link: SpaceLink = { spaceId, memberId, origin: input.origin, token, memberKey: bytesToHex(memberKey),
      state: { revision: 0, base, attempt: null, ownerKeys: {}, problem: null, syncedAt: input.createdAt } };
    return { request, link };
  } finally {
    memberKey.fill(0);
    spaceKey.fill(0);
  }
}

/**
 * The owner prepares an invitation: a fresh code, a random member key for the new member, the current space key
 * wrapped with that member key, and the one-time envelope carrying the member key, sealed with the code. The member
 * key is kept on this device (and in the owner vault), so a later revocation can hand the new key over.
 */
export async function prepareSpaceInvitation(transport: SpaceTransport, link: SpaceLink, randomness: SpaceRandomness) {
  const { server, key } = await readServer(transport, link);
  try {
    if (server.role !== 'owner') throw new SyncHttpError(403, 'space_owner_required');
    const code = encodeDeviceToken(randomness.random(32));
    const { claim, inviteKey } = deriveSpaceInvitation(code);
    const memberKey = randomness.random(32);
    const memberId = randomness.id();
    try {
      return {
        code, memberId, memberKey: bytesToHex(memberKey),
        request: { memberId, claim, keyVersion: server.keyVersion,
          key: wrapSpaceKey(key, memberKey, randomness.random(12), link.spaceId, server.keyVersion, memberId),
          invite: sealSyncBytes(memberKey, inviteKey, randomness.random(12), link.spaceId, 'space-invite') },
      };
    } finally { memberKey.fill(0); inviteKey.fill(0); }
  } finally { key.fill(0); }
}

export class MissingMemberKeyError extends Error {
  constructor() { super('This device does not have the member keys of the space'); }
}

/**
 * Ownership hand-over: the new owner receives every member key this owner holds (its own included, now as an editor),
 * sealed with the new owner's member key, which the server does not have.
 */
export function prepareOwnershipTransfer(link: SpaceLink, target: string, randomness: SpaceRandomness) {
  const targetKey = link.state.ownerKeys?.[target];
  if (!targetKey || !link.memberKey) throw new MissingMemberKeyError();
  const keys = { ...link.state.ownerKeys, [link.memberId]: link.memberKey };
  const memberKey = hexToBytes(targetKey);
  const bytes = encoder.encode(JSON.stringify(keys));
  try {
    return { memberId: target, handoff: sealSyncBytes(bytes, memberKey, randomness.random(12), link.spaceId, 'space-handoff') };
  } finally { memberKey.fill(0); bytes.fill(0); }
}

/**
 * Revocation with key rotation: a new space key, the copy sealed with it (the revoked member marked as such) and the
 * new key wrapped for every member that keeps access. The caller syncs first, so nothing local is pending.
 */
export async function prepareSpaceRevocation(archive: LocalSpaces, transport: SpaceTransport, spaceId: string, target: string, randomness: SpaceRandomness) {
  const local = await archive.spaceSyncSnapshot(spaceId);
  const { link } = local;
  if (link.state.attempt) throw new Error('Sync the space before revoking a member');
  const { server, key, remote } = await readServer(transport, link);
  key.fill(0);
  if (server.role !== 'owner') throw new SyncHttpError(403, 'space_owner_required');
  if (target === link.memberId || !server.members.some(member => member.id === target && member.status !== 'revoked')) {
    throw new Error('Unknown member');
  }
  // Roles and statuses may have changed on the server since the last sync; anything else must already be there.
  if (!backupsEqual(normalizeSpaceMembers(protectForeignTransfers(extractSharedSpaceBackup(local.backup, spaceId), remote, local.backup),
    spaceId, server.members), remote)) {
    throw new Error('Sync the space before revoking a member');
  }
  const tables = parseBackup(remote);
  tables.space_members = tables.space_members.map(row => row.member_id === target ? { ...row, status: 'revoked' } : row);
  const next = serializeBackup(tables);
  const nextKey = randomness.random(32);
  const version = server.keyVersion + 1;
  try {
    const keys = server.members.filter(member => member.id !== target && (member.status === 'active' || member.status === 'invited')).map(member => {
      const hex = member.id === link.memberId ? link.memberKey : link.state.ownerKeys?.[member.id];
      if (!hex || !/^[0-9a-f]{64}$/.test(hex)) throw new MissingMemberKeyError();
      const memberKey = hexToBytes(hex);
      try { return { memberId: member.id, key: wrapSpaceKey(nextKey, memberKey, randomness.random(12), spaceId, version, member.id) }; }
      finally { memberKey.fill(0); }
    });
    const request = {
      id: randomness.id(), memberId: target, expected: server.revision, keyVersion: version, keys,
      envelope: sealSharedSpaceBackup(next, nextKey, randomness.random(12), spaceId, server.revision + 1),
    };
    return { local, request, next };
  } finally { nextKey.fill(0); }
}

/** After the server confirmed a revocation: the new copy becomes the base and the revoked member key is forgotten. */
export function revokedState(state: SpaceLinkState, target: string, revision: number, next: string): SpaceLinkState {
  const { [target]: _revoked, ...ownerKeys } = state.ownerKeys ?? {};
  return { ...state, revision, base: next, attempt: null, ownerKeys, problem: null, conflict: null, lastError: null, syncedAt: new Date().toISOString() };
}
