import { useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { Movement } from '@/domain/ledger/ledger';
import { currencyDecimals } from '@/domain/ledger/money';
import type { CurrencyCode } from '@/domain/ledger/money';
import { categoryLook } from '@/features/categories/appearance';
import { today } from '@/features/local-ledger/presentation';
import { type LedgerSnapshot, useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { useLanguage } from '@/i18n/use-language';
import {
  Amount, Button, Card, Chip, EmptyState, IconButton, PageHeader, Screen, SearchField, useLayout,
} from '@/ui/components';
import { dayLabel, monthLabel, shiftMonth } from '@/ui/format';
import { color, font, space, type } from '@/ui/theme';

import { accountAppearance, lookups, MovementRow } from './rows';
import { flowTotals, primaryCurrency } from './summary';

type Kind = '' | 'expense' | 'income' | 'transfer';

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
  const params = useLocalSearchParams<{ kind?: string; period?: string; currency?: string; category?: string; account?: string }>();
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<Kind>('');
  const [month, setMonth] = useState<string | null>(today().slice(0, 7));
  const [accountId, setAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode | ''>('');
  const [filtersOpen, setFiltersOpen] = useState(false);

  useEffect(() => {
    if (params.kind !== undefined) setKind((['expense', 'income', 'transfer'].includes(params.kind) ? params.kind : '') as Kind);
    if (params.period !== undefined) setMonth(/^\d{4}-\d{2}$/.test(params.period) ? params.period : null);
    if (params.category !== undefined) setCategoryId(params.category);
    if (params.account !== undefined) setAccountId(params.account);
    if (params.currency !== undefined) setCurrency(Object.hasOwn(currencyDecimals, params.currency) ? params.currency as CurrencyCode : '');
  }, [params.kind, params.period, params.category, params.account, params.currency]);

  const lookup = useMemo(() => lookups(snapshot), [snapshot]);
  const term = query.trim().toLocaleLowerCase('it-IT');
  const filtered = useMemo(() => snapshot.entries.filter(({ movement, tag }) => {
    if (kind && movement.type !== kind) return false;
    if (month && !movement.date.startsWith(month)) return false;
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
  }).sort((a, b) => b.movement.date.localeCompare(a.movement.date)), [snapshot.entries, kind, month, accountId, categoryId, currency, term, lookup]);

  const selectedAccount = lookup.accounts.get(accountId);
  const currencies = [...new Set([...snapshot.accounts.map(account => account.currency), ...(currency ? [currency] : [])])].sort();
  const movements = useMemo(() => filtered.map(row => row.movement), [filtered]);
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
  const filtersActive = Boolean(kind || accountId || categoryId || currency || term);

  function reset() {
    setKind(''); setAccountId(''); setCategoryId(''); setCurrency(''); setQuery('');
  }

  const summary = (
    <Card>
      {aggregate.totals.map(({ code, income, expense, net }) => (
        <View key={code} style={[styles.summary, (income.minorUnits > 999999999n || expense.minorUnits > 999999999n) && styles.largeSummary]}>
          <SummaryItem label={t('Entrate')} value={<Amount value={income} size={17} />} />
          <SummaryItem label={t('Uscite')} value={<Amount value={expense} size={17} />} />
          <SummaryItem label={t('Netto')} value={<Amount value={net} size={17} signed tone="auto" />} />
        </View>
      ))}
      <Text style={type.caption}>{t('{0} movimenti', filtered.length)}</Text>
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
      <Text style={type.label}>{t('Periodo')}</Text>
      <View style={styles.wrap}>
        <Chip label={t('Questo mese')} selected={month === today().slice(0, 7)} onPress={() => setMonth(today().slice(0, 7))} />
        <Chip label={t('Tutti i periodi')} selected={month === null} onPress={() => setMonth(null)} />
      </View>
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
    <PageHeader title={t('Movimenti')} subtitle={month ? monthLabel(month, language) : t('Tutti i periodi')} actions={(
      <>
        {month && <IconButton icon="back" label={t('Mese precedente')} onPress={() => setMonth(shiftMonth(month, -1))} />}
        {month && <IconButton icon="forward" label={t('Mese successivo')} onPress={() => setMonth(shiftMonth(month, 1))} />}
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
      data={filtered}
      keyExtractor={({ movement }) => movement.id}
      ListHeaderComponent={desktop ? search : (
        <View style={{ gap: space.md }}>
          {header}
          {search}
          <View style={styles.wrap}>
            <Chip label={t('Filtri')} selected={filtersOpen} onPress={() => setFiltersOpen(!filtersOpen)} />
            {!filtersOpen && selectedAccount && <Chip label={selectedAccount.name} icon="close" selected onPress={() => setAccountId('')} />}
            {!filtersOpen && currency && <Chip label={currency} icon="close" selected onPress={() => setCurrency('')} />}
            {!filtersOpen && filterCategory && <Chip label={filterCategory} icon="close" selected onPress={() => setCategoryId('')} />}
          </View>
          {filtersOpen && filters}
          {summary}
        </View>
      )}
      ListEmptyComponent={<Card><EmptyState icon="search" title={t('Nessun movimento trovato')}
        body={filtersActive ? t('Prova a togliere qualche filtro o a cambiare periodo.') : t('Registra una spesa con il pulsante +.')} /></Card>}
      renderItem={({ item: { movement }, index }) => (
        <View style={{ gap: space.xs }}>
          {filtered[index - 1]?.movement.date !== movement.date && (
            <View style={styles.dayHeader}>
              <Text style={styles.dayLabel}>{dayLabel(movement.date, language)}</Text>
              <View style={{ alignItems: 'flex-end' }}>
                {Array.from(aggregate.days.get(movement.date) ?? []).map(([code, minorUnits]) => (
                  <Amount key={code} value={{ currency: code, minorUnits }} size={13} signed style={{ color: color.textSecondary }} />
                ))}
              </View>
            </View>
          )}
          <MovementRow movement={movement} lookup={lookup} showDate={false} accountId={selectedAccount?.id} />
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
          {summary}
          {filters}
          <Button label={t('Modifica in blocco e riconciliazione')} variant="secondary" icon="edit" href="/archive" />
        </ScrollView>
      </View>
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
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 6 },
  dayHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 4 },
  dayLabel: { fontFamily: font.semibold, fontSize: 13, color: color.textSecondary },
});
