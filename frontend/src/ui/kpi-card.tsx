import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import type { ExactMoney, Money } from '@/domain/ledger/money';
import { useLanguage } from '@/i18n/use-language';

import { amountParts } from './format';
import { Icon } from './icon';
import type { IconName } from './icon';
import { prefersReducedMotion } from './overlay';
import { font, kpiGradients, kpiInk, radius, space } from './theme';
import type { KpiKind } from './theme';

/**
 * The little chart of squares at the bottom of a gradient KPI card (DESIGN.md → KpiCard). Either columns (one value
 * per column between 0 and 1, the column lights up to that height) or a fill (the first `fill` share of the squares).
 */
export type KpiTiles = { columns: readonly number[] } | { fill: number };

const tileRows = 4;
const tileColumns = 14;

function Tiles({ tiles }: { tiles: KpiTiles }) {
  const columns = 'columns' in tiles ? tiles.columns.slice(-tileColumns) : Array.from({ length: tileColumns }, () => 0);
  const lit = (row: number, column: number) => {
    if ('fill' in tiles) {
      // Fills column by column, left to right, like a gauge.
      const index = column * tileRows + (tileRows - 1 - row);
      return index < Math.round(Math.max(0, Math.min(1, tiles.fill)) * tileRows * tileColumns);
    }
    const value = Math.max(0, Math.min(1, columns[column] ?? 0));
    const height = value > 0 ? Math.max(1, Math.round(value * tileRows)) : 0;
    return tileRows - row <= height;
  };
  return (
    <View aria-hidden style={styles.tiles}>
      {Array.from({ length: tileColumns }, (_, column) => (
        <View key={column} style={styles.tileColumn}>
          {Array.from({ length: tileRows }, (_, row) => (
            <View key={row} style={[styles.tile, { opacity: lit(row, column) ? 0.85 : 0.14 }]} />
          ))}
        </View>
      ))}
    </View>
  );
}

/**
 * Gradient KPI card (from direction B): opaque, radius 30, 1 px white border at 18 %, icon in a white pill,
 * a large figure, a pill with the change and a chart of squares. Use at most three per screen, only on Analisi and Conti.
 */
export function GradientKpiCard({ kind, icon, label, value, delta, tiles, onPress, accessibilityLabel, style }: {
  kind: KpiKind;
  icon: IconName;
  label: string;
  /** The figure: a <KpiAmount> or a short text. */
  value: ReactNode;
  /** Short text in the pill under the figure. */
  delta?: ReactNode;
  tiles?: KpiTiles;
  onPress?: () => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const body = (
    <>
      <LinearGradient colors={kpiGradients[kind]} locations={[0, 0.45, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill} />
      <View style={styles.head}>
        <View style={styles.iconPill}><Icon name={icon} size={17} tint={kpiInk.text} /></View>
        <Text numberOfLines={1} style={styles.label}>{label}</Text>
        {onPress && <View style={styles.go}><Icon name="forward" size={13} tint={kpiInk.text} /></View>}
      </View>
      <View style={styles.value}>{value}</View>
      {delta ? <View style={styles.delta}>{typeof delta === 'string' ? <Text numberOfLines={1} style={styles.deltaText}>{delta}</Text> : delta}</View> : null}
      {tiles && <Tiles tiles={tiles} />}
    </>
  );
  if (onPress) {
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label} onPress={onPress}
        style={({ pressed }) => [styles.card, style, pressed && !prefersReducedMotion() && { transform: [{ scale: 0.98 }] }]}>
        {body}
      </Pressable>
    );
  }
  return <View accessible accessibilityLabel={accessibilityLabel} style={[styles.card, style]}>{body}</View>;
}

/** The figure of a gradient KPI card: thin white digits, decimals and unit smaller and softer (DESIGN.md → Amount). */
export function KpiAmount({ value, size = 34, signed }: { value: Money | ExactMoney; size?: number; signed?: boolean }) {
  const { language } = useLanguage();
  const { sign, main, fraction } = amountParts(value, language, signed);
  return (
    <Text accessibilityLabel={`${sign}${main}${fraction}`} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}
      style={[styles.figure, { fontSize: size, lineHeight: Math.ceil(size * 1.25), letterSpacing: -0.03 * size }]}>
      {sign}{main}<Text style={{ color: kpiInk.textSecondary, fontSize: Math.round(size * 0.62) }}>{fraction}</Text>
    </Text>
  );
}

/** Text inside the pill of a gradient KPI card, when the pill holds more than plain text. */
export const kpiDeltaTextStyle = { fontFamily: font.semibold, fontSize: 12.5, color: kpiInk.text } as const;

const styles = StyleSheet.create({
  card: { borderRadius: 30, borderWidth: 1, borderColor: kpiInk.border, padding: 18, paddingBottom: 16, overflow: 'hidden', minHeight: 176,
    gap: space.sm },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  iconPill: { width: 30, height: 30, borderRadius: 10, backgroundColor: kpiInk.pill, alignItems: 'center', justifyContent: 'center' },
  label: { flex: 1, fontFamily: font.semibold, fontSize: 14, color: kpiInk.text },
  go: { width: 28, height: 28, borderRadius: radius.round, backgroundColor: kpiInk.pill, alignItems: 'center', justifyContent: 'center' },
  value: { marginTop: 4 },
  delta: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 26, paddingHorizontal: 10, borderRadius: radius.pill,
    backgroundColor: kpiInk.pill, maxWidth: '100%' },
  deltaText: kpiDeltaTextStyle,
  figure: { fontFamily: font.light, color: kpiInk.text, fontVariant: ['tabular-nums'] },
  tiles: { marginTop: 'auto', paddingTop: space.sm, flexDirection: 'row', justifyContent: 'space-between', gap: 3 },
  tileColumn: { flex: 1, maxWidth: 11, gap: 3 },
  tile: { aspectRatio: 1, borderRadius: 3, backgroundColor: kpiInk.tile },
});
