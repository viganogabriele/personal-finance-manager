import { useRouter } from 'expo-router';
import type { Href } from 'expo-router';
import { Fragment } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { sourceGroups, sources } from '@/features/sources/registry';
import type { Source } from '@/features/sources/registry';
import { useLanguage } from '@/i18n/use-language';
import { useLayout } from '@/ui/components';
import { haptic } from '@/ui/haptics';
import { Icon } from '@/ui/icon';
import { color, elevation, font, radius, space, type, withAlpha } from '@/ui/theme';

/** Where the desktop menu hangs: below the "Nuova spesa" button of the sidebar. */
export type MenuAnchor = { x: number; y: number; width: number };

/**
 * "Come vuoi aggiungere?": every way to add a movement, built from the sources registry.
 * A card from the bottom on phones, a menu anchored to the sidebar button on desktop.
 */
export function SourceMenu({ visible, onClose, anchor }: { visible: boolean; onClose: () => void; anchor?: MenuAnchor }) {
  const { t } = useLanguage();
  const { desktop } = useLayout();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  function open(source: Source) {
    if (!source.route || source.soon) return;
    haptic.select();
    onClose();
    router.push(source.route as Href);
  }

  const list = sourceGroups.map(group => {
    const items = sources.filter(source => source.group === group.id);
    return (
      <Fragment key={group.id}>
        <Text accessibilityRole="header" style={styles.group}>{t(group.label)}</Text>
        {items.map(source => <SourceRow key={source.id} source={source} onPress={() => open(source)} />)}
      </Fragment>
    );
  });

  return (
    <Modal visible={visible} transparent animationType={desktop ? 'fade' : 'slide'} onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.veil, desktop && styles.veilClear]}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('Chiudi')} onPress={onClose} style={StyleSheet.absoluteFill} />
        {desktop ? (
          <View accessibilityViewIsModal style={[styles.popover, { top: (anchor?.y ?? 120) + 6, left: anchor?.x ?? 16, width: Math.max(300, anchor?.width ?? 0) }]}>
            {list}
          </View>
        ) : (
          <View accessibilityViewIsModal style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
            <View style={styles.grab} />
            <View style={styles.header}>
              <Text accessibilityRole="header" style={[type.heading, { flex: 1 }]}>{t('Come vuoi aggiungere?')}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel={t('Chiudi')} onPress={onClose} hitSlop={8} style={styles.close}>
                <Icon name="close" size={16} tint={color.text} />
              </Pressable>
            </View>
            <ScrollView bounces={false} showsVerticalScrollIndicator={false} style={{ flexGrow: 0 }}>{list}</ScrollView>
          </View>
        )}
      </View>
    </Modal>
  );
}

function SourceRow({ source, onPress }: { source: Source; onPress: () => void }) {
  const { t } = useLanguage();
  const disabled = source.soon || !source.route;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={t(source.label)} accessibilityHint={t(source.hint)}
      accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: color.surfaceRaised }]}>
      <View style={[styles.icon, disabled && { backgroundColor: color.surfaceRaised }]}>
        <Icon name={source.icon} size={19} tint={disabled ? color.textMuted : color.accent} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={[type.bodyStrong, disabled && { color: color.textSecondary }]}>{t(source.label)}</Text>
        <Text numberOfLines={1} style={type.caption}>{t(source.hint)}</Text>
      </View>
      {disabled ? <View style={styles.soon}><Text style={styles.soonText}>{t('In arrivo')}</Text></View>
        : <Icon name="forward" size={13} tint={color.textMuted} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  veil: { flex: 1, backgroundColor: color.veil, justifyContent: 'flex-end' },
  veilClear: { backgroundColor: 'transparent', justifyContent: 'flex-start' },
  sheet: { backgroundColor: color.sheet, borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, paddingHorizontal: space.lg,
    paddingTop: 8, maxHeight: '88%', borderTopWidth: 1, borderColor: color.border },
  popover: { position: 'absolute', backgroundColor: color.sheet, borderRadius: 18, borderWidth: 1, borderColor: color.borderStrong, padding: 8,
    boxShadow: elevation.float },
  grab: { width: 38, height: 5, borderRadius: 3, backgroundColor: color.surfacePressed, alignSelf: 'center', marginBottom: 10 },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: 4 },
  close: { width: 32, height: 32, borderRadius: 16, backgroundColor: color.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  group: { fontFamily: font.semibold, fontSize: 11.5, letterSpacing: 0.4, textTransform: 'uppercase', color: color.textMuted,
    paddingHorizontal: 8, paddingTop: 12, paddingBottom: 4 },
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 14 },
  icon: { width: 40, height: 40, borderRadius: 13, backgroundColor: withAlpha(color.accent, 0.14), alignItems: 'center', justifyContent: 'center' },
  soon: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill, backgroundColor: color.surfaceRaised },
  soonText: { fontFamily: font.semibold, fontSize: 11, color: color.textSecondary },
});
