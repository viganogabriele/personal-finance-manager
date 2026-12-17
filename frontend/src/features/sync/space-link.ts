import type { SyncEnvelope } from '../../domain/ledger/sync-envelope.ts';

export type SpaceWrite = { id: string; expected: number; envelope: SyncEnvelope };

/** P8-01: where the sync of one shared space stands on this device. Stored locally, never in a backup. */
export type SpaceLinkState = {
  /** Last revision of the space verified on the server. */
  revision: number;
  /** The shared copy at that revision, the base of the three-way merge. Null before the first sync. */
  base: string | null;
  /** A sealed write sent (or about to be sent) and not yet confirmed: retried as is after a lost response. */
  attempt: null | { local: string; merged: string; write: SpaceWrite };
  /** Owner only: the member key of each invited member (hex), to wrap a new space key when someone is revoked. */
  ownerKeys?: Record<string, string>;
  /** The server refused this device's credential: the owner revoked it. */
  problem?: 'revoked' | null;
  /** When the last sync finished (ISO time). */
  syncedAt?: string;
  /** Another member changed the same rows: the sync waits until this member chooses which version to keep. */
  conflict?: { rows: number; at: string } | null;
  /** The last automatic sync failed for another reason (server unreachable, …): shown on the space. */
  lastError?: string | null;
  /** Owner only: whether a personal archive stands behind the ownership (false: only this device holds the owner keys). */
  anchored?: boolean;
};

export type SpaceLink = {
  spaceId: string;
  /** This device's member in the space; movements written here record it as their author. */
  memberId: string;
  /** Server origin and member credential: null for a space that only exists on this device (the demo). */
  origin: string | null;
  token: string | null;
  /** Member key (hex) that unwraps the space key on the server. */
  memberKey: string | null;
  state: SpaceLinkState;
};
