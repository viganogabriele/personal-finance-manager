import { getRandomValues } from 'expo-crypto';
import { useSyncExternalStore } from 'react';

import { authenticateDevice, deviceAuthSupported } from './device-auth';
import { createLockStore } from './core';
import { readStoredLock, writeStoredLock } from './storage';

export type { CodeCheck, LockState } from './core';

const store = createLockStore({
  read: readStoredLock, write: writeStoredLock, deviceAuth: deviceAuthSupported, authenticate: authenticateDevice,
  random: bytes => { bytes.set(getRandomValues(new Uint8Array(bytes.length))); },
});

export const {
  getLock, subscribeLock, notificationsMayShowAmounts, enableDeviceLock, saveLockCode, disableLock, setLockDelay, checkLockCode,
  unlockWithCode, confirmWithDevice, unlockWithDevice, appInactive, appHidden, appVisible,
} = store;
export const useLock = () => useSyncExternalStore(subscribeLock, getLock, getLock);
