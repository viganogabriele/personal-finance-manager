import { randomUUID } from 'expo-crypto';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import type { AccountingDate } from '@/domain/ledger/accounting-date';
import type { LedgerAccount } from '@/domain/ledger/ledger';
import { parseMoney } from '@/domain/ledger/money';
import { canAfford, horizonEnd, projectScenario } from '@/domain/ledger/scenarios';
import type { ForecastScenario, Horizon, ScenarioItem } from '@/domain/ledger/scenarios';
import { ForecastBalanceChart } from '@/features/insights/forecast-balance-chart';
import type { LedgerArchive } from '@/features/local-ledger/archive';
import { today as todayText } from '@/features/local-ledger/presentation';
import { useLedgerPresentation } from '@/features/local-ledger/use-ledger-presentation';
import { Amount, Button, Card, CardHeader, Chip, Columns, ConfirmDialog, Field, IconButton, Inset, ListRow, Segmented, Sheet } from '@/ui/components';
import { DatePicker } from '@/ui/date-picker';
import { formatAmount, normalizeAmountInput, shortDayLabel } from '@/ui/format';
import { SelectField } from '@/ui/picker';
import { color, space, type } from '@/ui/theme';

type Snapshot = Awaited<ReturnType<LedgerArchive['snapshot']>>;
type ItemDraft = Omit<ScenarioItem, 'amountMinor'> & { amount: string };
type Draft = { id: string; name: string; items: ItemDraft[]; removed: string[]; isNew: boolean };

const horizonLabels: Record<Horizon, string> = { '30d': '30 giorni', '3m': '3 mesi', '6m': '6 mesi', '12m': '12 mesi' };

/**
 * P2-03 · the "Previsione" tab: how far to look (30 days to 12 months), scenarios saved with a name, two of them
 * compared on one chart with the lowest balance of each, and "Posso permettermi X il giorno Y?". Scenarios never touch
 * the ledger.
 */
