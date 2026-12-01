import { NativeTabs } from 'expo-router/native-tabs';

import { palette } from '@/features/local-ledger/presentation';
import { useLanguage } from '@/i18n/use-language';

export default function AppTabs() {
  const { t } = useLanguage();

  return (
    <NativeTabs
      backgroundColor={palette.background}
      tintColor={palette.lavender}
      iconColor={{ default: palette.secondary, selected: palette.lavender }}
      labelStyle={{ default: { color: palette.secondary }, selected: { color: palette.lavender } }}>
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>{t('Oggi')}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'house', selected: 'house.fill' }} md="home" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="movements">
        <NativeTabs.Trigger.Label>{t('Movimenti')}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="list.bullet" md="receipt_long" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="accounts">
        <NativeTabs.Trigger.Label>{t('Conti')}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'wallet.bifold', selected: 'wallet.bifold.fill' }} md="account_balance_wallet" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="explore">
        <NativeTabs.Trigger.Label>{t('Altro')}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="ellipsis.circle" md="more_horiz" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
