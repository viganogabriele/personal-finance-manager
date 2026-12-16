import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform, Text, View } from 'react-native';

import { useLock } from '@/features/lock/store';
import { useLanguage } from '@/i18n/use-language';
import { SettingRow, SettingsGroup } from '@/ui/components';
import { type } from '@/ui/theme';

import { setWidgetHideAmounts, useWidgetHideAmounts, widgetAmountsHidden } from './settings';

/** "Widget" in Impostazioni (P3-04 iOS, P5-03 Android): whether the widgets show amounts. Until chosen, it follows the lock. */
export function WidgetSettings() {
  const { t } = useLanguage();
  const choice = useWidgetHideAmounts();
  const { active } = useLock();
  // Widgets exist only in the installed iPhone or Android app, not on the Web or Expo Go.
  if ((Platform.OS !== 'ios' && Platform.OS !== 'android') || Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return null;
  const hidden = widgetAmountsHidden(active, choice);
  return (
    <SettingsGroup title={t('Widget')}>
      <SettingRow icon="grid" title={t('Importi nei widget')} value={hidden ? t('Nascosti') : t('Visibili')}
        onPress={() => setWidgetHideAmounts(!hidden)} last />
      <View style={{ paddingHorizontal: 14, paddingBottom: 12 }}>
        <Text style={type.caption}>{t('Con il blocco attivo gli importi sono nascosti finché non scegli diversamente.')}</Text>
      </View>
    </SettingsGroup>
  );
}
