import { Link } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import { calendarOccurrences, dayOffset } from '@/domain/ledger/forecast';
import { cashFlow, totalsByCurrency } from '@/domain/ledger/planning';
import { CashFlowChart } from '@/features/local-ledger/cash-flow-chart';
import { dashboard, DashboardLink, DashboardSection } from '@/features/local-ledger/dashboard-controls';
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
      <ScrollView contentContainerStyle={dashboard.content}>
        <View style={styles.header}>
          <Text accessibilityRole="header" style={dashboard.title}>{t('Oggi')}</Text>
          <Text style={styles.brand}>Quadra</Text>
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
  const from = parseAccountingDate(today());
  const month = from.slice(0, 7);
  const monthLabel = new Intl.DateTimeFormat(language === 'it' ? 'it-IT' : 'en-GB', {
    month: 'long', year: 'numeric', timeZone: 'UTC',
  }).format(new Date(`${month}-01T00:00:00Z`));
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
      <View style={styles.balance}>
        <View style={styles.header}>
          <Text accessibilityRole="header" style={styles.balanceLabel}>{t('Saldo dei conti attivi')}</Text>
          {activeAccounts.length > 0 && (
            <Link href="/accounts" style={styles.balanceLink}>{t('Vedi conti')}</Link>
          )}
        </View>
        {balancesByCurrency === null ? (
          <Text style={styles.balanceLabel}>{t('Totale fuori limite')}</Text>
        ) : balancesByCurrency.length === 0 ? (
          <Text style={styles.balanceAmount}>{t('Nessun conto attivo')}</Text>
        ) : balancesByCurrency.map(total => (
          <Text key={total.currency} style={styles.balanceAmount}>{formatDelta(total).replace(/^\+/, '')}</Text>
        ))}
        <View style={styles.quickActions}>
          <DashboardLink href={newMovement} style={dashboard.primary} label={t('＋ Nuovo movimento')}>
            <Text style={dashboard.primaryText}>{t('＋ Nuovo movimento')}</Text>
          </DashboardLink>
          <DashboardLink href="/subscriptions" style={styles.quickLink} label={t('Abbonamenti')}>
            <Text style={dashboard.body}>{t('Abbonamenti')}</Text>
          </DashboardLink>
        </View>
      </View>

      {activeAccounts.length === 0 && entries.length === 0 && (
        <View style={dashboard.panel}>
          <Text style={dashboard.muted}>{t('Crea un conto oppure registralo insieme al tuo primo movimento.')}</Text>
          <Link href={{ pathname: '/accounts', params: { create: '1' } }} style={dashboard.sectionLink}>{t('Crea conto')}</Link>
        </View>
      )}

      <DashboardSection title={t('Questo mese')} action={t('Analisi e budget')} href="/plan">
        <Text style={styles.month}>{monthLabel}</Text>
        <View style={styles.flow}>
          {(['income', 'expense'] as const).map(kind => {
            const rows = monthlyFlow?.filter(row => row.kind === kind);
            const isIncome = kind === 'income';
            const label = t(isIncome ? 'Entrate' : 'Uscite');
            return (
              <View key={kind} style={[dashboard.panel, styles.metric]}>
                <Text accessibilityRole="header" style={dashboard.body}>
                  <Text style={isIncome ? styles.income : styles.expense}>{isIncome ? '↗  ' : '↘  '}</Text>
                  {label}
                </Text>
                {monthlyFlow === null ? <Text style={dashboard.muted}>{t('Totale fuori limite')}</Text> : rows?.length ? rows.map(row => (
                  <Link key={row.currency} href={{ pathname: '/movements', params: { kind, period: month, currency: row.currency } }}
                    accessibilityLabel={`${label} · ${formatDelta(row.amount).replace(/^\+/, '')}`} style={styles.metricAmount}>
                    {formatDelta(row.amount).replace(/^\+/, '')}
                  </Link>
                )) : <Text style={dashboard.muted}>{t(isIncome ? 'Nessuna entrata' : 'Nessuna uscita')}</Text>}
              </View>
            );
          })}
        </View>
        <CashFlowChart entries={entries} month={month} />
      </DashboardSection>

      <DashboardSection title={t('Prossimi pagamenti')} action={t('Calendario')} href="/forecast">
        <View style={styles.list}>
          {upcoming.length === 0 && (
            <Text style={dashboard.muted}>{t('Nessun pagamento programmato nei prossimi 30 giorni.')}</Text>
          )}
          {upcoming.map((item, index) => {
            const account = activeById.get(item.rule.account_id);
            if (!account) return null;
            const date = dateFormat.format(new Date(`${item.date}T00:00:00Z`));
            const amount = formatDelta({ currency: account.currency, minorUnits: -item.amountMinor });
            return (
              <DashboardLink key={item.id} href={{ pathname: '/forecast', params: { account: account.id, from: item.date } }}
                label={`${item.rule.name} · ${date} · ${account.name} · ${amount}`}
                style={[dashboard.row, index > 0 && dashboard.divider]}>
                <View aria-hidden style={dashboard.glyph}><Text style={dashboard.glyphText}>{item.rule.subscription_months ? '↻' : '↘'}</Text></View>
                <View style={dashboard.rowCopy}>
                  <Text style={dashboard.body}>{item.rule.name}</Text>
                  <Text style={dashboard.muted}>{date} · {account.name}</Text>
                </View>
                <Text style={dashboard.amount}>{amount}</Text>
              </DashboardLink>
            );
          })}
        </View>
      </DashboardSection>

      <DashboardSection title={t('Ultimi movimenti')} action={t('Vedi tutti')} href="/movements">
        <View style={styles.list}>
          {recent.length === 0 && <Text style={dashboard.muted}>{t('Nessun movimento registrato.')}</Text>}
          {recent.map(({ movement }, index) => {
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
                  ? { pathname: '/archive', params: { account: movement.accountId } }
                  : { pathname: '/movement', params: { id: movement.id, origin: 'home' } }}
                label={`${title} · ${account} · ${date} · ${amount}`}
                style={[dashboard.row, index > 0 && dashboard.divider]}>
                <View aria-hidden style={dashboard.glyph}>
                  <Text style={dashboard.glyphText}>{movementGlyphs[type]}</Text>
                </View>
                <View style={dashboard.rowCopy}>
                  <Text numberOfLines={2} style={dashboard.body}>{title}</Text>
                  <Text style={dashboard.muted}>{date} · {account}</Text>
                </View>
                <Text style={[dashboard.amount, type === 'income' && styles.income]}>{amount}</Text>
              </DashboardLink>
            );
          })}
        </View>
      </DashboardSection>

      {activeAccounts.length > 0 && (
        <DashboardSection title={t('Conti attivi')}>
          <View style={styles.list}>
            {activeAccounts.map((account, index) => {
              const amount = balances.get(account.id);
              return (
                <DashboardLink key={account.id} href={{ pathname: '/archive', params: { account: account.id, origin: 'home' } }}
                  style={[dashboard.row, index > 0 && dashboard.divider]}>
                  <View style={dashboard.rowCopy}>
                    <Text style={dashboard.body}>{account.name}</Text>
                  </View>
                  <Text style={dashboard.amount}>{amount ? formatDelta(amount).replace(/^\+/, '') : t('Non disponibile')}</Text>
                </DashboardLink>
              );
            })}
          </View>
        </DashboardSection>
      )}
    </>
  );
}

