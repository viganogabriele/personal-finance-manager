import { StyleSheet, Text, View } from 'react-native';
import Svg, { Line, Path } from 'react-native-svg';

import type { projectBalance } from '@/domain/ledger/forecast';
import type { Money } from '@/domain/ledger/money';
import { currencyDecimals } from '@/domain/ledger/money';
import { useLanguage } from '@/i18n/use-language';
import { Card, CardHeader, Inset } from '@/ui/components';
import { formatCompact, shiftDay, shortDate } from '@/ui/format';
import { color, space, type } from '@/ui/theme';

type Projection = ReturnType<typeof projectBalance>;

function dailyBalances(from: string, through: string, opening: Money, projection: Projection) {
  const changes = new Map<string, number>(projection.days.map(day => [day.date, day.closing.minorUnits]));
  let closing = opening.minorUnits;
  const values = [closing];
  for (let date = from; date <= through; date = shiftDay(date, 1)) {
    closing = changes.get(date) ?? closing;
    values.push(closing);
  }
  return values;
}

export function ForecastBalanceChart({ from, through, opening, base, scenario, labels, accessibilityLabel }: {
  from: string; through: string; opening: Money; base: Projection; scenario?: Projection;
  /** Names of the two lines when two scenarios are compared (P2-03). */
  labels?: { base: string; scenario: string };
  accessibilityLabel?: string;
}) {
  const { t, language } = useLanguage();
  const expected = dailyBalances(from, through, opening, base);
  const simulated = scenario ? dailyBalances(from, through, opening, scenario) : [];
  const values = [...expected, ...simulated];
  const high = Math.max(...values);
  const low = Math.min(...values);
  const scale = high - low;
  const width = 300;
  const height = 120;
  const y = (value: number) => scale === 0 ? height / 2 : 8 + (height - 16) * ((high - value) / scale);
  const stepPath = (series: number[]) => series.map((value, index) => !index
    ? `M 0 ${y(value)}`
    : `H ${width * index / (series.length - 1)} V ${y(value)}`).join(' ');
  const scaleValue = (value: number) => formatCompact(value / 10 ** currencyDecimals[opening.currency], language, currencyDecimals[opening.currency]);

  return (
    <Card>
      <CardHeader icon="chartUp" title={t('Andamento del saldo previsto')} />
      <Inset>
        <View accessible accessibilityRole="image" accessibilityLabel={accessibilityLabel ?? t('Grafico del saldo previsto su 30 giorni')} style={styles.plot}>
          <View style={[styles.axis, scale === 0 && styles.flatAxis]}>
            <Text style={type.caption}>{scaleValue(high)}</Text>
            {scale > 0 && <Text style={type.caption}>{scaleValue(low)}</Text>}
          </View>
          <View style={styles.series}>
            <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
              <Line x1={0} x2={width} y1={y(high)} y2={y(high)} stroke={color.border} />
              {scale > 0 && <Line x1={0} x2={width} y1={y(low)} y2={y(low)} stroke={color.border} />}
              {low < 0 && high > 0 && <Line x1={0} x2={width} y1={y(0)} y2={y(0)} stroke={color.textMuted} strokeDasharray="4 4" />}
              <Path d={stepPath(expected)} stroke={color.blue} strokeWidth={2.5} fill="none" />
              {scenario && <Path d={stepPath(simulated)} stroke={color.orange} strokeWidth={2.5} strokeDasharray="5 3" fill="none" />}
            </Svg>
            <View style={styles.dates}>
              <Text style={type.caption}>{shortDate(from, language)}</Text>
              <Text style={type.caption}>{shortDate(through, language)}</Text>
            </View>
          </View>
        </View>
      </Inset>
      {scenario && (
        <View style={styles.legend}>
          <Text style={type.caption}><Text style={styles.expected}>━</Text> {labels?.base ?? t('Saldo previsto')}</Text>
          <Text style={type.caption}><Text style={styles.scenario}>┄</Text> {labels?.scenario ?? t('Con scenario')}</Text>
        </View>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  plot: { flexDirection: 'row', gap: space.sm },
  axis: { justifyContent: 'space-between', paddingVertical: space.xs, height: 120 },
  flatAxis: { justifyContent: 'center' },
  series: { flex: 1, minWidth: 0 },
  dates: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: space.xs },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  expected: { color: color.blue },
  scenario: { color: color.orange },
});
