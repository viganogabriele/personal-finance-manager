export type SharedPhotoEntry = { uri: string; release?: () => void };

const entries = new Map<string, SharedPhotoEntry>();
let nextId = 0;

/**
 * Keeps shared photo URIs inside the app process and passes only an opaque token through Expo Router params, so
 * external deep links cannot point `/receipt` at arbitrary local `file://` paths.
 */
export function registerSharedPhoto(uri: string, release?: () => void): string {
  nextId += 1;
  const token = `share-${Date.now().toString(36)}-${nextId}`;
  entries.set(token, { uri, release });
  return token;
}

/** Resolves and consumes a shared photo token once; rejects arrays, raw paths, URLs and unknown values. */
export function claimSharedPhoto(token: unknown): SharedPhotoEntry | undefined {
  if (typeof token !== 'string' || !token) return undefined;
  const entry = entries.get(token);
  if (!entry) return undefined;
  entries.delete(token);
  return entry;
}

/** Clears queued tokens (for unit tests). */
export function clearSharedPhotos() {
  entries.clear();
}
