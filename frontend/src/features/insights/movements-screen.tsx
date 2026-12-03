import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { LinearGradient } from 'expo-linear-gradient';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import type { Movement } from '@/domain/ledger/ledger';
import { currencyDecimals } from '@/domain/ledger/money';
import type { CurrencyCode } from '@/domain/ledger/money';
import { ownShareMovements } from '@/domain/ledger/reimbursements';
import { today } from '@/features/local-ledger/presentation';
import { type LedgerSnapshot, useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { personColor } from '@/features/preferences/person-appearance';
import { accountOptions, categoryOptions, currencyOptions, personOptions } from '@/features/pickers/options';
import { useLanguage } from '@/i18n/use-language';
import {
  ArchiveStatus, Amount, Button, Card, Chip, ConfirmDialog, EmptyState, IconBadge, IconButton, ListRow, PageHeader, PersonAvatar, Screen, SearchField, Sheet, useLayout,
} from '@/ui/components';
import { DatePicker } from '@/ui/date-picker';
import { FilterChip } from '@/ui/picker';
import { amountParts, dayLabel, formatAmount, monthLabel, numericDate, shiftDay, shiftMonth } from '@/ui/format';
import { color, font, radius, space, type, withAlpha } from '@/ui/theme';
import { showToast } from '@/ui/toast';

import { dayBars, dayNet, expenseShares, groupByDay, movementPeople, movementTotals, refundBadges, refundDeposits } from './movement-list';
import type { RefundBadge } from './movement-list';
import { lookups, MovementRow, movementVisual } from './rows';
import type { Lookups } from './rows';
import { inPeriod, monthPeriod, primaryCurrency } from './summary';
import type { Period } from './summary';

type Kind = '' | 'expense' | 'income' | 'transfer';
type Panel = '' | 'period';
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
const kindLabels = [['', 'Tutti'], ['expense', 'Spese'], ['income', 'Entrate'], ['transfer', 'Trasferimenti']] as const;
const kindIcons = { '': 'list', expense: 'expense', income: 'income', transfer: 'transfer' } as const;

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
        <ArchiveStatus status={state.status} onRetry={retry} rows={6} summary={false} />
      </Screen>
    );
  }
  return <Movements snapshot={state.snapshot} archive={state.archive} />;
}

function matchesCategory(movement: Movement, categoryId: string) {
  if (!categoryId) return true;
  if (movement.type !== 'expense' && movement.type !== 'income') return false;
  return categoryId === 'none' ? !movement.categoryId : movement.categoryId === categoryId;
}

type Entry = LedgerSnapshot['entries'][number];

