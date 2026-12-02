import { randomUUID } from 'expo-crypto';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import { calendarOccurrences, dayOffset } from '@/domain/ledger/forecast';
import type { Recurrence } from '@/domain/ledger/forecast';
import { parseMoney } from '@/domain/ledger/money';
import type { LedgerArchive } from '@/features/local-ledger/archive';
import { refreshReminders } from '@/features/local-ledger/calendar-reminders';
import { categoryAppearance } from '@/features/categories/appearance';
import { accountAppearance } from '@/features/insights/rows';
import { today } from '@/features/local-ledger/presentation';
import { useLedgerPresentation } from '@/features/local-ledger/use-ledger-presentation';
import { type LedgerSnapshot, useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { Amount, Button, Card, CardHeader, Chip, Columns, EmptyState, Field, IconBadge, ListRow, PageHeader, Screen, Segmented } from '@/ui/components';
import { DatePicker } from '@/ui/date-picker';
import { normalizeAmountInput } from '@/ui/format';
import { color, type as typography } from '@/ui/theme';

type Form = {
  id: string;
  name: string;
  amount: string;
  accountId: string;
  firstDate: string;
  months: 1 | 12;
  existing?: Recurrence;
};

export default function SubscriptionsScreen() {
  const { t } = useLedgerPresentation();
  const router = useRouter();
  const { state, retry, setState } = useLocalSnapshot();

  return (
    <Screen tabBar={false} maxWidth={960}>
      <PageHeader title={t('Abbonamenti')} subtitle={t('Pagamenti che si rinnovano da soli')}
        back={() => (router.canGoBack() ? router.back() : router.replace('/commitments'))} />
      {state.status === 'ready' ? (
        <SubscriptionManager snapshot={state.snapshot} save={async work => {
          await work(state.archive);
          try {
            setState({ status: 'ready', archive: state.archive, snapshot: await state.archive.snapshot() });
          } catch {
            retry();
          }
        }} />
      ) : (
        <Card>
          <EmptyState icon="subscription" title={t(state.status === 'error' ? 'Impossibile aprire l’archivio locale.' : 'Apertura archivio…')}
            action={state.status === 'error' ? <Button label={t('Riprova')} variant="secondary" onPress={retry} /> : undefined} />
        </Card>
      )}
    </Screen>
  );
}

function SubscriptionManager({ snapshot, save }: {
  snapshot: LedgerSnapshot;
  save: (work: (archive: LedgerArchive) => Promise<void>) => Promise<void>;
}) {
  const { t, dateFormat, amountInput, language } = useLedgerPresentation();
  const { new: openNew } = useLocalSearchParams<{ new?: string }>();
  const [form, setForm] = useState<Form | undefined>(() => {
    const first = snapshot.accounts.find(account => !account.archived);
    return openNew === '1' && first
      ? { id: randomUUID(), name: '', amount: '', accountId: first.id, firstDate: parseAccountingDate(today()), months: 1 } : undefined;
  });
  const [ending, setEnding] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const operation = useRef(false);
  const from = parseAccountingDate(today());
  const accounts = snapshot.accounts.filter(account => !account.archived);
  const byId = useMemo(() => new Map(snapshot.accounts.map(account => [account.id, account])), [snapshot.accounts]);
  const subscriptions = useMemo(() => snapshot.recurrences.filter(rule => rule.subscription_months), [snapshot.recurrences]);
  const upcoming = useMemo(() => {
    const next = new Map<string, ReturnType<typeof calendarOccurrences>[number]>();
    for (const item of calendarOccurrences(subscriptions, snapshot.occurrenceExceptions, from, dayOffset(from, 366))) {
      if (item.status === 'pending' && !next.has(item.rule.id)) next.set(item.rule.id, item);
    }
    return next;
  }, [subscriptions, snapshot.occurrenceExceptions, from]);
  const active = subscriptions.filter(rule => !rule.ends_before || rule.ends_before > from);
  const ended = subscriptions.filter(rule => rule.ends_before && rule.ends_before <= from);
  const dateLabel = (date: string) => dateFormat.format(new Date(`${date}T00:00:00Z`));

  async function perform(work: (archive: LedgerArchive) => Promise<void>, failure: string) {
    if (operation.current) return;
    operation.current = true;
    setBusy(true);
    setError('');
    try {
      await save(work);
      setForm(undefined);
      setEnding('');
      try {
        await refreshReminders();
      } catch {
        setError(t('Calendario salvato. Impossibile aggiornare i promemoria su questo dispositivo.'));
      }
    } catch {
      setError(failure);
    } finally {
      operation.current = false;
      setBusy(false);
    }
  }

  function submit() {
    if (!form) return;
    const account = byId.get(form.accountId);
    if (!account) return;
    void perform(async archive => {
      const amount = parseMoney(normalizeAmountInput(form.amount, language, account.currency), account.currency);
      const name = form.name.trim();
      if (form.existing) {
        await archive.updateSubscription(form.existing, { name, amount_minor: amount.minorUnits });
      } else {
        await archive.saveRecurrence({
          id: form.id, name, account_id: account.id, kind: 'expense', frequency: 'monthly', estimated: 0,
          starts_on: parseAccountingDate(form.firstDate.trim()), amount_minor: amount.minorUnits, subscription_months: form.months,
        });
      }
    }, t('Impossibile salvare l’abbonamento. Controlla data, conto e importo positivo.'));
  }

  function subscriptionRow(rule: Recurrence, inactive: boolean) {
    const account = byId.get(rule.account_id);
    if (!account) return null;
    const next = upcoming.get(rule.id);
    const look = categoryAppearance(rule.name);
    return (
      <Card key={rule.id}>
        <View style={styles.head}>
          <IconBadge icon={look.icon} tint={inactive ? color.textMuted : look.color} />
          <View style={{ flex: 1 }}>
            <Text style={typography.bodyStrong} numberOfLines={1}>{rule.name}</Text>
            <Text style={typography.caption}>{t(rule.subscription_months === 12 ? 'Annuale' : 'Mensile')} · {account.name}</Text>
          </View>
          <Amount value={{ currency: account.currency, minorUnits: rule.amount_minor }} size={17} />
        </View>
        {inactive && rule.ends_before ? (
          <Text style={typography.caption}>{t('Concluso il {0}', dateLabel(rule.ends_before))}</Text>
        ) : (
          <>
            {next ? (
              <ListRow icon="calendar" tint={color.blue} title={t('Prossimo rinnovo')} subtitle={dateLabel(next.date)}
                href={{ pathname: '/forecast', params: { account: account.id, from: next.date } }}
                right={<Amount value={{ currency: account.currency, minorUnits: next.amountMinor }} />} />
            ) : <Text style={typography.caption}>{t('Nessun rinnovo nei prossimi 12 mesi.')}</Text>}
            {ending === rule.id ? (
              <View style={{ gap: 8 }}>
                <Text style={typography.caption}>{t('Rimuovi le scadenze future dal calendario a partire da oggi.')}</Text>
                <View style={styles.actions}>
                  <Button label={t('Annulla')} variant="ghost" compact disabled={busy} onPress={() => setEnding('')} />
                  <Button label={t('Conferma conclusione')} variant="danger" compact disabled={busy} onPress={() => void perform(
                    archive => archive.updateSubscription(rule, { ends_before: from }),
                    t('Impossibile concludere l’abbonamento. Riapri la schermata e riprova.'),
                  )} />
                </View>
              </View>
            ) : !form && (
              <View style={styles.actions}>
                <Button label={t('Concludi abbonamento')} variant="ghost" compact disabled={busy} onPress={() => setEnding(rule.id)} />
                <Button label={t('Modifica')} icon="edit" variant="secondary" compact disabled={busy} onPress={() => {
                  setError('');
                  setEnding('');
                  setForm({ id: rule.id, name: rule.name, amount: amountInput({ currency: account.currency, minorUnits: rule.amount_minor }),
                    accountId: account.id, firstDate: rule.starts_on, months: rule.subscription_months ?? 1, existing: rule });
                }} />
              </View>
            )}
          </>
        )}
      </Card>
    );
  }

  const monthly = new Map<string, number>();
  for (const rule of active) {
    const account = byId.get(rule.account_id);
    if (!account) continue;
    monthly.set(account.currency, (monthly.get(account.currency) ?? 0) + Math.round(rule.amount_minor / (rule.subscription_months ?? 1)));
  }

  const formCard = form && (
    <Card>
      <CardHeader icon="subscription" title={t(form.existing ? 'Modifica abbonamento' : 'Nuovo abbonamento')} />
      <Field label={t('Nome abbonamento')} value={form.name} onChangeText={name => setForm({ ...form, name })} editable={!busy} placeholder="Es. Netflix" />
      <Field label={t('Importo del rinnovo')} value={form.amount} onChangeText={amount => setForm({ ...form, amount })}
        inputMode="decimal" editable={!busy} />
      {!form.existing && (
        <>
          <Segmented value={form.months === 12 ? 'year' : 'month'} onChange={value => setForm({ ...form, months: value === 'year' ? 12 : 1 })}
            options={[{ value: 'month', label: t('Mensile') }, { value: 'year', label: t('Annuale') }]} />
          <Text style={typography.label}>{t('Primo addebito')}</Text>
          <DatePicker value={form.firstDate} onChange={firstDate => setForm({ ...form, firstDate })} />
          <Text style={typography.label}>{t('Conto di addebito')}</Text>
          <View style={styles.chips}>
            {accounts.map(account => {
              const look = accountAppearance(account);
              return <Chip key={account.id} label={`${account.name} · ${account.currency}`} icon={look.icon} tint={look.color}
                selected={form.accountId === account.id} onPress={() => setForm({ ...form, accountId: account.id })} />;
            })}
          </View>
        </>
      )}
      <View style={styles.actions}>
        <Button label={t('Annulla')} variant="ghost" compact disabled={busy} onPress={() => { setForm(undefined); setError(''); }} />
        <Button label={t('Salva abbonamento')} variant="light" compact disabled={busy || !form.name.trim() || !form.amount.trim()} onPress={submit} />
      </View>
    </Card>
  );

  const summary = (
    <Card>
      <CardHeader icon="repeat" title={t('Costo medio al mese')} />
      {monthly.size === 0 ? <Text style={typography.caption}>{t('Nessun abbonamento attivo.')}</Text>
        : [...monthly].map(([currency, minor]) => <Amount key={currency} value={{ currency: currency as never, minorUnits: minor }} size={28} />)}
      {active.length > 0 && <Text style={typography.caption}>{t('{0} attivi · gli annuali sono divisi per 12', active.length)}</Text>}
      {!form && accounts.length > 0 && (
        <Button label={t('Aggiungi abbonamento')} icon="plus" variant="light" disabled={busy} onPress={() => {
          setError('');
          setEnding('');
          setForm({ id: randomUUID(), name: '', amount: '', accountId: accounts[0].id, firstDate: from, months: 1 });
        }} />
      )}
      {accounts.length === 0 && <Button label={t('Crea conto')} variant="secondary" compact href={{ pathname: '/accounts', params: { create: '1' } }} />}
    </Card>
  );

  return (
    <>
      {!!error && <Text accessibilityRole="alert" style={{ color: color.negative }}>{error}</Text>}
      <Columns ratios={[1.3, 1]}>
        {[
          <View key="l" style={{ gap: 12 }}>
            {active.map(rule => subscriptionRow(rule, false))}
            {ended.length > 0 && <Text style={[typography.heading, { marginTop: 8 }]}>{t('Conclusi')}</Text>}
            {ended.map(rule => subscriptionRow(rule, true))}
          </View>,
          <View key="r" style={{ gap: 12 }}>{summary}{formCard}</View>,
        ]}
      </Columns>
    </>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
});
