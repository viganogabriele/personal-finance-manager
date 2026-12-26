import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useEffectEvent, useState } from 'react';
import { DeviceEventEmitter, View } from 'react-native';

import { parseDraftParams } from '@/features/android-share/parse-share';
import type { WalletDraftInput } from '@/features/android-share/parse-share';
import { setProfile, useProfile } from '@/features/demo/profile';
import { getArchiveForProfile } from '@/features/local-ledger/database';
import { notifyDraftsChanged } from '@/features/local-ledger/use-pending-drafts';
import { walletDraftsUpdated } from '@/features/local-ledger/wallet-intake';
import { useLanguage } from '@/i18n/use-language';
import { Button, Card, EmptyState, ErrorState, LoadingState, PageHeader, Screen } from '@/ui/components';
import { space } from '@/ui/theme';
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
 * ones, and goes there. Never writes silently to the personal archive while browsing the demo profile.
 */
export default function DraftLinkScreen() {
  const { t } = useLanguage();
  const router = useRouter();
  const profile = useProfile();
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
    if (profile !== 'personal' || !link.draft) return;
    saveDraft(link.draft).then(() => saved(), () => setFailed(true));
  }, [profile, link, attempt]);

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
      ) : profile === 'demo' ? (
        <Card>
          <EmptyState icon="inbox" title={t('Sei nel profilo demo')}
            body={t('Questo pagamento riguarda il tuo archivio personale. Passa ai tuoi dati per salvarlo in «Da rivedere».')}
            action={(
              <View style={{ gap: space.sm, width: '100%' }}>
                <Button label={t('Passa ai tuoi dati e salva')} variant="light" onPress={() => setProfile('personal')} />
                <Button label={t('Resta nella demo')} variant="secondary" onPress={() => router.replace('/')} />
              </View>
            )} />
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
