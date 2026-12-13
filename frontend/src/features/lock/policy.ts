import { scryptAsync } from '@noble/hashes/scrypt.js';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';

/** How long Quadra may stay in the background before it asks to unlock again (P7-01), in seconds. */
export type LockDelay = 0 | 60 | 300;
export const lockDelays: readonly LockDelay[] = [0, 60, 300];

/** The Web code: six digits, kept only as a salted scrypt hash (the same library as the encrypted backup). */
export type StoredCode = { salt: string; hash: string };

export type LockSettings = {
  enabled: boolean;
  delay: LockDelay;
  /** Web only: the hash of the 6-digit code. */
  code?: StoredCode;
  /** Wrong codes in a row (Web), kept across reloads so a reload does not reset the wait. */
  failures: number;
  /** Epoch milliseconds before which no code is accepted. */
  blockedUntil: number;
};

export const defaultLockSettings: LockSettings = { enabled: false, delay: 0, failures: 0, blockedUntil: 0 };

/** Settings read back from storage; anything unexpected falls back to "no lock" rather than a lock with no way out. */
export function readLockSettings(text: string | null | undefined): LockSettings {
  if (!text) return defaultLockSettings;
  try {
    const value = JSON.parse(text) as Partial<LockSettings>;
    const delay = lockDelays.includes(value.delay as LockDelay) ? value.delay as LockDelay : 0;
    const code = value.code && typeof value.code.salt === 'string' && typeof value.code.hash === 'string'
      && /^[a-f0-9]{32}$/.test(value.code.salt) && /^[a-f0-9]{64}$/.test(value.code.hash) ? { salt: value.code.salt, hash: value.code.hash } : undefined;
    const count = (input: unknown) => typeof input === 'number' && Number.isFinite(input) && input > 0 ? Math.floor(input) : 0;
    return { enabled: value.enabled === true, delay, code, failures: count(value.failures), blockedUntil: count(value.blockedUntil) };
  } catch {
    return defaultLockSettings;
  }
}

/** Whether coming back after `hiddenAt` needs a new unlock. `hiddenAt` undefined means the app never went to the background. */
export function relockDue(hiddenAt: number | undefined, now: number, delay: LockDelay) {
  return hiddenAt !== undefined && now - hiddenAt >= delay * 1000;
}

const freeAttempts = 5;
const firstWait = 30_000;
const longestWait = 60 * 60_000;

/** The wait after `failures` wrong codes in a row: none for the first five, then 30 s doubling up to one hour. */
export function waitAfterFailures(failures: number) {
  if (failures < freeAttempts) return 0;
  return Math.min(longestWait, firstWait * 2 ** (failures - freeAttempts));
}

export const isValidCode = (code: string) => /^\d{6}$/.test(code);

// Lighter than the backup (a code is checked at every unlock) but still far from instant to brute-force offline.
const kdf = { N: 2 ** 14, r: 8, p: 1, dkLen: 32 };

export async function hashCode(code: string, salt: Uint8Array): Promise<StoredCode> {
  if (!isValidCode(code) || salt.length !== 16) throw new Error('Expected a 6-digit code and a 16-byte salt');
  return { salt: bytesToHex(salt), hash: bytesToHex(await scryptAsync(code, salt, kdf)) };
}

export async function codeMatches(code: string, stored: StoredCode) {
  if (!isValidCode(code)) return false;
  const actual = await scryptAsync(code, hexToBytes(stored.salt), kdf);
  const expected = hexToBytes(stored.hash);
  // Compare every byte, so the time does not tell how many digits were right.
  let difference = actual.length ^ expected.length;
  for (let index = 0; index < Math.min(actual.length, expected.length); index += 1) difference |= actual[index] ^ expected[index];
  return difference === 0;
}
