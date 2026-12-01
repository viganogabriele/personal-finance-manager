import { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { CurrencyCode } from '@/domain/ledger/money';
import { dashboard } from './dashboard-controls';
import { controls, LedgerAction } from './ledger-controls';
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
    <View style={[dashboard.panel, styles.panel]}>
      <View style={dashboard.sectionHeader}>
        <Text accessibilityRole="header" style={dashboard.body}>{t('Flusso di cassa')}</Text>
        {currencies.length > 1 ? (
          <View style={controls.row}>
            {currencies.map(code => <LedgerAction key={code} label={code} selected={code === currency} onPress={() => setSelected(code)} />)}
          </View>
        ) : currency ? <Text style={dashboard.muted}>{currency}</Text> : null}
      </View>
      {values && max > 0 ? (
        <>
          <View accessible accessibilityRole="image" accessibilityLabel={`${t('Entrate e uscite giornaliere · {0}', currency)}. ${peakLabel}`}>
            <View aria-hidden style={styles.chart}>
              <View style={[styles.guide, styles.guideMiddle]} />
              {values.map(({ income, expense }, index) => (
                <View key={index} style={styles.day}>
                  <View style={[styles.bar, styles.income, { height: `${100 * Number(income) / max}%` }]} />
                  <View style={[styles.bar, styles.expense, { height: `${100 * Number(expense) / max}%` }]} />
                </View>
              ))}
            </View>
            <View aria-hidden style={styles.axis}>
              {[1, 10, 20, days].map(day => <Text key={day} style={styles.axisLabel}>{day}</Text>)}
            </View>
          </View>
          <View style={styles.legend}>
            <View style={styles.legendItem}><View style={[styles.dot, styles.income]} /><Text style={styles.axisLabel}>{t('Entrate')}</Text></View>
            <View style={styles.legendItem}><View style={[styles.dot, styles.expense]} /><Text style={styles.axisLabel}>{t('Uscite')}</Text></View>
          </View>
        </>
      ) : <Text style={dashboard.muted}>{t('Il grafico si popola con le entrate e le uscite del mese.')}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { gap: 12 },
  chart: { height: 110, flexDirection: 'row', alignItems: 'stretch', gap: 2, borderBottomWidth: 1, borderColor: palette.border },
  guide: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: palette.border },
  guideMiddle: { top: '50%' },
  day: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'flex-end', gap: 1 },
  bar: { flex: 1, minWidth: 0, borderTopLeftRadius: 2, borderTopRightRadius: 2 },
  income: { backgroundColor: palette.accent },
  expense: { backgroundColor: '#b3afff' },
  axis: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 6 },
  axisLabel: { color: palette.secondary, fontSize: 12 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  dot: { width: 7, height: 7, borderRadius: 4 },
});
