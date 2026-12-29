import { codeMatches, defaultLockSettings, hashCode, readLockSettings, relockDue, waitAfterFailures } from './policy.ts';
import type { LockDelay, LockSettings } from './policy.ts';

export type LockDependencies = {
  read: () => string | null;
  write: (value: string) => void;
  /** iPhone: Face ID / passcode. The Web uses a 6-digit code instead. */
  deviceAuth: boolean;
  authenticate: (prompt: string, cancel: string) => Promise<boolean>;
  random: (bytes: Uint8Array) => void;
};

export type LockState = {
  settings: LockSettings;
  /** The lock is on for this device (on the Web only once a code exists). */
  active: boolean;
  /** Nothing of the archive may be shown. */
  locked: boolean;
  /** The app content has been unlocked at least once since start: until then it is not even rendered. */
  opened: boolean;
  /** Native: the app is leaving the screen; a plain cover hides amounts from the app switcher preview. */
  covered: boolean;
};

export type CodeCheck = { ok: true } | { ok: false; waitUntil: number };

/** The lock state of this device (P7-01); one instance per app, built in store.ts. */
export function createLockStore(deps: LockDependencies) {
  const isActive = (settings: LockSettings) => settings.enabled && (deps.deviceAuth || !!settings.code);
  const initial = readLockSettings(deps.read());
  let state: LockState = { settings: initial, active: isActive(initial), locked: isActive(initial), opened: !isActive(initial), covered: false };
  let hiddenAt: number | undefined;
  // The Face ID sheet makes the app inactive: that must not cover or lock it again.
  let authenticating = false;
  // When the app came back while that sheet was still up: the wait is then checked once the answer is known.
  let returnedAt: number | undefined;
  const listeners = new Set<() => void>();

  function update(next: Partial<LockState>) {
    state = { ...state, ...next };
    listeners.forEach(listener => listener());
  }

  function save(settings: LockSettings) {
    deps.write(JSON.stringify(settings));
    update({ settings, active: isActive(settings) });
  }

  const getLock = () => state;
  function subscribeLock(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }

  /** Whether a notification may contain amounts: not while the lock is on (P7-01, for the alerts of P7-05). */
  const notificationsMayShowAmounts = () => !state.active;

  function unlock() {
    update({ locked: false, opened: true, covered: false });
  }

  /** Turns the lock on with Face ID / passcode (iPhone). The caller has already checked that the phone can do it. */
  function enableDeviceLock() {
    save({ ...state.settings, enabled: true, failures: 0, blockedUntil: 0 });
  }

  /** Turns the lock on, or changes the code, with a 6-digit code (Web). */
  async function saveLockCode(code: string) {
    const salt = new Uint8Array(16);
    deps.random(salt);
    save({ ...state.settings, enabled: true, code: await hashCode(code, salt), failures: 0, blockedUntil: 0 });
  }

  /** Turns the lock off. The caller has already asked to unlock (Face ID or the current code). */
  function disableLock() {
    save({ ...defaultLockSettings, delay: state.settings.delay });
  }

  function setLockDelay(delay: LockDelay) {
    save({ ...state.settings, delay });
  }


  /** Checks the Web code; after five wrong codes in a row each new try waits longer, also across reloads and tabs. */
  async function checkLockCode(code: string, now = Date.now()): Promise<CodeCheck> {
    const fresh = readLockSettings(deps.read());
    const settings = fresh.code ? fresh : state.settings;
    if (!settings.code) return { ok: false, waitUntil: 0 };
    if (settings.blockedUntil > now) {
      if (settings.blockedUntil !== state.settings.blockedUntil || settings.failures !== state.settings.failures) {
        update({ settings });
      }
      return { ok: false, waitUntil: settings.blockedUntil };
    }
    if (await codeMatches(code, settings.code)) {
      if (settings.failures || settings.blockedUntil) save({ ...settings, failures: 0, blockedUntil: 0 });
      return { ok: true };
    }
    const latest = readLockSettings(deps.read());
    const base = latest.code ? latest : settings;
    const failures = Math.max(settings.failures, base.failures) + 1;
    const wait = waitAfterFailures(failures);
    const blockedUntil = wait ? now + wait : 0;
    save({ ...base, failures, blockedUntil });
    return { ok: false, waitUntil: blockedUntil };
  }

  async function unlockWithCode(code: string): Promise<CodeCheck> {
    const result = await checkLockCode(code);
    if (result.ok) unlock();
    return result;
  }

  /** Asks for Face ID / Touch ID / the passcode without the app locking itself again meanwhile. */
  async function confirmWithDevice(prompt: string, cancel: string) {
    authenticating = true;
    returnedAt = undefined;
    let confirmed = false;
    try {
      confirmed = await deps.authenticate(prompt, cancel);
      return confirmed;
    } finally {
      authenticating = false;
      // Whoever just passed the check is not asked again for having left during it (Android may show the PIN on a
      // screen of its own, which sends Quadra to the background). After a refusal the usual wait applies.
      if (confirmed) hiddenAt = undefined;
      else if (returnedAt !== undefined) appVisible(returnedAt);
    }
  }

  async function unlockWithDevice(prompt: string, cancel: string) {
    const ok = await confirmWithDevice(prompt, cancel);
    if (ok) unlock();
    return ok;
  }

  /** The app is about to leave the screen (iOS app switcher, Control Center): cover the amounts. */
  function appInactive() {
    if (state.active && !authenticating && !state.covered) update({ covered: true });
  }

  /** The app went to the background or the browser tab was hidden: the wait before a new unlock starts now. */
  function appHidden(now = Date.now()) {
    // Recorded also while the Face ID sheet is up: leaving the app then still counts towards the wait.
    if (hiddenAt === undefined) hiddenAt = now;
    returnedAt = undefined;
    if (authenticating || !state.active) return;
    // With "Subito" the lock is on from now, not from the return: nothing that waits for the unlock may run meanwhile.
    const locked = state.locked || state.settings.delay === 0;
    const covered = deps.deviceAuth || state.covered;
    if (locked !== state.locked || covered !== state.covered) update({ locked, covered });
  }

  function appVisible(now = Date.now()) {
    if (authenticating) { returnedAt = now; return; }
    const due = state.active && relockDue(hiddenAt, now, state.settings.delay);
    hiddenAt = undefined;
    if (due || state.covered) update({ locked: state.locked || due, covered: false });
  }

  return { getLock, subscribeLock, notificationsMayShowAmounts, enableDeviceLock, saveLockCode, disableLock, setLockDelay, checkLockCode, unlockWithCode, confirmWithDevice, unlockWithDevice, appInactive, appHidden, appVisible };
}
