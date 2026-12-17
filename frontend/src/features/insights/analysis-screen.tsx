import { Link } from 'expo-router';
import type { Href } from 'expo-router';
import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { moneyFromMinorUnits, parseMoney } from '@/domain/ledger/money';
import type { CurrencyCode, Money } from '@/domain/ledger/money';
import type { Budget } from '@/domain/ledger/planning';
import { memberSpendingBreakdown, movementsInSpace, spendingByCurrency } from '@/domain/ledger/spaces';
import { SpaceSwitcher, useActiveSpaceId } from '@/features/spaces/use-active-space';
import { categoryLook } from '@/features/categories/appearance';
import type { LedgerArchive } from '@/features/local-ledger/archive';
import { amountInput, today } from '@/features/local-ledger/presentation';
import { type LedgerSnapshot, useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { periodParam, resolvePeriod, thisMonth } from '@/features/period/period';
import { useSharedPeriod } from '@/features/period/use-period';
import { categoryOptions, currencyOptions } from '@/features/pickers/options';
import { useLanguage } from '@/i18n/use-language';
import { Bars } from '@/ui/charts';
import {
  ArchiveStatus, Amount, Button, Card, CardHeader, Columns, EmptyState, Field, HeaderIcons, IconBadge, IconButton, ProgressBar, Screen, Segmented,
  Sheet, Skeleton, useLayout, Confirmed,
} from '@/ui/components';
import { axisAmount, formatAmount, monthLabel, normalizeAmountInput, shiftDay, shortDate } from '@/ui/format';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icon';
import { PeriodControl } from '@/ui/period-picker';
import { FilterChip, SelectField } from '@/ui/picker';
import { color, font, radius, space, type, withAlpha } from '@/ui/theme';
import { CumulativeChart } from '@/ui/trend-charts';

import { analysisModel, monthBudgets } from './analysis-model';
import { change } from './notes';
import type { Note } from './notes';
import { inPeriod, primaryCurrency } from './summary';
import { tagSummary } from './tags';
import type { Flow } from './summary';

/** Categories shown before "Mostra tutte". */
const topCategories = 6;

export default function AnalysisScreen() {
  const { t } = useLanguage();
  const { state, retry, refresh } = useLocalSnapshot();

  if (state.status !== 'ready') {
    return (
      <Screen>
        <Text accessibilityRole="header" style={type.title}>{t('Analisi')}</Text>
        {state.status === 'loading' ? (
          <View style={{ gap: space.lg }}>
            <Skeleton height={150} round={radius.card} />
            <Skeleton height={280} round={radius.card} />
          </View>
        ) : (
          <ArchiveStatus status="error" onRetry={retry} />
        )}
      </Screen>
    );
  }
  return (
    <Screen>
      <Analysis snapshot={state.snapshot} budgets={state.snapshot.budgets} archive={state.archive} onBudgetsChanged={refresh} />
    </Screen>
  );
}

/** "+12 %" / "−4 %": whole percentages with an explicit sign (no Intl, see AGENTS.md → Hermes). */
function percent(ratio: number) {
  const value = Math.round(Math.abs(ratio) * 100);
  return `${value === 0 ? '' : ratio > 0 ? '+' : '−'}${value} %`;
}

function Analysis({ snapshot, budgets, archive, onBudgetsChanged }: {
  snapshot: LedgerSnapshot;
  budgets: Budget[];
  archive: LedgerArchive;
  onBudgetsChanged: () => void;
}) {
  const { t, language } = useLanguage();
  const { desktop } = useLayout();
  const todayText = today();
  const [selection, setSelection] = useSharedPeriod();
  const [flow, setFlow] = useState<Flow>('expense');
  /** "Dove vanno i soldi" by category or by #tag (P7-03). */
  const [view, setView] = useState<'categories' | 'tags'>('categories');
  const [allCategories, setAllCategories] = useState(false);
  const [budgetForm, setBudgetForm] = useState<{ category: string | null; amount: string; editing: boolean }>();

  const currencies = [...new Set(snapshot.accounts.map(account => account.currency))].sort();
  const [currencyChoice, setCurrency] = useState<CurrencyCode>();
  const primary = primaryCurrency(snapshot.accounts, snapshot.preferences.primary_currency);
  const mainCurrency = currencies.includes(primary) ? primary : currencies[0] ?? 'EUR';
  const currency = currencyChoice && currencies.includes(currencyChoice) ? currencyChoice : mainCurrency;

  const activeSpaceId = useActiveSpaceId();
  const hasSharedSpaces = snapshot.spaces.some(item => !item.archived && item.kind === 'shared');
  const resolvedSpaceId = hasSharedSpaces && snapshot.spaces.some(item => !item.archived && item.id === activeSpaceId) ? activeSpaceId : null;
  const allMovements = snapshot.entries.map(entry => entry.movement);
  const movements = hasSharedSpaces ? movementsInSpace(allMovements, snapshot.accounts, resolvedSpaceId) : allMovements;
  // One group per currency: amounts in different currencies are never added together.
  const spacePeriod = resolvePeriod(selection);
  const memberBreakdown = resolvedSpaceId ? spendingByCurrency(memberSpendingBreakdown(
    spacePeriod ? movements.filter(movement => inPeriod(movement.date, spacePeriod)) : movements,
    snapshot.accounts, snapshot.spaceMembers, resolvedSpaceId)) : [];
  const model = analysisModel({ movements, reimbursements: snapshot.reimbursements, currency, selection, today: todayText });
  const firstYear = movements.reduce((year, movement) => Math.min(year, Number(movement.date.slice(0, 4))),
    Number(todayText.slice(0, 4)));
  // The previous period counts only when it had something in it: otherwise every figure would say "nothing to compare".
  const before = model.before && (model.before.spent > 0n || model.before.earned > 0n) ? model.before : undefined;
  const partialComparison = model.compared.spent !== model.spent || model.compared.earned !== model.earned;
  const comparisonCaption = model.limitedComparisonDays !== undefined
    ? t('Le variazioni percentuali confrontano i primi {0} giorni di ogni periodo.', model.limitedComparisonDays)
    : partialComparison ? t('Le variazioni percentuali considerano i movimenti fino a oggi.') : undefined;

  const names = new Map(snapshot.categories.map(category => [category.id, category.name]));
  const byId = new Map(snapshot.categories.map(category => [category.id, category]));
  const categoryName = (id: string | null) => id ? names.get(id) ?? '?' : t('Senza categoria');
  const look = (id: string | null, kind: Flow = 'expense') => categoryLook(id ? byId.get(id) : undefined, kind);
  const money = (units: bigint) => ({ currency, minorUnits: units });
  const fmt = (units: bigint) => formatAmount(money(units), language);
  const lower = (text: string) => language === 'it' ? text.toLowerCase() : text;

  // Budgets are monthly: the month chosen, or the current month when the period is not a month.
  const budgetMonth = selection.mode === 'month' ? selection.anchor.slice(0, 7) : todayText.slice(0, 7);
  const budget = monthBudgets({ budgets, personal: model.personal, month: budgetMonth, currency, name: id => categoryName(id) });

  // Names used in the comparisons: "novembre" for months, a generic word otherwise.
  const previousName = selection.mode === 'month'
    ? lower(monthLabel(model.previous?.from.slice(0, 7) ?? budgetMonth, language, false))
    : selection.mode === 'year' ? String(Number(selection.anchor.slice(0, 4)) - 1)
      : t(selection.mode === 'week' ? 'settimana prima' : selection.mode === 'day' ? 'giorno prima' : 'periodo prima');
  const periodName = selection.mode === 'month' ? monthLabel(selection.anchor.slice(0, 7), language, false)
    : selection.mode === 'year' ? selection.anchor.slice(0, 4) : t('Questo periodo');

  function movementsOf(kind: Flow, category?: string | null): Href {
    return { pathname: '/movements', params: { kind, period: periodParam(selection), currency, basis: 'personal',
      ...(category !== undefined ? { category: category ?? 'none' } : {}) } };
  }

  // ---------- Header: the period is the title (shared with Categorie and Movimenti); the currency only when there are several ----------
  const currencyChip = currencies.length > 1 && (
    <FilterChip placeholder={mainCurrency} title={t('Valuta')} icon="money" value={currency} emptyValue={mainCurrency}
      onChange={value => setCurrency(value as CurrencyCode)} options={currencyOptions(language, { only: currencies })} />
  );
  const header = (
    <View style={styles.header}>
      <View style={styles.headerCopy}>
        <PeriodControl variant="title" value={selection} onChange={next => { setSelection(next); setAllCategories(false); }} firstYear={firstYear} />
      </View>
      <View style={styles.headerActions}>
        {desktop && currencyChip}
        <HeaderIcons />
      </View>
    </View>
  );

  // ---------- 1. The answer: income, spending, what is left ----------
  const refundNote = model.refunds.paid !== model.refunds.own ? [
    t('hai pagato {0}', fmt(model.refunds.paid)),
    model.refunds.returned ? t('{0} restituiti', fmt(model.refunds.returned)) : undefined,
    model.refunds.pending ? t('{0} in attesa', fmt(model.refunds.pending)) : undefined,
  ].filter(Boolean).join(', ') : undefined;
  const rate = model.earned > 0n ? Number(model.saved) / Number(model.earned) : undefined;
  const layout = desktop ? 'column' : 'row';
  const figureSize = desktop ? 34 : 24;
  const summary = (
    <Card style={styles.summary}>
      <View style={desktop ? styles.figures : styles.figuresPhone}>
        <Figure layout={layout} label={t('Entrate')} tint={color.positive} href={movementsOf('income')}
          value={<Amount value={money(model.earned)} size={figureSize} signed={model.earned > 0n} tone="positive" />}
          delta={before && <Delta ratio={change(model.compared.earned, before.earned)} good="up" versus={desktop ? previousName : undefined} />} />
        <View style={desktop ? styles.figureDivider : styles.figureRule} />
        <Figure layout={layout} label={t('Uscite')} tint={color.negative} href={movementsOf('expense')}
          value={<Amount value={money(model.spent > 0n ? -model.spent : 0n)} size={figureSize} signed tone="negative" />}
          delta={before && <Delta ratio={change(model.compared.spent, before.spent)} good="down" versus={desktop ? previousName : undefined} />}
          note={refundNote} />
        <View style={desktop ? styles.figureDivider : styles.figureRule} />
        <Figure layout={layout} label={t('Risparmio')} tint={color.text}
          value={<Amount value={money(model.saved)} size={figureSize} signed tone={model.saved < 0n ? 'negative' : undefined} />}
          note={rate === undefined ? t('Nessuna entrata nel periodo') : rate >= 0
            ? t('Metti da parte il {0} % delle entrate', Math.round(rate * 100))
            : t('Hai speso più di quanto è entrato')} />
      </View>
      {before && comparisonCaption && <Text style={type.caption}>{comparisonCaption}</Text>}
    </Card>
  );

  // ---------- 2. One chart ----------
  const axis = (value: number) => axisAmount(value, currency, language);
  const chart = model.chart;
  let chartCard: ReactNode = null;
  if (chart?.kind === 'cumulative') {
    const showBudget = selection.mode === 'month' && budget.limit > 0n;
    const middle = shiftDay(chart.period.from, Math.floor((chart.days - 1) / 2));
    chartCard = (
      <Card>
        <CardHeader icon="flow" title={t('Andamento delle uscite')} />
        <Text style={[type.caption, { marginTop: -space.sm }]}>{t('Quanto hai speso, giorno dopo giorno, rispetto a {0}.', previousName)}</Text>
        {chart.elapsed === 0 ? <Text style={type.caption}>{t('Il periodo non è ancora iniziato.')}</Text> : (
          <CumulativeChart current={chart.current} previous={chart.previous} days={chart.days} height={desktop ? 230 : 180}
            budget={showBudget ? Number(budget.limit) : undefined} axis={axis}
            labels={[chart.period.from, middle, chart.period.to].map(day => shortDate(day, language))}
            accessibilityLabel={t('Andamento delle uscite: {0}', fmt(model.actualSpent))} />
        )}
        <View style={styles.legend}>
          <LegendLine label={capitalize(periodName)} />
          {chart.previous.length > 1 && <LegendLine label={capitalize(previousName)} dashed />}
          {showBudget && <LegendLine label={t('Budget')} tint={color.warning} />}
        </View>
      </Card>
    );
  } else if (chart?.kind === 'buckets') {
    const yearly = chart.unit === 'year';
    chartCard = (
      <Card>
        <CardHeader icon="chart" title={t(yearly ? 'Entrate e uscite per anno' : 'Entrate e uscite per mese')} />
        <Text style={[type.caption, { marginTop: -space.sm }]}>{t(yearly ? 'Tocca un anno per vederlo nel dettaglio.' : 'Tocca un mese per vederlo nel dettaglio.')}</Text>
        <Bars height={desktop ? 200 : 160} axis={axis} primaryColor={color.negative} secondaryColor={color.positive}
          onSelect={key => setSelection(yearly
            ? { ...thisMonth(todayText), mode: 'year', anchor: `${key}-01-01` }
            : { ...thisMonth(todayText), mode: 'month', anchor: `${key}-01` })}
          points={chart.buckets.map(item => ({ key: item.key, primary: Number(item.expense), secondary: Number(item.income),
            label: yearly ? item.key : monthLabel(item.key, language, false).slice(0, 3) }))} />
        <View style={styles.legend}>
          <LegendDot label={t('Entrate')} tint={color.positive} />
          <LegendDot label={t('Uscite')} tint={color.negative} />
        </View>
      </Card>
    );
  }

  // ---------- 3. Where the money goes ----------
  const rows = model.categories[flow];
  const shownRows = allCategories ? rows : rows.slice(0, topCategories);
  // Tags of the period in this currency, largest spending first: each opens its own page (P7-03).
  const tagRows = view === 'tags' ? tagSummary(snapshot.entries, snapshot.reimbursements, resolvePeriod(selection))
    .flatMap(row => {
      const amounts = row.byCurrency.get(currency);
      return amounts && (amounts.paid > 0n || amounts.income > 0n) ? [{ ...row, amounts }] : [];
    })
    // Same order as the amount shown ("di tasca tua"), then income for tags without spending.
    .sort((a, b) => (a.amounts.own !== b.amounts.own ? (b.amounts.own > a.amounts.own ? 1 : -1)
      : a.amounts.income !== b.amounts.income ? (b.amounts.income > a.amounts.income ? 1 : -1) : a.label.localeCompare(b.label))) : [];
  const largestTag = tagRows.reduce((max, row) => (row.amounts.own > max ? row.amounts.own : max), 0n);
  const shownTags = allCategories ? tagRows : tagRows.slice(0, topCategories);
  const viewSwitch = (
    <Segmented value={view} onChange={next => { setView(next); setAllCategories(false); }}
      options={[{ value: 'categories', label: t('Categorie') }, { value: 'tags', label: t('Etichette') }]} />
  );
  const tagList = tagRows.length === 0 ? (
    <EmptyState icon="tag" title={t('Nessuna etichetta nel periodo')}
      body={t('Scrivi #vacanza nella nota di una spesa: qui vedrai quanto è costato tutto ciò che ha quell’etichetta.')} />
  ) : (
    <View>
      {shownTags.map(row => {
        const caption = [
          row.amounts.paid !== row.amounts.own ? t('hai pagato {0}', fmt(row.amounts.paid)) : '',
          row.amounts.income > 0n && row.amounts.own > 0n ? t('entrate {0}', fmt(row.amounts.income)) : '',
          t(row.count === 1 ? '1 movimento' : '{0} movimenti', String(row.count)),
        ].filter(Boolean).join(' · ');
        return (
          <Link key={row.key} href={{ pathname: '/tag', params: { key: row.key } }} asChild>
            <Pressable accessibilityRole="link" accessibilityLabel={`#${row.label}`}>
              {({ pressed, hovered }) => (
                <View style={[styles.categoryRow, (pressed || hovered) && { backgroundColor: color.surfaceRaised }]}>
                  <IconBadge icon="tag" tint={color.accent} size={36} />
                  <View style={styles.categoryBody}>
                    <View style={styles.line}>
                      <Text numberOfLines={1} style={[type.bodyStrong, { flex: 1 }]}>#{row.label}</Text>
                      {/* A tag with income only shows that income, in green. */}
                      {row.amounts.own > 0n || row.amounts.income === 0n
                        ? <Amount value={money(row.amounts.own)} />
                        : <Amount value={money(row.amounts.income)} signed tone="positive" />}
                    </View>
                    <View style={styles.tagTrack}>
                      <View style={[styles.shareFill, { width: `${largestTag > 0n ? Math.max(1.5, Number(row.amounts.own) / Number(largestTag) * 100) : 0}%`, backgroundColor: color.accent }]} />
                    </View>
                    <Text numberOfLines={1} style={type.caption}>{caption}</Text>
                  </View>
                </View>
              )}
            </Pressable>
          </Link>
        );
      })}
      {tagRows.length > topCategories && (
        <Pressable accessibilityRole="button" onPress={() => setAllCategories(value => !value)} hitSlop={6} style={styles.more}>
          <Text style={styles.moreText}>{allCategories ? t('Mostra meno') : t('Mostra tutte ({0})', tagRows.length)}</Text>
          <View style={allCategories && styles.flipped}><Icon name="chevronDown" size={13} tint={color.textSecondary} /></View>
        </Pressable>
      )}
    </View>
  );
  const categoriesCard = view === 'tags' ? (
    <Card>
      <CardHeader icon="tag" title={t('Dove vanno i soldi')} />
      {viewSwitch}
      {tagList}
    </Card>
  ) : (
    <Card>
      <CardHeader icon="chart" title={t('Dove vanno i soldi')} right={(
        <View accessibilityRole="tablist" style={styles.flowSwitch}>
          {(['expense', 'income'] as const).map(value => (
            <Pressable key={value} accessibilityRole="tab" accessibilityState={{ selected: flow === value }} onPress={() => { setFlow(value); setAllCategories(false); }}
              hitSlop={6} style={[styles.flowOption, flow === value && styles.flowOptionSelected]}>
              <Text style={[styles.flowText, flow === value && { color: color.onSelected }]}>{t(value === 'expense' ? 'Spese' : 'Entrate')}</Text>
            </Pressable>
          ))}
        </View>
      )} />
      {viewSwitch}
      {rows.length === 0 ? (
        <EmptyState icon="chart" title={t(flow === 'expense' ? 'Nessuna spesa nel periodo' : 'Nessuna entrata nel periodo')}
          body={movements.length > 0 ? t('Prova un altro periodo.') : t('Registra una spesa con il pulsante + e qui vedi dove vanno i soldi.')} />
      ) : (
        <View>
          {shownRows.map(row => {
            const appearance = look(row.categoryId, flow);
            return (
              <Link key={row.categoryId ?? 'none'} href={movementsOf(flow, row.categoryId)} asChild>
                <Pressable accessibilityRole="link" accessibilityLabel={categoryName(row.categoryId)}>
                  {({ pressed, hovered }) => (
                    <View style={[styles.categoryRow, (pressed || hovered) && { backgroundColor: color.surfaceRaised }]}>
                      <IconBadge icon={appearance.icon} tint={appearance.color} size={36} />
                      <View style={styles.categoryBody}>
                        <View style={styles.line}>
                          <Text numberOfLines={1} style={[type.bodyStrong, { flex: 1 }]}>{categoryName(row.categoryId)}</Text>
                          <Amount value={money(row.amount)} />
                        </View>
                        <View style={styles.line}>
                          <View style={styles.shareTrack}>
                            <View style={[styles.shareFill, { width: `${Math.max(1.5, row.share * 100)}%`, backgroundColor: appearance.color }]} />
                          </View>
                          <Text style={styles.shareText}>{Math.round(row.share * 100)} %</Text>
                        </View>
                      </View>
                    </View>
                  )}
                </Pressable>
              </Link>
            );
          })}
          {rows.length > topCategories && (
            <Pressable accessibilityRole="button" onPress={() => setAllCategories(value => !value)} hitSlop={6} style={styles.more}>
              <Text style={styles.moreText}>{allCategories ? t('Mostra meno') : t('Mostra tutte ({0})', rows.length)}</Text>
              <View style={allCategories && styles.flipped}><Icon name="chevronDown" size={13} tint={color.textSecondary} /></View>
            </Pressable>
          )}
        </View>
      )}
    </Card>
  );

  // ---------- 4. Budget (monthly) ----------
  const budgetCurrent = budgetMonth === todayText.slice(0, 7);
  const daysLeft = budgetCurrent ? monthLength(budgetMonth) - Number(todayText.slice(8, 10)) : undefined;
  const budgetCard = (
    <Card>
      <CardHeader icon="target" title={t('Budget di {0}', lower(monthLabel(budgetMonth, language, budgetMonth.slice(0, 4) !== todayText.slice(0, 4))))}
        right={budget.statuses.length > 0 ? <IconButton icon="plus" label={t('Nuovo budget')} onPress={() => setBudgetForm({ category: null, amount: '', editing: false })} /> : undefined} />
      {selection.mode !== 'month' && <Text style={[type.caption, { marginTop: -space.sm }]}>{t('I budget sono mensili: qui vedi il mese in corso.')}</Text>}
      {budget.statuses.length === 0 ? (
        <View style={styles.budgetEmpty}>
          <Text style={type.caption}>{t('Scegli quanto vuoi spendere al mese, in tutto o per categoria: qui vedi quanto ti resta.')}</Text>
          <Button label={t('Crea budget')} icon="plus" variant="secondary" compact fit onPress={() => setBudgetForm({ category: null, amount: '', editing: false })} />
        </View>
      ) : (
        <View style={{ gap: 2 }}>
          {budget.statuses.map(({ budget: item, spent, remaining }) => {
            const name = item.category_id ? categoryName(item.category_id) : t('Tutte le spese');
            const appearance = look(item.category_id);
            const exceeded = remaining.minorUnits < 0n;
            return (
              <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={t('Modifica budget {0}', name)}
                style={({ pressed, hovered }) => [styles.categoryRow, (pressed || hovered) && { backgroundColor: color.surfaceRaised }]}
                onPress={() => setBudgetForm({ category: item.category_id, editing: true,
                  amount: amountInput(moneyFromMinorUnits(item.limit_minor, item.currency), language) })}>
                <IconBadge icon={item.category_id ? appearance.icon : 'target'} tint={item.category_id ? appearance.color : color.text} size={36} />
                <View style={styles.categoryBody}>
                  <View style={styles.line}>
                    <Text numberOfLines={1} style={[type.bodyStrong, { flex: 1 }]}>{name}</Text>
                    <Text numberOfLines={1} style={[type.amount, exceeded && { color: color.negative }]}>
                      {exceeded ? t('+{0} oltre', fmt(-remaining.minorUnits)) : t('{0} rimasti', fmt(remaining.minorUnits))}
                    </Text>
                  </View>
                  <ProgressBar value={Number(spent.minorUnits) / Math.max(1, item.limit_minor)} label={t('Budget usato: {0}', name)} />
                  <Text style={type.caption}>{t('{0} di {1}', fmt(spent.minorUnits), fmt(BigInt(item.limit_minor)))}</Text>
                </View>
              </Pressable>
            );
          })}
          {daysLeft !== undefined && (
            <Text style={[type.caption, { marginTop: space.sm }]}>
              {t(daysLeft === 1 ? '1 giorno alla fine del mese, conta solo la tua parte delle spese.' : '{0} giorni alla fine del mese, conta solo la tua parte delle spese.', daysLeft)}
            </Text>
          )}
        </View>
      )}
    </Card>
  );
  const budgetSheet = (
    <Sheet visible={!!budgetForm} onClose={() => setBudgetForm(undefined)} title={t(budgetForm?.editing ? 'Modifica budget' : 'Nuovo budget')}>
      {budgetForm && (
        <BudgetForm key={`${budgetForm.category ?? 'all'}-${budgetForm.editing}`} snapshot={snapshot} currency={currency} month={budgetMonth} initial={budgetForm}
          onRemove={budgetForm.editing ? async () => {
            await archive.endBudget(budgetMonth, currency, budgetForm.category);
            setBudgetForm(undefined);
            onBudgetsChanged();
          } : undefined}
          onSave={async (limit, category) => {
            await archive.saveBudget(budgetMonth, limit, category);
            setBudgetForm(undefined);
            onBudgetsChanged();
          }} />
      )}
    </Sheet>
  );

  // ---------- 5. At most three observations ----------
  const notesCard = model.notes.length > 0 && (
    <Card>
      <CardHeader icon="help" title={t('Da sapere')} />
      <View>
        {model.notes.map((note, index) => <NoteRow key={index} first={index === 0} {...describeNote(note)} />)}
      </View>
    </Card>
  );

  function describeNote(note: Note): { icon: IconName; tint: string; title: string; caption: string; right?: ReactNode } {
    const category = (id: string | null) => ({ icon: look(id).icon, tint: look(id).color });
    switch (note.kind) {
      case 'pace':
        return { icon: 'flow', tint: note.ratio > 0 ? color.warning : color.positive, title: t('A questo ritmo spenderai {0}', fmt(note.projected)),
          caption: t('{0} in tutto il periodo prima', fmt(note.previous)), right: <Pill ratio={note.ratio} good="down" /> };
      case 'up':
        return { ...category(note.categoryId), title: t('{0} in aumento', categoryName(note.categoryId)),
          caption: t('{0} invece di {1}', fmt(note.current), fmt(note.previous)), right: <Pill ratio={note.ratio} good="down" /> };
      case 'down':
        return { ...category(note.categoryId), title: t('{0} in calo', categoryName(note.categoryId)),
          caption: t('{0} invece di {1}', fmt(note.current), fmt(note.previous)), right: <Pill ratio={note.ratio} good="down" /> };
      case 'new':
        return { ...category(note.categoryId), title: t('{0}: spesa nuova', categoryName(note.categoryId)),
          caption: t('Niente nel periodo prima'), right: <Amount value={money(note.current)} /> };
      case 'largest':
        return { ...category(note.categoryId), title: t('Spesa più alta'),
          caption: t('{0}, il {1}', note.note || (note.categories ? t('{0} categorie', String(note.categories)) : categoryName(note.categoryId)), shortDate(note.date, language)), right: <Amount value={money(note.amount)} /> };
    }
  }

  // ---------- Tools: planning pages ----------
  const shortcuts = (
    <View style={styles.shortcuts}>
      <Shortcut icon="calendar" tint={color.blue} title={t('Calendario e previsione')} caption={t('Saldo dei prossimi 30 giorni')} href="/forecast" />
      <Shortcut icon="target" tint={color.positive} title={t('Obiettivi e valute')} caption={t('Risparmi, cambi e saldi convertiti')} href="/plan" />
    </View>
  );

  return (
    <>
      {header}
      {!desktop && currencyChip && <View style={styles.phoneChips}>{currencyChip}</View>}
      <SpaceSwitcher spaces={snapshot.spaces} />
      {summary}
      {resolvedSpaceId && (
        <Card>
          <CardHeader icon="people" title={t('Chi ha speso cosa')} action={t('Gestisci spazio')} href="/spaces" />
          {memberBreakdown.length === 0 ? (
            <Text style={type.caption}>{t('Nessuna spesa registrata nei conti di questo spazio.')}</Text>
          ) : memberBreakdown.flatMap(group => group.rows.map(row => (
            <View key={`${row.memberId}-${row.currency}`} style={{ gap: 6 }}>
              <View style={styles.line}>
                <Text style={[type.bodyStrong, { flex: 1 }]} numberOfLines={1}>{row.label ?? t('Non assegnato')}</Text>
                <Amount value={{ currency: row.currency, minorUnits: row.spentMinor }} />
              </View>
              <ProgressBar value={group.totalMinor > 0 ? row.spentMinor / group.totalMinor : 0} tint={color.accent} />
            </View>
          )))}
        </Card>
      )}
      {desktop ? (
        <Columns ratios={[1.6, 1]}>
          {[
            <View key="main" style={styles.column}>{chartCard}{categoriesCard}</View>,
            <View key="side" style={styles.column}>{budgetCard}{notesCard}{shortcuts}</View>,
          ]}
        </Columns>
      ) : (
        <>
          {chartCard}
          {categoriesCard}
          {budgetCard}
          {notesCard}
          {shortcuts}
        </>
      )}
      {budgetSheet}
    </>
  );
}

function capitalize(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function monthLength(month: string) {
  return new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
}

/**
 * One of the three headline figures: a coloured dot and label, the amount, the change and an optional note.
 * A column on desktop (three side by side), a row on phones (label on the left, amount on the right) so long amounts are never cut.
 */
function Figure({ label, tint, value, delta, note, href, layout }: {
  label: string;
  tint: string;
  value: ReactNode;
  delta?: ReactNode;
  note?: string;
  href?: Href;
  layout: 'column' | 'row';
}) {
  const row = layout === 'row';
  const heading = (
    <View style={styles.figureLabel}>
      <View style={[styles.dot, { backgroundColor: tint }]} />
      <Text numberOfLines={1} style={type.label}>{label}</Text>
      {href && <Icon name="forward" size={11} tint={color.textMuted} />}
    </View>
  );
  const details = (
    <>
      {delta}
      {!!note && <Text numberOfLines={2} style={type.caption}>{note}</Text>}
    </>
  );
  const body = (hovered: boolean) => row ? (
    <View style={[styles.figureRow, hovered && styles.figureHover]}>
      <View style={styles.figureRowCopy}>{heading}{details}</View>
      {value}
    </View>
  ) : (
    <View style={[styles.figure, hovered && styles.figureHover]}>{heading}{value}{details}</View>
  );
  const style = row ? undefined : styles.figureDesktop;
  if (!href) return <View style={style}>{body(false)}</View>;
  return (
    <Link href={href} asChild>
      <Pressable accessibilityRole="link" accessibilityLabel={label} style={style}>{({ hovered }) => body(!!hovered)}</Pressable>
    </Link>
  );
}

/** "↑ 12 % vs novembre", green when the change is good (more income, less spending) and red otherwise. */
function Delta({ ratio, good, versus }: { ratio: number | undefined; good: 'up' | 'down'; versus?: string }) {
  const { t } = useLanguage();
  if (ratio === undefined) return <Text numberOfLines={1} style={type.caption}>{t('Prima non c’era niente')}</Text>;
  return (
    <View style={styles.deltaRow}>
      <Pill ratio={ratio} good={good} />
      {!!versus && <Text numberOfLines={1} style={[type.caption, { flexShrink: 1 }]}>{t('vs {0}', versus)}</Text>}
    </View>
  );
}

function Pill({ ratio, good }: { ratio: number; good: 'up' | 'down' }) {
  const flat = Math.round(Math.abs(ratio) * 100) === 0;
  const better = good === 'up' ? ratio > 0 : ratio < 0;
  const tint = flat ? color.textSecondary : better ? color.positive : color.negative;
  return (
    <View style={[styles.pill, { backgroundColor: withAlpha(tint, 0.14) }]}>
      {!flat && <Icon name={ratio > 0 ? 'arrowUp' : 'arrowDown'} size={11} tint={tint} />}
      <Text style={[styles.pillText, { color: tint }]}>{percent(ratio)}</Text>
    </View>
  );
}

function LegendLine({ label, dashed, tint = color.text }: { label: string; dashed?: boolean; tint?: string }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.legendLine, dashed ? styles.legendDashed : { backgroundColor: tint }]} />
      <Text style={type.caption}>{label}</Text>
    </View>
  );
}

