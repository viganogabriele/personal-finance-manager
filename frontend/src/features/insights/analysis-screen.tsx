import { Link, useFocusEffect, useRouter } from 'expo-router';
import type { Href } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { currencyDecimals, moneyFromMinorUnits, parseMoney } from '@/domain/ledger/money';
import type { CurrencyCode, Money } from '@/domain/ledger/money';
import { budgetsForMonth, budgetStatus, cashFlow } from '@/domain/ledger/planning';
import type { Budget } from '@/domain/ledger/planning';
import { incomeWithoutRefunds, ownShareMovements, refundHistory, refundTotals, refundTotalsByCategory } from '@/domain/ledger/reimbursements';
import { categoryLook } from '@/features/categories/appearance';
import type { LedgerArchive } from '@/features/local-ledger/archive';
import { today } from '@/features/local-ledger/presentation';
import { type LedgerSnapshot, useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { currencyOptions, monthOptions } from '@/features/pickers/options';
import { useLanguage } from '@/i18n/use-language';
import { Bars } from '@/ui/charts';
import {
  Amount, Button, Card, CardHeader, Chip, EmptyState, Field, HeaderIcons, IconBadge, IconButton, PageHeader, ProgressBar, Screen,
  Segmented, Skeleton, useLayout,
} from '@/ui/components';
import { formatAmount, formatCompact, monthLabel, normalizeAmountInput, shiftMonth, shortDate } from '@/ui/format';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icon';
import { GradientKpiCard, KpiAmount, kpiDeltaTextStyle } from '@/ui/kpi-card';
import type { KpiTiles } from '@/ui/kpi-card';
import { FilterChip, Picker, usePickerAnchor } from '@/ui/picker';
import { color, font, kpiInk, radius, space, type, withAlpha } from '@/ui/theme';
import { CumulativeChart, NotchBar } from '@/ui/trend-charts';

import { analysisNotes, change, cumulative, monthCurve, monthDays } from './notes';
import type { Note } from './notes';
import { dailyFlow, flowTotals, monthPeriod, primaryCurrency, totalsByCategory } from './summary';
import type { Flow } from './summary';

export default function AnalysisScreen() {
  const { t } = useLanguage();
  const { state, retry } = useLocalSnapshot();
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
        {state.status === 'loading' ? (
          <View style={styles.stack}>
            <Skeleton height={176} round={30} />
            <Skeleton height={260} round={radius.card} />
          </View>
        ) : (
          <Card>
            <EmptyState icon="close" title={t('Impossibile aprire l’archivio locale.')}
              action={<Button label={t('Riprova')} variant="secondary" onPress={retry} />} />
          </Card>
        )}
      </Screen>
    );
  }
  return (
    <Screen>
      <Analysis snapshot={state.snapshot} budgets={budgets} archive={state.archive}
        onBudgetsChanged={() => { void state.archive.planning().then(planning => setBudgets(planning.budgets)).catch(() => setRevision(value => value + 1)); }} />
    </Screen>
  );
}

/** "+12 %" / "−4 %": whole percentages with an explicit sign (no Intl, see AGENTS.md → Hermes). */
function percent(ratio: number) {
  const value = Math.round(Math.abs(ratio) * 100);
  return `${value === 0 ? '' : ratio > 0 ? '+' : '−'}${value} %`;
}

/** Values between 0 and 1 for the KPI squares: one per column, scaled to the largest (or between the lowest and the highest). */
function scaled(values: readonly number[], range = false): number[] {
  const low = range ? Math.min(...values) : 0;
  const high = Math.max(...values);
  return values.map(value => high - low > 0 ? (value - low) / (high - low) : 0);
}

/** Fourteen samples spread over a list (or the list itself when it is shorter). */
function sample(values: readonly number[], count = 14) {
  if (values.length <= count) return [...values];
  return Array.from({ length: count }, (_, index) => values[Math.round((index * (values.length - 1)) / (count - 1))]);
}

