import { useId, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Polyline, Stop } from 'react-native-svg';

import { color, font } from './theme';

/**
 * Cumulative spending of a month (DESIGN.md → Chart): the month so far as a solid line with a soft fill, the previous
 * month dashed and grey, the budget as an amber dashed line and, for the current month, the projection to the end
 * dashed. Drawn at its real width so strokes and the "today" dot are never stretched.
 */
export function CumulativeChart({ current, previous, days, budget, projection, height = 180, labels, accessibilityLabel, axis }: {
  /** Cumulative totals from day 1 up to the last day to draw (today for the current month). */
  current: readonly number[];
  /** Cumulative totals of the month to compare with, every day. */
  previous?: readonly number[];
  /** Days of the month shown (the x axis). */
  days: number;
  budget?: number;
  /** Expected total at the end of the month. */
  projection?: number;
  height?: number;
  /** Labels under the axis, left to right (first day, middle, last day). */
  labels: readonly string[];
  accessibilityLabel: string;
  /** Formats the value printed next to the top grid line. */
  axis?: (value: number) => string;
}) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const [width, setWidth] = useState(0);
  const top = 10;
  const bottom = 8;
  const span = Math.max(1, days - 1, (previous?.length ?? 0) - 1);
  const max = Math.max(1, ...current, ...(previous ?? []), budget ?? 0, projection ?? 0) * 1.08;
  const x = (index: number) => (index / span) * Math.max(1, width - 8) + 4;
  const y = (value: number) => top + (height - top - bottom) * (1 - value / max);
  const points = (values: readonly number[]) => values.map((value, index) => `${x(index)},${y(value)}`).join(' ');
  const last = current.length - 1;
  const grid = [0, 1, 2, 3].map(step => top + ((height - top - bottom) * step) / 3);
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={accessibilityLabel} style={{ gap: 6 }}>
      <View style={{ height }} onLayout={event => setWidth(event.nativeEvent.layout.width)}>
        {width > 0 && (
          <Svg width={width} height={height}>
            <Defs>
              <LinearGradient id={`area${id}`} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={color.text} stopOpacity={0.22} />
                <Stop offset="1" stopColor={color.text} stopOpacity={0} />
              </LinearGradient>
            </Defs>
            {grid.map(line => <Line key={line} x1={0} x2={width} y1={line} y2={line} stroke={color.chartGrid} strokeDasharray="3 4" />)}
            {budget !== undefined && budget > 0 && (
              <Line x1={0} x2={width} y1={y(budget)} y2={y(budget)} stroke={color.warning} strokeWidth={1.4} strokeDasharray="2 4" />
            )}
            {previous && previous.length > 1 && (
              <Polyline points={points(previous)} fill="none" stroke={color.textMuted} strokeWidth={1.5} strokeDasharray="5 5" />
            )}
            {last > 0 && (
              <Path d={`M ${x(0)},${y(0)} L ${points(current).split(' ').join(' L ')} L ${x(last)},${y(0)} Z`} fill={`url(#area${id})`} />
            )}
            {projection !== undefined && last >= 0 && last < days - 1 && (
              <Line x1={x(last)} y1={y(current[last])} x2={x(days - 1)} y2={y(projection)} stroke={color.text} strokeWidth={2}
                strokeDasharray="4 5" strokeOpacity={0.7} />
            )}
            {last > 0 && <Polyline points={points(current)} fill="none" stroke={color.text} strokeWidth={2.2} strokeLinejoin="round" />}
            {last >= 0 && <Circle cx={x(last)} cy={y(current[last])} r={5} fill={color.surface} stroke={color.text} strokeWidth={2.5} />}
          </Svg>
        )}
        {axis && <Text style={[styles.axis, { top: top + 2 }]}>{axis(max / 1.08)}</Text>}
      </View>
      <View style={styles.labels}>
        {labels.map((label, index) => <Text key={index} style={styles.label}>{label}</Text>)}
      </View>
    </View>
  );
}

/**
 * Notched bar (from direction C): twelve notches lit up to the share used, in the category colour; past the limit the
 * last two turn red.
 */
export function NotchBar({ value, tint, notches = 12 }: { value: number; tint: string; notches?: number }) {
  const ratio = Number.isFinite(value) ? Math.max(0, value) : 0;
  const lit = Math.min(notches, ratio > 0 ? Math.max(1, Math.round(ratio * notches)) : 0);
  const over = ratio > 1;
  return (
    <View aria-hidden style={styles.notch}>
      {Array.from({ length: notches }, (_, index) => (
        <View key={index} style={[styles.notchItem, index < lit && { backgroundColor: over && index >= notches - 2 ? color.negative : tint }]} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  axis: { position: 'absolute', left: 0, fontFamily: font.medium, fontSize: 10.5, color: color.textMuted },
  labels: { flexDirection: 'row', justifyContent: 'space-between' },
  label: { fontFamily: font.medium, fontSize: 11, color: color.textMuted },
  notch: { flexDirection: 'row', gap: 3, height: 10 },
  notchItem: { flex: 1, borderRadius: 3, backgroundColor: color.surfacePressed },
});
