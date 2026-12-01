import { Link } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import { calendarOccurrences, dayOffset } from '@/domain/ledger/forecast';
import { getMovementPostings } from '@/domain/ledger/ledger';
import type { Money } from '@/domain/ledger/money';
import { cashFlow, totalsByCurrency } from '@/domain/ledger/planning';
import { CashFlowChart } from '@/features/local-ledger/cash-flow-chart';
import { dashboard, DashboardLink } from '@/features/local-ledger/dashboard-controls';
import { LedgerAction } from '@/features/local-ledger/ledger-controls';
import { palette, today } from '@/features/local-ledger/presentation';
import { useLedgerPresentation } from '@/features/local-ledger/use-ledger-presentation';
import { type LedgerSnapshot, useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';

const newMovement = { pathname: '/movement', params: { origin: 'home' } } as const;

export default function HomeScreen() {
  const { t } = useLedgerPresentation();
  const { state, retry } = useLocalSnapshot();

  return (
    <SafeAreaView style={dashboard.screen} edges={['top', 'left', 'right']}>
      <StatusBar style="light" />
      <ScrollView contentContainerStyle={[dashboard.content, styles.content]}>
        <View style={styles.topbar}>
          <View aria-hidden pointerEvents="none" style={styles.headerGlow} />
          <View style={styles.wordmark}>
            <View aria-hidden style={styles.brandMark}><Text style={styles.brandInitial}>Q</Text></View>
            <Text style={styles.brand}>Quadra</Text>
          </View>
          {state.status === 'ready' && (
            <DashboardLink href={newMovement} style={styles.addButton} label={t('＋ Nuovo movimento')}>
              <Text style={styles.addLabel}>{t('＋ Nuovo movimento')}</Text>
            </DashboardLink>
          )}
        </View>

        {state.status === 'ready' ? <Overview snapshot={state.snapshot} /> : (
          <View style={dashboard.panel}>
            <Text accessibilityRole={state.status === 'error' ? 'alert' : undefined} style={dashboard.muted}>
              {t(state.status === 'loading' ? 'Apertura archivio…' : 'Impossibile aprire l’archivio locale.')}
            </Text>
            {state.status === 'error' && <LedgerAction label={t('Riprova')} onPress={retry} />}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Overview({ snapshot }: { snapshot: LedgerSnapshot }) {
  const { language, t, formatDelta, dateFormat } = useLedgerPresentation();
  const [previousMonth, setPreviousMonth] = useState(false);
  const from = parseAccountingDate(today());
  const monthStart = new Date(`${from.slice(0, 7)}-01T00:00:00Z`);
  if (previousMonth) monthStart.setUTCMonth(monthStart.getUTCMonth() - 1);
  const month = monthStart.toISOString().slice(0, 7);
  const locale = language === 'it' ? 'it-IT' : 'en-GB';
  const dateLabel = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', weekday: 'long', timeZone: 'UTC' })
    .format(new Date(`${from}T00:00:00Z`));
  const monthLabel = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(monthStart);
  const { accounts, balances, entries, categories } = snapshot;
  const activeAccounts = useMemo(() => accounts.filter(account => !account.archived), [accounts]);
  const activeById = useMemo(() => new Map(activeAccounts.map(account => [account.id, account])), [activeAccounts]);
  const upcoming = useMemo(() => calendarOccurrences(
    snapshot.recurrences.filter(rule => rule.kind === 'expense' && activeById.has(rule.account_id)),
    snapshot.occurrenceExceptions, from, dayOffset(from, 29),
  ).filter(item => item.status === 'pending').slice(0, 4), [activeById, snapshot.recurrences, snapshot.occurrenceExceptions, from]);
  const accountNames = useMemo(() => new Map(accounts.map(account => [account.id, account.name])), [accounts]);
  const categoryNames = useMemo(() => new Map(categories.map(category => [category.id, category.name])), [categories]);
  const recent = useMemo(() => [...entries].sort((a, b) => b.movement.date.localeCompare(a.movement.date)).slice(0, 5), [entries]);
  const balancesByCurrency = useMemo(() => {
    try {
      return totalsByCurrency(accounts, balances).sort((a, b) => a.currency.localeCompare(b.currency));
    } catch {
      return null;
    }
  }, [accounts, balances]);
  const monthlyFlow = useMemo(() => {
    try {
      return cashFlow(entries.map(({ movement }) => movement), month).filter(row => row.categoryId === null);
    } catch {
      return null;
    }
  }, [entries, month]);

  return (
    <>
      <View style={styles.header}>
        <Text accessibilityRole="header" style={styles.title}>{t('Oggi')}</Text>
        <Text style={styles.today}>{dateLabel}</Text>
      </View>

      <View style={styles.module}>
        <View style={styles.moduleHeader}>
          <View style={styles.moduleTitle}>
            <View aria-hidden style={styles.moduleMark}><Text style={styles.markText}>▰</Text></View>
            <Text accessibilityRole="header" style={styles.heading}>{t('Saldo dei conti attivi')}</Text>
          </View>
          {activeAccounts.length > 0 && <Link href="/accounts" style={styles.moduleLink}>{t('Vedi conti')}</Link>}
        </View>
        {balancesByCurrency === null ? (
          <View style={styles.balance}><Text style={dashboard.muted}>{t('Totale fuori limite')}</Text></View>
        ) : balancesByCurrency.length === 0 ? (
          <View style={styles.balance}>
            <Text style={styles.emptyBalance}>{t('Nessun conto attivo')}</Text>
            <Link href={{ pathname: '/accounts', params: { create: '1' } }} style={dashboard.sectionLink}>{t('Crea conto')}</Link>
          </View>
        ) : (
          <BalanceCard totals={balancesByCurrency} snapshot={snapshot} from={from} />
        )}
      </View>

      <View style={styles.module}>
        <View style={styles.moduleHeader}>
          <View style={styles.moduleTitle}>
            <View aria-hidden style={styles.moduleMark}><Text style={styles.markText}>▥</Text></View>
            <Text accessibilityRole="header" style={styles.heading}>{t('Flusso di cassa')}</Text>
          </View>
          <Link href={{ pathname: '/plan', params: { month } }} style={styles.moduleLink}>{t('Analisi e budget')}</Link>
        </View>
        <View style={styles.periodRow}>
          <Text style={styles.month}>{monthLabel}</Text>
          <View style={styles.periodControl}>
            <LedgerAction label={t('Mese scorso')} selected={previousMonth} onPress={() => setPreviousMonth(true)} />
            <LedgerAction label={t('Questo mese')} selected={!previousMonth} onPress={() => setPreviousMonth(false)} />
          </View>
        </View>
        <CashFlowChart entries={entries} month={month} />
        <View style={styles.flow}>
          {(['income', 'expense'] as const).map(kind => {
            const rows = monthlyFlow?.filter(row => row.kind === kind);
            const isIncome = kind === 'income';
            const label = t(isIncome ? 'Entrate' : 'Uscite');
            return (
              <View key={kind} style={styles.metric}>
                <Text style={styles.metricLabel}>{isIncome ? '↗  ' : '↘  '}{label}</Text>
                {monthlyFlow === null ? <Text style={dashboard.muted}>{t('Totale fuori limite')}</Text> : rows?.length ? rows.map(row => (
                  <Link key={row.currency} href={{ pathname: '/movements', params: { kind, period: month, currency: row.currency } }}
                    accessibilityLabel={`${label} · ${formatDelta(row.amount).replace(/^\+/, '')}`} style={styles.metricAmount}>
                    {formatDelta(row.amount).replace(/^\+/, '')}
                  </Link>
                )) : <Text style={styles.metricEmpty}>{t(isIncome ? 'Nessuna entrata' : 'Nessuna uscita')}</Text>}
              </View>
            );
          })}
        </View>
      </View>

      <View style={styles.module}>
        <View style={styles.moduleHeader}>
          <View style={styles.moduleTitle}>
            <View aria-hidden style={styles.moduleMark}><Text style={styles.markText}>↻</Text></View>
            <Text accessibilityRole="header" style={styles.heading}>{t('Prossimi pagamenti')}</Text>
          </View>
          <Link href="/subscriptions" style={styles.moduleLink}>{t('Abbonamenti')}</Link>
        </View>
        <View style={styles.list}>
          {upcoming.length === 0 && (
            <Text style={styles.listEmpty}>{t('Nessun pagamento programmato nei prossimi 30 giorni.')}</Text>
          )}
          {upcoming.map(item => {
            const account = activeById.get(item.rule.account_id);
            if (!account) return null;
            const date = dateFormat.format(new Date(`${item.date}T00:00:00Z`));
            const amount = formatDelta({ currency: account.currency, minorUnits: -item.amountMinor });
            return (
              <DashboardLink key={item.id} href={{ pathname: '/forecast', params: { account: account.id, from: item.date } }}
                label={`${item.rule.name} · ${date} · ${account.name} · ${amount}`} style={styles.listRow}>
                <View aria-hidden style={styles.rowIcon}>
                  <Text style={styles.rowIconText}>{[...item.rule.name.trim()][0]?.toLocaleUpperCase(locale)}</Text>
                </View>
                <View style={dashboard.rowCopy}>
                  <Text style={dashboard.body}>{item.rule.name}</Text>
                  <Text style={styles.rowMeta}>{date} · {account.name}</Text>
                </View>
                <Text style={dashboard.amount}>{amount}</Text>
              </DashboardLink>
            );
          })}
        </View>
        <Link href="/forecast" style={styles.bottomLink}>{t('Calendario e previsione')} ↗</Link>
      </View>

      <View style={styles.module}>
        <View style={styles.moduleHeader}>
          <View style={styles.moduleTitle}>
            <View aria-hidden style={styles.moduleMark}><Text style={styles.markText}>⇄</Text></View>
            <Text accessibilityRole="header" style={styles.heading}>{t('Ultimi movimenti')}</Text>
          </View>
          <Link href="/movements" style={styles.moduleLink}>{t('Vedi tutti')}</Link>
        </View>
        <View style={styles.list}>
          {recent.length === 0 && <Text style={styles.listEmpty}>{t('Nessun movimento registrato.')}</Text>}
          {recent.map(({ movement }) => {
            const type = movement.type;
            const isTransfer = type === 'transfer';
            const isBalanceEntry = type === 'opening' || type === 'adjustment';
            const label = t(movementLabels[type]);
            const category = 'categoryId' in movement && movement.categoryId ? categoryNames.get(movement.categoryId) : undefined;
            const account = isTransfer
              ? `${accountNames.get(movement.fromAccountId)} → ${accountNames.get(movement.toAccountId)}`
              : accountNames.get(movement.accountId);
            const amount = isTransfer
              ? `${formatDelta({ ...movement.fromAmount, minorUnits: -movement.fromAmount.minorUnits })} → ${formatDelta(movement.toAmount)}`
              : formatDelta({ ...movement.amount, minorUnits: type === 'expense' ? -movement.amount.minorUnits : movement.amount.minorUnits });
            const title = movement.note?.trim() || category || label;
            const date = dateFormat.format(new Date(`${movement.date}T00:00:00Z`));
            return (
              <DashboardLink key={movement.id}
                href={isBalanceEntry
                  ? { pathname: '/archive', params: { account: movement.accountId, origin: 'home' } }
                  : { pathname: '/movement', params: { id: movement.id, origin: 'home' } }}
                label={`${title} · ${account} · ${date} · ${amount}`} style={styles.listRow}>
                <View aria-hidden style={styles.rowIcon}><Text style={styles.rowIconText}>{movementGlyphs[type]}</Text></View>
                <View style={dashboard.rowCopy}>
                  <Text numberOfLines={2} style={dashboard.body}>{title}</Text>
                  <Text style={styles.rowMeta}>{date} · {account}</Text>
                </View>
                <Text style={dashboard.amount}>{amount}</Text>
              </DashboardLink>
            );
          })}
        </View>
      </View>

      {activeAccounts.length > 0 && (
        <View style={styles.module}>
          <View style={styles.moduleHeader}>
            <Text accessibilityRole="header" style={styles.heading}>{t('Conti attivi')}</Text>
          </View>
          <View style={styles.list}>
            {activeAccounts.map(account => {
              const amount = balances.get(account.id);
              return (
                <DashboardLink key={account.id} href={{ pathname: '/archive', params: { account: account.id, origin: 'home' } }}
                  style={styles.listRow}>
                  <View style={dashboard.rowCopy}><Text style={dashboard.body}>{account.name}</Text></View>
                  <Text style={dashboard.amount}>{amount ? formatDelta(amount).replace(/^\+/, '') : t('Non disponibile')}</Text>
                </DashboardLink>
              );
            })}
          </View>
        </View>
      )}
    </>
  );
}

function BalanceCard({ totals, snapshot, from }: {
  totals: Money[];
  snapshot: LedgerSnapshot;
  from: ReturnType<typeof parseAccountingDate>;
}) {
  const { t, formatDelta } = useLedgerPresentation();
  const { currency, minorUnits } = totals[0];
  const { daily, change } = useMemo(() => {
    const accounts = new Map(snapshot.accounts.map(account => [account.id, account]));
    const oldest = dayOffset(from, -6);
    const changes = new Map<string, bigint>();
    let closing = BigInt(minorUnits);
    for (const { movement } of snapshot.entries) {
      if (movement.date < oldest) continue;
      for (const posting of getMovementPostings(movement, accounts)) {
        if (posting.amount.currency !== currency || accounts.get(posting.accountId)?.archived) continue;
        const units = BigInt(posting.amount.minorUnits);
        if (movement.date > from) closing -= units;
        else changes.set(movement.date, (changes.get(movement.date) ?? 0n) + units);
      }
    }
    const daily = [closing];
    for (let offset = 0; offset < 6; offset += 1) {
      closing -= changes.get(dayOffset(from, -offset)) ?? 0n;
      daily.unshift(closing);
    }
    return { daily, change: Number(daily[daily.length - 1] - closing + (changes.get(oldest) ?? 0n)) };
  }, [currency, minorUnits, snapshot, from]);
  const min = daily.reduce((a, b) => a < b ? a : b);
  const max = daily.reduce((a, b) => a > b ? a : b);

  return (
    <>
      <View style={styles.balance}>
        <View style={styles.balanceValues}>
          {totals.map(total => (
            <Text key={total.currency} style={styles.balanceAmount}>{formatDelta(total).replace(/^\+/, '')}</Text>
          ))}
        </View>
        <View accessible accessibilityRole="image" accessibilityLabel={t('Saldo giornaliero degli ultimi 7 giorni · {0}', currency)}
          style={styles.sparkline}>
          {daily.map((value, index) => (
            <View key={index} style={[styles.sparkBar, { height: max === min ? 4 : 5 + 21 * Number(value - min) / Number(max - min) }]} />
          ))}
        </View>
      </View>
      <View style={styles.balanceFooter}>
        <Text style={styles.rowMeta}>{t('Ultimi 7 giorni')}</Text>
        <Text style={[styles.rowMeta, change > 0 && styles.balanceGain]}>
          {Number.isSafeInteger(change) ? formatDelta({ currency, minorUnits: change }) : t('Totale fuori limite')}
        </Text>
      </View>
    </>
  );
}

const movementLabels = { expense: 'Spesa', income: 'Entrata', transfer: 'Trasferimento', opening: 'Saldo iniziale', adjustment: 'Rettifica' };
const movementGlyphs = { expense: '↘', income: '↗', transfer: '⇄', opening: '＋', adjustment: '±' };

const styles = StyleSheet.create({
  content: { paddingHorizontal: 14, paddingTop: 7, gap: 10 },
  topbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingVertical: 6, paddingHorizontal: 4, overflow: 'hidden', borderRadius: 15 },
  headerGlow: { position: 'absolute', width: '45%', height: 10, top: -12, right: 16, borderRadius: 18,
    backgroundColor: '#a7623c', boxShadow: '0px 0px 37px 20px rgba(175, 101, 57, 0.34)' },
  wordmark: { flexDirection: 'row', alignItems: 'center', columnGap: 8 },
  brandMark: { backgroundColor: '#292828', borderRadius: 8, width: 30, minHeight: 30, alignItems: 'center', justifyContent: 'center' },
  brandInitial: { color: palette.accent, fontSize: 17, fontWeight: '700' },
  brand: { color: palette.text, fontSize: 18, fontWeight: '700', letterSpacing: -0.5 },
  addButton: { backgroundColor: palette.accent, borderRadius: 12, paddingVertical: 9, paddingHorizontal: 10, minHeight: 44, justifyContent: 'center' },
  addLabel: { color: palette.accentText, fontSize: 13, fontWeight: '700' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
  title: { color: palette.text, fontSize: 21, fontWeight: '700', letterSpacing: -0.5, paddingLeft: 4 },
  today: { color: palette.secondary, fontSize: 13, textTransform: 'capitalize', paddingRight: 4 },
  balance: { borderRadius: 13, backgroundColor: '#101010', padding: 12, minHeight: 56,
    flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 },
  balanceValues: { flexGrow: 1, flexBasis: 155, flexShrink: 1 },
  balanceAmount: { color: palette.text, fontSize: 29, fontWeight: '700', letterSpacing: -0.9, fontVariant: ['tabular-nums'] },
  emptyBalance: { color: palette.text, fontSize: 19, fontWeight: '600' },
  balanceFooter: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', paddingHorizontal: 5, paddingVertical: 3 },
  balanceGain: { color: palette.positive },
  sparkline: { width: 74, height: 26, flexDirection: 'row', alignItems: 'flex-end', gap: 2 },
  sparkBar: { flex: 1, backgroundColor: '#7797c9', borderRadius: 2 },
  module: { backgroundColor: '#1a1a1a', borderRadius: 20, borderWidth: 1, borderColor: '#30302f', padding: 8, gap: 7 },
  moduleHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', columnGap: 8, paddingHorizontal: 4 },
  moduleTitle: { flexDirection: 'row', flexShrink: 1, alignItems: 'center', columnGap: 8 },
  moduleMark: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: '#282827' },
  markText: { color: palette.text, fontSize: 15 },
  heading: { color: palette.text, fontSize: 16, fontWeight: '700', flexShrink: 1 },
  moduleLink: { color: palette.secondary, fontSize: 13, fontWeight: '600', minHeight: 44, paddingVertical: 12 },
  periodRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, paddingHorizontal: 4 },
  month: { color: palette.secondary, fontSize: 13, textTransform: 'capitalize' },
  periodControl: { flexDirection: 'row', flexWrap: 'wrap', borderRadius: 12, backgroundColor: '#121212', padding: 2 },
  flow: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 },
  metric: { backgroundColor: '#222221', borderRadius: 12, flexBasis: 110, flexGrow: 1, paddingHorizontal: 10, paddingTop: 8 },
  metricLabel: { color: palette.secondary, fontSize: 12, fontWeight: '600' },
  metricAmount: { ...dashboard.amount, minHeight: 44, paddingVertical: 10 },
  metricEmpty: { color: palette.secondary, fontSize: 13, minHeight: 44, paddingVertical: 10 },
  list: { backgroundColor: '#101010', borderRadius: 14, padding: 6, gap: 5 },
  listEmpty: { color: palette.secondary, fontSize: 13, padding: 9 },
  listRow: { ...dashboard.row, minHeight: 53, backgroundColor: '#1d1d1c', borderRadius: 10, paddingHorizontal: 8 },
  rowIcon: { width: 32, minHeight: 32, backgroundColor: '#2c2b29', borderRadius: 8, justifyContent: 'center', alignItems: 'center' },
  rowIconText: { color: palette.text, fontSize: 15, fontWeight: '600' },
  rowMeta: { color: palette.secondary, fontSize: 12 },
  bottomLink: { color: palette.secondary, fontSize: 13, fontWeight: '600', paddingVertical: 11, paddingHorizontal: 5, minHeight: 44 },
});
