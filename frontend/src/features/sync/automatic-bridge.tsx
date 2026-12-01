import { useEffect } from 'react';
import { AppState } from 'react-native';

import { syncAutomatically } from './automatic';

export default function AutomaticSyncBridge() {
  useEffect(() => {
    const sync = () => {
      if (AppState.currentState === 'active') void syncAutomatically().catch(() => undefined);
    };
    sync();
    const subscription = AppState.addEventListener('change', sync);
    const browser = typeof window !== 'undefined' && typeof document !== 'undefined' ? window : undefined;
    browser?.addEventListener('online', sync);
    const interval = setInterval(sync, 60_000);
    return () => {
      clearInterval(interval);
      subscription.remove();
      browser?.removeEventListener('online', sync);
    };
  }, []);
  return null;
}
