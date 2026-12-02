import { currencyDecimals } from '@/domain/ledger/money';
import { Link } from 'expo-router';
import type { Href } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { calendarOccurrences, dayOffset } from '@/domain/ledger/forecast';
import { getMovementPostings } from '@/domain/ledger/ledger';
import type { CurrencyCode, ExactMoney } from '@/domain/ledger/money';
import { totalsByCurrency } from '@/domain/ledger/planning';
import { categoryAppearance, categoryLook } from '@/features/categories/appearance';
import { accountAppearance, lookups, MovementRow } from '@/features/insights/rows';
import { dailyFlow, flowTotals, monthPeriod, primaryCurrency, totalsByCategory } from '@/features/insights/summary';
import { today as todayText } from '@/features/local-ledger/presentation';
import { parseAccountingDate } from '@/domain/ledger/accounting-date';

const today = () => parseAccountingDate(todayText());
import { type LedgerSnapshot, useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { useLanguage } from '@/i18n/use-language';
import { Bars, MiniBars } from '@/ui/charts';
import {
  Amount, Button, Card, CardHeader, Columns, EmptyState, IconBadge, IconButton, Inset, ListRow, PageHeader, ProgressBar, Screen,
  Segmented, useLayout,
} from '@/ui/components';
import { dayLabel, formatCompact, monthLabel, shiftMonth } from '@/ui/format';
import { Icon } from '@/ui/icon';
import { color, type } from '@/ui/theme';

export default function HomeScreen() {
  const { t, language } = useLanguage();
  const { state, retry } = useLocalSnapshot();
  const { desktop, ready } = useLayout();

  return (
    <Screen>
      <PageHeader title={t('Panoramica')} subtitle={ready ? dayLabel(today(), language) : undefined}
        actions={!desktop && <IconButton icon="settings" label={t('Impostazioni')} href="/explore" />} />
      {state.status === 'ready' ? <Overview snapshot={state.snapshot} /> : (
        <Card>
          <EmptyState icon={state.status === 'error' ? 'close' : 'inbox'}
            title={t(state.status === 'loading' ? 'Apertura archivio…' : 'Impossibile aprire l’archivio locale.')}
            action={state.status === 'error' ? <Button label={t('Riprova')} variant="secondary" onPress={retry} /> : undefined} />
        </Card>
      )}
    </Screen>
  );
}

function Overview({ snapshot }: { snapshot: LedgerSnapshot }) {
  const { t } = useLanguage();
  const { desktop } = useLayout();
  const lookup = useMemo(() => lookups(snapshot), [snapshot]);
  const currency = primaryCurrency(snapshot.accounts);
  const movements = useMemo(() => snapshot.entries.map(entry => entry.movement), [snapshot.entries]);

  if (snapshot.accounts.length === 0) {
    return (
      <Card>
        <EmptyState icon="wallet" title={t('Benvenuto in Quadra')}
          body={t('Importa lo storico di 1Money oppure crea il primo conto per iniziare.')}
          action={(
            <View style={styles.emptyActions}>
              <Button label={t('Importa da 1Money')} icon="download" href="/import" />
              <Button label={t('Crea conto')} variant="secondary" href={{ pathname: '/accounts', params: { create: '1' } }} />
              <Button label={t('Prova la demo')} variant="ghost" href="/demo" />
            </View>
          )} />
      </Card>
    );
  }

  const balance = <BalanceCard snapshot={snapshot} currency={currency} />;
  const month = <MonthCard movements={movements} currency={currency} />;
  const recent = (
    <Card>
      <CardHeader icon="list" title={t('Ultimi movimenti')} action={t('Vedi tutti')} href="/movements" />
      <View style={styles.list}>
        {[...snapshot.entries].sort((a, b) => b.movement.date.localeCompare(a.movement.date)).slice(0, desktop ? 7 : 5)
          .map(({ movement }) => <MovementRow key={movement.id} movement={movement} lookup={lookup} />)}
        {snapshot.entries.length === 0 && <EmptyState icon="list" title={t('Nessun movimento registrato.')} />}
      </View>
    </Card>
  );
  const accounts = <AccountsCard snapshot={snapshot} />;
  const upcoming = <UpcomingCard snapshot={snapshot} />;
  const top = <TopCategories snapshot={snapshot} currency={currency} />;

  if (desktop) {
    return (
      <Columns ratios={[1.55, 1]}>
        {[<View key="l" style={styles.stack}>{balance}{month}{recent}</View>,
          <View key="r" style={styles.stack}>{upcoming}{accounts}{top}</View>]}
      </Columns>
    );
  }
  return <View style={styles.stack}>{balance}{upcoming}{month}{top}{recent}{accounts}</View>;
}

function BalanceCard({ snapshot, currency }: { snapshot: LedgerSnapshot; currency: CurrencyCode }) {
  const { t } = useLanguage();
  const totals = useMemo(() => totalsByCurrency(snapshot.accounts, snapshot.balances), [snapshot]);
  const main = totals.find(total => total.currency === currency) ?? { currency, minorUnits: 0n };
  const others = totals.filter(total => total.currency !== currency && total.minorUnits !== 0n);
  const series = useMemo(() => {
    const accounts = new Map(snapshot.accounts.map(account => [account.id, account]));
    const from = today();
    const daily = new Map<string, bigint>();
    for (const { movement } of snapshot.entries) {
      if (movement.date < dayOffset(from, -6)) continue;
      for (const posting of getMovementPostings(movement, accounts)) {
        if (posting.amount.currency !== currency || accounts.get(posting.accountId)?.archived) continue;
        daily.set(movement.date, (daily.get(movement.date) ?? 0n) + BigInt(posting.amount.minorUnits));
      }
    }
    let closing = main.minorUnits;
    for (const [date, value] of daily) if (date > from) closing -= value;
    const values = [closing];
    for (let offset = 0; offset < 6; offset++) {
      closing -= daily.get(dayOffset(from, -offset)) ?? 0n;
      values.unshift(closing);
    }
    return values;
  }, [snapshot, currency, main.minorUnits]);
  const change = series[series.length - 1] - series[0];

  return (
    <Card>
      <CardHeader icon="balance" title={t('Saldo totale')} action={t('Conti')} href="/accounts" />
      <Inset style={styles.balanceInset}>
        <View style={{ flexShrink: 1, gap: 4 }}>
          <Amount value={main} size={34} />
          {others.map(total => <Amount key={total.currency} value={total} size={15} style={{ color: color.textSecondary }} />)}
        </View>
        <MiniBars values={series.map(Number)} />
      </Inset>
      <View style={styles.footer}>
        <Text style={type.caption}>{t('Ultimi 7 giorni')}</Text>
        <View style={styles.delta}>
          <Icon name={change >= 0 ? 'arrowUp' : 'arrowDown'} size={13} tint={change >= 0 ? color.positive : color.negative} />
          <Amount value={{ currency, minorUnits: change }} size={13} signed tone={change >= 0 ? 'positive' : 'negative'} />
        </View>
      </View>
    </Card>
  );
}

function MonthCard({ movements, currency }: { movements: LedgerSnapshot['entries'][number]['movement'][]; currency: CurrencyCode }) {
  const { t, language } = useLanguage();
  const [which, setWhich] = useState<'current' | 'previous'>('current');
  const thisMonth = today().slice(0, 7);
  const month = which === 'current' ? thisMonth : shiftMonth(thisMonth, -1);
  const period = monthPeriod(month);
  const totals = flowTotals(movements, period, currency);
  const days = dailyFlow(movements, period, currency);

  return (
    <Card>
      <CardHeader icon="flow" title={t('Flusso di cassa')} action={t('Analisi')} href="/analysis" />
      <Segmented value={which} onChange={setWhich}
        options={[{ value: 'previous', label: monthLabel(shiftMonth(thisMonth, -1), language, false) },
          { value: 'current', label: monthLabel(thisMonth, language, false) }]} />
      <View style={styles.tiles}>
        <StatTile label={t('Entrate')} icon="arrowUp" tint={color.positive} value={totals.income}
          href={{ pathname: '/movements', params: { kind: 'income', period: month, currency } }} />
        <StatTile label={t('Uscite')} icon="arrowDown" tint={color.orange} value={totals.expense}
          href={{ pathname: '/movements', params: { kind: 'expense', period: month, currency } }} />
      </View>
      <Inset>
        <Bars height={130} axis={value => formatCompact(value / 10 ** currencyDecimals[currency], language, currencyDecimals[currency])}
          points={days.map(day => ({ key: day.date, label: String(Number(day.date.slice(8))), primary: Number(day.expense), secondary: Number(day.income) }))} />
        <View style={styles.legend}>
          <Legend tint={color.negative} label={t('Uscite')} />
          <Legend tint={color.positive} label={t('Entrate')} />
        </View>
      </Inset>
    </Card>
  );
}

function StatTile({ label, icon, tint, value, href }: { label: string; icon: 'arrowUp' | 'arrowDown'; tint: string; value: ExactMoney; href: Href }) {
  return (
    <Link href={href} asChild>
      <Pressable accessibilityRole="link" accessibilityLabel={label} style={styles.tile}>
        <View style={styles.tileTop}>
          <IconBadge icon={icon} tint={tint} size={28} />
          <Text style={type.label}>{label}</Text>
        </View>
        <Amount value={value} size={22} />
      </Pressable>
    </Link>
  );
}

function Legend({ tint, label }: { tint: string; label: string }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.dot, { backgroundColor: tint }]} />
      <Text style={type.caption}>{label}</Text>
    </View>
  );
}

