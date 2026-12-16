import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Platform, StyleSheet, Text, View } from 'react-native';

import { useLanguage } from '@/i18n/use-language';
import { Button, Card, CardHeader, Columns, IconBadge, Inset, LoadingState, PageHeader, Screen } from '@/ui/components';
import { color, font, radius, space, type as typography } from '@/ui/theme';

type ApkManifest = {
  version: string;
  versionCode: number;
  file: string;
  sha256: string;
  builtAt: string;
};

/** P5-04 · APK download and family update page served from the homelab Web app. */
export default function AndroidDownloadScreen() {
  const { t } = useLanguage();
  const router = useRouter();
  const [manifest, setManifest] = useState<ApkManifest | null | undefined>(undefined);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') {
      setManifest(null);
      return;
    }
    let active = true;
    fetch(`${window.location.origin}/android/apk-manifest.json`, { cache: 'no-store' })
      .then(async response => {
        if (!response.ok) return null;
        const data = await response.json() as Partial<ApkManifest>;
        if (typeof data.version !== 'string' || typeof data.file !== 'string' || typeof data.sha256 !== 'string') return null;
        return data as ApkManifest;
      })
      .catch(() => null)
      .then(result => { if (active) setManifest(result); });
    return () => { active = false; };
  }, []);

  const downloadUrl = manifest && Platform.OS === 'web' && typeof window !== 'undefined'
    ? `${window.location.origin}/android/${encodeURIComponent(manifest.file)}`
    : undefined;

  return (
    <Screen tabBar={false}>
      <PageHeader title={t('App Android')}
        subtitle={t('Scarica e aggiorna Quadra su Android direttamente dal tuo server di casa.')}
        back={() => (router.canGoBack() ? router.back() : router.replace('/settings'))} />
      <Columns ratios={[1.1, 1]}>{[
        <Card key="download">
          <CardHeader icon="download" title={t('Ultima versione Android')} />
          {manifest === undefined ? <LoadingState summary={false} rows={2} /> : manifest ? (
            <>
              <Inset style={styles.stack}>
                <Text style={typography.bodyStrong}>{t('Quadra {0} (build {1})', manifest.version, manifest.versionCode)}</Text>
                <Text style={typography.caption}>{t('Impronta SHA-256: {0}', manifest.sha256.slice(0, 16) + '…')}</Text>
              </Inset>
              <Button label={t('Scarica APK')} icon="download" fit
                onPress={() => { if (downloadUrl) void Linking.openURL(downloadUrl); }} />
            </>
          ) : (
            <Inset style={styles.note}>
              <IconBadge icon="phone" tint={color.accent} size={34} />
              <Text style={[typography.body, { flex: 1 }]}>
                {t('Nessun APK pubblicato su questo server. Quando il proprietario pubblica una versione firmata nella cartella /android, il pulsante di download compare qui.')}
              </Text>
            </Inset>
          )}
        </Card>,
        <Card key="guide">
          <CardHeader icon="phone" title={t('Installazione e aggiornamenti')} />
          <View style={styles.steps}>
            {[
              t('Apri questa pagina dal browser del telefono Android e tocca Scarica APK.'),
              t('Alla prima installazione, consenti al browser di installare app da questa fonte nelle impostazioni di Android.'),
              t('Per aggiornare Quadra, scarica e apri il nuovo APK: tutti i tuoi dati locali restano al loro posto.'),
            ].map((item, index) => (
              <View key={item} style={styles.step}>
                <View style={styles.marker}><Text style={styles.markerText}>{index + 1}</Text></View>
                <Text style={[typography.body, { flex: 1 }]}>{item}</Text>
              </View>
            ))}
          </View>
        </Card>,
      ]}</Columns>
    </Screen>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space.xs },
  note: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  steps: { gap: space.md },
  step: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  marker: {
    width: 24, height: 24, borderRadius: radius.pill, backgroundColor: color.surfaceRaised,
    alignItems: 'center', justifyContent: 'center', marginTop: -1,
  },
  markerText: { fontFamily: font.semibold, fontSize: 12.5, color: color.text },
});
