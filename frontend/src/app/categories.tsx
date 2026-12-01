import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { categoryAppearance } from '@/features/categories/appearance';
import { useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { useLanguage } from '@/i18n/use-language';
import { Button, Card, EmptyState, Field, IconBadge, ListRow, PageHeader, Screen, Segmented } from '@/ui/components';
import { color, type } from '@/ui/theme';

export default function CategoriesScreen() {
  const { t } = useLanguage();
  const router = useRouter();
  const { state, setState, retry } = useLocalSnapshot();
  const [kind, setKind] = useState<'expense' | 'income'>('expense');
  const [editing, setEditing] = useState<string>();
  const [name, setName] = useState('');
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function perform(work: () => Promise<unknown>, failure: string) {
    if (state.status !== 'ready' || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await work();
      setState({ status: 'ready', archive: state.archive, snapshot: await state.archive.snapshot() });
      setEditing(undefined);
    } catch {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  const back = () => (router.canGoBack() ? router.back() : router.dismissTo('/explore'));

  if (state.status !== 'ready') {
    return (
      <Screen tabBar={false}>
        <PageHeader title={t('Categorie')} back={back} />
        <Card><EmptyState icon="other" title={t(state.status === 'loading' ? 'Apertura archivio…' : 'Impossibile aprire l’archivio locale.')}
          action={state.status === 'error' ? <Button label={t('Riprova')} variant="secondary" onPress={retry} /> : undefined} /></Card>
      </Screen>
    );
  }

  const { snapshot, archive } = state;
  const usage = new Map<string, number>();
  for (const { movement } of snapshot.entries) {
    if ((movement.type === 'expense' || movement.type === 'income') && movement.categoryId) {
      usage.set(movement.categoryId, (usage.get(movement.categoryId) ?? 0) + 1);
    }
  }
  const categories = snapshot.categories.filter(item => item.type === kind);

  return (
    <Screen tabBar={false} maxWidth={760}>
      <PageHeader title={t('Categorie')} subtitle={t('Icone e colori seguono il nome della categoria.')} back={back} />
      <Segmented value={kind} onChange={value => { setKind(value); setEditing(undefined); }}
        options={[{ value: 'expense', label: t('Spese') }, { value: 'income', label: t('Entrate') }]} />
      <Card>
        <View style={styles.addRow}>
          <View style={{ flex: 1 }}>
            <Field placeholder={t(kind === 'expense' ? 'Nuova categoria di spesa' : 'Nuova categoria di entrata')} value={draft}
              onChangeText={setDraft} accessibilityLabel={t('Nuova categoria')} editable={!busy} />
          </View>
          <Button label={t('Aggiungi')} icon="plus" variant="light" compact disabled={busy || !draft.trim()} onPress={() => void perform(async () => {
            await archive.createCategory(draft, kind);
            setDraft('');
          }, t('Impossibile creare la categoria.'))} />
        </View>
        {draft.trim() !== '' && (
          <View style={styles.preview}>
            <IconBadge icon={categoryAppearance(draft, kind).icon} tint={categoryAppearance(draft, kind).color} size={30} />
            <Text style={type.caption}>{t('Anteprima')}</Text>
          </View>
        )}
      </Card>
      {error && <Text accessibilityRole="alert" style={{ color: color.negative }}>{error}</Text>}
      <View style={{ gap: 6 }}>
        {categories.length === 0 && <Card><EmptyState icon="other" title={t('Nessuna categoria')} /></Card>}
        {categories.map(item => {
          const look = categoryAppearance(name && editing === item.id ? name : item.name, item.type);
          const count = usage.get(item.id) ?? 0;
          if (editing === item.id) {
            return (
              <Card key={item.id}>
                <View style={styles.addRow}>
                  <IconBadge icon={look.icon} tint={look.color} />
                  <View style={{ flex: 1 }}>
                    <Field value={name} onChangeText={setName} autoFocus accessibilityLabel={t('Nome categoria')} editable={!busy} />
                  </View>
                </View>
                <View style={styles.actions}>
                  {count === 0 && <Button label={t('Elimina')} icon="trash" variant="danger" compact disabled={busy}
                    onPress={() => void perform(() => archive.deleteCategory(item.id), t('La categoria è in uso e non può essere eliminata.'))} />}
                  <View style={{ flex: 1 }} />
                  <Button label={t('Annulla')} variant="ghost" compact onPress={() => setEditing(undefined)} />
                  <Button label={t('Salva')} variant="light" compact disabled={busy || !name.trim()}
                    onPress={() => void perform(() => archive.renameCategory(item.id, name), t('Nome già usato o non valido.'))} />
                </View>
              </Card>
            );
          }
          return (
            <ListRow key={item.id} icon={look.icon} tint={look.color} title={item.name}
              subtitle={count ? `${count} ${t(count === 1 ? 'movimento' : 'movimenti')}` : t('Non usata')}
              onPress={() => { setEditing(item.id); setName(item.name); }}
              right={<Text style={type.caption}>{t('Modifica')}</Text>} />
          );
        })}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  addRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  preview: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
