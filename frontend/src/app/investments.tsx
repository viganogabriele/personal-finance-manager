import { StyleSheet, Text, View } from 'react-native';

import { AssetsSwitch } from '@/features/accounts/assets-switch';
import { useLanguage } from '@/i18n/use-language';
import { Button, Card, EmptyState, IconBadge, PageHeader, Screen, useLayout } from '@/ui/components';
import type { IconName } from '@/ui/icon';
import { color, space, type } from '@/ui/theme';

/** Placeholder for the investments area (V2-10): no data model yet, only what is coming. */
export default function InvestmentsScreen() {
  const { t } = useLanguage();
  const { desktop } = useLayout();
  const coming: { icon: IconName; title: string; body: string }[] = [
    { icon: 'chartUp', title: t('Titoli e fondi'), body: t('Azioni, ETF e fondi con quantità, prezzo medio e valore di oggi.') },
    { icon: 'balance', title: t('Patrimonio completo'), body: t('Il saldo totale unirà liquidità e investimenti.') },
    { icon: 'calendar', title: t('Andamento nel tempo'), body: t('Guadagni e perdite per mese, separati dai versamenti.') },
  ];
  return (
    <Screen>
      <PageHeader title={t('Investimenti')} />
      <AssetsSwitch value="investments" />
      <View style={[styles.columns, desktop && styles.columnsDesktop]}>
        <Card style={desktop ? { flex: 1 } : undefined}>
          <EmptyState icon="chartUp" title={t('In arrivo')}
            body={t('Qui vedrai i tuoi investimenti accanto ai conti. Per ora Quadra registra solo la liquidità.')}
            action={<Button label={t('Torna ai conti')} variant="secondary" icon="wallet" href="/accounts" />} />
        </Card>
        <Card style={desktop ? { flex: 1 } : undefined}>
          <Text accessibilityRole="header" style={type.cardTitle}>{t('Cosa arriverà')}</Text>
          {coming.map(item => (
            <View key={item.title} style={styles.row}>
              <IconBadge icon={item.icon} tint={color.accent} size={40} />
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text style={type.bodyStrong}>{item.title}</Text>
                <Text style={type.caption}>{item.body}</Text>
              </View>
            </View>
          ))}
        </Card>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  columns: { gap: space.lg },
  columnsDesktop: { flexDirection: 'row', alignItems: 'stretch' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56 },
});
