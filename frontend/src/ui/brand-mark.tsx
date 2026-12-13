import { View } from 'react-native';

import { color } from './theme';

/** The Quadra mark: a rounded square with three squares and one accent dot (a 2 × 2 grid, like the categories). */
export function BrandMark({ size = 30 }: { size?: number }) {
  const unit = size / 30;
  const cell = (left: number, top: number, accent?: boolean) => ({
    position: 'absolute' as const, left: left * unit, top: top * unit, width: 7 * unit, height: 7 * unit,
    borderRadius: (accent ? 4 : 2) * unit, backgroundColor: accent ? color.accent : color.bg,
  });
  return (
    <View aria-hidden style={{ width: size, height: size, borderRadius: 9 * unit, backgroundColor: color.text }}>
      <View style={cell(7, 7)} />
      <View style={cell(16, 7)} />
      <View style={cell(7, 16)} />
      <View style={cell(16, 16, true)} />
    </View>
  );
}
