import { getProfile } from '../demo/profile';

import Storage from 'expo-sqlite/kv-store';

const key = (profile: 'personal' | 'demo') => profile === 'demo' ? 'quadra-demo-account-order' : 'quadra-account-order';

export function loadAccountOrder() {
  const profile = getProfile();
  return Storage.getItem(key(profile));
}

export function saveAccountOrder(value: string, profile = getProfile()) {
  return Storage.setItem(key(profile), value);
}
