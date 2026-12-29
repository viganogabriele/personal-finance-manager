import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { LinearGradient } from 'expo-linear-gradient';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Movement } from '@/domain/ledger/ledger';
import { currencyDecimals } from '@/domain/ledger/money';
import type { CurrencyCode } from '@/domain/ledger/money';
import { categorySlices, narrowToCategory } from '@/domain/ledger/category-parts';
import { ownShareMovements } from '@/domain/ledger/reimbursements';
import { accountsInSpace } from '@/domain/ledger/spaces';
import { SpaceSwitcher, useActiveSpaceId } from '@/features/spaces/use-active-space';
import { categoryLook } from '@/features/categories/appearance';
import { movementTags, tagKey } from '@/features/insights/tags';
import { PendingDraftsSection } from '@/features/drafts/pending-drafts-section';
import type { LedgerArchive } from '@/features/local-ledger/archive';
import { today } from '@/features/local-ledger/presentation';
import { type LedgerSnapshot, useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { canShift, parsePeriodParam, periodPhrase, resolvePeriod, shiftSelection } from '@/features/period/period';
import { useSharedPeriod } from '@/features/period/use-period';
import { personColor } from '@/features/preferences/person-appearance';
import { accountOptions, categoryOptions, currencyOptions, personOptions } from '@/features/pickers/options';
import { useLanguage } from '@/i18n/use-language';
import {
  ArchiveStatus, Amount, Button, Card, Chip, ConfirmDialog, EmptyState, IconBadge, IconButton, IconStack, ListRow, PageHeader, PersonAvatar, Screen, SearchField, Sheet, useLayout,
} from '@/ui/components';
import { Icon } from '@/ui/icon';
import { PeriodControl } from '@/ui/period-picker';
import { FilterChip } from '@/ui/picker';
import { amountParts, dayLabel, formatAmount, monthLabel, numericDate, shiftDay } from '@/ui/format';
import { color, font, radius, space, type, withAlpha } from '@/ui/theme';
import { showToast } from '@/ui/toast';

import { dayNet, expenseShares, flowBars, groupByDay, movementPeople, movementTotals, refundBadges, refundDeposits } from './movement-list';
import type { FlowBars, RefundBadge } from './movement-list';
import { lookups, MovementRow, movementVisual } from './rows';
import type { Lookups } from './rows';
import { inPeriod, primaryCurrency } from './summary';

type Kind = '' | 'expense' | 'income' | 'transfer';
const kindLabels = [['', 'Tutti'], ['expense', 'Spese'], ['income', 'Entrate'], ['transfer', 'Trasferimenti']] as const;
const kindIcons = { '': 'list', expense: 'expense', income: 'income', transfer: 'transfer' } as const;
/** Width of the desktop side column (summary + detail of the selected movement). */
const sideWidth = 380;

export default function MovementsScreen() {
  const { t } = useLanguage();
  const { state, retry, setState } = useLocalSnapshot();
  if (state.status !== 'ready') {
    return (
      <Screen>
        <PageHeader title={t('Movimenti')} />
        <ArchiveStatus status={state.status} onRetry={retry} rows={6} summary={false} />
      </Screen>
    );
  }
  const { archive } = state;
  const refresh = async () => setState({ status: 'ready', archive, snapshot: await archive.snapshot() });
  return <Movements snapshot={state.snapshot} archive={archive} refresh={refresh} />;
}

function matchesCategory(movement: Movement, categoryId: string) {
  if (!categoryId) return true;
  if (movement.type !== 'expense' && movement.type !== 'income') return false;
  // A split movement matches each of its categories (P7-02).
  return categorySlices(movement).some(slice => (categoryId === 'none' ? slice.categoryId === null : slice.categoryId === categoryId));
}

type Entry = LedgerSnapshot['entries'][number];

function Movements({ snapshot, archive, refresh }: { snapshot: LedgerSnapshot; archive: LedgerArchive; refresh: () => Promise<void> }) {
  const { t, language } = useLanguage();
  const { desktop } = useLayout();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams<{ kind?: string; period?: string; currency?: string; category?: string; account?: string; basis?: string; tag?: string }>();
  const personal = params.basis === 'personal';
  const [selection, setSelection] = useSharedPeriod();
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [kind, setKind] = useState<Kind>('');
  const [selectedId, setSelectedId] = useState<string>();
  const [accountId, setAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [personId, setPersonId] = useState('');
  /** P7-03: the key of a #tag (see tagKey), '' for all. */
  const [tagFilter, setTagFilter] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode | ''>('');
  const [day, setDay] = useState('');
  const [daySelection, setDaySelection] = useState(selection);
  const [actionsFor, setActionsFor] = useState<Entry>();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // The day selected in the chart belongs to the period shown when it was tapped.
  if (daySelection !== selection) {
    setDaySelection(selection);
    setDay('');
  }

  // Links from Home, Analysis and Accounts set filters through the route: apply them whenever they change. A link
  // describes the whole list, so a filter it does not name goes back to "all" instead of staying from the previous link
  // (V2-13 B01: "Saldo del mese" after a category row kept Spese + that category). The basis alone is read straight
  // from the route, so removing "Quota personale" does not undo the filters chosen afterwards.
  const paramsKey = JSON.stringify([params.kind, params.period, params.category, params.account, params.currency, params.tag]);
  const [appliedParams, setAppliedParams] = useState<string>();
  if (appliedParams !== paramsKey) {
    setAppliedParams(paramsKey);
    if ([params.kind, params.period, params.category, params.account, params.currency, params.tag].some(value => value !== undefined)) {
      setTagFilter(params.tag ? tagKey(params.tag) : '');
      setKind((['expense', 'income', 'transfer'].includes(params.kind ?? '') ? params.kind : '') as Kind);
      setCategoryId(params.category ?? '');
      setAccountId(params.account ?? '');
      setCurrency(params.currency !== undefined && Object.hasOwn(currencyDecimals, params.currency) ? params.currency as CurrencyCode : '');
      setPersonId('');
      setQuery('');
      setDay('');
    }
  }
  // `?period=` sets the period shared with Categorie and Analisi. It is applied
  // after render because the shared store notifies the other screens.
  useEffect(() => {
    const linked = parsePeriodParam(params.period, today());
    if (linked) setSelection(linked);
  }, [params.period, paramsKey, setSelection]);

  const period = useMemo(() => resolvePeriod(selection), [selection]);
  const lookup = useMemo(() => lookups(snapshot), [snapshot]);
  const people = snapshot.reimbursements.people;
  const peopleById = useMemo(() => new Map(people.map(person => [person.id, person])), [people]);
  const involved = useMemo(() => movementPeople(snapshot.reimbursements), [snapshot.reimbursements]);
  const activeSpaceId = useActiveSpaceId();
  const hasSharedSpaces = snapshot.spaces.some(item => !item.archived && item.kind === 'shared');
  const resolvedSpaceId = hasSharedSpaces && snapshot.spaces.some(item => !item.archived && item.id === activeSpaceId) ? activeSpaceId : null;
  const [memberFilter, setMemberId] = useState<{ spaceId: string | null; memberId: string }>();
  // The member filter belongs to the space it was chosen in: switching space clears it.
  const memberId = memberFilter?.spaceId === resolvedSpaceId ? memberFilter.memberId : undefined;
  const spaceAccountIds = useMemo(
    () => (hasSharedSpaces ? new Set(accountsInSpace(snapshot.accounts, resolvedSpaceId).map(a => a.id)) : null),
    [hasSharedSpaces, snapshot.accounts, resolvedSpaceId],
  );
  const spaceMembers = useMemo(
    () => (resolvedSpaceId ? snapshot.spaceMembers.filter(m => m.spaceId === resolvedSpaceId && m.status !== 'revoked') : []),
    [resolvedSpaceId, snapshot.spaceMembers],
  );
  const term = query.trim().toLocaleLowerCase('it-IT');
  const filtered = useMemo(() => snapshot.entries.filter(({ movement, tag }) => {
    if (spaceAccountIds && (movement.type === 'transfer'
      ? !spaceAccountIds.has(movement.fromAccountId) && !spaceAccountIds.has(movement.toAccountId)
      : !spaceAccountIds.has(movement.accountId))) return false;
    if (memberId && movement.createdBy !== memberId) return false;
    if (kind && movement.type !== kind) return false;
    if (period && !inPeriod(movement.date, period)) return false;
    if (accountId && (movement.type === 'transfer'
      ? movement.fromAccountId !== accountId && movement.toAccountId !== accountId
      : movement.accountId !== accountId)) return false;
    if (!matchesCategory(movement, categoryId)) return false;
    if (personId && !involved.get(movement.id)?.has(personId)) return false;
    if (tagFilter && !movementTags(tag).some(item => item.key === tagFilter)) return false;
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
    const category = movement.type === 'expense' || movement.type === 'income'
      ? categorySlices(movement).map(slice => (slice.categoryId ? lookup.categories.get(slice.categoryId)?.name ?? '' : '')).join(' ') : '';
    const accounts = movement.type === 'transfer'
      ? [lookup.accounts.get(movement.fromAccountId)?.name, lookup.accounts.get(movement.toAccountId)?.name]
      : [lookup.accounts.get(movement.accountId)?.name];
    const amounts = (movement.type === 'transfer' ? [movement.fromAmount, movement.toAmount] : [movement.amount]).map(money => {
      const { main, fraction } = amountParts(money, language);
      return `${main}${fraction}`;
    });
    return [movement.note, tag, category, ...accounts, ...amounts].some(value => (value ?? '').toLocaleLowerCase('it-IT').includes(term));
  }).sort((a, b) => b.movement.date.localeCompare(a.movement.date)),
  [snapshot.entries, kind, period, accountId, categoryId, personId, tagFilter, currency, term, lookup, involved, language, spaceAccountIds, memberId]);

  // The summary and the bars describe the filtered set before the day filter; the list is narrowed by the day.
  const projected = useMemo(() => {
    let base = filtered;
    if (personal) {
      const projection = new Map(ownShareMovements(filtered.map(entry => entry.movement), snapshot.reimbursements)
        .map(movement => [movement.id, movement]));
      base = filtered.flatMap(entry => {
        const movement = projection.get(entry.movement.id);
        return movement ? [{ ...entry, movement }] : [];
      });
    }
    // With a category filter a split movement shows only its part: "Casa" finds the 80 € receipt and shows 20 € (P7-02).
    if (!categoryId) return base;
    const wanted = categoryId === 'none' ? null : categoryId;
    return base.flatMap(entry => {
      const { movement } = entry;
      if (movement.type !== 'expense' && movement.type !== 'income') return [entry];
      const part = narrowToCategory(movement, wanted);
      return part ? [{ ...entry, movement: part }] : [];
    });
  }, [filtered, personal, snapshot.reimbursements, categoryId]);
  const rows = useMemo(() => day ? projected.filter(entry => entry.movement.date === day) : projected, [projected, day]);
  const groups = useMemo(() => groupByDay(rows), [rows]);

  const badges = useMemo(() => refundBadges(snapshot.entries.map(entry => entry.movement), snapshot.reimbursements), [snapshot]);
  const deposits = useMemo(() => refundDeposits(snapshot.reimbursements), [snapshot.reimbursements]);

  const selectedAccount = lookup.accounts.get(accountId);
  const selectedEntry = desktop ? rows.find(row => row.movement.id === selectedId) ?? rows[0] : undefined;
  const detailEntry = selectedEntry && filtered.find(row => row.movement.id === selectedEntry.movement.id);
  const currencies = [...new Set([...snapshot.accounts.map(account => account.currency), ...(currency ? [currency] : [])])].sort();
  const firstYear = useMemo(() => snapshot.entries.reduce((year, { movement }) => Math.min(year, Number(movement.date.slice(0, 4))), Number(today().slice(0, 4))),
    [snapshot.entries]);

  const movements = useMemo(() => projected.map(row => row.movement), [projected]);
  const summaryCurrencies = useMemo<CurrencyCode[]>(() => {
    if (currency) return [currency];
    if (selectedAccount) return [selectedAccount.currency];
    const used = new Set<CurrencyCode>();
    for (const movement of movements) if (movement.type === 'expense' || movement.type === 'income') used.add(movement.amount.currency);
    return used.size ? [...used].sort() : [primaryCurrency(snapshot.accounts, snapshot.preferences.primary_currency)];
  }, [movements, currency, selectedAccount, snapshot.accounts, snapshot.preferences.primary_currency]);
  const totals = useMemo(() => summaryCurrencies.map(code => movementTotals(movements, snapshot.reimbursements, code, personal)), [summaryCurrencies, movements, snapshot.reimbursements, personal]);
  const bars = useMemo(() => flowBars(movements, period, summaryCurrencies[0]), [movements, period, summaryCurrencies]);

  // Every #tag of the archive, alphabetical, for the "Etichetta" chip (P7-03).
  const tagOptions = useMemo(() => {
    const labels = new Map<string, string>();
    for (const { tag } of snapshot.entries) for (const item of movementTags(tag)) if (!labels.has(item.key)) labels.set(item.key, item.label);
    return [...labels].sort((a, b) => a[1].localeCompare(b[1])).map(([value, label]) => ({ value, label: `#${label}`, icon: 'tag' as const, tint: color.accent }));
  }, [snapshot.entries]);
  const filtersActive = Boolean(kind || accountId || categoryId || personId || tagFilter || currency || term || personal || day);

  function reset() {
    setKind(''); setAccountId(''); setCategoryId(''); setPersonId(''); setTagFilter(''); setCurrency(''); setQuery(''); setDay('');
    // Drop the link that opened the list too, so the same link applies again next time.
    if ([params.kind, params.period, params.category, params.account, params.currency, params.basis, params.tag].some(value => value !== undefined)) {
      router.setParams({ kind: undefined, period: undefined, category: undefined, account: undefined, currency: undefined, basis: undefined, tag: undefined });
    }
  }

  function choosePeriod(next: typeof selection) {
    setSelection(next);
    setDay('');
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

  const dateLabel = (date: string) => numericDate(new Date(`${date}T00:00:00Z`), language);
  const dayText = (date: string) => {
    const base = dayLabel(date, language);
    return date === today() ? t('Oggi, {0}', base) : date === shiftDay(today(), -1) ? t('Ieri, {0}', base) : base;
  };

  const periodControl = <PeriodControl value={selection} onChange={choosePeriod} variant="chip" firstYear={firstYear} />;
  const filterChips = (
    <>
      <FilterChip placeholder={t('Tipo')} value={kind} onChange={chooseKind} allLabel={t('Tutti i tipi')}
        options={kindLabels.map(([value, label]) => ({ value, label: t(label), icon: kindIcons[value] }))} />
      <FilterChip placeholder={t('Conto')} value={accountId} onChange={chooseAccount} allLabel={t('Tutti i conti')}
        options={accountOptions(snapshot.accounts, { balances: snapshot.balances, keep: accountId })} />
      {kind !== 'transfer' && <FilterChip placeholder={t('Categoria')} value={categoryId} onChange={setCategoryId} allLabel={t('Tutte le categorie')}
        options={categoryOptions(snapshot.categories, { kind, none: t('Senza categoria'), keep: categoryId,
          sections: { expense: t('Spese'), income: t('Entrate') } })} />}
      {tagOptions.length > 0 && <FilterChip placeholder={t('Etichetta')} value={tagFilter} onChange={setTagFilter} allLabel={t('Tutte le etichette')}
        options={tagOptions} />}
      {people.length > 0 && <FilterChip placeholder={t('Persona')} value={personId} onChange={setPersonId} allLabel={t('Tutte le persone')}
        options={personOptions(people)} />}
      {currencies.length > 1 && <FilterChip placeholder={t('Valuta')} value={currency} onChange={code => setCurrency(code as CurrencyCode | '')} allLabel={t('Tutte le valute')}
        options={currencyOptions(language, { only: currencies.filter(code => !selectedAccount || selectedAccount.currency === code || currency === code) })} />}
      {!!day && <Chip label={dateLabel(day)} icon="close" selected onPress={() => setDay('')} />}
      {personal && <Chip label={t('Quota personale')} icon="close" selected onPress={() => router.setParams({ basis: undefined })} />}
    </>
  );
  const activeCount = [kind, accountId, categoryId, personId, tagFilter, currency, term, personal ? 'p' : '', day].filter(Boolean).length;
  const resetButton = filtersActive && (
    <Pressable accessibilityRole="button" accessibilityLabel={t('Azzera filtri')} onPress={reset} hitSlop={6}
      style={({ hovered, pressed }) => [styles.reset, (hovered || pressed) && styles.resetHover]}>
      <Icon name="close" size={13} tint={color.accent} />
      <Text style={styles.resetText}>{t('Azzera filtri')}</Text>
      <View style={styles.resetCount}><Text style={styles.resetCountText}>{activeCount}</Text></View>
    </Pressable>
  );

  const search = (
    <SearchField value={query} onChangeText={setQuery} placeholder={t('Cerca nota, importo o #etichetta')} accessibilityLabel={t('Cerca movimenti')} />
  );

  const countText = rows.length === 1 ? t('1 movimento') : t('{0} movimenti', rows.length);
  const summary = (
    <Card style={{ gap: space.lg }}>
      <View style={styles.summaryHead}>
        <Text style={styles.count}>{countText}</Text>
        <Text numberOfLines={1} style={[type.caption, { flexShrink: 1 }]}>{periodPhrase(selection, language, today(), t)}</Text>
      </View>
      {totals.map((item, index) => (
        <View key={item.currency} style={[{ gap: space.lg }, index > 0 && styles.currencyBlock]}>
          {totals.length > 1 && <Text style={type.label}>{item.currency}</Text>}
          <FlowSummary totals={item} stacked={desktop || [item.expense, item.income, item.refunds]
            .some(units => formatAmount({ currency: item.currency, minorUnits: Number(units) }, language).length > 9)} />
          {item.currency === summaryCurrencies[0] && bars.bars.length > 1 && bars.bars.some(bar => bar.expense > 0n) && (
            <SpendBars bars={bars} selected={day}
              onSelect={key => {
                if (bars.unit === 'day') setDay(day === key ? '' : key);
                else choosePeriod({ ...selection, mode: 'month', anchor: `${key}-01` });
              }} />
          )}
        </View>
      ))}
    </Card>
  );

  const header = (
    <>
      <PageHeader title={t('Movimenti')} actions={desktop ? (
        <View style={styles.headerActions}>
          {periodControl}
          <Button label={t('Modifica in blocco')} variant="secondary" compact icon="edit" href="/archive" />
        </View>
      ) : (
        <IconButton icon="search" label={t('Cerca')} filled={searchOpen || !!query} onPress={() => setSearchOpen(!searchOpen)} />
      )} />
      <SpaceSwitcher spaces={snapshot.spaces} />
      {spaceMembers.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ flexDirection: 'row', gap: space.sm }}>
          <Chip label={t('Tutti i membri')} selected={!memberId} onPress={() => setMemberId(undefined)} />
          {spaceMembers.map(m => (
            <Chip key={m.memberId} icon="people" label={m.label} selected={memberId === m.memberId}
              onPress={() => setMemberId(memberId === m.memberId ? undefined : { spaceId: resolvedSpaceId, memberId: m.memberId })} />
          ))}
        </ScrollView>
      )}
    </>
  );

  // Desktop: one row under the title, search first and the filters after it. Phone: the period, then the filters in a
  // row that scrolls sideways and fades at the right edge, so it is clear there is more (MOV-01).
  const toolbar = desktop ? (
    <View style={styles.toolbar}>
      <View style={styles.toolbarSearch}>{search}</View>
      <View style={styles.toolbarFilters}>
        <View style={styles.filterLabel}>
          <Icon name="filter" size={15} tint={color.textSecondary} />
          <Text style={type.label}>{t('Filtra')}</Text>
        </View>
        {filterChips}
      </View>
      {resetButton}
    </View>
  ) : (
    <View style={{ gap: space.sm }}>
      {(searchOpen || !!query) && search}
      <View style={styles.periodRow}>{periodControl}</View>
      <View style={styles.scrollerWrap}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled"
          style={styles.scroller} contentContainerStyle={styles.scrollerContent}>{resetButton}{filterChips}</ScrollView>
        <LinearGradient pointerEvents="none" colors={[withAlpha(color.bg, 0), color.bg]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
          style={styles.fade} />
      </View>
    </View>
  );

  const drafts = <PendingDraftsSection snapshot={snapshot} archive={archive} onChanged={refresh} />;

  const empty = (
    <Card><EmptyState icon="search" title={t('Nessun movimento trovato')}
      body={filtersActive ? t('Prova a togliere qualche filtro o a cambiare periodo.')
        : snapshot.entries.length > 0 ? t('In questo periodo non c’è niente. Prova un altro periodo.') : t('Registra una spesa con il pulsante +.')}
      action={filtersActive ? <Button label={t('Azzera filtri')} variant="secondary" compact onPress={reset} /> : (
        <View style={styles.emptyActions}>
          {snapshot.entries.length > 0 && canShift(selection) && <Button label={t('Periodo precedente')} variant="secondary" compact onPress={() => choosePeriod(shiftSelection(selection, -1))} />}
          {snapshot.entries.length > 0 && selection.mode !== 'all' && <Button label={t('Tutto il periodo')} variant="secondary" compact onPress={() => choosePeriod({ ...selection, mode: 'all' })} />}
          {snapshot.accounts.some(account => !account.archived)
            ? <Button label={t('Nuova spesa')} icon="plus" compact href={{ pathname: '/movement', params: { origin: 'movements' } }} />
            : <Button label={t('Crea conto')} icon="plus" compact href="/accounts?create=1" />}
        </View>
      )} /></Card>
  );

  const list = (
    <FlatList
      style={{ flex: 1, minWidth: 0 }}
      contentContainerStyle={{ paddingBottom: desktop ? space.xxl : insets.bottom + 148, gap: space.lg }}
      keyboardShouldPersistTaps="handled"
      data={groups}
      keyExtractor={group => group.date}
      ListHeaderComponent={desktop ? drafts : <View style={{ gap: space.md }}>{header}{toolbar}{drafts}{summary}</View>}
      ListEmptyComponent={empty}
      renderItem={({ item: group }) => (
        <View style={{ gap: space.sm }}>
          <View style={styles.dayHeader}>
            <Text style={styles.dayLabel}>{dayText(group.date)}</Text>
            <View style={{ alignItems: 'flex-end' }}>
              {Array.from(dayNet(group.entries.map(entry => entry.movement))).map(([code, minorUnits]) => (
                <Amount key={code} value={{ currency: code, minorUnits }} size={13} signed style={{ color: color.textSecondary }} />
              ))}
            </View>
          </View>
          <Card padded={false} style={styles.dayCard}>
            {group.entries.map(({ movement, tag }, index) => {
              const badge = badges.get(movement.id);
              const deposit = deposits.get(movement.id);
              return (
                <View key={movement.id} style={index > 0 && styles.separator}>
                  <MovementRow flat movement={movement} lookup={lookup} showDate={false} accountId={selectedAccount?.id} tag={tag}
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
      await refresh();
    } catch {
      showToast(t('Impossibile eliminare il movimento. Potrebbe essere stato modificato o collegato.'), undefined, 'error');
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
      {toolbar}
      <View style={styles.columns}>
        {list}
        <ScrollView style={{ width: sideWidth, flexGrow: 0, flexShrink: 0 }} contentContainerStyle={{ gap: space.lg, paddingBottom: space.xxl }}>
          {summary}
          {detailEntry
            ? <MovementDetail key={detailEntry.movement.id} entry={detailEntry} lookup={lookup} snapshot={snapshot} archive={archive}
              peopleById={peopleById} deposit={deposits.get(detailEntry.movement.id)} showRecordedAmount={personal}
              onDeleted={() => { setSelectedId(undefined); void refresh(); }} />
            : rows.length > 0 && <Card><EmptyState icon="list" title={t('Seleziona un movimento')} body={t('Qui vedi i dettagli e puoi modificarlo.')} /></Card>}
        </ScrollView>
      </View>
    </Screen>
  );
}

/** Uscite (red), Entrate and Rimborsi (green): three columns on the phone, three lines in the desktop side column. */
function FlowSummary({ totals, stacked }: { totals: ReturnType<typeof movementTotals>; stacked: boolean }) {
  const { t } = useLanguage();
  const items = [
    { label: t('Uscite'), tint: color.negative, value: -totals.expense, tone: 'negative' as const },
    { label: t('Entrate'), tint: color.positive, value: totals.income, tone: 'positive' as const },
    { label: t('Rimborsi'), tint: color.positive, value: totals.refunds, tone: 'positive' as const },
  ];
  return (
    <View style={stacked ? styles.flowStack : styles.flowRow}>
      {items.map(item => (
        <View key={item.label} style={stacked ? styles.flowLine : styles.flowCell}>
          <View style={styles.flowLabel}>
            <View style={[styles.flowDot, { backgroundColor: item.tint }]} />
            <Text style={type.label}>{item.label}</Text>
          </View>
          <Amount value={{ currency: totals.currency, minorUnits: item.value }} size={stacked ? 18 : 17} dimDecimals signed tone={item.tone} />
        </View>
      ))}
    </View>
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

/**
 * Thin bars of money spent: one per day up to two months (a tap filters the list to that day), one per month for a
 * year or everything (a tap opens that month).
 */
function SpendBars({ bars: { unit, bars }, selected, onSelect }: { bars: FlowBars; selected: string; onSelect: (key: string) => void }) {
  const { t, language } = useLanguage();
  const max = bars.reduce((best, bar) => bar.expense > best ? bar.expense : best, 0n);
  const height = 56;
  const short = (month: string) => monthLabel(month, language, false).slice(0, 3);
  const label = (key: string) => unit === 'day'
    ? `${key.slice(8).replace(/^0/, '')} ${short(key.slice(0, 7)).toLocaleLowerCase()}`
    : `${short(key)} ${key.slice(2, 4)}`;
  return (
    <View style={{ gap: 6 }}>
      <View style={[styles.bars, { height, gap: unit === 'day' && bars.length > 31 ? 1 : 3 }]}>
        {bars.map(bar => {
          const active = selected === bar.key;
          const ratio = max > 0n ? Number(bar.expense * 1000n / max) / 1000 : 0;
          return (
            <Pressable key={bar.key} accessibilityRole="button" accessibilityLabel={label(bar.key)} accessibilityState={{ selected: active }}
              onPress={() => onSelect(bar.key)} style={styles.barSlot}>
              {({ hovered }) => (
                <View style={{ height: Math.max(bar.expense > 0n ? 4 : 2, ratio * height), borderRadius: 3,
                  backgroundColor: bar.expense === 0n ? color.chartMuted
                    : active || hovered ? color.negative : withAlpha(color.negative, selected ? 0.3 : 0.6) }} />
              )}
            </Pressable>
          );
        })}
      </View>
      <View style={styles.barLabels}>
        <Text style={type.caption}>{label(bars[0].key)}</Text>
        <Text style={[type.caption, styles.barHint]} numberOfLines={1}>{unit === 'day' ? t('Tocca un giorno per filtrarlo') : t('Tocca un mese per aprirlo')}</Text>
        <Text style={type.caption}>{label(bars[bars.length - 1].key)}</Text>
      </View>
    </View>
  );
}

function MovementDetail({ entry, lookup, snapshot, archive, peopleById, deposit, showRecordedAmount, onDeleted }: {
  entry: Entry; lookup: Lookups; snapshot: LedgerSnapshot; archive: LedgerArchive;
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
      showToast(t('Movimento eliminato'));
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

  return (
    <Card>
      <View style={styles.detailTop}>
        <View style={styles.kindPill}><Text style={styles.kindText}>{kindText}</Text></View>
        {!balanceEntry && <IconButton icon="trash" label={t('Elimina')} disabled={busy || confirming} onPress={() => setConfirming(true)} />}
      </View>
      <View style={styles.detailHero}>
        {visual.icons ? <IconStack items={visual.icons} size={40} base={color.surface} /> : <IconBadge icon={visual.icon} tint={visual.tint} size={52} />}
        <Text accessibilityRole="header" numberOfLines={2} style={[type.heading, { textAlign: 'center' }]}>{visual.title}</Text>
        {flowValue
          ? <Amount size={32} value={flowValue} signed tone={movement.type === 'income' ? 'positive' : movement.type === 'expense' ? 'negative' : undefined} />
          : movement.type === 'transfer' && <Amount size={32} value={movement.fromAmount} />}
        {showRecordedAmount && <Text style={type.label}>{t('Importo registrato')}</Text>}
      </View>
      <View style={styles.detailGroup}>
        {movement.type === 'transfer' ? (
          <>
            <DetailRow label={t('Conto di partenza')} value={lookup.accounts.get(movement.fromAccountId)?.name ?? '?'} />
            <DetailRow label={t('Conto di destinazione')} value={lookup.accounts.get(movement.toAccountId)?.name ?? '?'} />
          </>
        ) : (
          <>
            <DetailRow label={t('Conto')} value={lookup.accounts.get(movement.accountId)?.name ?? '?'} />
            {!visual.icons && visual.category && <DetailRow label={t('Categoria')} value={visual.category.name} />}
          </>
        )}
        {(() => {
          const tagLabel = movementTags(tag).map(item => `#${item.label}`).join(' ');
          return (
            <>
              <DetailRow label={t('Data')} value={dateText === t('oggi') ? t('Oggi') : `${dayLabel(movement.date, language)} ${movement.date.slice(0, 4)}`} last={!tagLabel} />
              {!!tagLabel && <DetailRow label={t('Tag')} value={tagLabel} last />}
            </>
          );
        })()}
      </View>
      {visual.icons && (movement.type === 'expense' || movement.type === 'income') && (
        <View style={{ gap: space.sm }}>
          <Text style={type.label}>{t('Divisa per categoria')}</Text>
          <View style={styles.detailGroup}>
            {categorySlices(movement).map((slice, index) => {
              const category = slice.categoryId ? lookup.categories.get(slice.categoryId) : undefined;
              const look = categoryLook(category, movement.type);
              return (
                <View key={slice.categoryId ?? index} style={[styles.partRow, index > 0 && styles.separator]}>
                  <IconBadge icon={look.icon} tint={look.color} size={30} />
                  <Text numberOfLines={1} style={[type.body, { flex: 1 }]}>{category?.name ?? t('Senza categoria')}</Text>
                  <Amount value={{ currency: movement.amount.currency, minorUnits: slice.minorUnits }} />
                </View>
              );
            })}
          </View>
        </View>
      )}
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
                  <Text numberOfLines={1} style={type.bodyStrong}>{person?.name ?? '?'}  <Text style={{ color: color.textSecondary }}>{money(share.promised)}</Text></Text>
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
              <Text numberOfLines={1} style={type.bodyStrong}>{peopleById.get(deposit.personId)?.name ?? '?'}  <Text style={{ color: color.textSecondary }}>{money(deposit.amount)}</Text></Text>
              <Text style={type.caption}>{t(deposit.expenses === 1 ? 'copre 1 spesa' : 'copre {0} spese', deposit.expenses)}</Text>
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
          <>
            <Button label={t('Modifica')} icon="edit" variant="light" compact style={styles.detailAction}
              href={{ pathname: '/movement', params: { id: movement.id, origin: 'movements' } }} />
            {/* "Duplica" opens a copy of this movement dated today: handy for the expenses that repeat. */}
            <Button label={t('Duplica')} icon="copy" variant="secondary" compact style={styles.detailAction} disabled={busy}
              onPress={() => router.push({ pathname: '/movement', params: { id: movement.id, duplicate: '1', origin: 'movements' } })} />
          </>
        )}
        {movement.type === 'expense' && (
          <Button label={t('Rimborso')} icon="people" variant="secondary" compact style={styles.detailAction}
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
      <Text numberOfLines={1} style={[type.bodyStrong, { flexShrink: 1 }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  emptyActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.sm, marginTop: space.sm },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: space.md, flexWrap: 'wrap', padding: space.sm, paddingRight: space.md, borderRadius: radius.card,
    backgroundColor: color.surface, borderWidth: 1, borderColor: color.border },
  filterLabel: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: space.xs, paddingRight: space.xs },
  reset: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingLeft: 12, paddingRight: 8, borderRadius: radius.pill,
    backgroundColor: withAlpha(color.accent, 0.12), marginLeft: 'auto' },
  resetHover: { backgroundColor: withAlpha(color.accent, 0.2) },
  resetText: { fontFamily: font.semibold, fontSize: 13.5, color: color.accent },
  resetCount: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 6, backgroundColor: color.accent, alignItems: 'center', justifyContent: 'center' },
  resetCountText: { fontFamily: font.bold, fontSize: 11, color: color.onAccent },
  toolbarSearch: { flexGrow: 1, flexBasis: 240, maxWidth: 320, minWidth: 220 },
  toolbarFilters: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm, flexShrink: 1 },
  columns: { flex: 1, flexDirection: 'row', gap: space.xl },
  periodRow: { flexDirection: 'row', alignItems: 'center' },
  scrollerWrap: { position: 'relative' },
  scroller: { flexGrow: 0 },
  scrollerContent: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingRight: 48 },
  fade: { position: 'absolute', right: 0, top: 0, bottom: 0, width: 40 },
  summaryHead: { flexDirection: 'row', alignItems: 'baseline', gap: space.sm },
  count: { fontFamily: font.semibold, fontSize: 15, color: color.text },
  currencyBlock: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.border, paddingTop: space.lg },
  flowRow: { flexDirection: 'row', gap: space.md },
  flowCell: { flex: 1, minWidth: 0, gap: 4 },
  flowStack: { gap: space.sm },
  flowLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md, minHeight: 28 },
  flowLabel: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  flowDot: { width: 8, height: 8, borderRadius: 4 },
  dayHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 6 },
  dayLabel: { fontFamily: font.semibold, fontSize: 13, color: color.textSecondary },
  dayCard: { paddingVertical: 2, paddingHorizontal: 4, gap: 0 },
  separator: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.border },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: radius.round, paddingVertical: 2, paddingLeft: 3, paddingRight: 8, flexShrink: 0 },
  pillDot: { width: 8, height: 8, borderRadius: 4, marginLeft: 5 },
  pillText: { fontFamily: font.semibold, fontSize: 12 },
  bars: { flexDirection: 'row', alignItems: 'flex-end' },
  barSlot: { flex: 1, minWidth: 2, height: '100%', justifyContent: 'flex-end' },
  barLabels: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  barHint: { flexShrink: 1, textAlign: 'center', color: color.textMuted },
  detailTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  kindPill: { minHeight: 28, paddingHorizontal: 12, borderRadius: radius.pill, justifyContent: 'center', backgroundColor: color.surfaceRaised },
  kindText: { fontFamily: font.semibold, fontSize: 12.5, color: color.textSecondary },
  detailHero: { alignItems: 'center', gap: space.sm, paddingBottom: space.sm },
  detailGroup: { borderRadius: radius.inset, borderWidth: 1, borderColor: color.border, paddingHorizontal: 14 },
  partRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 48 },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, minHeight: 46 },
  detailActions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  // Natural width and wrapping: three actions never cut their label ("Rimbor…").
  detailAction: { flexGrow: 1 },
  shareRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: radius.inset, backgroundColor: color.surfaceRaised },
  splitBar: { flexDirection: 'row', height: 8, borderRadius: 4, overflow: 'hidden', gap: 2 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  error: { fontFamily: font.medium, fontSize: 13, color: color.negative },
});
