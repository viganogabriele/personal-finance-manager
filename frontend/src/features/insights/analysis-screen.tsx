import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { CurrencyCode } from '@/domain/ledger/money';
import { budgetStatus, cashFlow } from '@/domain/ledger/planning';
import type { Budget } from '@/domain/ledger/planning';
import { personalCashFlowMovements } from '@/domain/ledger/reimbursements';
import { categoryAppearance } from '@/features/categories/appearance';
import { today } from '@/features/local-ledger/presentation';
import { type LedgerSnapshot, useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { useLanguage } from '@/i18n/use-language';
import { Bars, Donut } from '@/ui/charts';
import {
  Amount, Button, Card, CardHeader, Chip, Columns, EmptyState, IconBadge, IconButton, ListRow, PageHeader, ProgressBar, Screen,
  Segmented, useLayout,
} from '@/ui/components';
import { formatCompact, monthLabel, shiftMonth } from '@/ui/format';
import { color, font, type } from '@/ui/theme';

import { flowTotals, monthlyHistory, monthPeriod, primaryCurrency, totalsByCategory } from './summary';
import type { Flow } from './summary';

export default function AnalysisScreen() {
  const { t } = useLanguage();
  const { state } = useLocalSnapshot();
  const [budgets, setBudgets] = useState<Budget[]>([]);

  useFocusEffect(useCallback(() => {
    let active = true;
    if (state.status === 'ready') {
      void state.archive.planning().then(planning => { if (active) setBudgets(planning.budgets); }).catch(() => undefined);
    }
    return () => { active = false; };
  }, [state]));

  if (state.status !== 'ready') {
    return (
      <Screen>
        <PageHeader title={t('Analisi')} />
        <Card><EmptyState icon="chart" title={t(state.status === 'loading' ? 'Apertura archivio…' : 'Impossibile aprire l’archivio locale.')} /></Card>
      </Screen>
    );
  }
  return <Analysis snapshot={state.snapshot} budgets={budgets} />;
}

function Analysis({ snapshot, budgets }: { snapshot: LedgerSnapshot; budgets: Budget[] }) {
  const { t, language } = useLanguage();
  const { desktop } = useLayout();
  const [month, setMonth] = useState(() => today().slice(0, 7));
  const [flow, setFlow] = useState<Flow>('expense');
  const [selected, setSelected] = useState<string>();
  const currencies = useMemo(() => {
    const set = new Set(snapshot.accounts.filter(account => !account.archived).map(account => account.currency));
    return [...set].sort();
  }, [snapshot.accounts]);
  const [currencyChoice, setCurrency] = useState<CurrencyCode>();
  const currency = currencyChoice ?? primaryCurrency(snapshot.accounts);
  const movements = useMemo(() => snapshot.entries.map(entry => entry.movement), [snapshot.entries]);
  const period = monthPeriod(month);
  const totals = flowTotals(movements, period, currency);
  const rows = totalsByCategory(movements, period, currency, flow);
  const names = new Map(snapshot.categories.map(category => [category.id, category.name]));
  const looks = rows.map(row => categoryAppearance(row.categoryId ? names.get(row.categoryId) : undefined, flow));
  const total = flow === 'expense' ? totals.expense : totals.income;
  const selectedRow = rows.find(row => (row.categoryId ?? 'none') === selected);
  const history = monthlyHistory(movements, month, 6, currency);
  const days = Number(period.to.slice(8));
  const elapsed = month === today().slice(0, 7) ? Number(today().slice(8)) : days;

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
      <Tile label={t('Entrate')} value={<Amount value={totals.income} size={20} />} />
      <Tile label={t('Uscite')} value={<Amount value={totals.expense} size={20} />} />
      <Tile label={t('Risparmio')} value={<Amount value={totals.net} size={20} tone="auto" signed />} />
      <Tile label={t('Media al giorno')} value={<Amount value={{ currency, minorUnits: Math.round(totals.expense.minorUnits / Math.max(1, elapsed)) }} size={20} />} />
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
              onSelect={key => setSelected(selected === key ? undefined : key)}
              slices={rows.map((row, index) => ({ key: row.categoryId ?? 'none', value: row.amount.minorUnits, color: looks[index].color }))}>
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
                    href={{ pathname: '/movements', params: { kind: flow, period: month, currency, category: row.categoryId ?? 'none' } }}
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
  let personal: ReturnType<typeof cashFlow> = [];
  try {
    personal = cashFlow(personalCashFlowMovements(movements, snapshot.reimbursements), month);
  } catch {
    personal = [];
  }
  const budgetCard = (
    <Card>
      <CardHeader icon="target" title={t('Budget del mese')} action={t('Gestisci')} href={{ pathname: '/plan', params: { month } }} />
      {monthBudgets.length === 0 ? (
        <EmptyState icon="target" title={t('Nessun budget per questo mese')} body={t('Imposta un limite per categoria e vedi quanto ti resta.')}
          action={<Button label={t('Crea budget')} variant="secondary" compact href={{ pathname: '/plan', params: { month } }} />} />
      ) : monthBudgets.map(budget => {
        const { spent, remaining } = budgetStatus(budget, personal);
        const name = budget.category_id ? names.get(budget.category_id) : undefined;
        const look = categoryAppearance(name);
        const ratio = spent.minorUnits / budget.limit_minor;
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
          </View>
        );
      })}
    </Card>
  );

  const trend = (
    <Card>
      <CardHeader icon="flow" title={t('Ultimi 6 mesi')} />
      <Bars height={150} axis={value => formatCompact(value / 100, language)} onSelect={setMonth}
        points={history.map(item => ({ key: item.month, label: monthLabel(item.month, language, false).slice(0, 3), primary: item.expense, secondary: item.income }))} />
      <View style={styles.legend}>
        <View style={styles.legendItem}><View style={[styles.dot, { backgroundColor: color.white }]} /><Text style={type.caption}>{t('Uscite')}</Text></View>
        <View style={styles.legendItem}><View style={[styles.dot, { backgroundColor: '#5A5A5A' }]} /><Text style={type.caption}>{t('Entrate')}</Text></View>
      </View>
    </Card>
  );

  return (
    <Screen>
      {header}
      {summary}
      <Columns ratios={[1.2, 1]}>
        {[<View key="l" style={styles.stack}>{donut}</View>, <View key="r" style={styles.stack}>{budgetCard}{trend}</View>]}
      </Columns>
    </Screen>
  );
}

function Tile({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <View style={styles.tile}>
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
  budgetLine: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  legend: { flexDirection: 'row', gap: 16 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
