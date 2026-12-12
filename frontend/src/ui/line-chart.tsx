import { useId, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import type { GestureResponderEvent } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg';

import { useTween } from './charts';
import { color, elevation, font, radius } from './theme';

/** Round steps for an axis: 1, 2, 2.5 or 5 times a power of ten, so the labels read 2.000 / 4.000 / 6.000. */
export function niceTicks(low: number, high: number, count = 4) {
  if (high === low) {
    const pad = Math.abs(high) * 0.1 || 1;
    low -= pad;
    high += pad;
  }
  const raw = (high - low) / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(factor => factor * power).find(candidate => candidate >= raw) ?? raw;
  const start = Math.floor(low / step) * step;
  const ticks: number[] = [];
  for (let value = start; value <= high + step * 0.001; value += step) ticks.push(Math.round(value * 1e6) / 1e6);
  if (ticks[ticks.length - 1] < high) ticks.push(ticks[ticks.length - 1] + step);
  return ticks;
}

const axisWidth = 80;
const padTop = 10;
const padBottom = 8;

/**
 * Line chart of a balance over time with real labels: round values on the left, dates under it, and a reading of the
 * exact day and amount under the pointer (hover with the mouse, drag with the finger). Without a pointer it shows the
 * last value. Draws itself in from the left when the data changes.
 */
export function LineChart({ values, dates, tint = color.text, height = 200, formatValue, formatAxis, formatDate, accessibilityLabel, compact }: {
  values: readonly number[];
  /** One date per value, YYYY-MM-DD. */
  dates: readonly string[];
  tint?: string;
  height?: number;
  /** Full amount in the reading ("1.234,56 €"). */
  formatValue: (value: number) => string;
  /** Short amount on the axis ("6.000 €"). */
  formatAxis: (value: number) => string;
  /** Date in the reading and under the axis. */
  formatDate: (date: string, long: boolean) => string;
  accessibilityLabel: string;
  /** No axis and no date labels (small cards). The reading still works. */
  compact?: boolean;
}) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number>();
  const progress = useTween(`${values.length}:${values[0]}:${values[values.length - 1]}`, 800);
  const ticks = values.length ? niceTicks(Math.min(...values), Math.max(...values), compact ? 2 : 4) : [0, 1];
  const low = ticks[0];
  const high = ticks[ticks.length - 1];
  const left = compact ? 0 : axisWidth;
  const plot = Math.max(1, width - left - 6);
  const x = (index: number) => left + (values.length < 2 ? plot : (plot * index) / (values.length - 1));
  const y = (value: number) => padTop + (height - padTop - padBottom) * (1 - (value - low) / (high - low || 1));
  const shown = Math.max(2, Math.ceil(values.length * progress));
  const line = values.length > 1 ? `M ${values.slice(0, shown).map((value, index) => `${x(index).toFixed(1)} ${y(value).toFixed(1)}`).join(' L ')}` : '';
  const area = line ? `${line} L ${x(shown - 1).toFixed(1)} ${height} L ${x(0).toFixed(1)} ${height} Z` : '';
  const current = active ?? values.length - 1;
  const labelCount = Math.max(2, Math.min(values.length, 6, Math.floor(plot / 90)));
  const dateIndexes = values.length > 1 ? Array.from({ length: labelCount }, (_, step) => Math.round((step * (values.length - 1)) / (labelCount - 1))) : [];

  function pick(locationX: number) {
    if (values.length < 2) return;
    const ratio = (locationX - left) / plot;
    setActive(Math.max(0, Math.min(values.length - 1, Math.round(ratio * (values.length - 1)))));
  }
  // Web: hover with the mouse. Every platform: press and drag with the finger.
  const pointer = Platform.OS === 'web' ? {
    onPointerMove: (event: { nativeEvent: { offsetX?: number; clientX: number }; currentTarget: unknown }) => {
      const target = event.currentTarget as { getBoundingClientRect?: () => { left: number } };
      const box = target.getBoundingClientRect?.();
      pick(box ? event.nativeEvent.clientX - box.left : event.nativeEvent.offsetX ?? 0);
    },
    onPointerLeave: () => setActive(undefined),
  } : {};
  const touch = {
    onStartShouldSetResponder: () => true,
    onMoveShouldSetResponder: () => true,
    onResponderGrant: (event: GestureResponderEvent) => pick(event.nativeEvent.locationX),
    onResponderMove: (event: GestureResponderEvent) => pick(event.nativeEvent.locationX),
    onResponderRelease: () => setActive(undefined),
    onResponderTerminate: () => setActive(undefined),
  };

  const point = values.length ? { x: x(current), y: y(values[current]) } : undefined;
  const readingLeft = point ? Math.max(left, Math.min(width - 168, point.x - 84)) : 0;

  return (
    <View style={{ gap: 8 }}>
      <View accessible accessibilityRole="image" accessibilityLabel={accessibilityLabel} style={{ height }}
        onLayout={event => setWidth(event.nativeEvent.layout.width)} {...touch} {...(pointer as object)}>
        {width > 0 && (
          <Svg width={width} height={height}>
            <Defs>
              <LinearGradient id={`area${id}`} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={tint} stopOpacity={0.26} />
                <Stop offset="1" stopColor={tint} stopOpacity={0} />
              </LinearGradient>
            </Defs>
            {ticks.map(tick => (
              <Line key={tick} x1={left} x2={width} y1={y(tick)} y2={y(tick)} stroke={color.chartGrid} strokeWidth={1} strokeDasharray={tick === 0 ? undefined : '3 5'} />
            ))}
            {!!area && <Path d={area} fill={`url(#area${id})`} />}
            {!!line && <Path d={line} stroke={tint} strokeWidth={2.2} fill="none" strokeLinejoin="round" strokeLinecap="round" />}
            {point && active !== undefined && <Line x1={point.x} x2={point.x} y1={padTop} y2={height} stroke={color.borderStrong} strokeWidth={1} />}
            {point && progress >= 1 && <Circle cx={point.x} cy={point.y} r={5} fill={color.surface} stroke={tint} strokeWidth={2.5} />}
          </Svg>
        )}
        {!compact && width > 0 && ticks.map(tick => (
          <Text key={tick} numberOfLines={1} style={[styles.axis, { top: y(tick) - 8 }]}>{formatAxis(tick)}</Text>
        ))}
        {point && active !== undefined && (
          <View pointerEvents="none" style={[styles.reading, { left: readingLeft, top: point.y > height / 2 ? 0 : height - 52 }]}>
            <Text style={styles.readingDate}>{formatDate(dates[current], true)}</Text>
            <Text style={styles.readingValue}>{formatValue(values[current])}</Text>
          </View>
        )}
      </View>
      {!compact && dateIndexes.length > 0 && (
        <View style={[styles.dates, { marginLeft: left }]}>
          {dateIndexes.map((index, position) => (
            <Text key={`${index}-${position}`} numberOfLines={1}
              style={[styles.date, { textAlign: position === 0 ? 'left' : position === dateIndexes.length - 1 ? 'right' : 'center' }]}>
              {formatDate(dates[index], false)}
            </Text>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  axis: { position: 'absolute', left: 0, width: axisWidth - 10, textAlign: 'right', fontFamily: font.medium, fontSize: 11, lineHeight: 16,
    color: color.textMuted, fontVariant: ['tabular-nums'] },
  reading: { position: 'absolute', width: 168, paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.row, backgroundColor: color.sheet,
    borderWidth: 1, borderColor: color.borderStrong, boxShadow: elevation.float, gap: 1 },
  readingDate: { fontFamily: font.medium, fontSize: 11.5, color: color.textSecondary },
  readingValue: { fontFamily: font.semibold, fontSize: 15, color: color.text, fontVariant: ['tabular-nums'] },
  dates: { flexDirection: 'row', justifyContent: 'space-between' },
  date: { flex: 1, fontFamily: font.regular, fontSize: 11, color: color.textMuted },
});
