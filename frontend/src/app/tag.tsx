import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { CurrencyCode } from '@/domain/ledger/money';
import { categoryLook } from '@/features/categories/appearance';
import { MovementRow, lookups } from '@/features/insights/rows';
import { primaryCurrency } from '@/features/insights/summary';
import { entriesWithTag, movementTags, tagCategories, tagKey, tagMonths, tagSummary } from '@/features/insights/tags';
import { today } from '@/features/local-ledger/presentation';
import { type LedgerSnapshot, useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { resolvePeriod, thisMonth } from '@/features/period/period';
import type { PeriodSelection } from '@/features/period/period';
import { currencyOptions } from '@/features/pickers/options';
import { useLanguage } from '@/i18n/use-language';
import { Bars } from '@/ui/charts';
import { Amount, ArchiveStatus, Button, Card, CardHeader, Columns, EmptyState, IconBadge, PageHeader, Screen, useLayout } from '@/ui/components';
import { axisAmount, formatAmount, monthLabel } from '@/ui/format';
import { PeriodControl } from '@/ui/period-picker';
import { FilterChip } from '@/ui/picker';
import { color, font, radius, space, type } from '@/ui/theme';

/**
 * P7-03 · one tag (#vacanza): how much it cost, over time, in which categories and with which movements. The period
 * starts at "Tutto", because a tag usually tells an event, and is not shared with the other screens.
 */
export default function TagScreen() {
  const { t } = useLanguage();
  const router = useRouter();
  const { key: rawKey = '' } = useLocalSearchParams<{ key?: string }>();
  const key = tagKey(rawKey);
  const { state, retry } = useLocalSnapshot();
  const back = () => (router.canGoBack() ? router.back() : router.replace('/analysis'));
  if (state.status !== 'ready') {
    return (
      <Screen tabBar={false}>
        <PageHeader title={`#${key}`} back={back} />
        <ArchiveStatus status={state.status} onRetry={retry} summary={false} />
      </Screen>
    );
  }
  return <Tag snapshot={state.snapshot} tagKey={key} back={back} />;
}

function Tag({ snapshot, tagKey, back }: { snapshot: LedgerSnapshot; tagKey: string; back: () => void }) {
  const { t, language } = useLanguage();
  const { desktop } = useLayout();
  const todayText = today();
  const [selection, setSelection] = useState<PeriodSelection>({ ...thisMonth(todayText), mode: 'all' });
  const [currencyChoice, setCurrency] = useState<CurrencyCode>();
  const period = resolvePeriod(selection);

  const all = entriesWithTag(snapshot.entries, tagKey);
  const label = all.flatMap(entry => movementTags(entry.tag)).find(tag => tag.key === tagKey)?.label ?? tagKey;
  const entries = all.filter(entry => !period || (entry.movement.date >= period.from && entry.movement.date <= period.to));
  const used = [...new Set(all.flatMap(({ movement }) => movement.type === 'expense' || movement.type === 'income' ? [movement.amount.currency] : []))].sort();
  const preferred = primaryCurrency(snapshot.accounts, snapshot.preferences.primary_currency);
  const currency = currencyChoice && used.includes(currencyChoice) ? currencyChoice : used.includes(preferred) ? preferred : used[0] ?? preferred;
  const totals = tagSummary(entries, snapshot.reimbursements, null).find(row => row.key === tagKey);
  const amounts = totals?.byCurrency.get(currency) ?? { paid: 0n, own: 0n, income: 0n };
  const count = entries.length;
  // Long spans are drawn per year: thirty thin monthly bars say nothing (same rule as Analisi).
  const monthly = tagMonths(entries, snapshot.reimbursements, currency);
  const yearly = monthly.length > 18;
  const buckets = yearly ? [...monthly.reduce((years, item) => {
    const year = years.get(item.key.slice(0, 4)) ?? { key: item.key.slice(0, 4), expense: 0n, income: 0n };
    year.expense += item.expense;
    year.income += item.income;
    return years.set(year.key, year);
  }, new Map<string, { key: string; expense: bigint; income: bigint }>()).values()] : monthly;
  const categories = tagCategories(entries, snapshot.reimbursements, currency);
  const lookup = lookups(snapshot);
  const byId = new Map(snapshot.categories.map(category => [category.id, category]));
  const money = (units: bigint) => ({ currency, minorUnits: units });
  const firstYear = all.reduce((year, { movement }) => Math.min(year, Number(movement.date.slice(0, 4))), Number(todayText.slice(0, 4)));

  const header = (
    <View style={styles.controls}>
      <PeriodControl value={selection} onChange={setSelection} firstYear={firstYear} />
      {used.length > 1 && (
        <FilterChip placeholder={currency} title={t('Valuta')} icon="money" value={currency} emptyValue={used[0]}
          onChange={value => setCurrency(value as CurrencyCode)} options={currencyOptions(language, { only: used })} />
      )}
    </View>
  );

  const summary = (
    <Card>
      <View style={styles.figures}>
        <View style={styles.figure}>
          <Text style={type.label}>{t('Di tasca tua')}</Text>
          <Amount value={money(amounts.own > 0n ? -amounts.own : 0n)} size={desktop ? 32 : 26} signed tone="negative" />
          {amounts.paid !== amounts.own && <Text style={type.caption}>{t('hai pagato {0}', formatAmount(money(amounts.paid), language))}</Text>}
        </View>
        {amounts.income > 0n ? (
          <View style={styles.figure}>
            <Text style={type.label}>{t('Entrate')}</Text>
            <Amount value={money(amounts.income)} size={desktop ? 32 : 26} signed tone="positive" />
          </View>
        ) : (
          <View style={styles.figure}>
            <Text style={type.label}>{t('Movimenti')}</Text>
            <Text style={[styles.count, { fontSize: desktop ? 32 : 26 }]}>{count}</Text>
          </View>
        )}
      </View>
      {amounts.income > 0n && <Text style={type.caption}>{t(count === 1 ? '1 movimento' : '{0} movimenti', String(count))}</Text>}
    </Card>
  );

  const trend = buckets.length > 1 && (
    <Card>
      <CardHeader icon="chart" title={t(yearly ? 'Per anno' : 'Per mese')} />
      <Bars height={desktop ? 180 : 150} axis={value => axisAmount(value, currency, language)} primaryColor={color.negative} secondaryColor={color.positive}
        points={buckets.map(item => ({ key: item.key, primary: Number(item.expense), secondary: Number(item.income),
          label: yearly ? item.key : monthLabel(item.key, language, false).slice(0, 3) }))} />
    </Card>
  );

  const categoryCard = categories.length > 0 && (
    <Card>
      <CardHeader icon="grid" title={t('Categorie dentro l’etichetta')} />
      <View>
        {categories.map(row => {
          const category = row.categoryId ? byId.get(row.categoryId) : undefined;
          const look = categoryLook(category, 'expense');
          return (
            <View key={row.categoryId ?? 'none'} style={styles.categoryRow}>
              <IconBadge icon={look.icon} tint={look.color} size={34} />
              <View style={{ flex: 1, gap: 6, minWidth: 0 }}>
                <View style={styles.line}>
                  <Text numberOfLines={1} style={[type.bodyStrong, { flex: 1 }]}>{category?.name ?? t('Senza categoria')}</Text>
                  <Amount value={money(row.amount)} />
                </View>
                <View style={styles.track}><View style={[styles.fill, { width: `${Math.max(1.5, row.share * 100)}%`, backgroundColor: look.color }]} /></View>
              </View>
            </View>
          );
        })}
      </View>
    </Card>
  );

  const list = (
    <Card>
      <CardHeader icon="list" title={t('Movimenti')} />
      {entries.length === 0 ? (
        <EmptyState icon="tag" title={t('Nessun movimento con questa etichetta nel periodo')} body={t('Prova un altro periodo.')}
          action={<Button label={t('Tutto il periodo')} variant="secondary" compact fit onPress={() => setSelection({ ...thisMonth(todayText), mode: 'all' })} />} />
      ) : (
        <View style={{ gap: space.xs }}>
          {entries.map(entry => <MovementRow key={entry.movement.id} movement={entry.movement} lookup={lookup} tag={entry.tag} flat />)}
        </View>
      )}
    </Card>
  );

  return (
    <Screen tabBar={false}>
      <PageHeader title={`#${label}`} subtitle={t('Etichetta')} back={back}
        actions={<Button label={t('Rinomina')} icon="edit" variant="secondary" compact href={{ pathname: '/tags', params: { key: tagKey } }} />} />
      {header}
      {all.length === 0 ? (
        <Card><EmptyState icon="tag" title={t('Nessun movimento con questa etichetta')} body={t('L’etichetta potrebbe essere stata rinominata.')} /></Card>
      ) : desktop ? (
        <Columns ratios={[5, 6]}>
          {[<View key="left" style={{ gap: space.lg }}>{summary}{trend}{categoryCard}</View>, <View key="right">{list}</View>]}
        </Columns>
      ) : (
        <View style={{ gap: space.lg }}>{summary}{trend}{categoryCard}{list}</View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  controls: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
  figures: { flexDirection: 'row', gap: space.lg },
  figure: { flex: 1, gap: 4, minWidth: 0 },
  count: { fontFamily: font.semibold, color: color.text, fontVariant: ['tabular-nums'] },
  categoryRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  track: { height: 6, borderRadius: radius.pill, backgroundColor: color.surfaceRaised, overflow: 'hidden' },
  fill: { height: 6, borderRadius: radius.pill },
});
