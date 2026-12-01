import { randomUUID } from 'expo-crypto';
import { Link } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useMemo, useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import { calendarOccurrences, dayOffset } from '@/domain/ledger/forecast';
import type { Recurrence } from '@/domain/ledger/forecast';
import { parseMoney } from '@/domain/ledger/money';
import type { LedgerArchive } from '@/features/local-ledger/archive';
import { refreshReminders } from '@/features/local-ledger/calendar-reminders';
import { dashboard, DashboardSection } from '@/features/local-ledger/dashboard-controls';
import { controls, LedgerAction, LedgerField } from '@/features/local-ledger/ledger-controls';
import { today } from '@/features/local-ledger/presentation';
import { useLedgerPresentation } from '@/features/local-ledger/use-ledger-presentation';
import { type LedgerSnapshot, useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';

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
  const { state, retry, setState } = useLocalSnapshot();

  return (
    <SafeAreaView style={dashboard.screen}>
      <StatusBar style="light" />
      <ScrollView contentContainerStyle={dashboard.content} keyboardShouldPersistTaps="handled">
        <Link href="/" style={dashboard.sectionLink}>{t('‹ Oggi')}</Link>
        <Text accessibilityRole="header" style={dashboard.title}>{t('Abbonamenti')}</Text>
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
          <View style={dashboard.panel}>
            <Text accessibilityRole={state.status === 'error' ? 'alert' : undefined} style={dashboard.muted}>
              {t(state.status === 'error' ? 'Impossibile aprire l’archivio locale.' : 'Apertura archivio…')}
            </Text>
            {state.status === 'error' && <LedgerAction label={t('Riprova')} onPress={retry} />}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function SubscriptionManager({ snapshot, save }: {
  snapshot: LedgerSnapshot;
  save: (work: (archive: LedgerArchive) => Promise<void>) => Promise<void>;
}) {
  const { t, formatDelta, dateFormat, amountInput } = useLedgerPresentation();
  const [form, setForm] = useState<Form>();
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
      const amount = parseMoney(form.amount.trim().replace(',', '.'), account.currency);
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
    const amount = formatDelta({ currency: account.currency, minorUnits: rule.amount_minor }).replace(/^\+/, '');
    return (
      <View key={rule.id} style={dashboard.panel}>
        <View style={dashboard.row}>
          <View style={dashboard.rowCopy}>
            <Text style={dashboard.body}>{rule.name}</Text>
            <Text style={dashboard.muted}>{t(rule.subscription_months === 12 ? 'Annuale' : 'Mensile')} · {account.name}</Text>
          </View>
          <Text style={dashboard.amount}>{amount}</Text>
        </View>
        {inactive && rule.ends_before ? (
          <Text style={dashboard.muted}>{t('Concluso il {0}', dateLabel(rule.ends_before))}</Text>
        ) : (
          <>
            {next ? (
              <Link href={{ pathname: '/forecast', params: { account: account.id, from: next.date } }} style={dashboard.sectionLink}>
                {t('Prossimo rinnovo · {0} · {1}', dateLabel(next.date),
                  formatDelta({ currency: account.currency, minorUnits: next.amountMinor }).replace(/^\+/, ''))}
              </Link>
            ) : <Text style={dashboard.muted}>{t('Nessun rinnovo nei prossimi 12 mesi.')}</Text>}
            {ending === rule.id ? (
              <>
                <Text style={dashboard.muted}>{t('Rimuovi le scadenze future dal calendario a partire da oggi.')}</Text>
                <LedgerAction label={t('Conferma conclusione')} disabled={busy} onPress={() => void perform(
                  archive => archive.updateSubscription(rule, { ends_before: from }),
                  t('Impossibile concludere l’abbonamento. Riapri la schermata e riprova.'),
                )} />
                <LedgerAction label={t('Annulla')} disabled={busy} onPress={() => setEnding('')} />
              </>
            ) : !form && (
              <View style={controls.row}>
                <LedgerAction label={t('Modifica')} disabled={busy} onPress={() => {
                  setError('');
                  setEnding('');
                  setForm({ id: rule.id, name: rule.name, amount: amountInput({ currency: account.currency, minorUnits: rule.amount_minor }),
                    accountId: account.id, firstDate: rule.starts_on, months: rule.subscription_months ?? 1, existing: rule });
                }} />
                <LedgerAction label={t('Concludi abbonamento')} disabled={busy} onPress={() => setEnding(rule.id)} />
              </View>
            )}
          </>
        )}
      </View>
    );
  }

  return (
    <>
      {error && <Text accessibilityRole="alert" style={controls.warning}>{error}</Text>}
      {form ? (
        <View style={dashboard.panel}>
          <Text accessibilityRole="header" style={dashboard.heading}>{t(form.existing ? 'Modifica abbonamento' : 'Nuovo abbonamento')}</Text>
          <LedgerField label={t('Nome abbonamento')} value={form.name} onChangeText={name => setForm({ ...form, name })} editable={!busy} />
          <LedgerField label={t('Importo del rinnovo')} value={form.amount} onChangeText={amount => setForm({ ...form, amount })}
            inputMode="decimal" editable={!busy} />
          {!form.existing && (
            <>
              <LedgerField label={t('Prima data (AAAA-MM-GG)')} value={form.firstDate}
                onChangeText={firstDate => setForm({ ...form, firstDate })} editable={!busy} />
              <View style={controls.row}>
                <LedgerAction label={t('Mensile')} selected={form.months === 1} disabled={busy} onPress={() => setForm({ ...form, months: 1 })} />
                <LedgerAction label={t('Annuale')} selected={form.months === 12} disabled={busy} onPress={() => setForm({ ...form, months: 12 })} />
              </View>
              <Text style={dashboard.muted}>{t('Conto di addebito')}</Text>
              <View style={controls.row}>
                {accounts.map(account => (
                  <LedgerAction key={account.id} label={`${account.name} · ${account.currency}`} selected={form.accountId === account.id}
                    disabled={busy} onPress={() => setForm({ ...form, accountId: account.id })} />
                ))}
              </View>
            </>
          )}
          <LedgerAction label={t('Salva abbonamento')} primary disabled={busy || !form.name.trim() || !form.amount.trim()} onPress={submit} />
          <LedgerAction label={t('Annulla')} disabled={busy} onPress={() => { setForm(undefined); setError(''); }} />
        </View>
      ) : accounts.length > 0 ? (
        <LedgerAction label={t('＋ Aggiungi abbonamento')} primary disabled={busy} onPress={() => {
          setError('');
          setEnding('');
          setForm({ id: randomUUID(), name: '', amount: '', accountId: accounts[0].id, firstDate: from, months: 1 });
        }} />
      ) : <Link href={{ pathname: '/accounts', params: { create: '1' } }} style={dashboard.sectionLink}>{t('Crea conto')}</Link>}
      <DashboardSection title={t('Attivi')}>
        {active.length ? active.map(rule => subscriptionRow(rule, false))
          : <Text style={dashboard.muted}>{t('Nessun abbonamento attivo.')}</Text>}
      </DashboardSection>
      {ended.length > 0 && (
        <DashboardSection title={t('Conclusi')}>
          {ended.map(rule => subscriptionRow(rule, true))}
        </DashboardSection>
      )}
    </>
  );
}
