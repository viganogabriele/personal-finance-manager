import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { interestReceived, investmentValueSeries, isInvestmentAccount, paidOn, type InvestmentSummary } from '@/domain/ledger/investments';
import type { LedgerAccount } from '@/domain/ledger/ledger';
import { referenceTotal } from '@/domain/ledger/planning';
import { parseInterestCategories } from '@/domain/ledger/preferences';
import type { Money } from '@/domain/ledger/money';
import { accountAppearance } from '@/features/insights/rows';
import { accountBalanceHistory } from '@/features/local-ledger/account-balance-history';
import { today } from '@/features/local-ledger/presentation';
import { useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { useValuationCurrency } from '@/features/local-ledger/use-valuation-currency';
import { useLanguage } from '@/i18n/use-language';
import { Donut } from '@/ui/charts';
import { Amount, ArchiveStatus, Button, Card, CardHeader, EmptyState, IconButton, ListRow, PageHeader, Screen, Skeleton, useLayout } from '@/ui/components';
import { axisAmount, dateWithYear, dayLabel, formatAmount, shiftDay, shortDate } from '@/ui/format';
import { LineChart } from '@/ui/line-chart';
import { Icon } from '@/ui/icon';
import { color, font, radius, space, type, withAlpha } from '@/ui/theme';

import { AssetsSwitch } from './assets-switch';
import { GradientKpi, kpiText } from './gradient-kpi';
import { percentLabel, remainingLabel } from './investment-format';
import { allocationLabel, allocationPercent, portfolioHistoryDays } from './portfolio';
import { netWorth } from './totals';

const DAYS = 180;

function GainPill({ gain, basisPoints }: { gain: Money; basisPoints: number | null }) {
  const { t, language } = useLanguage();
  const tone = gain.minorUnits > 0 ? color.positive : color.textSecondary;
  return (
    <View style={[styles.pill, { backgroundColor: withAlpha(tone, 0.14) }]}>
      <Icon name={gain.minorUnits >= 0 ? 'arrowUp' : 'arrowDown'} size={12} tint={tone} />
      <Text style={[styles.pillText, { color: tone }]}>
        {formatAmount(gain, language, true)}{basisPoints === null ? '' : `  ${percentLabel(basisPoints, language)}`} {t('lordo')}
      </Text>
    </View>
  );
}

/** Investimenti: value today, what was paid in and the gross gain, the accounts, the maturities (I4). */
export function InvestmentsScreen() {
  const { t, language } = useLanguage();
  const { desktop } = useLayout();
  const { state, retry } = useLocalSnapshot();
  const [currency] = useValuationCurrency();
  const snapshot = state.status === 'ready' ? state.snapshot : undefined;
  const end = today();

  const accounts = useMemo(() => (snapshot?.accounts ?? []).filter(account => !account.archived && isInvestmentAccount(account)), [snapshot]);
  const totals = useMemo(() => snapshot && netWorth(snapshot, currency, end), [snapshot, currency, end]);
  const portfolioAccounts = useMemo(() => accounts.filter(account => account.includeInTotal !== 0), [accounts]);
  const hasForeignPortfolioAccounts = portfolioAccounts.some(account => account.currency !== currency);
  // Only accounts included in the portfolio and kept in the reference currency have a comparable daily history.
  const series = useMemo(() => {
    if (!snapshot) return [];
    const own = portfolioAccounts.filter(account => account.currency === currency);
    if (!own.length) return [];
    const movements = snapshot.entries.map(entry => entry.movement);
    const ids = new Set(own.map(account => account.id));
    const days = Math.min(DAYS, portfolioHistoryDays(ids, movements, snapshot.valuations, end));
    if (days < 2) return [];
    const refs = new Map(snapshot.accounts.map(account => [account.id, account]));
    const balances = accountBalanceHistory(snapshot, snapshot.entries, [...ids], end, days);
    const lines = own.map(account => investmentValueSeries(snapshot.valuations.filter(item => item.account_id === account.id),
      balances.get(account.id) ?? [], date => paidOn(account.id, movements, refs, date)));
    return Array.from({ length: days }, (_, index) => lines.reduce((sum, line) => sum + (line[index]?.value ?? 0), 0));
  }, [snapshot, portfolioAccounts, currency, end]);

  const securities = <Button label={t('Titoli e dividendi')} icon="chartUp" variant="secondary" compact href="/securities" />;
  const header = (
    <View style={{ gap: space.sm }}>
      <PageHeader title={t('Investimenti')} actions={desktop ? securities : undefined} />
      {!desktop && securities}
    </View>
  );
  if (!snapshot || !totals) {
    return (
      <Screen>
        {header}
        <AssetsSwitch value="investments" />
        {state.status === 'loading' ? (
          <View style={{ gap: space.lg }}><Skeleton height={140} round={radius.card} /><Skeleton height={240} round={radius.card} /></View>
        ) : <ArchiveStatus status="error" onRetry={retry} />}
      </Screen>
    );
  }
  if (!accounts.length) {
    return (
      <Screen>
        {header}
        <AssetsSwitch value="investments" />
        <Card>
          <EmptyState icon="chartUp" title={t('Nessun investimento')}
            body={t('Aggiungi un conto di tipo Investimenti: conto titoli, buono postale, deposito vincolato. Segni quanto hai versato e, quando vuoi, il valore di oggi.')}
            action={<Button label={t('Aggiungi un investimento')} icon="plus" href={{ pathname: '/accounts', params: { create: '1', kind: 'investment' } }} />} />
        </Card>
      </Screen>
    );
  }

  const { investments, liquidity } = totals;
  const summaryOf = (account: LedgerAccount): InvestmentSummary | undefined => investments.summaries.get(account.id);
  const money = (minorUnits: number): Money => ({ currency, minorUnits });
  const hero = (
    <View style={{ gap: 6 }}>
      <Text style={type.label}>{t('Valore oggi')}</Text>
      <Amount value={investments.value} size={46} />
      {investments.missing.length > 0 && (
        <Text style={type.caption}>{t('Senza cambio, fuori dal totale: {0}', investments.missing.map(item => formatAmount(item, language)).join(', '))}</Text>
      )}
      <View style={styles.heroNotes}>
        <Text style={type.caption}>{t('Versato')} <Text style={styles.strong}>{formatAmount(investments.paid, language)}</Text></Text>
        <GainPill gain={investments.gain} basisPoints={investments.basisPoints} />
      </View>
      {series.length > 1 && (
        <View style={{ marginTop: space.md }}>
          <LineChart values={series} dates={series.map((_, index) => shiftDay(end, index - series.length + 1))} tint={color.accent} height={desktop ? 200 : 130}
            compact={!desktop} formatValue={value => formatAmount(money(Math.round(value)), language)}
            formatAxis={value => axisAmount(value, currency, language)}
            formatDate={(date, long) => long ? dayLabel(date, language) : shortDate(date, language)}
            accessibilityLabel={t('Grafico del valore degli investimenti')} />
          {hasForeignPortfolioAccounts && <Text style={type.caption}>{t('Storico dei conti in {0}', currency)}</Text>}
        </View>
      )}
    </View>
  );

  const list = (
    <Card>
      <CardHeader icon="chartUp" title={t('Conti di investimento')} right={<IconButton icon="plus" label={t('Aggiungi un investimento')} href={{ pathname: '/accounts', params: { create: '1', kind: 'investment' } }} />} />
      <View style={styles.rows}>
        {accounts.map(account => {
          const summary = summaryOf(account);
          const look = accountAppearance(account);
          const paid: Money = { currency: account.currency, minorUnits: summary?.paid ?? 0 };
          const value: Money = { currency: account.currency, minorUnits: summary?.value ?? 0 };
          const gain: Money = { currency: account.currency, minorUnits: summary?.gain ?? 0 };
          return (
            <ListRow key={account.id} flat icon={look.icon} tint={look.color} title={account.name}
              subtitle={`${t('Versato')} ${formatAmount(paid, language)}`}
              href={{ pathname: '/account', params: { id: account.id } }}
              right={(
                <View style={{ alignItems: 'flex-end' }}>
                  <Amount value={value} />
                  {summary?.valuedOn
                    ? <Text style={[type.caption, { color: gain.minorUnits > 0 ? color.positive : color.textSecondary }]}>
                      {formatAmount(gain, language, true)}{percentLabel(summary.gainBasisPoints, language) ? `  ${percentLabel(summary.gainBasisPoints, language)}` : ''}
                    </Text>
                    : <Text style={[type.caption, { color: color.accent }]}>{t('Aggiungi valore')}</Text>}
                </View>
              )} />
          );
        })}
      </View>
    </Card>
  );

  const interestIds = parseInterestCategories(snapshot.preferences.interest_categories);
  const interestTotals = [...interestReceived(snapshot.entries.map(entry => entry.movement), interestIds, end)]
    .map(([code, minorUnits]) => ({ currency: code, minorUnits }));
  const interest = referenceTotal(interestTotals, snapshot.quotes, currency);
  const interestCard = (
    <Card>
      <CardHeader icon="chartUp" title={t('Interessi ricevuti quest’anno')} />
      {interestIds.size === 0 ? (
        <>
          <Text style={type.body}>{t('Scegli quali entrate sono interessi o rendimenti: le somme che registri come entrata restano entrate, qui le vedi anche insieme.')}</Text>
          <Button label={t('Scegli le categorie')} variant="secondary" compact href={{ pathname: '/categories', params: { kind: 'income' } }} />
        </>
      ) : (
        <>
          {(interest ? [interest] : interestTotals).map(value => (
            <Amount key={value.currency} value={value} size={30} tone="positive" />
          ))}
          {!interest && <Text style={type.caption}>{t('Cambio mancante per almeno una valuta. Gli interessi restano nelle valute originali.')}</Text>}
          <Text style={type.caption}>{interestIds.size === 1 ? t('da 1 categoria di entrata') : t('da {0} categorie di entrata', String(interestIds.size))}</Text>
        </>
      )}
    </Card>
  );

  const maturing = accounts.map(account => ({ account, summary: summaryOf(account) }))
    .filter(item => item.summary?.maturity?.date)
    .sort((a, b) => (a.summary!.maturity!.date!).localeCompare(b.summary!.maturity!.date!));
  const deadlines = maturing.length > 0 && (
    <Card>
      <CardHeader icon="calendar" title={t('Scadenze')} />
      <View style={styles.rows}>
        {maturing.map(({ account, summary }) => {
          const maturity = summary!.maturity!;
          const look = accountAppearance(account);
          const dateText = dateWithYear(maturity.date!, language, end.slice(0, 4));
          const maturityText = !maturity.remaining ? dateText
            : maturity.remaining.past ? `${dateText}, ${t('scaduto')}`
            : t('{0}, tra {1}', dateText, remainingLabel(maturity.remaining, t));
          return (
            <ListRow key={account.id} flat icon={look.icon} tint={look.color} title={account.name}
              subtitle={maturityText}
              href={{ pathname: '/account', params: { id: account.id } }}
              right={maturity.amount === null ? undefined : <Amount value={{ currency: account.currency, minorUnits: maturity.amount }} />}
              rightSub={maturity.amount === null ? undefined : t('a scadenza')} />
          );
        })}
      </View>
    </Card>
  );

  const share = allocationPercent(liquidity.minorUnits, investments.value.minorUnits);
  const where = (
    <Card>
      <CardHeader icon="chart" title={t('Liquidità e investimenti')} />
      <View style={styles.whereTop}>
        <Donut size={112} thickness={14} label={t('Liquidità e investimenti')}
          slices={[{ key: 'liquidity', value: Math.max(0, liquidity.minorUnits), color: color.blue }, { key: 'investments', value: Math.max(0, investments.value.minorUnits), color: color.accent }]}>
          <Text style={styles.share}>{allocationLabel(share)}</Text>
          <Text style={type.caption}>{t('investito')}</Text>
        </Donut>
        <View style={{ flex: 1, minWidth: 0, gap: space.md }}>
          {[{ title: t('Liquidità'), value: liquidity, tint: color.blue }, { title: t('Investimenti'), value: investments.value, tint: color.accent }].map(part => (
            <View key={part.title} style={{ gap: 2 }}>
              <View style={styles.legendLabel}><View style={[styles.legendDot, { backgroundColor: part.tint }]} /><Text style={type.caption}>{part.title}</Text></View>
              <Amount value={part.value} size={16} />
            </View>
          ))}
        </View>
      </View>
    </Card>
  );

  const note = (
    <Card>
      <CardHeader icon="note" title={t('Valori lordi')} />
      <Text style={type.body}>{t('Il valore è quello che scrivi tu, prima delle tasse e delle commissioni. Il guadagno è la differenza con quanto hai versato e non è realizzato finché non incassi.')}</Text>
    </Card>
  );

  const kpi = (
    <GradientKpi kind="invest" icon="chartUp" label={t('Guadagno lordo')} compact
      value={<Amount value={money(investments.gain.minorUnits)} size={30} signed dim={false} style={kpiText.value} />}
      delta={t('{0} versati', formatAmount(investments.paid, language))}
      footer={investments.basisPoints === null ? undefined : t('{0} sul versato, prima di tasse e commissioni', percentLabel(investments.basisPoints, language))} />
  );

  if (!desktop) {
    return (
      <Screen>
        {header}
        <AssetsSwitch value="investments" />
        <Card>{hero}</Card>
        {list}
        {interestCard}
        {deadlines}
        {where}
        {note}
      </Screen>
    );
  }
  return (
    <Screen>
      {header}
      <AssetsSwitch value="investments" />
      <View style={styles.columns}>
        <View style={{ flex: 1, minWidth: 0, gap: space.lg }}>
          <Card style={{ padding: space.xxl }}>{hero}</Card>
          {list}
          {deadlines}
        </View>
        <View style={styles.side}><View style={{ flexDirection: 'row' }}>{kpi}</View>{where}{interestCard}{note}</View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  heroNotes: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
  strong: { fontFamily: font.medium, color: color.text },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 24, paddingHorizontal: 9, borderRadius: radius.pill },
  pillText: { fontFamily: font.semibold, fontSize: 12 },
  rows: { marginHorizontal: -10 },
  whereTop: { flexDirection: 'row', alignItems: 'center', gap: space.xl },
  share: { fontFamily: font.semibold, fontSize: 20, color: color.text, fontVariant: ['tabular-nums'] },
  columns: { flexDirection: 'row', gap: space.lg, alignItems: 'flex-start' },
  side: { width: 372, gap: space.lg },
  legendLabel: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
});