function TopCategories({ snapshot, currency }: { snapshot: LedgerSnapshot; currency: CurrencyCode }) {
  const { t } = useLanguage();
  const month = today().slice(0, 7);
  const rows = totalsByCategory(snapshot.entries.map(entry => entry.movement), monthPeriod(month), currency, 'expense').slice(0, 4);
  const names = new Map(snapshot.categories.map(category => [category.id, category.name]));
  if (rows.length === 0) return null;
  return (
    <Card>
      <CardHeader icon="chart" title={t('Dove vanno i soldi')} action={t('Analisi')} href="/analysis" />
      <View style={{ gap: 14 }}>
        {rows.map(row => {
          const name = row.categoryId ? names.get(row.categoryId) : undefined;
          const look = categoryLook(row.categoryId ? snapshot.categories.find(category => category.id === row.categoryId) : undefined);
          return (
            <View key={row.categoryId ?? 'none'} style={{ gap: 8 }}>
              <View style={styles.categoryLine}>
                <IconBadge icon={look.icon} tint={look.color} size={30} />
                <Text style={[type.bodyStrong, { flex: 1 }]} numberOfLines={1}>{name ?? t('Senza categoria')}</Text>
                <Text style={type.caption}>{Math.round(row.share * 100)}%</Text>
                <Amount value={row.amount} />
              </View>
              <ProgressBar value={row.share} tint={look.color} />
            </View>
          );
        })}
      </View>
    </Card>
  );
}

