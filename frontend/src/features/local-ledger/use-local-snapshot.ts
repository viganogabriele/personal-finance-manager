import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import type { SetStateAction } from 'react';

import { getProfile } from '../demo/profile';
import { onAutomaticSync } from '../sync/automatic';

import type { LedgerArchive } from './archive';
import { getLocalArchive } from './database';
import { subscribeToArchiveChanges } from './archive-changes';

export type LedgerSnapshot = Awaited<ReturnType<LedgerArchive['snapshot']>>;

type SnapshotState =
  | { status: 'loading' | 'error' }
  | { status: 'ready'; archive: LedgerArchive; snapshot: LedgerSnapshot };
type Ready = Extract<SnapshotState, { status: 'ready' }>;

/**
 * The last snapshot read in this window, per profile. A screen that mounts (a tab opened for the first time, a page
 * pushed on the stack) starts from it instead of a skeleton: no blank frame or layout jump between pages. The focus
 * effect below still re-reads the archive, which answers from its own cache when nothing changed.
 */
let last: { profile: string; state: Ready } | undefined;

function remembered(): SnapshotState {
  return last && last.profile === getProfile() ? last.state : { status: 'loading' };
}

function remember(state: SnapshotState) {
  if (state.status === 'ready') last = { profile: getProfile(), state };
}

export function useLocalSnapshot() {
  const [state, setRawState] = useState<SnapshotState>(remembered);
  const [attempt, setAttempt] = useState(0);

  const setState = useCallback((next: SetStateAction<SnapshotState>) => {
    setRawState(previous => {
      const value = typeof next === 'function' ? next(previous) : next;
      remember(value);
      return value;
    });
  }, []);

  useFocusEffect(useCallback(() => {
    let active = true;
    let request = 0;
    async function read() {
      const current = ++request;
      try {
        const archive = await getLocalArchive();
        if (!archive) throw new Error('Local archive unavailable');
        const snapshot = await archive.snapshot();
        if (active && current === request) setState(previous =>
          previous.status === 'ready' && previous.snapshot === snapshot && previous.archive === archive ? previous : { status: 'ready', archive, snapshot });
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
    const stopChanges = subscribeToArchiveChanges(() => void read());
    return () => { active = false; stop(); stopChanges(); };
    // `attempt` is the retry trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]));

  function retry() {
    setState({ status: 'loading' });
    setAttempt(value => value + 1);
  }

  return { state, retry, setState, refresh: () => setAttempt(value => value + 1) };
}
