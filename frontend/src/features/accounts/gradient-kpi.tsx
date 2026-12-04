import { LinearGradient } from 'expo-linear-gradient';
import { Link } from 'expo-router';
import type { Href } from 'expo-router';
import { useId } from 'react';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient as SvgGradient, Path, Stop } from 'react-native-svg';

import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icon';
import { font, kpiGradients, kpiInk, space } from '@/ui/theme';

/**
 * Gradient KPI card (DESIGN.md → KpiCard, variant "Gradiente"): icon in a white pill, label, a big figure, an optional
 * change pill, an optional small chart and an optional one-line footer that explains the figure.
 *
 * API (used by Conti and Investimenti):
 * - `value`: the figure, usually `<Amount … style={kpiText.value} />`;
 * - `delta`: short text (or node) in a pill under the figure;
 * - `chart`: a `KpiBars` or `KpiTrend` (or nothing);
 * - `footer`: a short sentence under the chart ("23 € al giorno · 12 giorni rimasti").
 */
export function GradientKpi({ kind, icon, label, value, delta, chart, footer, href, accessibilityLabel, compact }: {
  kind: keyof typeof kpiGradients;
  icon: IconName;
  label: string;
  value: ReactNode;
  delta?: ReactNode;
  chart?: ReactNode;
  footer?: string;
  href?: Href;
  accessibilityLabel?: string;
  /** Lower card for a side column. */
  compact?: boolean;
}) {
  const body = (
    <View style={[styles.card, compact && { minHeight: 0 }]}>
      <LinearGradient colors={kpiGradients[kind]} locations={[0, 0.5, 1]} start={{ x: 0, y: 0 }} end={{ x: 0.9, y: 1 }} style={StyleSheet.absoluteFill} />
      <View style={styles.head}>
        <View style={styles.icon}><Icon name={icon} size={16} tint={kpiInk.text} /></View>
        <Text numberOfLines={1} style={styles.label}>{label}</Text>
        {href && <View style={styles.go}><Icon name="forward" size={14} tint={kpiInk.text} /></View>}
      </View>
      <View style={styles.figure}>
        <View style={{ flexShrink: 1 }}>{value}</View>
        {!!delta && <View style={styles.delta}>{typeof delta === 'string' ? <Text numberOfLines={1} style={styles.deltaText}>{delta}</Text> : delta}</View>}
      </View>
      {chart && <View style={styles.chart}>{chart}</View>}
      {!!footer && <Text numberOfLines={2} style={styles.footer}>{footer}</Text>}
    </View>
  );
  if (href) return <Link href={href} asChild><Pressable accessibilityRole="link" accessibilityLabel={accessibilityLabel ?? label} style={styles.wrap}>{body}</Pressable></Link>;
  return <View accessible accessibilityLabel={accessibilityLabel} style={styles.wrap}>{body}</View>;
}

/**
 * Daily bars of a month on a gradient card: one bar per day, today in full white, the past days softer and the days
 * still to come as faint ticks, with the first and last day under it. `values` are amounts (any unit, ≥ 0).
 */
export function KpiBars({ values, todayIndex, from, to, height = 40 }: {
  values: readonly number[];
  /** Index of today in `values`; later bars are the days still to come. */
  todayIndex: number;
  from: string;
  to: string;
  height?: number;
}) {
  const peak = Math.max(1, ...values);
  return (
    <View aria-hidden style={{ gap: 6 }}>
      <View style={[styles.bars, { height }]}>
        {values.map((value, index) => {
          const future = index > todayIndex;
          const level = future ? 0 : value / peak;
          return (
            <View key={index} style={[styles.bar, {
              height: future || value === 0 ? 2 : Math.max(3, Math.round(level * height)),
              backgroundColor: future ? kpiInk.border : index === todayIndex ? kpiInk.text : value === 0 ? kpiInk.pill : kpiInk.textSecondary,
              opacity: future || index === todayIndex || value === 0 ? 1 : 0.62,
            }]} />
          );
        })}
      </View>
      <View style={styles.axis}>
        <Text style={styles.axisText}>{from}</Text>
        <Text style={styles.axisText}>{to}</Text>
      </View>
    </View>
  );
}

/** A soft white line of a series on a gradient card, with the first and last label under it. */
export function KpiTrend({ values, from, to, height = 40 }: { values: readonly number[]; from: string; to: string; height?: number }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  if (values.length < 2) return null;
  const width = 200;
  const high = Math.max(...values);
  const low = Math.min(...values);
  const span = high - low;
  const y = (value: number) => span === 0 ? height / 2 : 3 + (height - 6) * ((high - value) / span);
  const line = `M ${values.map((value, index) => `${(width * index) / (values.length - 1)} ${y(value)}`).join(' L ')}`;
  return (
    <View aria-hidden style={{ gap: 6 }}>
      <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
        <Defs>
          <SvgGradient id={`kpi${id}`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={kpiInk.text} stopOpacity={0.24} />
            <Stop offset="1" stopColor={kpiInk.text} stopOpacity={0} />
          </SvgGradient>
        </Defs>
        <Path d={`${line} L ${width} ${height} L 0 ${height} Z`} fill={`url(#kpi${id})`} />
        <Path d={line} stroke={kpiInk.text} strokeWidth={1.8} fill="none" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
      </Svg>
      <View style={styles.axis}>
        <Text style={styles.axisText}>{from}</Text>
        <Text style={styles.axisText}>{to}</Text>
      </View>
    </View>
  );
}

/** Text styles for the figures inside a gradient card. */
export const kpiText = StyleSheet.create({
  value: { color: kpiInk.text },
  dim: { color: kpiInk.textSecondary },
  delta: { fontFamily: font.semibold, fontSize: 12.5, color: kpiInk.text },
});

const styles = StyleSheet.create({
  wrap: { flexGrow: 1, flexBasis: 150, minWidth: 0 },
  card: { borderRadius: 28, borderWidth: 1, borderColor: kpiInk.border, padding: 18, overflow: 'hidden', minHeight: 176, gap: space.md },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  icon: { width: 30, height: 30, borderRadius: 10, backgroundColor: kpiInk.pill, alignItems: 'center', justifyContent: 'center' },
  label: { flex: 1, fontFamily: font.semibold, fontSize: 14, color: kpiInk.text },
  go: { width: 28, height: 28, borderRadius: 14, backgroundColor: kpiInk.pill, alignItems: 'center', justifyContent: 'center' },
  figure: { gap: space.sm, alignItems: 'flex-start' },
  delta: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 24, paddingHorizontal: 10, borderRadius: 999, backgroundColor: kpiInk.pill, maxWidth: '100%' },
  deltaText: { fontFamily: font.semibold, fontSize: 12, color: kpiInk.text },
  chart: { marginTop: 'auto' },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 2 },
  bar: { flex: 1, borderRadius: 1.5 },
  axis: { flexDirection: 'row', justifyContent: 'space-between' },
  axisText: { fontFamily: font.medium, fontSize: 11, color: kpiInk.textSecondary },
  footer: { fontFamily: font.medium, fontSize: 12.5, lineHeight: 17, color: kpiInk.textSecondary },
});
