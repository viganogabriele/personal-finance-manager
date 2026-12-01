import { subscribeToArchiveChanges } from '@/features/local-ledger/archive-changes';
import { DatePicker } from '@/ui/date-picker';
import { space } from '@/ui/theme';
import { normalizeAmountInput } from '@/ui/format';
import { useLedgerPresentation } from '@/features/local-ledger/use-ledger-presentation';
import { randomUUID } from 'expo-crypto';
import { Link, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Text, View } from 'react-native';

import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import { calendarOccurrences, canLinkOccurrence, dayOffset, futureLedgerChanges, projectBalance } from '@/domain/ledger/forecast';
import type { Occurrence, OccurrenceException, Recurrence, Scenario } from '@/domain/ledger/forecast';
import { calculateBalances } from '@/domain/ledger/ledger';
import { parseMoney } from '@/domain/ledger/money';
import type { LedgerArchive } from '@/features/local-ledger/archive';
import { refreshReminders, remindersAvailable, remindersEnabled, setRemindersEnabled } from '@/features/local-ledger/calendar-reminders';
import { getLocalArchive } from '@/features/local-ledger/database';
import { controls, LedgerAction, LedgerField } from '@/features/local-ledger/ledger-controls';
import { today } from '@/features/local-ledger/presentation';
import { Button, Card, Columns, PageHeader, Screen } from '@/ui/components';

type Snapshot = Awaited<ReturnType<LedgerArchive['snapshot']>>;
type RuleDraft = Pick<Recurrence, 'id' | 'name' | 'kind' | 'frequency' | 'estimated'> & { date: string; amount: string };

