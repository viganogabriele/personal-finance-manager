import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';

import type { PaymentDraft } from '@/domain/ledger/payment-draft';
import { confirmDraftCard, discardDraft } from '@/features/drafts/draft-actions';
import { DraftReview } from '@/features/drafts/draft-review';
import { refreshDraftQueue, useDraftQueue } from '@/features/drafts/use-draft-queue';
import { useDraftRunner } from '@/features/drafts/use-draft-runner';
import { DraftCard } from '@/features/local-ledger/draft-card';
import { useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { useLanguage } from '@/i18n/use-language';
import { Amount, Button, Card, CardHeader, EmptyState, ErrorState, ListRow, LoadingState, PageHeader, Screen, useLayout } from '@/ui/components';
import { shortDate } from '@/ui/format';
import type { IconName } from '@/ui/icon';
import { color, space, type } from '@/ui/theme';

const states = { pending: 'Da rivedere', confirmed: 'Registrata', matched: 'Abbinata', discarded: 'Scartata' } as const;
const stateIcons: Record<PaymentDraft['status'], IconName> = { pending: 'inbox', confirmed: 'check', matched: 'transfer', discarded: 'close' };
/** "Già gestite" is history: the latest few, the rest on request. */
const handledPreview = 5;

/**
 * Da rivedere: payments that arrived from Wallet, a receipt or "Salva come bozza" and do not touch the balances until
 * confirmed. Quick cards to confirm in one tap, the full review of one draft in a sheet (`?id=` opens it), and the
 * short history of the drafts already handled. The same cards also sit at the top of Movimenti.
 */
export default function DraftsScreen() {
  const { t, language } = useLanguage();
  const router = useRouter();
  const { desktop } = useLayout();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { state, retry, setState } = useLocalSnapshot();
  const queueState = useDraftQueue();
  const { queue } = queueState;
  const archive = state.status === 'ready' ? state.archive : undefined;
  const { busy, error, run, clearError } = useDraftRunner(archive, async () => {
    if (archive) setState({ status: 'ready', archive, snapshot: await archive.snapshot() });
  });
  // The draft under review: the route id first (links from Categorie and from "Salva come bozza"), then Modifica.
  const [selected, setSelected] = useState<string | undefined>(id);
  const [routeId, setRouteId] = useState(id);
  if (routeId !== id) { setRouteId(id); setSelected(id); }
  const [showAll, setShowAll] = useState(false);

  const pending = queue.drafts.filter(draft => draft.status === 'pending');
  const handled = queue.drafts.filter(draft => draft.status !== 'pending');
  const reviewing = pending.find(draft => draft.id === selected);

  function closeReview() {
    setSelected(undefined);
    clearError();
    if (id) router.setParams({ id: undefined });
  }

  const header = (
    <PageHeader title={t('Da rivedere')} subtitle={t('Pagamenti da confermare: non cambiano i saldi finché non li registri')}
      back={desktop ? undefined : () => (router.canGoBack() ? router.back() : router.dismissTo('/movements'))} />
  );

  if (state.status === 'error' || queueState.status === 'error') {
    return (
      <Screen tabBar={false}>
        {header}
        <ErrorState title={t('Impossibile aprire la coda locale.')} onRetry={() => { retry(); refreshDraftQueue(); }} />
      </Screen>
    );
  }
  if (state.status !== 'ready' || queueState.status === 'loading') {
    return <Screen tabBar={false}>{header}<LoadingState summary={false} rows={2} /></Screen>;
  }
  const { snapshot } = state;
  const failure = t('Controlla importo, data, conto e categoria. La spesa da abbinare deve corrispondere alla bozza.');

  const pendingBlock = pending.length === 0 ? (
    <Card>
      <EmptyState icon="inbox" title={t('Niente da confermare')}
        body={Platform.OS === 'ios'
          ? t('Qui arrivano i pagamenti di Wallet, gli scontrini e le spese salvate come bozza: li confermi in un tocco.')
          : Platform.OS === 'android'
            ? t('Qui arrivano i pagamenti automatici, gli scontrini e le spese salvate come bozza: li confermi in un tocco.')
            : t('Qui arrivano i pagamenti da iPhone o Android, gli scontrini e le spese salvate come bozza: li confermi in un tocco.')}
        action={snapshot.accounts.some(account => !account.archived)
          ? <Button label={t('Vai ai movimenti')} icon="list" variant="secondary" compact href="/movements" /> : undefined} />
    </Card>
  ) : (
    <View style={{ gap: space.md }}>
      <Text style={[type.label, styles.section]}>{pending.length === 1 ? t('1 in attesa') : t('{0} in attesa', pending.length)}</Text>
      {!!error && !reviewing && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      <View style={styles.grid}>
        {pending.map(draft => (
          <View key={draft.id} style={styles.cell}>
            <DraftCard draft={draft} snapshot={snapshot} rules={queue.rules} preferences={snapshot.preferences} busy={busy}
              photo={queue.photos[draft.id]}
              onConfirm={choice => void run(async store => {
                const { refundFailed } = await confirmDraftCard(store, draft, choice);
                return refundFailed ? t('Spesa registrata, ma il rimborso no. Aggiungilo dal movimento.') : t('Spesa registrata.');
              }, failure)}
              onEdit={() => { clearError(); setSelected(draft.id); }}
              onDiscard={() => void run(async store => {
                await discardDraft(store, draft.id);
                return t('Bozza scartata.');
              }, t('Impossibile scartare la bozza.'))} />
          </View>
        ))}
      </View>
    </View>
  );

  const visibleHandled = showAll ? handled : handled.slice(0, handledPreview);
  const history = handled.length > 0 && (
    <Card>
      <CardHeader icon="check" title={t('Già gestite')} right={<Text style={type.caption}>{handled.length}</Text>} />
      <View>
        {visibleHandled.map(draft => (
          <ListRow key={draft.id} flat icon={stateIcons[draft.status]} title={draft.details.merchant || draft.details.note || t('Spesa')}
            tint={draft.status === 'discarded' ? undefined : color.positive}
            subtitle={`${t(states[draft.status])}${draft.details.date ? `, ${shortDate(draft.details.date, language)}` : ''}`}
            right={draft.details.amount ? <Amount value={draft.details.amount} /> : undefined}
            href={draft.movementId ? { pathname: '/movement', params: { id: draft.movementId } } : undefined} />
        ))}
      </View>
      {handled.length > handledPreview && (
        <Button variant="ghost" compact label={showAll ? t('Mostra meno') : t('Mostra tutte ({0})', handled.length)} onPress={() => setShowAll(!showAll)} />
      )}
    </Card>
  );

  const review = (
    <DraftReview draft={reviewing} snapshot={snapshot} rules={queue.rules} drafts={queue.drafts} photo={reviewing && queue.photos[reviewing.id]}
      busy={busy} error={error} run={run} onClose={closeReview} />
  );

  return (
    <Screen tabBar={false} maxWidth={1120}>
      {header}
      {desktop ? (
        <View style={styles.columns}>
          <View style={styles.main}>{pendingBlock}</View>
          {history ? <View style={styles.side}>{history}</View> : null}
        </View>
      ) : (
        <>
          {pendingBlock}
          {history}
        </>
      )}
      {review}
    </Screen>
  );
}

const styles = StyleSheet.create({
  columns: { flexDirection: 'row', alignItems: 'flex-start', gap: space.xl },
  main: { flex: 1, minWidth: 0 },
  side: { width: 360, flexShrink: 0 },
  section: { paddingHorizontal: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  cell: { flexGrow: 1, flexBasis: 320, minWidth: 0 },
  error: { ...type.caption, color: color.negative },
});
