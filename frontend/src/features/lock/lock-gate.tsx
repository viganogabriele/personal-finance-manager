import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { AppState, Platform, View } from 'react-native';

import { LockScreen, PrivacyCover } from './lock-screen';
import { appHidden, appInactive, appVisible, useLock } from './store';

function useLockLifecycle() {
  useEffect(() => {
    if (Platform.OS === 'web') {
      if (typeof document === 'undefined') return;
      const listener = () => (document.visibilityState === 'hidden' ? appHidden() : appVisible());
      document.addEventListener('visibilitychange', listener);
      return () => document.removeEventListener('visibilitychange', listener);
    }
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') appVisible();
      else if (state === 'background') appHidden();
      else appInactive();
    });
    return () => subscription.remove();
  }, []);
}

/**
 * The lock as a layer above the navigation (P7-01), so a direct link cannot get around it. Until the first unlock the
 * app is not rendered at all (no amount in the page); a later lock hides the screens without losing where you were.
 */
export function LockGate({ children }: { children: ReactNode }) {
  useLockLifecycle();
  const lock = useLock();
  if (!lock.opened) return <View style={{ flex: 1 }}><LockScreen /></View>;
  return (
    <View style={{ flex: 1 }}>
      <View style={{ flex: 1, display: lock.locked ? 'none' : 'flex' }} aria-hidden={lock.locked}
        accessibilityElementsHidden={lock.locked} importantForAccessibility={lock.locked ? 'no-hide-descendants' : 'auto'}>
        {children}
      </View>
      {lock.locked ? <LockScreen /> : lock.covered && <PrivacyCover />}
    </View>
  );
}
