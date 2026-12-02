import Storage from 'expo-sqlite/kv-store';

const key = 'quadra-account-order';

export function loadAccountOrder() {
  return Storage.getItem(key);
}

export function saveAccountOrder(value: string) {
  return Storage.setItem(key, value);
}
