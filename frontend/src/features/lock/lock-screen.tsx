import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useLanguage } from '@/i18n/use-language';
import { BrandMark } from '@/ui/brand-mark';
import { Button, ConfirmDialog } from '@/ui/components';
import { color, space, type } from '@/ui/theme';

import { deviceAuthSupported } from './device-auth';
import { canEraseForForgottenCode, eraseForForgottenCode } from './forget';
import { PinPad } from './pin-pad';
import { unlockWithCode, unlockWithDevice, useLock } from './store';

/** Seconds left before a new code is accepted, refreshed every second while waiting. */
export function useWait(until: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (until <= Date.now()) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [until]);
  return Math.max(0, Math.ceil((until - now) / 1000));
}

/**
 * What Quadra shows while locked (P7-01): the mark and one way to unlock, never an amount. iPhone: one button for
 * Face ID / Touch ID / passcode. Web: the 6-digit code.
 */
export function LockScreen() {
  const { t } = useLanguage();
  const { settings } = useLock();
  const [error, setError] = useState<string>();
  const [forgot, setForgot] = useState(false);
  const wait = useWait(settings.blockedUntil);

  async function code(value: string) {
    const result = await unlockWithCode(value);
    if (!result.ok) setError(result.waitUntil > Date.now() ? undefined : t('Codice sbagliato. Riprova.'));
  }

  return (
    <View style={styles.page}>
      <View style={styles.content}>
        <BrandMark size={64} />
        <View style={styles.copy}>
          <Text accessibilityRole="header" style={type.title}>{t('Quadra è bloccata')}</Text>
          <Text style={[type.body, styles.muted]}>{deviceAuthSupported
            ? t('Sblocca per vedere saldi e movimenti.') : t('Scrivi il codice per vedere saldi e movimenti.')}</Text>
        </View>
        {deviceAuthSupported ? (
          <Button label={t('Sblocca')} icon="faceId" fit onPress={() => void unlockWithDevice(t('Sblocca Quadra'), t('Annulla'))} />
        ) : (
          <>
            <PinPad title={t('Codice di Quadra')} disabled={wait > 0} onComplete={code}
              error={wait > 0 ? t('Troppi tentativi. Riprova tra {0} secondi.', String(wait)) : error} />
            {canEraseForForgottenCode && <Button label={t('Hai dimenticato il codice?')} variant="ghost" compact fit style={{ alignSelf: 'center' }} onPress={() => setForgot(true)} />}
          </>
        )}
      </View>
      <ConfirmDialog visible={forgot} onClose={() => setForgot(false)} onConfirm={() => void eraseForForgottenCode()} icon="safe"
        title={t('Cancellare Quadra da questo browser?')}
        body={t('Senza il codice nessuno può vedere i dati, nemmeno tu. Puoi cancellare l’archivio da questo browser e ripristinare il tuo ultimo backup cifrato o ricollegare la sincronizzazione. I movimenti non salvati in un backup andranno persi.')}
        confirmLabel={t('Cancella e ricomincia')} />
    </View>
  );
}

/** A plain cover while the iPhone shows the app switcher: the preview must not contain amounts. */
export function PrivacyCover() {
  return <View style={[StyleSheet.absoluteFill, styles.cover]}><BrandMark size={64} /></View>;
}

const styles = StyleSheet.create({
  page: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: color.bg, alignItems: 'center', justifyContent: 'center', padding: space.xxl },
  content: { alignItems: 'center', gap: space.xl, width: '100%', maxWidth: 360 },
  copy: { alignItems: 'center', gap: space.sm },
  muted: { color: color.textSecondary, textAlign: 'center' },
  cover: { backgroundColor: color.bg, alignItems: 'center', justifyContent: 'center' },
});