function Analysis({ snapshot, budgets, archive, onBudgetsChanged }: {
  snapshot: LedgerSnapshot;
  budgets: Budget[];
  archive: LedgerArchive;
  onBudgetsChanged: () => void;
}) {
  const { t, language } = useLanguage();
  const { desktop, width } = useLayout();
  const router = useRouter();
  const todayText = today();
  const thisMonth = todayText.slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [flow, setFlow] = useState<Flow>('expense');
  const [view, setView] = useState<'summary' | 'budget'>('summary');
  const [budgetForm, setBudgetForm] = useState<boolean | { category: string | null; amount: string }>(false);
  const [budgetBusy, setBudgetBusy] = useState(false);
  const [budgetError, setBudgetError] = useState('');
  const budgetOperation = useRef(false);
  const { ref: periodRef, anchor: periodAnchor, open: openPeriod, close: closePeriod, visible: periodOpen } = usePickerAnchor();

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

  const currencies = [...new Set(snapshot.accounts.map(account => account.currency))].sort();
  const [currencyChoice, setCurrency] = useState<CurrencyCode>();
  const primary = primaryCurrency(snapshot.accounts);
  const mainCurrency = currencies.includes(primary) ? primary : currencies[0] ?? 'EUR';
  const currency = currencyChoice && currencies.includes(currencyChoice) ? currencyChoice : mainCurrency;
  const movements = snapshot.entries.map(entry => entry.movement);
  const personal = ownShareMovements(movements, snapshot.reimbursements);
  const income = incomeWithoutRefunds(movements, snapshot.reimbursements);
  const firstMonth = movements.reduce((first, movement) => movement.date.slice(0, 7) < first ? movement.date.slice(0, 7) : first,
    shiftMonth(thisMonth, -11));

  const names = new Map(snapshot.categories.map(category => [category.id, category.name]));
  const byId = new Map(snapshot.categories.map(category => [category.id, category]));
  const categoryName = (id: string | null) => id ? names.get(id) ?? '?' : t('Senza categoria');
  const look = (id: string | null, kind: Flow = 'expense') => categoryLook(id ? byId.get(id) : undefined, kind);
  const money = (units: bigint) => ({ currency, minorUnits: units });
  const fmt = (units: bigint) => formatAmount(moneyFromMinorUnits(Number(units), currency), language);
  const lower = (text: string) => language === 'it' ? text.toLowerCase() : text;

  const previousMonth = shiftMonth(month, -1);
  const previousName = lower(monthLabel(previousMonth, language, false));
  const period = monthPeriod(month);
  const refunds = refundTotals(movements, snapshot.reimbursements, period, currency);
  const previousOwn = refundTotals(movements, snapshot.reimbursements, monthPeriod(previousMonth), currency).own;
  const earned = flowTotals(income, period, currency).income.minorUnits;
  const { days, elapsed } = monthDays(month, todayText);
  const current = month === thisMonth;
  // A projection after a couple of days would be noise: it starts from the fifth day.
  const projected = current && elapsed >= 5 && elapsed < days ? (refunds.own * BigInt(days)) / BigInt(elapsed) : undefined;

  // Budgets of the month, in this currency: the overall limit, if any, is the headline; otherwise the category limits add up.
  const monthBudgets = budgetsForMonth(budgets, month).filter(budget => budget.currency === currency)
    .sort((a, b) => (a.category_id === null ? -1 : b.category_id === null ? 1 : categoryName(a.category_id).localeCompare(categoryName(b.category_id))));
  const flows = cashFlow(personal, month);
  const statuses = monthBudgets.map(budget => ({ budget, ...budgetStatus(budget, flows) }));
  const overall = statuses.find(item => item.budget.category_id === null);
  const counted = overall ? [overall] : statuses;
  const limitTotal = counted.reduce((sum, item) => sum + BigInt(item.budget.limit_minor), 0n);
  const spentTotal = counted.reduce((sum, item) => sum + item.spent.minorUnits, 0n);
  const categoryBudgets = new Map(statuses.filter(item => item.budget.category_id !== null).map(item => [item.budget.category_id, item]));

  const currentDays = dailyFlow(personal, monthPeriod(month), currency);
  const curve = monthCurve(personal, month, currency);
  const previousCurve = monthCurve(personal, previousMonth, currency);
  const shownCurve = curve.slice(0, Math.max(0, elapsed));
  const history = refundHistory(movements, snapshot.reimbursements, month, 6, currency);
  const notes = analysisNotes({ movements: personal, month, currency, today: todayText, refunds: { returned: refunds.returned, pending: refunds.pending } });

  type Row = { categoryId: string | null; amount: bigint; count: number; share: number; paid?: bigint; returned?: bigint; pending?: bigint };
  const rows: Row[] = (() => {
    if (flow === 'income') {
      return totalsByCategory(income, monthPeriod(month), currency, 'income')
        .map(row => ({ categoryId: row.categoryId, amount: row.amount.minorUnits, count: row.count, share: row.share }));
    }
    const shown = refundTotalsByCategory(movements, snapshot.reimbursements, monthPeriod(month), currency).filter(row => row.own > 0n)
      .sort((a, b) => (a.own === b.own ? 0 : a.own > b.own ? -1 : 1));
    const sum = shown.reduce((total, row) => total + row.own, 0n);
    return shown.map(row => ({ categoryId: row.categoryId, amount: row.own, count: row.count, share: sum ? Number(row.own) / Number(sum) : 0,
      paid: row.paid, returned: row.returned, pending: row.pending }));
  })();
  const previousRows = new Map(totalsByCategory(flow === 'income' ? income : personal, monthPeriod(previousMonth), currency, flow)
    .map(row => [row.categoryId, row.amount.minorUnits]));

  function selectMonth(next: string) {
    setMonth(next);
    setBudgetForm(false);
  }
  function movementsOf(category?: string | null): Href {
    return { pathname: '/movements', params: { kind: flow, period: month, currency, basis: 'personal', ...(category !== undefined ? { category: category ?? 'none' } : {}) } };
  }

  // ---------- Header: period in the title, arrows next to the Riepilogo/Budget switch ----------
  const monthName = monthLabel(month, language, month.slice(0, 4) !== thisMonth.slice(0, 4));
  const title = (
    <Pressable ref={periodRef} accessibilityRole="button" accessibilityLabel={t('Periodo')} accessibilityHint={monthName}
      aria-haspopup="listbox" onPress={openPeriod} hitSlop={8} style={styles.titleButton}>
      <Text numberOfLines={1} style={[type.title, { flexShrink: 1 }]}>{monthName}</Text>
      <View style={styles.titleCaret}><Icon name="chevronDown" size={14} tint={color.text} /></View>
    </Pressable>
  );
  const arrows = (
    <View style={styles.arrows}>
      <IconButton icon="back" label={t('Mese precedente')} disabled={month <= firstMonth} onPress={() => selectMonth(shiftMonth(month, -1))} />
      <IconButton icon="forward" label={t('Mese successivo')} disabled={month >= thisMonth} onPress={() => selectMonth(shiftMonth(month, 1))} />
    </View>
  );
  const viewSwitch = (
    <Segmented value={view} onChange={setView} options={[{ value: 'summary', label: t('Riepilogo') }, { value: 'budget', label: t('Budget') }]} />
  );
  const currencyChip = currencies.length > 1 && (
    <FilterChip placeholder={mainCurrency} title={t('Valuta')} icon="money" value={currency} emptyValue={mainCurrency}
      onChange={value => setCurrency(value as CurrencyCode)} options={currencyOptions(language, { only: currencies })} />
  );
  const header = desktop ? (
    <View style={styles.header}>
      <View style={styles.headerCopy}>
        {title}
        <Text numberOfLines={1} style={type.caption}>{t('Analisi · confronto con {0}', previousName)}</Text>
      </View>
      <View style={styles.headerActions}>
        <View style={{ width: 240 }}>{viewSwitch}</View>
        {currencyChip}
        {arrows}
        <HeaderIcons />
      </View>
    </View>
  ) : (
    <View style={{ gap: space.md }}>
      <View style={styles.header}>
        <View style={styles.headerCopy}>{title}</View>
        <HeaderIcons />
      </View>
      <View style={styles.controls}>
        <View style={{ flex: 1 }}>{viewSwitch}</View>
        {arrows}
      </View>
      {currencyChip && <View style={styles.controls}>{currencyChip}</View>}
    </View>
  );
  const picker = (
    <Picker visible={periodOpen} onClose={closePeriod} anchor={periodAnchor} title={t('Periodo')} value={month} onChange={selectMonth}
      searchable={false} options={monthOptions(firstMonth, thisMonth, thisMonth, language)}
      onReset={month !== thisMonth ? () => selectMonth(thisMonth) : undefined} resetLabel={t('Questo mese')} />
  );

  // ---------- KPI cards (from B): uscite, budget, saldo ----------
  const spentChange = change(refunds.own, previousOwn);
  const kpiSize = desktop ? 30 : 28;
  const recentDays = currentDays.slice(0, Math.max(1, elapsed)).slice(-14).map(day => Number(day.expense));
  const netCurve = cumulative(currentDays.slice(0, Math.max(1, elapsed)).map(day => day.income - day.expense));
  const budgetTiles: KpiTiles = { fill: limitTotal > 0n ? Number(spentTotal) / Number(limitTotal) : 0 };
  const kpiWidth = Math.min(260, Math.round((width - 32) * 0.66));
  const kpis = [
    <GradientKpiCard key="spent" kind="spent" icon="cart" label={t('Uscite')} onPress={() => router.push(movementsOf())}
      accessibilityLabel={t('Uscite')} style={desktop ? styles.kpiDesktop : { width: kpiWidth }}
      value={<KpiAmount value={money(refunds.own)} size={kpiSize} />}
      delta={spentChange === undefined ? t('di tasca tua') : (
        <>
          <Icon name={spentChange >= 0 ? 'arrowUp' : 'arrowDown'} size={12} tint={kpiInk.text} />
          <Text numberOfLines={1} style={kpiDeltaTextStyle}>{t('{0} vs {1}', percent(spentChange), previousName)}</Text>
        </>
      )}
      tiles={{ columns: scaled(recentDays) }} />,
    <GradientKpiCard key="budget" kind="budget" icon="target" label={t('Budget')} accessibilityLabel={t('Budget')}
      style={desktop ? styles.kpiDesktop : { width: kpiWidth }}
      onPress={() => { setView('budget'); if (limitTotal === 0n) setBudgetForm(true); }}
      value={limitTotal > 0n ? <KpiAmount value={money(limitTotal - spentTotal)} size={kpiSize} signed={spentTotal > limitTotal} />
        : <Text numberOfLines={1} style={[styles.kpiText, { fontSize: kpiSize - 6 }]}>{t('Nessun limite')}</Text>}
      delta={limitTotal === 0n ? t('Crea un budget') : spentTotal > limitTotal ? t('oltre il limite di {0}', fmt(limitTotal))
        : t('ti restano su {0}', fmt(limitTotal))}
      tiles={budgetTiles} />,
    <GradientKpiCard key="balance" kind="balance" icon="balance" label={t('Saldo del mese')} accessibilityLabel={t('Saldo del mese')}
      onPress={() => router.push({ pathname: '/movements', params: { period: month, currency } })}
      style={desktop ? styles.kpiDesktop : { width: kpiWidth }}
      value={<KpiAmount value={money(earned - refunds.own)} size={kpiSize} signed />}
      delta={t('entrate {0}', fmt(earned))}
      tiles={{ columns: scaled(sample(netCurve), true) }} />,
  ];

  // "Hai pagato" with the three-colour bar: di tasca tua / restituiti / in attesa.
  const paidCard = (
    <Card style={desktop ? styles.kpiDesktop : undefined}>
      <Text style={type.label}>{t('Hai pagato')}</Text>
      <Amount value={money(refunds.paid)} size={desktop ? 30 : 32} />
      {refunds.paid !== refunds.own && (
        <Text style={type.caption}>{t('ma')} <Text style={{ color: color.text }}>{fmt(refunds.own)}</Text> {t('sono di tasca tua')}</Text>
      )}
      <View style={{ flex: desktop ? 1 : undefined }} />
      {elapsed > 0 && (
        <Text style={type.caption}>{t('Media al giorno')} <Text style={{ color: color.text }}>{fmt((refunds.own + BigInt(Math.floor(elapsed / 2))) / BigInt(elapsed))}</Text></Text>
      )}
      <View accessibilityRole="image" accessibilityLabel={t('Di tasca tua, restituiti e in attesa')} style={styles.split}>
        {([[refunds.own, color.text], [refunds.returned, color.positive], [refunds.pending, color.warning]] as const)
          .filter(([units]) => units > 0n).map(([units, tint]) => <View key={tint} style={{ flexGrow: Number(units), flexBasis: 0, backgroundColor: tint }} />)}
      </View>
      <View style={styles.legend}>
        <Legend tint={color.text} label={t('Tua')} value={fmt(refunds.own)} />
        {refunds.returned > 0n && <Legend tint={color.positive} label={t('Restituiti')} value={fmt(refunds.returned)} />}
        {refunds.pending > 0n && <Legend tint={color.warning} label={t('In attesa')} value={fmt(refunds.pending)} />}
      </View>
    </Card>
  );

  const kpiRow = desktop ? (
    <View style={styles.kpiRow}>{kpis}{paidCard}</View>
  ) : (
    <View style={{ gap: space.lg }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.kpiScroll} contentContainerStyle={styles.kpiScrollContent}
        snapToInterval={kpiWidth + space.md} decelerationRate="fast">
        {kpis}
      </ScrollView>
      {refunds.paid !== refunds.own && paidCard}
    </View>
  );

  // ---------- Cumulative spending ----------
  const axis = (value: number) => formatCompact(value / 10 ** currencyDecimals[currency], language, 0);
  const sameDay = previousCurve[Math.min(previousCurve.length, Math.max(1, elapsed)) - 1] ?? 0;
  const versus = elapsed > 0 ? refunds.own - BigInt(sameDay) : 0n;
  const cumulativeCard = (
    <Card>
      <CardHeader icon="flow" title={t('Spesa cumulata')} right={desktop ? <ChartLegend month={lower(monthLabel(month, language, false))} previous={previousName} budget={limitTotal > 0n} /> : undefined} />
      <View style={styles.stats}>
        <Stat label={t('Di tasca tua')} value={fmt(refunds.own)} />
        {projected !== undefined && <Stat label={t('Previsto a fine mese')} value={fmt(projected)} />}
        {elapsed > 0 && previousCurve.length > 0 && (
          <Stat label={current ? t('vs {0} allo stesso giorno', previousName) : t('vs {0}', previousName)}
            value={formatAmount(moneyFromMinorUnits(Number(versus), currency), language, true)} />
        )}
      </View>
      {elapsed === 0 ? <Text style={type.caption}>{t('Il mese non è ancora iniziato.')}</Text> : (
        <CumulativeChart current={shownCurve} previous={previousCurve} days={days} height={desktop ? 220 : 170}
          budget={limitTotal > 0n ? Number(limitTotal) : undefined} projection={projected === undefined ? undefined : Number(projected)}
          labels={['1', String(Math.ceil(days / 2)), String(days)].map(day => `${day} ${lower(monthLabel(month, language, false)).slice(0, 3)}`)}
          axis={axis}
          accessibilityLabel={t('Spesa cumulata: {0} su {1}', fmt(refunds.own), limitTotal > 0n ? fmt(limitTotal) : '—')} />
      )}
      {!desktop && <ChartLegend month={lower(monthLabel(month, language, false))} previous={previousName} budget={limitTotal > 0n} />}
    </Card>
  );

  // ---------- Per categoria: notched bars (from C) ----------
  const top = rows[0]?.amount ?? 1n;
  const categoriesCard = (
    <Card>
      <CardHeader icon="chart" title={t('Per categoria')} right={(
        <View accessibilityRole="tablist" style={styles.flowSwitch}>
          {(['expense', 'income'] as const).map(value => (
            <Pressable key={value} accessibilityRole="tab" accessibilityState={{ selected: flow === value }} onPress={() => setFlow(value)}
              hitSlop={6} style={[styles.flowOption, flow === value && styles.flowOptionSelected]}>
              <Text style={[styles.flowText, flow === value && { color: color.onSelected }]}>{t(value === 'expense' ? 'Spese' : 'Entrate')}</Text>
            </Pressable>
          ))}
        </View>
      )} />
      {rows.length === 0 ? (
        <EmptyState icon="chart" title={t(flow === 'expense' ? 'Nessuna spesa in questo mese' : 'Nessuna entrata in questo mese')}
          body={movements.length > 0 ? t('Prova un altro mese.') : t('Registra una spesa con il pulsante + e qui vedi dove vanno i soldi.')} />
      ) : (
        <View>
          {rows.map(row => {
            const appearance = look(row.categoryId, flow);
            const limit = flow === 'expense' ? categoryBudgets.get(row.categoryId) : undefined;
            const before = previousRows.get(row.categoryId) ?? 0n;
            const ratio = change(row.amount, before);
            const caption = limit ? t('{0} % del budget di {1}', Math.round((Number(row.amount) / limit.budget.limit_minor) * 100), fmt(BigInt(limit.budget.limit_minor)))
              : refundNote(row) ?? `${Math.round(row.share * 100)} % · ${row.count} ${t(row.count === 1 ? 'movimento' : 'movimenti')}`;
            return (
              <Link key={row.categoryId ?? 'none'} href={movementsOf(row.categoryId)} asChild>
                <Pressable accessibilityRole="link" accessibilityLabel={categoryName(row.categoryId)} style={styles.categoryRow}>
                  <IconBadge icon={appearance.icon} tint={appearance.color} size={38} />
                  <View style={styles.categoryBody}>
                    <View style={styles.categoryLine}>
                      <Text numberOfLines={1} style={[type.bodyStrong, { flex: 1 }]}>{categoryName(row.categoryId)}</Text>
                      <Amount value={money(row.amount)} />
                    </View>
                    <NotchBar value={limit ? Number(row.amount) / limit.budget.limit_minor : Number(row.amount) / Number(top || 1n)} tint={appearance.color} />
                    <View style={styles.categoryLine}>
                      <Text numberOfLines={1} style={[type.caption, { flex: 1 }]}>{caption}</Text>
                      {ratio !== undefined ? <Text style={styles.changeText}>{t('{0} vs {1}', percent(ratio), previousName.slice(0, 3))}</Text>
                        : <Text style={styles.changeText}>{t('nuova')}</Text>}
                    </View>
                  </View>
                </Pressable>
              </Link>
            );
          })}
        </View>
      )}
    </Card>
  );

  function refundNote(row: Row) {
    if (row.paid === undefined || row.paid === row.amount) return undefined;
    const parts = [t('hai pagato {0}', fmt(row.paid))];
    if (row.returned) parts.push(t('{0} restituiti', fmt(row.returned)));
    if (row.pending) parts.push(t('{0} in attesa', fmt(row.pending)));
    return parts.join(' · ');
  }

  // ---------- Cosa abbiamo notato ----------
  const notesCard = (
    <Card>
      <CardHeader icon="help" title={t('Cosa abbiamo notato')} right={desktop ? <Text style={type.caption}>{t('Calcolato dai tuoi movimenti')}</Text> : undefined} />
      {notes.length === 0 ? <Text style={type.caption}>{t('Ancora niente da notare: registra qualche spesa in questo mese.')}</Text> : (
        <View style={styles.notes}>
          {notes.map((note, index) => <NoteTile key={index} {...describeNote(note)} />)}
        </View>
      )}
    </Card>
  );

  function describeNote(note: Note): { icon: IconName; tint: string; title: string; value: string; caption: string } {
    switch (note.kind) {
      case 'up':
        return { ...appearanceOf(note.categoryId), title: categoryName(note.categoryId), value: percent(note.ratio), caption: t('rispetto a {0}', previousName) };
      case 'down':
        return { ...appearanceOf(note.categoryId), title: categoryName(note.categoryId), value: percent(note.ratio), caption: t('sotto la media di 3 mesi') };
      case 'new':
        return { ...appearanceOf(note.categoryId), title: categoryName(note.categoryId), value: fmt(note.current), caption: t('prima volta in 4 mesi') };
      case 'refunds':
        return { icon: 'arrowDown', tint: color.positive, title: t('Rimborsi'), value: fmt(note.returned > 0n ? note.returned : note.pending),
          caption: note.returned === 0n ? t('ancora in attesa') : note.pending > 0n ? t('restituiti · {0} in attesa', fmt(note.pending)) : t('tutti restituiti') };
      case 'largest':
        return { ...appearanceOf(note.categoryId), title: t('Spesa più alta'), value: fmt(note.amount),
          caption: `${note.note || categoryName(note.categoryId)} · ${shortDate(note.date, language)}` };
      case 'pace':
        return { icon: 'flow', tint: color.warning, title: t('A questo ritmo'), value: fmt(note.projected),
          caption: t('a fine mese · {0} vs {1}', percent(note.ratio), previousName) };
      case 'average':
        return { icon: 'calendar', tint: color.blue, title: t('Media al giorno'), value: fmt(note.perDay), caption: t('di tasca tua') };
    }
  }
  function appearanceOf(id: string | null) {
    const appearance = look(id);
    return { icon: appearance.icon, tint: appearance.color };
  }

  // ---------- Ultimi 6 mesi (one series: di tasca tua, the month shown is lit) ----------
  const trendCard = (
    <Card>
      <CardHeader icon="chart" title={t('Ultimi 6 mesi')} right={<Text style={type.caption}>{t('di tasca tua')}</Text>} />
      <Bars height={140} axis={value => formatCompact(value / 10 ** currencyDecimals[currency], language, currencyDecimals[currency])}
        onSelect={selectMonth} selected={month} primaryColor={color.text}
        points={history.map(item => ({ key: item.month, label: monthLabel(item.month, language, false).slice(0, 3), primary: Number(item.own) }))} />
    </Card>
  );

  // ---------- Pianificare: two shortcuts with an icon, not two text links (ANA-06) ----------
  const planCard = (
    <View style={styles.shortcuts}>
      <Shortcut icon="target" tint={color.positive} title={t('Obiettivi e valute')} caption={t('Risparmi, cambi e saldi convertiti')} href="/plan" />
      <Shortcut icon="calendar" tint={color.blue} title={t('Calendario e previsione')} caption={t('Saldo dei prossimi 30 giorni')} href="/forecast" />
    </View>
  );

  // ---------- Budget ----------
  const daysLeft = current ? days - elapsed : undefined;
  const editing = budgetForm === true ? { category: null as string | null, amount: '' } : budgetForm || undefined;
  const budgetHero = monthBudgets.length === 0 ? null : (
    <Card>
      <Text style={type.label}>{t(current ? 'Ti restano questo mese' : 'Ti restano in questo mese')}</Text>
      <Amount value={money(limitTotal - spentTotal)} size={desktop ? 44 : 40} tone={limitTotal < spentTotal ? 'negative' : undefined} />
      <ProgressBar value={Number(spentTotal) / Math.max(1, Number(limitTotal))} />
      <Text style={type.caption}>
        {[t('Su {0}', fmt(limitTotal)), t('basato su “di tasca tua”'),
          daysLeft === undefined ? undefined : t(daysLeft === 1 ? '1 giorno alla fine del mese' : '{0} giorni alla fine del mese', daysLeft)]
          .filter(Boolean).join(' · ')}
      </Text>
    </Card>
  );
  const paceRows = [
    { label: t('Speso'), value: spentTotal, style: { backgroundColor: color.text } },
    // The projection covers all expenses, so it is comparable only with an overall limit.
    ...(projected !== undefined && overall ? [{ label: t('Previsto a fine mese'), value: projected, style: styles.projectedBar }] : []),
    { label: t('Budget'), value: limitTotal, style: styles.limitBar },
  ];
  const paceMax = paceRows.reduce((max, row) => row.value > max ? row.value : max, 1n);
  const over = projected !== undefined && overall && projected > limitTotal;
  const paceCard = monthBudgets.length === 0 ? null : (
    <Card>
      <CardHeader icon="flow" title={t('Ritmo del mese')} right={projected !== undefined && overall ? (
        <View style={[styles.pill, { backgroundColor: withAlpha(over ? color.warning : color.positive, 0.14) }]}>
          <Text style={[styles.pillText, { color: over ? color.warning : color.positive }]}>{t(over ? 'Oltre il ritmo' : 'In linea')}</Text>
        </View>
      ) : undefined} />
      {paceRows.map(row => (
        <View key={row.label} style={{ gap: 6 }}>
          <View style={styles.categoryLine}>
            <Text style={[type.caption, { flex: 1 }]}>{row.label}</Text>
            <Text style={type.amount}>{fmt(row.value)}</Text>
          </View>
          <View style={[styles.paceBar, row.style, { width: `${Math.max(2, (Number(row.value) / Number(paceMax)) * 100)}%` }]} />
        </View>
      ))}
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
          action={<Button label={t('Crea budget')} icon="plus" onPress={() => setBudgetForm(true)} />} />
      )}
      {monthBudgets.length > 0 && <CardHeader icon="target" title={t('Limiti del mese')} />}
      {statuses.map(({ budget, spent, remaining }) => {
        const name = budget.category_id ? categoryName(budget.category_id) : undefined;
        const appearance = look(budget.category_id);
        const exceeded = remaining.minorUnits < 0n;
        return (
          <Pressable key={budget.id} accessibilityRole="button" accessibilityLabel={t('Modifica budget {0}', name ?? t('Tutte le spese'))}
            style={({ pressed }) => [styles.categoryRow, pressed && { backgroundColor: color.surfaceRaised }]}
            onPress={() => setBudgetForm({ category: budget.category_id, amount: String(budget.limit_minor / 10 ** currencyDecimals[budget.currency]) })}>
            <IconBadge icon={budget.category_id ? appearance.icon : 'target'} tint={budget.category_id ? appearance.color : color.text} size={38} />
            <View style={styles.categoryBody}>
              <View style={styles.categoryLine}>
                <Text style={[type.bodyStrong, { flex: 1 }]} numberOfLines={1}>{name ?? t('Tutte le spese')}</Text>
                <Text style={[type.bodyStrong, { color: exceeded ? color.negative : color.text }]}>
                  {exceeded ? t('+{0} oltre', fmt(-remaining.minorUnits)) : t('{0} rimasti', fmt(remaining.minorUnits))}
                </Text>
              </View>
              <NotchBar value={Number(spent.minorUnits) / budget.limit_minor} tint={budget.category_id ? appearance.color : color.text} />
              <Text style={type.caption}>{t('{0} di {1} · ogni mese', fmt(spent.minorUnits), fmt(BigInt(budget.limit_minor)))}</Text>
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

  let body: ReactNode;
  if (view === 'budget') {
    body = monthBudgets.length === 0 ? budgetList : desktop ? (
      <View style={styles.columns}>
        <View style={[styles.column, { flex: 1 }]}>{budgetHero}{paceCard}</View>
        <View style={[styles.column, { flex: 1.2 }]}>{budgetList}</View>
      </View>
    ) : <View style={styles.stack}>{budgetHero}{paceCard}{budgetList}</View>;
  } else if (desktop) {
    body = (
      <>
        {kpiRow}
        <View style={styles.columns}>
          <View style={[styles.column, { flex: 1.5 }]}>{cumulativeCard}{notesCard}{trendCard}{planCard}</View>
          <View style={[styles.column, { flex: 1 }]}>{categoriesCard}</View>
        </View>
      </>
    );
  } else {
    body = <>{kpiRow}{cumulativeCard}{notesCard}{categoriesCard}{trendCard}{planCard}</>;
  }

  return (
    <>
      {header}
      {body}
      {picker}
    </>
  );
}

function ChartLegend({ month, previous, budget }: { month: string; previous: string; budget: boolean }) {
  const { t } = useLanguage();
  return (
    <View style={styles.legend}>
      <View style={styles.legendItem}><View style={[styles.legendLine, { backgroundColor: color.text }]} /><Text style={type.caption}>{month}</Text></View>
      <View style={styles.legendItem}><View style={[styles.legendLine, styles.legendDashed]} /><Text style={type.caption}>{previous}</Text></View>
      {budget && <View style={styles.legendItem}><View style={[styles.legendLine, { backgroundColor: color.warning }]} /><Text style={type.caption}>{t('budget')}</Text></View>}
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ gap: 2 }}>
      <Text numberOfLines={1} style={type.label}>{label}</Text>
      <Text numberOfLines={1} style={styles.statValue}>{value}</Text>
    </View>
  );
}

function Legend({ tint, label, value }: { tint: string; label: string; value: string }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.dot, { backgroundColor: tint }]} />
      <Text style={type.caption}>{label} <Text style={{ color: color.text, fontFamily: font.semibold }}>{value}</Text></Text>
    </View>
  );
}

