import { getProfile } from '../demo/profile';

const key = (profile: 'personal' | 'demo') => profile === 'demo' ? 'quadra-demo-account-order' : 'quadra-account-order';

export async function loadAccountOrder() {
  const profile = getProfile();
  return typeof window === 'undefined' ? null : window.localStorage.getItem(key(profile));
}

export async function saveAccountOrder(value: string, profile = getProfile()) {
  window.localStorage.setItem(key(profile), value);
}
