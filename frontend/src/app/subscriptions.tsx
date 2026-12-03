import { randomUUID } from 'expo-crypto';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import { calendarOccurrences, dayOffset } from '@/domain/ledger/forecast';
import type { Recurrence } from '@/domain/ledger/forecast';
import { parseMoney } from '@/domain/ledger/money';
import type { CurrencyCode } from '@/domain/ledger/money';
import { CommitRow, DetailGroup, DetailHead, StatusPill, SummaryCard, sortedTotals } from '@/features/commitments/parts';
import type { LedgerArchive } from '@/features/local-ledger/archive';
import { refreshReminders } from '@/features/local-ledger/calendar-reminders';
import { categoryAppearance } from '@/features/categories/appearance';
import { today } from '@/features/local-ledger/presentation';
import { accountOptions } from '@/features/pickers/options';
import { useLedgerPresentation } from '@/features/local-ledger/use-ledger-presentation';
import { type LedgerSnapshot, useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { Amount, Button, Card, CardHeader, Columns, EmptyState, Field, IconBadge, ListRow, PageHeader, Screen, Segmented, useLayout } from '@/ui/components';
import { DatePicker } from '@/ui/date-picker';
import { SelectField } from '@/ui/picker';
import { dayLabel, formatAmount, normalizeAmountInput, shortDate } from '@/ui/format';
import { color, space, type as typography } from '@/ui/theme';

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
  const { desktop } = useLayout();

  return (
    <Screen tabBar={false} maxWidth={1100}>
      <PageHeader title={t('Abbonamenti')} subtitle={desktop ? t('Pagamenti che si rinnovano da soli') : undefined}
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

/** Summary of the monthly cost, the list of subscriptions and the detail of the chosen one (a panel on desktop, under the row on iPhone). */
function SubscriptionManager({ snapshot, save }: {
  snapshot: LedgerSnapshot;
  save: (work: (archive: LedgerArchive) => Promise<void>) => Promise<void>;
}) {
  const { t, amountInput, language } = useLedgerPresentation();
  const { desktop } = useLayout();
  const { new: openNew, id: idParam } = useLocalSearchParams<{ new?: string; id?: string }>();
  const [form, setForm] = useState<Form | undefined>(() => {
    const first = snapshot.accounts.find(account => !account.archived);
    return openNew === '1' && first
      ? { id: randomUUID(), name: '', amount: '', accountId: first.id, firstDate: parseAccountingDate(today()), months: 1 } : undefined;
  });
  const [selectedId, setSelectedId] = useState(idParam);
  const [ending, setEnding] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const operation = useRef(false);
  const from = parseAccountingDate(today());
  const accounts = snapshot.accounts.filter(account => !account.archived);
  const byId = useMemo(() => new Map(snapshot.accounts.map(account => [account.id, account])), [snapshot.accounts]);
  const subscriptions = useMemo(() => snapshot.recurrences.filter(rule => rule.subscription_months && byId.has(rule.account_id)),
    [snapshot.recurrences, byId]);
  const upcoming = useMemo(() => {
    const next = new Map<string, ReturnType<typeof calendarOccurrences>[number]>();
    for (const item of calendarOccurrences(subscriptions, snapshot.occurrenceExceptions, from, dayOffset(from, 366))) {
      if (item.status === 'pending' && !next.has(item.rule.id)) next.set(item.rule.id, item);
    }
    return next;
  }, [subscriptions, snapshot.occurrenceExceptions, from]);
  const active = subscriptions.filter(rule => !rule.ends_before || rule.ends_before > from)
    .sort((a, b) => (upcoming.get(a.id)?.date ?? '9999').localeCompare(upcoming.get(b.id)?.date ?? '9999') || a.name.localeCompare(b.name));
  const ended = subscriptions.filter(rule => rule.ends_before && rule.ends_before <= from);
  const all = [...active, ...ended];
  const chosen = all.find(rule => rule.id === selectedId) ?? (desktop ? all[0] : undefined);
  const money = (currency: CurrencyCode, minorUnits: number) => formatAmount({ currency, minorUnits }, language);

  async function perform(work: (archive: LedgerArchive) => Promise<void>, failure: string, select?: string) {
    if (operation.current) return;
    operation.current = true;
    setBusy(true);
    setError('');
    try {
      await save(work);
      setForm(undefined);
      setEnding('');
      if (select) setSelectedId(select);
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
    }, t('Impossibile salvare l’abbonamento. Controlla data, conto e importo positivo.'), form.id);
  }

  const startNew = () => {
    setError('');
    setEnding('');
    setForm({ id: randomUUID(), name: '', amount: '', accountId: accounts[0].id, firstDate: from, months: 1 });
  };
  const startEdit = (rule: Recurrence) => {
    const account = byId.get(rule.account_id);
    if (!account) return;
    setError('');
    setEnding('');
    setForm({ id: rule.id, name: rule.name, amount: amountInput({ currency: account.currency, minorUnits: rule.amount_minor }),
      accountId: account.id, firstDate: rule.starts_on, months: rule.subscription_months ?? 1, existing: rule });
  };

  const inactive = (rule: Recurrence) => Boolean(rule.ends_before && rule.ends_before <= from);
  const frequency = (rule: Recurrence) => t(rule.subscription_months === 12 ? 'Annuale' : 'Mensile');
  const icon = (rule: Recurrence, diameter = 38) => {
    const look = categoryAppearance(rule.name);
    return <IconBadge icon={look.icon} tint={inactive(rule) ? color.textMuted : look.color} size={diameter} />;
  };

  // Under the row on iPhone the name is already visible: the detail starts from the figure.
  const detail = (rule: Recurrence, inline = false) => {
    const account = byId.get(rule.account_id)!;
    const next = upcoming.get(rule.id);
    const annual = rule.subscription_months === 12;
    return (
      <>
        {!inline && <DetailHead leading={icon(rule, 44)} title={rule.name} subtitle={account.name}
          right={inactive(rule) ? <StatusPill label={t('Concluso')} tint={color.textSecondary} /> : undefined} />}
        <View style={{ gap: space.xs }}>
          <Text style={typography.label}>{t(annual ? 'Ogni anno' : 'Ogni mese')}</Text>
          <Amount value={{ currency: account.currency, minorUnits: rule.amount_minor }} size={34} />
        </View>
        {inactive(rule) && rule.ends_before ? (
          <Text style={typography.caption}>{t('Concluso il {0}', dayLabel(rule.ends_before, language))}</Text>
        ) : (
          <>
            {next ? (
              <ListRow icon="calendar" tint={color.blue} title={t('Prossimo rinnovo')} subtitle={dayLabel(next.date, language)}
                href={{ pathname: '/forecast', params: { account: account.id, from: next.date } }}
                right={<Amount value={{ currency: account.currency, minorUnits: next.amountMinor }} />} />
            ) : <Text style={typography.caption}>{t('Nessun rinnovo nei prossimi 12 mesi.')}</Text>}
            <DetailGroup rows={[
              [t('Conto di addebito'), account.name],
              [t('Primo addebito'), dayLabel(rule.starts_on, language)],
              ...(annual ? [[t('Costo medio al mese'), money(account.currency, Math.round(rule.amount_minor / 12))] as [string, string]] : []),
            ]} />
            {ending === rule.id ? (
              <View style={{ gap: space.sm }}>
                <Text style={typography.caption}>{t('Rimuovi le scadenze future dal calendario a partire da oggi.')}</Text>
                <View style={styles.actions}>
                  <Button label={t('Annulla')} variant="secondary" compact disabled={busy} onPress={() => setEnding('')} />
                  <Button label={t('Conferma conclusione')} variant="danger" compact disabled={busy} onPress={() => void perform(
                    archive => archive.updateSubscription(rule, { ends_before: from }),
                    t('Impossibile concludere l’abbonamento. Riapri la schermata e riprova.'),
                  )} />
                </View>
              </View>
            ) : !form && (
              <View style={styles.actions}>
                <Button label={t('Concludi abbonamento')} variant="secondary" compact disabled={busy} onPress={() => setEnding(rule.id)} />
                <Button label={t('Modifica')} icon="edit" variant="light" compact disabled={busy} onPress={() => startEdit(rule)} />
              </View>
            )}
          </>
        )}
      </>
    );
  };

  const monthly = new Map<CurrencyCode, number>();
  for (const rule of active) {
    const account = byId.get(rule.account_id);
    if (!account) continue;
    monthly.set(account.currency, (monthly.get(account.currency) ?? 0) + Math.round(rule.amount_minor / (rule.subscription_months ?? 1)));
  }
  const fallback = (snapshot.preferences.primary_currency ?? accounts[0]?.currency ?? 'EUR') as CurrencyCode;
  const formCurrency = form && byId.get(form.accountId)?.currency;

  const formFields = form && (
    <>
      <Field label={t('Nome abbonamento')} value={form.name} onChangeText={name => setForm({ ...form, name })} editable={!busy} placeholder={t('Es. Musica')} />
      <Field label={t('Importo del rinnovo')} value={form.amount} onChangeText={amount => setForm({ ...form, amount })}
        inputMode="decimal" editable={!busy} placeholder={formCurrency ? `0 ${formCurrency}` : '0'} />
      {!form.existing && (
        <>
          <Segmented value={form.months === 12 ? 'year' : 'month'} onChange={value => setForm({ ...form, months: value === 'year' ? 12 : 1 })}
            options={[{ value: 'month', label: t('Mensile') }, { value: 'year', label: t('Annuale') }]} />
          <Text style={typography.label}>{t('Primo addebito')}</Text>
          <DatePicker value={form.firstDate} onChange={firstDate => setForm({ ...form, firstDate })} />
          <SelectField label={t('Conto di addebito')} value={form.accountId} placeholder={t('Scegli un conto')} disabled={busy}
            onChange={accountId => setForm({ ...form, accountId })} options={accountOptions(accounts, { balances: snapshot.balances })} />
        </>
      )}
      <View style={styles.actions}>
        <Button label={t('Annulla')} variant="secondary" compact disabled={busy} onPress={() => { setForm(undefined); setError(''); }} />
        <Button label={t('Salva abbonamento')} variant="light" compact disabled={busy || !form.name.trim() || !form.amount.trim()} onPress={submit} />
      </View>
    </>
  );
  const formTitle = form && t(form.existing ? 'Modifica abbonamento' : 'Nuovo abbonamento');
  const formCard = form && (
    <Card>
      <CardHeader icon={form.existing ? 'edit' : 'plus'} title={formTitle ?? ''} />
      {formFields}
    </Card>
  );

  // The summary always shows a figure, also when it is zero (AUDIT ABB-04).
  const summary = (
    <SummaryCard label={t('Costo medio al mese')} totals={sortedTotals(monthly, fallback)}
      icon={<IconBadge icon="repeat" tint={color.purple} size={28} />}
      caption={active.length === 0 ? t('Nessun abbonamento attivo.')
        : t(active.length === 1 ? '1 attivo · gli annuali sono divisi per 12' : '{0} attivi · gli annuali sono divisi per 12', active.length)}
      footer={accounts.length === 0
        ? <Button label={t('Crea conto')} variant="secondary" compact href={{ pathname: '/accounts', params: { create: '1' } }} />
        : !form && <Button label={t('Aggiungi abbonamento')} icon="plus" variant="light" compact disabled={busy} onPress={startNew} />} />
  );

  const list = (rules: Recurrence[], title: string) => rules.length > 0 && (
    <Card>
      <CardHeader icon={rules === ended ? 'close' : 'subscription'} title={title} />
      <View>
        {rules.map((rule, index) => {
          const account = byId.get(rule.account_id)!;
          const next = upcoming.get(rule.id);
          const selected = chosen?.id === rule.id;
          const inline = !desktop && selected
            ? (form?.existing?.id === rule.id ? <><Text style={typography.heading}>{formTitle}</Text>{formFields}</> : detail(rule, true))
            : undefined;
          return (
            <CommitRow key={rule.id} first={index === 0} title={rule.name} subtitle={`${frequency(rule)} · ${account.name}`} leading={icon(rule)}
              right={<Amount value={{ currency: account.currency, minorUnits: rule.amount_minor }} size={16} />}
              rightSub={inactive(rule) ? t('Concluso') : next ? shortDate(next.date, language) : undefined}
              selected={selected} onPress={() => {
                if (busy) return;
                setEnding('');
                if (form?.existing) setForm(undefined);
                setSelectedId(!desktop && selected ? undefined : rule.id);
              }}>
              {inline}
            </CommitRow>
          );
        })}
      </View>
    </Card>
  );

  const empty = subscriptions.length === 0 && (
    <Card>
      <EmptyState icon="subscription" title={t('Nessun abbonamento')}
        body={t('Aggiungi musica, video, palestra o telefono: Quadra li mette nel calendario e ti avvisa prima del rinnovo.')} />
    </Card>
  );
  const alert = !!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>;
  const lists = <>{list(active, t('Attivi'))}{list(ended, t('Conclusi'))}</>;

  if (desktop) {
    const panel = formCard || (chosen ? <Card>{detail(chosen)}</Card> : empty);
    return (
      <>
        {alert}
        <Columns ratios={[1.35, 1]}>
          {[
            <View key="list" style={styles.column}>{summary}{lists}</View>,
            <View key="panel" style={styles.column}>{panel}</View>,
          ]}
        </Columns>
      </>
    );
  }
  return (
    <>
      {alert}
      {summary}
      {form && !form.existing && formCard}
      {!form && empty}
      {lists}
    </>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: space.sm, flexWrap: 'wrap' },
  column: { gap: space.lg },
  error: { ...typography.caption, color: color.negative },
});
