import Storage from 'expo-sqlite/kv-store';

const key = 'quadra-account-order';

export function loadAccountOrder() {
  return Storage.getItem(key);
}

export async function clearAccountOrder() {
  await Storage.removeItem(key);
}
