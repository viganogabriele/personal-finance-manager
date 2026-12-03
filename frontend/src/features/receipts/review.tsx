import { Image } from 'expo-image';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useLanguage } from '@/i18n/use-language';
import { color, radius, space, type as typography } from '@/ui/theme';

export function ReceiptImage({ uri, height, style }: { uri: string; height?: number; style?: React.ComponentProps<typeof View>['style'] }) {
  const { t } = useLanguage();
  return (
    <View style={[styles.image, height === undefined ? { flex: 1, minHeight: 140 } : { height }, style]}>
      <Image source={uri} style={StyleSheet.absoluteFill} contentFit="contain" cachePolicy="none"
        accessibilityLabel={t('Foto dello scontrino')} />
    </View>
  );
}

export function ReceiptCheck({ warn, flex, children }: { warn?: boolean; flex?: boolean; children: ReactNode }) {
  const { t } = useLanguage();
  return (
    <View style={[flex && { flex: 1, minWidth: 0 }, warn && styles.warn]}>
      {children}
      {warn && <Text style={styles.caption}>{t('Controlla')}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  image: { borderRadius: radius.inset, backgroundColor: color.surfaceRaised, overflow: 'hidden' },
  warn: { borderColor: color.warning, borderWidth: 1, borderRadius: radius.row, padding: space.xs, gap: space.xs },
  caption: { ...typography.caption, color: color.warning, paddingHorizontal: space.sm },
});
