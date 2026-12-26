import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { AppState, Platform, StyleSheet, Text, View } from 'react-native';

import { useLanguage } from '@/i18n/use-language';
import { BrandMark } from '@/ui/brand-mark';
import { Button, ConfirmDialog } from '@/ui/components';
import type { IconName } from '@/ui/icon';
import { color, space, type } from '@/ui/theme';

import { deviceAuthKind, deviceAuthSupported } from './device-auth';
import type { DeviceAuthKind } from './device-auth';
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

const authIcons: Record<DeviceAuthKind, IconName> = { face: 'faceId', fingerprint: 'fingerprint', passcode: 'safe' };

/** The icon of the way this device unlocks: the usual one of the platform until the phone has answered. */
export function useDeviceAuthIcon() {
  const [kind, setKind] = useState<DeviceAuthKind>(Platform.OS === 'ios' ? 'face' : Platform.OS === 'android' ? 'fingerprint' : 'passcode');
  useEffect(() => {
    let active = true;
    void deviceAuthKind().then(value => { if (active) setKind(value); });
    return () => { active = false; };
  }, []);
  return authIcons[kind];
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
  const [reset, setReset] = useState<'pending' | 'blocked' | 'failed'>();
  const resetting = reset === 'pending' || reset === 'blocked';
  const wait = useWait(settings.blockedUntil);
  const icon = useDeviceAuthIcon();
  const prompted = useRef(false);

  // Phone: ask at once, only the first time Quadra is on screen. After "Annulla" the button stays, without a loop.
  const promptOnce = useEffectEvent((appState: string | null | undefined) => {
    if (prompted.current || appState !== 'active') return;
    prompted.current = true;
    void unlockWithDevice(t('Sblocca Quadra'), t('Annulla'));
  });
  useEffect(() => {
    if (!deviceAuthSupported) return;
    promptOnce(AppState.currentState);
    // Locked while in the background: the question comes when the app is back.
    const subscription = AppState.addEventListener('change', state => promptOnce(state));
    return () => subscription.remove();
  }, []);

  async function code(value: string) {
    const result = await unlockWithCode(value);
    if (!result.ok) setError(result.waitUntil > Date.now() ? undefined : t('Codice sbagliato. Riprova.'));
  }

  async function erase() {
    setReset('pending');
    try {
      await eraseForForgottenCode(() => setReset('blocked'));
    } catch {
      setReset('failed');
    }
  }

  function closeReset() {
    if (resetting) return;
    setForgot(false);
    setReset(undefined);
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
          <Button label={t('Sblocca')} icon={icon} fit onPress={() => void unlockWithDevice(t('Sblocca Quadra'), t('Annulla'))} />
        ) : (
          <>
            <PinPad title={t('Codice di Quadra')} disabled={wait > 0 || resetting} onComplete={code}
              error={wait > 0 ? t('Troppi tentativi. Riprova tra {0} secondi.', String(wait)) : error} />
            {canEraseForForgottenCode && <Button label={t('Hai dimenticato il codice?')} variant="ghost" compact fit style={{ alignSelf: 'center' }} onPress={() => setForgot(true)} />}
          </>
        )}
      </View>
      <ConfirmDialog visible={forgot} onClose={closeReset} onConfirm={() => void erase()} icon="safe" busy={resetting}
        title={t('Cancellare Quadra da questo browser?')}
        body={reset === 'blocked' ? t('Chiudi le altre schede di Quadra per completare la cancellazione.')
          : reset === 'pending' ? t('Cancellazione dell’archivio in corso…')
          : reset === 'failed' ? t('Impossibile completare la cancellazione. Riprova.')
          : t('Questa operazione elimina l’archivio locale. Potrai ripristinare i dati da un backup cifrato o dalla sincronizzazione. I movimenti presenti solo in questo browser andranno persi.')}
        confirmLabel={t('Cancella')} />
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
