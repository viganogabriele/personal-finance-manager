import { LinearGradient } from 'expo-linear-gradient';
import { Link } from 'expo-router';
import type { Href } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icon';
import { font, kpiGradients, kpiInk, space } from '@/ui/theme';

/**
 * Gradient KPI card (DESIGN.md → KpiCard, variant "Gradiente"): radius 30, icon in a white pill, a big figure,
 * a change pill and a small chart of squares. `tiles` are 0..1 per column; "rise" fills columns from the bottom,
 * "wave" lights one square per column.
 */
export function GradientKpi({ kind, icon, label, value, delta, tiles, style: shape = 'rise', href, accessibilityLabel, compact }: {
  kind: keyof typeof kpiGradients;
  icon: IconName;
  label: string;
  value: ReactNode;
  delta?: ReactNode;
  tiles: readonly number[];
  style?: 'rise' | 'wave';
  href?: Href;
  accessibilityLabel?: string;
  /** Lower card for a side column (the figure and the squares stay). */
  compact?: boolean;
}) {
  const rows = 4;
  const body = (
    <View style={[styles.card, compact && { minHeight: 150 }]}>
      <LinearGradient colors={kpiGradients[kind]} locations={[0, 0.45, 1]} start={{ x: 0, y: 0 }} end={{ x: 0.8, y: 1 }} style={StyleSheet.absoluteFill} />
      <View style={styles.head}>
        <View style={styles.icon}><Icon name={icon} size={16} tint={kpiInk.text} /></View>
        <Text numberOfLines={1} style={styles.label}>{label}</Text>
        {href && <View style={styles.go}><Icon name="forward" size={14} tint={kpiInk.text} /></View>}
      </View>
      <View style={{ marginTop: space.md }}>{value}</View>
      {!!delta && <View style={styles.delta}>{typeof delta === 'string' ? <Text numberOfLines={1} style={styles.deltaText}>{delta}</Text> : delta}</View>}
      <View aria-hidden style={styles.tiles}>
        {tiles.map((level, column) => {
          const lit = Math.max(0, Math.min(rows, Math.round(level * rows)));
          return (
            <View key={column} style={styles.column}>
              {Array.from({ length: rows }, (_, row) => {
                const fromBottom = rows - row;
                const on = shape === 'rise' ? fromBottom <= Math.max(1, lit) : fromBottom === Math.max(1, lit);
                return <View key={row} style={[styles.tile, { backgroundColor: on ? kpiInk.text : kpiInk.border }]} />;
              })}
            </View>
          );
        })}
      </View>
    </View>
  );
  if (href) return <Link href={href} asChild><Pressable accessibilityRole="link" accessibilityLabel={accessibilityLabel ?? label} style={styles.wrap}>{body}</Pressable></Link>;
  return <View accessible accessibilityLabel={accessibilityLabel} style={styles.wrap}>{body}</View>;
}

/** Text styles for the figures inside a gradient card. */
export const kpiText = StyleSheet.create({
  value: { color: kpiInk.text },
  dim: { color: kpiInk.textSecondary },
  delta: { fontFamily: font.semibold, fontSize: 12.5, color: kpiInk.text },
});

const styles = StyleSheet.create({
  wrap: { flexGrow: 1, flexBasis: 150, minWidth: 0 },
  card: { borderRadius: 30, borderWidth: 1, borderColor: kpiInk.border, padding: 18, paddingBottom: 16, overflow: 'hidden', minHeight: 176 },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  icon: { width: 30, height: 30, borderRadius: 10, backgroundColor: kpiInk.pill, alignItems: 'center', justifyContent: 'center' },
  label: { flex: 1, fontFamily: font.semibold, fontSize: 14, color: kpiInk.text },
  go: { width: 28, height: 28, borderRadius: 14, backgroundColor: kpiInk.pill, alignItems: 'center', justifyContent: 'center' },
  delta: { marginTop: space.sm, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 4, height: 26, paddingHorizontal: 10,
    borderRadius: 999, backgroundColor: kpiInk.pill, maxWidth: '100%' },
  deltaText: { fontFamily: font.semibold, fontSize: 12.5, color: kpiInk.text },
  tiles: { marginTop: 'auto', paddingTop: space.md, flexDirection: 'row', justifyContent: 'space-between', gap: 3 },
  column: { flex: 1, maxWidth: 10, gap: 3 },
  tile: { aspectRatio: 1, borderRadius: 2 },
});
