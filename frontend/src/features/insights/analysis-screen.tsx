import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { currencyDecimals, moneyFromMinorUnits, parseMoney } from '@/domain/ledger/money';
import type { CurrencyCode, Money } from '@/domain/ledger/money';
import type { LedgerArchive } from '@/features/local-ledger/archive';
import { budgetsForMonth, budgetStatus, cashFlow } from '@/domain/ledger/planning';
import type { Budget } from '@/domain/ledger/planning';
import { incomeWithoutRefunds, ownShareMovements, refundHistory, refundTotals, refundTotalsByCategory } from '@/domain/ledger/reimbursements';
import { categoryLook } from '@/features/categories/appearance';
import { today } from '@/features/local-ledger/presentation';
import { type LedgerSnapshot, useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { useLanguage } from '@/i18n/use-language';
import { Bars, Donut } from '@/ui/charts';
import { Icon } from '@/ui/icon';
import {
  Amount, Button, Card, CardHeader, Chip, Columns, EmptyState, Field, IconBadge, IconButton, ListRow, PageHeader, ProgressBar, Screen,
  Segmented, useLayout,
} from '@/ui/components';
import { formatAmount, formatCompact, monthLabel, normalizeAmountInput, shiftMonth } from '@/ui/format';
import { color, font, type } from '@/ui/theme';

import { flowTotals, monthPeriod, primaryCurrency, totalsByCategory } from './summary';
import type { CategoryTotal, Flow } from './summary';

type CategoryRow = CategoryTotal & { paid?: bigint; returned?: bigint; pending?: bigint };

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
  const [basis, setBasis] = useState<'gross' | 'personal'>('personal');
  const [selected, setSelected] = useState<string>();
  const [view, setView] = useState<'summary' | 'budget'>('summary');
  const [budgetForm, setBudgetForm] = useState<boolean | { category: string | null; amount: string }>(false);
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
    const set = new Set(snapshot.accounts.map(account => account.currency));
    return [...set].sort();
  }, [snapshot.accounts]);
  const [currencyChoice, setCurrency] = useState<CurrencyCode>();
  const primary = primaryCurrency(snapshot.accounts);
  const currency = currencyChoice && currencies.includes(currencyChoice) ? currencyChoice
    : currencies.includes(primary) ? primary : currencies[0] ?? 'EUR';
  const movements = useMemo(() => snapshot.entries.map(entry => entry.movement), [snapshot.entries]);
  const personalMovements = useMemo(() => ownShareMovements(movements, snapshot.reimbursements),
    [movements, snapshot.reimbursements]);
  const period = monthPeriod(month);
  const refunds = refundTotals(movements, snapshot.reimbursements, period, currency);
  const income = flowTotals(incomeWithoutRefunds(movements, snapshot.reimbursements), period, currency).income;
  const names = new Map(snapshot.categories.map(category => [category.id, category.name]));
  const byId = new Map(snapshot.categories.map(category => [category.id, category]));
  const own = basis === 'personal';
  const rows: CategoryRow[] = useMemo(() => {
    if (flow === 'income') return totalsByCategory(incomeWithoutRefunds(movements, snapshot.reimbursements), period, currency, 'income');
    const shown = refundTotalsByCategory(movements, snapshot.reimbursements, period, currency)
      .map(row => ({ ...row, value: own ? row.own : row.paid })).filter(row => row.value > 0n)
      .sort((a, b) => (a.value === b.value ? 0 : a.value > b.value ? -1 : 1));
    const sum = shown.reduce((total, row) => total + row.value, 0n);
    return shown.map(row => ({ categoryId: row.categoryId, amount: { currency, minorUnits: row.value }, count: row.count,
      share: sum ? Number(row.value) / Number(sum) : 0, paid: row.paid, returned: row.returned, pending: row.pending }));
  // `period` is derived from `month`.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flow, own, movements, snapshot.reimbursements, month, currency]);
  const looks = rows.map(row => categoryLook(row.categoryId ? byId.get(row.categoryId) : undefined, flow));
  const total = flow === 'expense' ? { currency, minorUnits: own ? refunds.own : refunds.paid } : income;
  const selectedRow = rows.find(row => (row.categoryId ?? 'none') === selected);
  const history = refundHistory(movements, snapshot.reimbursements, month, 6, currency);
  const money = (units: bigint) => ({ currency, minorUnits: units });
  const days = Number(period.to.slice(8));
  const elapsed = month === today().slice(0, 7) ? Number(today().slice(8)) : days;

  function categoryMovements(category: string | null) {
    return { pathname: '/movements', params: { kind: flow, period: month, currency, category: category ?? 'none', basis: flow === 'income' ? 'personal' : basis } } as const;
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
    <View style={styles.stack}>
      <Card>
        <View style={styles.pair}>
          <View style={styles.pairItem}>
            <Text style={type.label}>{t('Hai pagato')}</Text>
            <Amount value={money(refunds.paid)} size={desktop ? 32 : 28} />
          </View>
          <View style={styles.pairItem}>
            <Text style={type.label}>{t('Di tasca tua')}</Text>
            <Amount value={money(refunds.own)} size={desktop ? 32 : 28} />
          </View>
        </View>
        <View accessibilityRole="image" accessibilityLabel={t('Hai pagato')} style={styles.split}>
          {([[refunds.own, color.text], [refunds.returned, color.positive], [refunds.pending, color.warning]] as const)
            .filter(([units]) => units > 0n).map(([units, tint]) => <View key={tint} style={{ flexGrow: Number(units), flexBasis: 0, backgroundColor: tint }} />)}
        </View>
        <View style={styles.legend}>
          <LegendAmount tint={color.text} label={t('Tua')} value={money(refunds.own)} />
          <LegendAmount tint={color.positive} label={t('Restituiti')} value={money(refunds.returned)} />
          <LegendAmount tint={color.warning} label={t('In attesa')} value={money(refunds.pending)} />
        </View>
      </Card>
      <View style={styles.tiles}>
        <Tile label={t('Entrate')} full={income.minorUnits > 999999999n} value={<Amount value={income} size={20} />} />
        <Tile label={t('Risparmio')} value={<Amount value={money(income.minorUnits - refunds.own)} size={20} tone="auto" signed />} />
        <Tile label={t('Media al giorno')} value={<Amount value={money((refunds.own + BigInt(Math.floor(elapsed / 2))) / BigInt(Math.max(1, elapsed)))} size={20} />} />
      </View>
    </View>
  );

  const donut = (
    <Card>
      <CardHeader icon="chart" title={t(flow === 'expense' ? 'Spese per categoria' : 'Entrate per categoria')} />
      <Segmented value={flow} onChange={value => { setFlow(value); setSelected(undefined); }}
        options={[{ value: 'expense', label: t('Spese') }, { value: 'income', label: t('Entrate') }]} />
      {flow === 'expense' && (
        <Segmented value={basis} onChange={value => { setBasis(value); setSelected(undefined); }}
          options={[{ value: 'personal', label: t('Di tasca tua') }, { value: 'gross', label: t('Tutto') }]} />
      )}
      {currencies.length > 1 && (
        <View style={styles.chips}>
          {currencies.map(code => <Chip key={code} label={code} selected={code === currency} onPress={() => setCurrency(code)} />)}
        </View>
      )}
      {rows.length === 0 ? (
        <EmptyState icon="chart" title={t(flow === 'expense' ? 'Nessuna spesa in questo mese' : 'Nessuna entrata in questo mese')}
          body={movements.length > 0 ? t('Prova un altro mese.') : t('Registra una spesa con il pulsante + e qui vedi dove vanno i soldi.')}
          action={movements.length > 0 ? <Button label={t('Mese precedente')} variant="secondary" compact onPress={() => { setMonth(shiftMonth(month, -1)); setSelected(undefined); }} /> : undefined} />
      ) : (
        <>
          <View style={styles.donutWrap}>
            <Donut size={desktop ? 240 : 220} label={t('Ripartizione per categoria')} selected={selected}
              onSelect={key => { setSelected(key); router.push(categoryMovements(key)); }}
              slices={rows.map((row, index) => ({ key: row.categoryId ?? 'none', value: Number(row.amount.minorUnits), color: looks[index].color }))}>
              <Text style={type.label}>{selectedRow ? (selectedRow.categoryId ? names.get(selectedRow.categoryId) : t('Senza categoria')) : t(flow === 'income' ? 'Entrate' : own ? 'Di tasca tua' : 'Hai pagato')}</Text>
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
                    subtitle={refundNote(row) ?? `${Math.round(row.share * 100)}% · ${row.count} ${t(row.count === 1 ? 'movimento' : 'movimenti')}`}
                    href={categoryMovements(row.categoryId)}
                    right={<Amount value={row.amount} />} />
                  <ProgressBar value={Number(row.amount.minorUnits) / Math.max(1, Number(rows[0].amount.minorUnits))} tint={looks[index].color} />
                </View>
              );
            })}
          </View>
        </>
      )}
    </Card>
  );

  function refundNote(row: CategoryRow) {
    if (!own || row.paid === undefined || row.paid === row.amount.minorUnits) return undefined;
    const parts = [t('hai pagato {0}', formatAmount(moneyFromMinorUnits(Number(row.paid), currency), language))];
    if (row.returned) parts.push(t('{0} restituiti', formatAmount(moneyFromMinorUnits(Number(row.returned), currency), language)));
    if (row.pending) parts.push(t('{0} in attesa', formatAmount(moneyFromMinorUnits(Number(row.pending), currency), language)));
    return parts.join(' · ');
  }

  const monthBudgets = budgetsForMonth(budgets, month).filter(budget => budget.currency === currency)
    .sort((a, b) => (a.category_id === null ? -1 : b.category_id === null ? 1 : (names.get(a.category_id ?? '') ?? '').localeCompare(names.get(b.category_id ?? '') ?? '')));
  const personal = cashFlow(personalMovements, month);
  const statuses = monthBudgets.map(budget => ({ budget, ...budgetStatus(budget, personal) }));
  // The overall limit, if any, is the headline; otherwise the category limits add up.
  const overall = statuses.find(item => item.budget.category_id === null);
  const counted = overall ? [overall] : statuses;
  const limitTotal = counted.reduce((sum, item) => sum + BigInt(item.budget.limit_minor), 0n);
  const spentTotal = counted.reduce((sum, item) => sum + item.spent.minorUnits, 0n);
  const fmt = (units: bigint) => formatAmount(moneyFromMinorUnits(Number(units), currency), language);
  const daysLeft = month === today().slice(0, 7) ? days - elapsed : undefined;
  const editing = budgetForm === true ? { category: null as string | null, amount: '' } : budgetForm || undefined;

  const budgetHero = monthBudgets.length === 0 ? null : (
    <Card>
      <Text style={type.label}>{t(month === today().slice(0, 7) ? 'Ti restano questo mese' : 'Ti restano in questo mese')}</Text>
      <Amount value={money(limitTotal - spentTotal)} size={desktop ? 44 : 40} tone={limitTotal < spentTotal ? 'negative' : undefined} />
      <ProgressBar value={Number(spentTotal) / Math.max(1, Number(limitTotal))} />
      <Text style={type.caption}>
        {[t('Su {0}', fmt(limitTotal)), t('basato su “di tasca tua”'),
          daysLeft === undefined ? undefined : t(daysLeft === 1 ? '1 giorno alla fine del mese' : '{0} giorni alla fine del mese', daysLeft)]
          .filter(Boolean).join(' · ')}
      </Text>
    </Card>
  );

  const budgetList = (
    <Card>
      {!!budgetError && <Text accessibilityRole="alert" style={{ color: color.negative }}>{budgetError}</Text>}
      {editing && (
        <BudgetForm key={editing.category ?? 'all'} snapshot={snapshot} currency={currency} month={month} initial={editing}
          busy={budgetBusy} onCancel={() => setBudgetForm(false)}
          onRemove={editing.amount ? () => void changeBudgets(async () => {
            await archive.endBudget(month, currency, editing.category);
            setBudgetForm(false);
          }) : undefined}
          onSave={async (limit, category) => {
            await archive.saveBudget(month, limit, category);
            setBudgetForm(false);
            onBudgetsChanged();
          }} />
      )}
      {monthBudgets.length === 0 && !editing && (
        <EmptyState icon="target" title={t('Nessun budget per questo mese')} body={t('Imposta un limite per categoria e vedi quanto ti resta. Vale anche per i mesi dopo.')}
          action={<Button label={t('Crea budget')} variant="secondary" compact onPress={() => setBudgetForm(true)} />} />
      )}
      {statuses.map(({ budget, spent, remaining }) => {
        const name = budget.category_id ? names.get(budget.category_id) : undefined;
        const look = categoryLook(budget.category_id ? byId.get(budget.category_id) : undefined);
        const over = remaining.minorUnits < 0n;
        const limit = BigInt(budget.limit_minor);
        return (
          <Pressable key={budget.id} accessibilityRole="button" accessibilityLabel={t('Modifica budget {0}', name ?? t('Tutte le spese'))}
            style={styles.budget} onPress={() => setBudgetForm({ category: budget.category_id, amount: String(budget.limit_minor / 10 ** currencyDecimals[budget.currency]) })}>
            <View style={styles.budgetLine}>
              <IconBadge icon={budget.category_id ? look.icon : 'target'} tint={budget.category_id ? look.color : color.text} size={44} />
              <View style={{ flex: 1, gap: 6 }}>
                <View style={styles.budgetLine}>
                  <Text style={[type.bodyStrong, { flex: 1 }]} numberOfLines={1}>{name ?? t('Tutte le spese')}</Text>
                  <Text style={[type.bodyStrong, { color: over ? color.negative : color.text }]}>
                    {over ? t('+{0} oltre', fmt(-remaining.minorUnits)) : t('{0} rimasti', fmt(remaining.minorUnits))}
                  </Text>
                </View>
                <ProgressBar value={Number(spent.minorUnits) / budget.limit_minor} />
                <Text style={type.caption}>{t('{0} di {1} · ogni mese', fmt(spent.minorUnits), fmt(limit))}</Text>
              </View>
            </View>
          </Pressable>
        );
      })}
      {!editing && monthBudgets.length > 0 && (
        <Pressable accessibilityRole="button" accessibilityLabel={t('Nuovo budget')} style={styles.newBudget} onPress={() => setBudgetForm(true)}>
          <View style={styles.newBudgetIcon}><Icon name="plus" size={18} tint={color.textSecondary} /></View>
          <Text style={[type.body, { color: color.textSecondary }]}>{t('Nuovo budget')}</Text>
        </Pressable>
      )}
    </Card>
  );

  const trend = (
    <Card>
      <CardHeader icon="flow" title={t('Ultimi 6 mesi')} />
      <Bars height={150} axis={value => formatCompact(value / 10 ** currencyDecimals[currency], language, currencyDecimals[currency])} onSelect={setMonth}
        primaryColor={color.textMuted} secondaryColor={color.text}
        points={history.map(item => ({ key: item.month, label: monthLabel(item.month, language, false).slice(0, 3), primary: Number(item.paid), secondary: Number(item.own) }))} />
      <View style={styles.legend}>
        <View style={styles.legendItem}><View style={[styles.dot, { backgroundColor: color.textMuted }]} /><Text style={type.caption}>{t('Hai pagato')}</Text></View>
        <View style={styles.legendItem}><View style={[styles.dot, { backgroundColor: color.text }]} /><Text style={type.caption}>{t('Di tasca tua')}</Text></View>
      </View>
    </Card>
  );

  return (
    <Screen>
      {header}
      <View style={{ maxWidth: desktop ? 360 : undefined }}>
        <Segmented value={view} onChange={setView}
          options={[{ value: 'summary', label: t('Riepilogo') }, { value: 'budget', label: t('Budget') }]} />
      </View>
      {view === 'summary' ? (
        <>
          {summary}
          <Columns ratios={[1.2, 1]}>
            {[<View key="l" style={styles.stack}>{donut}</View>, <View key="r" style={styles.stack}>{trend}</View>]}
          </Columns>
          <Card>
            <CardHeader icon="target" title={t('Pianificare')} />
            <View style={styles.stack}>
              <ListRow icon="target" tint={color.positive} title={t('Obiettivi e valute')} subtitle={t('Risparmi, cambi e saldi convertiti')} href="/plan" />
              <ListRow icon="calendar" tint={color.blue} title={t('Calendario e previsione')} subtitle={t('Saldo dei prossimi 30 giorni')} href="/forecast" />
            </View>
          </Card>
        </>
      ) : (
        <Columns ratios={[1.2, 1]}>
          {[<View key="l" style={styles.stack}>{budgetHero}{budgetList}</View>, <View key="r" style={styles.stack}>{trend}</View>]}
        </Columns>
      )}
    </Screen>
  );
}

