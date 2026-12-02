import { useValuationCurrency } from '@/features/local-ledger/use-valuation-currency';
import { useLedgerPresentation } from '@/features/local-ledger/use-ledger-presentation';
import { randomUUID } from 'expo-crypto';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { LedgerAccount } from '@/domain/ledger/ledger';
import type { CurrencyCode } from '@/domain/ledger/money';
import { referenceTotal, totalsByCurrency } from '@/domain/ledger/planning';
import { accountAppearance } from '@/features/insights/rows';
import { accountBalanceHistory } from '@/features/local-ledger/account-balance-history';
import { loadAccountOrder, saveAccountOrder } from '@/features/local-ledger/account-order-storage';
import { CurrencyPicker } from '@/features/local-ledger/currency-picker';
import { today } from '@/features/local-ledger/presentation';
import { type LedgerSnapshot, useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { useLanguage } from '@/i18n/use-language';
import { MiniBars } from '@/ui/charts';
import {
  Amount, Button, Card, CardHeader, Columns, EmptyState, Field, IconButton, Inset, ListRow, PageHeader, Screen, Segmented, useLayout,
} from '@/ui/components';
import { color, space, type } from '@/ui/theme';

type Group = { key: string; title: string; icon: 'bank' | 'balance' | 'savings'; accounts: LedgerAccount[] };

function groupAccounts(accounts: LedgerAccount[]): Group[] {
  const groups: Group[] = [
    { key: 'cash', title: 'Liquidità', icon: 'bank', accounts: [] },
    { key: 'savings', title: 'Risparmi e investimenti', icon: 'savings', accounts: [] },
    { key: 'credit', title: 'Carte e debiti', icon: 'balance', accounts: [] },
  ];
  for (const account of accounts) {
    const look = accountAppearance(account);
    if (account.type === 'liability') groups[2].accounts.push(account);
    else if (look.icon === 'savings' || look.icon === 'chartUp') groups[1].accounts.push(account);
    else groups[0].accounts.push(account);
  }
  return groups.filter(group => group.accounts.length > 0);
}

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
  const { create } = useLocalSearchParams<{ create?: string }>();
  const { state, setState, retry } = useLocalSnapshot();
  const [savedOrder, setSavedOrder] = useState<string[]>();
  const [draftOrder, setDraftOrder] = useState<string[]>();
  const [savingOrder, setSavingOrder] = useState(false);
  const [orderFailed, setOrderFailed] = useState(false);
  const formOpen = ready && create === '1';
  const editingOrder = draftOrder !== undefined;
  const snapshot = state.status === 'ready' ? state.snapshot : undefined;
  const end = today();

  useEffect(() => {
    let active = true;
    loadAccountOrder().then(value => {
      const parsed: unknown = value === null ? [] : JSON.parse(value);
      if (active) setSavedOrder(Array.isArray(parsed) ? parsed.filter(id => typeof id === 'string') : []);
    }).catch(() => {
      if (active) setSavedOrder([]);
    });
    return () => { active = false; };
  }, []);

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
  const accounts = orderedAccounts(snapshot?.accounts ?? [], draftOrder ?? savedOrder ?? []);
  const active = accounts.filter(account => !account.archived);
  const archived = accounts.filter(account => account.archived);
  const groups = groupAccounts(active);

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
              await saveAccountOrder(JSON.stringify(order));
              setSavedOrder(order);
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
          {groups.some(group => group.accounts.length > 1) && (
            <Button label={t('Riordina conti')} variant="secondary" compact disabled={!savedOrder}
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
  const form = formOpen && (
    <CreateAccount onCancel={() => router.setParams({ create: undefined })} onSave={async account => {
      await archive.saveAccount(account);
      router.setParams({ create: undefined });
      try {
        setState({ status: 'ready', archive, snapshot: await archive.snapshot() });
      } catch {
        retry();
      }
    }} />
  );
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
          <Text style={type.caption}>{t('Usa le frecce per spostare i conti nel loro gruppo.')}</Text>
          {orderFailed && <Text accessibilityRole="alert" style={styles.orderError}>{t('Impossibile salvare l’ordine dei conti. Riprova.')}</Text>}
        </View>
      )}
      {active.length === 0 && !formOpen && (
        <Card>
          <EmptyState icon="wallet" title={t('Nessun conto attivo')} body={t('Crea un conto o importa lo storico da 1Money.')}
            action={<Button label={t('Nuovo conto')} variant="secondary" compact onPress={() => router.setParams({ create: '1' })} />} />
        </Card>
      )}
      {groups.map(group => (
        <Card key={group.key}>
          <CardHeader icon={group.icon} title={t(group.title)} right={<GroupTotal accounts={group.accounts} snapshot={snapshot} />} />
          <View style={{ gap: space.sm }}>
            {group.accounts.map((account, index) => {
              const above = group.accounts[index - 1];
              const below = group.accounts[index + 1];
              const canMove = editingOrder && group.accounts.length > 1;
              return (
                <View key={account.id} style={styles.accountRow}>
                  <View style={styles.accountLink}>
                    <AccountRow account={account} snapshot={snapshot} count={counts.get(account.id) ?? 0}
                      showBalance={!canMove || desktop}
                      values={editingOrder ? undefined : history?.get(account.id)?.map(point => point.value)} />
                  </View>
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
      ))}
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
        <Columns ratios={[1.5, 1]}>
          {[<View key="l" style={{ gap: 16 }}>{lists}</View>,
            <View key="r" style={{ gap: 16 }}>{form}<NetWorth snapshot={snapshot} /></View>]}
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

function AccountRow({ account, snapshot, count, values, showBalance = true }: {
  account: LedgerAccount;
  snapshot: LedgerSnapshot;
  count: number;
  values?: number[];
  showBalance?: boolean;
}) {
  const { t } = useLanguage();
  const look = accountAppearance(account);
  const balance = snapshot.balances.get(account.id) ?? { currency: account.currency, minorUnits: 0 };
  return (
    <ListRow icon={look.icon} tint={look.color} title={account.name}
      subtitle={`${account.currency} · ${count} ${t(count === 1 ? 'movimento' : 'movimenti')}`}
      href={{ pathname: '/account', params: { id: account.id } }}
      right={showBalance && <>
        <Amount value={balance} tone={balance.minorUnits < 0 ? 'negative' : undefined} />
        {values && <MiniBars values={values} tint={color.blue} width={52} height={16} />}
      </>} />
  );
}

function GroupTotal({ accounts, snapshot }: { accounts: LedgerAccount[]; snapshot: LedgerSnapshot }) {
  const totals = totalsByCurrency(accounts, snapshot.balances);
  return <View style={{ alignItems: 'flex-end' }}>{totals.map(total => <Amount key={total.currency} value={total} size={13} style={{ color: color.textSecondary }} />)}</View>;
}

function NetWorth({ snapshot }: { snapshot: LedgerSnapshot }) {
  const { t, dateFormat } = useLedgerPresentation();
  const [preferredCurrency] = useValuationCurrency();
  const totals = totalsByCurrency(snapshot.accounts, snapshot.balances);
  const currency = totals.length === 1 ? totals[0].currency : preferredCurrency;
  const converted = referenceTotal(totals, snapshot.quotes, currency);
  const foreignTotals = totals.filter(total => total.currency !== currency && total.minorUnits !== 0n);
  const quotes = snapshot.quotes.filter(quote => foreignTotals.some(total => total.currency === quote.currency) ||
    (quote.currency === currency && foreignTotals.length > 0));
  return (
    <Card>
      <CardHeader icon="chartUp" title={t('Patrimonio netto')} />
      <Inset>
        {converted ? <Amount value={converted} size={32} tone="auto" /> :
          <Text style={type.caption}>{t('Cambio mancante per almeno una valuta. I saldi restano nelle valute originali.')}</Text>}
        {totals.length > 1 && totals.map(total => (
          <Amount key={total.currency} value={total} size={14} style={{ color: color.textSecondary }} />
        ))}
      </Inset>
      {converted && quotes.map(quote => (
        <Text key={quote.currency} style={type.caption}>
          {quote.currency} · {quote.source === 'ecb' ? 'BCE' : 'Frankfurter'} · {dateFormat.format(new Date(quote.date))}
        </Text>
      ))}
    </Card>
  );
}

function CreateAccount({ onSave, onCancel }: {
  onSave: (account: { id: string; name: string; currency: CurrencyCode; type: 'asset' | 'liability' }) => Promise<void>;
  onCancel: () => void;
}) {
  const { t } = useLanguage();
  const [name, setName] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode>('EUR');
  const [kind, setKind] = useState<'asset' | 'liability'>('asset');
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const id = useRef(randomUUID());
  return (
    <Card>
      <CardHeader icon="plus" title={t('Crea conto')} />
      <Field label={t('Nome conto')} value={name} onChangeText={setName} placeholder={t('Es. Conto corrente, Carta, Contanti')} editable={!saving} />
      <Segmented value={kind} onChange={setKind}
        options={[{ value: 'asset', label: t('Conto o contanti') }, { value: 'liability', label: t('Carta di credito o debito') }]} />
      <CurrencyPicker value={currency} onChange={setCurrency} disabled={saving} />
      {failed && <Text accessibilityRole="alert" style={{ color: color.negative }}>{t('Impossibile creare il conto. Riprova.')}</Text>}
      <View style={styles.actions}>
        <Button label={t('Annulla')} variant="ghost" compact disabled={saving} onPress={onCancel} />
        <Button label={t('Salva conto')} variant="light" compact disabled={saving || !name.trim()} onPress={async () => {
          setSaving(true);
          setFailed(false);
          try {
            await onSave({ id: id.current, name, currency, type: kind });
          } catch {
            setFailed(true);
          } finally {
            setSaving(false);
          }
        }} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  accountRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  accountLink: { flex: 1, minWidth: 0 },
  reorderControls: { flexDirection: 'row', gap: space.sm },
  orderError: { ...type.caption, color: color.negative },
});
