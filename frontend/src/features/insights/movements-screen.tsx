import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, ScrollView, StyleSheet, Text, View } from 'react-native';

import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import type { Movement } from '@/domain/ledger/ledger';
import { currencyDecimals } from '@/domain/ledger/money';
import type { CurrencyCode } from '@/domain/ledger/money';
import { personalCashFlowMovements } from '@/domain/ledger/reimbursements';
import { categoryLook } from '@/features/categories/appearance';
import { today } from '@/features/local-ledger/presentation';
import { type LedgerSnapshot, useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { useLanguage } from '@/i18n/use-language';
import {
  Amount, Button, Card, CardHeader, Chip, EmptyState, IconButton, ListRow, PageHeader, Screen, SearchField, useLayout,
} from '@/ui/components';
import { DatePicker } from '@/ui/date-picker';
import { dayLabel, monthLabel, numericDate, shiftDay, shiftMonth } from '@/ui/format';
import { color, font, space, type } from '@/ui/theme';

import { accountAppearance, lookups, MovementRow, movementVisual } from './rows';
import type { Lookups } from './rows';
import { flowTotals, inPeriod, monthPeriod, primaryCurrency } from './summary';
import type { Period } from './summary';

type Kind = '' | 'expense' | 'income' | 'transfer';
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
  return <Movements snapshot={state.snapshot} />;
}

function matchesCategory(movement: Movement, categoryId: string) {
  if (!categoryId) return true;
  if (movement.type !== 'expense' && movement.type !== 'income') return false;
  return categoryId === 'none' ? !movement.categoryId : movement.categoryId === categoryId;
}