function BudgetForm({ snapshot, currency, month, initial, busy: parentBusy, onSave, onCancel, onRemove }: {
  snapshot: LedgerSnapshot;
  currency: CurrencyCode;
  month: string;
  initial: { category: string | null; amount: string };
  busy: boolean;
  onSave: (limit: Money, category: string | null) => Promise<void>;
  onCancel: () => void;
  onRemove?: () => void;
}) {
  const { t, language } = useLanguage();
  const [amount, setAmount] = useState(initial.amount);
  const [category, setCategory] = useState<string | null>(initial.category);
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
      <Text style={type.caption}>{t('Vale da {0} in poi, finché non lo cambi.', monthLabel(month, language))}</Text>
      {failed && <Text style={{ color: color.negative }}>{t('Inserisci un limite positivo.')}</Text>}
      <View style={styles.formActions}>
        {onRemove && <Button label={t('Rimuovi')} variant="ghost" compact disabled={parentBusy} onPress={onRemove} />}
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

function LegendAmount({ tint, label, value }: { tint: string; label: string; value: { currency: CurrencyCode; minorUnits: bigint } }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.dot, { backgroundColor: tint }]} />
      <Text style={type.caption}>{label} </Text>
      <Amount value={value} size={12} style={{ color: color.textSecondary, fontFamily: font.regular }} />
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
  newBudget: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
  newBudgetIcon: { width: 44, height: 44, borderRadius: 14, borderWidth: 1, borderStyle: 'dashed', borderColor: color.textMuted, alignItems: 'center', justifyContent: 'center' },
  budgetLine: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, rowGap: 6 },
  pair: { flexDirection: 'row', gap: 16 },
  pairItem: { flex: 1, gap: 4 },
  split: { flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden', gap: 2, backgroundColor: color.surfaceRaised },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
