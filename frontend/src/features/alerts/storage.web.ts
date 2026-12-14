const key = 'quadra-alerts';

export function readStoredAlerts(): string | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStoredAlerts(value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // The settings stay in memory for this session.
  }
}