function Movements({ snapshot }: { snapshot: LedgerSnapshot }) {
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
  const [periodOpen, setPeriodOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string>();
  const [accountId, setAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode | ''>('');
  const [filtersOpen, setFiltersOpen] = useState(false);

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
  const filtered = useMemo(() => snapshot.entries.filter(({ movement, tag }) => {
    if (kind && movement.type !== kind) return false;
    if (period && !inPeriod(movement.date, period)) return false;
    if (accountId && (movement.type === 'transfer'
      ? movement.fromAccountId !== accountId && movement.toAccountId !== accountId
      : movement.accountId !== accountId)) return false;
    if (!matchesCategory(movement, categoryId)) return false;
    if (currency) {
      const value = movement.type === 'transfer' ? movement.fromAmount : movement.amount;
      if (movement.type !== 'transfer') {
        if (value.currency !== currency) return false;
      } else if (accountId === movement.toAccountId ? movement.toAmount.currency !== currency
        : accountId === movement.fromAccountId ? value.currency !== currency
        : value.currency !== currency && movement.toAmount.currency !== currency) return false;
    }
    if (!term) return true;
    const category = (movement.type === 'expense' || movement.type === 'income') && movement.categoryId
      ? lookup.categories.get(movement.categoryId)?.name : '';
    const accounts = movement.type === 'transfer'
      ? [lookup.accounts.get(movement.fromAccountId)?.name, lookup.accounts.get(movement.toAccountId)?.name]
      : [lookup.accounts.get(movement.accountId)?.name];
    return [movement.note, tag, category, ...accounts].some(value => (value ?? '').toLocaleLowerCase('it-IT').includes(term));
  }).sort((a, b) => b.movement.date.localeCompare(a.movement.date)), [snapshot.entries, kind, period, accountId, categoryId, currency, term, lookup]);
  const reportEntries = useMemo(() => {
    if (!personal) return filtered;
    const projection = new Map(personalCashFlowMovements(filtered.map(entry => entry.movement), snapshot.reimbursements)
      .map(movement => [movement.id, movement]));
    return filtered.flatMap(entry => {
      const movement = projection.get(entry.movement.id);
      return movement ? [{ ...entry, movement }] : [];
    });
  }, [filtered, personal, snapshot.reimbursements]);

  const selectedAccount = lookup.accounts.get(accountId);
  const selected = desktop && selectedId && reportEntries.some(row => row.movement.id === selectedId)
    ? filtered.find(row => row.movement.id === selectedId) : undefined;
  const currencies = [...new Set([...snapshot.accounts.map(account => account.currency), ...(currency ? [currency] : [])])].sort();
  const movements = useMemo(() => reportEntries.map(row => row.movement), [reportEntries]);
  const aggregate = useMemo(() => {
    const days = new Map<string, Map<CurrencyCode, bigint>>();
    const usedCurrencies = new Set<CurrencyCode>();
    for (const movement of movements) {
      if (movement.type !== 'income' && movement.type !== 'expense') continue;
      const { currency: code, minorUnits } = movement.amount;
      usedCurrencies.add(code);
      const totals = days.get(movement.date) ?? new Map<CurrencyCode, bigint>();
      days.set(movement.date, totals);
      totals.set(code, (totals.get(code) ?? 0n) + BigInt(minorUnits) * (movement.type === 'expense' ? -1n : 1n));
    }
    const codes = currency ? [currency] : selectedAccount ? [selectedAccount.currency] :
      usedCurrencies.size ? [...usedCurrencies].sort() : [primaryCurrency(snapshot.accounts)];
    return { days, totals: codes.map(code => ({ code, ...flowTotals(movements, null, code) })) };
  }, [movements, selectedAccount, currency, snapshot.accounts]);
  const filtersActive = Boolean(kind || accountId || categoryId || currency || term || personal);

  function reset() {
    setKind(''); setAccountId(''); setCategoryId(''); setCurrency(''); setQuery('');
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
    if (mode !== 'range' && mode !== 'day') setPeriodOpen(false);
  }

  const dateLabel = (date: string) => numericDate(new Date(`${date}T00:00:00Z`), language);
  const periodLabel = !period ? t('Tutti i periodi') : periodMode === 'month' ? monthLabel(anchor.slice(0, 7), language)
    : periodMode === 'year' ? anchor.slice(0, 4) : period.from === period.to ? dateLabel(period.from)
      : `${dateLabel(period.from)} – ${dateLabel(period.to)}`;
  const navigation = periodMode === 'range' || periodMode === 'all' ? undefined : periodNavigation[periodMode];

  const periodPicker = periodOpen && (
    <Card>
      <CardHeader icon="calendar" title={t('Periodo')} />
      <View style={styles.wrap}>
        {periodModes.map(([mode, label]) => (
          <Chip key={mode} label={t(label)} selected={mode === periodMode} onPress={() => selectPeriod(mode)} />
        ))}
      </View>
      {periodMode !== 'month' || anchor.slice(0, 7) !== today().slice(0, 7) ? (
        <Button label={t('Questo mese')} variant="secondary" compact onPress={() => {
          setAnchor(today());
          setPeriodMode('month');
          setPeriodOpen(false);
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
        <Button label={t('Chiudi selettore periodo')} variant="secondary" compact onPress={() => setPeriodOpen(false)} />}
    </Card>
  );

  const summary = (
    <Card>
      {personal && <View style={styles.wrap}>
        <Chip label={t('Quota personale')} icon="close" selected onPress={() => router.setParams({ basis: undefined })} />
      </View>}
      {aggregate.totals.map(({ code, income, expense, net }) => (
        <View key={code} style={[styles.summary, (income.minorUnits > 999999999n || expense.minorUnits > 999999999n) && styles.largeSummary]}>
          <SummaryItem label={t(personal ? 'Entrate al netto dei rimborsi' : 'Entrate')} value={<Amount value={income} size={17} />} />
          <SummaryItem label={t('Uscite')} value={<Amount value={expense} size={17} />} />
          <SummaryItem label={t('Netto')} value={<Amount value={net} size={17} signed tone="auto" />} />
        </View>
      ))}
      <Text style={type.caption}>{reportEntries.length === 1 ? t('1 movimento') : t('{0} movimenti', reportEntries.length)}</Text>
    </Card>
  );

  const typeChips = (
    <>
      {([['', 'Tutti'], ['expense', 'Spese'], ['income', 'Entrate'], ['transfer', 'Trasferimenti']] as const).map(([value, label]) => (
        <Chip key={value || 'all'} label={t(label)} selected={kind === value} onPress={() => {
          setKind(value);
          if (value === 'transfer' || (value && lookup.categories.get(categoryId)?.type && lookup.categories.get(categoryId)?.type !== value)) {
            setCategoryId('');
          }
        }} />
      ))}
    </>
  );
  const accountChips = snapshot.accounts.filter(account => !account.archived || account.id === accountId).map(account => {
    const look = accountAppearance(account);
    return <Chip key={account.id} label={account.name} icon={look.icon} tint={look.color} selected={accountId === account.id}
      onPress={() => { setAccountId(accountId === account.id ? '' : account.id); if (currency && currency !== account.currency) setCurrency(''); }} />;
  });
  const categoryChips = snapshot.categories.filter(item => !kind || kind === item.type).map(item => {
    const look = categoryLook(item);
    return <Chip key={item.id} label={item.name} icon={look.icon} tint={look.color} selected={categoryId === item.id}
      onPress={() => setCategoryId(categoryId === item.id ? '' : item.id)} />;
  });

  const filters = (
    <Card>
      <Text style={type.label}>{t('Tipo')}</Text>
      <View style={styles.wrap}>{typeChips}</View>
      {accountChips.length > 0 && <><Text style={type.label}>{t('Conto')}</Text><View style={styles.wrap}>{accountChips}</View></>}
      {kind !== 'transfer' && <><Text style={type.label}>{t('Categoria')}</Text><View style={styles.wrap}>
        <Chip label={t('Senza categoria')} selected={categoryId === 'none'} onPress={() => setCategoryId(categoryId === 'none' ? '' : 'none')} />
        {categoryChips}
      </View></>}
      <Text style={type.label}>{t('Valuta')}</Text>
      <View style={styles.wrap}>
        {currencies.filter(code => !selectedAccount || selectedAccount.currency === code || currency === code).map(code =>
          <Chip key={code} label={code} selected={currency === code} onPress={() => setCurrency(currency === code ? '' : code)} />)}
      </View>
      {filtersActive && <Button label={t('Azzera filtri')} variant="ghost" compact onPress={reset} />}
    </Card>
  );

  const header = (
    <PageHeader title={t('Movimenti')} subtitle={periodLabel} actions={(
      <>
        {navigation && <IconButton icon="back" label={t(navigation[0])} onPress={() => movePeriod(-1)} />}
        <Chip label={t('Periodo')} icon="calendar" selected={periodOpen} onPress={() => setPeriodOpen(!periodOpen)} />
        {navigation && <IconButton icon="forward" label={t(navigation[1])} onPress={() => movePeriod(1)} />}
      </>
    )} />
  );

  const search = (
    <SearchField value={query} onChangeText={setQuery} placeholder={t('Cerca per nota, categoria, conto o tag')} accessibilityLabel={t('Cerca movimenti')} />
  );
  const filterCategory = categoryId === 'none' ? t('Senza categoria') : lookup.categories.get(categoryId)?.name;
  const list = (
    <FlatList
      style={{ flex: desktop ? 1.7 : 1, minWidth: 0 }}
      contentContainerStyle={{ paddingBottom: desktop ? space.xxl : 120, gap: space.sm }}
      keyboardShouldPersistTaps="handled"
      data={reportEntries}
      keyExtractor={({ movement }) => movement.id}
      ListHeaderComponent={desktop ? search : (
        <View style={{ gap: space.md }}>
          {header}
          {periodPicker}
          {search}
          <View style={styles.wrap}>
            <Chip label={t('Filtri')} selected={filtersOpen} onPress={() => setFiltersOpen(!filtersOpen)} />
            {!filtersOpen && selectedAccount && <Chip label={selectedAccount.name} icon="close" selected onPress={() => setAccountId('')} />}
            {!filtersOpen && !!currency && <Chip label={currency} icon="close" selected onPress={() => setCurrency('')} />}
            {!filtersOpen && !!filterCategory && <Chip label={filterCategory} icon="close" selected onPress={() => setCategoryId('')} />}
          </View>
          {filtersOpen && filters}
          {summary}
        </View>
      )}
      ListEmptyComponent={<Card><EmptyState icon="search" title={t('Nessun movimento trovato')}
        body={filtersActive ? t('Prova a togliere qualche filtro o a cambiare periodo.') : t('Registra una spesa con il pulsante +.')} /></Card>}
      renderItem={({ item: { movement }, index }) => (
        <View style={{ gap: space.xs }}>
          {reportEntries[index - 1]?.movement.date !== movement.date && (
            <View style={styles.dayHeader}>
              <Text style={styles.dayLabel}>{dayLabel(movement.date, language)}</Text>
              <View style={{ alignItems: 'flex-end' }}>
                {Array.from(aggregate.days.get(movement.date) ?? []).map(([code, minorUnits]) => (
                  <Amount key={code} value={{ currency: code, minorUnits }} size={13} signed style={{ color: color.textSecondary }} />
                ))}
              </View>
            </View>
          )}
          <MovementRow movement={movement} lookup={lookup} showDate={false} accountId={selectedAccount?.id}
            selected={desktop ? selected?.movement.id === movement.id : undefined}
            onSelect={desktop ? () => setSelectedId(movement.id) : undefined} />
        </View>
      )}
    />
  );
  if (!desktop) return <Screen scroll={false}>{list}</Screen>;
  return (
    <Screen scroll={false}>
      {header}
      <View style={{ flex: 1, flexDirection: 'row', gap: space.lg }}>
        {list}
        <ScrollView style={{ flex: 1, minWidth: 0 }} contentContainerStyle={{ gap: space.md, paddingBottom: space.xxl }}>
          {periodPicker}
          {selected && <MovementDetail entry={selected} lookup={lookup} showRecordedAmount={personal} onClose={() => setSelectedId(undefined)} />}
          {summary}
          {filters}
          <Button label={t('Modifica in blocco e riconciliazione')} variant="secondary" icon="edit" href="/archive" />
        </ScrollView>
      </View>
    </Screen>
  );
}

function MovementDetail({ entry, lookup, showRecordedAmount, onClose }: {
  entry: LedgerSnapshot['entries'][number]; lookup: Lookups; showRecordedAmount: boolean; onClose: () => void;
}) {
  const { t, language } = useLanguage();
  const { movement, tag } = entry;
  const visual = movementVisual(movement, lookup, t);
  const balanceEntry = movement.type === 'opening' || movement.type === 'adjustment';
  return (
    <Card>
      <CardHeader icon={visual.icon} title={t('Dettaglio movimento')}
        right={<IconButton icon="close" label={t('Chiudi dettaglio')} onPress={onClose} />} />
      <Text style={type.heading}>{visual.title}</Text>
      <Text style={type.caption}>{dayLabel(movement.date, language)} · {movement.date.slice(0, 4)}</Text>
      {movement.type === 'transfer' ? (
        <View style={styles.detailRows}>
          <ListRow title={lookup.accounts.get(movement.fromAccountId)?.name ?? t('Conto di partenza')}
            subtitle={t('Conto di partenza')}
            right={<Amount value={{ ...movement.fromAmount, minorUnits: -movement.fromAmount.minorUnits }} signed />} />
          <ListRow title={lookup.accounts.get(movement.toAccountId)?.name ?? t('Conto di destinazione')}
            subtitle={t('Conto di destinazione')} right={<Amount value={movement.toAmount} signed tone="positive" />} />
        </View>
      ) : (
        <>
          {showRecordedAmount && <Text style={type.label}>{t('Importo registrato')}</Text>}
          <Amount size={36} signed tone="auto" value={movement.type === 'expense'
            ? { ...movement.amount, minorUnits: -movement.amount.minorUnits } : movement.amount} />
          <ListRow title={lookup.accounts.get(movement.accountId)?.name ?? t('Conto')} subtitle={t('Conto')} />
          {visual.category && <ListRow title={visual.category.name} subtitle={t('Categoria')} icon={visual.icon} tint={visual.tint} />}
        </>
      )}
      {tag.trim() !== '' && <Text style={type.caption}>{t('Tag · {0}', tag)}</Text>}
      {balanceEntry ? (
        <Button label={t('Apri conto')} variant="secondary" href={{ pathname: '/account', params: { id: movement.accountId } }} />
      ) : (
        <Button label={t('Modifica movimento')} icon="edit" variant="light"
          href={{ pathname: '/movement', params: { id: movement.id, origin: 'movements' } }} />
      )}
    </Card>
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
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 6 },
  dayHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 4 },
  dayLabel: { fontFamily: font.semibold, fontSize: 13, color: color.textSecondary },
  detailRows: { gap: space.sm },
});