function NoteTile({ icon, tint, title, value, caption }: { icon: IconName; tint: string; title: string; value: string; caption: string }) {
  return (
    <View style={styles.note}>
      <IconBadge icon={icon} tint={tint} size={30} />
      <Text numberOfLines={1} style={[type.label, { marginTop: 4 }]}>{title}</Text>
      <Text numberOfLines={1} style={styles.noteValue}>{value}</Text>
      <Text numberOfLines={2} style={styles.noteCaption}>{caption}</Text>
    </View>
  );
}

function Shortcut({ icon, tint, title, caption, href }: { icon: IconName; tint: string; title: string; caption: string; href: Href }) {
  return (
    <Link href={href} asChild>
      <Pressable accessibilityRole="link" accessibilityLabel={title} style={styles.shortcut}>
        <IconBadge icon={icon} tint={tint} size={38} />
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text numberOfLines={1} style={type.bodyStrong}>{title}</Text>
          <Text numberOfLines={1} style={type.caption}>{caption}</Text>
        </View>
        <Icon name="forward" size={14} tint={color.textMuted} />
      </Pressable>
    </Link>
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
          const appearance = categoryLook(item);
          return <Chip key={item.id} label={item.name} icon={appearance.icon} tint={appearance.color} selected={category === item.id} onPress={() => setCategory(item.id)} />;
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

const styles = StyleSheet.create({
  stack: { gap: space.lg },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  headerCopy: { flex: 1, minWidth: 0, gap: 2 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexShrink: 0 },
  titleButton: { flexDirection: 'row', alignItems: 'center', gap: 10, alignSelf: 'flex-start', minHeight: 44, maxWidth: '100%' },
  titleCaret: { width: 26, height: 26, borderRadius: radius.round, backgroundColor: color.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  controls: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  arrows: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  kpiRow: { flexDirection: 'row', gap: space.lg, alignItems: 'stretch' },
  kpiDesktop: { flex: 1, minWidth: 0 },
  kpiScroll: { marginHorizontal: -space.lg, flexGrow: 0 },
  kpiScrollContent: { gap: space.md, paddingHorizontal: space.lg },
  kpiText: { fontFamily: font.light, color: kpiInk.text },
  columns: { flexDirection: 'row', gap: space.lg, alignItems: 'flex-start' },
  column: { gap: space.lg, minWidth: 0 },
  split: { flexDirection: 'row', height: 12, borderRadius: 6, overflow: 'hidden', gap: 3, backgroundColor: color.surfaceRaised },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 6, alignItems: 'center' },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendLine: { width: 14, height: 3, borderRadius: 2 },
  legendDashed: { backgroundColor: 'transparent', borderTopWidth: 2, borderStyle: 'dashed', borderColor: color.textMuted, height: 0 },
  dot: { width: 8, height: 8, borderRadius: 2 },
  stats: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.xxl, rowGap: space.sm },
  statValue: { fontFamily: font.regular, fontSize: 19, lineHeight: 24, color: color.text, fontVariant: ['tabular-nums'] },
  flowSwitch: { flexDirection: 'row', gap: 4, padding: 3, borderRadius: radius.pill, backgroundColor: color.surfaceRaised },
  flowOption: { minHeight: 28, paddingHorizontal: 12, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  flowOptionSelected: { backgroundColor: color.selected },
  flowText: { fontFamily: font.semibold, fontSize: 12.5, color: color.textSecondary },
  categoryRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md, paddingVertical: 10, paddingHorizontal: 6, marginHorizontal: -6,
    borderRadius: radius.row },
  categoryBody: { flex: 1, minWidth: 0, gap: 7 },
  categoryLine: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  changeText: { fontFamily: font.medium, fontSize: 12, color: color.textSecondary, fontVariant: ['tabular-nums'] },
  notes: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  note: { flexGrow: 1, flexBasis: '45%', maxWidth: '48%', minWidth: 140, padding: space.md, borderRadius: radius.inset, backgroundColor: color.surfaceRaised, gap: 2 },
  noteValue: { fontFamily: font.regular, fontSize: 19, lineHeight: 25, color: color.text, fontVariant: ['tabular-nums'] },
  noteCaption: { fontFamily: font.regular, fontSize: 11.5, lineHeight: 15, color: color.textSecondary },
  shortcuts: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  shortcut: { flexGrow: 1, flexBasis: 280, flexDirection: 'row', alignItems: 'center', gap: space.md, padding: 14, borderRadius: radius.card,
    backgroundColor: color.surface, borderWidth: 1, borderColor: color.border },
  pill: { minHeight: 24, paddingHorizontal: 10, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  pillText: { fontFamily: font.semibold, fontSize: 12 },
  paceBar: { height: 22, borderRadius: 8 },
  projectedBar: { backgroundColor: withAlpha(color.warning, 0.16), borderWidth: 1.5, borderStyle: 'dashed', borderColor: color.warning },
  limitBar: { backgroundColor: color.surfacePressed },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  form: { gap: 10, padding: 12, borderRadius: radius.inset, backgroundColor: color.surfaceInset, borderWidth: 1, borderColor: color.border },
  formActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  newBudget: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
  newBudgetIcon: { width: 44, height: 44, borderRadius: radius.row, borderWidth: 1, borderStyle: 'dashed', borderColor: color.textMuted, alignItems: 'center', justifyContent: 'center' },
});