function LegendDot({ label, tint }: { label: string; tint: string }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.dot, { backgroundColor: tint }]} />
      <Text style={type.caption}>{label}</Text>
    </View>
  );
}

function NoteRow({ icon, tint, title, caption, right, first }: { icon: IconName; tint: string; title: string; caption: string; right?: ReactNode; first?: boolean }) {
  return (
    <View style={[styles.noteRow, !first && styles.divider]}>
      <IconBadge icon={icon} tint={tint} size={34} />
      <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
        <Text numberOfLines={2} style={type.bodyStrong}>{title}</Text>
        <Text numberOfLines={2} style={type.caption}>{caption}</Text>
      </View>
      {right}
    </View>
  );
}

function Shortcut({ icon, tint, title, caption, href }: { icon: IconName; tint: string; title: string; caption: string; href: Href }) {
  return (
    <Link href={href} asChild>
      <Pressable accessibilityRole="link" accessibilityLabel={title}>
        {({ pressed, hovered }) => (
          <View style={[styles.shortcut, (pressed || hovered) && { backgroundColor: color.surfaceRaised }]}>
            <IconBadge icon={icon} tint={tint} size={36} />
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Text numberOfLines={2} style={type.bodyStrong}>{title}</Text>
              <Text numberOfLines={2} style={type.caption}>{caption}</Text>
            </View>
            <Icon name="forward" size={14} tint={color.textMuted} />
          </View>
        )}
      </Pressable>
    </Link>
  );
}