export default function ForecastScreen() {
  const { t, formatDelta, dateFormat, amountInput, language } = useLedgerPresentation();
  const router = useRouter();
  const dateLabel = (date: string) => dateFormat.format(new Date(`${date}T00:00:00Z`));
  const route = useLocalSearchParams<{ account?: string; from?: string }>();
  const [data, setData] = useState<Snapshot>();
  const [accountId, setAccountId] = useState(route.account ?? '');
  const [tab, setTab] = useState<'calendar' | 'forecast'>('calendar');
  const [rule, setRule] = useState<RuleDraft>();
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
  const operation = useRef(false);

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
        }
      } catch {
        if (active) setError('Impossibile aprire il calendario locale.');
      }
    }
    void read();
    const stop = subscribeToArchiveChanges(() => void read());
    return () => { active = false; stop(); };
  }, []));

  const accounts = data?.accounts.filter(account => !account.archived) ?? [];
  const account = accounts.find(item => item.id === accountId) ?? accounts[0];
  const from = parseAccountingDate(today());
  const through = dayOffset(from, 29);
  const calendarThrough = dayOffset(calendarFrom, 29);
  const occurrences = data && account ? calendarOccurrences(
    data.recurrences.filter(item => item.account_id === account.id), data.occurrenceExceptions,
    tab === 'calendar' ? calendarFrom : from, tab === 'calendar' ? calendarThrough : through,
  ) : [];
  const selected = occurrences.find(item => item.id === selectedId);
  let balance: ReturnType<typeof parseMoney> | undefined;
  let base: ReturnType<typeof projectBalance> | undefined;
  let variant: ReturnType<typeof projectBalance> | undefined;
  let forecastError = false;
  if (tab === 'forecast' && data && account) {
    try {
      const movements = data.entries.map(item => item.movement);
      balance = calculateBalances(data.accounts, movements.filter(item => item.date <= from)).get(account.id)!;
      const registered = futureLedgerChanges(new Map(data.accounts.map(item => [item.id, item])), account.id, movements, from, {
        transfer: t('Giroconto'), movement: t('Movimento registrato'),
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

  return (
    <Screen tabBar={false}>
        <PageHeader title={t('Calendario e previsione')} subtitle={t('Scadenze future e saldo dei prossimi 30 giorni')}
          back={() => (router.canGoBack() ? router.back() : router.replace('/'))}
          actions={<Button label={t('Abbonamenti')} icon="subscription" variant="secondary" compact href="/subscriptions" />} />
        {!!error && <Text accessibilityRole="alert" style={controls.warning}>{t(error)}</Text>}
        {data && !account && <Text style={controls.body}>{t('Aggiungi un conto per pianificare le scadenze.')}</Text>}
        {account && (
          <>
            <View style={controls.row}>
              <LedgerAction label={t('Calendario')} selected={tab === 'calendar'} onPress={() => setTab('calendar')} />
              <LedgerAction label={t('Previsione a 30 giorni')} selected={tab === 'forecast'} onPress={() => setTab('forecast')} />
            </View>
            <View style={controls.card}>
              <Text style={controls.secondary}>{t('Conto')}</Text>
              <View style={controls.row}>
                {accounts.map(item => <LedgerAction key={item.id} label={item.name} selected={account.id === item.id}
                  disabled={busy} onPress={() => { setAccountId(item.id); setRule(undefined); setSelectedId(''); closeScenario(); }} />)}
              </View>
            </View>
            {tab === 'calendar' ? (
              <Columns ratios={[1, 1.6]}>{[
                <View key="calendar-controls" style={{ gap: space.md }}>
                <View style={controls.card}>
                  <Text accessibilityRole="header" style={controls.heading}>{dateLabel(calendarFrom)} – {dateLabel(calendarThrough)}</Text>
                  <View style={controls.row}>
                    <LedgerAction label={t('30 giorni precedenti')} onPress={() => setCalendarFrom(dayOffset(calendarFrom, -30))} />
                    <LedgerAction label={t('Da oggi')} onPress={() => setCalendarFrom(from)} />
                    <LedgerAction label={t('30 giorni successivi')} onPress={() => setCalendarFrom(dayOffset(calendarFrom, 30))} />
                  </View>
                  {remindersAvailable && <LedgerAction label={notify ? t('Disattiva promemoria') : t('Attiva promemoria')} disabled={busy}
                    onPress={() => void perform(async () => {
                      const enabled = await setRemindersEnabled(!notify);
                      setNotify(enabled);
                      if (!notify && !enabled) setError(t('Consenti le notifiche nelle impostazioni del dispositivo.'));
                    }, t('Impossibile aggiornare i promemoria.'))} />}
                  {!rule && <LedgerAction label={t('Aggiungi scadenza')} primary disabled={busy} onPress={() => {
                    setRule({ id: randomUUID(), name: '', kind: 'expense', frequency: 'monthly', estimated: 0, date: calendarFrom, amount: '' });
                  }} />}
                </View>
                {rule && <View style={controls.card}>
                  <Text accessibilityRole="header" style={controls.heading}>{t('Nuova scadenza')}</Text>
                  <LedgerField label={t('Nome')} value={rule.name} onChangeText={name => setRule({ ...rule, name })} editable={!busy} />
                  <DatePicker label={t('Prima data')} value={rule.date} onChange={date => setRule({ ...rule, date })} />
                  <LedgerField label={t('Importo previsto')} value={rule.amount} onChangeText={amount => setRule({ ...rule, amount })} keyboardType="decimal-pad" editable={!busy} />
                  <View style={controls.row}>
                    <LedgerAction label={t('Uscita')} selected={rule.kind === 'expense'} disabled={busy} onPress={() => setRule({ ...rule, kind: 'expense' })} />
                    <LedgerAction label={t('Entrata')} selected={rule.kind === 'income'} disabled={busy} onPress={() => setRule({ ...rule, kind: 'income' })} />
                    <LedgerAction label={t('Mensile')} selected={rule.frequency === 'monthly'} disabled={busy} onPress={() => setRule({ ...rule, frequency: 'monthly' })} />
                    <LedgerAction label={t('Una volta')} selected={rule.frequency === 'once'} disabled={busy} onPress={() => setRule({ ...rule, frequency: 'once' })} />
                    <LedgerAction label={t('Importo stimato')} selected={rule.estimated === 1} disabled={busy} onPress={() => setRule({ ...rule, estimated: rule.estimated ? 0 : 1 })} />
                  </View>
                  <LedgerAction label={t('Salva scadenza')} primary disabled={busy || !rule.name.trim() || !rule.amount.trim()}
                    onPress={() => void perform(async store => {
                      const starts_on = parseAccountingDate(rule.date.trim());
                      dayOffset(starts_on, 30);
                      const amount = parseMoney(normalizeAmountInput(rule.amount, language, account.currency), account.currency);
                      await store.saveRecurrence({
                        id: rule.id, name: rule.name.trim(), kind: rule.kind, frequency: rule.frequency,
                        estimated: rule.estimated, account_id: account.id, starts_on, amount_minor: amount.minorUnits,
                      });
                      setCalendarFrom(starts_on);
                      setRule(undefined);
                    }, t('Impossibile salvare la scadenza. Controlla data e importo positivo.'), true)} />
                  <LedgerAction label={t('Annulla inserimento')} disabled={busy} onPress={() => setRule(undefined)} />
                </View>}
                </View>,
                <View key="calendar-occurrences" style={{ gap: space.md }}>
                {!occurrences.length && <Text style={controls.secondary}>{t('Nessuna scadenza in questo periodo.')}</Text>}
                {occurrences.map(item => (
                  <View style={controls.card} key={item.id}>
                    <LedgerAction label={`${item.rule.name} · ${dateLabel(item.date)} · ${formatDelta({
                      currency: account.currency, minorUnits: item.amountMinor * (item.rule.kind === 'expense' ? -1 : 1),
                    })}`} selected={selected?.id === item.id} disabled={busy} onPress={() => showOccurrence(item)} />
                    <Text style={controls.secondary}>
                      {item.rule.subscription_months ? `${t('Abbonamento')} · ` : ''}
                      {item.status === 'linked' ? t('Collegata al registro') :
                        item.status === 'skipped' ? t('Saltata') : item.rule.estimated ? t('Stimata') : t('Programmata')}
                    </Text>
                    {selected?.id === item.id && (item.status === 'linked' ? <>
                      <Link href={{ pathname: '/movement', params: { id: item.movementId } }} style={controls.link}>{t('Apri movimento collegato')}</Link>
                      <LedgerAction label={t('Scollega movimento')} disabled={busy} onPress={() => changeOccurrence(item, { movement_id: null })} />
                    </> : item.status === 'skipped' ?
                      <LedgerAction label={t('Ripristina scadenza')} disabled={busy} onPress={() => changeOccurrence(item, { skipped: 0 })} />
                      : <>
                        <LedgerField label={t('Importo di questa scadenza')} value={editAmount} onChangeText={setEditAmount} keyboardType="decimal-pad" editable={!busy} />
                        <LedgerAction label={t('Aggiorna importo')} disabled={busy} onPress={() => {
                          try {
                            const { minorUnits } = parseMoney(normalizeAmountInput(editAmount, language, account.currency), account.currency);
                            if (minorUnits <= 0) throw new Error('Expected positive amount');
                            changeOccurrence(item, { amount_minor: minorUnits });
                          } catch { setError(t('Inserisci un importo positivo.')); }
                        }} />
                        <LedgerAction label={t('Salta questa scadenza')} disabled={busy} onPress={() => changeOccurrence(item, { skipped: 1 })} />
                        <Text accessibilityRole="header" style={controls.heading}>{t('Collega un movimento registrato')}</Text>
                        <LedgerField label={t('Cerca per nota o data del movimento')} value={candidateSearch} onChangeText={setCandidateSearch} editable={!busy} />
                        {data?.entries.filter(({ movement }) =>
                          canLinkOccurrence(item.rule, movement) &&
                          !data.occurrenceExceptions.some(exception => exception.movement_id === movement.id) &&
                          (candidateSearch.trim()
                            ? `${movement.date} ${movement.note ?? ''}`.toLowerCase().includes(candidateSearch.trim().toLowerCase())
                            : movement.date >= dayOffset(item.date, -7) && movement.date <= dayOffset(item.date, 7)),
                        ).slice(0, 15).map(({ movement }) => (movement.type === 'expense' || movement.type === 'income') && (
                          <LedgerAction key={movement.id} disabled={busy}
                            label={t('Collega {0} · {1} · {2}', dateLabel(movement.date), formatDelta(movement.amount), movement.note || t('Movimento'))}
                            onPress={() => changeOccurrence(item, { movement_id: movement.id })} />
                        ))}
                      </>)}
                    {data && selected?.id === item.id && item.rule.frequency === 'monthly' &&
                      !item.rule.subscription_months && !item.rule.recurrence_ends_before && (
                        endingRule === item.id ? (
                          <Card>
                            <Text style={controls.body}>{t('Le scadenze non collegate da oggi in poi verranno rimosse. I movimenti collegati resteranno nel registro.')}</Text>
                            <Button label={t('Conferma conclusione')} variant="danger" compact disabled={busy}
                              onPress={() => void perform(async store => {
                                await store.endRecurrence(item.rule, parseAccountingDate(today()), data.generation);
                                setEndingRule(undefined);
                              }, t('Impossibile concludere la ricorrenza. Riaprila e riprova.'), true)} />
                            <Button label={t('Annulla')} variant="ghost" compact disabled={busy} onPress={() => setEndingRule(undefined)} />
                          </Card>
                        ) : <Button label={t('Concludi ricorrenza')} variant="secondary" compact disabled={busy}
                          onPress={() => setEndingRule(item.id)} />
                      )}
                  </View>
                ))}
                </View>,
              ]}</Columns>
            ) : (
              <Columns ratios={[1, 1.6]}>{[
                <View key="forecast-controls" style={{ gap: space.md }}>
                {forecastError && <Text accessibilityRole="alert" style={controls.warning}>{t('Il saldo previsto supera l’intervallo di calcolo.')}</Text>}
                {base && balance && <View style={controls.card}>
                  <Text accessibilityRole="header" style={controls.heading}>{t('Saldo minimo previsto')}</Text>
                  <Text style={controls.title}>{formatDelta(base.min)}</Text>
                  <Text style={controls.body}>{dateLabel(base.minDate)} {t('· Saldo di partenza')} {formatDelta(balance)}</Text>
                </View>}
                <LedgerAction label={scenarioOpen ? t('Chiudi scenario') : t('Prova uno scenario')} onPress={() => {
                  if (scenarioOpen) closeScenario();
                  else setScenarioOpen(true);
                }} />
                {scenarioOpen && <View style={controls.card}>
                  <LedgerAction label={t('Aggiungi uscita simulata')} selected={!moveId} onPress={() => setMoveId('')} />
                  {occurrences.filter(item => item.status === 'pending' && item.rule.kind === 'expense').map(item =>
                    <LedgerAction key={item.id} label={t('Sposta {0} · {1}', item.rule.name, dateLabel(item.date))} selected={moveId === item.id} onPress={() => setMoveId(item.id)} />)}
                  <DatePicker label={t('Data scenario')} value={scenarioDate} onChange={setScenarioDate} min={from} max={through} />
                  {!moveId && <LedgerField label={t('Importo scenario')} value={scenarioAmount} onChangeText={setScenarioAmount} keyboardType="decimal-pad" />}
                  <LedgerAction label={t('Calcola scenario')} primary onPress={previewScenario} />
                  {variant && <Text style={controls.heading}>{t('Minimo con scenario')} {formatDelta(variant.min)} · {dateLabel(variant.minDate)}</Text>}
                </View>}
                </View>,
                <View key="forecast-results" style={{ gap: space.md }}>
                <Text accessibilityRole="header" style={controls.heading}>{variant ? t('Movimenti nello scenario') : t('Cosa cambia il saldo')}</Text>
                {(variant ?? base)?.days.length === 0 && <Text style={controls.secondary}>{t('Nessun movimento nei prossimi 30 giorni.')}</Text>}
                {(variant ?? base)?.days.map(day => <View key={day.date} style={controls.card}>
                  <Text style={controls.heading}>{dateLabel(day.date)} · {formatDelta(day.closing)}</Text>
                  {day.changes.map(change => <Text style={controls.body} key={change.id}>
                    {change.label} · {formatDelta({ minorUnits: change.delta, currency: account.currency })}
                    {change.estimated ? t(' · Stima') : change.registered ? t(' · Nel registro') : t(' · Programmata')}
                  </Text>)}
                </View>)}
                </View>,
              ]}</Columns>
            )}
          </>
        )}
    </Screen>
  );
}
