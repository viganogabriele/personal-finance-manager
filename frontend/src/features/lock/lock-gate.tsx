import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { AppState, Modal, Platform, StyleSheet, View } from 'react-native';
import { FullWindowOverlay } from 'react-native-screens';

import { closeAllOverlays } from '@/ui/overlay';

import { LockScreen, PrivacyCover } from './lock-screen';
import { setPrivacyScreenEnabled } from './screen-privacy';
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
 * The lock screen and the cover must also sit above what the system draws over the app: native modals (the add card,
 * the receipt) and open React Native modals.
 */
function LockLayer({ children }: { children: ReactNode }) {
  if (Platform.OS === 'ios') {
    return <FullWindowOverlay><View style={StyleSheet.absoluteFill}>{children}</View></FullWindowOverlay>;
  }
  if (Platform.OS === 'android') {
    return (
      <Modal visible transparent={false} statusBarTranslucent animationType="none" onRequestClose={() => {}}>
        <View style={{ flex: 1 }}>{children}</View>
      </Modal>
    );
  }
  return <View style={[StyleSheet.absoluteFill, { zIndex: 9999 }]}>{children}</View>;
}

/**
 * The lock as a layer above the navigation (P7-01), so a direct link cannot get around it. Until the first unlock the
 * app is not rendered at all (no amount in the page); a later lock hides the screens without losing where you were.
 */
export function LockGate({ children }: { children: ReactNode }) {
  useLockLifecycle();
  const lock = useLock();
  useEffect(() => { setPrivacyScreenEnabled(lock.active); }, [lock.active]);
  useEffect(() => { if (lock.locked || lock.covered) closeAllOverlays(); }, [lock.locked, lock.covered]);
  if (!lock.opened) return <View style={{ flex: 1 }}><LockScreen /></View>;
  return (
    <View style={{ flex: 1 }}>
      <View style={{ flex: 1, display: lock.locked ? 'none' : 'flex' }} aria-hidden={lock.locked}
        accessibilityElementsHidden={lock.locked} importantForAccessibility={lock.locked ? 'no-hide-descendants' : 'auto'}>
        {children}
      </View>
      {(lock.locked || lock.covered) && <LockLayer>{lock.locked ? <LockScreen /> : <PrivacyCover />}</LockLayer>}
    </View>
  );
}