function Movements({ snapshot, archive }: { snapshot: LedgerSnapshot; archive: { deleteMovement: (id: string, revision: number, generation?: number) => Promise<unknown> } }) {
  const { t, language } = useLanguage();
  const { desktop } = useLayout();
  const router = useRouter();
  const params = useLocalSearchParams<{ kind?: string; period?: string; currency?: string; category?: string; account?: string; basis?: string }>();
  const personal = params.basis === 'personal';
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [kind, setKind] = useState<Kind>('');
  const [periodMode, setPeriodMode] = useState<PeriodMode>('month');
  const [anchor, setAnchor] = useState(today);
  const [range, setRange] = useState(() => monthPeriod(today().slice(0, 7)));
  const [panel, setPanel] = useState<Panel>('');
  const [selectedId, setSelectedId] = useState<string>();
  const [accountId, setAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [personId, setPersonId] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode | ''>('');
  const [day, setDay] = useState('');
  const [actionsFor, setActionsFor] = useState<Entry>();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Links from Home, Analysis and Accounts set filters through the route: apply them whenever they change. A link
  // describes the whole list, so a filter it does not name goes back to "all" instead of staying from the previous link
  // (V2-13 B01: "Saldo del mese" after a category row kept Spese + that category). The basis alone is read straight
  // from the route, so removing "Quota personale" does not undo the filters chosen afterwards.
  const paramsKey = JSON.stringify([params.kind, params.period, params.category, params.account, params.currency]);
  const [appliedParams, setAppliedParams] = useState<string>();
  if (appliedParams !== paramsKey) {
    setAppliedParams(paramsKey);
    if ([params.kind, params.period, params.category, params.account, params.currency].some(value => value !== undefined)) {
      setKind((['expense', 'income', 'transfer'].includes(params.kind ?? '') ? params.kind : '') as Kind);
      if (params.period !== undefined) {
        try {
          setAnchor(parseAccountingDate(`${params.period}-01`));
          setPeriodMode('month');
        } catch {
          setPeriodMode('all');
        }
      }
      setCategoryId(params.category ?? '');
      setAccountId(params.account ?? '');
      setCurrency(params.currency !== undefined && Object.hasOwn(currencyDecimals, params.currency) ? params.currency as CurrencyCode : '');
      setPersonId('');
      setQuery('');
      setDay('');
    }
  }

  const lookup = useMemo(() => lookups(snapshot), [snapshot]);
  const people = snapshot.reimbursements.people;
  const peopleById = useMemo(() => new Map(people.map(person => [person.id, person])), [people]);
  const involved = useMemo(() => movementPeople(snapshot.reimbursements), [snapshot.reimbursements]);
  const period = useMemo(() => visiblePeriod(periodMode, anchor, range), [periodMode, anchor, range]);
  const term = query.trim().toLocaleLowerCase('it-IT');
  const filtered = useMemo(() => snapshot.entries.filter(({ movement, tag }) => {
    if (kind && movement.type !== kind) return false;
    if (period && !inPeriod(movement.date, period)) return false;
    if (accountId && (movement.type === 'transfer'
      ? movement.fromAccountId !== accountId && movement.toAccountId !== accountId
      : movement.accountId !== accountId)) return false;
    if (!matchesCategory(movement, categoryId)) return false;
    if (personId && !involved.get(movement.id)?.has(personId)) return false;
    if (currency) {
      const value = movement.type === 'transfer' ? movement.fromAmount : movement.amount;
      if (movement.type !== 'transfer') {
        if (value.currency !== currency) return false;
      } else if (accountId === movement.toAccountId ? movement.toAmount.currency !== currency
        : accountId === movement.fromAccountId ? value.currency !== currency
        : value.currency !== currency && movement.toAmount.currency !== currency) return false;
    }
    if (!term) return true;
    if (term.startsWith('#')) return tag.toLocaleLowerCase('it-IT').includes(term.slice(1));
    const category = (movement.type === 'expense' || movement.type === 'income') && movement.categoryId
      ? lookup.categories.get(movement.categoryId)?.name : '';
    const accounts = movement.type === 'transfer'
      ? [lookup.accounts.get(movement.fromAccountId)?.name, lookup.accounts.get(movement.toAccountId)?.name]
      : [lookup.accounts.get(movement.accountId)?.name];
    const amounts = (movement.type === 'transfer' ? [movement.fromAmount, movement.toAmount] : [movement.amount]).map(money => {
      const { main, fraction } = amountParts(money, language);
      return `${main}${fraction}`;
    });
    return [movement.note, tag, category, ...accounts, ...amounts].some(value => (value ?? '').toLocaleLowerCase('it-IT').includes(term));
  }).sort((a, b) => b.movement.date.localeCompare(a.movement.date)),
  [snapshot.entries, kind, period, accountId, categoryId, personId, currency, term, lookup, involved, language]);

  // The summary and the bars describe the filtered set before the day filter; the list is narrowed by the day.
  const projected = useMemo(() => {
    if (!personal) return filtered;
    const projection = new Map(ownShareMovements(filtered.map(entry => entry.movement), snapshot.reimbursements)
      .map(movement => [movement.id, movement]));
    return filtered.flatMap(entry => {
      const movement = projection.get(entry.movement.id);
      return movement ? [{ ...entry, movement }] : [];
    });
  }, [filtered, personal, snapshot.reimbursements]);
  const rows = useMemo(() => day ? projected.filter(entry => entry.movement.date === day) : projected, [projected, day]);
  const groups = useMemo(() => groupByDay(rows), [rows]);

  const badges = useMemo(() => refundBadges(snapshot.entries.map(entry => entry.movement), snapshot.reimbursements), [snapshot]);
  const deposits = useMemo(() => refundDeposits(snapshot.reimbursements), [snapshot.reimbursements]);

  const selectedAccount = lookup.accounts.get(accountId);
  const selectedEntry = desktop ? rows.find(row => row.movement.id === selectedId) ?? rows[0] : undefined;
  const detailEntry = selectedEntry && filtered.find(row => row.movement.id === selectedEntry.movement.id);
  const currencies = [...new Set([...snapshot.accounts.map(account => account.currency), ...(currency ? [currency] : [])])].sort();

  const movements = useMemo(() => projected.map(row => row.movement), [projected]);
  const summaryCurrencies = useMemo<CurrencyCode[]>(() => {
    if (currency) return [currency];
    if (selectedAccount) return [selectedAccount.currency];
    const used = new Set<CurrencyCode>();
    for (const movement of movements) if (movement.type === 'expense' || movement.type === 'income') used.add(movement.amount.currency);
    return used.size ? [...used].sort() : [primaryCurrency(snapshot.accounts, snapshot.preferences.primary_currency)];
  }, [movements, currency, selectedAccount, snapshot.accounts, snapshot.preferences.primary_currency]);
  const totals = useMemo(() => summaryCurrencies.map(code => movementTotals(movements, snapshot.reimbursements, code, personal)), [summaryCurrencies, movements, snapshot.reimbursements, personal]);
  const bars = useMemo(() => dayBars(movements, period, summaryCurrencies[0]), [movements, period, summaryCurrencies]);

  const filtersActive = Boolean(kind || accountId || categoryId || personId || currency || term || personal || day);

  function reset() {
    setKind(''); setAccountId(''); setCategoryId(''); setPersonId(''); setCurrency(''); setQuery(''); setDay(''); setPanel('');
    // Drop the link that opened the list too, so the same link applies again next time.
    if ([params.kind, params.period, params.category, params.account, params.currency, params.basis].some(value => value !== undefined)) {
      router.setParams({ kind: undefined, period: undefined, category: undefined, account: undefined, currency: undefined, basis: undefined });
    }
  }

  function movePeriod(delta: number) {
    try {
      const date = periodMode === 'day' || periodMode === 'week'
        ? shiftDay(anchor, delta * (periodMode === 'week' ? 7 : 1))
        : `${shiftMonth(anchor.slice(0, 7), delta * (periodMode === 'year' ? 12 : 1))}-01`;
      setAnchor(parseAccountingDate(date));
      setDay('');
    } catch {
      // The ledger date range ends at years 0001 and 9999.
    }
  }

  function selectPeriod(mode: PeriodMode) {
    if (mode === 'range' && mode !== periodMode) setRange(period ?? monthPeriod(anchor.slice(0, 7)));
    if (periodMode === 'range' && mode !== 'range') setAnchor(range.from);
    setPeriodMode(mode);
    setDay('');
    if (mode !== 'range' && mode !== 'day') setPanel('');
  }

  function chooseKind(value: Kind) {
    setKind(value);
    const type = lookup.categories.get(categoryId)?.type;
    if (value === 'transfer' || (value && type && type !== value)) setCategoryId('');
  }

  function chooseAccount(id: string) {
    setAccountId(id);
    const account = lookup.accounts.get(id);
    if (account && currency && currency !== account.currency) setCurrency('');
  }

  function toggle(next: Panel) {
    setPanel(panel === next ? '' : next);
  }

  const dateLabel = (date: string) => numericDate(new Date(`${date}T00:00:00Z`), language);
  const periodLabel = !period ? t('Tutti i periodi') : periodMode === 'month' ? monthLabel(anchor.slice(0, 7), language, anchor.slice(0, 4) !== today().slice(0, 4))
    : periodMode === 'year' ? anchor.slice(0, 4) : period.from === period.to ? dateLabel(period.from)
      : `${dateLabel(period.from)} – ${dateLabel(period.to)}`;
  const navigation = periodMode === 'range' || periodMode === 'all' ? undefined : periodNavigation[periodMode];
  const dayText = (date: string) => {
    const base = dayLabel(date, language);
    return date === today() ? `${t('Oggi')} · ${base}` : date === shiftDay(today(), -1) ? `${t('Ieri')} · ${base}` : base;
  };

  const periodRow = (
    <View style={styles.chips}>
      {navigation && <IconButton icon="back" label={t(navigation[0])} onPress={() => movePeriod(-1)} />}
      <Chip label={periodLabel} icon="calendar" selected onPress={() => toggle('period')} />
      {navigation && <IconButton icon="forward" label={t(navigation[1])} onPress={() => movePeriod(1)} />}
    </View>
  );
  const filterChips = (
    <>
      <FilterChip placeholder={t('Tipo')} value={kind} onChange={chooseKind}
        options={kindLabels.map(([value, label]) => ({ value, label: t(label), icon: kindIcons[value] }))} />
      <FilterChip placeholder={t('Conto')} value={accountId} onChange={chooseAccount} resetLabel={t('Tutti')}
        options={accountOptions(snapshot.accounts, { balances: snapshot.balances, keep: accountId })} />
      {kind !== 'transfer' && <FilterChip placeholder={t('Categoria')} value={categoryId} onChange={setCategoryId} resetLabel={t('Tutte')}
        options={categoryOptions(snapshot.categories, { kind, none: t('Senza categoria'), keep: categoryId,
          sections: { expense: t('Spese'), income: t('Entrate') } })} />}
      {people.length > 0 && <FilterChip placeholder={t('Persona')} value={personId} onChange={setPersonId} resetLabel={t('Tutte')}
        options={personOptions(people)} />}
      {currencies.length > 1 && <FilterChip placeholder={t('Valuta')} value={currency} onChange={code => setCurrency(code as CurrencyCode | '')} resetLabel={t('Tutte')}
        options={currencyOptions(language, { only: currencies.filter(code => !selectedAccount || selectedAccount.currency === code || currency === code) })} />}
      {!!day && <Chip label={dateLabel(day)} icon="close" selected onPress={() => setDay('')} />}
      {personal && <Chip label={t('Quota personale')} icon="close" selected onPress={() => router.setParams({ basis: undefined })} />}
      {filtersActive && <Chip label={t('Azzera filtri')} icon="close" onPress={reset} />}
    </>
  );
  // Phone: the filters scroll sideways and fade at the right edge, so it is clear there is more (MOV-01).
  const chipRow = desktop ? (
    <View style={styles.chipsWrap}>{periodRow}{filterChips}</View>
  ) : (
    <View style={{ gap: space.sm }}>
      {periodRow}
      <View style={styles.scrollerWrap}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled"
          style={styles.scroller} contentContainerStyle={styles.scrollerContent}>{filterChips}</ScrollView>
        <LinearGradient pointerEvents="none" colors={[withAlpha(color.bg, 0), color.bg]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
          style={styles.fade} />
      </View>
    </View>
  );

  const panelBody = panel === 'period' ? (
    <>
      <View style={styles.wrap}>
        {periodModes.map(([mode, label]) => (
          <Chip key={mode} label={t(label)} selected={mode === periodMode} onPress={() => selectPeriod(mode)} />
        ))}
      </View>
      {periodMode !== 'month' || anchor.slice(0, 7) !== today().slice(0, 7) ? (
        <Button label={t('Questo mese')} variant="secondary" compact onPress={() => {
          setAnchor(today()); setPeriodMode('month'); setDay(''); setPanel('');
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
        <Button label={t('Chiudi selettore periodo')} variant="secondary" compact onPress={() => setPanel('')} />}
    </>
  ) : null;
  // The period opens in a sheet over the page instead of pushing the list down (MOV-04).
  const panelCard = (
    <Sheet visible={panel === 'period'} onClose={() => setPanel('')} title={t('Periodo')}>
      <View style={{ gap: space.sm }}>{panelBody}</View>
    </Sheet>
  );

  const countText = rows.length === 1 ? t('1 movimento') : t('{0} movimenti', rows.length);
  const summary = (
    <Card>
      <Text style={[type.label, styles.count]}>{countText}</Text>
      {totals.map(item => {
        const big = item.expense > 999999999n || item.income > 999999999n;
        return (
          <View key={item.currency} style={styles.summary}>
            <View style={[styles.summaryNumbers, big && { flexDirection: 'column', alignItems: 'stretch' }]}>
              <SummaryItem label={t('Uscite')}
                value={<Amount value={{ currency: item.currency, minorUnits: -item.expense }} size={16} dimDecimals />} />
              <SummaryItem label={t('Entrate')}
                value={<Amount value={{ currency: item.currency, minorUnits: item.income }} size={16} dimDecimals signed tone="positive" />} />
              <SummaryItem label={t('Rimborsi')}
                value={<Amount value={{ currency: item.currency, minorUnits: item.refunds }} size={16} dimDecimals signed tone="positive" />} />
            </View>
            {item.currency === summaryCurrencies[0] && bars.length > 0 && (
              <DayBars bars={bars} selected={day} onSelect={date => setDay(day === date ? '' : date)}
                hint={t('Tocca un giorno per filtrarlo')} />
            )}
          </View>
        );
      })}
    </Card>
  );

  const search = (
    <SearchField value={query} onChangeText={setQuery} placeholder={t('Cerca nota, importo o #etichetta')} accessibilityLabel={t('Cerca movimenti')} />
  );

  const header = (
    <PageHeader title={t('Movimenti')} actions={desktop ? (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <View style={{ width: 300 }}>{search}</View>
        <Button label={t('Modifica in blocco')} variant="secondary" compact icon="edit" href="/archive" />
      </View>
    ) : (
      <IconButton icon="search" label={t('Cerca')} filled={searchOpen || !!query} onPress={() => setSearchOpen(!searchOpen)} />
    )} />
  );

  const top = (
    <View style={{ gap: space.md }}>
      {!desktop && (searchOpen || !!query) && search}
      {chipRow}
      {panelCard}
      {summary}
    </View>
  );

  const list = (
    <FlatList
      style={{ flex: desktop ? 1.7 : 1, minWidth: 0 }}
      contentContainerStyle={{ paddingBottom: desktop ? space.xxl : 120, gap: space.md }}
      keyboardShouldPersistTaps="handled"
      data={groups}
      keyExtractor={group => group.date}
      ListHeaderComponent={desktop ? top : <View style={{ gap: space.md }}>{header}{top}</View>}
      ListEmptyComponent={<Card><EmptyState icon="search" title={t('Nessun movimento trovato')}
        body={filtersActive ? t('Prova a togliere qualche filtro o a cambiare periodo.')
          : snapshot.entries.length > 0 ? t('In questo periodo non c’è niente. Prova un altro mese.') : t('Registra una spesa con il pulsante +.')}
        action={filtersActive ? <Button label={t('Azzera filtri')} variant="secondary" compact onPress={reset} /> : (
          <View style={styles.emptyActions}>
            {snapshot.entries.length > 0 && periodMode === 'month' && <Button label={t('Mese precedente')} variant="secondary" compact onPress={() => movePeriod(-1)} />}
            {snapshot.accounts.some(account => !account.archived)
              ? <Button label={t('Nuova spesa')} icon="plus" compact href={{ pathname: '/movement', params: { origin: 'movements' } }} />
              : <Button label={t('Crea conto')} icon="plus" compact href="/accounts?create=1" />}
          </View>
        )} /></Card>}
      renderItem={({ item: group }) => (
        <View style={{ gap: space.xs }}>
          <View style={styles.dayHeader}>
            <Text style={styles.dayLabel}>{dayText(group.date)}</Text>
            <View style={{ alignItems: 'flex-end' }}>
              {Array.from(dayNet(group.entries.map(entry => entry.movement))).map(([code, minorUnits]) => (
                <Amount key={code} value={{ currency: code, minorUnits }} size={13} signed style={{ color: color.textSecondary }} />
              ))}
            </View>
          </View>
          <Card padded={false} style={{ paddingVertical: 2, paddingHorizontal: 4, gap: 0 }}>
            {group.entries.map(({ movement }, index) => {
              const badge = badges.get(movement.id);
              const deposit = deposits.get(movement.id);
              return (
                <View key={movement.id} style={index > 0 && styles.separator}>
                  <MovementRow flat movement={movement} lookup={lookup} showDate={false} accountId={selectedAccount?.id}
                    badge={badge && <RefundPill badge={badge} person={badge.personId ? peopleById.get(badge.personId) : undefined} />}
                    subtitleSuffix={deposit ? t(deposit.expenses === 1 ? 'copre 1 spesa' : 'copre {0} spese', deposit.expenses) : undefined}
                    selected={desktop ? selectedEntry?.movement.id === movement.id : undefined}
                    onSelect={desktop ? () => setSelectedId(movement.id) : undefined}
                    onLongPress={desktop || movement.type === 'opening' || movement.type === 'adjustment' ? undefined
                      : () => setActionsFor(group.entries.find(entry => entry.movement.id === movement.id))} />
                </View>
              );
            })}
          </Card>
        </View>
      )}
    />
  );

  async function removeChosen() {
    if (!actionsFor || deleting) return;
    setDeleting(true);
    try {
      await archive.deleteMovement(actionsFor.movement.id, actionsFor.revision, snapshot.generation);
      showToast(t('Movimento eliminato'));
      setConfirmDelete(false);
      setActionsFor(undefined);
    } catch {
      showToast(t('Impossibile eliminare il movimento. Potrebbe essere stato modificato o collegato.'));
    } finally {
      setDeleting(false);
    }
  }
  const chosenTitle = actionsFor ? movementVisual(actionsFor.movement, lookup, t).title : '';
  const actions = (
    <>
      <Sheet visible={!!actionsFor && !confirmDelete} onClose={() => setActionsFor(undefined)} title={chosenTitle}>
        {actionsFor && (
          <View style={{ gap: 6 }}>
            <ListRow icon="edit" title={t('Modifica')} onPress={() => { setActionsFor(undefined); router.push({ pathname: '/movement', params: { id: actionsFor.movement.id, origin: 'movements' } }); }} />
            <ListRow icon="copy" title={t('Duplica')} onPress={() => { setActionsFor(undefined); router.push({ pathname: '/movement', params: { id: actionsFor.movement.id, duplicate: '1', origin: 'movements' } }); }} />
            <ListRow icon="trash" tint={color.negative} title={t('Elimina')} onPress={() => setConfirmDelete(true)} />
          </View>
        )}
      </Sheet>
      <ConfirmDialog visible={confirmDelete} busy={deleting} onClose={() => { setConfirmDelete(false); setActionsFor(undefined); }} onConfirm={() => void removeChosen()}
        title={t('Eliminare «{0}»?', chosenTitle)} confirmLabel={t('Elimina')} body={t('Il movimento sparisce dai saldi e dai grafici.')} />
    </>
  );

  if (!desktop) return <Screen scroll={false}>{list}{actions}</Screen>;
  return (
    <Screen scroll={false}>
      {header}
      <View style={{ flex: 1, flexDirection: 'row', gap: space.lg }}>
        {list}
        <ScrollView style={{ flex: 1, minWidth: 0 }} contentContainerStyle={{ gap: space.md, paddingBottom: space.xxl }}>
          {detailEntry
            ? <MovementDetail key={detailEntry.movement.id} entry={detailEntry} lookup={lookup} snapshot={snapshot} archive={archive}
              peopleById={peopleById} deposit={deposits.get(detailEntry.movement.id)} showRecordedAmount={personal}
              onDeleted={() => setSelectedId(undefined)} />
            : <Card><EmptyState icon="list" title={t('Seleziona un movimento')} body={t('Qui vedi i dettagli e puoi modificarlo.')} /></Card>}
        </ScrollView>
      </View>
    </Screen>
  );
}

/** Pill with the state of a refund: who still has to pay and how much, or "Restituito". */
function RefundPill({ badge, person }: { badge: RefundBadge; person?: { id: string; name: string; color?: string | null } }) {
  const { t, language } = useLanguage();
  const tint = badge.state === 'returned' ? color.positive : badge.state === 'partial' ? color.warning : person ? personColor(person) : color.warning;
  const amount = formatAmount({ currency: badge.currency, minorUnits: Number(badge.pending) }, language);
  const label = badge.state === 'returned' ? t('Restituito') : t(badge.state === 'partial' ? '{0} in attesa' : '{0} da ricevere', amount);
  return (
    <View style={[styles.pill, { backgroundColor: withAlpha(tint, 0.16) }]}>
      {badge.state !== 'returned' && (person && badge.people === 1
        ? <PersonAvatar name={person.name} tint={tint} size={16} />
        : <View style={[styles.pillDot, { backgroundColor: tint }]} />)}
      <Text numberOfLines={1} style={[styles.pillText, { color: tint }]}>{label}</Text>
    </View>
  );
}

/** One thin bar per day of money spent; touching a day filters the list to it. */
function DayBars({ bars, selected, onSelect, hint }: {
  bars: { date: string; expense: bigint }[]; selected: string; onSelect: (date: string) => void; hint: string;
}) {
  const { language } = useLanguage();
  const max = bars.reduce((best, bar) => bar.expense > best ? bar.expense : best, 0n);
  const height = 52;
  const label = (date: string) => date.slice(8).replace(/^0/, '') + ' ' + monthLabel(date.slice(0, 7), language, false).slice(0, 3).toLocaleLowerCase();
  return (
    <View style={{ gap: 6 }}>
      <View style={[styles.dayBars, { height }]}>
        {bars.map(bar => {
          const active = selected === bar.date;
          const ratio = max > 0n ? Number(bar.expense * 1000n / max) / 1000 : 0;
          return (
            <Pressable key={bar.date} accessibilityRole="button" accessibilityLabel={label(bar.date)} accessibilityState={{ selected: active }}
              onPress={() => onSelect(bar.date)} style={styles.dayBarSlot}>
              <View style={{ height: Math.max(bar.expense > 0n ? 4 : 2, ratio * height), borderRadius: 2,
                backgroundColor: active ? color.orange : bar.expense > 0n ? color.textSecondary : color.border,
                opacity: selected && !active ? 0.45 : 1 }} />
            </Pressable>
          );
        })}
      </View>
      <View style={styles.dayBarsLabels}>
        <Text style={type.caption}>{label(bars[0].date)}</Text>
        <Text style={type.caption} numberOfLines={1}>{hint}</Text>
        <Text style={type.caption}>{label(bars[bars.length - 1].date)}</Text>
      </View>
    </View>
  );
}

function MovementDetail({ entry, lookup, snapshot, archive, peopleById, deposit, showRecordedAmount, onDeleted }: {
  entry: Entry; lookup: Lookups; snapshot: LedgerSnapshot; archive: { deleteMovement: (id: string, revision: number, generation?: number) => Promise<unknown> };
  peopleById: Map<string, { id: string; name: string; color?: string | null }>;
  deposit?: { personId: string; expenses: number; amount: bigint }; showRecordedAmount: boolean; onDeleted: () => void;
}) {
  const { t, language } = useLanguage();
  const router = useRouter();
  const { movement, tag } = entry;
  const visual = movementVisual(movement, lookup, t);
  const balanceEntry = movement.type === 'opening' || movement.type === 'adjustment';
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const shares = movement.type === 'expense' ? expenseShares(movement.id, snapshot.reimbursements) : [];
  const kindText = movement.type === 'expense' ? t('Spesa') : movement.type === 'income' ? t('Entrata') : movement.type === 'transfer' ? t('Trasferimento') : visual.title;
  const dateText = movement.date === today() ? t('oggi') : dayLabel(movement.date, language);

  async function remove() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await archive.deleteMovement(movement.id, entry.revision, snapshot.generation);
      onDeleted();
    } catch {
      setError(t('Impossibile eliminare il movimento. Potrebbe essere stato modificato o collegato.'));
      setBusy(false);
      setConfirming(false);
    }
  }

  const flowValue = movement.type === 'transfer' ? undefined
    : movement.type === 'expense' ? { ...movement.amount, minorUnits: -movement.amount.minorUnits } : movement.amount;
  const own = movement.type === 'expense'
    ? BigInt(movement.amount.minorUnits) - shares.reduce((sum, share) => sum + share.promised, 0n) : 0n;
  const total = movement.type === 'expense' ? BigInt(movement.amount.minorUnits) : 0n;
  const returned = shares.reduce((sum, share) => sum + share.received, 0n);
  const pending = shares.reduce((sum, share) => sum + share.pending, 0n);
  const currency = movement.type === 'transfer' ? movement.fromAmount.currency : movement.amount.currency;
  const money = (units: bigint) => formatAmount({ currency, minorUnits: Number(units) }, language);
  const covered = movement.type === 'income' ? snapshot.reimbursements.receipts.filter(receipt => receipt.payment_id === movement.id) : [];

  return (
    <Card>
      <View style={styles.detailTop}>
        <Text style={type.caption}>{kindText} · {dateText}</Text>
        {!balanceEntry && (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <IconButton icon="copy" label={t('Duplica')} disabled={busy}
              onPress={() => router.push({ pathname: '/movement', params: { id: movement.id, duplicate: '1', origin: 'movements' } })} />
            <IconButton icon="trash" label={t('Elimina')} disabled={busy || confirming} onPress={() => setConfirming(true)} />
          </View>
        )}
      </View>
      <View style={{ alignItems: 'center', gap: space.sm }}>
        <IconBadge icon={visual.icon} tint={visual.tint} size={56} />
        <Text accessibilityRole="header" style={[type.heading, { textAlign: 'center' }]}>{visual.title}</Text>
        {flowValue
          ? <Amount size={34} value={{ ...flowValue, minorUnits: Math.abs(flowValue.minorUnits) }} tone={movement.type === 'income' ? 'positive' : undefined} />
          : movement.type === 'transfer' && <Amount size={34} value={movement.fromAmount} />}
      </View>
      {showRecordedAmount && <Text style={[type.label, { textAlign: 'center' }]}>{t('Importo registrato')}</Text>}
      <View style={styles.detailGroup}>
        {movement.type === 'transfer' ? (
          <>
            <DetailRow label={t('Conto di partenza')} value={lookup.accounts.get(movement.fromAccountId)?.name ?? '?'} />
            <DetailRow label={t('Conto di destinazione')} value={lookup.accounts.get(movement.toAccountId)?.name ?? '?'} />
          </>
        ) : (
          <>
            <DetailRow label={t('Conto')} value={lookup.accounts.get(movement.accountId)?.name ?? '?'} />
            {visual.category && <DetailRow label={t('Categoria')} value={visual.category.name} />}
          </>
        )}
        <DetailRow label={t('Data')} value={dateText === t('oggi') ? t('Oggi') : `${dayLabel(movement.date, language)} ${movement.date.slice(0, 4)}`} last={tag.trim() === ''} />
        {tag.trim() !== '' && <DetailRow label={t('Tag')} value={tag} last />}
      </View>
      {shares.length > 0 && (
        <View style={{ gap: space.sm }}>
          <Text style={type.label}>{t('Rimborso')}</Text>
          {shares.map(share => {
            const person = peopleById.get(share.personId);
            const done = share.pending === 0n;
            const tint = done ? color.positive : color.warning;
            return (
              <View key={share.personId} style={styles.shareRow}>
                <PersonAvatar name={person?.name ?? '?'} tint={person ? personColor(person) : color.warning} size={32} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text numberOfLines={1} style={type.bodyStrong}>{person?.name ?? '?'} · {money(share.promised)}</Text>
                  <Text style={type.caption}>{done ? t('restituito') : t('ancora da ricevere')}</Text>
                </View>
                <View style={[styles.pill, { backgroundColor: withAlpha(tint, 0.16) }]}>
                  <Text style={[styles.pillText, { color: tint }]}>{done ? t('Restituito') : t('In attesa')}</Text>
                </View>
              </View>
            );
          })}
          <View style={styles.splitBar} accessibilityLabel={t('Tua')}>
            {[[own, color.text], [returned, color.positive], [pending, color.warning]].map(([units, tint], index) => (
              (units as bigint) > 0n && total > 0n
                ? <View key={index} style={{ flex: Number(units as bigint), backgroundColor: tint as string }} /> : null))}
          </View>
          <View style={styles.legend}>
            {[[t('Tua'), own, color.text], [t('Restituiti'), returned, color.positive], [t('In attesa'), pending, color.warning]].map(([label, units, tint]) => (
              (units as bigint) > 0n ? (
                <View key={label as string} style={styles.legendItem}>
                  <View style={[styles.pillDot, { backgroundColor: tint as string }]} />
                  <Text style={type.caption}>{label as string} {money(units as bigint)}</Text>
                </View>
              ) : null))}
          </View>
        </View>
      )}
      {deposit && (
        <View style={{ gap: space.sm }}>
          <Text style={type.label}>{t('Rimborso')}</Text>
          <View style={styles.shareRow}>
            <PersonAvatar name={peopleById.get(deposit.personId)?.name ?? '?'}
              tint={peopleById.get(deposit.personId) ? personColor(peopleById.get(deposit.personId)!) : color.warning} size={32} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text numberOfLines={1} style={type.bodyStrong}>{peopleById.get(deposit.personId)?.name ?? '?'} · {money(deposit.amount)}</Text>
              <Text style={type.caption}>{t(covered.length === 1 ? 'copre 1 spesa' : 'copre {0} spese', deposit.expenses)}</Text>
            </View>
          </View>
        </View>
      )}
      <ConfirmDialog visible={confirming} busy={busy} onClose={() => setConfirming(false)} onConfirm={() => void remove()}
        title={t('Eliminare «{0}»?', visual.title)} confirmLabel={t('Elimina')}
        body={shares.length ? t('Anche le quote da rimborsare di questa spesa verranno tolte.') : t('Il movimento sparisce dai saldi e dai grafici.')} />
      {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      <View style={styles.detailActions}>
        {balanceEntry ? (
          <Button label={t('Apri conto')} variant="secondary" href={{ pathname: '/account', params: { id: movement.accountId } }} />
        ) : (
          <Button label={t('Modifica')} icon="edit" variant="light" style={{ flex: 1 }}
            href={{ pathname: '/movement', params: { id: movement.id, origin: 'movements' } }} />
        )}
        {movement.type === 'expense' && (
          <Button label={t('Rimborso')} icon="people" variant="secondary" style={{ flex: 1 }}
            href={{ pathname: '/reimbursements', params: { expense: movement.id } }} />
        )}
      </View>
    </Card>
  );
}

function DetailRow({ label, value, last }: { label: string; value: string; last?: boolean }) {
  return (
    <View style={[styles.detailRow, !last && styles.separator]}>
      <Text style={type.caption}>{label}</Text>
      <Text numberOfLines={1} style={[type.bodyStrong, { flexShrink: 1, color: color.textSecondary }]}>{value}</Text>
    </View>
  );
}

function SummaryItem({ label, value }: { label: string; value: ReactNode }) {
  return (
    <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
      <Text style={type.label}>{label}</Text>
      {value}
    </View>
  );
}

const styles = StyleSheet.create({
  emptyActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.sm, marginTop: space.sm },
  summary: { gap: space.md },
  summaryNumbers: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 6 },
  chips: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  scrollerWrap: { position: 'relative' },
  scroller: { flexGrow: 0 },
  scrollerContent: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingRight: 48 },
  fade: { position: 'absolute', right: 0, top: 0, bottom: 0, width: 40 },
  count: { color: color.text },
  detailActions: { flexDirection: 'row', gap: space.sm },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  dayHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 4 },
  dayLabel: { fontFamily: font.semibold, fontSize: 13, color: color.textSecondary },
  separator: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.border },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: radius.round, paddingVertical: 2, paddingLeft: 3, paddingRight: 8, flexShrink: 0 },
  pillDot: { width: 8, height: 8, borderRadius: 4, marginLeft: 5 },
  pillText: { fontFamily: font.semibold, fontSize: 12 },
  dayBars: { flexDirection: 'row', alignItems: 'flex-end', gap: 2 },
  dayBarSlot: { flex: 1, minWidth: 2, height: '100%', justifyContent: 'flex-end' },
  dayBarsLabels: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  detailTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  detailGroup: { borderRadius: radius.inset, borderWidth: 1, borderColor: color.border, paddingHorizontal: 14 },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, minHeight: 48 },
  shareRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: radius.inset, backgroundColor: color.surfaceRaised },
  splitBar: { flexDirection: 'row', height: 8, borderRadius: 4, overflow: 'hidden', gap: 2 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  error: { fontFamily: font.medium, fontSize: 13, color: color.negative },
});
