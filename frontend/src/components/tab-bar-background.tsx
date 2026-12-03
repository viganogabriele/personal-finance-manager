import { BlurView } from 'expo-blur';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { Platform, StyleSheet, View } from 'react-native';

import { color, scheme } from '@/ui/theme';

/**
 * The only blurred surface of the app (DESIGN.md → Regola del vetro): Liquid Glass on iOS 26, a system blur on older
 * iPhones, an opaque bar on Android (its blur is experimental and costly).
 */
export function TabBarBackground() {
  if (Platform.OS === 'ios' && isLiquidGlassAvailable()) {
    return <GlassView glassEffectStyle="regular" colorScheme={scheme} style={StyleSheet.absoluteFill} />;
  }
  if (Platform.OS === 'ios') {
    return (
      <>
        <BlurView intensity={60} tint={scheme === 'light' ? 'systemChromeMaterialLight' : 'systemChromeMaterialDark'} style={StyleSheet.absoluteFill} />
        <View style={[StyleSheet.absoluteFill, { backgroundColor: color.tabBar, opacity: 0.6 }]} />
      </>
    );
  }
  return <View style={[StyleSheet.absoluteFill, { backgroundColor: color.surfaceRaised }]} />;
}
