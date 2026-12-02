import type { ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, G, Path } from 'react-native-svg';

import { color, font, withAlpha } from './theme';

/**
 * On the Web react-native-svg turns `onPress` into React Native responder props on the raw <path>/<circle>, which
 * React DOM rejects ("Unknown event handler property onResponderTerminate"). A plain click is enough there; `onPress`
 * must be exactly null, otherwise react-native-svg overwrites `onClick` with it.
 */
function slicePress(handler: (() => void) | undefined) {
  if (!handler) return {};
  return (Platform.OS === 'web' ? { onClick: handler, onPress: null } : { onPress: handler }) as { onPress?: () => void };
}

export type DonutSlice = { key: string; value: number; color: string };

function arcPath(cx: number, cy: number, r: number, start: number, end: number) {
  const point = (angle: number) => [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
  const [sx, sy] = point(start);
  const [ex, ey] = point(end);
  const large = end - start > Math.PI ? 1 : 0;
  return `M ${sx} ${sy} A ${r} ${r} 0 ${large} 1 ${ex} ${ey}`;
}

/** Ring chart with rounded, slightly separated segments and free content in the middle. */
export function Donut({ slices, size = 220, thickness = 22, selected, onSelect, children, label }: {
  slices: DonutSlice[];
  size?: number;
  thickness?: number;
  selected?: string;
  onSelect?: (key: string) => void;
  children?: ReactNode;
  label: string;
}) {
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  const r = (size - thickness) / 2;
  const c = size / 2;
  const gap = slices.length > 1 ? Math.min(0.06, 6 / r) : 0;
  let angle = -Math.PI / 2;
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label} style={{ width: size, height: size }}>
      <Svg width={size} height={size}>
        <Circle cx={c} cy={c} r={r} stroke={color.surfaceRaised} strokeWidth={thickness} fill="none" />
        <G>
          {total > 0 && slices.map(slice => {
            const sweep = (slice.value / total) * Math.PI * 2;
            const start = angle + gap / 2;
            const end = angle + sweep - gap / 2;
            angle += sweep;
            if (sweep >= Math.PI * 2 - 0.0001) {
              return <Circle key={slice.key} cx={c} cy={c} r={r} stroke={slice.color} strokeWidth={thickness} fill="none"
                {...slicePress(onSelect ? () => onSelect(slice.key) : undefined)} />;
            }
            if (end <= start) return null;
            const dim = selected && selected !== slice.key;
            return (
              <Path key={slice.key} d={arcPath(c, c, r, start, end)} stroke={dim ? withAlpha(slice.color, 0.25) : slice.color}
                strokeWidth={selected === slice.key ? thickness + 6 : thickness} strokeLinecap="butt" fill="none"
                {...slicePress(onSelect ? () => onSelect(slice.key) : undefined)} />
            );
          })}
        </G>
      </Svg>
      <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, styles.center]}>{children}</View>
    </View>
  );
}

export function Ring({ value, size = 44, thickness = 5, tint = color.blue, children }: {
  value: number;
  size?: number;
  thickness?: number;
  tint?: string;
  children?: ReactNode;
}) {
  const r = (size - thickness) / 2;
  const c = size / 2;
  const ratio = Math.max(0, Math.min(1, value));
  const circumference = 2 * Math.PI * r;
  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size}>
        <Circle cx={c} cy={c} r={r} stroke={color.surfacePressed} strokeWidth={thickness} fill="none" />
        <Circle cx={c} cy={c} r={r} stroke={tint} strokeWidth={thickness} fill="none" strokeLinecap="round"
          strokeDasharray={`${circumference * ratio} ${circumference}`} transform={`rotate(-90 ${c} ${c})`} />
      </Svg>
      <View style={[StyleSheet.absoluteFill, styles.center]}>{children}</View>
    </View>
  );
}

export type BarPoint = { key: string; label?: string; primary: number; secondary?: number };

