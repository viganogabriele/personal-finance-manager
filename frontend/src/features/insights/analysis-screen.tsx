import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { currencyDecimals, parseMoney } from '@/domain/ledger/money';
import type { CurrencyCode, Money } from '@/domain/ledger/money';
import type { LedgerArchive } from '@/features/local-ledger/archive';
import { budgetStatus, cashFlow } from '@/domain/ledger/planning';
import type { Budget } from '@/domain/ledger/planning';
import { personalCashFlowMovements } from '@/domain/ledger/reimbursements';
import { categoryLook } from '@/features/categories/appearance';
import { today } from '@/features/local-ledger/presentation';
import { type LedgerSnapshot, useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { useLanguage } from '@/i18n/use-language';
import { Bars, Donut } from '@/ui/charts';
import {
  Amount, Button, Card, CardHeader, Chip, Columns, EmptyState, Field, IconBadge, IconButton, ListRow, PageHeader, ProgressBar, Screen,
  Segmented, useLayout,
} from '@/ui/components';
import { formatCompact, monthLabel, normalizeAmountInput, shiftMonth } from '@/ui/format';
import { color, font, type } from '@/ui/theme';

import { flowTotals, monthlyHistory, monthPeriod, primaryCurrency, totalsByCategory } from './summary';
import type { Flow } from './summary';

export default function AnalysisScreen() {
  const { t } = useLanguage();
  const { state } = useLocalSnapshot();
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [revision, setRevision] = useState(0);

  useFocusEffect(useCallback(() => {
    let active = true;
    if (state.status === 'ready') {
      void state.archive.planning().then(planning => { if (active) setBudgets(planning.budgets); }).catch(() => undefined);
    }
    return () => { active = false; };
    // `revision` is a reload trigger after a budget change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, revision]));

  if (state.status !== 'ready') {
    return (
      <Screen>
        <PageHeader title={t('Analisi')} />
        <Card><EmptyState icon="chart" title={t(state.status === 'loading' ? 'Apertura archivio…' : 'Impossibile aprire l’archivio locale.')} /></Card>
      </Screen>
    );
  }
  return <Analysis snapshot={state.snapshot} budgets={budgets} archive={state.archive} onBudgetsChanged={() => { void state.archive.planning().then(planning => setBudgets(planning.budgets)).catch(() => setRevision(value => value + 1)); }} />;
}

function Analysis({ snapshot, budgets, archive, onBudgetsChanged }: {
  snapshot: LedgerSnapshot;
  budgets: Budget[];
  archive: LedgerArchive;
  onBudgetsChanged: () => void;
}) {
  const { t, language } = useLanguage();
  const { desktop } = useLayout();
  const router = useRouter();
  const [month, setMonth] = useState(() => today().slice(0, 7));
  const [flow, setFlow] = useState<Flow>('expense');
  const [basis, setBasis] = useState<'gross' | 'personal'>('gross');
  const [selected, setSelected] = useState<string>();
  const [budgetForm, setBudgetForm] = useState(false);
  const [budgetBusy, setBudgetBusy] = useState(false);
  const [budgetError, setBudgetError] = useState('');
  const budgetOperation = useRef(false);

  async function changeBudgets(work: () => Promise<unknown>) {
    if (budgetOperation.current) return;
    budgetOperation.current = true;
    setBudgetBusy(true);
    setBudgetError('');
    try {
      await work();
      onBudgetsChanged();
    } catch {
      setBudgetError(t('Impossibile aggiornare i budget. Riprova.'));
    } finally {
      budgetOperation.current = false;
      setBudgetBusy(false);
    }
  }
  const currencies = useMemo(() => {
    const set = new Set(snapshot.accounts.filter(account => !account.archived).map(account => account.currency));
    return [...set].sort();
  }, [snapshot.accounts]);
  const [currencyChoice, setCurrency] = useState<CurrencyCode>();
  const currency = currencyChoice ?? primaryCurrency(snapshot.accounts);
  const movements = useMemo(() => snapshot.entries.map(entry => entry.movement), [snapshot.entries]);
  const personalMovements = useMemo(() => personalCashFlowMovements(movements, snapshot.reimbursements),
    [movements, snapshot.reimbursements]);
  const reportMovements = basis === 'personal' ? personalMovements : movements;
  const incomeLabel = t(basis === 'personal' ? 'Entrate al netto dei rimborsi' : 'Entrate');
  const period = monthPeriod(month);
  const totals = flowTotals(reportMovements, period, currency);
  const rows = totalsByCategory(reportMovements, period, currency, flow);
  const names = new Map(snapshot.categories.map(category => [category.id, category.name]));
  const byId = new Map(snapshot.categories.map(category => [category.id, category]));
  const looks = rows.map(row => categoryLook(row.categoryId ? byId.get(row.categoryId) : undefined, flow));
  const total = flow === 'expense' ? totals.expense : totals.income;
  const selectedRow = rows.find(row => (row.categoryId ?? 'none') === selected);
  const history = monthlyHistory(reportMovements, month, 6, currency);
  const days = Number(period.to.slice(8));
  const elapsed = month === today().slice(0, 7) ? Number(today().slice(8)) : days;

  function categoryMovements(category: string | null) {
    return { pathname: '/movements', params: { kind: flow, period: month, currency, category: category ?? 'none', basis } } as const;
  }

  const header = (
    <PageHeader title={t('Analisi')} subtitle={monthLabel(month, language)} actions={(
      <>
        <IconButton icon="back" label={t('Mese precedente')} onPress={() => { setMonth(shiftMonth(month, -1)); setSelected(undefined); }} />
        <IconButton icon="forward" label={t('Mese successivo')} onPress={() => { setMonth(shiftMonth(month, 1)); setSelected(undefined); }} />
      </>
    )} />
  );

  const summary = (
    <View style={styles.tiles}>
      <Tile label={incomeLabel} full={totals.income.minorUnits > 999999999n} value={<Amount value={totals.income} size={20} />} />
      <Tile label={t('Uscite')} full={totals.expense.minorUnits > 999999999n} value={<Amount value={totals.expense} size={20} />} />
      <Tile label={t('Risparmio')} full={totals.net.minorUnits > 999999999n || totals.net.minorUnits < -999999999n} value={<Amount value={totals.net} size={20} tone="auto" signed />} />
      <Tile label={t('Media al giorno')} value={<Amount value={{ currency, minorUnits: (totals.expense.minorUnits + BigInt(Math.floor(elapsed / 2))) / BigInt(Math.max(1, elapsed)) }} size={20} />} />
    </View>
  );

  const donut = (
    <Card>
      <CardHeader icon="chart" title={t('Per categoria')} />
      <Segmented value={flow} onChange={value => { setFlow(value); setSelected(undefined); }}
        options={[{ value: 'expense', label: t('Spese') }, { value: 'income', label: t('Entrate') }]} />
      {currencies.length > 1 && (
        <View style={styles.chips}>
          {currencies.map(code => <Chip key={code} label={code} selected={code === currency} onPress={() => setCurrency(code)} />)}
        </View>
      )}
      {rows.length === 0 ? (
        <EmptyState icon="chart" title={t(flow === 'expense' ? 'Nessuna spesa in questo mese' : 'Nessuna entrata in questo mese')} />
      ) : (
        <>
          <View style={styles.donutWrap}>
            <Donut size={desktop ? 240 : 220} label={t('Ripartizione per categoria')} selected={selected}
              onSelect={key => { setSelected(key); router.push(categoryMovements(key)); }}
              slices={rows.map((row, index) => ({ key: row.categoryId ?? 'none', value: Number(row.amount.minorUnits), color: looks[index].color }))}>
              <Text style={type.label}>{selectedRow ? (selectedRow.categoryId ? names.get(selectedRow.categoryId) : t('Senza categoria')) : t('Totale')}</Text>
              <Amount value={selectedRow?.amount ?? total} size={24} />
              {selectedRow && <Text style={type.caption}>{Math.round(selectedRow.share * 100)}%</Text>}
            </Donut>
          </View>
          <View style={styles.list}>
            {rows.map((row, index) => {
              const key = row.categoryId ?? 'none';
              return (
                <View key={key} style={{ gap: 6 }}>
                  <ListRow icon={looks[index].icon} tint={looks[index].color} selected={selected === key}
                    title={row.categoryId ? names.get(row.categoryId) ?? '?' : t('Senza categoria')}
                    subtitle={`${Math.round(row.share * 100)}% · ${row.count} ${t(row.count === 1 ? 'movimento' : 'movimenti')}`}
                    href={categoryMovements(row.categoryId)}
                    right={<Amount value={row.amount} />} />
                </View>
              );
            })}
          </View>
        </>
      )}
    </Card>
  );

  const monthBudgets = budgets.filter(budget => budget.month === month);
  const previousBudgets = budgets.filter(budget => budget.month === shiftMonth(month, -1));
  const personal = cashFlow(personalMovements, month);
  const budgetCard = (
    <Card>
      <CardHeader icon="target" title={t('Budget del mese')} action={budgetForm ? undefined : t('Aggiungi')}
        onAction={() => setBudgetForm(true)} />
      {monthBudgets.length > 0 && <Text style={type.caption}>{t('Il limite si applica alla quota personale.')}</Text>}
      {budgetForm && (
        <BudgetForm snapshot={snapshot} currency={currency} onCancel={() => setBudgetForm(false)} onSave={async (limit, category) => {
          await archive.saveBudget(month, limit, category);
          setBudgetForm(false);
          onBudgetsChanged();
        }} />
      )}
      {monthBudgets.length === 0 && !budgetForm && (
        <EmptyState icon="target" title={t('Nessun budget per questo mese')} body={t('Imposta un limite per categoria e vedi quanto ti resta.')}
          action={(
            <View style={{ gap: 8, alignItems: 'center' }}>
              <Button label={t('Crea budget')} variant="secondary" compact onPress={() => setBudgetForm(true)} />
              {previousBudgets.length > 0 && (
                <Button label={t('Copia i budget di {0}', monthLabel(shiftMonth(month, -1), language, false))} variant="ghost" compact
                  disabled={budgetBusy} onPress={() => void changeBudgets(() => archive.copyBudgets(shiftMonth(month, -1), month))} />
              )}
            </View>
          )} />
      )}
      {!!budgetError && <Text accessibilityRole="alert" style={{ color: color.negative }}>{budgetError}</Text>}
      {monthBudgets.map(budget => {
        const { spent, remaining } = budgetStatus(budget, personal);
        const name = budget.category_id ? names.get(budget.category_id) : undefined;
        const look = categoryLook(budget.category_id ? byId.get(budget.category_id) : undefined);
        const ratio = Number(spent.minorUnits) / budget.limit_minor;
        return (
          <View key={budget.id} style={styles.budget}>
            <View style={styles.budgetLine}>
              <IconBadge icon={budget.category_id ? look.icon : 'target'} tint={budget.category_id ? look.color : color.text} size={32} />
              <View style={{ flex: 1 }}>
                <Text style={type.bodyStrong} numberOfLines={1}>{name ?? t('Tutte le spese')}</Text>
                <Text style={type.caption}>
                  <Amount value={spent} size={12} style={{ color: color.textSecondary, fontFamily: font.regular }} /> / <Amount value={{ currency: budget.currency, minorUnits: budget.limit_minor }} size={12} style={{ color: color.textSecondary, fontFamily: font.regular }} />
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Amount value={remaining} tone={remaining.minorUnits < 0 ? 'negative' : undefined} />
                <Text style={type.caption}>{t(remaining.minorUnits < 0 ? 'oltre il limite' : 'rimasti')}</Text>
              </View>
            </View>
            <ProgressBar value={ratio} />
            <Pressable accessibilityRole="button" accessibilityLabel={t('Rimuovi limite')} hitSlop={6} style={{ alignSelf: 'flex-end' }}
              disabled={budgetBusy} onPress={() => void changeBudgets(() => archive.deleteBudget(budget.id))}>
              <Text style={type.caption}>{t('Rimuovi')}</Text>
            </Pressable>
          </View>
        );
      })}
    </Card>
  );

  const trend = (
    <Card>
      <CardHeader icon="flow" title={t('Ultimi 6 mesi')} />
      <Bars height={150} axis={value => formatCompact(value / 10 ** currencyDecimals[currency], language, currencyDecimals[currency])} onSelect={setMonth}
        points={history.map(item => ({ key: item.month, label: monthLabel(item.month, language, false).slice(0, 3), primary: Number(item.expense), secondary: Number(item.income) }))} />
      <View style={styles.legend}>
        <View style={styles.legendItem}><View style={[styles.dot, { backgroundColor: color.negative }]} /><Text style={type.caption}>{t('Uscite')}</Text></View>
        <View style={styles.legendItem}><View style={[styles.dot, { backgroundColor: color.positive }]} /><Text style={type.caption}>{incomeLabel}</Text></View>
      </View>
    </Card>
  );

  return (
    <Screen>
      {header}
      <Segmented value={basis} onChange={value => { setBasis(value); setSelected(undefined); }}
        options={[{ value: 'gross', label: t('Spesa lorda') }, { value: 'personal', label: t('Quota personale') }]} />
      {summary}
      <Columns ratios={[1.2, 1]}>
        {[<View key="l" style={styles.stack}>{donut}</View>, <View key="r" style={styles.stack}>{budgetCard}{trend}</View>]}
      </Columns>
      <Card>
        <CardHeader icon="target" title={t('Pianificare')} />
        <View style={styles.stack}>
          <ListRow icon="target" tint={color.positive} title={t('Obiettivi e valute')} subtitle={t('Risparmi, cambi e saldi convertiti')} href="/plan" />
          <ListRow icon="calendar" tint={color.blue} title={t('Calendario e previsione')} subtitle={t('Saldo dei prossimi 30 giorni')} href="/forecast" />
        </View>
      </Card>
    </Screen>
  );
}

function BudgetForm({ snapshot, currency, onSave, onCancel }: {
  snapshot: LedgerSnapshot;
  currency: CurrencyCode;
  onSave: (limit: Money, category: string | null) => Promise<void>;
  onCancel: () => void;
}) {
  const { t, language } = useLanguage();
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <View style={styles.form}>
      <Text style={type.label}>{t('Categoria')}</Text>
      <View style={styles.chips}>
        <Chip label={t('Tutte le spese')} icon="target" selected={category === null} onPress={() => setCategory(null)} />
        {snapshot.categories.filter(item => item.type === 'expense').map(item => {
          const look = categoryLook(item);
          return <Chip key={item.id} label={item.name} icon={look.icon} tint={look.color} selected={category === item.id} onPress={() => setCategory(item.id)} />;
        })}
      </View>
      <Field label={t('Limite mensile · {0}', currency)} value={amount} onChangeText={setAmount} inputMode="decimal" placeholder="0" />
      {failed && <Text style={{ color: color.negative }}>{t('Inserisci un limite positivo.')}</Text>}
      <View style={styles.formActions}>
        <Button label={t('Annulla')} variant="ghost" compact onPress={onCancel} />
        <Button label={t('Salva limite')} variant="light" compact disabled={busy || !amount.trim()} onPress={async () => {
          setBusy(true);
          setFailed(false);
          try {
            await onSave(parseMoney(normalizeAmountInput(amount, language, currency), currency), category);
          } catch {
            setFailed(true);
          } finally {
            setBusy(false);
          }
        }} />
      </View>
    </View>
  );
}

function Tile({ label, value, full }: { label: string; value: React.ReactNode; full?: boolean }) {
  return (
    <View style={[styles.tile, full && { flexBasis: '100%' }]}>
      <Text style={type.label}>{label}</Text>
      {value}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 16 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { flexGrow: 1, flexBasis: 150, backgroundColor: color.surface, borderRadius: 18, borderWidth: 1, borderColor: color.border, padding: 14, gap: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  donutWrap: { alignItems: 'center', paddingVertical: 8 },
  list: { gap: 6 },
  budget: { gap: 10, paddingVertical: 4 },
  form: { gap: 10, padding: 12, borderRadius: 16, backgroundColor: color.surfaceInset, borderWidth: 1, borderColor: color.border },
  formActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  budgetLine: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  legend: { flexDirection: 'row', gap: 16 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
