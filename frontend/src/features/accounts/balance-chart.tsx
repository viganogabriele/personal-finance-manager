import { useId } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, Line, LinearGradient, Path, Polyline, Stop } from 'react-native-svg';

import { currencyDecimals } from '@/domain/ledger/money';
import type { CurrencyCode } from '@/domain/ledger/money';
import { useLanguage } from '@/i18n/use-language';
import { formatCompact } from '@/ui/format';
import { color, font, radius, space } from '@/ui/theme';

export const balancePeriods = [
  { key: '1S', days: 7 },
  { key: '1M', days: 30 },
  { key: '6M', days: 182 },
  { key: '1A', days: 365 },
] as const;
export type BalancePeriod = (typeof balancePeriods)[number]['key'];

const width = 300;

/** Highest and lowest value of a series (minor units) as short labels for a chart axis. */
export function axisLabels(values: readonly number[], currency: CurrencyCode, language: 'it' | 'en') {
  if (values.length < 2) return {};
  const scale = 10 ** currencyDecimals[currency];
  return { high: formatCompact(Math.max(...values) / scale, language, 0), low: formatCompact(Math.min(...values) / scale, language, 0) };
}

/**
 * Balance line with a soft fill, dashed grid, a dot on today and, when given, the highest and lowest value on the left
 * and the first and last date under it (AUDIT DET-01: a chart with values).
 */
export function BalanceArea({ values, tint = color.text, height = 120, high: highLabel, low: lowLabel, from, to, label }: {
  values: readonly number[];
  tint?: string;
  height?: number;
  high?: string;
  low?: string;
  from?: string;
  to?: string;
  label: string;
}) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const high = values.length ? Math.max(...values) : 0;
  const low = values.length ? Math.min(...values) : 0;
  const span = high - low;
  const pad = 8;
  const y = (value: number) => span === 0 ? height / 2 : pad + (height - pad * 2) * ((high - value) / span);
  const points = values.map((value, index) => `${values.length < 2 ? 0 : (width * index) / (values.length - 1)} ${y(value)}`);
  const line = points.length > 1 ? `M ${points.join(' L ')}` : '';
  const last = values.length ? y(values[values.length - 1]) : height / 2;
  const axis = (!!highLabel || !!lowLabel) && span !== 0;
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        {axis && (
          <View style={[styles.axis, { height, paddingVertical: pad - 6 }]}>
            <Text numberOfLines={1} style={styles.axisText}>{highLabel}</Text>
            <Text numberOfLines={1} style={styles.axisText}>{lowLabel}</Text>
          </View>
        )}
        <View accessible accessibilityRole="image" accessibilityLabel={label} style={{ flex: 1, height, paddingRight: 5 }}>
          <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
            <Defs>
              <LinearGradient id={`fill${id}`} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={tint} stopOpacity={0.28} />
                <Stop offset="1" stopColor={tint} stopOpacity={0} />
              </LinearGradient>
            </Defs>
            {[pad, height / 2, height - pad].map(level => (
              <Line key={level} x1={0} x2={width} y1={level} y2={level} stroke={color.chartGrid} strokeWidth={1} strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
            ))}
            {!!line && <Path d={`${line} L ${width} ${height} L 0 ${height} Z`} fill={`url(#fill${id})`} />}
            {!!line && <Path d={line} stroke={tint} strokeWidth={2} fill="none" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />}
          </Svg>
          {!!line && <View style={[styles.dot, { top: last - 5, borderColor: tint }]} />}
        </View>
      </View>
      {(!!from || !!to) && (
        <View style={[styles.dates, axis && { marginLeft: 42 }]}>
          <Text style={styles.date}>{from}</Text>
          <Text style={styles.date}>{to}</Text>
        </View>
      )}
    </View>
  );
}

/** Small line for list rows, in the account's colour. */
export function Sparkline({ values, tint = color.textSecondary, width: w = 56, height: h = 22 }: { values: readonly number[]; tint?: string; width?: number; height?: number }) {
  if (values.length < 2) return <View style={{ width: w, height: h }} />;
  const high = Math.max(...values);
  const low = Math.min(...values);
  const span = high - low;
  const points = values.map((value, index) => `${(w * index) / (values.length - 1)},${span === 0 ? h / 2 : 2 + (h - 4) * ((high - value) / span)}`).join(' ');
  return (
    <View aria-hidden style={{ width: w, height: h }}>
      <Svg width={w} height={h}>
        <Polyline points={points} fill="none" stroke={tint} strokeWidth={1.6} strokeLinejoin="round" strokeLinecap="round" />
      </Svg>
    </View>
  );
}

/** The account's balance with the period choice (1S, 1M, 6M, 1A) above it. */
export function BalanceChart({ values, period, onPeriod, tint = color.text, height = 120, high, low, from, to }: {
  values: readonly number[];
  period: BalancePeriod;
  onPeriod: (period: BalancePeriod) => void;
  tint?: string;
  height?: number;
  high?: string;
  low?: string;
  from?: string;
  to?: string;
}) {
  const { t } = useLanguage();
  return (
    <View style={{ gap: space.md }}>
      <View accessibilityRole="tablist" style={styles.periods}>
        {balancePeriods.map(item => (
          <Pressable key={item.key} accessibilityRole="tab" accessibilityState={{ selected: item.key === period }} onPress={() => onPeriod(item.key)}
            style={[styles.period, item.key === period && styles.periodSelected]}>
            <Text style={[styles.periodText, item.key === period && { color: color.text }]}>{item.key}</Text>
          </Pressable>
        ))}
      </View>
      <BalanceArea values={values} tint={tint} height={height} high={high} low={low} from={from} to={to} label={t('Grafico del saldo del conto')} />
    </View>
  );
}

const styles = StyleSheet.create({
  periods: { flexDirection: 'row', alignSelf: 'flex-start', gap: 2, padding: 3, borderRadius: radius.pill, backgroundColor: color.surfaceRaised },
  period: { minWidth: 44, height: 30, paddingHorizontal: 10, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  periodSelected: { backgroundColor: color.surfacePressed },
  periodText: { fontFamily: font.semibold, fontSize: 12.5, color: color.textSecondary },
  dot: { position: 'absolute', right: 0, width: 10, height: 10, borderRadius: 5, borderWidth: 2, backgroundColor: color.surface },
  axis: { width: 34, justifyContent: 'space-between' },
  axisText: { fontFamily: font.regular, fontSize: 10.5, lineHeight: 12, color: color.textMuted },
  dates: { flexDirection: 'row', justifyContent: 'space-between' },
  date: { fontFamily: font.regular, fontSize: 11, color: color.textMuted },
});
