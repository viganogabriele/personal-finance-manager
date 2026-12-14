import Storage from 'expo-sqlite/kv-store';

const key = 'quadra-widgets';

export function readStoredWidgetSettings(): string | null {
  try {
    return Storage.getItemSync(key);
  } catch {
    return null;
  }
}

export function writeStoredWidgetSettings(value: string) {
  try {
    Storage.setItemSync(key, value);
  } catch {
    // Kept in memory for this session.
  }
}
