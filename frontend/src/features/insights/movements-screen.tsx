import { useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import type { Movement } from '@/domain/ledger/ledger';
import type { CurrencyCode } from '@/domain/ledger/money';
import { categoryAppearance } from '@/features/categories/appearance';
import { today } from '@/features/local-ledger/presentation';
import { type LedgerSnapshot, useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { useLanguage } from '@/i18n/use-language';
import {
  Amount, Button, Card, Chip, Columns, EmptyState, IconButton, PageHeader, Screen, SearchField, useLayout,
} from '@/ui/components';
import { dayLabel, monthLabel, shiftMonth } from '@/ui/format';
import { color, font, type } from '@/ui/theme';

import { accountAppearance, lookups, MovementRow } from './rows';
import { primaryCurrency } from './summary';

type Kind = '' | 'expense' | 'income' | 'transfer';
const PAGE = 150;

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
  const [limit, setLimit] = useState(PAGE);

  useEffect(() => {
    if (params.kind !== undefined) setKind((['expense', 'income', 'transfer'].includes(params.kind) ? params.kind : '') as Kind);
    if (params.period !== undefined) setMonth(/^\d{4}-\d{2}$/.test(params.period) ? params.period : null);
    if (params.category !== undefined) setCategoryId(params.category);
    if (params.account !== undefined) setAccountId(params.account);
    if (params.currency !== undefined) setCurrency(params.currency as CurrencyCode);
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
      if (value.currency !== currency && (movement.type !== 'transfer' || movement.toAmount.currency !== currency)) return false;
    }
    if (!term) return true;
    const category = (movement.type === 'expense' || movement.type === 'income') && movement.categoryId
      ? lookup.categories.get(movement.categoryId)?.name : '';
    const accounts = movement.type === 'transfer'
      ? [lookup.accounts.get(movement.fromAccountId)?.name, lookup.accounts.get(movement.toAccountId)?.name]
      : [lookup.accounts.get(movement.accountId)?.name];
    return [movement.note, tag, category, ...accounts].some(value => (value ?? '').toLocaleLowerCase('it-IT').includes(term));
  }).sort((a, b) => b.movement.date.localeCompare(a.movement.date)), [snapshot.entries, kind, month, accountId, categoryId, currency, term, lookup]);

  const summaryCurrency = (currency || primaryCurrency(snapshot.accounts)) as CurrencyCode;
  let income = 0;
  let expense = 0;
  for (const { movement } of filtered) {
    if (movement.type === 'income' && movement.amount.currency === summaryCurrency) income += movement.amount.minorUnits;
    if (movement.type === 'expense' && movement.amount.currency === summaryCurrency) expense += movement.amount.minorUnits;
  }

  const groups: { date: string; rows: typeof filtered; net: number }[] = [];
  for (const row of filtered.slice(0, limit)) {
    let group = groups[groups.length - 1];
    if (!group || group.date !== row.movement.date) {
      group = { date: row.movement.date, rows: [], net: 0 };
      groups.push(group);
    }
    group.rows.push(row);
    const { movement } = row;
    if ((movement.type === 'income' || movement.type === 'expense') && movement.amount.currency === summaryCurrency) {
      group.net += movement.type === 'income' ? movement.amount.minorUnits : -movement.amount.minorUnits;
    }
  }

  const activeAccounts = snapshot.accounts.filter(account => !account.archived);
  const category = categoryId && categoryId !== 'none' ? lookup.categories.get(categoryId) : undefined;
  const filtersActive = Boolean(kind || accountId || categoryId || currency || term);

  const summary = (
    <View style={styles.summary}>
      <SummaryItem label={t('Entrate')} value={<Amount value={{ currency: summaryCurrency, minorUnits: income }} size={17} />} />
      <View style={styles.summaryDivider} />
      <SummaryItem label={t('Uscite')} value={<Amount value={{ currency: summaryCurrency, minorUnits: expense }} size={17} />} />
      <View style={styles.summaryDivider} />
      <SummaryItem label={t('Netto')} value={<Amount value={{ currency: summaryCurrency, minorUnits: income - expense }} size={17} signed tone="auto" />} />
    </View>
  );

  const typeChips = (
    <>
      {([['', 'Tutti'], ['expense', 'Spese'], ['income', 'Entrate'], ['transfer', 'Trasferimenti']] as const).map(([value, label]) => (
        <Chip key={value || 'all'} label={t(label)} selected={kind === value} onPress={() => setKind(value)} />
      ))}
    </>
  );
  const accountChips = activeAccounts.map(account => {
    const look = accountAppearance(account);
    return <Chip key={account.id} label={account.name} icon={look.icon} tint={look.color} selected={accountId === account.id}
      onPress={() => setAccountId(accountId === account.id ? '' : account.id)} />;
  });
  const categoryChips = snapshot.categories.filter(item => !kind || kind === item.type).map(item => {
    const look = categoryAppearance(item.name, item.type);
    return <Chip key={item.id} label={item.name} icon={look.icon} tint={look.color} selected={categoryId === item.id}
      onPress={() => setCategoryId(categoryId === item.id ? '' : item.id)} />;
  });

  const list = (
    <View style={{ gap: 18 }}>
      {groups.length === 0 && (
        <Card>
          <EmptyState icon="search" title={t('Nessun movimento trovato')}
            body={filtersActive ? t('Prova a togliere qualche filtro o a cambiare periodo.') : t('Registra una spesa con il pulsante +.')} />
        </Card>
      )}
      {groups.map(group => (
        <View key={group.date} style={{ gap: 6 }}>
          <View style={styles.dayHeader}>
            <Text style={styles.dayLabel}>{dayLabel(group.date, language)}</Text>
            {group.net !== 0 && <Amount value={{ currency: summaryCurrency, minorUnits: group.net }} size={13} signed
              style={{ color: color.textSecondary, fontFamily: font.medium }} />}
          </View>
          {group.rows.map(({ movement }) => <MovementRow key={movement.id} movement={movement} lookup={lookup} showDate={false} />)}
        </View>
      ))}
      {filtered.length > limit && <Button label={t('Mostra altri')} variant="secondary" onPress={() => setLimit(limit + PAGE)} />}
    </View>
  );

  const header = (
    <PageHeader title={t('Movimenti')} subtitle={month ? monthLabel(month, language) : t('Tutti i periodi')} actions={(
      <>
        {month && <IconButton icon="back" label={t('Mese precedente')} onPress={() => setMonth(shiftMonth(month, -1))} />}
        {month && <IconButton icon="forward" label={t('Mese successivo')} onPress={() => setMonth(shiftMonth(month, 1))} />}
      </>
    )} />
  );

  if (desktop) {
    return (
      <Screen>
        {header}
        <Columns ratios={[1.7, 1]}>
          {[
            <View key="list" style={{ gap: 14 }}>
              <SearchField value={query} onChangeText={setQuery} placeholder={t('Cerca per nota, categoria, conto o tag')} accessibilityLabel={t('Cerca movimenti')} />
              {list}
            </View>,
            <View key="side" style={{ gap: 14 }}>
              <Card>{summary}<Text style={type.caption}>{t('{0} movimenti', filtered.length)}</Text></Card>
              <Card>
                <Text style={type.label}>{t('Periodo')}</Text>
                <View style={styles.wrap}>
                  <Chip label={t('Questo mese')} selected={month === today().slice(0, 7)} onPress={() => setMonth(today().slice(0, 7))} />
                  <Chip label={t('Tutti i periodi')} selected={month === null} onPress={() => setMonth(null)} />
                </View>
                <Text style={type.label}>{t('Tipo')}</Text>
                <View style={styles.wrap}>{typeChips}</View>
                <Text style={type.label}>{t('Conto')}</Text>
                <View style={styles.wrap}>{accountChips}</View>
                <Text style={type.label}>{t('Categoria')}</Text>
                <View style={styles.wrap}>{categoryChips}</View>
                {filtersActive && <Button label={t('Azzera filtri')} variant="ghost" compact onPress={() => {
                  setKind(''); setAccountId(''); setCategoryId(''); setCurrency(''); setQuery('');
                }} />}
              </Card>
              <Button label={t('Modifica in blocco e riconciliazione')} variant="secondary" icon="edit" href="/archive" />
            </View>,
          ]}
        </Columns>
      </Screen>
    );
  }

  return (
    <Screen>
      {header}
      <SearchField value={query} onChangeText={setQuery} placeholder={t('Cerca per nota, categoria, conto o tag')} accessibilityLabel={t('Cerca movimenti')} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} style={styles.chipScroll}>
        <Chip label={t('Tutti i periodi')} icon="calendar" selected={month === null}
          onPress={() => setMonth(month ? null : today().slice(0, 7))} />
        {typeChips}
      </ScrollView>
      {(accountChips.length > 1 || category || categoryId === 'none') && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} style={styles.chipScroll}>
          {categoryId === 'none' && <Chip label={t('Senza categoria')} selected onPress={() => setCategoryId('')} />}
          {category && <Chip label={category.name} icon="close" selected onPress={() => setCategoryId('')} />}
          {accountChips.length > 1 && accountChips}
        </ScrollView>
      )}
      <Card>{summary}<Text style={type.caption}>{t('{0} movimenti', filtered.length)}</Text></Card>
      {list}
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
  summaryDivider: { width: 1, alignSelf: 'stretch', backgroundColor: color.border },
  chips: { gap: 6, paddingRight: 16 },
  chipScroll: { marginHorizontal: -16, paddingHorizontal: 16, flexGrow: 0 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 6 },
  dayHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 4 },
  dayLabel: { fontFamily: font.semibold, fontSize: 13, color: color.textSecondary },
});
