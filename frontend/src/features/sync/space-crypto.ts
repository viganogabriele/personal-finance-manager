import { ed25519, x25519 } from '@noble/curves/ed25519.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';

import type { SpaceKeyScope, SpaceSecretScope, SyncEnvelope } from '../../domain/ledger/sync-envelope.ts';
import { openSyncBytes, sealSyncBytes } from '../local-ledger/sync-encryption.ts';

/**
 * P8-01 · Public-key primitives of shared spaces (X25519 from @noble/curves, pure JavaScript: iPhone, Android, Web).
 *
 * Every member creates its own key pair on its device; only the public key leaves it. The space key is sealed to a
 * member's public key with an ephemeral key pair (an "anonymous box"): only that member opens it. The envelope keeps the
 * usual format; its ciphertext starts with the 32-byte ephemeral public key.
 */
const encoder = new TextEncoder();
type Scope = SpaceKeyScope | SpaceSecretScope;

export function newMemberKeyPair(random: (size: number) => Uint8Array) {
  const privateKey = random(32);
  return { privateKey, publicKey: bytesToHex(x25519.getPublicKey(privateKey)) };
}

export function publicKeyOf(privateKey: Uint8Array) {
  return bytesToHex(x25519.getPublicKey(privateKey));
}

export function isPublicKey(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
}

/** HKDF-SHA256 (extract and expand) from the X25519 shared secret, bound to both public keys. */
function boxKey(shared: Uint8Array, ephemeral: string, recipient: string) {
  try { return hkdf(sha256, shared, encoder.encode('quadra-space-box-v1'), encoder.encode(`${ephemeral}:${recipient}`), 32); }
  finally { shared.fill(0); }
}

export function sealToPublicKey(bytes: Uint8Array, recipient: string, random: (size: number) => Uint8Array, spaceId: string, scope: Scope): SyncEnvelope {
  if (!isPublicKey(recipient)) throw new Error('Invalid member public key');
  const ephemeral = random(32);
  try {
    const ephemeralPublic = bytesToHex(x25519.getPublicKey(ephemeral));
    const key = boxKey(x25519.getSharedSecret(ephemeral, hexToBytes(recipient)), ephemeralPublic, recipient);
    try {
      const sealed = sealSyncBytes(bytes, key, random(12), spaceId, scope);
      return { ...sealed, ciphertext: ephemeralPublic + sealed.ciphertext };
    } finally { key.fill(0); }
  } finally { ephemeral.fill(0); }
}

export function openWithPrivateKey(envelope: SyncEnvelope, privateKey: Uint8Array, spaceId: string, scope: Scope) {
  if (envelope.ciphertext.length < 64 + 32) throw new Error('Invalid sealed box');
  const ephemeralPublic = envelope.ciphertext.slice(0, 64);
  const key = boxKey(x25519.getSharedSecret(privateKey, hexToBytes(ephemeralPublic)), ephemeralPublic, publicKeyOf(privateKey));
  try { return openSyncBytes({ ...envelope, ciphertext: envelope.ciphertext.slice(64) }, key, spaceId, scope); }
  finally { key.fill(0); }
}

/** A message authentication code, compared in constant time. */
export function mac(key: Uint8Array, message: string) {
  return bytesToHex(hmac(sha256, key, encoder.encode(message)));
}

export function sameMac(expected: string, received: unknown) {
  if (typeof received !== 'string' || received.length !== expected.length) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index++) difference |= expected.charCodeAt(index) ^ received.charCodeAt(index);
  return difference === 0;
}

/** An owner identity (Ed25519): members pin it when they join and accept only what it signs. */
export function newSigningKeyPair(random: (size: number) => Uint8Array) {
  const privateKey = random(32);
  return { privateKey, publicKey: bytesToHex(ed25519.getPublicKey(privateKey)) };
}

export function signingPublicKeyOf(privateKey: Uint8Array) {
  return bytesToHex(ed25519.getPublicKey(privateKey));
}

export function sign(privateKeyHex: string, message: string) {
  const privateKey = hexToBytes(privateKeyHex);
  try { return bytesToHex(ed25519.sign(encoder.encode(message), privateKey)); }
  finally { privateKey.fill(0); }
}

export function verifySignature(publicKey: string, message: string, signature: unknown) {
  if (!isPublicKey(publicKey) || typeof signature !== 'string' || !/^[0-9a-f]{128}$/.test(signature)) return false;
  try { return ed25519.verify(hexToBytes(signature), encoder.encode(message), hexToBytes(publicKey)); }
  catch { return false; }
}

/** What a signature or a proof says about a space key, without revealing it. */
export function keyCommitment(spaceId: string, version: number, key: Uint8Array) {
  return bytesToHex(sha256(encoder.encode(`quadra-space-key:${spaceId}:${version}:${bytesToHex(key)}`)));
}

/** What each proof says, bound to the space, the member, the version and the owner identity. */
export const proofMessage = {
  /** The member registers its two public keys with the invitation secret. */
  register: (spaceId: string, memberId: string, expiresAt: string, publicKey: string, signingKey: string) =>
    `quadra-space-register:${spaceId}:${memberId}:${expiresAt}:${publicKey}:${signingKey}`,
  /** The owner grants the space key to a new member, with the same secret; the member pins the owner identity named here. */
  grant: (spaceId: string, memberId: string, version: number, key: Uint8Array, epoch: number, identity: string) =>
    `quadra-space-grant:${spaceId}:${memberId}:${version}:${keyCommitment(spaceId, version, key)}:${epoch}:${identity}`,
  /** A new space key, signed by the owner identity of that epoch. */
  rotate: (spaceId: string, version: number, key: Uint8Array, epoch: number) =>
    `quadra-space-rotate:${spaceId}:${version}:${keyCommitment(spaceId, version, key)}:${epoch}`,
  /** A new owner identity (a hand-over, or a lost owner device), signed by the previous one. */
  owner: (spaceId: string, epoch: number, memberId: string, identity: string) => `quadra-space-owner:${spaceId}:${epoch}:${memberId}:${identity}`,
  /** The members' public keys handed to the new owner, signed by the previous owner identity. */
  handoff: (spaceId: string, epoch: number, payload: string) => `quadra-space-handoff:${spaceId}:${epoch}:${payload}`,
};
