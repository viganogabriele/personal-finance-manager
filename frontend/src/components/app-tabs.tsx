import { LinearGradient } from 'expo-linear-gradient';
import { Link } from 'expo-router';
import { TabList, TabSlot, TabTrigger, Tabs } from 'expo-router/ui';
import type { TabTriggerSlotProps } from 'expo-router/ui';
import type { ComponentProps } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useLanguage } from '@/i18n/use-language';
import { useLayout } from '@/ui/components';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icon';
import { color, font, radius, size } from '@/ui/theme';

const items = [
  { href: '/', name: 'index', title: 'Categorie', icon: 'grid' },
  { href: '/accounts', name: 'accounts', title: 'Conti', icon: 'wallet' },
  { href: '/movements', name: 'movements', title: 'Movimenti', icon: 'list' },
  { href: '/analysis', name: 'analysis', title: 'Analisi', icon: 'chart' },
  { href: '/commitments', name: 'commitments', title: 'Impegni', icon: 'commitments' },
] as const;

const newMovement = { pathname: '/movement', params: { origin: 'tabs' } } as const;

// expo-router only reads the tab triggers when <TabList> is a direct child of <Tabs> (it does not look inside other
// views), so the floating bar and the + button are positioned absolutely instead of being wrapped in a container.
const BAR_MAX_WIDTH = 288;
const FAB_SIZE = size.fab;
const GAP = 10;
const SIDE = 12;

export default function AppTabs() {
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { desktop } = useLayout();
  const bottom = Math.max(insets.bottom, 12);
  // The static Web build can report a zero width before hydration: fall back to a phone-sized bar.
  const barWidth = width > 0 ? Math.min(BAR_MAX_WIDTH, width - SIDE * 2 - GAP - FAB_SIZE) : BAR_MAX_WIDTH;
  const left = Math.max(SIDE, (width - (barWidth + GAP + FAB_SIZE)) / 2);

  return (
    <Tabs style={styles.tabs}>
      <TabSlot style={styles.slot} />
      <TabList nativeID="quadra-tabbar" style={[styles.bar, { bottom, left, width: barWidth }, desktop && styles.hidden]}>
        {items.map(({ name, href, title, icon }) => (
          <TabTrigger key={name} name={name} href={href} asChild>
            <TabButton label={t(title)} icon={icon} />
          </TabTrigger>
        ))}
      </TabList>
      <View nativeID="quadra-fab" pointerEvents="box-none" style={[styles.fabWrap, { bottom, left: left + barWidth + GAP }, desktop && styles.hidden]}>
        <Link href={newMovement} asChild>
          <Pressable accessibilityRole="link" accessibilityLabel={t('Nuova spesa')} style={styles.fab}>
            <LinearGradient colors={[color.accentFrom, color.accentTo]} style={StyleSheet.absoluteFill} />
            <Icon name="plus" size={26} tint={color.white} />
          </Pressable>
        </Link>
      </View>
    </Tabs>
  );
}

type ButtonProps = Omit<TabTriggerSlotProps, 'ref' | 'children'> & Pick<ComponentProps<typeof Pressable>, 'ref'> & {
  label: string;
  icon: IconName;
};

function TabButton({ label, icon, isFocused, ...props }: ButtonProps) {
  return (
    <Pressable {...props} accessibilityRole={Platform.OS === 'web' ? 'link' : 'tab'} accessibilityLabel={label}
      accessibilityState={{ selected: isFocused }} aria-current={isFocused ? 'page' : undefined}
      style={({ pressed }) => [styles.tab, pressed && { opacity: 0.7 }]}>
      <View style={[styles.tabIcon, isFocused && styles.tabIconActive]}>
        <Icon name={icon} size={20} tint={isFocused ? color.black : color.textSecondary} />
        <Text numberOfLines={1} style={[styles.tabLabel, isFocused && { color: color.black }]}>{label}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tabs: { flex: 1, backgroundColor: color.bg },
  slot: { flex: 1 },
  hidden: { display: 'none' },
  fabWrap: { position: 'absolute', width: FAB_SIZE, height: FAB_SIZE },
  bar: { position: 'absolute', height: FAB_SIZE, flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(24,24,24,0.96)', borderRadius: radius.pill,
    paddingHorizontal: 5, borderWidth: 1, borderColor: color.border, boxShadow: '0px 10px 30px rgba(0,0,0,0.55)' },
  tab: { flex: 1, height: 52, alignItems: 'center', justifyContent: 'center' },
  tabIcon: { width: '100%', height: 50, borderRadius: 18, alignItems: 'center', justifyContent: 'center', gap: 2 },
  tabIconActive: { backgroundColor: color.white },
  tabLabel: { fontFamily: font.semibold, fontSize: 9.5, color: color.textSecondary },
  fab: { width: FAB_SIZE, height: FAB_SIZE, borderRadius: radius.pill, overflow: 'hidden', alignItems: 'center', justifyContent: 'center',
    boxShadow: '0px 10px 28px rgba(229,72,77,0.35)' },
});
