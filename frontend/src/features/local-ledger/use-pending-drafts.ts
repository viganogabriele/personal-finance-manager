import { useEffect, useState } from 'react';

import { getLocalArchive } from './database';
import { subscribeToArchiveChanges } from './archive-changes';

/**
 * Number of payment drafts waiting for review, shown as the badge on "Da rivedere".
 * `refreshKey` lets callers outside the screen navigators (the desktop sidebar) re-read it after navigation.
 */
export function usePendingDraftCount(refreshKey?: string) {
  const [count, setCount] = useState(0);

  useEffect(() => {
    let active = true;
    async function read() {
      try {
        const archive = await getLocalArchive();
        const drafts = await archive?.listDrafts();
        if (active && drafts) setCount(drafts.filter(draft => draft.status === 'pending').length);
      } catch {
        // The badge is a hint: when the archive is unavailable the screens show their own error.
      }
    }
    void read();
    const stop = subscribeToArchiveChanges(() => void read());
    return () => { active = false; stop(); };
  }, [refreshKey]);

  return count;
}
