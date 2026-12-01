import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import type { LedgerArchive } from './archive';
import { getLocalArchive } from './database';

export type LedgerSnapshot = Awaited<ReturnType<LedgerArchive['snapshot']>>;

type SnapshotState =
  | { status: 'loading' | 'error' }
  | { status: 'ready'; archive: LedgerArchive; snapshot: LedgerSnapshot };

export function useLocalSnapshot() {
  const [state, setState] = useState<SnapshotState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useFocusEffect(useCallback(() => {
    let active = true;
    void (async () => {
      try {
        const archive = await getLocalArchive();
        if (!archive) throw new Error('Local archive unavailable');
        const snapshot = await archive.snapshot();
        if (active) setState({ status: 'ready', archive, snapshot });
      } catch {
        if (active) setState({ status: 'error' });
      }
    })();
    return () => { active = false; };
  }, [attempt]));

  function retry() {
    setState({ status: 'loading' });
    setAttempt(value => value + 1);
  }

  return { state, retry, setState };
}
