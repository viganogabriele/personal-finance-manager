import { LinearGradient } from 'expo-linear-gradient';
import { Link, usePathname } from 'expo-router';
import type { Href } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useLanguage } from '@/i18n/use-language';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icon';
import { color, font } from '@/ui/theme';

type Item = { href: Href; title: string; icon: IconName; match: (path: string) => boolean };

const items: Item[] = [
  { href: '/', title: 'Home', icon: 'home', match: path => path === '/' },
  { href: '/movements', title: 'Movimenti', icon: 'list', match: path => path.startsWith('/movements') },
  { href: '/analysis', title: 'Analisi', icon: 'chart', match: path => path.startsWith('/analysis') || path.startsWith('/plan') },
  { href: '/accounts', title: 'Conti', icon: 'wallet', match: path => path.startsWith('/account') || path.startsWith('/archive') },
];
const settings: Item = { href: '/explore', title: 'Impostazioni', icon: 'settings',
  match: path => !items.some(item => item.match(path)) && path !== '/movement' };

/** Persistent desktop navigation, shown on every screen at ≥ 1024 px. */
export function Sidebar() {
  const { t } = useLanguage();
  const path = usePathname();
  return (
    <View style={styles.sidebar}>
      <View style={styles.brand}>
        <LinearGradient colors={[color.accentFrom, color.accentTo]} style={styles.brandMark}>
          <Text style={styles.brandLetter}>Q</Text>
        </LinearGradient>
        <Text style={styles.brandName}>Quadra</Text>
      </View>
      <Link href={{ pathname: '/movement', params: { origin: 'tabs' } }} asChild>
        <Pressable accessibilityRole="link" accessibilityLabel={t('Nuovo movimento')} style={styles.add}>
          <LinearGradient colors={[color.accentFrom, color.accentTo]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
          <Icon name="plus" size={18} tint={color.white} />
          <Text style={styles.addText}>{t('Nuovo movimento')}</Text>
        </Pressable>
      </Link>
      {items.map(item => <SideLink key={item.title} item={item} active={item.match(path)} label={t(item.title)} />)}
      <View style={{ flex: 1 }} />
      <SideLink item={settings} active={settings.match(path)} label={t(settings.title)} />
    </View>
  );
}

function SideLink({ item, active, label }: { item: Item; active: boolean; label: string }) {
  return (
    <Link href={item.href} asChild>
      <Pressable accessibilityRole="link" accessibilityLabel={label} aria-current={active ? 'page' : undefined}
        style={StyleSheet.flatten([styles.link, active && styles.active])}>
        <Icon name={item.icon} size={19} tint={active ? color.black : color.textSecondary} />
        <Text style={StyleSheet.flatten([styles.linkText, active && { color: color.black }])}>{label}</Text>
      </Pressable>
    </Link>
  );
}

const styles = StyleSheet.create({
  sidebar: { width: 244, gap: 4, padding: 18, borderRightWidth: 1, borderRightColor: color.border, backgroundColor: color.surfaceInset },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 6, paddingVertical: 8, marginBottom: 10 },
  brandMark: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  brandLetter: { fontFamily: font.bold, fontSize: 18, color: color.white },
  brandName: { fontFamily: font.bold, fontSize: 19, color: color.text, letterSpacing: -0.5 },
  add: { height: 46, borderRadius: 14, overflow: 'hidden', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginBottom: 14 },
  addText: { fontFamily: font.semibold, fontSize: 14, color: color.white },
  link: { height: 44, borderRadius: 13, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12 },
  active: { backgroundColor: color.white },
  linkText: { fontFamily: font.medium, fontSize: 14, color: color.textSecondary },
});
