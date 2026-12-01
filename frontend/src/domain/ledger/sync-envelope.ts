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

export function syncEnvelopeContext(archiveId: string, scope: { revision: number } | 'recovery' | 'device') {
  return JSON.stringify(['quadra-sync', 1, archiveId, typeof scope === 'string' ? scope : 'archive',
    typeof scope === 'string' ? null : scope.revision]);
}
