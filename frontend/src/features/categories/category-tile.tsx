import { useState } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { ExactMoney } from '@/domain/ledger/money';
import { Amount } from '@/ui/components';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icon';
import { color, elevation, font, kpiInk, radius, withAlpha } from '@/ui/theme';
import { prefersReducedMotion } from '@/ui/overlay';

import type { CategoryAppearance } from './appearance';

/** Height of one tile: circle, a name on up to two lines and the amount. Grids use it as their row height. */
export const tileHeight = 112;

/**
 * One category of the Categorie grid (DESIGN.md → CategoryTile): coloured circle, the name on up to two lines (never
 * cut, CAT-06) and the period's amount. `dashed` is for the action tiles (Nuova, Rimborso); `editing` adds the pencil
 * badge of the edit mode. Without `onPress` it is a static preview (the editor shows one while you type).
 */
export function CategoryTile({ label, look, amount, dashed, editing, muted, role = 'button', hint, onPress, onMove, moveLabels, style }: {
  label: string;
  look: CategoryAppearance;
  amount?: ExactMoney;
  dashed?: boolean;
  editing?: boolean;
  /** Archived categories in the edit mode: quieter circle. */
  muted?: boolean;
  role?: 'button' | 'link';
  hint?: string;
  onPress?: () => void;
  /** Screen-reader alternative to dragging: moves the tile one place back (-1) or forward (1). */
  onMove?: (delta: -1 | 1) => void;
  moveLabels?: { back: string; forward: string };
  style?: StyleProp<ViewStyle>;
}) {
  const [width, setWidth] = useState(0);
  // Long single words ("Abbigliamento") tighten slightly instead of breaking in the middle.
  const longest = Math.max(...label.split(/\s+/).map(word => word.length));
  const ideal = width ? (width - 4) / (longest * 0.56) : 12;
  const fontSize = width ? Math.max(11, Math.min(12, Math.floor(ideal * 2) / 2)) : 12;
  const tight = width > 0 && ideal < 11;
  const tint = muted ? color.textMuted : look.color;
  const body = (
    <>
      {/* Solid circle in the category's colour, the same colour as its slice of the donut: the two read as one legend. */}
      <View style={[styles.circle, dashed ? styles.dashed : { backgroundColor: muted ? withAlpha(tint, 0.18) : tint }]}>
        <Icon name={look.icon} size={22} tint={dashed || muted ? tint : kpiInk.text} />
        {editing && (
          <View style={styles.badge}>
            <Icon name="edit" size={10} tint={color.onSelected} />
          </View>
        )}
      </View>
      <Text numberOfLines={2} style={[styles.label, { fontSize, lineHeight: fontSize + 3 }, tight && { letterSpacing: -0.35 }, muted && { color: color.textSecondary }]}>
        {label || ' '}
      </Text>
      {amount && <Amount size={12.5} value={amount} />}
    </>
  );
  if (!onPress) {
    return <View onLayout={event => setWidth(event.nativeEvent.layout.width)} style={[styles.tile, style]}>{body}</View>;
  }
  return (
    <Pressable accessibilityRole={role} accessibilityLabel={label} accessibilityHint={hint} onPress={onPress}
      accessibilityActions={onMove && moveLabels ? [{ name: 'moveUp', label: moveLabels.back }, { name: 'moveDown', label: moveLabels.forward }] : undefined}
      onAccessibilityAction={onMove ? event => onMove(event.nativeEvent.actionName === 'moveUp' ? -1 : 1) : undefined}
      onLayout={event => setWidth(event.nativeEvent.layout.width)}
      style={({ pressed, hovered }) => [styles.tile, (pressed || hovered) && styles.tileHover, pressed && !prefersReducedMotion() && styles.tilePressed, style]}>
      {body}
    </Pressable>
  );
}

/** The action tiles' look: a dashed circle with a neutral icon. */
export function actionLook(icon: IconName, tint: string = color.textSecondary): CategoryAppearance {
  return { icon, color: tint };
}

const styles = StyleSheet.create({
  tile: { height: tileHeight, alignItems: 'center', gap: 3, paddingTop: 6, paddingHorizontal: 2, borderRadius: radius.inset },
  tileHover: { backgroundColor: color.surfaceRaised },
  tilePressed: { transform: [{ scale: 0.97 }] },
  circle: { width: 48, height: 48, borderRadius: radius.round, justifyContent: 'center', alignItems: 'center', marginBottom: 2 },
  dashed: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: color.borderStrong },
  badge: { position: 'absolute', top: -3, right: -5, width: 20, height: 20, borderRadius: radius.round, backgroundColor: color.selected,
    alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: color.surface, boxShadow: elevation.card },
  label: { fontFamily: font.medium, fontSize: 12, lineHeight: 15, color: color.text, textAlign: 'center', alignSelf: 'stretch' },
});
