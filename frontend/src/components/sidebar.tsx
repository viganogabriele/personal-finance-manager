import { LinearGradient } from 'expo-linear-gradient';
import { Link, usePathname, useRouter } from 'expo-router';
import type { Href } from 'expo-router';
import { useEffect } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { usePendingDraftCount } from '@/features/local-ledger/use-pending-drafts';
import { useLanguage } from '@/i18n/use-language';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icon';
import { color, font } from '@/ui/theme';

type Item = { href: Href; title: string; icon: IconName; match: (path: string) => boolean };

const startsWithAny = (path: string, prefixes: string[]) => prefixes.some(prefix => path === prefix || path.startsWith(`${prefix}/`));

const items: Item[] = [
  { href: '/', title: 'Categorie', icon: 'grid', match: path => path === '/' },
  { href: '/accounts', title: 'Conti', icon: 'wallet', match: path => startsWithAny(path, ['/accounts', '/account']) },
  { href: '/movements', title: 'Movimenti', icon: 'list', match: path => startsWithAny(path, ['/movements']) },
  { href: '/analysis', title: 'Analisi', icon: 'chart', match: path => startsWithAny(path, ['/analysis', '/plan', '/forecast']) },
  { href: '/commitments', title: 'Impegni', icon: 'commitments',
    match: path => startsWithAny(path, ['/commitments', '/person', '/reimbursements', '/debts', '/subscriptions']) },
];
const review: Item = { href: '/drafts', title: 'Da rivedere', icon: 'inbox', match: path => startsWithAny(path, ['/drafts']) };
const settings: Item = { href: '/settings', title: 'Impostazioni', icon: 'settings',
  match: path => startsWithAny(path, ['/settings', '/categories', '/import', '/archive', '/sync']) };
const newMovement = { pathname: '/movement', params: { origin: 'tabs' } } as const;

/** Persistent desktop navigation, shown on every screen at ≥ 1024 px. */
export function Sidebar() {
  const { t } = useLanguage();
  const path = usePathname();
  const router = useRouter();
  const pending = usePendingDraftCount(path);

  // "N" opens a new expense from anywhere, unless the user is typing.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (event.key.toLowerCase() !== 'n' || event.metaKey || event.ctrlKey || event.altKey) return;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      event.preventDefault();
      router.push(newMovement);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [router]);

  return (
    <View style={styles.sidebar}>
      <View style={styles.brand}>
        <LinearGradient colors={[color.accentFrom, color.accentTo]} style={styles.brandMark}>
          <Text style={styles.brandLetter}>Q</Text>
        </LinearGradient>
        <Text style={styles.brandName}>Quadra</Text>
      </View>
      <Link href={newMovement} asChild>
        <Pressable accessibilityRole="link" accessibilityLabel={t('Nuova spesa')} accessibilityHint={t('Scorciatoia: tasto N')} style={styles.add}>
          <LinearGradient colors={[color.accentFrom, color.accentTo]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
          <Icon name="plus" size={18} tint={color.white} />
          <Text style={styles.addText}>{t('Nuova spesa')}</Text>
          <Text style={styles.addKey}>N</Text>
        </Pressable>
      </Link>
      {items.map(item => <SideLink key={item.title} item={item} active={item.match(path)} label={t(item.title)} />)}
      <View style={styles.separator} />
      <SideLink item={review} active={review.match(path)} label={t(review.title)} count={pending} />
      <View style={{ flex: 1 }} />
      <SideLink item={settings} active={settings.match(path)} label={t(settings.title)} />
    </View>
  );
}

function SideLink({ item, active, label, count }: { item: Item; active: boolean; label: string; count?: number }) {
  return (
    <Link href={item.href} asChild>
      <Pressable accessibilityRole="link" accessibilityLabel={label} aria-current={active ? 'page' : undefined}
        style={StyleSheet.flatten([styles.link, active && styles.active])}>
        <Icon name={item.icon} size={19} tint={active ? color.black : color.textSecondary} />
        <Text style={StyleSheet.flatten([styles.linkText, active && { color: color.black }])}>{label}</Text>
        {!!count && <View style={styles.count}><Text style={styles.countText}>{count}</Text></View>}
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
  addKey: { fontFamily: font.semibold, fontSize: 11, color: color.white, borderWidth: 1, borderColor: 'rgba(255,255,255,0.45)', borderRadius: 6,
    paddingHorizontal: 6, paddingVertical: 1, overflow: 'hidden' },
  separator: { height: 14 },
  count: { marginLeft: 'auto', minWidth: 22, height: 20, borderRadius: 10, paddingHorizontal: 7, backgroundColor: color.accentTo, alignItems: 'center', justifyContent: 'center' },
  countText: { fontFamily: font.bold, fontSize: 11, color: color.white },
  link: { height: 44, borderRadius: 13, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12 },
  active: { backgroundColor: color.white },
  linkText: { fontFamily: font.medium, fontSize: 14, color: color.textSecondary },
});
