export type SyncEnvelope = { version: 1; nonce: string; ciphertext: string };

export function parseSyncEnvelope(value: unknown): SyncEnvelope {
  if (!value || typeof value !== 'object') throw new Error('Invalid sync envelope');
  const { version, nonce, ciphertext } = value as Partial<SyncEnvelope>;
  if (version !== 1 || typeof nonce !== 'string' || !/^[0-9a-f]{24}$/.test(nonce) ||
    typeof ciphertext !== 'string' || ciphertext.length < 32 || ciphertext.length > 16 * 1024 * 1024 ||
    ciphertext.length % 2 !== 0 || !/^[0-9a-f]+$/.test(ciphertext)) {
    throw new Error('Invalid sync envelope');
  }
  return { version, nonce, ciphertext };
}

/** P8-01: the space key, wrapped for one member at one key version. */
export type SpaceKeyScope = { spaceKey: number; member: string };

/**
 * P8-01 envelopes of a space: the one-time invitation (member key sealed with a key from the code), the owner hand-off
 * (member keys sealed with the new owner's member key) and the owner vault (sealed with a key from the personal archive).
 */
export type SpaceSecretScope = 'space-invite' | 'space-handoff' | 'space-owner';

export function syncEnvelopeContext(archiveId: string, scope: { revision: number } | SpaceKeyScope | SpaceSecretScope | 'recovery' | 'device') {
  if (typeof scope === 'object' && 'spaceKey' in scope) {
    return JSON.stringify(['quadra-sync', 1, archiveId, 'space-key', [scope.spaceKey, scope.member]]);
  }
  return JSON.stringify(['quadra-sync', 1, archiveId, typeof scope === 'string' ? scope : 'archive',
    typeof scope === 'string' ? null : scope.revision]);
}
