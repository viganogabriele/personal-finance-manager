import { useRef, useState } from 'react';

import type { LedgerArchive } from '@/features/local-ledger/archive';
import { showToast } from '@/ui/toast';

import { refreshDraftQueue } from './use-draft-queue';

/**
 * Runs one change to the review queue at a time: busy while it runs, then the queue (every screen, badges included)
 * and the caller's snapshot are re-read once. `action` returns the notice to show, or nothing.
 */
export function useDraftRunner(archive: LedgerArchive | undefined, onChanged: () => Promise<void> | void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const working = useRef(false);

  async function run(action: (store: LedgerArchive) => Promise<string | void>, failure: string) {
    if (!archive || working.current) return false;
    working.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const notice = await action(archive);
      refreshDraftQueue();
      await onChanged();
      if (notice) showToast(notice);
      return true;
    } catch {
      setError(failure);
      return false;
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  return { busy, error, run, clearError: () => setError(undefined) };
}
