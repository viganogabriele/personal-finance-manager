import { LinearGradient } from 'expo-linear-gradient';
import { Link, usePathname, useRouter } from 'expo-router';
import type { Href } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import type { ComponentRef } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { hasOpenLayer } from '@/ui/overlay';

import { SourceMenu } from '@/components/source-menu';
import type { MenuAnchor } from '@/components/source-menu';
import { usePendingDraftCount } from '@/features/local-ledger/use-pending-drafts';
import { useInvestmentsEnabled } from '@/features/preferences/use-investments';
import { useSyncView } from '@/features/sync/use-sync-view';
import { defaultSource } from '@/features/sources/registry';
import { useLanguage } from '@/i18n/use-language';
import { syncTint } from '@/ui/components';
import { Icon } from '@/ui/icon';
import { sectionForPath, sidebarSections } from '@/ui/navigation/sections';
import type { Section } from '@/ui/navigation/sections';
import { color, elevation, font, radius } from '@/ui/theme';

const newMovement = defaultSource.route as Href;

/** Persistent desktop navigation, shown on every screen at ≥ 1024 px. Built from the sections registry. */
export function Sidebar() {
  const { t } = useLanguage();
  const path = usePathname();
  const router = useRouter();
  const pending = usePendingDraftCount(path);
  const active = sectionForPath(path)?.id;
  const split = useRef<ComponentRef<typeof View>>(null);
  const [menu, setMenu] = useState<MenuAnchor>();
  const investments = useInvestmentsEnabled();
  const count = (section: Section) => (section.badge === 'pendingDrafts' ? pending : undefined);
  const visible = (section: Section) => (section.optional !== 'investments' || investments) && (!section.hideWhenEmpty || !!count(section));
  const tools = sidebarSections('tools').filter(visible);

  // "N" opens a new expense from anywhere, unless the user is typing.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (event.key.toLowerCase() !== 'n' || event.metaKey || event.ctrlKey || event.altKey) return;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      // A card or the add form is already open: a second one on top would only confuse.
      if (hasOpenLayer() || window.location.pathname === '/movement') return;
      event.preventDefault();
      router.push(newMovement);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [router]);

  function openMenu() {
    split.current?.measureInWindow((x, y, width, height) => setMenu({ x, y: y + height, width }));
  }

  const link = (section: Section) => (
    <SideLink key={section.id} section={section} active={section.id === active} label={t(section.label)}
      count={count(section)} />
  );

  return (
    <View style={styles.sidebar}>
      <View style={styles.brand}>
        <BrandMark />
        <Text style={styles.brandName}>Quadra</Text>
      </View>
      <View ref={split} style={styles.split}>
        <LinearGradient colors={[color.accentFrom, color.accentTo]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
        <Link href={newMovement} asChild>
          <Pressable accessibilityRole="link" accessibilityLabel={t('Nuova spesa')} accessibilityHint={t('Scorciatoia: tasto N')}
            style={styles.splitMain}>
            <Icon name="plus" size={18} tint={color.onAccent} />
            <Text numberOfLines={1} style={styles.addText}>{t('Nuova spesa')}</Text>
            <View style={styles.key}><Text style={styles.keyText}>N</Text></View>
          </Pressable>
        </Link>
        <Pressable accessibilityRole="button" accessibilityLabel={t('Altri modi di aggiungere')} onPress={openMenu}
          style={({ pressed, hovered }) => [styles.splitSide, (pressed || hovered || !!menu) && styles.splitHover]}>
          <Icon name="chevronDown" size={15} tint={color.onAccent} />
        </Pressable>
      </View>
      {sidebarSections('main').filter(visible).map(link)}
      {tools.length > 0 && <Text style={styles.group}>{t('Strumenti')}</Text>}
      {tools.map(link)}
      <View style={{ flex: 1 }} />
      <SyncStatus />
      {sidebarSections('footer').map(link)}
      <SourceMenu visible={!!menu} anchor={menu} onClose={() => setMenu(undefined)} />
    </View>
  );
}

