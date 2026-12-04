import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { DeviceEventEmitter } from 'react-native';

import type { MerchantRule } from '@/domain/ledger/merchant-rule';
import type { PaymentDraft } from '@/domain/ledger/payment-draft';
import { getProfile } from '@/features/demo/profile';
import { subscribeToArchiveChanges } from '@/features/local-ledger/archive-changes';
import { getLocalArchive } from '@/features/local-ledger/database';
import { notifyDraftsChanged } from '@/features/local-ledger/use-pending-drafts';
import { walletDraftsUpdated } from '@/features/local-ledger/wallet-intake';
import { availablePhoto } from '@/features/receipts/photo';

/** Everything the review queue shows besides the ledger snapshot (which comes from `useLocalSnapshot`). */
export type DraftQueue = {
  drafts: PaymentDraft[];
  rules: MerchantRule[];
  /** Draft id → receipt photo, only for pending receipt drafts. */
  photos: Record<string, string>;
};

type QueueState = { status: 'loading' | 'error' | 'ready'; queue: DraftQueue };

const empty: DraftQueue = { drafts: [], rules: [], photos: {} };

/**
 * Last queue read in this window, per profile: Movimenti and /drafts start from it, so opening the page shows the
 * cards at once instead of a skeleton (the old screen read snapshot, drafts, rules, preferences and photos one after
 * the other on every focus and every change).
 */
let last: { profile: string; queue: DraftQueue } | undefined;
const listeners = new Set<() => void>();

function remembered(): QueueState {
  return last && last.profile === getProfile() ? { status: 'ready', queue: last.queue } : { status: 'loading', queue: empty };
}

async function readQueue(previous: DraftQueue): Promise<DraftQueue | null> {
  const store = await getLocalArchive();
  if (!store) return null;
  const [drafts, rules] = await Promise.all([store.listDrafts(), store.listMerchantRules()]);
  // Photos are read once per draft and kept: they never change while the draft is pending.
  const photos: Record<string, string> = {};
  await Promise.all(drafts.filter(draft => draft.source === 'receipt' && draft.status === 'pending').map(async draft => {
    if (previous.photos[draft.id]) { photos[draft.id] = previous.photos[draft.id]; return; }
    const reference = await store.receiptPhoto('draft', draft.id);
    const uri = reference ? availablePhoto(reference) : undefined;
    if (uri) photos[draft.id] = uri;
  }));
  return { drafts, rules, photos };
}

/** Re-reads the queue in every mounted screen of this window and updates the badges. Call after any change. */
export function refreshDraftQueue() {
  listeners.forEach(listener => listener());
  notifyDraftsChanged();
}

/** The payment drafts (pending and handled), the merchant rules and the receipt photos, kept in sync across screens. */
export function useDraftQueue() {
  const [state, setState] = useState<QueueState>(remembered);

  useFocusEffect(useCallback(() => {
    let active = true;
    let request = 0;
    async function read() {
      const current = ++request;
      try {
        const queue = await readQueue(last?.queue ?? empty);
        if (!active || current !== request) return;
        if (!queue) { setState({ status: 'error', queue: empty }); return; }
        last = { profile: getProfile(), queue };
        setState({ status: 'ready', queue });
      } catch {
        if (active && current === request) setState(previous => previous.status === 'ready' ? previous : { status: 'error', queue: empty });
      }
    }
    void read();
    listeners.add(read);
    const stop = subscribeToArchiveChanges(() => void read());
    const wallet = DeviceEventEmitter.addListener(walletDraftsUpdated, () => void read());
    return () => { active = false; listeners.delete(read); stop(); wallet.remove(); };
  }, []));

  return state;
}
