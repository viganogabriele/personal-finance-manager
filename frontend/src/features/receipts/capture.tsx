import { CameraView, useCameraPermissions } from 'expo-camera';
import { getPendingResultAsync, launchImageLibraryAsync } from 'expo-image-picker';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useLanguage } from '@/i18n/use-language';
import { Button, IconButton } from '@/ui/components';
import { palettes, radius, size, space, type as typography } from '@/ui/theme';

import type { ReceiptCaptureProps } from './capture.types';

const cameraColor = palettes.dark;

export function ReceiptCapture({ onPhoto, onClose }: ReceiptCaptureProps) {
  const { t } = useLanguage();
  const [permission, requestPermission] = useCameraPermissions();
  const camera = useRef<CameraView>(null);
  const [ready, setReady] = useState(false);
  const [torch, setTorch] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const operation = useRef(false);

  // Android may close Quadra while the gallery is open: the picture chosen then is handed over at the next start.
  const recover = useEffectEvent(onPhoto);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    void getPendingResultAsync().then(result => {
      if (result && 'assets' in result && result.assets?.[0]) recover({ uri: result.assets[0].uri });
    }).catch(() => {});
  }, []);

  async function acquire(fromCamera: boolean) {
    if (operation.current) return;
    operation.current = true;
    setBusy(true);
    setError(false);
    try {
      if (fromCamera) {
        const image = await camera.current?.takePictureAsync({ quality: 0.85 });
        if (image) onPhoto({ uri: image.uri });
      } else {
        const result = await launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 });
        if (!result.canceled) onPhoto({ uri: result.assets[0].uri });
      }
    } catch {
      setError(true);
    } finally {
      operation.current = false;
      setBusy(false);
    }
  }

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      {permission?.granted && <CameraView ref={camera} style={StyleSheet.absoluteFill}
        enableTorch={torch} onCameraReady={() => setReady(true)} onMountError={() => setError(true)} />}
      <SafeAreaView style={styles.controls}>
        <View style={styles.header}>
          <IconButton label={t('Chiudi')} icon="close" onPress={onClose} />
          <Text accessibilityRole="header" style={styles.title}>{t('Scontrino')}</Text>
          <IconButton label={t('Torcia')} icon="bolt" disabled={!ready} filled={torch} onPress={() => setTorch(value => !value)} />
        </View>
        <View style={styles.guide}>
          {permission?.granted ? <View pointerEvents="none" style={styles.frame} /> : (
            <Button label={t('Consenti la fotocamera')} icon="camera" variant="light" disabled={permission?.canAskAgain === false}
              onPress={() => void requestPermission()} />
          )}
          {permission?.canAskAgain === false && !permission.granted && (
            <>
              <Text style={styles.caption}>{Platform.OS === 'android'
                ? t('Puoi consentire la fotocamera dalle impostazioni del telefono o scegliere dalla Galleria.')
                : t('Puoi consentire la fotocamera dalle impostazioni di iPhone o scegliere dalla Galleria.')}</Text>
              <Button label={t('Apri Impostazioni')} variant="secondary" compact onPress={() => void Linking.openSettings()} />
            </>
          )}
        </View>
        <View style={styles.footer}>
          <Text style={styles.caption}>{error ? t('Impossibile acquisire la foto. Riprova.') : t('Inquadra tutto lo scontrino. La foto resta sul telefono.')}</Text>
          <View style={styles.actions}>
            <Button label={t('Galleria')} variant="secondary" disabled={busy} onPress={() => void acquire(false)} />
            <Pressable accessibilityRole="button" accessibilityLabel={t('Scatta la foto')} accessibilityState={{ disabled: !ready || busy }}
              disabled={!ready || busy} onPress={() => void acquire(true)} style={styles.shutter}>
              <View style={[styles.shutterCenter, (!ready || busy) && { backgroundColor: cameraColor.disabledBg }]} />
            </Pressable>
            <View style={{ flex: 1 }} />
          </View>
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: cameraColor.bg },
  controls: { flex: 1, padding: space.lg, justifyContent: 'space-between', gap: space.lg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { ...typography.heading, color: cameraColor.text },
  guide: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md },
  frame: { width: '72%', height: '85%', maxWidth: 360, borderRadius: radius.inset, borderWidth: 2, borderColor: cameraColor.text },
  footer: { alignItems: 'center', gap: space.lg },
  caption: {
    ...typography.caption, color: cameraColor.text, backgroundColor: cameraColor.sheet,
    textAlign: 'center', borderRadius: radius.pill, paddingVertical: space.sm, paddingHorizontal: space.md,
  },
  actions: { flexDirection: 'row', width: '100%', alignItems: 'center', justifyContent: 'space-between', gap: space.lg },
  shutter: {
    width: size.actionButton + space.xl, height: size.actionButton + space.xl, borderRadius: radius.pill,
    borderWidth: 3, borderColor: cameraColor.text, alignItems: 'center', justifyContent: 'center',
  },
  shutterCenter: { width: size.actionButton + space.sm, height: size.actionButton + space.sm, borderRadius: radius.pill, backgroundColor: cameraColor.text },
});
