import { gcm } from '@noble/ciphers/aes.js';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';

import { execute, validateState } from '../../domain/ledger/sync-contract.ts';
import type { ArchiveState, Command } from '../../domain/ledger/sync-contract.ts';
import { parseSyncEnvelope, syncEnvelopeContext } from '../../domain/ledger/sync-envelope.ts';
import type { SyncEnvelope } from '../../domain/ledger/sync-envelope.ts';

type Scope = Parameters<typeof syncEnvelopeContext>[1];

function checkKey(key: Uint8Array) {
  if (key.length !== 32) throw new Error('A sync key must have 256 bits');
}

export function encodeRecoveryKey(key: Uint8Array) {
  checkKey(key);
  return 'quadra1-' + bytesToHex(key).match(/.{8}/g)!.join('-');
}

export function decodeRecoveryKey(code: string) {
  const clean = code.trim().toLowerCase();
  if (!/^quadra1-(?:[0-9a-f]{8}-){7}[0-9a-f]{8}$/.test(clean)) throw new Error('Invalid recovery key');
  return hexToBytes(clean.slice(8).replaceAll('-', ''));
}

export function sealSyncBytes(bytes: Uint8Array, key: Uint8Array, nonce: Uint8Array, archiveId: string, scope: Scope): SyncEnvelope {
  checkKey(key);
  if (nonce.length !== 12) throw new Error('The caller must supply a fresh 96-bit nonce');
  const ciphertext = gcm(key, nonce, utf8ToBytes(syncEnvelopeContext(archiveId, scope))).encrypt(bytes);
  return { version: 1, nonce: bytesToHex(nonce), ciphertext: bytesToHex(ciphertext) };
}

export function openSyncBytes(input: unknown, key: Uint8Array, archiveId: string, scope: Scope) {
  checkKey(key);
  const { nonce, ciphertext } = parseSyncEnvelope(input);
  return gcm(key, hexToBytes(nonce), utf8ToBytes(syncEnvelopeContext(archiveId, scope))).decrypt(hexToBytes(ciphertext));
}

export function recoverSyncKey(input: unknown, code: string, archiveId: string) {
  const recoveryKey = decodeRecoveryKey(code);
  try {
    const key = openSyncBytes(input, recoveryKey, archiveId, 'recovery');
    checkKey(key);
    return key;
  } finally {
    recoveryKey.fill(0);
  }
}

export type SealedSnapshot = { id: string; revision: number; envelope: SyncEnvelope; recovery: SyncEnvelope };
export type SealedWrite = { id: string; expected: number; envelope: SyncEnvelope };

export function openSyncSnapshot(snapshot: SealedSnapshot, key: Uint8Array, minimumRevision: number) {
  if (!Number.isSafeInteger(minimumRevision) || minimumRevision < 0 ||
      !Number.isSafeInteger(snapshot.revision) || snapshot.revision < minimumRevision) {
    throw new Error('The server returned a previous archive revision');
  }
  const bytes = openSyncBytes(snapshot.envelope, key, snapshot.id, { revision: snapshot.revision });
  try {
    const state = JSON.parse(new TextDecoder().decode(bytes)) as ArchiveState;
    validateState(state);
    return state;
  } finally {
    bytes.fill(0);
  }
}

export function prepareSealedWrite(snapshot: SealedSnapshot, operationId: string, command: Command,
  key: Uint8Array, nonce: Uint8Array, minimumRevision: number) {
  const state = openSyncSnapshot(snapshot, key, minimumRevision);
  const next = execute(state, snapshot.revision, command);
  if (!next.changed) return { write: null, movementId: next.movementId };
  const expected = snapshot.revision;
  const bytes = utf8ToBytes(JSON.stringify(next.state));
  try {
    const envelope = sealSyncBytes(bytes, key, nonce, snapshot.id, { revision: expected + 1 });
    const write: SealedWrite = { id: operationId, expected, envelope };
    return { write, movementId: next.movementId };
  } finally {
    bytes.fill(0);
  }
}
