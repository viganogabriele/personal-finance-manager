import { useId, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg';

import { useLanguage } from '@/i18n/use-language';
import { color, font, radius, space } from '@/ui/theme';

export const balancePeriods = [
  { key: '1S', days: 7 },
  { key: '1M', days: 30 },
  { key: '6M', days: 182 },
  { key: '1A', days: 365 },
] as const;
export type BalancePeriod = (typeof balancePeriods)[number]['key'];

const width = 300;
const height = 120;

/** Balance line with a soft fill and the period chips (1S, 1M, 6M, 1A) under it. */
export function BalanceChart({ values, period, onPeriod, tint = color.blue }: {
  values: readonly number[];
  period: BalancePeriod;
  onPeriod: (period: BalancePeriod) => void;
  tint?: string;
}) {
  const { t } = useLanguage();
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const high = Math.max(...values);
  const low = Math.min(...values);
  const span = high - low;
  const y = (value: number) => span === 0 ? height / 2 : 8 + (height - 16) * ((high - value) / span);
  const points = values.map((value, index) => `${values.length < 2 ? 0 : (width * index) / (values.length - 1)} ${y(value)}`);
  const line = points.length ? `M ${points.join(' L ')}` : '';
  return (
    <View style={{ gap: space.md }}>
      <View accessible accessibilityRole="image" accessibilityLabel={t('Grafico del saldo del conto')}>
        <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
          <Defs>
            <LinearGradient id={`fill${id}`} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={tint} stopOpacity={0.35} />
              <Stop offset="1" stopColor={tint} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          {!!line && <Path d={`${line} L ${width} ${height} L 0 ${height} Z`} fill={`url(#fill${id})`} />}
          {!!line && <Path d={line} stroke={tint} strokeWidth={2.5} fill="none" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />}
        </Svg>
      </View>
      <View accessibilityRole="tablist" style={styles.periods}>
        {balancePeriods.map(item => (
          <Pressable key={item.key} accessibilityRole="tab" accessibilityState={{ selected: item.key === period }} onPress={() => onPeriod(item.key)}
            style={[styles.period, item.key === period && styles.periodSelected]}>
            <Text style={[styles.periodText, item.key === period && { color: color.black }]}>{item.key}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  periods: { flexDirection: 'row', justifyContent: 'center', gap: space.sm },
  period: { minWidth: 48, height: 32, borderRadius: radius.chip, alignItems: 'center', justifyContent: 'center', backgroundColor: color.surfaceRaised },
  periodSelected: { backgroundColor: color.white },
  periodText: { fontFamily: font.semibold, fontSize: 13, color: color.textSecondary },
});
