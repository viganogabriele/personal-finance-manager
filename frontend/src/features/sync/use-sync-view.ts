import { useSyncExternalStore } from 'react';

import { useProfile } from '../demo/profile';
import { getAutomaticSyncStatus, subscribeAutomaticSyncStatus } from './status';
import { describeSyncStatus } from './status-view';
import type { SyncView } from './status-view';

/** The automatic sync status as an indicator (P4); undefined in the demo profile and while nothing is known. */
export function useSyncView(): SyncView | undefined {
  const profile = useProfile();
  const status = useSyncExternalStore(subscribeAutomaticSyncStatus, getAutomaticSyncStatus, getAutomaticSyncStatus);
  return profile === 'demo' ? undefined : describeSyncStatus(status);
}
