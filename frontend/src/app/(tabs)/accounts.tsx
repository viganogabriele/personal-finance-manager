import { useValuationCurrency } from '@/features/local-ledger/use-valuation-currency';
import { useLedgerPresentation } from '@/features/local-ledger/use-ledger-presentation';
import { AccountEditor, type Kind } from '@/features/local-ledger/account-editor';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { LedgerAccount } from '@/domain/ledger/ledger';
import { parseReferenceQuote, referenceTotal, totalsByCurrency } from '@/domain/ledger/planning';
import { accountAppearance } from '@/features/insights/rows';
import { accountBalanceHistory } from '@/features/local-ledger/account-balance-history';

import { today } from '@/features/local-ledger/presentation';
import { type LedgerSnapshot, useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { useLanguage } from '@/i18n/use-language';
import { BalanceLine } from '@/ui/balance-line';
import { MiniBars } from '@/ui/charts';
import {
  Amount, Button, Card, CardHeader, Columns, EmptyState, IconBadge, IconButton, Inset, ListRow, PageHeader, Screen, useLayout,
} from '@/ui/components';
import { Icon, type IconName } from '@/ui/icon';
import { color, space, type } from '@/ui/theme';

const starters: { kind: Kind; name: string; icon: IconName; tint: string }[] = [
  { kind: 'cash', name: 'Contanti', icon: 'money', tint: color.positive },
  { kind: 'bank', name: 'Conto corrente', icon: 'bank', tint: color.blue },
  { kind: 'card', name: 'Carta di credito', icon: 'balance', tint: color.orange },
  { kind: 'savings', name: 'Risparmi', icon: 'savings', tint: color.purple },
];

function orderedAccounts(accounts: LedgerAccount[], order: string[]) {
  const remaining = new Map(accounts.map(account => [account.id, account]));
  const ordered: LedgerAccount[] = [];
  for (const id of order) {
    const account = remaining.get(id);
    if (!account) continue;
    ordered.push(account);
    remaining.delete(id);
  }
  return [...ordered, ...remaining.values()];
}

export default function AccountsScreen() {
  const { t } = useLanguage();
  const router = useRouter();
  const { desktop, ready } = useLayout();
  const { create, edit, kind: presetKind } = useLocalSearchParams<{ create?: string; edit?: string; kind?: string }>();
  const { state, setState, retry } = useLocalSnapshot();
  const [draftOrder, setDraftOrder] = useState<string[]>();
  const [savingOrder, setSavingOrder] = useState(false);
  const [orderFailed, setOrderFailed] = useState(false);
  const formOpen = ready && (create === '1' || !!edit);
  const editingOrder = draftOrder !== undefined;
  const snapshot = state.status === 'ready' ? state.snapshot : undefined;
  const end = today();

  const counts = useMemo(() => {
    const result = new Map<string, number>();
    for (const { movement } of snapshot?.entries ?? []) {
      const ids = movement.type === 'transfer' ? [movement.fromAccountId, movement.toAccountId] : [movement.accountId];
      for (const id of ids) result.set(id, (result.get(id) ?? 0) + 1);
    }
    return result;
  }, [snapshot]);
  const history = useMemo(() => snapshot && accountBalanceHistory(
    snapshot, snapshot.entries, snapshot.accounts.map(account => account.id), end, 7,
  ), [snapshot, end]);
  const accounts = orderedAccounts(snapshot?.accounts ?? [], draftOrder ?? []);
  const active = accounts.filter(account => !account.archived);
  const archived = accounts.filter(account => account.archived);
  const [selectedId, setSelectedId] = useState<string>();
  const selected = active.find(account => account.id === selectedId) ?? active[0];

  const header = (
    <PageHeader title={t('Conti')} actions={!formOpen && (
      editingOrder ? (
        <>
          <Button label={t('Annulla')} variant="ghost" compact disabled={savingOrder} onPress={() => {
            setDraftOrder(undefined);
            setOrderFailed(false);
          }} />
          <Button label={t('Salva ordine')} variant="light" compact disabled={savingOrder || !snapshot} onPress={async () => {
            const order = accounts.map(account => account.id);
            setSavingOrder(true);
            setOrderFailed(false);
            try {
              if (state.status !== 'ready') return;
              await state.archive.saveAccountOrder(order);
              setState({ ...state, snapshot: await state.archive.snapshot() });
              setDraftOrder(undefined);
            } catch {
              setOrderFailed(true);
            } finally {
              setSavingOrder(false);
            }
          }} />
        </>
      ) : (
        <>
          {active.length > 0 && (
            <Button label={t('Riordina conti')} variant="secondary" compact disabled={!snapshot}
              onPress={() => setDraftOrder(accounts.map(account => account.id))} />
          )}
          <Button label={t('Nuovo conto')} icon="plus" variant="light" compact onPress={() => router.setParams({ create: '1' })} />
        </>
      )
    )} />
  );

  if (state.status !== 'ready' || !snapshot) {
    return (
      <Screen>
        {header}
        <Card>
          <EmptyState icon="wallet" title={t(state.status === 'loading' ? 'Apertura archivio…' : 'Impossibile aprire l’archivio locale.')}
            action={state.status === 'error' ? <Button label={t('Riprova')} variant="secondary" onPress={retry} /> : undefined} />
        </Card>
      </Screen>
    );
  }

  const { archive } = state;
  const closeEditor = () => router.setParams({ create: undefined, edit: undefined, kind: undefined });
  const form = formOpen && <AccountEditor key={edit ?? 'new'} account={snapshot.accounts.find(a => a.id === edit)}
    archive={archive} snapshot={snapshot} desktop={desktop} close={closeEditor} preset={starters.find(item => item.kind === presetKind)} saved={async () => {
      setState({ status: 'ready', archive, snapshot: await archive.snapshot() });
      closeEditor();
    }} />;
  if (formOpen && !desktop) return form;
  function moveAccount(id: string, neighborId: string) {
    setDraftOrder(current => {
      if (!current || !snapshot) return current;
      const order = orderedAccounts(snapshot.accounts, current).map(account => account.id);
      const from = order.indexOf(id);
      const to = order.indexOf(neighborId);
      if (from < 0 || to < 0) return current;
      [order[from], order[to]] = [order[to], order[from]];
      return order;
    });
  }

  const lists = (
    <View style={{ gap: space.lg }}>
      {editingOrder && (
        <View style={{ gap: space.xs }}>
          <Text style={type.caption}>{t('Usa le frecce per spostare i conti.')}</Text>
          {orderFailed && <Text accessibilityRole="alert" style={styles.orderError}>{t('Impossibile salvare l’ordine dei conti. Riprova.')}</Text>}
        </View>
      )}
      {active.length === 0 && !formOpen && (
        <>
          <Card>
            <EmptyState icon="wallet" title={t('Dove tieni i tuoi soldi?')}
              body={t('Aggiungi i conti che usi. Il saldo totale e i grafici si riempiono da soli.')} />
          </Card>
          <View style={{ gap: space.sm }}>
            <Text style={styles.startTitle}>{t('Inizia da uno di questi')}</Text>
            <Card>
              {starters.map(item => <ListRow key={item.kind} icon={item.icon} tint={item.tint} title={t(item.name)}
                right={<Icon name="plus" size={18} tint={color.textSecondary} />}
                href={{ pathname: '/accounts', params: { create: '1', kind: item.kind } }} flat />)}
            </Card>
          </View>
          <Button label={t('Importa da 1Money')} icon="download" variant="secondary" href="/import" />
        </>
      )}
      {active.some(account => account.favorite) && !desktop && !editingOrder && <View style={{ gap: space.sm }}>
        <Text style={type.caption}>{t('In evidenza')}</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
          {active.filter(account => account.favorite).map(account => {
            const look = accountAppearance(account);
            return <Pressable key={account.id} accessibilityRole="button" accessibilityLabel={account.name}
              onPress={() => router.push({ pathname: '/account', params: { id: account.id } })}>
              <Card><IconBadge icon={look.icon} tint={look.color} /><Text style={type.bodyStrong}>{account.name}</Text>
                <Amount size={22} value={snapshot.balances.get(account.id) ?? { currency: account.currency, minorUnits: 0 }} />
              </Card>
            </Pressable>;
          })}
        </ScrollView>
      </View>}
      {active.length > 0 && (
        <Card>
          <CardHeader title={t('Tutti i conti')} />
          <View style={{ gap: space.sm }}>
            {active.map((account, index) => {
              const above = active[index - 1];
              const below = active[index + 1];
              const canMove = editingOrder && active.length > 1;
              return (
                <View key={account.id} style={styles.accountRow}>
                  <View style={styles.accountLink}>
                    <AccountRow account={account} snapshot={snapshot} count={counts.get(account.id) ?? 0}
                      onSelect={desktop ? () => setSelectedId(account.id) : undefined} showBalance={!canMove || desktop}
                      values={editingOrder ? undefined : history?.get(account.id)?.map(point => point.value)} />
                  </View>
                  {editingOrder && <Button compact variant="ghost" label={t(account.favorite ? 'Rimuovi dai preferiti' : 'Preferito')} onPress={async () => {
                    try {
                      await archive.setAccountFavorite(account.id, !account.favorite);
                      setState({ status: 'ready', archive, snapshot: await archive.snapshot() });
                    } catch { setOrderFailed(true); }
                  }} />}
                  {canMove && (
                    <View style={styles.reorderControls}>
                      <IconButton icon="moveUp" label={t('Sposta {0} in alto', account.name)} disabled={savingOrder || !above}
                        onPress={() => above && moveAccount(account.id, above.id)} />
                      <IconButton icon="moveDown" label={t('Sposta {0} in basso', account.name)} disabled={savingOrder || !below}
                        onPress={() => below && moveAccount(account.id, below.id)} />
                    </View>
                  )}
                </View>
              );
            })}
          </View>
        </Card>
      )}
      {archived.length > 0 && (
        <Card>
          <CardHeader icon="inbox" title={t('Conti archiviati')} />
          <View style={{ gap: space.sm }}>
            {archived.map(account => <AccountRow key={account.id} account={account} snapshot={snapshot} count={counts.get(account.id) ?? 0}
              values={history?.get(account.id)?.map(point => point.value)} />)}
          </View>
        </Card>
      )}
    </View>
  );

  return (
    <Screen>
      {header}
      {desktop ? (
        <Columns ratios={[1, 1.5]}>
          {[<View key="l" style={{ gap: space.lg }}><NetWorth snapshot={snapshot} />{lists}</View>,
            <View key="r" style={{ gap: space.lg }}>{form}{selected && <Card><CardHeader title={selected.name} />
              <Amount value={snapshot.balances.get(selected.id) ?? { currency: selected.currency, minorUnits: 0 }} size={32} />
              <BalanceLine values={history?.get(selected.id)?.map(point => point.value) ?? []} height={120} />
              <Button label={t('Modifica conto')} variant="secondary" onPress={() => router.setParams({ edit: selected.id })} />
              <Button label={t('Dettaglio conto')} href={{ pathname: '/account', params: { id: selected.id } }} /></Card>}</View>]}
        </Columns>
      ) : (
        <>
          {form}
          {active.length > 0 && !editingOrder && <NetWorth snapshot={snapshot} />}
          {lists}
        </>
      )}
    </Screen>
  );
}

function AccountRow({ account, snapshot, count, values, onSelect, showBalance = true }: {
  account: LedgerAccount;
  snapshot: LedgerSnapshot;
  count: number;
  onSelect?: () => void;
  values?: number[];
  showBalance?: boolean;
}) {
  const { t } = useLanguage();
  const look = accountAppearance(account);
  const balance = snapshot.balances.get(account.id) ?? { currency: account.currency, minorUnits: 0 };
  return (
    <ListRow icon={look.icon} tint={look.color} title={account.name}
      rightSub={account.favorite ? t('In evidenza') : undefined}
      subtitle={`${account.currency} · ${count} ${t(count === 1 ? 'movimento' : 'movimenti')}`}
      onPress={onSelect} href={onSelect ? undefined : { pathname: '/account', params: { id: account.id } }}
      right={showBalance && <>
        <Amount value={balance} tone={balance.minorUnits < 0 ? 'negative' : undefined} />
        {values && <MiniBars values={values} tint={color.blue} width={52} height={16} />}
      </>} />
  );
}

function NetWorth({ snapshot }: { snapshot: LedgerSnapshot }) {
  const { t, dateFormat } = useLedgerPresentation();
  const [preferredCurrency] = useValuationCurrency();
  const totals = totalsByCurrency(snapshot.accounts.filter(account => account.includeInTotal !== 0), snapshot.balances);
  const currency = preferredCurrency;

  const included = snapshot.accounts.filter(account => !account.archived && account.includeInTotal !== 0);
  const manualQuotes = new Map(snapshot.manualRates.map(rate => [rate.account_id,
    parseReferenceQuote(rate.date, rate.currency, rate.units_per_eur, 'manual')]));
  function convert(balances: LedgerSnapshot['balances']) {
    let total = 0n;
    for (const account of included) {
      const manual = manualQuotes.get(account.id);
      const value = referenceTotal(totalsByCurrency([account], balances), manual ? [...snapshot.quotes, manual] : snapshot.quotes, currency);
      if (!value) return null;
      total += value.minorUnits;
    }
    return { currency, minorUnits: total };
  }
  const converted = convert(snapshot.balances);
  const excluded = snapshot.accounts.filter(account => !account.archived && account.includeInTotal === 0).length;
  // Memoized by the React Compiler: it depends on the manual rates too, which a hand-written dependency list missed.
  const history = accountBalanceHistory(snapshot, snapshot.entries, included.map(account => account.id), today(), 30);
  const trend = Array.from({ length: 30 }, (_, index) => {
    const byAccount = new Map(included.map(account => [account.id, {
      currency: account.currency, minorUnits: history.get(account.id)?.[index].value ?? 0,
    }]));
    return convert(byAccount);
  });
  const foreignTotals = totals.filter(total => total.currency !== currency && total.minorUnits !== 0n);
  const quotes = snapshot.quotes.filter(quote => included.some(account => account.currency !== currency && account.currency === quote.currency && !manualQuotes.has(account.id)) ||
    (quote.currency === currency && foreignTotals.length > 0));
  return (
    <Card>
      <CardHeader icon="chartUp" title={t('Saldo totale')} />
      <Inset>
        {converted ? <Amount value={converted} size={32} /> :
          <Text style={type.caption}>{t('Cambio mancante per almeno una valuta. I saldi restano nelle valute originali.')}</Text>}
        {converted && trend.every(point => point !== null) && <BalanceLine values={trend.map(point => Number(point!.minorUnits))} />}
        {totals.length > 1 && totals.map(total => (
          <Amount key={total.currency} value={total} size={14} style={{ color: color.textSecondary }} />
        ))}
      </Inset>
      {excluded > 0 && <Text style={type.caption}>{excluded === 1 ? t('1 conto fuori dal totale') : t('{0} conti fuori dal totale', excluded)}</Text>}
      {included.map(account => {
        const rate = manualQuotes.get(account.id);
        return rate && account.currency !== currency && <Text key={account.id} style={type.caption}>{account.name} · {t('Cambio manuale')} · {rate.date}</Text>;
      })}
      {converted && quotes.map(quote => (
        <Text key={quote.currency} style={type.caption}>
          {quote.currency} · {quote.source === 'ecb' ? 'BCE' : 'Frankfurter'} · {dateFormat.format(new Date(quote.date))}
        </Text>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  startTitle: { ...type.caption, textTransform: 'uppercase', letterSpacing: 0.6, paddingHorizontal: space.xs },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  accountRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  accountLink: { flex: 1, minWidth: 0 },
  reorderControls: { flexDirection: 'row', gap: space.sm },
  orderError: { ...type.caption, color: color.negative },
});
