import { isInvestmentAccount } from '@/domain/ledger/investments';
import { useProfile } from '@/features/demo/profile';
import { subscribeToArchiveChanges } from '@/features/local-ledger/archive-changes';
import { CalendarGrid, DatePicker } from '@/ui/date-picker';
import { color, space, type as typography } from '@/ui/theme';
import { normalizeAmountInput, shortDate, shortDayLabel } from '@/ui/format';
import { useLedgerPresentation } from '@/features/local-ledger/use-ledger-presentation';
import { randomUUID } from 'expo-crypto';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import { calendarOccurrences, canLinkOccurrence, dayOffset, futureLedgerChanges, projectBalance } from '@/domain/ledger/forecast';
import type { Occurrence, OccurrenceException, Recurrence, Scenario } from '@/domain/ledger/forecast';
import { calculateBalances } from '@/domain/ledger/ledger';
import { parseMoney } from '@/domain/ledger/money';
import { ForecastBalanceChart } from '@/features/insights/forecast-balance-chart';
import type { LedgerArchive } from '@/features/local-ledger/archive';
import { refreshReminders, remindersAvailable, remindersEnabled, setRemindersEnabled } from '@/features/local-ledger/calendar-reminders';
import { getLocalArchive } from '@/features/local-ledger/database';
import { accountOptions } from '@/features/pickers/options';
import { SelectField } from '@/ui/picker';
import { today } from '@/features/local-ledger/presentation';
import { Amount, Button, Card, CardHeader, Chip, Columns, ConfirmDialog, EmptyState, ErrorState, Field, IconButton, Inset, ListRow, LoadingState, PageHeader, Screen, Segmented, useLayout } from '@/ui/components';

type Snapshot = Awaited<ReturnType<LedgerArchive['snapshot']>>;
type Repeat = 'once' | 'weekly' | 'monthly' | 'quarterly' | 'yearly';
type RuleDraft = Pick<Recurrence, 'id' | 'name' | 'kind' | 'estimated'> & { repeat: Repeat; date: string; amount: string };

