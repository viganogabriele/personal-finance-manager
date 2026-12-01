import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import { getMovementPostings } from '@/domain/ledger/ledger';
import type { LedgerAccount } from '@/domain/ledger/ledger';
import { currencyDecimals, parseMoney } from '@/domain/ledger/money';
import { accountAppearance, lookups, MovementRow } from '@/features/insights/rows';
import { flowTotals, monthPeriod } from '@/features/insights/summary';
import type { BalanceCheck, LedgerArchive } from '@/features/local-ledger/archive';
import { today } from '@/features/local-ledger/presentation';
import { type LedgerSnapshot, useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { useLanguage } from '@/i18n/use-language';
import { Bars } from '@/ui/charts';
import {
  Amount, Button, Card, CardHeader, Columns, EmptyState, Field, IconButton, Inset, PageHeader, Screen, Segmented, useLayout,
} from '@/ui/components';
import { DatePicker } from '@/ui/date-picker';
import { dayLabel, normalizeAmountInput, shiftDay } from '@/ui/format';
import { color, font, type } from '@/ui/theme';

const PAGE = 60;

export default function AccountScreen() {
  const { t } = useLanguage();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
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
  return <AccountDetail account={account} snapshot={state.snapshot} archive={state.archive} refresh={refresh} back={back} />;
}

function AccountDetail({ account, snapshot, archive, refresh, back }: {
  account: LedgerAccount;
  snapshot: LedgerSnapshot;
  archive: LedgerArchive;
  refresh: () => Promise<void>;
  back: () => void;
}) {
  const { t, language } = useLanguage();
  const { desktop } = useLayout();
  const [panel, setPanel] = useState<'rename' | 'opening' | 'adjustment'>();
  const [name, setName] = useState(account.name);
  const [limit, setLimit] = useState(PAGE);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const look = accountAppearance(account);
  const balance = snapshot.balances.get(account.id) ?? { currency: account.currency, minorUnits: 0 };
  const lookup = useMemo(() => lookups(snapshot), [snapshot]);
  const entries = useMemo(() => snapshot.entries
    .filter(({ movement }) => movement.type === 'transfer'
      ? movement.fromAccountId === account.id || movement.toAccountId === account.id
      : movement.accountId === account.id)
    .sort((a, b) => b.movement.date.localeCompare(a.movement.date)), [snapshot.entries, account.id]);
  const hasOpening = entries.some(({ movement }) => movement.type === 'opening');

  // Balance at the end of each of the last 30 days.
  const history = useMemo(() => {
    const accounts = new Map(snapshot.accounts.map(item => [item.id, item]));
    const end = today();
    const changes = new Map<string, number>();
    let closing = balance.minorUnits;
    for (const { movement } of entries) {
      for (const posting of getMovementPostings(movement, accounts)) {
        if (posting.accountId !== account.id) continue;
        if (movement.date > end) closing -= posting.amount.minorUnits;
        else changes.set(movement.date, (changes.get(movement.date) ?? 0) + posting.amount.minorUnits);
      }
    }
    const points: { date: string; value: number }[] = [];
    let running = closing;
    for (let offset = 0; offset < 30; offset++) {
      const date = shiftDay(end, -offset);
      points.unshift({ date, value: running });
      running -= changes.get(date) ?? 0;
    }
    return points;
  }, [entries, snapshot.accounts, account.id, balance.minorUnits]);
  const lowest = Math.min(...history.map(point => point.value));

  const month = today().slice(0, 7);
  const accountMovements = entries.map(entry => entry.movement);
  const monthTotals = flowTotals(accountMovements, monthPeriod(month), account.currency);

  async function perform(work: () => Promise<unknown>, failure: string) {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await work();
      await refresh();
    } catch {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  const header = (
    <PageHeader title={account.name} subtitle={`${t(account.type === 'liability' ? 'Passività' : 'Attività')} · ${account.currency}${account.archived ? ` · ${t('Archiviato')}` : ''}`}
      back={back} actions={<IconButton icon="edit" label={t('Rinomina conto')} onPress={() => { setPanel(panel === 'rename' ? undefined : 'rename'); setName(account.name); }} />} />
  );

  const balanceCard = (
    <Card>
      <CardHeader icon={look.icon} title={t('Saldo registrato')} />
      <Inset style={{ gap: 14 }}>
        <Amount value={balance} size={34} tone={balance.minorUnits < 0 ? 'negative' : undefined} />
        <Bars height={90} primaryColor={look.color}
          points={history.map(point => ({ key: point.date, label: String(Number(point.date.slice(8))), primary: Math.max(0, point.value - Math.min(0, lowest)) }))} />
      </Inset>
      <View style={styles.stats}>
        <View style={styles.stat}>
          <Text style={type.label}>{t('Entrate del mese')}</Text>
          <Amount value={monthTotals.income} size={17} />
        </View>
        <View style={styles.stat}>
          <Text style={type.label}>{t('Uscite del mese')}</Text>
          <Amount value={monthTotals.expense} size={17} />
        </View>
      </View>
      {!hasOpening && (
        <Text style={[type.caption, { color: color.warning }]}>{t('Non è stato registrato un saldo iniziale per questo conto.')}</Text>
      )}
    </Card>
  );

  const actions = (
    <Card>
      <CardHeader icon="tools" title={t('Azioni')} />
      <View style={styles.actions}>
        {!account.archived && (
          <Button label={t('Aggiungi movimento')} icon="plus" compact href={{ pathname: '/movement', params: { account: account.id, origin: 'account' } }} />
        )}
        {!hasOpening && <Button label={t('Saldo iniziale')} variant="secondary" compact onPress={() => setPanel(panel === 'opening' ? undefined : 'opening')} />}
        <Button label={t('Confronta con un saldo noto')} variant="secondary" compact onPress={() => setPanel(panel === 'adjustment' ? undefined : 'adjustment')} />
        <Button label={t(account.archived ? 'Riattiva conto' : 'Archivia conto')} variant="ghost" compact disabled={busy}
          onPress={() => void perform(() => archive.setAccountArchived(account.id, !account.archived), t('Impossibile aggiornare il conto.'))} />
      </View>
      {panel === 'rename' && (
        <View style={styles.panel}>
          <Field label={t('Nome conto')} value={name} onChangeText={setName} editable={!busy} autoFocus />
          <View style={styles.panelActions}>
            <Button label={t('Annulla')} variant="ghost" compact onPress={() => setPanel(undefined)} />
            <Button label={t('Salva nome')} variant="light" compact disabled={busy || !name.trim()} onPress={() => void perform(async () => {
              await archive.renameAccount(account.id, account.name, name);
              setPanel(undefined);
            }, t('Impossibile rinominare il conto. Riaprilo e riprova.'))} />
          </View>
        </View>
      )}
      {(panel === 'opening' || panel === 'adjustment') && (
        <BalanceForm key={panel} kind={panel} account={account} archive={archive} onDone={async () => { setPanel(undefined); await refresh(); }} />
      )}
      {error && <Text accessibilityRole="alert" style={{ color: color.negative, fontFamily: font.regular }}>{error}</Text>}
    </Card>
  );

  const groups: { date: string; rows: typeof entries }[] = [];
  for (const row of entries.slice(0, limit)) {
    const group = groups[groups.length - 1];
    if (group && group.date === row.movement.date) group.rows.push(row);
    else groups.push({ date: row.movement.date, rows: [row] });
  }
  const list = (
    <View style={{ gap: 16 }}>
      {entries.length === 0 && <Card><EmptyState icon="list" title={t('Nessun movimento registrato.')} /></Card>}
      {groups.map(group => (
        <View key={group.date} style={{ gap: 6 }}>
          <Text style={styles.day}>{dayLabel(group.date, language)}</Text>
          {group.rows.map(({ movement }) => <MovementRow key={movement.id} movement={movement} lookup={lookup} showDate={false} />)}
        </View>
      ))}
      {entries.length > limit && <Button label={t('Mostra altri')} variant="secondary" onPress={() => setLimit(limit + PAGE)} />}
    </View>
  );

  return (
    <Screen tabBar={false}>
      {header}
      {desktop ? (
        <Columns ratios={[1.5, 1]}>
          {[<View key="l" style={{ gap: 14 }}>{list}</View>, <View key="r" style={{ gap: 16 }}>{balanceCard}{actions}</View>]}
        </Columns>
      ) : (
        <>
          {balanceCard}
          {actions}
          {list}
        </>
      )}
    </Screen>
  );
}

function BalanceForm({ kind, account, archive, onDone }: {
  kind: BalanceCheck['kind'];
  account: LedgerAccount;
  archive: LedgerArchive;
  onDone: () => Promise<void>;
}) {
  const { t, language } = useLanguage();
  const [date, setDate] = useState(today());
  const [amount, setAmount] = useState('');
  const [sign, setSign] = useState<'positive' | 'negative'>(account.type === 'liability' ? 'negative' : 'positive');
  const [check, setCheck] = useState<BalanceCheck>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const decimals = currencyDecimals[account.currency];

  async function run(work: () => Promise<void>, failure: string) {
    setBusy(true);
    setError(undefined);
    try {
      await work();
    } catch {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.panel}>
      <Text style={type.cardTitle}>{t(kind === 'opening' ? 'Saldo iniziale' : 'Confronta con un saldo noto')}</Text>
      <Text style={type.caption}>{t(kind === 'opening'
        ? 'Il saldo del conto prima del primo movimento registrato.'
        : 'Inserisci il saldo che vedi in banca a una data: Quadra registra la differenza come rettifica.')}</Text>
      <DatePicker value={date} max={today()} onChange={value => { setDate(value); setCheck(undefined); }} />
      <Segmented value={sign} onChange={value => { setSign(value); setCheck(undefined); }}
        options={[{ value: 'positive', label: t('In positivo') }, { value: 'negative', label: t('In negativo') }]} />
      <Field label={t('Saldo dichiarato · {0}', account.currency)} value={amount} inputMode="decimal"
        placeholder={decimals ? `0,${'0'.repeat(decimals)}` : '0'}
        onChangeText={value => { setAmount(value); setCheck(undefined); }} editable={!busy} />
      {check && (
        <Inset style={{ gap: 6 }}>
          {check.kind === 'adjustment' && (
            <View style={styles.checkRow}><Text style={type.caption}>{t('Saldo registrato alla data')}</Text><Amount value={check.book} /></View>
          )}
          <View style={styles.checkRow}>
            <Text style={type.caption}>{t(check.kind === 'opening' ? 'Saldo iniziale' : 'Differenza da registrare')}</Text>
            <Amount value={check.difference} signed tone="auto" />
          </View>
        </Inset>
      )}
      {error && <Text accessibilityRole="alert" style={{ color: color.negative, fontFamily: font.regular }}>{error}</Text>}
      <View style={styles.panelActions}>
        {!check ? (
          <Button label={t('Calcola variazione')} variant="light" compact disabled={busy || !amount.trim()} onPress={() => void run(async () => {
            const value = parseMoney(normalizeAmountInput(amount, language), account.currency);
            const reported = { ...value, minorUnits: sign === 'negative' ? -value.minorUnits : value.minorUnits };
            setCheck(await archive.prepareBalanceCheck(account.id, parseAccountingDate(date), reported, kind));
          }, t('Controlla data e importo. Il saldo iniziale va registrato una sola volta, entro la data del primo movimento.'))} />
        ) : (
          <Button label={t(kind === 'opening' ? 'Conferma saldo iniziale' : 'Conferma riconciliazione')} variant="light" compact disabled={busy}
            onPress={() => void run(async () => {
              await archive.confirmBalanceCheck(check);
              await onDone();
            }, t('Il saldo non è stato aggiornato. Calcola di nuovo la variazione.'))} />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  stats: { flexDirection: 'row', gap: 10 },
  stat: { flex: 1, gap: 6, padding: 12, borderRadius: 16, backgroundColor: color.surfaceRaised },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  panel: { gap: 10, padding: 12, borderRadius: 16, backgroundColor: color.surfaceInset, borderWidth: 1, borderColor: color.border },
  panelActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  checkRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  day: { fontFamily: font.semibold, fontSize: 13, color: color.textSecondary, paddingHorizontal: 4 },
});

