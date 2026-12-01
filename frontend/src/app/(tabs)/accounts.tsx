import { randomUUID } from 'expo-crypto';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { LedgerAccount } from '@/domain/ledger/ledger';
import type { CurrencyCode, Money } from '@/domain/ledger/money';
import { totalsByCurrency } from '@/domain/ledger/planning';
import { accountAppearance } from '@/features/insights/rows';
import { primaryCurrency } from '@/features/insights/summary';
import { CurrencyPicker } from '@/features/local-ledger/currency-picker';
import { type LedgerSnapshot, useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { useLanguage } from '@/i18n/use-language';
import {
  Amount, Button, Card, CardHeader, Columns, EmptyState, Field, Inset, ListRow, PageHeader, Screen, Segmented, useLayout,
} from '@/ui/components';
import { color, type } from '@/ui/theme';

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

export default function AccountsScreen() {
  const { t } = useLanguage();
  const router = useRouter();
  const { desktop } = useLayout();
  const { create } = useLocalSearchParams<{ create?: string }>();
  const { state, setState, retry } = useLocalSnapshot();
  const formOpen = create === '1';

  const header = (
    <PageHeader title={t('Conti')} actions={!formOpen && (
      <Button label={t('Nuovo conto')} icon="plus" variant="light" compact onPress={() => router.setParams({ create: '1' })} />
    )} />
  );

  if (state.status !== 'ready') {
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

  const { snapshot, archive } = state;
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
  const active = snapshot.accounts.filter(account => !account.archived);
  const archived = snapshot.accounts.filter(account => account.archived);
  const groups = groupAccounts(active);

  const lists = (
    <View style={{ gap: 16 }}>
      {active.length === 0 && !formOpen && (
        <Card>
          <EmptyState icon="wallet" title={t('Nessun conto attivo')} body={t('Crea un conto o importa lo storico da 1Money.')}
            action={<Button label={t('Nuovo conto')} variant="secondary" compact onPress={() => router.setParams({ create: '1' })} />} />
        </Card>
      )}
      {groups.map(group => (
        <Card key={group.key}>
          <CardHeader icon={group.icon} title={t(group.title)} right={<GroupTotal accounts={group.accounts} snapshot={snapshot} />} />
          <View style={{ gap: 6 }}>
            {group.accounts.map(account => <AccountRow key={account.id} account={account} snapshot={snapshot} />)}
          </View>
        </Card>
      ))}
      {archived.length > 0 && (
        <Card>
          <CardHeader icon="inbox" title={t('Conti archiviati')} />
          <View style={{ gap: 6 }}>
            {archived.map(account => <AccountRow key={account.id} account={account} snapshot={snapshot} />)}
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
          {active.length > 0 && <NetWorth snapshot={snapshot} />}
          {lists}
        </>
      )}
    </Screen>
  );
}

function AccountRow({ account, snapshot }: { account: LedgerAccount; snapshot: LedgerSnapshot }) {
  const { t } = useLanguage();
  const look = accountAppearance(account);
  const balance = snapshot.balances.get(account.id) ?? { currency: account.currency, minorUnits: 0 };
  const count = snapshot.entries.filter(({ movement }) => movement.type === 'transfer'
    ? movement.fromAccountId === account.id || movement.toAccountId === account.id
    : movement.accountId === account.id).length;
  return (
    <ListRow icon={look.icon} tint={look.color} title={account.name}
      subtitle={`${account.currency} · ${count} ${t(count === 1 ? 'movimento' : 'movimenti')}`}
      href={{ pathname: '/archive', params: { account: account.id, origin: 'accounts' } }}
      right={<Amount value={balance} tone={balance.minorUnits < 0 ? 'negative' : undefined} />} />
  );
}

function GroupTotal({ accounts, snapshot }: { accounts: LedgerAccount[]; snapshot: LedgerSnapshot }) {
  let totals: Money[] = [];
  try {
    totals = totalsByCurrency(accounts, snapshot.balances);
  } catch {
    return null;
  }
  return <View style={{ alignItems: 'flex-end' }}>{totals.map(total => <Amount key={total.currency} value={total} size={13} style={{ color: color.textSecondary }} />)}</View>;
}

function NetWorth({ snapshot }: { snapshot: LedgerSnapshot }) {
  const { t } = useLanguage();
  const currency = primaryCurrency(snapshot.accounts);
  let assets = 0;
  let debts = 0;
  for (const account of snapshot.accounts) {
    if (account.archived || account.currency !== currency) continue;
    const value = snapshot.balances.get(account.id)?.minorUnits ?? 0;
    if (value >= 0) assets += value;
    else debts += value;
  }
  const others = (() => {
    try {
      return totalsByCurrency(snapshot.accounts.filter(account => !account.archived && account.currency !== currency), snapshot.balances);
    } catch {
      return [];
    }
  })();
  const share = assets + Math.abs(debts) === 0 ? 0 : assets / (assets + Math.abs(debts));
  return (
    <Card>
      <CardHeader icon="chartUp" title={t('Patrimonio netto')} />
      <Inset style={{ gap: 6 }}>
        <Amount value={{ currency, minorUnits: assets + debts }} size={32} tone={assets + debts < 0 ? 'negative' : undefined} />
        {others.map(total => <Amount key={total.currency} value={total} size={14} style={{ color: color.textSecondary }} />)}
      </Inset>
      <View style={styles.split}>
        <View style={[styles.splitBar, { flex: Math.max(share, 0.02), backgroundColor: color.positive }]} />
        <View style={[styles.splitBar, { flex: Math.max(1 - share, 0.02), backgroundColor: color.negative }]} />
      </View>
      <View style={styles.legend}>
        <View style={{ gap: 2 }}>
          <Text style={type.caption}>{t('Disponibilità')}</Text>
          <Amount value={{ currency, minorUnits: assets }} />
        </View>
        <View style={{ gap: 2, alignItems: 'flex-end' }}>
          <Text style={type.caption}>{t('Debiti')}</Text>
          <Amount value={{ currency, minorUnits: debts }} />
        </View>
      </View>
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
  split: { flexDirection: 'row', gap: 4, height: 8 },
  splitBar: { borderRadius: 4 },
  legend: { flexDirection: 'row', justifyContent: 'space-between' },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
});
