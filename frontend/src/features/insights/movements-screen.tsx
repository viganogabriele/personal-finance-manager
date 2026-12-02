import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, ScrollView, StyleSheet, Text, View } from 'react-native';

import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import type { Movement } from '@/domain/ledger/ledger';
import { currencyDecimals } from '@/domain/ledger/money';
import type { CurrencyCode } from '@/domain/ledger/money';
import { expenseOutcomes, ownShareMovements } from '@/domain/ledger/reimbursements';
import type { Reimbursements } from '@/domain/ledger/reimbursements';
import type { LedgerArchive } from '@/features/local-ledger/archive';
import { categoryLook } from '@/features/categories/appearance';
import { today } from '@/features/local-ledger/presentation';
import { type LedgerSnapshot, useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { personColor } from '@/features/preferences/person-appearance';
import { useLanguage } from '@/i18n/use-language';
import { Bars } from '@/ui/charts';
import {
  Amount, Button, Card, CardHeader, ChoiceRow, Chip, EmptyState, IconButton, PageHeader, PersonAvatar, Screen, SearchField, Sheet, useLayout,
} from '@/ui/components';
import { showToast } from '@/ui/toast';
import { DatePicker } from '@/ui/date-picker';
import { dayLabel, monthLabel, numericDate, shiftDay, shiftMonth } from '@/ui/format';
import { color, font, space, type } from '@/ui/theme';

import { MovementDetail } from './movement-detail';
import { MovementListRow } from './movement-list-row';
import { dayNets, expensesCovered, filterEntries, listTotals, refundStatus } from './movement-list';
import type { MovementKind } from './movement-list';

import { accountAppearance, lookups } from './rows';
import { dailyFlow, inPeriod, monthPeriod, primaryCurrency } from './summary';
import type { Period } from './summary';

type Kind = MovementKind;
type Picker = 'period' | 'kind' | 'account' | 'category' | 'person' | 'currency';
const noReimbursements: Reimbursements = { people: [], shares: [], receipts: [] };
const maxBarDays = 62;
const periodModes = [
  ['day', 'Giorno'], ['week', 'Settimana'], ['month', 'Mese'], ['year', 'Anno'],
  ['range', 'Intervallo'], ['all', 'Tutti i periodi'],
] as const;
type PeriodMode = typeof periodModes[number][0];
const periodNavigation = {
  day: ['Giorno precedente', 'Giorno successivo'],
  week: ['Settimana precedente', 'Settimana successiva'],
  month: ['Mese precedente', 'Mese successivo'],
  year: ['Anno precedente', 'Anno successivo'],
} as const;

function visiblePeriod(mode: PeriodMode, date: string, range: Period): Period | null {
  switch (mode) {
    case 'day': return { from: date, to: date };
    case 'week': {
      const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
      const from = shiftDay(date, -((weekday + 6) % 7));
      const to = shiftDay(from, 6);
      return { from: from < '0001-01-01' ? '0001-01-01' : from, to: to.startsWith('+') ? '9999-12-31' : to };
    }
    case 'month': return monthPeriod(date.slice(0, 7));
    case 'year': return { from: `${date.slice(0, 4)}-01-01`, to: `${date.slice(0, 4)}-12-31` };
    case 'range': return range;
    case 'all': return null;
  }
}

export default function MovementsScreen() {
  const { t } = useLanguage();
  const { state, retry } = useLocalSnapshot();
  if (state.status !== 'ready') {
    return (
      <Screen>
        <PageHeader title={t('Movimenti')} />
        <Card>
          <EmptyState icon="list" title={t(state.status === 'loading' ? 'Apertura archivio…' : 'Impossibile aprire l’archivio locale.')}
            action={state.status === 'error' ? <Button label={t('Riprova')} variant="secondary" onPress={retry} /> : undefined} />
        </Card>
      </Screen>
    );
  }
  return <Movements snapshot={state.snapshot} archive={state.archive} />;
}

function Movements({ snapshot, archive }: { snapshot: LedgerSnapshot; archive: LedgerArchive }) {
  const { t, language } = useLanguage();
  const { desktop } = useLayout();
  const router = useRouter();
  const params = useLocalSearchParams<{ kind?: string; period?: string; currency?: string; category?: string; account?: string; basis?: string }>();
  const personal = params.basis === 'personal';
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<Kind>('');
  const [periodMode, setPeriodMode] = useState<PeriodMode>('month');
  const [anchor, setAnchor] = useState(today);
  const [range, setRange] = useState(() => monthPeriod(today().slice(0, 7)));
  const [picker, setPicker] = useState<Picker | null>(null);
  const [selectedId, setSelectedId] = useState<string>();
  const [accountId, setAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [personId, setPersonId] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode | ''>('');
  const [day, setDay] = useState('');
  const [busy, setBusy] = useState(false);

  // Links from Home, Analysis and Accounts set filters through the route: apply them whenever they change.
  const paramsKey = JSON.stringify([params.kind, params.period, params.category, params.account, params.currency, params.basis]);
  const [appliedParams, setAppliedParams] = useState<string>();
  if (appliedParams !== paramsKey) {
    setAppliedParams(paramsKey);
    if (params.kind !== undefined) setKind((['expense', 'income', 'transfer'].includes(params.kind) ? params.kind : '') as Kind);
    if (params.period !== undefined) {
      try {
        setAnchor(parseAccountingDate(`${params.period}-01`));
        setPeriodMode('month');
      } catch {
        setPeriodMode('all');
      }
    }
    if (params.category !== undefined) setCategoryId(params.category);
    if (params.account !== undefined) setAccountId(params.account);
    if (params.currency !== undefined) setCurrency(Object.hasOwn(currencyDecimals, params.currency) ? params.currency as CurrencyCode : '');
    if (params.basis === 'gross' || params.basis === 'personal') {
      setAccountId(params.account ?? '');
      setQuery('');
    }
  }

  const lookup = useMemo(() => lookups(snapshot), [snapshot]);
  const period = useMemo(() => visiblePeriod(periodMode, anchor, range), [periodMode, anchor, range]);
  const term = query.trim().toLocaleLowerCase('it-IT');
  // A day picked on the bars only counts while it is inside the visible period.
  const dayFilter = day && (!period || inPeriod(day, period)) ? day : '';
  const base = useMemo(() => filterEntries(snapshot.entries, { kind, period, day: '', accountId, categoryId, personId, currency, term },
    lookup, snapshot.reimbursements), [snapshot.entries, snapshot.reimbursements, kind, period, accountId, categoryId, personId, currency, term, lookup]);
  const baseReport = useMemo(() => {
    if (!personal) return base;
    const projection = new Map(ownShareMovements(base.map(entry => entry.movement), snapshot.reimbursements)
      .map(movement => [movement.id, movement]));
    return base.flatMap(entry => {
      const movement = projection.get(entry.movement.id);
      return movement ? [{ ...entry, movement }] : [];
    });
  }, [base, personal, snapshot.reimbursements]);
  const reportEntries = useMemo(() => dayFilter ? baseReport.filter(entry => entry.movement.date === dayFilter) : baseReport, [baseReport, dayFilter]);
  const outcomes = useMemo(() => expenseOutcomes(snapshot.entries.map(entry => entry.movement), snapshot.reimbursements),
    [snapshot.entries, snapshot.reimbursements]);

  const selectedAccount = lookup.accounts.get(accountId);
  const selectedPerson = snapshot.reimbursements.people.find(person => person.id === personId);
  const selectedRow = desktop ? reportEntries.find(row => row.movement.id === selectedId) ?? reportEntries[0] : undefined;
  const selected = selectedRow ? base.find(row => row.movement.id === selectedRow.movement.id) : undefined;
  const currencies = [...new Set([...snapshot.accounts.map(account => account.currency), ...(currency ? [currency] : [])])].sort();
  const movements = useMemo(() => reportEntries.map(row => row.movement), [reportEntries]);
  const aggregate = useMemo(() => {
    const used = new Set<CurrencyCode>();
    for (const movement of movements) if (movement.type === 'income' || movement.type === 'expense') used.add(movement.amount.currency);
    const codes = currency ? [currency] : selectedAccount ? [selectedAccount.currency] :
      used.size ? [...used].sort() : [primaryCurrency(snapshot.accounts)];
    // Reports already shrunk to "di tasca tua" must not subtract the refunds a second time.
    const reimbursements = personal ? noReimbursements : snapshot.reimbursements;
    return { days: dayNets(movements), codes, totals: codes.map(code => ({ code, ...listTotals(movements, reimbursements, code) })) };
  }, [movements, selectedAccount, currency, snapshot.accounts, snapshot.reimbursements, personal]);
  const bars = useMemo(() => {
    if (!period || (Date.parse(`${period.to}T00:00:00Z`) - Date.parse(`${period.from}T00:00:00Z`)) / 86_400_000 >= maxBarDays) return undefined;
    return dailyFlow(baseReport.map(row => row.movement), period, aggregate.codes[0]).map(point => ({
      key: point.date, label: String(Number(point.date.slice(8))), primary: Number(point.expense),
    }));
  }, [baseReport, period, aggregate.codes]);
  const sections = useMemo(() => {
    const groups: { date: string; rows: typeof reportEntries }[] = [];
    for (const row of reportEntries) {
      const last = groups[groups.length - 1];
      if (last?.date === row.movement.date) last.rows.push(row);
      else groups.push({ date: row.movement.date, rows: [row] });
    }
    return groups;
  }, [reportEntries]);
  const filtersActive = Boolean(kind || accountId || categoryId || personId || currency || term || personal);

  function reset() {
    setKind(''); setAccountId(''); setCategoryId(''); setPersonId(''); setCurrency(''); setQuery(''); setDay('');
    if (personal) router.setParams({ basis: undefined });
  }

  function movePeriod(delta: number) {
    try {
      const date = periodMode === 'day' || periodMode === 'week'
        ? shiftDay(anchor, delta * (periodMode === 'week' ? 7 : 1))
        : `${shiftMonth(anchor.slice(0, 7), delta * (periodMode === 'year' ? 12 : 1))}-01`;
      setAnchor(parseAccountingDate(date));
    } catch {
      // The ledger date range ends at years 0001 and 9999.
    }
  }

  function selectPeriod(mode: PeriodMode) {
    if (mode === 'range' && mode !== periodMode) {
      setRange(period ?? monthPeriod(anchor.slice(0, 7)));
    }
    if (periodMode === 'range' && mode !== 'range') setAnchor(range.from);
    setPeriodMode(mode);
    if (mode !== 'range' && mode !== 'day') setPicker(null);
  }

  async function remove(row: NonNullable<typeof selected>) {
    setBusy(true);
    try {
      await archive.deleteMovement(row.movement.id, row.revision, snapshot.generation);
    } catch {
      showToast(t('Impossibile eliminare il movimento. Potrebbe essere stato modificato o collegato.'));
    } finally {
      setBusy(false);
    }
  }

  const dateLabel = (date: string) => numericDate(new Date(`${date}T00:00:00Z`), language);
  const periodLabel = !period ? t('Tutti i periodi') : periodMode === 'month' ? monthLabel(anchor.slice(0, 7), language)
    : periodMode === 'year' ? anchor.slice(0, 4) : period.from === period.to ? dateLabel(period.from)
      : `${dateLabel(period.from)} – ${dateLabel(period.to)}`;
  const navigation = periodMode === 'range' || periodMode === 'all' ? undefined : periodNavigation[periodMode];
  const filterCategory = categoryId === 'none' ? t('Senza categoria') : lookup.categories.get(categoryId)?.name;
  const kindLabels: Record<Exclude<Kind, ''>, string> = { expense: 'Spese', income: 'Entrate', transfer: 'Trasferimenti' };
  const todayDate = today();

  const chipItems = (
    <>
      {navigation && <IconButton icon="back" label={t(navigation[0])} onPress={() => movePeriod(-1)} />}
      <Chip label={periodLabel} icon="calendar" selected onPress={() => setPicker('period')} />
      {navigation && <IconButton icon="forward" label={t(navigation[1])} onPress={() => movePeriod(1)} />}
      <Chip label={kind ? t(kindLabels[kind]) : t('Tipo')} selected={!!kind} onPress={() => setPicker('kind')} />
      <Chip label={selectedAccount?.name ?? t('Conto')} selected={!!selectedAccount} onPress={() => setPicker('account')} />
      {kind !== 'transfer' && <Chip label={filterCategory ?? t('Categoria')} selected={!!categoryId} onPress={() => setPicker('category')} />}
      {snapshot.reimbursements.people.length > 0 && (
        <Chip label={selectedPerson?.name ?? t('Persona')} selected={!!personId} onPress={() => setPicker('person')} />
      )}
      {currencies.length > 1 && <Chip label={currency || t('Valuta')} selected={!!currency} onPress={() => setPicker('currency')} />}
      {!!dayFilter && <Chip label={dayLabel(dayFilter, language)} icon="close" selected onPress={() => setDay('')} />}
      {personal && <Chip label={t('Quota personale')} icon="close" selected onPress={() => router.setParams({ basis: undefined })} />}
      {filtersActive && <Chip label={t('Azzera filtri')} icon="close" onPress={reset} />}
    </>
  );
  const chipRow = desktop
    ? <View style={styles.wrap}>{chipItems}</View>
    : <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>{chipItems}</ScrollView>;

  const summary = (
    <Card>
      {aggregate.totals.map(({ code, income, expense, refunds }) => (
        <View key={code} style={[styles.summary, (income > 999999999n || expense > 999999999n) && styles.largeSummary]}>
          <SummaryItem label={t('Uscite')} value={<Amount value={{ currency: code, minorUnits: -expense }} size={desktop ? 17 : 15} signed />} />
          <SummaryItem label={t(personal ? 'Entrate al netto dei rimborsi' : 'Entrate')}
            value={<Amount value={{ currency: code, minorUnits: income }} size={desktop ? 17 : 15} signed tone="positive" />} />
          {!personal && <SummaryItem label={t('Rimborsi')} value={<Amount value={{ currency: code, minorUnits: refunds }} size={desktop ? 17 : 15} signed tone="positive" />} />}
        </View>
      ))}
      {bars && (
        <View style={{ gap: space.xs }}>
          <Bars points={bars} height={44} primaryColor={color.textSecondary} selected={dayFilter || undefined}
            onSelect={key => setDay(dayFilter === key ? '' : key)} />
          <Text style={[type.caption, { textAlign: 'center' }]}>{t('Tocca un giorno per filtrarlo')}</Text>
        </View>
      )}
      <View style={styles.summaryFooter}>
        <Text style={type.caption}>{reportEntries.length === 1 ? t('1 movimento') : t('{0} movimenti', reportEntries.length)}</Text>
        <View style={{ alignItems: 'flex-end' }}>
          {aggregate.totals.map(({ code, net }) => (
            <View key={code} style={styles.net}>
              <Text style={type.caption}>{t('Netto')}</Text>
              <Amount value={{ currency: code, minorUnits: net }} size={13} signed tone="auto" />
            </View>
          ))}
        </View>
      </View>
    </Card>
  );

  const periodSheet = (
    <>
      <View style={styles.wrap}>
        {periodModes.map(([mode, label]) => (
          <Chip key={mode} label={t(label)} selected={mode === periodMode} onPress={() => selectPeriod(mode)} />
        ))}
      </View>
      {periodMode !== 'month' || anchor.slice(0, 7) !== today().slice(0, 7) ? (
        <Button label={t('Questo mese')} variant="secondary" compact onPress={() => {
          setAnchor(today());
          setPeriodMode('month');
          setPicker(null);
        }} />
      ) : null}
      {periodMode === 'day' && <DatePicker label={t('Data del periodo')} value={anchor} onChange={setAnchor} />}
      {periodMode === 'range' && (
        <>
          <Text style={type.label}>{t('Data iniziale')}</Text>
          <DatePicker label={t('Data iniziale')} value={range.from}
            onChange={from => setRange({ from, to: from > range.to ? from : range.to })} />
          <Text style={type.label}>{t('Data finale')}</Text>
          <DatePicker label={t('Data finale')} value={range.to}
            onChange={to => setRange({ from: to < range.from ? to : range.from, to })} />
        </>
      )}
      {(periodMode === 'day' || periodMode === 'range') &&
        <Button label={t('Chiudi selettore periodo')} variant="secondary" compact onPress={() => setPicker(null)} />}
    </>
  );
  const pick = (apply: () => void) => () => { apply(); setPicker(null); };
  const pickerRows = {
    kind: (
      <>
        {([['', 'Tutti'], ['expense', 'Spese'], ['income', 'Entrate'], ['transfer', 'Trasferimenti']] as const).map(([value, label]) => (
          <ChoiceRow key={value || 'all'} title={t(label)} selected={kind === value} onPress={pick(() => {
            setKind(value);
            if (value === 'transfer' || (value && lookup.categories.get(categoryId)?.type && lookup.categories.get(categoryId)?.type !== value)) {
              setCategoryId('');
            }
          })} />
        ))}
      </>
    ),
    account: (
      <>
        <ChoiceRow title={t('Tutti i conti')} selected={!accountId} onPress={pick(() => setAccountId(''))} />
        {snapshot.accounts.filter(account => !account.archived || account.id === accountId).map(account => {
          const look = accountAppearance(account);
          return <ChoiceRow key={account.id} title={account.name} subtitle={account.currency} icon={look.icon} tint={look.color}
            selected={accountId === account.id} onPress={pick(() => {
              setAccountId(account.id);
              if (currency && currency !== account.currency) setCurrency('');
            })} />;
        })}
      </>
    ),
    category: (
      <>
        <ChoiceRow title={t('Tutte le categorie')} selected={!categoryId} onPress={pick(() => setCategoryId(''))} />
        <ChoiceRow title={t('Senza categoria')} selected={categoryId === 'none'} onPress={pick(() => setCategoryId('none'))} />
        {snapshot.categories.filter(item => !kind || kind === item.type).map(item => {
          const look = categoryLook(item);
          return <ChoiceRow key={item.id} title={item.name} icon={look.icon} tint={look.color}
            selected={categoryId === item.id} onPress={pick(() => setCategoryId(item.id))} />;
        })}
      </>
    ),
    person: (
      <>
        <ChoiceRow title={t('Tutte le persone')} selected={!personId} onPress={pick(() => setPersonId(''))} />
        {snapshot.reimbursements.people.map(person => (
          <ChoiceRow key={person.id} title={person.name} selected={personId === person.id} onPress={pick(() => setPersonId(person.id))}
            leading={<PersonAvatar name={person.name} tint={personColor(person)} size={34} />} />
        ))}
      </>
    ),
    currency: (
      <>
        <ChoiceRow title={t('Tutte le valute')} selected={!currency} onPress={pick(() => setCurrency(''))} />
        {currencies.filter(code => !selectedAccount || selectedAccount.currency === code || currency === code).map(code => (
          <ChoiceRow key={code} title={code} selected={currency === code} onPress={pick(() => setCurrency(code))} />
        ))}
      </>
    ),
  };
  const pickerTitles: Record<Picker, string> = {
    period: 'Periodo', kind: 'Tipo', account: 'Conto', category: 'Categoria', person: 'Persona', currency: 'Valuta',
  };
  const sheet = (
    <Sheet visible={picker !== null} onClose={() => setPicker(null)} title={picker ? t(pickerTitles[picker]) : undefined}>
      {picker === 'period' ? <View style={{ gap: space.md }}>{periodSheet}</View> : picker && (
        <ScrollView style={{ maxHeight: 440 }} contentContainerStyle={{ gap: space.xs }}>{pickerRows[picker]}</ScrollView>
      )}
    </Sheet>
  );

  const header = (
    <PageHeader title={t('Movimenti')} actions={desktop ? (
      <View style={{ width: 320 }}>
        <SearchField value={query} onChangeText={setQuery} placeholder={t('Cerca per nota, categoria, conto o tag')} accessibilityLabel={t('Cerca movimenti')} />
      </View>
    ) : undefined} />
  );
  const search = !desktop && (
    <SearchField value={query} onChangeText={setQuery} placeholder={t('Cerca per nota, categoria, conto o tag')} accessibilityLabel={t('Cerca movimenti')} />
  );

  const list = (
    <FlatList
      style={{ flex: desktop ? 1.7 : 1, minWidth: 0 }}
      contentContainerStyle={{ paddingBottom: desktop ? space.xxl : 120, gap: space.md }}
      keyboardShouldPersistTaps="handled"
      data={sections}
      keyExtractor={section => section.date}
      ListHeaderComponent={(
        <View style={{ gap: space.md }}>
          {!desktop && header}
          {search}
          {chipRow}
          {summary}
        </View>
      )}
      ListEmptyComponent={<Card><EmptyState icon="search" title={t('Nessun movimento trovato')}
        body={filtersActive || dayFilter ? t('Prova a togliere qualche filtro o a cambiare periodo.') : t('Registra una spesa con il pulsante +.')} /></Card>}
      renderItem={({ item: section }) => (
        <View style={{ gap: space.xs }}>
          <View style={styles.dayHeader}>
            <Text style={styles.dayLabel}>
              {section.date === todayDate ? `${t('Oggi')} · ` : section.date === shiftDay(todayDate, -1) ? `${t('Ieri')} · ` : ''}{dayLabel(section.date, language)}
            </Text>
            <View style={{ alignItems: 'flex-end' }}>
              {Array.from(aggregate.days.get(section.date) ?? []).map(([code, minorUnits]) => (
                <Amount key={code} value={{ currency: code, minorUnits }} size={13} signed style={{ color: color.textSecondary }} />
              ))}
            </View>
          </View>
          <Card padded={false} style={styles.dayCard}>
            {section.rows.map(({ movement, tag }, index) => (
              <MovementListRow key={movement.id} movement={movement} tag={tag} lookup={lookup} first={index === 0}
                status={movement.type === 'expense' ? refundStatus(movement.id, outcomes, snapshot.reimbursements) : null}
                covers={movement.type === 'income' ? expensesCovered(movement.id, snapshot.reimbursements) : 0}
                accountId={selectedAccount?.id}
                selected={desktop ? selectedRow?.movement.id === movement.id : undefined}
                onSelect={desktop ? () => setSelectedId(movement.id) : undefined} />
            ))}
          </Card>
        </View>
      )}
    />
  );
  if (!desktop) return <Screen scroll={false}>{list}{sheet}</Screen>;
  return (
    <Screen scroll={false}>
      {header}
      <View style={{ flex: 1, flexDirection: 'row', gap: space.lg }}>
        {list}
        <ScrollView style={{ flex: 1, minWidth: 0 }} contentContainerStyle={{ gap: space.md, paddingBottom: space.xxl }}>
          {selected ? (
            <MovementDetail key={selected.movement.id} movement={selected.movement} tag={selected.tag} lookup={lookup}
              outcome={outcomes.get(selected.movement.id)} reimbursements={snapshot.reimbursements} busy={busy}
              onDelete={() => void remove(selected)} />
          ) : (
            <Card><EmptyState icon="list" title={t('Seleziona un movimento')}
              body={t('Toccalo per vedere i dettagli, modificarlo o duplicarlo.')} /></Card>
          )}
          <Button label={t('Modifica in blocco e riconciliazione')} variant="secondary" icon="edit" href="/archive" />
        </ScrollView>
      </View>
      {sheet}
    </Screen>
  );
}

function SummaryItem({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <View style={{ flex: 1, gap: 4 }}>
      <Text style={type.label}>{label}</Text>
      {value}
    </View>
  );
}

const styles = StyleSheet.create({
  summary: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  largeSummary: { flexDirection: 'column', alignItems: 'stretch' },
  summaryFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12 },
  net: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  chips: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingRight: space.lg },
  dayHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 4 },
  dayLabel: { fontFamily: font.semibold, fontSize: 12, letterSpacing: 0.4, color: color.textSecondary, textTransform: 'uppercase' },
  dayCard: { gap: 0, overflow: 'hidden' },
});
