import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import type { Href } from 'expo-router';
import { TabList, TabSlot, TabTrigger, Tabs } from 'expo-router/ui';
import type { TabTriggerSlotProps } from 'expo-router/ui';
import { useState } from 'react';
import type { ComponentProps } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SourceMenu } from '@/components/source-menu';
import { TabBarBackground } from '@/components/tab-bar-background';
import { defaultSource } from '@/features/sources/registry';
import { useLanguage } from '@/i18n/use-language';
import { useLayout } from '@/ui/components';
import { haptic } from '@/ui/haptics';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icon';
import { prefersReducedMotion } from '@/ui/overlay';
import { sections, tabSections } from '@/ui/navigation/sections';
import { color, elevation, font, radius, size } from '@/ui/theme';

// expo-router only reads the tab triggers when <TabList> is a direct child of <Tabs> (it does not look inside other
// views: on iPhone the tabs would disappear), so the bar background and the + are absolutely positioned siblings.
const SIDE = 14;
const BAR_HEIGHT = size.tab;
const MAX_WIDTH = 520;
const PLUS = size.fab;
/** How far the + rises above the bar. */
const PLUS_RISE = 20;
const hiddenTabs = sections.filter(section => section.tab && section.mobile.kind !== 'tab');

export default function AppTabs() {
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const { desktop } = useLayout();
  const router = useRouter();
  const [menu, setMenu] = useState(false);
  // The static Web build can report a zero width before hydration: fall back to a phone-sized bar.
  const screen = windowWidth > 0 ? windowWidth : 390;
  const width = Math.min(MAX_WIDTH, screen - SIDE * 2);
  const left = (screen - width) / 2;
  const bottom = Math.max(insets.bottom - 8, SIDE);
  const frame = { bottom, left, width, height: BAR_HEIGHT };
  const [first, second, ...rest] = tabSections;

  function openMenu() {
    haptic.select();
    setMenu(true);
  }

  return (
    <Tabs style={styles.tabs}>
      <TabSlot style={styles.slot} />
      <View pointerEvents="none" style={[styles.barShadow, frame, desktop && styles.hidden]}>
        <View style={styles.barClip}><TabBarBackground /></View>
      </View>
      <TabList nativeID="quadra-tabbar" style={[styles.bar, frame, desktop && styles.hidden]}>
        {[first, second].map(section => (
          <TabTrigger key={section.id} name={section.tab!} href={section.href as Href} asChild>
            <TabButton label={t(section.label)} icon={section.icon} />
          </TabTrigger>
        ))}
        <View style={styles.plusSlot} />
        {rest.map(section => (
          <TabTrigger key={section.id} name={section.tab!} href={section.href as Href} asChild>
            <TabButton label={t(section.label)} icon={section.icon} />
          </TabTrigger>
        ))}
        {hiddenTabs.map(section => (
          <TabTrigger key={section.id} name={section.tab!} href={section.href as Href} style={styles.hidden} />
        ))}
      </TabList>
      <View nativeID="quadra-fab" pointerEvents="box-none"
        style={[styles.plusWrap, { bottom: bottom + BAR_HEIGHT + PLUS_RISE - PLUS, left: screen / 2 - PLUS / 2 }, desktop && styles.hidden]}>
        <Pressable accessibilityRole="link" accessibilityLabel={t('Nuova spesa')} accessibilityHint={t('Tieni premuto per altri modi di aggiungere')}
          onPress={() => { haptic.tap(); router.push(defaultSource.route as Href); }} onLongPress={openMenu} delayLongPress={350}
          style={({ pressed }) => [styles.plus, pressed && !prefersReducedMotion() && styles.pressed]}>
          <LinearGradient colors={[color.accentFrom, color.accentTo]} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }} style={StyleSheet.absoluteFill} />
          <View style={menu && styles.rotated}><Icon name="plus" size={28} tint={color.onAccent} /></View>
        </Pressable>
        {!menu && (
          <Pressable accessibilityRole="button" accessibilityLabel={t('Altri modi di aggiungere')} onPress={openMenu} hitSlop={10} style={styles.caret}>
            <Icon name="chevronDown" size={11} tint={color.text} />
          </Pressable>
        )}
      </View>
      <SourceMenu visible={menu} onClose={() => setMenu(false)} />
    </Tabs>
  );
}

type ButtonProps = Omit<TabTriggerSlotProps, 'ref' | 'children'> & Pick<ComponentProps<typeof Pressable>, 'ref'> & {
  label: string;
  icon: IconName;
};

function TabButton({ label, icon, isFocused, onPress, ...props }: ButtonProps) {
  return (
    <Pressable {...props} onPress={event => { if (!isFocused) haptic.select(); onPress?.(event); }}
      accessibilityRole={Platform.OS === 'web' ? 'link' : 'tab'} accessibilityLabel={label}
      accessibilityState={{ selected: isFocused }} aria-current={isFocused ? 'page' : undefined}
      style={({ pressed }) => [styles.tab, pressed && !prefersReducedMotion() && styles.pressed]}>
      <View style={[styles.tabIcon, isFocused && styles.tabIconActive]}>
        <Icon name={icon} size={21} tint={isFocused ? color.onSelected : color.textSecondary} />
      </View>
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} style={[styles.tabLabel, isFocused && styles.tabLabelActive]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tabs: { flex: 1, backgroundColor: color.bg },
  slot: { flex: 1 },
  hidden: { display: 'none' },
  barShadow: { position: 'absolute', borderRadius: radius.pill, boxShadow: elevation.float },
  barClip: { flex: 1, borderRadius: radius.pill, overflow: 'hidden', borderWidth: 1, borderColor: color.borderStrong },
  bar: { position: 'absolute', flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6 },
  plusSlot: { width: 84 },
  tab: { flex: 1, height: 60, alignItems: 'center', justifyContent: 'center', gap: 4 },
  pressed: { transform: [{ scale: 0.94 }] },
  tabIcon: { width: 44, height: 30, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  tabIconActive: { backgroundColor: color.selected },
  tabLabel: { alignSelf: 'stretch', textAlign: 'center', fontFamily: font.semibold, fontSize: 10.5, letterSpacing: 0.1, color: color.textSecondary },
  tabLabelActive: { color: color.text },
  plusWrap: { position: 'absolute', width: PLUS, height: PLUS },
  plus: { width: PLUS, height: PLUS, borderRadius: radius.round, overflow: 'hidden', alignItems: 'center', justifyContent: 'center',
    boxShadow: elevation.accent },
  rotated: { transform: [{ rotate: '45deg' }] },
  caret: { position: 'absolute', right: -3, bottom: -3, width: 22, height: 22, borderRadius: 11, backgroundColor: color.surfacePressed,
    borderWidth: 2, borderColor: color.bg, alignItems: 'center', justifyContent: 'center' },
});