export function ForecastScenarios({ data, account, onChanged, busy, run }: {
  data: Snapshot;
  account: LedgerAccount;
  onChanged: () => void;
  busy: boolean;
  /** Runs an archive change with the screen's busy state; false when it failed. */
  run: (work: (store: LedgerArchive) => Promise<void>, failure: string) => Promise<boolean>;
}) {
  const { t, amountInput, language } = useLedgerPresentation();
  const today = parseAccountingDate(todayText());
  const [horizon, setHorizon] = useState<Horizon>('30d');
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  const [draft, setDraft] = useState<Draft>();
  const [draftError, setDraftError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [question, setQuestion] = useState<{ amount: string; date: string }>({ amount: '', date: today });
  const [answer, setAnswer] = useState<ReturnType<typeof canAfford> | 'invalid'>();
  const through = horizonEnd(today, horizon);
  const label = (date: string) => shortDayLabel(date, language, today.slice(0, 4));
  const scenarios = data.scenarios.filter(item => item.accountId === account.id);
  const byId = new Map(scenarios.map(item => [item.id, item]));
  const scenarioA = byId.get(first);
  const scenarioB = byId.get(second);
  const subscriptions = data.recurrences.filter(rule => rule.account_id === account.id && rule.subscription_months != null
    && (rule.ends_before == null || rule.ends_before > today));

  // Memoized by the React Compiler.
  const input = {
    account, accounts: data.accounts, movements: data.entries.map(entry => entry.movement), recurrences: data.recurrences,
    exceptions: data.occurrenceExceptions, from: today, through,
    labels: { transfer: t('Trasferimento'), movement: t('Movimento registrato') },
  };
  const projectionA = projectScenario(input, scenarioA);
  const projectionB = second ? projectScenario(input, scenarioB) : undefined;
  const nameA = scenarioA?.name ?? t('Previsione attuale');
  const nameB = second ? scenarioB?.name ?? t('Previsione attuale') : '';
  const options = [{ value: '', label: t('Previsione attuale') }, ...scenarios.map(item => ({ value: item.id, label: item.name }))];

  function ask() {
    try {
      const { minorUnits } = parseMoney(normalizeAmountInput(question.amount, language, account.currency), account.currency);
      setAnswer(canAfford(input, scenarioA, minorUnits, parseAccountingDate(question.date)));
    } catch {
      setAnswer('invalid');
    }
  }

  function edit(scenario?: ForecastScenario) {
    setDraftError('');
    setDraft(scenario ? {
      id: scenario.id, name: scenario.name, removed: scenario.removed, isNew: false,
      items: scenario.items.map(({ amountMinor, ...item }) => ({ ...item, amount: amountInput({ currency: account.currency, minorUnits: amountMinor }) })),
    } : { id: randomUUID(), name: '', removed: [], isNew: true, items: [] });
  }

  function updateItem(id: string, change: Partial<ItemDraft>) {
    setDraft(current => current && { ...current, items: current.items.map(item => (item.id === id ? { ...item, ...change } : item)) });
  }

  function save() {
    if (!draft) return;
    let scenario: ForecastScenario;
    try {
      if (!draft.name.trim()) throw new Error('name');
      scenario = {
        id: draft.id, name: draft.name.trim(), accountId: account.id, removed: draft.removed,
        items: draft.items.map(({ amount, ...item }) => ({
          ...item, name: item.name.trim() || t(item.kind === 'expense' ? 'Uscita ipotetica' : 'Entrata ipotetica'),
          date: parseAccountingDate(item.date),
          amountMinor: parseMoney(normalizeAmountInput(amount, language, account.currency), account.currency).minorUnits,
        })),
      };
      if (scenario.items.some(item => item.amountMinor <= 0)) throw new Error('amount');
    } catch {
      setDraftError(t('Scrivi un nome e un importo positivo per ogni voce.'));
      return;
    }
    void run(async store => {
      await store.saveScenario(scenario);
      setDraft(undefined);
      setFirst(scenario.id);
      onChanged();
    }, t('Impossibile salvare lo scenario.')).then(saved => {
      // The screen's message sits under the sheet: say it here too.
      if (!saved) setDraftError(t('Impossibile salvare lo scenario.'));
    });
  }

  function remove() {
    if (!draft) return;
    const id = draft.id;
    setDeleting(false);
    void run(async store => {
      await store.deleteScenario(id);
      setDraft(undefined);
      if (first === id) setFirst('');
      if (second === id) setSecond('');
      onChanged();
    }, t('Impossibile eliminare lo scenario.')).then(done => {
      if (!done) setDraftError(t('Impossibile eliminare lo scenario.'));
    });
  }

  const summaryRow = (name: string, projection: ReturnType<typeof projectScenario>, tint: string) => (
    <View style={styles.summaryRow}>
      <View style={[styles.swatch, { backgroundColor: tint }]} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={type.bodyStrong}>{name}</Text>
        <Text style={type.caption}>{t('Minimo il {0}', label(projection.minDate))}</Text>
      </View>
      <Amount value={projection.min} signed tone="auto" />
    </View>
  );

  const controls = (
    <View key="scenario-controls" style={styles.stack}>
      <Card>
        <CardHeader icon="chartUp" title={t('Saldo minimo previsto')} />
        <Amount value={projectionA.min} size={36} signed tone="auto" />
        <Text style={type.caption}>{label(projectionA.minDate)}</Text>
        <Segmented value={horizon} onChange={value => { setHorizon(value); setAnswer(undefined); }}
          options={(Object.keys(horizonLabels) as Horizon[]).map(value => ({ value, label: t(horizonLabels[value]) }))} />
        <ListRow title={t('Saldo di partenza')} right={<Amount value={projectionA.opening} signed />} />
        <ListRow title={t('Saldo il {0}', label(through))} right={<Amount value={projectionA.days.at(-1)?.closing ?? projectionA.opening} signed tone="auto" />} />
      </Card>

      <Card>
        <CardHeader icon="flow" title={t('Scenari')} right={<IconButton icon="plus" label={t('Nuovo scenario')} onPress={() => edit()} />} />
        {scenarios.length === 0 ? (
          <Text style={type.caption}>{t('Prova un “e se…”: un’auto nuova, un abbonamento in meno, una spesa grande. Il registro non cambia.')}</Text>
        ) : (
          <View style={styles.chips}>
            {scenarios.map(item => <Chip key={item.id} label={item.name} selected={first === item.id}
              onPress={() => { setFirst(first === item.id ? '' : item.id); setAnswer(undefined); }} />)}
          </View>
        )}
        {scenarioA && <Button label={t('Modifica «{0}»', scenarioA.name)} icon="edit" variant="secondary" compact fit onPress={() => edit(scenarioA)} />}
        <SelectField label={t('Scenario')} value={first} options={options} onChange={value => { setFirst(value); setAnswer(undefined); }} />
        <SelectField label={t('Confronta con')} value={second === '' ? 'none' : second}
          options={[{ value: 'none', label: t('Nessun confronto') }, ...options.map(option => (option.value === '' ? { ...option, value: 'base' } : option))]}
          onChange={value => setSecond(value === 'none' ? '' : value === 'base' ? 'base' : value)} />
        {!scenarios.length && <Button label={t('Nuovo scenario')} icon="plus" variant="secondary" compact fit onPress={() => edit()} />}
      </Card>

      <Card>
        <CardHeader icon="help" title={t('Posso permettermelo?')} />
        <Field label={t('Importo')} value={question.amount} keyboardType="decimal-pad"
          onChangeText={amount => { setQuestion(current => ({ ...current, amount })); setAnswer(undefined); }} />
        <Text style={type.label}>{t('Il giorno')}</Text>
        <DatePicker label={t('Il giorno')} value={question.date} min={today} max={through}
          onChange={date => { setQuestion(current => ({ ...current, date })); setAnswer(undefined); }} />
        <Button label={t('Verifica')} icon="check" variant="light" disabled={!question.amount.trim()} onPress={ask} />
        {answer === 'invalid' && <Text accessibilityRole="alert" style={[type.caption, { color: color.negative }]}>{t('Scrivi un importo positivo e un giorno entro la previsione.')}</Text>}
        {answer && answer !== 'invalid' && (
          <Inset>
            <Text accessibilityRole="alert" style={[type.bodyStrong, { color: answer.yes ? color.positive : color.negative }]}>
              {answer.yes ? t('Sì, il saldo resta sopra zero.') : t('No, il saldo va sotto zero.')}
            </Text>
            <Text style={type.caption}>{t('Saldo minimo dopo la spesa: {0}, il {1}', formatAmount(answer.min, language), label(answer.minDate))}</Text>
          </Inset>
        )}
      </Card>
    </View>
  );

  const shown = projectionB ?? projectionA;
  const results = (
    <View key="scenario-results" style={styles.stack}>
      <ForecastBalanceChart from={today} through={through} opening={projectionA.opening} base={projectionA} scenario={projectionB}
        labels={{ base: nameA, scenario: nameB }}
        accessibilityLabel={horizon === '30d' ? t('Grafico del saldo previsto su 30 giorni') : t('Grafico del saldo previsto fino al {0}', label(through))} />
      {projectionB && (
        <Card>
          <CardHeader icon="chart" title={t('Confronto')} />
          {summaryRow(nameA, projectionA, color.blue)}
          {summaryRow(nameB, projectionB, color.orange)}
        </Card>
      )}
      <Card>
        <CardHeader icon="list" title={projectionB ? t('Movimenti in {0}', nameB) : scenarioA ? t('Movimenti in {0}', nameA) : t('Cosa cambia il saldo')} />
        {shown.days.length === 0 && <Text style={type.caption}>{t('Nessun movimento nel periodo.')}</Text>}
        {shown.days.map(day => (
          <Inset key={day.date}>
            <ListRow title={label(day.date)} right={<Amount value={day.closing} signed />} />
            {day.changes.map(change => (
              <ListRow key={change.id} title={change.label}
                subtitle={change.id.startsWith('scenario:') ? t('Ipotesi') : change.estimated ? t('Stima') : change.registered ? t('Nel registro') : t('Programmata')}
                right={<Amount value={{ minorUnits: change.delta, currency: account.currency }} signed tone="auto" />} />
            ))}
          </Inset>
        ))}
      </Card>
    </View>
  );

  return (
    <>
      <Columns ratios={[1, 1.6]}>{[controls, results]}</Columns>
      <Sheet visible={!!draft} onClose={() => setDraft(undefined)} title={draft?.isNew ? t('Nuovo scenario') : t('Modifica scenario')} tall>
        {draft && (
          <View style={styles.stack}>
            <Field label={t('Nome dello scenario')} value={draft.name} placeholder={t('Auto nuova')} maxLength={80} onChangeText={name => setDraft({ ...draft, name })} />
            {draft.items.map((item, index) => (
              <Inset key={item.id}>
                <View style={styles.item}>
                <View style={styles.itemHeader}>
                  <Text style={type.label}>{t('Voce {0}', String(index + 1))}</Text>
                  <IconButton icon="trash" label={t('Togli la voce {0}', String(index + 1))}
                    onPress={() => setDraft({ ...draft, items: draft.items.filter(other => other.id !== item.id) })} />
                </View>
                <Segmented value={item.kind} onChange={kind => updateItem(item.id, { kind })}
                  options={[{ value: 'expense', label: t('Uscita') }, { value: 'income', label: t('Entrata') }]} />
                <Field label={t('Descrizione')} value={item.name} maxLength={80} onChangeText={name => updateItem(item.id, { name })} />
                <Field label={t('Importo in {0}', account.currency)} value={item.amount} keyboardType="decimal-pad"
                  onChangeText={amount => updateItem(item.id, { amount })} />
                <Text style={type.label}>{t('Dal giorno')}</Text>
                {/* An item saved earlier may start in the past: no lower bound, so its day stays as it is. */}
                <DatePicker label={t('Dal giorno')} value={item.date} onChange={date => updateItem(item.id, { date: date as AccountingDate })} />
                <Segmented value={item.repeat} onChange={repeat => updateItem(item.id, { repeat })}
                  options={[{ value: 'once', label: t('Una volta') }, { value: 'monthly', label: t('Ogni mese') }]} />
                </View>
              </Inset>
            ))}
            {draft.items.length < 50 && <Button label={t('Aggiungi voce')} icon="plus" variant="secondary" compact fit onPress={() => setDraft({ ...draft,
              items: [...draft.items, { id: randomUUID(), kind: 'expense', name: '', amount: '', date: today, repeat: 'once' }] })} />}
            {subscriptions.length > 0 && (
              <View style={{ gap: space.sm }}>
                <Text style={type.label}>{t('Abbonamenti da togliere')}</Text>
                <View style={styles.chips}>
                  {subscriptions.map(rule => {
                    const off = draft.removed.includes(rule.id);
                    return <Chip key={rule.id} label={rule.name} selected={off} onPress={() => setDraft({ ...draft,
                      removed: off ? draft.removed.filter(id => id !== rule.id) : [...draft.removed, rule.id] })} />;
                  })}
                </View>
              </View>
            )}
            {!!draftError && <Text accessibilityRole="alert" style={[type.caption, { color: color.negative }]}>{draftError}</Text>}
            <Button label={t('Salva scenario')} icon="check" variant="light" disabled={busy} onPress={save} />
            {!draft.isNew && <Button label={t('Elimina scenario')} icon="trash" variant="secondary" disabled={busy} onPress={() => setDeleting(true)} />}
          </View>
        )}
      </Sheet>
      <ConfirmDialog visible={deleting} busy={busy} onClose={() => setDeleting(false)} onConfirm={remove}
        title={t('Eliminare questo scenario?')} body={t('Il registro e le scadenze non cambiano.')} confirmLabel={t('Elimina')} />
    </>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space.lg },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  summaryRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.xs },
  swatch: { width: 14, height: 4, borderRadius: 2 },
  item: { gap: space.md },
  itemHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
