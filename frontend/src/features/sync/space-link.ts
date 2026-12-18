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
  /** The last space key this device checked (hex), the start of the chain it accepts newer keys from. */
  spaceKey?: { version: number; key: string };
  /** Member, until the first space key arrives: the invitation secret that proves that key came from the owner. */
  inviteAuth?: string;
  /** The member joined and waits for the owner to give it the space key. */
  awaiting?: boolean;
  /** Owner: the members' public keys it checked (registration proof, or the previous owner's hand-over). */
  members?: Record<string, { box: string; sign: string }>;
  /** This member's Ed25519 private key (hex): its identity if it becomes owner. Never sent anywhere. */
  signingKey?: string;
  /** The owner identity this member pinned: at its first grant, then each newer one signed by the previous. */
  ownerChain?: { epoch: number; memberId: string; identity: string };
  /** Owner: a new identity key kept aside while its replacement is on its way to the server. */
  pendingSigningKey?: string;
  /** An owner device was revoked: the server keeps this member's changes out until the owner sets a new key. */
  rotationPending?: boolean;
  /** Owner: the secret of each pending invitation, until that member got the space key. */
  invites?: Record<string, string>;
  /** Owner: a new private key kept aside while its replacement is on its way to the server. */
  pendingOwnerKey?: string;
  /** Owner: the server asks for a new space key (after a hand-over, or after an owner device was revoked). */
  rotationRequired?: 'transfer' | 'device' | null;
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
  /** This member's X25519 private key (hex): it opens the space key sealed to its public key. Never sent anywhere. */
  memberKey: string | null;
  state: SpaceLinkState;
};
