import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { interestReceived, investmentValueSeries, isInvestmentAccount, paidOn, type InvestmentSummary } from '@/domain/ledger/investments';
import type { LedgerAccount } from '@/domain/ledger/ledger';
import { referenceTotal } from '@/domain/ledger/planning';
import { parseInterestCategories } from '@/domain/ledger/preferences';
import type { CurrencyCode, Money } from '@/domain/ledger/money';
import { accountAppearance } from '@/features/insights/rows';
import { accountBalanceHistory } from '@/features/local-ledger/account-balance-history';
import { today } from '@/features/local-ledger/presentation';
import { useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { useValuationCurrency } from '@/features/local-ledger/use-valuation-currency';
import { useLanguage } from '@/i18n/use-language';
import { Amount, ArchiveStatus, Button, Card, CardHeader, EmptyState, ListRow, PageHeader, Screen, Skeleton, useLayout } from '@/ui/components';
import { formatAmount, formatCompact, shiftDay, shortDate } from '@/ui/format';
import { Icon } from '@/ui/icon';
import { color, font, radius, space, type, withAlpha } from '@/ui/theme';

import { AssetsSwitch } from './assets-switch';
import { BalanceArea } from './balance-chart';
import { GradientKpi, kpiText } from './gradient-kpi';
import { axisLabels } from './accounts-screen';
import { percentLabel, remainingLabel } from './investment-format';
import { netWorth } from './totals';

const DAYS = 180;

function GainPill({ gain, basisPoints }: { gain: Money; basisPoints: number | null }) {
  const { t, language } = useLanguage();
  const tone = gain.minorUnits > 0 ? color.positive : color.textSecondary;
  return (
    <View style={[styles.pill, { backgroundColor: withAlpha(tone, 0.14) }]}>
      <Icon name={gain.minorUnits >= 0 ? 'arrowUp' : 'arrowDown'} size={12} tint={tone} />
      <Text style={[styles.pillText, { color: tone }]}>
        {formatAmount(gain, language, true)}{basisPoints === null ? '' : ` · ${percentLabel(basisPoints, language)}`} {t('lordo')}
      </Text>
    </View>
  );
}

/** Investimenti: value today, what was paid in and the gross gain, the accounts, the maturities (I4). */
export function InvestmentsScreen() {
  const { t, language } = useLanguage();
  const router = useRouter();
  const { desktop } = useLayout();
  const { state, retry } = useLocalSnapshot();
  const [currency] = useValuationCurrency();
  const snapshot = state.status === 'ready' ? state.snapshot : undefined;
  const end = today();

  const accounts = useMemo(() => (snapshot?.accounts ?? []).filter(account => !account.archived && isInvestmentAccount(account)), [snapshot]);
  const totals = useMemo(() => snapshot && netWorth(snapshot, currency, end), [snapshot, currency, end]);
  // Value day by day of the accounts kept in the reference currency (the others have no rate history).
  const series = useMemo(() => {
    if (!snapshot) return [];
    const own = accounts.filter(account => account.currency === currency);
    if (!own.length) return [];
    const movements = snapshot.entries.map(entry => entry.movement);
    const refs = new Map(snapshot.accounts.map(account => [account.id, account]));
    const balances = accountBalanceHistory(snapshot, snapshot.entries, own.map(account => account.id), end, DAYS);
    const lines = own.map(account => investmentValueSeries(snapshot.valuations.filter(item => item.account_id === account.id),
      balances.get(account.id) ?? [], date => paidOn(account.id, movements, refs, date)));
    return Array.from({ length: DAYS }, (_, index) => lines.reduce((sum, line) => sum + (line[index]?.value ?? 0), 0));
  }, [snapshot, accounts, currency, end]);

  const header = <PageHeader title={t('Investimenti')} />;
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
  const axis = axisLabels(series, currency, language);
  const hero = (
    <View style={{ gap: 6 }}>
      <Text style={type.label}>{t('Valore oggi')}</Text>
      <Amount value={investments.value} size={46} />
      <View style={styles.heroNotes}>
        <Text style={type.caption}>{t('Versato')} <Text style={styles.strong}>{formatAmount(investments.paid, language)}</Text></Text>
        <GainPill gain={investments.gain} basisPoints={investments.basisPoints} />
      </View>
      {series.length > 1 && (
        <BalanceArea values={series} height={desktop ? 132 : 96} tint={color.accent} label={t('Grafico del valore degli investimenti negli ultimi 6 mesi')}
          high={desktop ? axis.high : undefined} low={desktop ? axis.low : undefined}
          from={desktop ? shortDate(shiftDay(end, -(DAYS - 1)), language) : undefined} to={desktop ? t('Oggi') : undefined} />
      )}
    </View>
  );

  const list = (
    <Card style={styles.listCard}>
      <CardHeader title={t('Conti di investimento')} action={t('Aggiungi')} href={{ pathname: '/accounts', params: { create: '1', kind: 'investment' } }} />
      <View>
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
                      {formatAmount(gain, language, true)}{percentLabel(summary.gainBasisPoints, language) ? ` · ${percentLabel(summary.gainBasisPoints, language)}` : ''}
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
  const interest = referenceTotal([...interestReceived(snapshot.entries.map(entry => entry.movement), interestIds, end.slice(0, 4))]
    .map(([code, minorUnits]) => ({ currency: code as CurrencyCode, minorUnits })), snapshot.quotes, currency);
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
          <Amount value={interest ? { currency, minorUnits: Number(interest.minorUnits) } : { currency, minorUnits: 0 }} size={30} tone="positive" />
          <Text style={type.caption}>{interestIds.size === 1 ? t('da 1 categoria di entrata') : t('da {0} categorie di entrata', String(interestIds.size))}</Text>
        </>
      )}
    </Card>
  );

  const maturing = accounts.map(account => ({ account, summary: summaryOf(account) }))
    .filter(item => item.summary?.maturity?.date)
    .sort((a, b) => (a.summary!.maturity!.date!).localeCompare(b.summary!.maturity!.date!));
  const deadlines = maturing.length > 0 && (
    <Card style={styles.listCard}>
      <CardHeader icon="calendar" title={t('Scadenze')} />
      <View>
        {maturing.map(({ account, summary }) => {
          const maturity = summary!.maturity!;
          const look = accountAppearance(account);
          return (
            <ListRow key={account.id} flat icon={look.icon} tint={look.color} title={account.name}
              subtitle={`${shortDate(maturity.date!, language)}${maturity.remaining ? ` · ${remainingLabel(maturity.remaining, t)}` : ''}`}
              href={{ pathname: '/account', params: { id: account.id } }}
              right={maturity.amount === null ? undefined : <Amount value={{ currency: account.currency, minorUnits: maturity.amount }} />}
              rightSub={maturity.amount === null ? undefined : t('a scadenza')} />
          );
        })}
      </View>
    </Card>
  );

  const total = liquidity.minorUnits + investments.value.minorUnits;
  const share = total > 0 ? Math.round((investments.value.minorUnits / total) * 100) : 0;
  const where = (
    <Card>
      <CardHeader title={t('Dove sono i soldi')} />
      <View style={styles.stack}>
        {liquidity.minorUnits > 0 && <View style={{ flex: liquidity.minorUnits, backgroundColor: color.blue, borderRadius: 3 }} />}
        {investments.value.minorUnits > 0 && <View style={{ flex: investments.value.minorUnits, backgroundColor: color.accent, borderRadius: 3 }} />}
      </View>
      {[{ title: t('Liquidità'), value: liquidity, tint: color.blue }, { title: t('Investimenti'), value: investments.value, tint: color.accent }].map(part => (
        <View key={part.title} style={styles.legendRow}>
          <View style={styles.legendLabel}><View style={[styles.legendDot, { backgroundColor: part.tint }]} /><Text style={type.body}>{part.title}</Text></View>
          <Amount value={part.value} size={14} />
        </View>
      ))}
      <Text style={type.caption}>{t('Gli investimenti sono il {0} % del patrimonio.', String(share))}</Text>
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
      tiles={series.length ? series.filter((_, index) => index % 7 === 0).map((point, _i, all) => {
        const low = Math.min(...all); const span = Math.max(1, Math.max(...all) - low);
        return (point - low) / span;
      }) : [0.5]} />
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
          <Card style={{ padding: 22 }}>{hero}</Card>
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
  listCard: { paddingHorizontal: 8, paddingTop: 10, paddingBottom: 6, gap: space.xs },
  columns: { flexDirection: 'row', gap: space.lg, alignItems: 'flex-start' },
  side: { width: 372, gap: space.lg },
  stack: { flexDirection: 'row', height: 12, gap: 3 },
  legendRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 7 },
  legendLabel: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  legendDot: { width: 8, height: 8, borderRadius: 2 },
});
