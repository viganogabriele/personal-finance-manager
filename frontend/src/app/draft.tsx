import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useEffectEvent, useState } from 'react';
import { DeviceEventEmitter } from 'react-native';

import { parseDraftParams } from '@/features/android-share/parse-share';
import type { WalletDraftInput } from '@/features/android-share/parse-share';
import { getArchiveForProfile } from '@/features/local-ledger/database';
import { notifyDraftsChanged } from '@/features/local-ledger/use-pending-drafts';
import { walletDraftsUpdated } from '@/features/local-ledger/wallet-intake';
import { useLanguage } from '@/i18n/use-language';
import { Button, Card, EmptyState, ErrorState, LoadingState, PageHeader, Screen } from '@/ui/components';
import { showToast } from '@/ui/toast';

async function saveDraft(draft: WalletDraftInput) {
  const archive = await getArchiveForProfile('personal');
  if (!archive) throw new Error('Archive unavailable');
  await archive.captureDraft(draft);
  DeviceEventEmitter.emit(walletDraftsUpdated);
  notifyDraftsChanged();
}

/**
 * `quadra://draft?merchant=…&amount=…` (Android automations): saves the payment in "Da rivedere", as the Apple Pay
 * ones, and goes there. Balances change only when the draft is confirmed.
 */
export default function DraftLinkScreen() {
  const { t } = useLanguage();
  const router = useRouter();
  const params = useLocalSearchParams<{ merchant?: string; amount?: string; currency?: string; card?: string; date?: string; txId?: string }>();
  const key = JSON.stringify([params.merchant, params.amount, params.currency, params.card, params.date, params.txId]);
  // Read once per link: a retry saves the same draft, never a second one.
  const [link, setLink] = useState(() => ({ key, draft: parseDraftParams(params) }));
  if (link.key !== key) setLink({ key, draft: parseDraftParams(params) });
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const saved = useEffectEvent(() => {
    showToast(t('Bozza salvata in Da rivedere'));
    router.replace('/drafts');
  });
  useEffect(() => {
    if (link.draft) saveDraft(link.draft).then(() => saved(), () => setFailed(true));
  }, [link, attempt]);

  function retry() {
    setFailed(false);
    setAttempt(value => value + 1);
  }

  return (
    <Screen tabBar={false} maxWidth={560}>
      <PageHeader title={t('Nuova bozza')} back={() => router.replace('/')} />
      {!link.draft ? (
        <Card>
          <EmptyState icon="inbox" title={t('Questo link non contiene un pagamento')} body={t('Non è stato salvato niente.')}
            action={<Button label={t('Vai a Da rivedere')} variant="light" onPress={() => router.replace('/drafts')} />} />
        </Card>
      ) : failed ? (
        <>
          <ErrorState title={t('Impossibile salvare la bozza')} body={t('Il pagamento non è stato salvato.')} onRetry={retry} />
          <Button label={t('Vai a Da rivedere')} variant="secondary" fit onPress={() => router.replace('/drafts')} />
        </>
      ) : <LoadingState summary={false} rows={1} />}
    </Screen>
  );
}
