import type { Href } from 'expo-router';
import { View } from 'react-native';

import { changeLanguage, useLanguage } from '@/i18n/use-language';
import { Card, CardHeader, Columns, ListRow, PageHeader, Screen, Segmented } from '@/ui/components';
import type { IconName } from '@/ui/icon';
import { color } from '@/ui/theme';

type Item = { title: string; subtitle: string; icon: IconName; tint: string; href: Href };

const money: Item[] = [
  { title: 'Categorie', subtitle: 'Crea, rinomina ed elimina', icon: 'other', tint: color.orange, href: '/categories' },
  { title: 'Obiettivi e valute', subtitle: 'Risparmi, cambi e totale in un’altra valuta', icon: 'target', tint: color.positive, href: '/plan' },
  { title: 'Abbonamenti', subtitle: 'Pagamenti ricorrenti', icon: 'subscription', tint: color.purple, href: '/subscriptions' },
  { title: 'Calendario e previsione', subtitle: 'Saldo dei prossimi 30 giorni', icon: 'calendar', tint: color.blue, href: '/forecast' },
];
const people: Item[] = [
  { title: 'Da ricevere', subtitle: 'Rimborsi che ti devono', icon: 'arrowDown', tint: color.positive, href: '/reimbursements' },
  { title: 'Da pagare', subtitle: 'Debiti verso altre persone', icon: 'arrowUp', tint: color.negative, href: '/debts' },
  { title: 'Prestiti concessi', subtitle: 'Soldi che hai prestato', icon: 'people', tint: color.warning,
    href: { pathname: '/debts', params: { direction: 'receivable' } } },
  { title: 'Da rivedere', subtitle: 'Bozze da confermare', icon: 'inbox', tint: color.textSecondary, href: '/drafts' },
];
const data: Item[] = [
  { title: 'Importa da 1Money', subtitle: 'CSV esportato dall’app', icon: 'download', tint: color.orange, href: '/import' },
  { title: 'Backup, export e riconciliazione', subtitle: 'Copia cifrata, CSV, storico', icon: 'upload', tint: color.blue, href: '/archive' },
  { title: 'Sincronizzazione cifrata', subtitle: 'Facoltativa, sul tuo server', icon: 'sync', tint: color.purple, href: '/sync' },
  { title: 'Prova la demo', subtitle: 'Dati di esempio separati', icon: 'beauty', tint: color.warning, href: '/demo' },
];

export default function SettingsScreen() {
  const { language, t } = useLanguage();
  const section = (title: string, icon: IconName, items: Item[]) => (
    <Card>
      <CardHeader icon={icon} title={t(title)} />
      <View style={{ gap: 6 }}>
        {items.map(item => <ListRow key={item.title} icon={item.icon} tint={item.tint} title={t(item.title)} subtitle={t(item.subtitle)} href={item.href} />)}
      </View>
    </Card>
  );
  return (
    <Screen>
      <PageHeader title={t('Impostazioni')} />
      <Columns>
        {[
          <View key="l" style={{ gap: 16 }}>
            {section('Gestione dei soldi', 'wallet', money)}
            {section('Persone e bozze', 'people', people)}
          </View>,
          <View key="r" style={{ gap: 16 }}>
            {section('Dati', 'inbox', data)}
            <Card>
              <CardHeader icon="language" title={t('Lingua')} />
              <Segmented value={language} onChange={changeLanguage}
                options={[{ value: 'it', label: 'Italiano' }, { value: 'en', label: 'English' }]} />
            </Card>
          </View>,
        ]}
      </Columns>
    </Screen>
  );
}
