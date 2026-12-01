import { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { CurrencyCode } from '@/domain/ledger/money';
import { LedgerAction } from './ledger-controls';
import { palette } from './presentation';
import { useLedgerPresentation } from './use-ledger-presentation';
import type { LedgerSnapshot } from './use-local-snapshot';

export function CashFlowChart({ entries, month }: { entries: LedgerSnapshot['entries']; month: string }) {
  const { t } = useLedgerPresentation();
  const [selected, setSelected] = useState<CurrencyCode>();
  const last = new Date(`${month}-01T00:00:00Z`);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  const days = last.getUTCDate();
  const series = useMemo(() => {
    const grouped = new Map<CurrencyCode, { income: bigint; expense: bigint }[]>();
    for (const { movement } of entries) {
      if ((movement.type !== 'income' && movement.type !== 'expense') || movement.date.slice(0, 7) !== month) continue;
      const currency = movement.amount.currency;
      let values = grouped.get(currency);
      if (!values) {
        values = Array.from({ length: days }, () => ({ income: 0n, expense: 0n }));
        grouped.set(currency, values);
      }
      values[Number(movement.date.slice(8)) - 1][movement.type] += BigInt(movement.amount.minorUnits);
    }
    return grouped;
  }, [entries, month, days]);
  const currencies = [...series.keys()].sort();
  const currency = selected && series.has(selected) ? selected : currencies[0];
  const values = currency ? series.get(currency) : undefined;
  const max = values?.reduce((highest, { income, expense }) => Math.max(highest, Number(income), Number(expense)), 0) ?? 0;
  let peakIncome = 0;
  let peakExpense = 0;
  values?.forEach(({ income, expense }, index) => {
    if (income > values[peakIncome].income) peakIncome = index;
    if (expense > values[peakExpense].expense) peakExpense = index;
  });
  const peakLabel = values
    ? [
      values[peakIncome].income > 0n ? t('Giorno con più entrate: {0}', peakIncome + 1) : '',
      values[peakExpense].expense > 0n ? t('Giorno con più uscite: {0}', peakExpense + 1) : '',
    ].filter(Boolean).join('. ')
    : '';

  return (
    <View style={styles.panel}>
      {currencies.length > 1 && (
        <View style={styles.currencies}>
          {currencies.map(code => <LedgerAction key={code} label={code} selected={code === currency} onPress={() => setSelected(code)} />)}
        </View>
      )}
      <View accessible={Boolean(values)} accessibilityRole={values ? 'image' : undefined}
        accessibilityLabel={values ? `${t('Entrate e uscite giornaliere · {0}', currency)}. ${peakLabel}` : undefined}>
        <View style={styles.chart}>
          <View aria-hidden style={[styles.guide, styles.guideTop]} />
          <View aria-hidden style={[styles.guide, styles.guideMiddle]} />
          <View aria-hidden style={[styles.guide, styles.guideBottom]} />
          {values && max > 0 ? values.map(({ income, expense }, index) => (
            <View aria-hidden key={index} style={styles.day}>
              <View style={[styles.half, styles.topHalf]}>
                <View style={[styles.bar, styles.income, { height: `${100 * Number(income) / max}%` }]} />
              </View>
              <View style={styles.half}>
                <View style={[styles.bar, styles.expense, { height: `${100 * Number(expense) / max}%` }]} />
              </View>
              <View style={styles.tick} />
            </View>
          )) : (
            <Text style={styles.empty}>{t('Nessuna entrata o uscita in questo periodo.')}</Text>
          )}
        </View>
        <View aria-hidden style={styles.axis}>
          {[1, 7, 14, 21, days].map(day => <Text key={day} style={styles.axisLabel}>{day}</Text>)}
        </View>
      </View>
      <View style={styles.legend}>
        <View style={styles.legendItem}><View style={[styles.dot, styles.income]} /><Text style={styles.axisLabel}>{t('Entrate')}</Text></View>
        <View style={styles.legendItem}><View style={[styles.dot, styles.expense]} /><Text style={styles.axisLabel}>{t('Uscite')}</Text></View>
        {currency && <Text style={styles.currency}>{currency}</Text>}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { padding: 10, borderRadius: 15, backgroundColor: '#101010', gap: 7 },
  currencies: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap' },
  chart: { height: 118, flexDirection: 'row', gap: 2, position: 'relative' },
  guide: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: '#282625' },
  guideTop: { top: '25%' },
  guideMiddle: { top: '50%', backgroundColor: '#393633' },
  guideBottom: { top: '75%' },
  day: { flex: 1, minWidth: 0, gap: 4, paddingBottom: 4 },
  half: { flex: 1, alignItems: 'center' },
  topHalf: { justifyContent: 'flex-end' },
  bar: { width: '68%', maxWidth: 5, borderRadius: 4 },
  tick: { position: 'absolute', alignSelf: 'center', bottom: 0, height: 3, width: 1, backgroundColor: '#53504a' },
  income: { backgroundColor: '#f0e9df' },
  expense: { backgroundColor: '#969087' },
  axis: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 5 },
  axisLabel: { color: palette.secondary, fontSize: 11 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingTop: 3 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  currency: { color: palette.secondary, fontSize: 11, marginLeft: 'auto' },
  empty: { alignSelf: 'center', marginHorizontal: 'auto', backgroundColor: '#101010', color: palette.secondary,
    textAlign: 'center', padding: 7, fontSize: 13, flexShrink: 1 },
});