const movementLabels = { expense: 'Spesa', income: 'Entrata', transfer: 'Trasferimento', opening: 'Saldo iniziale', adjustment: 'Rettifica' };
const movementGlyphs = { expense: '↘', income: '↗', transfer: '⇄', opening: '＋', adjustment: '±' };

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
  brand: { color: palette.accent, fontSize: 16, fontWeight: '700', letterSpacing: -0.5 },
  balance: { ...dashboard.panel, padding: 18, borderRadius: 24, backgroundColor: '#1e2423', borderColor: '#3a4840' },
  balanceLabel: { color: palette.secondary, fontSize: 14, fontWeight: '600' },
  balanceLink: { ...dashboard.sectionLink, color: palette.accent },
  balanceAmount: { color: palette.text, fontSize: 38, fontWeight: '700', letterSpacing: -1.5, fontVariant: ['tabular-nums'] },
  quickActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  quickLink: { borderWidth: 1, borderColor: '#45514b', borderRadius: 15, paddingHorizontal: 12, minHeight: 48, justifyContent: 'center' },
  month: { ...dashboard.muted, textTransform: 'capitalize' },
  flow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  metric: { flexBasis: 130, flexGrow: 1 },
  metricAmount: { ...dashboard.amount, minHeight: 44, paddingVertical: 11 },
  income: { color: palette.positive },
  expense: { color: palette.warning },
  list: { ...dashboard.panel, paddingVertical: 8, gap: 0 },
});
