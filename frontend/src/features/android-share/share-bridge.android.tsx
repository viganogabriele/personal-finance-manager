import { requireOptionalNativeModule } from 'expo';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { useRootNavigationState, useRouter } from 'expo-router';
import { useEffect, useEffectEvent, useRef } from 'react';
import { AppState } from 'react-native';

import { getLock, useLock } from '@/features/lock/store';

import { normalizeSharedText } from './parse-share';

type Share = { kind: 'image'; uri: string } | { kind: 'text'; text: string };
type ShareModule = {
  consumePendingShare: () => Promise<Share | null>;
  addListener: (event: 'onShareReceived', listener: () => void) => { remove: () => void };
};

const inExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
const native = inExpoGo ? null : requireOptionalNativeModule<ShareModule>('QuadraAndroidSystem');

/** A screen can open only once Quadra is unlocked: before the first unlock there is nothing to navigate to. */
function ready() {
  const lock = getLock();
  return !lock.active || (lock.opened && !lock.locked);
}

/**
 * "Condividi → Quadra" on Android: a picture is read as a receipt, a text fills a new movement. Nothing is saved
 * until the person confirms. While Quadra is locked the share waits here.
 */
export default function AndroidShareBridge() {
  const router = useRouter();
  const navigationReady = Boolean(useRootNavigationState()?.key);
  const { active, opened, locked } = useLock();
  const pending = useRef<Share>(undefined);

  const open = useEffectEvent(() => {
    const share = pending.current;
    if (!share || !navigationReady || !ready()) return;
    pending.current = undefined;
    if (share.kind === 'image') {
      router.push({ pathname: '/receipt', params: { uri: share.uri } });
      return;
    }
    const phrase = normalizeSharedText(share.text);
    if (phrase) router.push({ pathname: '/movement', params: { phrase } });
  });

  useEffect(() => {
    if (!native) return;
    // The event only says that something arrived: taking it from the module makes sure it is handled once.
    const consume = () => void native.consumePendingShare().then(share => {
      if (!share) return;
      pending.current = share;
      open();
    }).catch(() => {});
    consume();
    const appState = AppState.addEventListener('change', state => { if (state === 'active') consume(); });
    const received = native.addListener('onShareReceived', consume);
    return () => { appState.remove(); received.remove(); };
  }, []);

  // What waited for the navigation or for the unlock opens now.
  useEffect(() => { open(); }, [navigationReady, active, opened, locked]);

  return null;
}
