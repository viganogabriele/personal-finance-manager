import { BlurView } from 'expo-blur';
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, View } from 'react-native';

import { color, scheme } from '@/ui/theme';

/** iPhone setting "Riduci trasparenza", kept up to date; always false elsewhere. */
export function useReduceTransparency() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceTransparencyEnabled?.().then(value => { if (active) setReduce(value); }).catch(() => undefined);
    const subscription = AccessibilityInfo.addEventListener?.('reduceTransparencyChanged', setReduce);
    return () => { active = false; subscription?.remove(); };
  }, []);
  return reduce;
}

/**
 * The only blurred surface of the app (DESIGN.md → Regola del vetro): Liquid Glass on iOS 26, a system blur on older
 * iPhones and with reduced transparency, an opaque bar on Android (its blur is experimental and costly).
 */
export function TabBarBackground() {
  const reduceTransparency = useReduceTransparency();
  if (Platform.OS === 'ios' && isLiquidGlassAvailable() && isGlassEffectAPIAvailable() && !reduceTransparency) {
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
