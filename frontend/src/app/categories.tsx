import { useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { parseInterestCategories } from '@/domain/ledger/preferences';
import { categoryAppearance, categoryIcons, categoryLook } from '@/features/categories/appearance';
import { useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { useLanguage } from '@/i18n/use-language';
import { ArchiveStatus, Button, Card, CardHeader, Columns, ConfirmDialog, EmptyState, Field, IconBadge, ListRow, PageHeader, Screen, Segmented, useLayout } from '@/ui/components';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icon';
import { categoryPalette, color, space, type } from '@/ui/theme';

export default function CategoriesScreen() {
  const { t } = useLanguage();
  const router = useRouter();
  const { desktop } = useLayout();
  const { state, setState, retry } = useLocalSnapshot();
  const params = useLocalSearchParams<{ kind?: string }>();
  const [kind, setKind] = useState<'expense' | 'income'>(params.kind === 'income' ? 'income' : 'expense');
  const [editing, setEditing] = useState<string>();
  const [merging, setMerging] = useState(false);
  const [targetId, setTargetId] = useState<string>();
  const [confirmMerge, setConfirmMerge] = useState(false);
  const [name, setName] = useState('');
  const [style, setStyle] = useState<{ icon: IconName | null; color: string | null }>({ icon: null, color: null });
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const running = useRef(false);

  async function perform(work: () => Promise<unknown>, failure: string) {
    if (state.status !== 'ready' || running.current) return;
    running.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await work();
      setState({ status: 'ready', archive: state.archive, snapshot: await state.archive.snapshot() });
      closeEditor();
    } catch {
      setError(failure);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  function closeEditor() {
    setEditing(undefined);
    setMerging(false);
    setTargetId(undefined);
  }

  const back = () => (router.canGoBack() ? router.back() : router.dismissTo('/settings'));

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
    if ((movement.type === 'expense' || movement.type === 'income') && movement.categoryId) {
      usage.set(movement.categoryId, (usage.get(movement.categoryId) ?? 0) + 1);
    }
  }
  const categories = snapshot.categories.filter(item => item.type === kind);

  const active = categories.filter(category => !category.archived);
  const archived = categories.filter(category => category.archived);
  const item = categories.find(category => category.id === editing);
  const targets = active.filter(category => category.id !== editing);
  const look = item && categoryAppearance(name || item.name, item.type, style);
  const count = item ? usage.get(item.id) ?? 0 : 0;
  const interestIds = parseInterestCategories(snapshot.preferences.interest_categories);
  const mergeTarget = targets.find(target => target.id === targetId)?.name ?? '';
  const editor = item && look && (merging ? (
      <Card>
        <CardHeader icon="transfer" title={t('Unisci categorie')} />
        <Text style={type.body}>{t('Scegli la categoria che conserva movimenti e budget di {0}.', item.name)}</Text>
        <Text style={type.caption}>{t('I limiti dello stesso mese e della stessa valuta verranno sommati.')}</Text>
        {targets.map(target => {
          const look = categoryLook(target);
          return <ListRow key={target.id} title={target.name} icon={look.icon} tint={look.color} selected={target.id === targetId}
            onPress={() => { if (!busy) setTargetId(target.id); }} />;
        })}
        <View style={styles.actions}>
          <Button label={t('Annulla')} variant="ghost" compact disabled={busy}
            onPress={() => { setMerging(false); setTargetId(undefined); }} />
          <Button label={t('Unisci')} variant="danger" compact disabled={busy || !targets.some(target => target.id === targetId)}
            onPress={() => setConfirmMerge(true)} />
        </View>
        <ConfirmDialog visible={confirmMerge && !!targetId} busy={busy} onClose={() => setConfirmMerge(false)} icon="transfer"
          title={t('Unire {0} in {1}?', item.name, mergeTarget)}
          body={t('Movimenti e budget di {0} passano a {1}. I limiti dello stesso mese e della stessa valuta verranno sommati.', item.name, mergeTarget)}
          confirmLabel={t('Unisci')} onConfirm={() => {
            setConfirmMerge(false);
            if (targetId) void perform(() => archive.mergeCategories(item.id, targetId), t('Impossibile unire le categorie.'));
          }} />
      </Card>
  ) : (
    <Card>
      <View style={styles.addRow}>
        <IconBadge icon={look.icon} tint={look.color} />
        <View style={{ flex: 1 }}>
          <Field value={name} onChangeText={setName} autoFocus accessibilityLabel={t('Nome categoria')} editable={!busy} />
        </View>
      </View>
      <Text style={type.label}>{t('Icona')}</Text>
      <View style={styles.swatches}>
        {categoryIcons.map(icon => (
          <Pressable key={icon} accessibilityRole="button" accessibilityLabel={icon} aria-selected={look.icon === icon}
            onPress={() => setStyle({ ...style, icon })}
            style={[styles.iconChoice, look.icon === icon && { backgroundColor: look.color }]}>
            <Icon name={icon} size={18} tint={look.icon === icon ? color.onSelected : color.textSecondary} />
          </Pressable>
        ))}
      </View>
      <Text style={type.label}>{t('Colore')}</Text>
      <View style={styles.swatches}>
        {categoryPalette.map(swatch => (
          <Pressable key={swatch} accessibilityRole="button" accessibilityLabel={swatch} aria-selected={look.color === swatch}
            onPress={() => setStyle({ ...style, color: swatch })}
            style={[styles.colorChoice, { backgroundColor: swatch }, look.color === swatch && styles.colorSelected]} />
        ))}
      </View>
      {!!(style.icon || style.color) && (
        <Button label={t('Torna a icona e colore automatici')} variant="ghost" compact onPress={() => setStyle({ icon: null, color: null })} />
      )}
      {item.type === 'income' && (
        <Button label={interestIds.has(item.id) ? t('Conta come rendimento: sì') : t('Conta come rendimento: no')} icon="chartUp" variant="secondary" compact disabled={busy}
          onPress={() => void perform(() => {
            const next = new Set(interestIds);
            if (!next.delete(item.id)) next.add(item.id);
            return archive.savePreference('interest_categories', next.size ? [...next].join(',') : null);
          }, t('Impossibile aggiornare la categoria.'))} />
      )}
      <View style={styles.actions}>
        {targets.length > 0 && <Button label={t('Unisci con un’altra categoria')} icon="transfer" variant="secondary" compact disabled={busy}
          onPress={() => { setMerging(true); setError(undefined); }} />}
        <Button label={t(item.archived ? 'Riattiva categoria' : 'Archivia categoria')} variant="secondary" compact disabled={busy}
          onPress={() => void perform(() => archive.setCategoryArchived(item.id, !item.archived),
            t('Impossibile aggiornare lo stato della categoria.'))} />
      </View>
      <View style={styles.actions}>
        {count === 0 && <Button label={t('Elimina')} icon="trash" variant="danger" compact disabled={busy}
          onPress={() => void perform(() => archive.deleteCategory(item.id), t('La categoria è in uso e non può essere eliminata.'))} />}
        <View style={{ flex: 1 }} />
        <Button label={t('Annulla')} variant="ghost" compact onPress={closeEditor} />
        <Button label={t('Salva')} variant="light" compact disabled={busy || !name.trim()}
          onPress={() => void perform(async () => {
            if (name.trim() !== item.name) await archive.renameCategory(item.id, name);
            await archive.setCategoryStyle(item.id, style.icon, style.color);
          }, t('Nome già usato o non valido.'))} />
      </View>
    </Card>
  ));

  function categoryRow(category: typeof categories[number]) {
    const look = categoryLook(category);
    const count = usage.get(category.id) ?? 0;
    return (
      <View key={category.id} style={styles.stack}>
        <ListRow icon={look.icon} tint={look.color} title={category.name} selected={editing === category.id}
          subtitle={[count ? `${count} ${t(count === 1 ? 'movimento' : 'movimenti')}` : t('Non usata'),
            parseInterestCategories(snapshot.preferences.interest_categories).has(category.id) ? t('Rendimento') : ''].filter(Boolean).join(' · ')}
          onPress={() => {
            if (busy) return;
            setEditing(category.id);
            setName(category.name);
            setStyle({ icon: (category.icon as IconName | null) ?? null, color: category.color });
            setMerging(false);
            setTargetId(undefined);
            setError(undefined);
          }}
          right={<Icon name="forward" size={14} tint={color.textMuted} />} />
        {!desktop && editing === category.id && editor}
      </View>
    );
  }

  return (
    <Screen tabBar={false} maxWidth={1000}>
      <PageHeader title={t('Categorie')} subtitle={t('Gestisci le categorie di spesa e di entrata.')} back={back} />
      <Segmented value={kind} onChange={value => { if (!busy) { setKind(value); closeEditor(); } }}
        options={[{ value: 'expense', label: t('Spese') }, { value: 'income', label: t('Entrate') }]} />
      {!!error && <Text accessibilityRole="alert" style={{ color: color.negative }}>{error}</Text>}
      <Columns ratios={[1, 1.15]}>{[
        <View key="edit" style={styles.column}>
            <Card>
              <CardHeader icon="plus" title={t('Nuova categoria')} />
              <View style={styles.addRow}>
                <View style={{ flex: 1 }}>
                  <Field placeholder={t(kind === 'expense' ? 'Nuova categoria di spesa' : 'Nuova categoria di entrata')} value={draft}
                    onChangeText={setDraft} accessibilityLabel={t('Nuova categoria')} editable={!busy} />
                </View>
                <Button label={t('Aggiungi')} icon="plus" variant="light" compact disabled={busy || !draft.trim()} onPress={() => void perform(async () => {
                  await archive.createCategory(draft, kind);
                  setDraft('');
                }, t('Impossibile creare la categoria. Se è archiviata, riattivala.'))} />
              </View>
              {draft.trim() !== '' && (
                <View style={styles.preview}>
                  <IconBadge icon={categoryAppearance(draft, kind).icon} tint={categoryAppearance(draft, kind).color} size={30} />
                  <Text style={type.caption}>{t('Anteprima')}</Text>
                </View>
              )}
            </Card>
          {desktop && editor}
        </View>,
        <View key="categories" style={styles.column}>
          <Card>
            <CardHeader icon="list" title={t('Categorie attive')} />
            {active.length === 0 && <EmptyState icon="other" title={t('Nessuna categoria')} />}
            {active.map(categoryRow)}
          </Card>
          {archived.length > 0 && <Card>
            <CardHeader icon="inbox" title={t('Categorie archiviate')} />
            {archived.map(categoryRow)}
          </Card>}
        </View>,
      ]}</Columns>
    </Screen>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space.sm },
  column: { gap: space.lg },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  preview: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  iconChoice: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: color.surfaceRaised },
  colorChoice: { width: 32, height: 32, borderRadius: 16 },
  colorSelected: { borderWidth: 3, borderColor: color.selected },
});
