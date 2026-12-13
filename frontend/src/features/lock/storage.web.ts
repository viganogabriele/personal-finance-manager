const key = 'quadra-lock';

export function readStoredLock(): string | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStoredLock(value: string) {
  window.localStorage.setItem(key, value);
}
