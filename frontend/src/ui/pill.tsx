import { StyleSheet, Text, View } from 'react-native';

import { color, font, radius, withAlpha } from './theme';

/** Small rounded label on a tinted background, with an optional round badge (a person's initial) in front. */
export function Pill({ label, tint, badge, badgeTint }: { label: string; tint: string; badge?: string; badgeTint?: string }) {
  return (
    <View style={[styles.pill, { backgroundColor: withAlpha(tint, 0.16) }]}>
      {!!badge && (
        <View style={[styles.badge, { backgroundColor: badgeTint ?? tint }]}>
          <Text style={styles.badgeText}>{badge}</Text>
        </View>
      )}
      <Text numberOfLines={1} style={[styles.label, { color: tint }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start', borderRadius: radius.round, paddingVertical: 2, paddingRight: 8, paddingLeft: 3 },
  badge: { width: 16, height: 16, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontFamily: font.bold, fontSize: 10, color: color.black },
  label: { fontFamily: font.semibold, fontSize: 11 },
});