function AccountsCard({ snapshot }: { snapshot: LedgerSnapshot }) {
  const { t } = useLanguage();
  const accounts = snapshot.accounts.filter(account => !account.archived);
  return (
    <Card>
      <CardHeader icon="wallet" title={t('Conti')} action={t('Gestisci')} href="/accounts" />
      <View style={styles.list}>
        {accounts.slice(0, 6).map(account => {
          const look = accountAppearance(account);
          const balance = snapshot.balances.get(account.id) ?? { currency: account.currency, minorUnits: 0 };
          return (
            <ListRow key={account.id} icon={look.icon} tint={look.color} title={account.name} subtitle={account.currency}
              href={{ pathname: '/account', params: { id: account.id } }}
              right={<Amount value={balance} tone={balance.minorUnits < 0 ? 'negative' : undefined} />} />
          );
        })}
      </View>
    </Card>
  );
}

function UpcomingCard({ snapshot }: { snapshot: LedgerSnapshot }) {
  const { t, language } = useLanguage();
  const from = today();
  const accounts = new Map(snapshot.accounts.filter(account => !account.archived).map(account => [account.id, account]));
  const upcoming = calendarOccurrences(
    snapshot.recurrences.filter(rule => rule.kind === 'expense' && accounts.has(rule.account_id)),
    snapshot.occurrenceExceptions, from, dayOffset(from, 29),
  ).filter(item => item.status === 'pending').slice(0, 4);
  return (
    <Card>
      <CardHeader icon="calendar" title={t('Prossimi pagamenti')} action={t('Abbonamenti')} href="/subscriptions" />
      {upcoming.length === 0 ? (
        <Inset>
          <Text style={type.caption}>{t('Nessun pagamento nei prossimi 30 giorni')}</Text>
        </Inset>
      ) : (
        <View style={styles.list}>
          {upcoming.map(item => {
            const account = accounts.get(item.rule.account_id)!;
            const look = categoryAppearance(item.rule.name);
            return (
              <ListRow key={item.id} icon={item.rule.subscription_months ? 'subscription' : look.icon}
                tint={look.color} title={item.rule.name}
                subtitle={`${dayLabel(item.date, language)} · ${account.name}`}
                href={{ pathname: '/forecast', params: { account: account.id, from: item.date, occurrence: item.id } }}
                right={<Amount value={{ currency: account.currency, minorUnits: item.amountMinor }} />}
                rightSub={item.rule.estimated ? t('Stimata') : undefined} />
            );
          })}
        </View>
      )}
      <Button label={t('Calendario')} icon="calendar" variant="secondary" compact href="/forecast" />
    </Card>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 16 },
  list: { gap: 6 },
  emptyActions: { gap: 8, alignSelf: 'stretch', marginTop: 8 },
  balanceInset: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 18 },
  footer: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 4 },
  delta: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  tiles: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  tile: { flex: 1, minWidth: 140, backgroundColor: color.surfaceRaised, borderRadius: 16, padding: 12, gap: 10 },
  tileTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  legend: { flexDirection: 'row', gap: 16, marginTop: 10 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  categoryLine: { flexDirection: 'row', alignItems: 'center', gap: 10 },
});
