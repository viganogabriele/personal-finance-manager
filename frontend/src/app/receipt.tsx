import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { claimSharedPhoto } from '@/features/android-share/share-store';
import { ReceiptCapture } from '@/features/receipts/capture';
import type { ParsedReceipt } from '@/features/receipts/parser';
import type { ReceiptPhoto } from '@/features/receipts/photo';
import { isReceiptReadingAvailable, readReceipt } from '@/features/receipts/read';
import { ReceiptImage } from '@/features/receipts/review';
import { useLanguage } from '@/i18n/use-language';
import { Button, Card, IconButton, Skeleton, useLayout } from '@/ui/components';
import { color, radius, space, type as typography } from '@/ui/theme';

import { MovementScreen } from './movement';

export default function ReceiptScreen() {
  const { t } = useLanguage();
  const router = useRouter();
  const { desktop } = useLayout();
  const { shareId } = useLocalSearchParams<{ shareId?: string | string[] }>();
  // A picture shared to Quadra is resolved through an in-memory opaque token, so external links cannot supply file paths.
  const [initialShare] = useState(() => (Platform.OS !== 'web' ? claimSharedPhoto(shareId) : undefined));
  const [photo, setPhoto] = useState<ReceiptPhoto | undefined>(() => (initialShare ? { uri: initialShare.uri } : undefined));
  const shareRelease = useRef<(() => void) | undefined>(initialShare?.release);
  const [reading, setReading] = useState(false);
  const [review, setReview] = useState<{ parsed?: ParsedReceipt; failed?: boolean }>();
  const controller = useRef<AbortController | null>(null);
  const web = Platform.OS === 'web';

  useEffect(() => () => {
    controller.current?.abort();
    shareRelease.current?.();
    shareRelease.current = undefined;
  }, []);

  function close() {
    controller.current?.abort();
    if (router.canGoBack()) router.back();
    else router.dismissTo('/');
  }

  function usePhoto() {
    if (!photo || controller.current) return;
    if (!isReceiptReadingAvailable) {
      setReview({});
      return;
    }
    const task = new AbortController();
    controller.current = task;
    setReading(true);
    void readReceipt(photo, task.signal).then(result => {
      if (!task.signal.aborted) setReview({ parsed: result });
    }, () => {
      if (!task.signal.aborted) setReview({ failed: true });
    }).finally(() => {
      if (controller.current !== task) return;
      controller.current = null;
      if (!task.signal.aborted) setReading(false);
    });
  }

  function reset() {
    controller.current?.abort();
    controller.current = null;
    shareRelease.current?.();
    shareRelease.current = undefined;
    setReading(false);
    setPhoto(undefined);
  }

  if (photo && review) {
    return <MovementScreen receipt={{ photo, parsed: review.parsed, readingFailed: review.failed }} />;
  }
  if (!web && !photo) return <ReceiptCapture onPhoto={setPhoto} onClose={close} />;

  return (
    <View style={[styles.base, web && styles.veil, web && !desktop && styles.bottom]}>
      {web && <Pressable onPress={close} accessible={false} focusable={false} style={StyleSheet.absoluteFill} />}
      <SafeAreaView edges={web ? [] : ['top', 'left', 'right', 'bottom']}
        style={[styles.wrap, !web && { flex: 1 }, web && !desktop && { borderRadius: radius.sheet }]}>
        <ScrollView keyboardShouldPersistTaps="handled" style={!web ? { flex: 1 } : undefined}>
          <Card style={styles.card}>
            <View style={styles.header}>
              <Text accessibilityRole="header" style={[typography.heading, { flex: 1 }]}>{reading ? t('Lettura dello scontrino…') : t('Scontrino')}</Text>
              <IconButton label={t('Chiudi')} icon="close" onPress={close} />
            </View>
            {!photo ? <ReceiptCapture onPhoto={setPhoto} onClose={close} /> : (
              <View style={desktop && styles.columns}>
                <ReceiptImage uri={photo.uri} height={desktop ? 480 : 388} style={desktop && { flex: 1 }} />
                <View style={styles.preview}>
                  {reading ? (
                    <View accessibilityRole="progressbar" accessibilityLabel={t('Lettura dello scontrino…')} style={styles.preview}>
                      <Skeleton width="50%" height={50} round={radius.inset} />
                      {[1, 2, 3, 4].map(row => <Skeleton key={row} height={44} round={radius.row} />)}
                      <Button label={t('Rifai')} variant="secondary" onPress={reset} />
                    </View>
                  ) : (
                    <>
                      <Text style={typography.cardTitle}>{t('Anteprima')}</Text>
                      <Text style={typography.caption}>{Platform.OS !== 'web' && !isReceiptReadingAvailable
                        ? t('Lettura automatica non disponibile in questa versione. Tocca «Usa» per compilare i campi con la foto accanto.')
                        : t('Verifica che il totale e la data siano leggibili.')}</Text>
                      <View style={styles.actions}>
                        <Button label={t('Rifai')} variant="secondary" onPress={reset} style={{ flex: 1 }} />
                        <Button label={t('Usa')} variant="light" onPress={usePhoto} style={{ flex: 1 }} />
                      </View>
                    </>
                  )}
                </View>
              </View>
            )}
          </Card>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  base: { flex: 1, backgroundColor: color.bg, justifyContent: 'center', alignItems: 'center' },
  veil: { backgroundColor: color.veil },
  bottom: { justifyContent: 'flex-end' },
  wrap: { width: '100%', maxWidth: 760, maxHeight: '100%', overflow: 'hidden', backgroundColor: color.sheet, borderRadius: radius.dialog },
  card: { backgroundColor: color.sheet, gap: space.lg },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  columns: { flexDirection: 'row', gap: space.xxl },
  preview: { flex: 1, paddingTop: space.md, gap: space.md },
  actions: { flexDirection: 'row', gap: space.sm },
});
