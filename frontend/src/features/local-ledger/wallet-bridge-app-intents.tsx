import { getPendingInvocationsAsync, removePendingInvocationAsync, useAppIntents } from 'expo-app-intents';
import type { AppIntentInvocation } from 'expo-app-intents';
import { useEffect } from 'react';
import { AppState, DeviceEventEmitter } from 'react-native';

import { getArchiveForProfile } from './database';
import { receiveWalletDrafts, walletDraftIntent, walletDraftsUpdated } from './wallet-intake';

async function receive(invocations: AppIntentInvocation[]) {
  if (!invocations.some(invocation => invocation.name === walletDraftIntent)) return;
  const archive = await getArchiveForProfile('personal');
  if (!archive) return;
  const result = await receiveWalletDrafts(invocations, draft => archive.captureDraft(draft), removePendingInvocationAsync);
  if (result.received > 0) DeviceEventEmitter.emit(walletDraftsUpdated);
}

export default function AppIntentsWalletBridge() {
  useAppIntents(async (pending, recent) => {
    try {
      await receive(recent && !pending.some(invocation => invocation.id === recent.id) ? [...pending, recent] : pending);
    } catch {
      // Initialization can be retried on the next foreground delivery.
    }
  });

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') void getPendingInvocationsAsync().then(receive).catch(() => {});
    });
    return () => subscription.remove();
  }, []);
  return null;
}
