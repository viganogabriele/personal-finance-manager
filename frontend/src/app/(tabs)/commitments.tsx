import { View } from 'react-native';

import { useLanguage } from '@/i18n/use-language';
import { Card, CardHeader, Columns, ListRow, PageHeader, Screen } from '@/ui/components';
import type { IconName } from '@/ui/icon';
import type { Href } from 'expo-router';
import { color, space } from '@/ui/theme';

type Item = { title: string; subtitle: string; icon: IconName; tint: string; href: Href };

const owed: Item[] = [
  { title: 'Da ricevere', subtitle: 'Spese che ti devono rimborsare', icon: 'arrowDown', tint: color.positive, href: '/reimbursements' },
  { title: 'Prestiti fatti', subtitle: 'Soldi che hai prestato a un amico', icon: 'people', tint: color.blue,
    href: { pathname: '/debts', params: { direction: 'receivable' } } },
];
const owing: Item[] = [
  { title: 'Da pagare', subtitle: 'Debiti tuoi verso una banca o altri', icon: 'arrowUp', tint: color.negative, href: '/debts' },
  { title: 'Abbonamenti', subtitle: 'Pagamenti che si rinnovano da soli', icon: 'repeat', tint: color.purple, href: '/subscriptions' },
];

/** Where money owed to you, money you owe and recurring payments live (provisional list until the Impegni redesign, D1). */
export default function CommitmentsScreen() {
  const { t } = useLanguage();
  const section = (title: string, icon: IconName, items: Item[]) => (
    <Card key={title}>
      <CardHeader icon={icon} title={t(title)} />
      <View style={{ gap: space.sm }}>
        {items.map(item => <ListRow key={item.title} icon={item.icon} tint={item.tint} title={t(item.title)} subtitle={t(item.subtitle)} href={item.href} />)}
      </View>
    </Card>
  );
  return (
    <Screen>
      <PageHeader title={t('Impegni')} />
      <Columns>
        {[section('Ti devono', 'arrowDown', owed), section('Devi tu', 'arrowUp', owing)]}
      </Columns>
    </Screen>
  );
}
