import Storage from 'expo-sqlite/kv-store';

// A setting of this device only (P7-05): which alerts are on, whether to notify, the week the card was closed and the
// alerts already sent. Outside the archive, so not in the backup or the sync.
const key = 'quadra-alerts';

export function readStoredAlerts(): string | null {
  try {
    return Storage.getItemSync(key);
  } catch {
    return null;
  }
}

export function writeStoredAlerts(value: string) {
  try {
    Storage.setItemSync(key, value);
  } catch {
    // The settings stay in memory for this session.
  }
}
