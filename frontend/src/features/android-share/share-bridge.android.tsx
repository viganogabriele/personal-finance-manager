import { requireOptionalNativeModule } from 'expo';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { useRootNavigationState, useRouter } from 'expo-router';
import { useEffect, useEffectEvent, useRef } from 'react';
import { AppState } from 'react-native';

import { getLock, useLock } from '@/features/lock/store';

import { normalizeSharedText } from './parse-share';
import { registerSharedPhoto } from './share-store';

type Share = { id: string; kind: 'image'; uri: string } | { id: string; kind: 'text'; text: string };
type ShareModule = {
  drainPendingShares: () => Promise<Share[]>;
  releaseSharedFile?: (uri: string) => void;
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
 * until the person confirms. Multiple shares arriving while locked wait in a FIFO queue without overwriting each other.
 */
export default function AndroidShareBridge() {
  const router = useRouter();
  const navigationReady = Boolean(useRootNavigationState()?.key);
  const { active, opened, locked } = useLock();
  const queue = useRef<Share[]>([]);
  const seen = useRef(new Set<string>());

  const openNext = useEffectEvent(() => {
    if (!navigationReady || !ready() || !queue.current.length) return;
    const share = queue.current.shift()!;
    if (share.kind === 'image') {
      const shareId = registerSharedPhoto(share.uri, () => {
        try { native?.releaseSharedFile?.(share.uri); } catch { /* ignore */ }
      });
      router.push({ pathname: '/receipt', params: { shareId } });
      return;
    }
    const phrase = normalizeSharedText(share.text);
    if (phrase) router.push({ pathname: '/movement', params: { phrase } });
  });

  useEffect(() => {
    if (!native) return;
    // The event only says something arrived: draining the native FIFO queue ensures every item is handled once.
    const drain = () => void native.drainPendingShares().then(items => {
      if (!Array.isArray(items) || !items.length) return;
      for (const share of items) {
        if (!share?.id || seen.current.has(share.id)) continue;
        seen.current.add(share.id);
        queue.current.push(share);
      }
      if (seen.current.size > 100) {
        const recent = [...seen.current].slice(-50);
        seen.current = new Set(recent);
      }
      openNext();
    }).catch(() => {});
    drain();
    const appState = AppState.addEventListener('change', state => { if (state === 'active') drain(); });
    const received = native.addListener('onShareReceived', drain);
    return () => { appState.remove(); received.remove(); };
  }, []);

  // What waited for the navigation or for the unlock opens in FIFO order now.
  useEffect(() => { openNext(); }, [navigationReady, active, opened, locked]);

  return null;
}
