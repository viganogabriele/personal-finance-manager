import { LinearGradient } from 'expo-linear-gradient';
import { Link } from 'expo-router';
import { TabList, TabSlot, TabTrigger, Tabs } from 'expo-router/ui';
import type { TabTriggerSlotProps } from 'expo-router/ui';
import type { ComponentProps } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useLanguage } from '@/i18n/use-language';
import { useLayout } from '@/ui/components';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icon';
import { color } from '@/ui/theme';

const items = [
  { href: '/', name: 'home', title: 'Home', icon: 'home' },
  { href: '/movements', name: 'movements', title: 'Movimenti', icon: 'list' },
  { href: '/analysis', name: 'analysis', title: 'Analisi', icon: 'chart' },
  { href: '/accounts', name: 'accounts', title: 'Conti', icon: 'wallet' },
  { href: '/explore', name: 'explore', title: 'Impostazioni', icon: 'settings' },
] as const;

const newMovement = { pathname: '/movement', params: { origin: 'tabs' } } as const;

export default function AppTabs() {
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const { desktop } = useLayout();

  return (
    <Tabs style={styles.tabs}>
      <TabSlot style={styles.slot} />
      <View nativeID="quadra-tabbar" pointerEvents="box-none" style={[styles.barWrap, { bottom: Math.max(insets.bottom, 12) }, desktop && styles.hidden]}>
        <TabList style={styles.bar}>
          {items.map(({ name, href, title, icon }) => (
            <TabTrigger key={name} name={name} href={href} asChild>
              <TabButton label={t(title)} icon={icon} hidden={name === 'explore'} />
            </TabTrigger>
          ))}
        </TabList>
        <Link href={newMovement} asChild>
          <Pressable accessibilityRole="link" accessibilityLabel={t('Nuovo movimento')} style={styles.fab}>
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

function TabButton({ label, icon, isFocused, hidden, ...props }: ButtonProps & { hidden?: boolean }) {
  return (
    <Pressable {...props} accessibilityRole={Platform.OS === 'web' ? 'link' : 'tab'} accessibilityLabel={label}
      accessibilityState={{ selected: isFocused }} aria-current={isFocused ? 'page' : undefined}
      style={({ pressed }) => [styles.tab, hidden && styles.hidden, pressed && { opacity: 0.7 }]}>
      <View style={[styles.tabIcon, isFocused && styles.tabIconActive]}>
        <Icon name={icon} size={20} tint={isFocused ? color.black : color.textSecondary} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tabs: { flex: 1, backgroundColor: color.bg },
  slot: { flex: 1 },
  hidden: { display: 'none' },
  barWrap: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 10,
    paddingHorizontal: 16 },
  bar: { flexDirection: 'row', backgroundColor: 'rgba(24,24,24,0.96)', borderRadius: 28, padding: 6, gap: 4,
    borderWidth: 1, borderColor: color.border, boxShadow: '0px 10px 30px rgba(0,0,0,0.55)' },
  tab: { width: 58, height: 52, alignItems: 'center', justifyContent: 'center' },
  tabIcon: { width: 52, height: 48, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  tabIconActive: { backgroundColor: color.white },
  fab: { width: 62, height: 62, borderRadius: 24, overflow: 'hidden', alignItems: 'center', justifyContent: 'center',
    boxShadow: '0px 10px 28px rgba(229,72,77,0.35)' },
});
