import { useRouter } from 'expo-router';
import type { Href } from 'expo-router';
import { View } from 'react-native';

import { changeLanguage, useLanguage } from '@/i18n/use-language';
import { Card, CardHeader, Columns, ListRow, PageHeader, Screen, Segmented } from '@/ui/components';
import type { IconName } from '@/ui/icon';
import { color, space } from '@/ui/theme';

type Item = { title: string; subtitle: string; icon: IconName; tint: string; href: Href };

const organize: Item[] = [
  { title: 'Categorie', subtitle: 'Crea, rinomina, unisci e archivia', icon: 'other', tint: color.orange, href: '/categories' },
];
const data: Item[] = [
  { title: 'Importa da 1Money', subtitle: 'Storico dei movimenti in CSV', icon: 'download', tint: color.orange, href: '/import' },
  { title: 'Backup ed export', subtitle: 'Copia cifrata e riconciliazione', icon: 'upload', tint: color.blue, href: '/archive' },
];
const app: Item[] = [
  { title: 'Sincronizzazione cifrata', subtitle: 'Facoltativa, sul tuo server', icon: 'sync', tint: color.purple, href: '/sync' },
];

export default function SettingsScreen() {
  const { language, t } = useLanguage();
  const router = useRouter();
  const section = (title: string, icon: IconName, items: Item[]) => (
    <Card key={title}>
      <CardHeader icon={icon} title={t(title)} />
      <View style={{ gap: space.sm }}>
        {items.map(item => <ListRow key={item.title} icon={item.icon} tint={item.tint} title={t(item.title)} subtitle={t(item.subtitle)} href={item.href} />)}
      </View>
    </Card>
  );
  return (
    <Screen tabBar={false}>
      <PageHeader title={t('Impostazioni')} back={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      <Columns>
        {[
          section('Organizza', 'grid', organize),
          section('Dati', 'inbox', data),
        ]}
      </Columns>
      <Columns>
        {[
          <Card key="language">
            <CardHeader icon="language" title={t('Lingua')} />
            <Segmented value={language} onChange={changeLanguage}
              options={[{ value: 'it', label: 'Italiano' }, { value: 'en', label: 'English' }]} />
          </Card>,
          section('App', 'settings', app),
        ]}
      </Columns>
    </Screen>
  );
}
