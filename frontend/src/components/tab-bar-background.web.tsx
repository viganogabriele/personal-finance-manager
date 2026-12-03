import { StyleSheet, View } from 'react-native';
import type { ViewStyle } from 'react-native';

import { color } from '@/ui/theme';

/** Web: the browser's backdrop blur under a translucent fill (DESIGN.md → Regola del vetro). */
const glass = { backgroundColor: color.tabBar, backdropFilter: 'blur(22px) saturate(1.6)', WebkitBackdropFilter: 'blur(22px) saturate(1.6)' } as ViewStyle;

export function TabBarBackground() {
  return <View style={[StyleSheet.absoluteFill, glass]} />;
}
