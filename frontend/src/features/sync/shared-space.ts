import { canEditSpace, canViewSpace } from '../../domain/ledger/spaces.ts';
import type { SpaceMember } from '../../domain/ledger/spaces.ts';
import { backupColumns, backupTables, parseBackup, serializeBackup } from '../local-ledger/backup.ts';
import type { BackupRow, BackupTables } from '../local-ledger/backup.ts';
import { openSyncBytes, sealSyncBytes } from '../local-ledger/sync-encryption.ts';
import type { SyncEnvelope } from '../../domain/ledger/sync-envelope.ts';
import { mergeArchives } from './merge.ts';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

export type SealedSpaceSnapshot = {
  spaceId: string;
  revision: number;
  envelope: SyncEnvelope;
};

export type SharedSpaceTransport = {
  pull: (spaceId: string) => Promise<SealedSpaceSnapshot | null>;
  push: (write: { spaceId: string; expected: number; envelope: SyncEnvelope; memberId: string }) => Promise<{ revision: number }>;
};

function emptyTables(): BackupTables {
  return Object.fromEntries(backupTables.map(table => [table, []])) as unknown as BackupTables;
}

/**
 * Extracts ONLY the data belonging to one shared space (space, members, its accounts,
 * its movements, and referenced categories). Personal accounts and private movements
 * are never included in the shared payload.
 */
export function extractSharedSpaceBackup(fullBackup: string, spaceId: string): string {
  const source = parseBackup(fullBackup);
  const out = emptyTables();
  out.spaces = source.spaces.filter(row => row.id === spaceId);
  out.space_members = source.space_members.filter(row => row.space_id === spaceId);
  out.accounts = source.accounts.filter(row => row.space_id === spaceId);
  const accountIds = new Set(out.accounts.map(row => String(row.id)));
  out.movements = source.movements.filter(row =>
    accountIds.has(String(row.account_id)) || (row.other_account_id !== null && accountIds.has(String(row.other_account_id))),
  );
  const categoryIds = new Set<string>();
  for (const row of out.movements) {
    if (typeof row.category_id === 'string') categoryIds.add(row.category_id);
  }
  out.categories = source.categories.filter(row => categoryIds.has(String(row.id)));
  return serializeBackup(out);
}

/**
 * Applies a merged shared-space backup back into a user's full local archive
 * without touching any personal accounts, personal movements, or other spaces.
 */
export function applySharedSpaceBackup(localFullBackup: string, sharedSpaceBackup: string, spaceId: string): string {
  const local = parseBackup(localFullBackup);
  const shared = parseBackup(sharedSpaceBackup);

  const localSpaceAccountIds = new Set(local.accounts.filter(row => row.space_id === spaceId).map(row => String(row.id)));
  const sharedAccountIds = new Set(shared.accounts.map(row => String(row.id)));
  const isSharedMovement = (row: BackupRow) =>
    localSpaceAccountIds.has(String(row.account_id))
    || (row.other_account_id !== null && localSpaceAccountIds.has(String(row.other_account_id)))
    || sharedAccountIds.has(String(row.account_id))
    || (row.other_account_id !== null && sharedAccountIds.has(String(row.other_account_id)));

  const existingCategoryIds = new Set(local.categories.map(row => String(row.id)));
  const mergedCategories = [
    ...local.categories,
    ...shared.categories.filter(row => !existingCategoryIds.has(String(row.id))),
  ];

  const merged: BackupTables = {
    ...local,
    spaces: [...local.spaces.filter(row => row.id !== spaceId), ...shared.spaces],
    space_members: [...local.space_members.filter(row => row.space_id !== spaceId), ...shared.space_members],
    accounts: [...local.accounts.filter(row => row.space_id !== spaceId), ...shared.accounts],
    categories: mergedCategories,
    movements: [...local.movements.filter(row => !isSharedMovement(row)), ...shared.movements],
  };

  // Validate column shape before serializing.
  for (const table of backupTables) {
    for (const row of merged[table]) {
      for (const column of backupColumns[table]) {
        if (!(column in row)) row[column] = null;
      }
    }
  }
  return serializeBackup(merged);
}

/**
 * Seals a shared space backup with the space's dedicated 256-bit key so the server
 * only stores authenticated AES-256-GCM ciphertext.
 */
export function sealSharedSpaceBackup(
  spaceBackup: string,
  spaceKey: Uint8Array,
  nonce: Uint8Array,
  spaceId: string,
  revision: number,
): SyncEnvelope {
  const bytes = encoder.encode(spaceBackup);
  try {
    return sealSyncBytes(bytes, spaceKey, nonce, spaceId, { revision });
  } finally {
    bytes.fill(0);
  }
}

export function openSharedSpaceBackup(snapshot: SealedSpaceSnapshot, spaceKey: Uint8Array): string {
  const bytes = openSyncBytes(snapshot.envelope, spaceKey, snapshot.spaceId, { revision: snapshot.revision });
  try {
    const backup = decoder.decode(bytes);
    parseBackup(backup);
    return backup;
  } finally {
    bytes.fill(0);
  }
}

/**
 * Syncs one shared space between a member's local archive and an encrypted remote store.
 * - `viewer` can pull and apply remote updates, but cannot push local edits.
 * - `editor` / `owner` merge concurrent edits on the shared accounts and push ciphertext.
 * - Personal accounts never leave the device.
 */
export async function syncSharedSpace(input: {
  localBackup: string;
  baseSpaceBackup: string;
  transport: SharedSpaceTransport;
  spaceKey: Uint8Array;
  spaceId: string;
  member: SpaceMember;
  random: (size: number) => Uint8Array;
}): Promise<{ nextLocalBackup: string; nextBaseSpaceBackup: string; revision: number; pushed: boolean }> {
  const { localBackup, baseSpaceBackup, transport, spaceKey, spaceId, member, random } = input;
  if (!canViewSpace(member)) throw new Error('Space access revoked or inactive');

  const localSlice = extractSharedSpaceBackup(localBackup, spaceId);
  const remoteSnapshot = await transport.pull(spaceId);
  const remoteRevision = remoteSnapshot?.revision ?? 0;
  const remoteSlice = remoteSnapshot ? openSharedSpaceBackup(remoteSnapshot, spaceKey) : baseSpaceBackup;

  if (!canEditSpace(member)) {
    // Viewer: read-only adoption of remote shared space; never pushes writes.
    const nextLocalBackup = applySharedSpaceBackup(localBackup, remoteSlice, spaceId);
    return { nextLocalBackup, nextBaseSpaceBackup: remoteSlice, revision: remoteRevision, pushed: false };
  }

  const mergedSlice = mergeArchives(baseSpaceBackup, localSlice, remoteSlice);
  const nextLocalBackup = applySharedSpaceBackup(localBackup, mergedSlice, spaceId);
  if (mergedSlice === remoteSlice && remoteSnapshot !== null) {
    return { nextLocalBackup, nextBaseSpaceBackup: remoteSlice, revision: remoteRevision, pushed: false };
  }

  const nextRevision = remoteRevision + 1;
  const envelope = sealSharedSpaceBackup(mergedSlice, spaceKey, random(12), spaceId, nextRevision);
  const receipt = await transport.push({ spaceId, expected: remoteRevision, envelope, memberId: member.memberId });
  return { nextLocalBackup, nextBaseSpaceBackup: mergedSlice, revision: receipt.revision, pushed: true };
}