/** Thin vertical bars (one per day or month). Primary = uscite (rosso), secondary = entrate (verde), side by side. */
export function Bars({ points, height = 150, onSelect, selected, primaryColor = color.negative, secondaryColor = color.positive, axis }: {
  points: BarPoint[];
  height?: number;
  onSelect?: (key: string) => void;
  selected?: string;
  primaryColor?: string;
  secondaryColor?: string;
  axis?: (value: number) => string;
}) {
  const max = Math.max(1, ...points.map(point => Math.max(point.primary, point.secondary ?? 0)));
  const dense = points.length > 16;
  return (
    <View style={{ gap: 8 }}>
      <View style={[styles.bars, { height }]}>
        {axis && (
          <View style={styles.axis} pointerEvents="none">
            {[1, 0.5, 0].map(step => (
              <View key={step} style={styles.axisRow}>
                <Text style={styles.axisValue} numberOfLines={1}>{axis(max * step)}</Text>
                <View style={styles.axisLine} />
              </View>
            ))}
          </View>
        )}
        <View style={[styles.barArea, axis && { marginLeft: 48 }]}>
          {points.map(point => {
            const active = selected === point.key;
            const dim = selected && !active;
            return (
              <Pressable key={point.key} disabled={!onSelect} onPress={() => onSelect?.(point.key)} accessibilityLabel={point.label}
                style={[styles.barSlot, { gap: dense ? 1 : 3 }]}>
                {point.secondary !== undefined && (
                  <View style={[styles.bar, { height: Math.max(point.secondary > 0 ? 3 : 0, (point.secondary / max) * (height - 4)),
                    backgroundColor: secondaryColor, opacity: dim ? 0.35 : 1 }]} />
                )}
                <View style={[styles.bar, { height: Math.max(point.primary > 0 ? 3 : 0, (point.primary / max) * (height - 4)),
                  backgroundColor: primaryColor, opacity: dim ? 0.35 : 1 }]} />
              </Pressable>
            );
          })}
        </View>
      </View>
      <View style={[styles.labels, axis && { marginLeft: 48 }]}>
        {(dense ? points.filter((_, index) => index % 7 === 0 || index === points.length - 1) : points).map(point => (
          <Text key={point.key} style={[styles.axisText, dense ? styles.denseLabel : styles.label]} numberOfLines={1}>{point.label ?? ''}</Text>
        ))}
      </View>
    </View>
  );
}

/** Seven tiny bars for stat cards. */
export function MiniBars({ values, tint = color.blue, width = 76, height = 30 }: { values: number[]; tint?: string; width?: number; height?: number }) {
  const min = Math.min(...values);
  const max = Math.max(...values);
  return (
    <View aria-hidden style={{ width, height, flexDirection: 'row', alignItems: 'flex-end', gap: 2 }}>
      {values.map((value, index) => (
        <View key={index} style={{ flex: 1, borderRadius: 2, backgroundColor: index === values.length - 1 ? tint : withAlpha(tint, 0.55),
          height: max === min ? height * 0.5 : 4 + (height - 4) * ((value - min) / (max - min)) }} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  bars: { position: 'relative' },
  barArea: { flex: 1, flexDirection: 'row', alignItems: 'flex-end', gap: 3 },
  barSlot: { flex: 1, height: '100%', flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center' },
  bar: { flex: 1, maxWidth: 12, borderRadius: 3 },
  axis: { ...StyleSheet.absoluteFill, justifyContent: 'space-between' },
  axisRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  axisLine: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: color.border },
  axisValue: { fontFamily: font.regular, fontSize: 10, color: color.textMuted, width: 44 },
  axisText: { fontFamily: font.regular, fontSize: 10, color: color.textMuted, width: 28 },
  labels: { flexDirection: 'row', gap: 3, justifyContent: 'space-between' },
  denseLabel: { width: undefined, minWidth: 14, textAlign: 'center' },
  label: { flex: 1, width: undefined, textAlign: 'center', fontSize: 10 },
});
