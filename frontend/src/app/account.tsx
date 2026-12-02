import { Link, useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import type { LedgerAccount } from '@/domain/ledger/ledger';
import { moneyFromMinorUnits } from '@/domain/ledger/money';
import { BalanceChart, balancePeriods, type BalancePeriod } from '@/features/accounts/balance-chart';
import { BalanceSheet } from '@/features/accounts/balance-sheet';
import { accountAppearance, lookups, MovementRow } from '@/features/insights/rows';
import { accountBalanceHistory } from '@/features/local-ledger/account-balance-history';
import type { LedgerArchive } from '@/features/local-ledger/archive';
import { AccountEditor } from '@/features/local-ledger/account-editor';
import { today } from '@/features/local-ledger/presentation';
import { type LedgerSnapshot, useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { useLanguage } from '@/i18n/use-language';
import {
  ActionButton, Amount, Button, Card, CardHeader, EmptyState, IconBadge, IconButton, PageHeader, Screen, useLayout,
} from '@/ui/components';
import { dayLabel, formatAmount } from '@/ui/format';
import { color, font, space, type } from '@/ui/theme';

export default function AccountScreen() {
  const { t } = useLanguage();
  const router = useRouter();
  const { id, balance } = useLocalSearchParams<{ id?: string; balance?: string }>();
  const { state, setState, retry } = useLocalSnapshot();
  const back = () => (router.canGoBack() ? router.back() : router.replace('/accounts'));

  const account = state.status === 'ready' ? state.snapshot.accounts.find(item => item.id === id) : undefined;
  if (state.status !== 'ready' || !account) {
    return (
      <Screen tabBar={false}>
        <PageHeader title={t('Conto')} back={back} />
        <Card>
          <EmptyState icon="wallet"
            title={t(state.status === 'loading' ? 'Apertura archivio…' : state.status === 'error' ? 'Impossibile aprire l’archivio locale.' : 'Conto non trovato')}
            action={state.status === 'error' ? <Button label={t('Riprova')} variant="secondary" onPress={retry} /> : undefined} />
        </Card>
      </Screen>
    );
  }
  const refresh = async () => {
    setState({ status: 'ready', archive: state.archive, snapshot: await state.archive.snapshot() });
  };
  return <AccountDetail account={account} snapshot={state.snapshot} archive={state.archive} refresh={refresh} back={back} openBalance={balance === '1'} />;
}

function AccountDetail({ account, snapshot, archive, refresh, back, openBalance }: {
  account: LedgerAccount;
  snapshot: LedgerSnapshot;
  archive: LedgerArchive;
  refresh: () => Promise<void>;
  back: () => void;
  openBalance: boolean;
}) {
  const { t, language } = useLanguage();
  const { desktop } = useLayout();
  const [editing, setEditing] = useState(false);
  const [balancing, setBalancing] = useState(openBalance);
  const [period, setPeriod] = useState<BalancePeriod>('1M');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const look = accountAppearance(account);
  const balance = snapshot.balances.get(account.id) ?? moneyFromMinorUnits(0, account.currency);
  const lookup = useMemo(() => lookups(snapshot), [snapshot]);
  const entries = useMemo(() => snapshot.entries
    .filter(({ movement }) => movement.type === 'transfer'
      ? movement.fromAccountId === account.id || movement.toAccountId === account.id
      : movement.accountId === account.id)
    .sort((a, b) => b.movement.date.localeCompare(a.movement.date)), [snapshot.entries, account.id]);

  const end = today();
  const days = balancePeriods.find(item => item.key === period)!.days;
  const history = useMemo(() => accountBalanceHistory(snapshot, entries, [account.id], end, days)
    .get(account.id) ?? [], [snapshot, entries, account.id, end, days]);
  // Change since the last day of the previous month, whatever the chart period is.
  const sinceMonthStart = useMemo(() => {
    const points = accountBalanceHistory(snapshot, entries, [account.id], end, Number(end.slice(8)) + 1).get(account.id) ?? [];
    return points.length ? balance.minorUnits - points[0].value : 0;
  }, [snapshot, entries, account.id, end, balance.minorUnits]);

  async function toggleFavorite() {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await archive.setAccountFavorite(account.id, !account.favorite);
      await refresh();
    } catch {
      setError(t('Impossibile aggiornare il conto.'));
    } finally {
      setBusy(false);
    }
  }

  async function toggleArchived() {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await archive.setAccountArchived(account.id, !account.archived);
      await refresh();
    } catch {
      setError(t('Impossibile aggiornare il conto.'));
    } finally {
      setBusy(false);
    }
  }

  if (editing) return <AccountEditor account={account} snapshot={snapshot} archive={archive} desktop={desktop}
    close={() => setEditing(false)} saved={async () => { await refresh(); setEditing(false); }} />;

  // Transfers between accounts open the add card on "transfer": top up pulls from another account, withdraw sends to cash.
  const others = snapshot.accounts.filter(item => item.id !== account.id && !item.archived);
  const preferredSource = others.find(item => item.id === snapshot.preferences.default_account) ?? others[0];
  const cash = others.find(item => item.kind === 'cash');
  const transfer = (params: { from?: string; to?: string }) => ({
    pathname: '/movement' as const, params: { kind: 'transfer', origin: 'account', ...params },
  });

  const header = (
    <PageHeader title={account.name}
      subtitle={account.archived ? `${account.currency} · ${t('Archiviato')}` : account.currency}
      back={back} />
  );

  const hero = (
    <View style={styles.hero}>
      <View style={styles.heroLabel}>
        <IconBadge icon={look.icon} tint={look.color} size={24} />
        <Text style={type.caption}>{t(account.includeInTotal === 0 ? 'Saldo · fuori dal totale' : 'Saldo · conta nel totale')}</Text>
      </View>
      <Amount value={balance} size={desktop ? 48 : 44} tone={balance.minorUnits < 0 ? 'negative' : undefined} style={{ textAlign: 'center' }} />
      <Text style={[type.caption, { color: sinceMonthStart === 0 ? color.textSecondary : sinceMonthStart > 0 ? color.positive : color.negative }]}>
        {t('{0} questo mese', formatAmount(moneyFromMinorUnits(sinceMonthStart, account.currency), language, true))}
      </Text>
    </View>
  );

  const chart = (
    <Card>
      <BalanceChart values={history.map(point => point.value)} period={period} onPeriod={setPeriod} tint={look.color} />
    </Card>
  );

  const actions = (
    <View style={styles.actions}>
      <ActionButton icon="arrowDown" label={t('Ricarica')} disabled={!others.length || account.archived} href={transfer({ from: preferredSource?.id, to: account.id })} />
      <ActionButton icon="arrowUp" label={t('Preleva')} disabled={!others.length || account.archived} href={transfer({ from: account.id, to: cash?.id })} />
      <ActionButton icon="transfer" label={t('Trasferisci')} disabled={!others.length || account.archived} href={transfer({ from: account.id })} />
      <ActionButton icon="balance" label={t('Bilancio')} onPress={() => setBalancing(true)} />
      <ActionButton icon="edit" label={t('Modifica')} onPress={() => setEditing(true)} />
      <ActionButton icon="star" label={t('Preferito')} active={!!account.favorite} disabled={busy} onPress={() => void toggleFavorite()} />
    </View>
  );

  const shown = entries.slice(0, desktop ? 20 : 8);
  const list = (
    <Card padded={false}>
      <View style={{ padding: space.lg, paddingBottom: space.sm }}>
        <CardHeader title={t('Movimenti')} right={(
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
            <Link href="/movements" style={styles.all}>{t('Tutti')}</Link>
            {!account.archived && <IconButton icon="plus" label={t('Aggiungi movimento')}
              href={{ pathname: '/movement', params: { account: account.id, origin: 'account' } }} />}
          </View>
        )} />
      </View>
      {!shown.length && <View style={{ padding: space.lg }}><EmptyState icon="list" title={t('Nessun movimento registrato.')}
        body={t('Con Bilancio scrivi il saldo che hai davvero: Quadra parte da lì.')}
        action={<Button label={t('Bilancio')} variant="secondary" compact onPress={() => setBalancing(true)} />} /></View>}
      <View style={{ paddingHorizontal: space.sm, paddingBottom: space.sm }}>
        {shown.map(({ movement }, index) => (
          <View key={movement.id} style={{ gap: space.xs }}>
            {shown[index - 1]?.movement.date !== movement.date && <Text style={styles.day}>{dayLabel(movement.date, language)}</Text>}
            <MovementRow movement={movement} lookup={lookup} showDate={false} accountId={account.id} />
          </View>
        ))}
      </View>
    </Card>
  );

  const footer = (
    <View style={{ gap: space.sm, alignItems: 'center' }}>
      {!!error && <Text accessibilityRole="alert" style={{ color: color.negative, fontFamily: font.regular }}>{error}</Text>}
      <Button label={t(account.archived ? 'Riattiva conto' : 'Archivia conto')} variant="ghost" compact disabled={busy} onPress={() => void toggleArchived()} />
    </View>
  );

  const sheet = <BalanceSheet visible={balancing} onClose={() => setBalancing(false)} account={account} snapshot={snapshot} archive={archive}
    onDone={async () => { setBalancing(false); await refresh(); }} />;

  if (!desktop) {
    return (
      <Screen tabBar={false}>
        {header}{hero}{chart}{actions}{list}{footer}{sheet}
      </Screen>
    );
  }
  return (
    <Screen tabBar={false} scroll={false}>
      {header}
      <View style={{ flex: 1, flexDirection: 'row', gap: space.lg }}>
        <ScrollView style={{ flex: 1, minWidth: 0 }} contentContainerStyle={{ gap: space.lg, paddingBottom: space.xxl }}>
          {hero}{chart}{actions}{footer}
        </ScrollView>
        <ScrollView style={{ flex: 1.2, minWidth: 0 }} contentContainerStyle={{ paddingBottom: space.xxl }}>{list}</ScrollView>
      </View>
      {sheet}
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', gap: 6, paddingVertical: space.sm },
  heroLabel: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  actions: { flexDirection: 'row', justifyContent: 'space-between', gap: space.xs },
  all: { fontFamily: font.medium, fontSize: 13, color: color.textSecondary },
  day: { fontFamily: font.semibold, fontSize: 13, color: color.textSecondary, paddingHorizontal: 12, paddingTop: space.sm },
});
