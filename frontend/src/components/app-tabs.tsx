import { Tabs, TabList, TabTrigger, TabSlot } from 'expo-router/ui';
import type { TabTriggerSlotProps } from 'expo-router/ui';
import { SymbolView } from 'expo-symbols';
import type { SymbolViewProps } from 'expo-symbols';
import type { ComponentProps } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { palette } from '@/features/local-ledger/presentation';
import { useLanguage } from '@/i18n/use-language';

const items = [
  { href: '/', name: 'home', title: 'Oggi', icon: { ios: 'square.grid.2x2.fill', android: 'dashboard', web: 'dashboard' } },
  { href: '/movements', name: 'movements', title: 'Movimenti', icon: { ios: 'list.bullet.rectangle', android: 'receipt_long', web: 'receipt_long' } },
  { href: '/accounts', name: 'accounts', title: 'Conti', icon: { ios: 'wallet.bifold', android: 'account_balance_wallet', web: 'account_balance_wallet' } },
  { href: '/explore', name: 'explore', title: 'Altro', icon: { ios: 'ellipsis.circle', android: 'more_horiz', web: 'more_horiz' } },
] as const;

export default function AppTabs() {
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();

  return (
    <Tabs style={styles.tabs}>
      <TabSlot style={styles.slot} />
      <TabList style={[styles.bar, { marginBottom: Math.max(insets.bottom, 9) }]}>
        {items.map(({ name, href, title, icon }) => (
          <TabTrigger key={name} name={name} href={href} asChild>
            <TabButton label={t(title)} icon={icon} />
          </TabTrigger>
        ))}
      </TabList>
    </Tabs>
  );
}

type TabButtonProps = Omit<TabTriggerSlotProps, 'ref' | 'children'> & Pick<ComponentProps<typeof Pressable>, 'ref'> & {
  label: string;
  icon: SymbolViewProps['name'];
};

function TabButton({ label, icon, isFocused, ...props }: TabButtonProps) {
  return (
    <Pressable {...props} accessibilityRole={Platform.OS === 'web' ? 'link' : 'tab'} accessibilityLabel={label}
      accessibilityState={{ selected: isFocused }} aria-current={isFocused ? 'page' : undefined}
      style={({ pressed }) => [styles.tab, isFocused && styles.selected, pressed && styles.pressed]}>
      <View aria-hidden>
        <SymbolView name={icon} size={19} tintColor={isFocused ? palette.background : palette.secondary} />
      </View>
      <Text style={[styles.label, isFocused && styles.selectedLabel]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tabs: { flex: 1, backgroundColor: palette.background },
  slot: { flex: 1 },
  bar: { width: '92%', maxWidth: 414, alignSelf: 'center', padding: 5, borderRadius: 21, backgroundColor: '#191817',
    borderWidth: 1, borderColor: '#302e2b', flexWrap: 'wrap', gap: 4, justifyContent: 'center' },
  tab: { flexBasis: 62, flexGrow: 1, minHeight: 49, minWidth: 53, paddingVertical: 5, paddingHorizontal: 2,
    justifyContent: 'center', alignItems: 'center', gap: 2, borderRadius: 15 },
  selected: { backgroundColor: '#f5f2ed' },
  pressed: { opacity: 0.75 },
  label: { color: palette.secondary, fontSize: 11, fontWeight: '600', textAlign: 'center' },
  selectedLabel: { color: palette.background },
});
