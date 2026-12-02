import { useEffect, useState } from 'react';

import type { PaymentDraft } from '@/domain/ledger/payment-draft';
import { getLocalArchive } from './database';
import { subscribeToArchiveChanges } from './archive-changes';

const listeners = new Set<() => void>();

/** Tells every badge in this window that drafts changed (the archive channel only reaches other tabs). */
export function notifyDraftsChanged() {
  listeners.forEach(listener => listener());
}

/**
 * Payment drafts waiting for review, newest first.
 * `refreshKey` lets callers outside the screen navigators (the desktop sidebar) re-read them after navigation.
 */
export function usePendingDrafts(refreshKey?: string) {
  const [drafts, setDrafts] = useState<PaymentDraft[]>([]);

  useEffect(() => {
    let active = true;
    async function read() {
      try {
        const archive = await getLocalArchive();
        const all = await archive?.listDrafts();
        if (active && all) setDrafts(all.filter(draft => draft.status === 'pending'));
      } catch {
        // The badge is a hint: when the archive is unavailable the screens show their own error.
      }
    }
    void read();
    const stop = subscribeToArchiveChanges(() => void read());
    const refresh = () => void read();
    listeners.add(refresh);
    return () => { active = false; stop(); listeners.delete(refresh); };
  }, [refreshKey]);

  return drafts;
}

/** Number of payment drafts waiting for review, shown as the badge on "Da rivedere". */
export function usePendingDraftCount(refreshKey?: string) {
  return usePendingDrafts(refreshKey).length;
}
