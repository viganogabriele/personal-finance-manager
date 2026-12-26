import { Linking, Platform, Text, View } from 'react-native';

import type { AlertType } from '@/features/insights/weekly';
import { useLock } from '@/features/lock/store';
import { useLanguage } from '@/i18n/use-language';
import { SettingRow, SettingsGroup } from '@/ui/components';
import type { IconName } from '@/ui/icon';
import { showToast } from '@/ui/toast';
import { space, type } from '@/ui/theme';

import { alertNotificationsAvailable, enableAlertNotifications } from './notifications';
import { setAlertNotify, setAlertType, useAlertSettings } from './settings';

const rows: { type: AlertType; icon: IconName; title: string }[] = [
  { type: 'budget', icon: 'target', title: 'Budget al limite' },
  { type: 'unusual', icon: 'expense', title: 'Spesa insolita' },
  { type: 'low_balance', icon: 'balance', title: 'Saldo sotto zero' },
  { type: 'refund_waiting', icon: 'people', title: 'Rimborso in ritardo' },
  { type: 'weekly_summary', icon: 'calendar', title: 'Riepilogo della domenica' },
];

/**
 * "Avvisi" in Impostazioni (P7-05): one switch per type, for the "La tua settimana" card and, on the phone, for the
 * notifications. The notification permission is asked only when the notifications are turned on.
 */
export function AlertSettings() {
  const { t } = useLanguage();
  const settings = useAlertSettings();
  const { active: locked } = useLock();

  async function toggleNotify() {
    if (settings.notify) {
      setAlertNotify(false);
      return;
    }
    if (!await enableAlertNotifications()) {
      showToast(t('Permetti le notifiche di Quadra nelle impostazioni del telefono.'),
        { label: t('Impostazioni'), onPress: () => void Linking.openSettings() }, 'error');
    }
  }

  return (
    <SettingsGroup title={t('Avvisi')}>
      {rows.map(row => (
        <SettingRow key={row.type} icon={row.icon} title={t(row.title)} value={settings.types[row.type] ? t('Attivo') : t('Disattivato')}
          onPress={() => setAlertType(row.type, !settings.types[row.type])} />
      ))}
      {alertNotificationsAvailable ? (
        <SettingRow icon="phone" title={t('Notifiche sul telefono')} value={settings.notify ? t('Attive') : t('Disattivate')}
          onPress={() => void toggleNotify()} last />
      ) : null}
      <View style={{ paddingHorizontal: 14, paddingVertical: space.md, gap: space.xs }}>
        <Text style={type.caption}>{t('Budget all’80 % e al 100 %, spesa oltre il triplo del solito, saldo previsto sotto zero entro 7 giorni, rimborso atteso da più di 30 giorni, riepilogo la domenica alle 19.')}</Text>
        <Text style={type.caption}>
          {alertNotificationsAvailable
            ? locked ? t('Con il blocco attivo le notifiche non mostrano importi.') : t('Un avviso arriva una volta sola per la stessa cosa.')
            : Platform.OS === 'web' ? t('Sul Web gli avvisi compaiono nella card La tua settimana, in Home.')
              : t('In Expo Go gli avvisi compaiono nella card La tua settimana; le notifiche arrivano con l’app installata.')}
        </Text>
      </View>
    </SettingsGroup>
  );
}