export default function ForecastScreen() {
  const profile = useProfile();
  const { t, formatDelta, amountInput, language } = useLedgerPresentation();
  const router = useRouter();
  const { desktop } = useLayout();
  // Readable dates instead of "02/12/26" (AUDIT PRV-05): "Gio 3 dic", with the year only when it is not this one.
  const currentYear = today().slice(0, 4);
  const dateLabel = (date: string) => shortDayLabel(date, language, currentYear);
  const periodLabel = (start: string, end: string) => [start, end]
    .map(date => `${shortDate(date, language)}${date.slice(0, 4) === currentYear ? '' : ` ${date.slice(0, 4)}`}`).join(' - ');
  const route = useLocalSearchParams<{ account?: string; from?: string; occurrence?: string; new?: string }>();
  const [data, setData] = useState<Snapshot>();
  const [accountId, setAccountId] = useState(route.account ?? '');
  const [tab, setTab] = useState<'calendar' | 'forecast'>('calendar');
  const [rule, setRule] = useState<RuleDraft | undefined>(() => route.new === '1'
    ? { id: randomUUID(), name: '', kind: 'expense', repeat: 'monthly', estimated: 0, date: route.from ?? today(), amount: '' } : undefined);
  const [calendarFrom, setCalendarFrom] = useState(() => {
    try {
      const date = parseAccountingDate(route.from ?? today());
      dayOffset(date, 29);
      return date;
    } catch {
      return parseAccountingDate(today());
    }
  });
  const [selectedId, setSelectedId] = useState('');
  const [calendarDay, setCalendarDay] = useState<string>();
  const [endingRule, setEndingRule] = useState<string>();
  const [editAmount, setEditAmount] = useState('');
  const [candidateSearch, setCandidateSearch] = useState('');
  const [scenarioOpen, setScenarioOpen] = useState(false);
  const [scenarioDate, setScenarioDate] = useState(today);
  const [scenarioAmount, setScenarioAmount] = useState('');
  const [moveId, setMoveId] = useState('');
  const [scenario, setScenario] = useState<Scenario>();
  const [notify, setNotify] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [openFailed, setOpenFailed] = useState(false);
  /** Bumped by "Riprova" when the calendar could not be opened. */
  const [attempt, setAttempt] = useState(0);
  const operation = useRef(false);
  const openedOccurrence = useRef<string | undefined>(undefined);

  useFocusEffect(useCallback(() => {
    let active = true;
    async function read() {
      try {
        const archive = await getLocalArchive();
        if (!archive) throw new Error('Archive unavailable');
        const [snapshot, enabled] = await Promise.all([archive.snapshot(), remindersEnabled().catch(() => false)]);
        if (active) {
          setData(snapshot);
          setNotify(enabled);
          setOpenFailed(false);
        }
      } catch {
        if (active) setOpenFailed(true);
      }
    }
    void read();
    const stop = subscribeToArchiveChanges(() => void read());
    return () => { active = false; stop(); };
    // "Riprova" bumps attempt to open the calendar again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]));

  const accounts = data?.accounts.filter(account => !account.archived && !isInvestmentAccount(account)) ?? [];
  const account = accounts.find(item => item.id === accountId) ?? accounts[0];
  const from = parseAccountingDate(today());
  const through = dayOffset(from, 29);
  const calendarThrough = dayOffset(calendarFrom, 29);
  const occurrences = data && account ? calendarOccurrences(
    data.recurrences.filter(item => item.account_id === account.id), data.occurrenceExceptions,
    tab === 'calendar' ? calendarFrom : from, tab === 'calendar' ? calendarThrough : through,
  ) : [];
  const selected = occurrences.find(item => item.id === selectedId);
  const linkedOccurrence = tab === 'calendar' && occurrences.find(item => item.id === route.occurrence);
  useEffect(() => {
    if (!linkedOccurrence || !account || openedOccurrence.current === linkedOccurrence.id) return;
    openedOccurrence.current = linkedOccurrence.id;
    setCalendarDay(linkedOccurrence.date);
    setSelectedId(linkedOccurrence.id);
    setEditAmount(amountInput({ currency: account.currency, minorUnits: linkedOccurrence.amountMinor }));
  }, [linkedOccurrence, account, amountInput]);

  const occurrenceCounts = new Map<string, number>();
  for (const item of occurrences) occurrenceCounts.set(item.date, (occurrenceCounts.get(item.date) ?? 0) + 1);
  const visibleOccurrences = calendarDay ? occurrences.filter(item => item.date === calendarDay) : occurrences;
  let balance: ReturnType<typeof parseMoney> | undefined;
  let base: ReturnType<typeof projectBalance> | undefined;
  let variant: ReturnType<typeof projectBalance> | undefined;
  let forecastError = false;
  if (tab === 'forecast' && data && account) {
    try {
      const movements = data.entries.map(item => item.movement);
      balance = calculateBalances(data.accounts, movements.filter(item => item.date <= from)).get(account.id)!;
      const registered = futureLedgerChanges(new Map(data.accounts.map(item => [item.id, item])), account.id, movements, from, {
        transfer: t('Trasferimento'), movement: t('Movimento registrato'),
      });
      base = projectBalance(account.id, balance, occurrences, from, through, undefined, registered);
      if (scenarioOpen && scenario) {
        variant = projectBalance(account.id, balance, occurrences, from, through, scenario, registered, t('Uscita dello scenario'));
      }
    } catch {
      forecastError = true;
    }
  }

  async function perform(work: (store: LedgerArchive) => Promise<void>, failure: string, calendarChanged = false) {
    if (operation.current) return;
    operation.current = true;
    setBusy(true);
    setError('');
    try {
      const store = await getLocalArchive();
      if (!store) throw new Error('Archive unavailable');
      await work(store);
      setData(await store.snapshot());
      if (calendarChanged) {
        try {
          await refreshReminders();
        } catch {
          setError(t('Calendario salvato. Impossibile aggiornare i promemoria su questo dispositivo.'));
        }
      }
    } catch {
      setError(failure);
      try {
        setData(await (await getLocalArchive())?.snapshot());
      } catch {
        // Keep the existing calendar visible if reloading also fails.
      }
    } finally {
      operation.current = false;
      setBusy(false);
    }
  }

  function changeOccurrence(item: Occurrence, changes: Partial<Pick<OccurrenceException, 'amount_minor' | 'skipped' | 'movement_id'>>) {
    const expected = data?.occurrenceExceptions.find(row => row.recurrence_id === item.rule.id && row.date === item.date);
    const original = expected ?? { recurrence_id: item.rule.id, date: item.date, amount_minor: null, skipped: 0, movement_id: null };
    void perform(store => store.saveOccurrence({ ...original, ...changes }, expected),
      t('Impossibile aggiornare la scadenza. Controlla se è già collegata o se è cambiata e riprova.'), true);
  }

  function showOccurrence(item: Occurrence) {
    setSelectedId(selectedId === item.id ? '' : item.id);
    setEndingRule(undefined);
    setEditAmount(amountInput({ minorUnits: item.amountMinor, currency: account.currency }));
    setCandidateSearch('');
  }

  function showCalendarPeriod(date: typeof calendarFrom) {
    setCalendarFrom(date);
    setCalendarDay(undefined);
    setSelectedId('');
  }

  function closeScenario() {
    setScenarioOpen(false);
    setScenario(undefined);
    setMoveId('');
    setScenarioAmount('');
    setScenarioDate(today());
  }

  function previewScenario() {
    if (!account) return;
    try {
      const date = parseAccountingDate(scenarioDate.trim());
      if (date < from || date > through) throw new Error('Date outside forecast');
      if (moveId) {
        if (!occurrences.some(item => item.id === moveId && item.status === 'pending' && item.rule.kind === 'expense')) {
          throw new Error('Occurrence unavailable');
        }
        setScenario({ kind: 'move', id: moveId, date });
      } else {
        const { minorUnits } = parseMoney(normalizeAmountInput(scenarioAmount, language, account.currency), account.currency);
        if (minorUnits <= 0) throw new Error('Expected positive amount');
        setScenario({ kind: 'add', accountId: account.id, date, amountMinor: minorUnits });
      }
      setError('');
    } catch {
      setError(t('Usa una data nei 30 giorni della previsione e, per una nuova uscita, un importo positivo.'));
    }
  }

  const addInSchedule = desktop && !visibleOccurrences.length;
  const addDueDate = !rule && <Button label={t('Aggiungi scadenza')} icon="plus" variant="light" fit disabled={busy} onPress={() => {
    setRule({ id: randomUUID(), name: '', kind: 'expense', repeat: 'monthly', estimated: 0, date: calendarDay ?? calendarFrom, amount: '' });
  }} />;
  const calendarColumns = account && tab === 'calendar' ? [
    <View key="calendar-controls" style={styles.stack}>
      <Card>
        {/* One period control (‹ period ›) instead of three text buttons that wrapped (AUDIT PRV-01, PRV-05). */}
        <View style={styles.period}>
          <IconButton icon="back" label={t('30 giorni precedenti')} onPress={() => showCalendarPeriod(dayOffset(calendarFrom, -30))} />
          <View style={styles.periodCopy}>
            <Text style={typography.cardTitle} numberOfLines={1}>{periodLabel(calendarFrom, calendarThrough)}</Text>
            {calendarFrom === from ? <Text style={typography.caption}>{t('Da oggi, 30 giorni')}</Text> : (
              <Pressable accessibilityRole="button" accessibilityLabel={t('Da oggi')} onPress={() => showCalendarPeriod(from)} hitSlop={8}>
                <Text style={styles.periodReset}>{t('Torna a oggi')}</Text>
              </Pressable>
            )}
          </View>
          <IconButton icon="forward" label={t('30 giorni successivi')} onPress={() => showCalendarPeriod(dayOffset(calendarFrom, 30))} />
        </View>
        <CalendarGrid key={calendarFrom} value={calendarDay ?? calendarFrom}
          min={calendarFrom} max={calendarThrough} occurrenceCounts={occurrenceCounts} showSelection={Boolean(calendarDay)}
          onChange={date => {
            setCalendarDay(date);
            setSelectedId('');
          }} />
        {!!calendarDay && <Chip label={t('Tutte le scadenze')} onPress={() => { setCalendarDay(undefined); setSelectedId(''); }} />}
        {remindersAvailable && profile === 'personal' && <Button variant="secondary" compact label={notify ? t('Disattiva promemoria') : t('Attiva promemoria')} disabled={busy}
          onPress={() => void perform(async () => {
            const enabled = await setRemindersEnabled(!notify);
            setNotify(enabled);
            if (!notify && !enabled) setError(t('Consenti le notifiche nelle impostazioni del dispositivo.'));
          }, t('Impossibile aggiornare i promemoria.'))} />}
        {!addInSchedule && addDueDate}
      </Card>
      {rule && <Card>
        <CardHeader icon="calendar" title={t('Nuova scadenza')} />
        <Field label={t('Nome')} value={rule.name} onChangeText={name => setRule({ ...rule, name })} editable={!busy} />
        <Text style={typography.label}>{t('Prima data')}</Text>
        <DatePicker label={t('Prima data')} value={rule.date} onChange={date => setRule({ ...rule, date })} />
        <Field label={t('Importo previsto')} value={rule.amount} onChangeText={amount => setRule({ ...rule, amount })} keyboardType="decimal-pad" editable={!busy} />
        <View style={styles.chips}>
          <Chip label={t('Uscita')} selected={rule.kind === 'expense'} onPress={() => { if (!busy) setRule({ ...rule, kind: 'expense' }); }} />
          <Chip label={t('Entrata')} selected={rule.kind === 'income'} onPress={() => { if (!busy) setRule({ ...rule, kind: 'income' }); }} />
        </View>
        <Text style={typography.label}>{t('Si ripete')}</Text>
        <View style={styles.chips}>
          {([['once', 'Una volta'], ['weekly', 'Settimanale'], ['monthly', 'Mensile'], ['quarterly', 'Trimestrale'], ['yearly', 'Annuale']] as const).map(([value, label]) =>
            <Chip key={value} label={t(label)} selected={rule.repeat === value} onPress={() => { if (!busy) setRule({ ...rule, repeat: value }); }} />)}
          <Chip label={t('Importo stimato')} selected={rule.estimated === 1} onPress={() => { if (!busy) setRule({ ...rule, estimated: rule.estimated ? 0 : 1 }); }} />
        </View>
        <Button label={t('Salva scadenza')} disabled={busy || !rule.name.trim() || !rule.amount.trim()}
          onPress={() => void perform(async store => {
            const starts_on = parseAccountingDate(rule.date.trim());
            dayOffset(starts_on, 30);
            const amount = parseMoney(normalizeAmountInput(rule.amount, language, account.currency), account.currency);
            await store.saveRecurrence({
              id: rule.id, name: rule.name.trim(), kind: rule.kind,
              frequency: rule.repeat === 'once' ? 'once' : 'monthly',
              cadence: rule.repeat === 'weekly' || rule.repeat === 'quarterly' || rule.repeat === 'yearly' ? rule.repeat : null,
              estimated: rule.estimated, account_id: account.id, starts_on, amount_minor: amount.minorUnits,
            });
            showCalendarPeriod(starts_on);
            setRule(undefined);
          }, t('Impossibile salvare la scadenza. Controlla data e importo positivo.'), true)} />
        <Button variant="secondary" compact label={t('Annulla inserimento')} disabled={busy} onPress={() => setRule(undefined)} />
      </Card>}
    </View>,
    <View key="calendar-occurrences" style={styles.stack}>
      <Card>
        <CardHeader icon="list" title={calendarDay ? dateLabel(calendarDay) : t('Tutte le scadenze')} />
        {!visibleOccurrences.length && <Text style={typography.caption}>{t('Nessuna scadenza in questo periodo.')}</Text>}
        {addInSchedule && addDueDate}
      </Card>
      {visibleOccurrences.map(item => (
        <Card key={item.id} style={selected?.id === item.id && styles.selected}>
          <ListRow icon={item.rule.subscription_months ? 'subscription' : 'calendar'}
            title={item.rule.name} subtitle={dateLabel(item.date)}
            right={<Amount value={{
              currency: account.currency, minorUnits: item.amountMinor * (item.rule.kind === 'expense' ? -1 : 1),
            }} signed tone="auto" />}
            onPress={() => { if (!busy) showOccurrence(item); }} />
          <Text style={typography.caption}>
            {item.rule.subscription_months ? `${t('Abbonamento')}, ` : ''}
            {item.status === 'linked' ? t('Collegata al registro') :
              item.status === 'skipped' ? t('Saltata') : item.rule.estimated ? t('Stimata') : t('Programmata')}
          </Text>
          {selected?.id === item.id && (item.status === 'linked' ? <>
            <Button href={{ pathname: '/movement', params: { id: item.movementId } }} variant="secondary" compact label={t('Apri movimento collegato')} />
            <Button variant="secondary" compact label={t('Scollega movimento')} disabled={busy} onPress={() => changeOccurrence(item, { movement_id: null })} />
          </> : item.status === 'skipped' ?
            <Button variant="secondary" compact label={t('Ripristina scadenza')} disabled={busy} onPress={() => changeOccurrence(item, { skipped: 0 })} />
            : <>
              <Field label={t('Importo di questa scadenza')} value={editAmount} onChangeText={setEditAmount} keyboardType="decimal-pad" editable={!busy} />
              <Button variant="secondary" compact label={t('Aggiorna importo')} disabled={busy} onPress={() => {
                try {
                  const { minorUnits } = parseMoney(normalizeAmountInput(editAmount, language, account.currency), account.currency);
                  if (minorUnits <= 0) throw new Error('Expected positive amount');
                  changeOccurrence(item, { amount_minor: minorUnits });
                } catch { setError(t('Inserisci un importo positivo.')); }
              }} />
              <Button variant="secondary" compact label={t('Salta questa scadenza')} disabled={busy} onPress={() => changeOccurrence(item, { skipped: 1 })} />
              <Text accessibilityRole="header" style={typography.cardTitle}>{t('Collega un movimento registrato')}</Text>
              <Field label={t('Cerca per nota o data del movimento')} value={candidateSearch} onChangeText={setCandidateSearch} editable={!busy} />
              {data?.entries.filter(({ movement }) =>
                canLinkOccurrence(item.rule, movement) &&
                !data.occurrenceExceptions.some(exception => exception.movement_id === movement.id) &&
                (candidateSearch.trim()
                  ? `${movement.date} ${movement.note ?? ''}`.toLowerCase().includes(candidateSearch.trim().toLowerCase())
                  : movement.date >= dayOffset(item.date, -7) && movement.date <= dayOffset(item.date, 7)),
              ).slice(0, 15).map(({ movement }) => (movement.type === 'expense' || movement.type === 'income') && (
                <Button variant="secondary" compact key={movement.id} disabled={busy}
                  label={t('Collega {0}, {1}, {2}', dateLabel(movement.date), formatDelta(movement.amount), movement.note || t('Movimento'))}
                  onPress={() => changeOccurrence(item, { movement_id: movement.id })} />
              ))}
            </>)}
          {data && selected?.id === item.id && item.rule.frequency === 'monthly' &&
            !item.rule.subscription_months && !item.rule.recurrence_ends_before && (
              <>
                <Button label={t('Concludi ricorrenza')} variant="secondary" compact disabled={busy}
                  onPress={() => setEndingRule(item.id)} />
                <ConfirmDialog visible={endingRule === item.id} busy={busy} onClose={() => setEndingRule(undefined)} icon="calendar"
                  title={t('Concludere {0}?', item.rule.name)}
                  body={t('Le scadenze non collegate da oggi in poi verranno rimosse. I movimenti collegati resteranno nel registro.')}
                  confirmLabel={t('Concludi')} onConfirm={() => {
                    setEndingRule(undefined);
                    void perform(async store => {
                      await store.endRecurrence(item.rule, parseAccountingDate(today()), data.generation);
                    }, t('Impossibile concludere la ricorrenza. Riaprila e riprova.'), true);
                  }} />
              </>
            )}
        </Card>
      ))}
    </View>,
  ] : [];

  return (
    <Screen tabBar={false}>
        <PageHeader title={t('Calendario e previsione')} subtitle={t('Scadenze future e saldo dei prossimi 30 giorni')}
          back={() => (router.canGoBack() ? router.back() : router.replace('/'))}
          actions={desktop ? <Button label={t('Abbonamenti')} icon="subscription" variant="secondary" compact href="/subscriptions" />
            : <IconButton icon="subscription" label={t('Abbonamenti')} href="/subscriptions" />} />
        {!!error && <Text accessibilityRole="alert" style={styles.warning}>{t(error)}</Text>}
        {!data && (openFailed
          ? <ErrorState title={t('Impossibile aprire il calendario locale.')} onRetry={() => { setOpenFailed(false); setAttempt(value => value + 1); }} />
          : <LoadingState />)}
        {data && !account && (
          <Card><EmptyState icon="calendar" title={t('Nessun conto')} body={t('Aggiungi un conto per pianificare le scadenze.')}
            action={<Button label={t('Crea conto')} icon="plus" compact href="/accounts?create=1" />} /></Card>
        )}
        {account && (
          <>
            <View style={desktop && styles.tabs}>
              <Segmented value={tab} onChange={setTab}
                options={[{ value: 'calendar', label: t('Calendario') }, { value: 'forecast', label: t('Previsione') }]} />
            </View>
            <Card>
              <SelectField label={t('Conto')} value={account.id} disabled={busy} options={accountOptions(accounts, { balances: data?.balances })}
                onChange={id => { setAccountId(id); setRule(undefined); setSelectedId(''); closeScenario(); }} />
            </Card>
            {tab === 'calendar' ? (
              <Columns ratios={[1, 1.6]}>{!desktop && route.occurrence ? [...calendarColumns].reverse() : calendarColumns}</Columns>
            ) : (
              <Columns ratios={[1, 1.6]}>{[
                <View key="forecast-controls" style={styles.stack}>
                {forecastError && <Text accessibilityRole="alert" style={styles.warning}>{t('Il saldo previsto supera l’intervallo di calcolo.')}</Text>}
                {base && balance && <Card>
                  <CardHeader icon="chartUp" title={t('Saldo minimo previsto')} />
                  <Amount value={base.min} size={36} signed tone="auto" />
                  <Text style={typography.caption}>{dateLabel(base.minDate)}</Text>
                  <ListRow title={t('Saldo di partenza')} right={<Amount value={balance} signed />} />
                  <ListRow title={t('Saldo a 30 giorni')} right={<Amount value={base.days[base.days.length - 1]?.closing ?? balance} signed tone="auto" />} />
                </Card>}
                <Button variant="secondary" compact label={scenarioOpen ? t('Chiudi scenario') : t('Prova uno scenario')} onPress={() => {
                  if (scenarioOpen) closeScenario();
                  else setScenarioOpen(true);
                }} />
                {scenarioOpen && <Card>
                  <View style={styles.chips}>
                    <Chip label={t('Aggiungi uscita simulata')} selected={!moveId} onPress={() => setMoveId('')} />
                    {occurrences.filter(item => item.status === 'pending' && item.rule.kind === 'expense').map(item =>
                      <Chip key={item.id} label={t('Sposta {0} del {1}', item.rule.name, dateLabel(item.date))} selected={moveId === item.id} onPress={() => setMoveId(item.id)} />)}
                  </View>
                  <Text style={typography.label}>{t('Data scenario')}</Text>
                  <DatePicker label={t('Data scenario')} value={scenarioDate} onChange={setScenarioDate} min={from} max={through} />
                  {!moveId && <Field label={t('Importo scenario')} value={scenarioAmount} onChangeText={setScenarioAmount} keyboardType="decimal-pad" />}
                  <Button label={t('Calcola scenario')} onPress={previewScenario} />
                  {variant && <Inset>
                    <Text style={typography.caption}>{t('Minimo con scenario il {0}', dateLabel(variant.minDate))}</Text>
                    <Amount value={variant.min} size={26} signed tone="auto" />
                  </Inset>}
                </Card>}
                </View>,
                <View key="forecast-results" style={styles.stack}>
                  {base && balance && <ForecastBalanceChart from={from} through={through}
                    opening={balance} base={base} scenario={variant} />}
                  <Card>
                  <CardHeader icon="list" title={variant ? t('Movimenti nello scenario') : t('Cosa cambia il saldo')} />
                  {(variant ?? base)?.days.length === 0 && <Text style={typography.caption}>{t('Nessun movimento nei prossimi 30 giorni.')}</Text>}
                  {(variant ?? base)?.days.map(day => <Inset key={day.date}>
                    <ListRow title={dateLabel(day.date)} right={<Amount value={day.closing} signed />} />
                    {day.changes.map(change => (
                      <ListRow key={change.id} title={change.label}
                        subtitle={change.estimated ? t('Stima') : change.registered ? t('Nel registro') : t('Programmata')}
                        right={<Amount value={{ minorUnits: change.delta, currency: account.currency }} signed tone="auto" />} />
                    ))}
                  </Inset>)}
                  </Card>
                </View>,
              ]}</Columns>
            )}
          </>
        )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space.lg },
  tabs: { width: 360 },
  period: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  periodCopy: { flex: 1, minWidth: 0, alignItems: 'center', gap: 2 },
  periodReset: { ...typography.caption, color: color.accent },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  selected: { borderColor: color.textSecondary },
  warning: { ...typography.caption, color: color.warning },
});
