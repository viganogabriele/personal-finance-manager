import Storage from 'expo-sqlite/kv-store';

// A setting of this device only: outside the archive, so not in the backup or the sync (P7-01). Read synchronously at
// start, so the first frame is already the lock screen.
const key = 'quadra-lock';

export function readStoredLock(): string | null {
  try {
    return Storage.getItemSync(key);
  } catch {
    return null;
  }
}

export function writeStoredLock(value: string) {
  Storage.setItemSync(key, value);
}
