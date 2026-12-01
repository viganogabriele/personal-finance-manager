import * as SecureStore from 'expo-secure-store';
import type { PendingClaim, SyncConnection } from './session';

const connectionKey = 'quadra-sync-connection';
const claimKey = 'quadra-sync-pending-claim';
const options = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

async function read<T>(key: string) {
  const value = await SecureStore.getItemAsync(key, options);
  return value === null ? null : JSON.parse(value) as T;
}

async function save(key: string, value: unknown) {
  if (value === null) await SecureStore.deleteItemAsync(key, options);
  else await SecureStore.setItemAsync(key, JSON.stringify(value), options);
}

export const readConnection = () => read<SyncConnection>(connectionKey);
export const saveConnection = (value: SyncConnection | null) => save(connectionKey, value);
export const readPendingClaim = () => read<PendingClaim>(claimKey);
export const savePendingClaim = (value: PendingClaim | null) => save(claimKey, value);
