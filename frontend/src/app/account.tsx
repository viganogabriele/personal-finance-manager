import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback } from 'react';

import { AccountDetail } from '@/features/accounts/account-detail';
import { AccountsScreen } from '@/features/accounts/accounts-screen';
import { useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { useLanguage } from '@/i18n/use-language';
import { ArchiveStatus, Button, Card, EmptyState, PageHeader, Screen, Skeleton, useLayout } from '@/ui/components';
import { radius } from '@/ui/theme';

/** Account detail: a page on iPhone, a panel over the veiled list of Conti on desktop. */
export default function AccountScreen() {
  const { t } = useLanguage();
  const router = useRouter();
  const { desktop } = useLayout();
  const { id, balance } = useLocalSearchParams<{ id?: string; balance?: string }>();
  const { state, setState, retry } = useLocalSnapshot();
  const back = useCallback(() => (router.canGoBack() ? router.back() : router.replace('/accounts')), [router]);

  if (desktop) return <AccountsScreen panelId={id ?? ''} closePanel={back} openBalance={balance === '1'} />;

  const account = state.status === 'ready' ? state.snapshot.accounts.find(item => item.id === id) : undefined;
  if (state.status !== 'ready' || !account) {
    return (
      <Screen tabBar={false}>
        <PageHeader title={t('Conto')} back={back} />
        {state.status === 'loading' ? <Skeleton height={220} round={radius.card} /> : state.status === 'error' ? (
          <ArchiveStatus status="error" onRetry={retry} />
        ) : (
          <Card>
            <EmptyState icon="wallet" title={t('Conto non trovato')}
              action={<Button label={t('Tutti i conti')} variant="secondary" onPress={() => router.replace('/accounts')} />} />
          </Card>
        )}
      </Screen>
    );
  }
  const refresh = async () => {
    setState({ status: 'ready', archive: state.archive, snapshot: await state.archive.snapshot() });
  };
  return <AccountDetail account={account} snapshot={state.snapshot} archive={state.archive} refresh={refresh} back={back} openBalance={balance === '1'} />;
}
