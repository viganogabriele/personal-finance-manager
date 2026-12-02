import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { LinearGradient } from 'expo-linear-gradient';
import { Link } from 'expo-router';
import { NativeTabs } from 'expo-router/native-tabs';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useLanguage } from '@/i18n/use-language';
import { Icon, icons } from '@/ui/icon';
import { color, font, radius } from '@/ui/theme';

const newMovement = { pathname: '/movement', params: { origin: 'tabs' } } as const;

/** Height of the iPhone tab bar above the home indicator (UITabBar, Liquid Glass on iOS 26). */
const TAB_BAR_HEIGHT = 49;
const FAB_SIZE = 56;

/**
 * iPhone navigation: the system tab bar (Liquid Glass on iOS 26 and later) with the five sections, and the
 * round "+" floating just above it on the right. Web and Android use the floating bar in app-tabs.tsx.
 */
export default function AppTabs() {
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.root}>
      <NativeTabs tintColor={color.accent} iconColor={{ default: color.textSecondary, selected: color.accent }}
        labelStyle={{ default: styles.label, selected: [styles.label, { color: color.accent }] }}>
        <NativeTabs.Trigger name="index">
          <NativeTabs.Trigger.Label>{t('Categorie')}</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf={icons.grid.ios} />
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="accounts">
          <NativeTabs.Trigger.Label>{t('Conti')}</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf={icons.wallet.ios} />
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="movements">
          <NativeTabs.Trigger.Label>{t('Movimenti')}</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf={icons.list.ios} />
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="analysis">
          <NativeTabs.Trigger.Label>{t('Analisi')}</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf={icons.chart.ios} />
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="commitments">
          <NativeTabs.Trigger.Label>{t('Impegni')}</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf={icons.commitments.ios} />
        </NativeTabs.Trigger>
      </NativeTabs>
      <View pointerEvents="box-none" style={[styles.fabWrap, { bottom: insets.bottom + TAB_BAR_HEIGHT + 14 }]}>
        <Link href={newMovement} asChild>
          <Pressable accessibilityRole="button" accessibilityLabel={t('Nuova spesa')} style={styles.fab}>
            {isLiquidGlassAvailable() ? (
              <GlassView glassEffectStyle="regular" tintColor={color.accent} colorScheme="dark" isInteractive style={StyleSheet.absoluteFill} />
            ) : (
              <LinearGradient colors={[color.accentFrom, color.accentTo]} style={StyleSheet.absoluteFill} />
            )}
            <Icon name="plus" size={24} tint={color.white} />
          </Pressable>
        </Link>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  label: { fontFamily: font.semibold, fontSize: 10, color: color.textSecondary },
  fabWrap: { position: 'absolute', right: 16, width: FAB_SIZE, height: FAB_SIZE },
  fab: { width: FAB_SIZE, height: FAB_SIZE, borderRadius: radius.round, overflow: 'hidden', alignItems: 'center', justifyContent: 'center',
    boxShadow: '0px 8px 24px rgba(229,72,77,0.35)' },
});
