import { Tabs, TabList, TabTrigger, TabSlot } from 'expo-router/ui';
import type { TabTriggerSlotProps } from 'expo-router/ui';
import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';

import { palette } from '@/features/local-ledger/presentation';
import { useLanguage } from '@/i18n/use-language';

const items = [
  { href: '/', name: 'home', title: 'Oggi' },
  { href: '/movements', name: 'movements', title: 'Movimenti' },
  { href: '/accounts', name: 'accounts', title: 'Conti' },
  { href: '/explore', name: 'explore', title: 'Altro' },
] as const;

export default function AppTabs() {
  const { t } = useLanguage();
  return (
    <Tabs style={styles.tabs}>
      <TabSlot style={styles.slot} />
      <TabList style={styles.bar}>
        {items.map(({ name, href, title }) => (
          <TabTrigger key={name} name={name} href={href} asChild>
            <TabButton>{t(title)}</TabButton>
          </TabTrigger>
        ))}
      </TabList>
    </Tabs>
  );
}

type TabButtonProps = Omit<TabTriggerSlotProps, 'ref'> & Pick<ComponentProps<typeof Pressable>, 'ref'>;

function TabButton({ children, isFocused, ...props }: TabButtonProps) {
  return (
    <Pressable {...props} aria-current={isFocused ? 'page' : undefined} style={({ pressed }) => [styles.tab, isFocused && styles.selected, pressed && styles.pressed]}>
      <Text style={[styles.label, isFocused && styles.selectedLabel]}>{children}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tabs: { flex: 1, backgroundColor: palette.background },
  slot: { flex: 1 },
  bar: { paddingVertical: 6, paddingHorizontal: 8, flexWrap: 'wrap', justifyContent: 'center', gap: 4, borderTopWidth: 1, borderTopColor: palette.border },
  tab: { minHeight: 44, paddingHorizontal: 10, paddingVertical: 6, justifyContent: 'center', borderRadius: 12 },
  selected: { backgroundColor: palette.panel },
  pressed: { opacity: 0.75 },
  label: { color: palette.secondary, fontSize: 14, fontWeight: '600' },
  selectedLabel: { color: palette.lavender },
});
