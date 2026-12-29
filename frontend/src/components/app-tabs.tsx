import { GlassContainer, GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import type { Href } from 'expo-router';
import { NativeTabs } from 'expo-router/native-tabs';
import type { SFSymbol } from 'expo-symbols';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SourceMenu } from '@/components/source-menu';
import { useReduceTransparency } from '@/components/tab-bar-background';
import { defaultSource } from '@/features/sources/registry';
import { useLanguage } from '@/i18n/use-language';
import { useLayout } from '@/ui/components';
import { haptic } from '@/ui/haptics';
import { Icon, icons } from '@/ui/icon';
import { prefersReducedMotion } from '@/ui/overlay';
import { tabSections } from '@/ui/navigation/sections';
import type { SectionId } from '@/ui/navigation/sections';
import { color, elevation, font, radius, scheme, withAlpha } from '@/ui/theme';

/**
 * iPhone and Android: the system tab bar (Liquid Glass on iOS 26, Material 3 on Android) with the + floating above it.
 * The Web keeps its own bar (app-tabs.web.tsx).
 */
const tabSFSymbols: Partial<Record<SectionId, { default: SFSymbol; selected: SFSymbol }>> = {
  categories: { default: 'square.grid.2x2', selected: 'square.grid.2x2.fill' },
  accounts: { default: 'wallet.bifold', selected: 'wallet.bifold.fill' },
  movements: { default: 'list.bullet.rectangle', selected: 'list.bullet.rectangle.fill' },
  analysis: { default: 'chart.pie', selected: 'chart.pie.fill' },
};

const FAB = 56;
const SECONDARY = 36;
/** Height of the system tab bar under the +, above the safe area, with some air. */
const BAR_CLEARANCE = Platform.OS === 'ios' ? 76 : 92;

const tabLabel = { fontFamily: font.semibold, fontSize: 11 };

export default function AppTabs() {
  const { t } = useLanguage();
  const { desktop } = useLayout();

  return (
    <View style={styles.tabs}>
      <NativeTabs
        hidden={desktop}
        tintColor={color.accent}
        iconColor={Platform.OS === 'android' ? { default: color.textSecondary, selected: color.onSelected } : color.textSecondary}
        backgroundColor={Platform.OS === 'android' ? color.surface : undefined}
        blurEffect={scheme === 'light' ? 'systemChromeMaterialLight' : 'systemChromeMaterialDark'}
        minimizeBehavior="onScrollDown"
        indicatorColor={color.selected}
        rippleColor={withAlpha(color.accent, 0.16)}
        labelVisibilityMode="labeled"
        backBehavior="initialRoute"
        tabBarRespectsIMEInsets
        labelStyle={{ default: { ...tabLabel, color: color.textSecondary }, selected: { ...tabLabel, color: color.text } }}>
        {tabSections.map(section => (
          <NativeTabs.Trigger key={section.id} name={section.tab!}>
            <NativeTabs.Trigger.Icon sf={tabSFSymbols[section.id]} md={icons[section.icon].android} />
            <NativeTabs.Trigger.Label>{t(section.label)}</NativeTabs.Trigger.Label>
          </NativeTabs.Trigger>
        ))}
      </NativeTabs>
      {!desktop && <AddButton />}
    </View>
  );
}

/** The + in the bottom right corner: a tap adds an expense, a long press or the small button above lists every way. */
function AddButton() {
  const { t } = useLanguage();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const reduceTransparency = useReduceTransparency();
  const [menu, setMenu] = useState(false);
  const liquidGlass = Platform.OS === 'ios' && isLiquidGlassAvailable() && isGlassEffectAPIAvailable() && !reduceTransparency;
  const android = Platform.OS === 'android';

  function openMenu() {
    haptic.select();
    setMenu(true);
  }

  const add = (
    <Pressable accessibilityRole="button" accessibilityLabel={t('Nuova spesa')} accessibilityHint={t('Tieni premuto per altri modi di aggiungere')}
      onPress={() => { haptic.tap(); router.push(defaultSource.route as Href); }} onLongPress={openMenu} delayLongPress={350}
      android_ripple={android ? { color: withAlpha(color.onAccent, 0.24), foreground: true } : undefined}
      style={({ pressed }) => [styles.plus, android && styles.plusAndroid, !android && !liquidGlass && styles.shadow,
        pressed && !android && !liquidGlass && !prefersReducedMotion() && styles.pressed]}>
      {!liquidGlass && (
        <LinearGradient colors={[color.accentFrom, color.accentTo]} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }} style={StyleSheet.absoluteFill} />
      )}
      <View style={menu && styles.rotated}><Icon name="plus" size={28} tint={color.onAccent} /></View>
    </Pressable>
  );
  const more = (
    <Pressable accessibilityRole="button" accessibilityLabel={t('Altri modi di aggiungere')} onPress={openMenu} hitSlop={4}
      android_ripple={android ? { color: withAlpha(color.text, 0.16), foreground: true } : undefined}
      style={({ pressed }) => [styles.secondary, !liquidGlass && styles.secondarySolid, android && styles.secondaryAndroid,
        pressed && !android && !liquidGlass && !prefersReducedMotion() && styles.pressed]}>
      <Icon name="chevronDown" size={14} tint={color.text} />
    </Pressable>
  );

  return (
    <>
      <View pointerEvents="box-none" style={[styles.stack, { bottom: Math.max(insets.bottom, 12) + BAR_CLEARANCE }]}>
        {liquidGlass ? (
          // The two glass shapes merge softly while they are close.
          <GlassContainer spacing={8} style={styles.glassStack}>
            <GlassView isInteractive glassEffectStyle="regular" colorScheme={scheme} style={styles.glassSecondary}>{more}</GlassView>
            <GlassView isInteractive glassEffectStyle="regular" tintColor={color.accent} colorScheme={scheme} style={styles.glassPlus}>{add}</GlassView>
          </GlassContainer>
        ) : (
          <>
            {more}
            {add}
          </>
        )}
      </View>
      <SourceMenu visible={menu} onClose={() => setMenu(false)} />
    </>
  );
}

const styles = StyleSheet.create({
  tabs: { flex: 1, backgroundColor: color.bg },
  stack: { position: 'absolute', right: 16, width: FAB, alignItems: 'center', gap: 8 },
  glassStack: { alignItems: 'center', gap: 8 },
  glassPlus: { width: FAB, height: FAB, borderRadius: radius.round },
  glassSecondary: { width: SECONDARY, height: SECONDARY, borderRadius: radius.round },
  plus: { width: FAB, height: FAB, borderRadius: radius.round, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  /** Android draws the elevation shadow only for a view with a background. */
  plusAndroid: { borderRadius: 16, backgroundColor: color.accentTo, elevation: 6 },
  shadow: { boxShadow: elevation.accent },
  secondary: { width: SECONDARY, height: SECONDARY, borderRadius: radius.round, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  secondarySolid: { backgroundColor: color.surfacePressed, borderWidth: 1, borderColor: color.borderStrong },
  secondaryAndroid: { borderRadius: 12, elevation: 3 },
  pressed: { transform: [{ scale: 0.94 }] },
  rotated: { transform: [{ rotate: '45deg' }] },
});
