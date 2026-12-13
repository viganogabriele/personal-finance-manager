import { useSyncExternalStore } from 'react';

import { rememberDemo, resumeDemo } from './status';

type Profile = 'personal' | 'demo';
let profile: Profile = resumeDemo() ? 'demo' : 'personal';
let revision = 0;
const listeners = new Set<() => void>();

export function getProfile(): Profile { return profile; }
export function setProfile(next: Profile) {
  rememberDemo(next === 'demo');
  profile = next;
  revision += 1;
  listeners.forEach(listener => listener());
}
export function useProfile() {
  return useSyncExternalStore(listener => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, getProfile, () => 'personal' as Profile);
}

export function useProfileRevision() {
  return useSyncExternalStore(listener => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, () => revision, () => 0);
}
