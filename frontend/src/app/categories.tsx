import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { movementCategoryIds } from '@/domain/ledger/category-parts';
import { parseInterestCategories } from '@/domain/ledger/preferences';
import { categoryLook } from '@/features/categories/appearance';
import { CategoryEditor } from '@/features/categories/category-editor';
import type { CategoryEditorTarget } from '@/features/categories/category-editor';
import { useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { useLanguage } from '@/i18n/use-language';
import { ArchiveStatus, Button, Card, CardHeader, Columns, EmptyState, ListRow, PageHeader, Screen, Segmented } from '@/ui/components';
import { Icon } from '@/ui/icon';
import { color } from '@/ui/theme';

/**
 * Every category of a kind as a list, archived ones included (reached from Impostazioni and `/categories?kind=income`).
 * Creating and editing use the same editor as the Categorie page; ordering is dragged there.
 */
export default function CategoriesScreen() {
  const { t } = useLanguage();
  const router = useRouter();
  const { state, setState, retry } = useLocalSnapshot();
  const params = useLocalSearchParams<{ kind?: string }>();
  const [kind, setKind] = useState<'expense' | 'income'>(params.kind === 'income' ? 'income' : 'expense');
  const [editor, setEditor] = useState<CategoryEditorTarget>();
  const back = () => (router.canGoBack() ? router.back() : router.dismissTo('/settings'));
  const create = <Button label={t('Nuova categoria')} icon="plus" variant="light" compact onPress={() => setEditor({ mode: 'create', kind })} />;

  if (state.status !== 'ready') {
    return (
      <Screen tabBar={false}>
        <PageHeader title={t('Categorie')} back={back} />
        <ArchiveStatus status={state.status} onRetry={retry} summary={false} />
      </Screen>
    );
  }

  const { snapshot, archive } = state;
  const usage = new Map<string, number>();
  for (const { movement } of snapshot.entries) {
    // A split movement is in use by each of its categories (P7-02).
    for (const id of movementCategoryIds(movement)) usage.set(id, (usage.get(id) ?? 0) + 1);
  }
  const interestIds = parseInterestCategories(snapshot.preferences.interest_categories);
  const categories = snapshot.categories.filter(item => item.type === kind);
  const active = categories.filter(category => !category.archived);
  const archived = categories.filter(category => category.archived);

  const row = (category: typeof categories[number]) => {
    const look = categoryLook(category);
    const count = usage.get(category.id) ?? 0;
    return (
      <ListRow key={category.id} flat icon={look.icon} tint={category.archived ? color.textMuted : look.color} title={category.name}
        subtitle={[count ? `${count} ${t(count === 1 ? 'movimento' : 'movimenti')}` : t('Non usata'),
          interestIds.has(category.id) ? t('Rendimento') : ''].filter(Boolean).join(', ')}
        onPress={() => setEditor({ mode: 'edit', id: category.id })}
        right={<Icon name="edit" size={15} tint={color.textSecondary} />} />
    );
  };

  return (
    <Screen tabBar={false} maxWidth={1000}>
      <PageHeader title={t('Categorie')} subtitle={t('Gestisci le categorie di spesa e di entrata.')} back={back} actions={create} />
      <View style={styles.kind}>
        <Segmented value={kind} onChange={setKind} options={[{ value: 'expense', label: t('Spese') }, { value: 'income', label: t('Entrate') }]} />
      </View>
      <Columns ratios={[1.2, 1]}>{[
        <Card key="active">
          <CardHeader icon="list" title={t('Categorie attive')} />
          {active.length === 0 && <EmptyState icon="other" title={t('Nessuna categoria')} />}
          {active.map(row)}
        </Card>,
        <Card key="archived">
          <CardHeader icon="inbox" title={t('Categorie archiviate')} />
          {archived.length === 0 && <EmptyState icon="inbox" title={t('Nessuna categoria archiviata')} />}
          {archived.map(row)}
        </Card>,
      ]}</Columns>
      <CategoryEditor target={editor} onClose={() => setEditor(undefined)} snapshot={snapshot} archive={archive}
        onChanged={async () => setState({ status: 'ready', archive, snapshot: await archive.snapshot() })} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  kind: { maxWidth: 360, width: '100%' },
});
