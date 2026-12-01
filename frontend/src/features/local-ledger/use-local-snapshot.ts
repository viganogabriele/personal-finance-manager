import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { onAutomaticSync } from '../sync/automatic';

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
    let request = 0;
    async function read() {
      const current = ++request;
      try {
        const archive = await getLocalArchive();
        if (!archive) throw new Error('Local archive unavailable');
        const snapshot = await archive.snapshot();
        if (active && current === request) setState({ status: 'ready', archive, snapshot });
      } catch {
        if (active && current === request) setState({ status: 'error' });
      }
    }
    void read();
    let revision: number | undefined;
    const stop = onAutomaticSync(result => {
      if (result.status === 'done' && result.revision !== revision) {
        revision = result.revision;
        void read();
      }
    });
    return () => { active = false; stop(); };
  }, [attempt]));

  function retry() {
    setState({ status: 'loading' });
    setAttempt(value => value + 1);
  }

  return { state, retry, setState };
}