function BudgetForm({ snapshot, currency, month, initial, onSave, onRemove }: {
  snapshot: LedgerSnapshot;
  currency: CurrencyCode;
  month: string;
  initial: { category: string | null; amount: string; editing: boolean };
  onSave: (limit: Money, category: string | null) => Promise<void>;
  onRemove?: () => Promise<void>;
}) {
  const { t, language } = useLanguage();
  const [amount, setAmount] = useState(initial.amount);
  const [category, setCategory] = useState<string | null>(initial.category);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  async function run(work: () => Promise<void>, failure: string) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (failed) {
      // A limit that cannot be read is the user's to fix; anything else is the archive.
      setError(failed instanceof Error && failed.message === 'invalid' ? t('Inserisci un limite positivo.') : failure);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  return (
    <View style={styles.form}>
      {initial.editing ? (
        <Text style={type.bodyStrong}>{category ? snapshot.categories.find(item => item.id === category)?.name ?? '?' : t('Tutte le spese')}</Text>
      ) : (
        <SelectField label={t('Categoria')} value={category ?? ''} onChange={value => setCategory(value || null)}
          options={categoryOptions(snapshot.categories, { kind: 'expense', all: t('Tutte le spese') })} />
      )}
      <Field label={t('Limite mensile in {0}', currency)} value={amount} onChangeText={setAmount} inputMode="decimal" placeholder="0" autoFocus={!initial.editing} />
      <Text style={type.caption}>{t('Vale da {0} in poi, finché non lo cambi.', monthLabel(month, language))}</Text>
      {!!error && <Text accessibilityRole="alert" style={{ color: color.negative }}>{error}</Text>}
      <View style={styles.formActions}>
        {onRemove && (
          <Confirmed title={t('Rimuovere questo budget?')} body={t('Il limite finisce da questo mese. I mesi passati restano come sono.')} confirmLabel={t('Rimuovi')}
            onConfirm={() => void run(onRemove, t('Impossibile aggiornare i budget. Riprova.'))}>
            {ask => <Button label={t('Rimuovi')} variant="danger" compact disabled={busy} onPress={ask} />}
          </Confirmed>
        )}
        <View style={{ flex: 1 }} />
        <Button label={t('Salva limite')} compact disabled={busy || !amount.trim()} onPress={() => void run(async () => {
          let limit: Money;
          try {
            limit = parseMoney(normalizeAmountInput(amount, language, currency), currency);
            if (limit.minorUnits <= 0) throw new Error('not positive');
          } catch {
            throw new Error('invalid');
          }
          await onSave(limit, category);
        }, t('Impossibile aggiornare i budget. Riprova.'))} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  headerCopy: { flex: 1, minWidth: 0, flexDirection: 'row' },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexShrink: 0 },
  phoneChips: { flexDirection: 'row', marginTop: -space.sm },
  summary: { paddingVertical: space.lg },
  figures: { flexDirection: 'row', alignItems: 'stretch' },
  figuresPhone: { gap: space.sm },
  figureRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.xs, paddingVertical: space.xs, borderRadius: radius.inset },
  figureRowCopy: { flex: 1, minWidth: 0, gap: 4 },
  figure: { gap: 6, paddingHorizontal: space.sm, paddingVertical: space.xs, borderRadius: radius.inset },
  figureHover: { backgroundColor: color.surfaceRaised },
  figureDesktop: { flex: 1, minWidth: 0, paddingHorizontal: space.sm },
  figureDivider: { width: StyleSheet.hairlineWidth, backgroundColor: color.borderStrong, marginVertical: space.xs },
  figureRule: { width: '100%', height: StyleSheet.hairlineWidth, backgroundColor: color.borderStrong },
  figureLabel: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  deltaRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 3, minHeight: 22, paddingHorizontal: 8, borderRadius: radius.pill },
  pillText: { fontFamily: font.semibold, fontSize: 12, fontVariant: ['tabular-nums'] },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, rowGap: 6, alignItems: 'center' },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendLine: { width: 16, height: 3, borderRadius: 2 },
  legendDashed: { backgroundColor: 'transparent', borderTopWidth: 2, borderStyle: 'dashed', borderColor: color.textMuted, height: 0 },
  flowSwitch: { flexDirection: 'row', gap: 4, padding: 3, borderRadius: radius.pill, backgroundColor: color.surfaceRaised },
  flowOption: { minHeight: 28, paddingHorizontal: 12, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  flowOptionSelected: { backgroundColor: color.selected },
  flowText: { fontFamily: font.semibold, fontSize: 12.5, color: color.textSecondary },
  categoryRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 9, paddingHorizontal: 8, marginHorizontal: -8,
    borderRadius: radius.row },
  categoryBody: { flex: 1, minWidth: 0, gap: 6 },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  shareTrack: { flex: 1, height: 6, borderRadius: 3, backgroundColor: color.surfacePressed, overflow: 'hidden' },
  shareFill: { height: '100%', borderRadius: 3 },
  // In a column the track takes the full width with its own height (shareTrack is sized for a row).
  tagTrack: { width: '100%', height: 6, borderRadius: 3, backgroundColor: color.surfacePressed, overflow: 'hidden' },
  shareText: { width: 40, textAlign: 'right', fontFamily: font.medium, fontSize: 12, color: color.textSecondary, fontVariant: ['tabular-nums'] },
  more: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 44, marginTop: space.xs },
  flipped: { transform: [{ rotate: '180deg' }] },
  moreText: { fontFamily: font.medium, fontSize: 13, color: color.textSecondary },
  budgetEmpty: { gap: space.md, alignItems: 'flex-start' },
  noteRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 10 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.borderStrong },
  column: { gap: space.lg },
  shortcuts: { gap: space.md },
  shortcut: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: 14, borderRadius: radius.card,
    backgroundColor: color.surface, borderWidth: 1, borderColor: color.border },
  form: { gap: space.md },
  formActions: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.xs },
});