/** The state of the encrypted sync above Impostazioni (P4); hidden while no sync is known and in the demo. */
function SyncStatus() {
  const { t } = useLanguage();
  const view = useSyncView();
  if (!view) return null;
  const tint = syncTint(view);
  return (
    <Link href="/sync" asChild>
      <Pressable accessibilityRole="link" accessibilityLabel={`${t('Sincronizzazione')}: ${t(view.short)}`}
        style={styles.sync}>
        <View style={[styles.syncDot, { backgroundColor: tint }]} />
        <Text numberOfLines={1} style={styles.syncLabel}>{t('Sincronizzazione')}</Text>
        <Text numberOfLines={1} style={[styles.syncValue, { color: tint }]}>{t(view.short)}</Text>
      </Pressable>
    </Link>
  );
}

/** The Quadra mark: a rounded square with three squares and one accent dot (a 2 × 2 grid, like the categories). */
function BrandMark() {
  return (
    <View style={styles.mark}>
      <View style={[styles.cell, { left: 7, top: 7 }]} />
      <View style={[styles.cell, { left: 16, top: 7 }]} />
      <View style={[styles.cell, { left: 7, top: 16 }]} />
      <View style={[styles.cell, styles.dot, { left: 16, top: 16 }]} />
    </View>
  );
}

function SideLink({ section, active, label, count }: { section: Section; active: boolean; label: string; count?: number }) {
  return (
    <Link href={section.href as Href} asChild>
      <Pressable accessibilityRole="link" accessibilityLabel={count ? `${label} (${count})` : label} aria-current={active ? 'page' : undefined}
        style={StyleSheet.flatten([styles.link, active && styles.active])}>
        <Icon name={section.icon} size={19} tint={active ? color.onSelected : color.textSecondary} />
        <Text numberOfLines={1} style={StyleSheet.flatten([styles.linkText, active && styles.linkTextActive])}>{label}</Text>
        {!!count && <View style={styles.count}><Text style={styles.countText}>{count > 99 ? '99+' : count}</Text></View>}
      </Pressable>
    </Link>
  );
}

const styles = StyleSheet.create({
  sidebar: { width: 240, gap: 4, paddingHorizontal: 14, paddingVertical: 20, borderRightWidth: 1, borderRightColor: color.border, backgroundColor: color.bg },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 8, paddingTop: 4, paddingBottom: 18 },
  mark: { width: 30, height: 30, borderRadius: 9, backgroundColor: color.text },
  cell: { position: 'absolute', width: 7, height: 7, borderRadius: 2, backgroundColor: color.bg },
  dot: { borderRadius: 4, backgroundColor: color.accent },
  brandName: { fontFamily: font.bold, fontSize: 17, color: color.text, letterSpacing: -0.4 },
  split: { height: 46, borderRadius: radius.button, overflow: 'hidden', flexDirection: 'row', marginBottom: 14, boxShadow: elevation.accent },
  splitMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12 },
  splitSide: { width: 36, alignItems: 'center', justifyContent: 'center', borderLeftWidth: 1, borderLeftColor: color.shadeStrong },
  splitHover: { backgroundColor: color.shade },
  addText: { flexShrink: 1, fontFamily: font.semibold, fontSize: 14, color: color.onAccent },
  key: { marginLeft: 'auto', paddingHorizontal: 6, paddingVertical: 1, borderRadius: 5, backgroundColor: color.shadeStrong },
  keyText: { fontFamily: font.semibold, fontSize: 11, color: color.onAccent },
  group: { fontFamily: font.semibold, fontSize: 11.5, letterSpacing: 0.4, textTransform: 'uppercase', color: color.textMuted,
    paddingHorizontal: 10, paddingTop: 14, paddingBottom: 6 },
  link: { height: 42, borderRadius: radius.pill, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12 },
  active: { backgroundColor: color.selected },
  linkText: { flex: 1, fontFamily: font.medium, fontSize: 14.5, color: color.textSecondary },
  linkTextActive: { color: color.onSelected, fontFamily: font.semibold },
  count: { minWidth: 22, height: 20, borderRadius: 10, paddingHorizontal: 7, backgroundColor: color.accent, alignItems: 'center', justifyContent: 'center' },
  countText: { fontFamily: font.bold, fontSize: 11, color: color.onAccent },
  sync: { height: 36, borderRadius: radius.pill, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, marginBottom: 4 },
  syncDot: { width: 8, height: 8, borderRadius: 4 },
  syncLabel: { flex: 1, fontFamily: font.medium, fontSize: 13, color: color.textSecondary },
  syncValue: { fontFamily: font.semibold, fontSize: 12.5 },
});
