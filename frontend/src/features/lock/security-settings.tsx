import { useState } from 'react';
import { Linking, Platform, Text, View } from 'react-native';

import { useLanguage } from '@/i18n/use-language';
import { Button, SettingRow, SettingsGroup, Sheet } from '@/ui/components';
import { Picker } from '@/ui/picker';
import { showToast } from '@/ui/toast';
import { color, space, type } from '@/ui/theme';

import { deviceAuthStatus, deviceAuthSupported } from './device-auth';
import { useDeviceAuthIcon, useWait } from './lock-screen';
import { PinPad } from './pin-pad';
import { lockDelays } from './policy';
import type { LockDelay } from './policy';
import { checkLockCode, confirmWithDevice, disableLock, enableDeviceLock, saveLockCode, setLockDelay, useLock } from './store';

/** Web code flows: choose a code (twice), or first prove the current one to turn the lock off or change the code. */
type CodeFlow = { goal: 'enable' | 'disable' | 'change'; step: 'current' | 'new' | 'repeat'; first?: string; error?: string };

const delayLabels: Record<LockDelay, string> = { 0: 'Subito', 60: 'Dopo 1 minuto', 300: 'Dopo 5 minuti' };

/** "Sicurezza" in Impostazioni (P7-01): lock on/off, when to ask again and, on the Web, the 6-digit code. */
export function SecuritySettings() {
  const { t } = useLanguage();
  const { active, settings } = useLock();
  const [choosingDelay, setChoosingDelay] = useState(false);
  const [flow, setFlow] = useState<CodeFlow>();
  const [notReady, setNotReady] = useState(false);
  const wait = useWait(settings.blockedUntil);
  const icon = useDeviceAuthIcon();
  const android = Platform.OS === 'android';

  async function toggle() {
    if (!deviceAuthSupported) {
      setFlow(active ? { goal: 'disable', step: 'current' } : { goal: 'enable', step: 'new' });
      return;
    }
    if (active) {
      if (await confirmWithDevice(t('Sblocca per disattivare il blocco'), t('Annulla'))) {
        disableLock();
        showToast(t('Blocco disattivato'));
      }
      return;
    }
    // A phone without Face ID, Touch ID or passcode cannot lock the app: say what to do instead of turning it on.
    if (await deviceAuthStatus() !== 'ready') { setNotReady(true); return; }
    if (await confirmWithDevice(t('Attiva il blocco di Quadra'), t('Annulla'))) {
      enableDeviceLock();
      showToast(t('Blocco attivato'));
    }
  }

  async function code(value: string) {
    if (!flow) return;
    if (flow.step === 'current') {
      const result = await checkLockCode(value);
      if (!result.ok) { setFlow({ ...flow, error: result.waitUntil > Date.now() ? undefined : t('Codice sbagliato. Riprova.') }); return; }
      if (flow.goal === 'disable') {
        disableLock();
        setFlow(undefined);
        showToast(t('Blocco disattivato'));
      } else setFlow({ goal: flow.goal, step: 'new' });
    } else if (flow.step === 'new') {
      setFlow({ goal: flow.goal, step: 'repeat', first: value });
    } else if (value !== flow.first) {
      setFlow({ goal: flow.goal, step: 'new', error: t('I due codici non coincidono. Scegline uno di nuovo.') });
    } else {
      await saveLockCode(value);
      setFlow(undefined);
      showToast(flow.goal === 'enable' ? t('Blocco attivato') : t('Codice cambiato'));
    }
  }

  const flowTitle = flow?.goal === 'enable' ? t('Attiva il blocco') : flow?.goal === 'disable' ? t('Disattiva il blocco') : t('Cambia codice');
  const padTitle = flow?.step === 'current' ? t('Scrivi il codice attuale') : flow?.step === 'repeat' ? t('Scrivi di nuovo il codice') : t('Scegli un codice di 6 cifre');
  const explanation = t('Il codice protegge dagli sguardi, non cifra i dati del browser: per quello c’è il backup cifrato.');

  return (
    <View style={{ gap: space.sm }}>
      <SettingsGroup title={t('Sicurezza')}>
        <SettingRow icon={icon} title={t('Blocca Quadra')} value={active ? t('Attivo') : t('Disattivato')}
          valueTint={active ? color.positive : undefined} onPress={() => void toggle()} last={!active} />
        {active && <SettingRow icon="calendar" title={t('Chiedi lo sblocco')} value={t(delayLabels[settings.delay])}
          onPress={() => setChoosingDelay(true)} last={deviceAuthSupported} />}
        {active && !deviceAuthSupported && <SettingRow icon="key" title={t('Cambia codice')} onPress={() => setFlow({ goal: 'change', step: 'current' })} last />}
      </SettingsGroup>
      <Text style={type.caption}>{!deviceAuthSupported ? explanation
        : android ? t('Con impronta digitale, sblocco col volto o PIN del telefono. Saldi e movimenti restano nascosti anche nelle app recenti e negli screenshot.')
          : t('Con Face ID, Touch ID o il codice dell’iPhone. Saldi e movimenti restano nascosti anche nell’anteprima delle app aperte.')}</Text>

      <Picker visible={choosingDelay} onClose={() => setChoosingDelay(false)} title={t('Chiedi lo sblocco')} value={String(settings.delay)}
        onChange={value => { setLockDelay(Number(value) as LockDelay); setChoosingDelay(false); }}
        options={lockDelays.map(delay => ({ value: String(delay), label: t(delayLabels[delay]),
          subtitle: delay === 0 ? t('Ogni volta che torni a Quadra') : t('Se torni prima, Quadra resta aperta') }))} />

      <Sheet visible={!!flow} onClose={() => setFlow(undefined)} title={flowTitle}>
        {!!flow && (
          <>
            {flow.goal === 'enable' && flow.step === 'new' && <Text style={type.caption}>{explanation}</Text>}
            <PinPad key={`${flow.goal}-${flow.step}`} title={padTitle} onComplete={code} disabled={flow.step === 'current' && wait > 0}
              error={flow.step === 'current' && wait > 0 ? t('Troppi tentativi. Riprova tra {0} secondi.', String(wait)) : flow.error} />
          </>
        )}
      </Sheet>

      <Sheet visible={notReady} onClose={() => setNotReady(false)}
        title={android ? t('Prima imposta lo sblocco del telefono') : t('Prima imposta lo sblocco dell’iPhone')}>
        <Text style={type.body}>{android
          ? t('Per bloccare Quadra il telefono deve avere impronta digitale, sblocco col volto o un codice. Aprili da Impostazioni → Sicurezza → Blocco schermo, poi torna qui e riprova.')
          : t('Per bloccare Quadra l’iPhone deve avere Face ID, Touch ID o un codice. Aprili da Impostazioni → Face ID e codice, poi torna qui e riprova.')}</Text>
        <Button label={t('Apri Impostazioni')} variant="secondary" onPress={() => { setNotReady(false); void Linking.openSettings(); }} />
        <Button label={t('Ho capito')} variant="light" onPress={() => setNotReady(false)} />
      </Sheet>
    </View>
  );
}
