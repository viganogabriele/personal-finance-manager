import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { movementCategoryIds } from '@/domain/ledger/category-parts';
import { parseInterestCategories } from '@/domain/ledger/preferences';
import type { LedgerArchive } from '@/features/local-ledger/archive';
import type { LedgerSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { useLanguage } from '@/i18n/use-language';
import { Button, ChoiceRow, ConfirmDialog, Field, IconBadge, Segmented, Sheet, useLayout } from '@/ui/components';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icon';
import { categoryPalette, color, font, radius, space, type } from '@/ui/theme';

import { categoryAppearance, categoryIcons, categoryLook } from './appearance';
import { CategoryTile } from './category-tile';
import { displayCategoryColor, nextCategoryColor } from './palette';

type Kind = 'expense' | 'income';
/** What the editor is open on: a new category of a kind (changeable) or an existing one. */
export type CategoryEditorTarget = { mode: 'create'; kind: Kind } | { mode: 'edit'; id: string };

/**
 * The one editor of categories, used by the Categorie page and the management list in Impostazioni: name, icon, colour,
 * kind (only when creating: the archive cannot move a category to the other kind), "conta come rendimento" for income,
 * and for an existing category the order, merge, archive and delete. The tile on top previews every change live.
 */
export function CategoryEditor({ target, onClose, snapshot, archive, onChanged }: {
  target?: CategoryEditorTarget;
  onClose: () => void;
  snapshot: LedgerSnapshot;
  archive: LedgerArchive;
  /** Called after every write, to read the archive again. */
  onChanged: () => Promise<void>;
}) {
  const { t } = useLanguage();
  const { desktop } = useLayout();
  const editing = target?.mode === 'edit' ? snapshot.categories.find(category => category.id === target.id) : undefined;
  const title = target?.mode === 'edit' ? t('Modifica categoria') : t('Nuova categoria');
  // A new key for every opening: the form starts from the category (or empty) each time.
  const key = target ? (target.mode === 'edit' ? `edit:${target.id}` : `create:${target.kind}`) : undefined;
  return (
    <Sheet visible={!!target && (target.mode === 'create' || !!editing)} onClose={onClose} title={title} width={desktop ? 560 : undefined}>
      {target && key && (target.mode === 'create' || editing) && (
        <EditorForm key={key} target={target} category={editing} snapshot={snapshot} archive={archive} onChanged={onChanged} onClose={onClose} />
      )}
    </Sheet>
  );
}

function EditorForm({ target, category, snapshot, archive, onChanged, onClose }: {
  target: CategoryEditorTarget;
  category?: LedgerSnapshot['categories'][number];
  snapshot: LedgerSnapshot;
  archive: LedgerArchive;
  onChanged: () => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useLanguage();
  const { desktop } = useLayout();
  // Ten icons a row in the desktop window, nine on the phone; the ten colours always fit one row.
  const iconSlot = desktop ? '10%' : '11.11%';
  const interestIds = parseInterestCategories(snapshot.preferences.interest_categories);
  const [kind, setKind] = useState<Kind>(category?.type ?? (target.mode === 'create' ? target.kind : 'expense'));
  const [name, setName] = useState(category?.name ?? '');
  const [icon, setIcon] = useState<IconName | null>((category?.icon as IconName | null | undefined) ?? null);
  const [tint, setTint] = useState<string | null>(category?.color ?? null);
  const [interest, setInterest] = useState(category ? interestIds.has(category.id) : false);
  const [view, setView] = useState<'form' | 'merge'>('form');
  const [mergeInterest, setMergeInterest] = useState<boolean>();
  const [mergeId, setMergeId] = useState<string>();
  const [confirm, setConfirm] = useState<'merge' | 'delete'>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const running = useRef(false);

  // A new category previews the tint the archive will give it (the least used among its siblings).
  const siblings = snapshot.categories.filter(item => item.type === kind && !item.archived && item.id !== category?.id);
  const fallbackTint = displayCategoryColor(nextCategoryColor(siblings.map(item => item.color)));
  const look = categoryAppearance(name, kind, { icon, color: tint ?? (category ? null : fallbackTint) });
  const usage = category ? snapshot.entries.filter(({ movement }) => movementCategoryIds(movement).includes(category.id)).length : 0;
  const active = snapshot.categories.filter(item => item.type === kind && !item.archived);
  const position = category ? active.findIndex(item => item.id === category.id) : -1;
  const targets = active.filter(item => item.id !== category?.id);
  const mergeTarget = targets.find(item => item.id === mergeId);

  async function perform(work: () => Promise<unknown>, failure: string, close = true) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await work();
      await onChanged();
      if (close) onClose();
    } catch {
      setError(failure);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  async function saveInterest(id: string) {
    if (kind !== 'income' || interest === interestIds.has(id)) return;
    const next = new Set(interestIds);
    if (interest) next.add(id); else next.delete(id);
    await archive.savePreference('interest_categories', next.size ? [...next].join(',') : null);
  }

  function save() {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (!category) {
      // createCategory hands back an existing category of the same name: say so instead of silently reusing it.
      if (siblings.some(item => item.name === trimmed)) { setError(t('Nome già usato o non valido.')); return; }
      void perform(async () => {
        const id = await archive.createCategory(trimmed, kind);
        if (icon || tint) await archive.setCategoryStyle(id, icon, tint);
        // The new tile takes the place of "Nuova", after the others (a fresh row would sort first).
        if (siblings.length) await archive.saveCategoryOrder([...siblings.map(item => item.id).filter(item => item !== id), id]);
        await saveInterest(id);
      }, t('Impossibile creare la categoria. Se è archiviata, riattivala.'));
      return;
    }
    void perform(async () => {
      if (trimmed !== category.name) await archive.renameCategory(category.id, trimmed);
      if (icon !== (category.icon ?? null) || tint !== (category.color ?? null)) await archive.setCategoryStyle(category.id, icon, tint);
      await saveInterest(category.id);
    }, t('Nome già usato o non valido.'));
  }

  if (view === 'merge' && category) {
    const needsChoice = category.type === 'income' && mergeTarget && interestIds.has(category.id) !== interestIds.has(mergeTarget.id);
    return (
      <>
        <Text style={type.body}>{t('Scegli la categoria che conserva movimenti e budget di {0}.', category.name)}</Text>
        <View style={styles.list}>
          {targets.map(item => {
            const itemLook = categoryLook(item);
            return <ChoiceRow key={item.id} title={item.name} icon={itemLook.icon} tint={itemLook.color} selected={item.id === mergeId}
              onPress={() => { if (!busy) { setMergeId(item.id); setMergeInterest(undefined); } }} />;
          })}
        </View>
        {needsChoice && (
          <>
            <Text style={type.body}>{t('Tutte le entrate delle due categorie conteranno come rendimento?')}</Text>
            <View style={styles.list}>
              {[true, false].map(value => (
                <ChoiceRow key={String(value)} title={value ? t('Sì') : t('No')} icon={value ? 'chartUp' : 'close'}
                  tint={color.accent} selected={mergeInterest === value} onPress={() => setMergeInterest(value)} />
              ))}
            </View>
          </>
        )}
        {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
        <View style={styles.footer}>
          <Button label={t('Indietro')} variant="ghost" compact disabled={busy} onPress={() => { setView('form'); setMergeId(undefined); }} />
          <View style={{ flex: 1 }} />
          <Button label={t('Unisci')} icon="transfer" variant="danger" compact disabled={busy || !mergeTarget || (!!needsChoice && mergeInterest === undefined)} onPress={() => setConfirm('merge')} />
        </View>
        <ConfirmDialog visible={confirm === 'merge' && !!mergeTarget} busy={busy} onClose={() => setConfirm(undefined)} icon="transfer"
          title={t('Unire {0} in {1}?', category.name, mergeTarget?.name ?? '')}
          body={t('Movimenti e budget di {0} passano a {1}. I limiti dello stesso mese e della stessa valuta verranno sommati.', category.name, mergeTarget?.name ?? '')}
          confirmLabel={t('Unisci')} onConfirm={() => {
            setConfirm(undefined);
            if (mergeTarget) void perform(() => archive.mergeCategories(category.id, mergeTarget.id, needsChoice ? mergeInterest : undefined), t('Impossibile unire le categorie.'));
          }} />
      </>
    );
  }

  return (
    <>
      <View style={styles.preview}>
        <CategoryTile label={name.trim() || t('Nuova categoria')} look={look} muted={!!category?.archived} style={styles.previewTile} />
        <View style={styles.previewMeta}>
          <View style={[styles.kindPill, { borderColor: kind === 'income' ? color.positive : color.border }]}>
            <Icon name={kind === 'income' ? 'income' : 'expense'} size={12} tint={kind === 'income' ? color.positive : color.textSecondary} />
            <Text style={styles.kindText}>{t(kind === 'income' ? 'Entrata' : 'Spesa')}</Text>
          </View>
          {category && (
            <Text style={type.caption}>
              {usage ? `${usage} ${t(usage === 1 ? 'movimento' : 'movimenti')}` : t('Non usata')}
              {category.archived ? `, ${t('Archiviata').toLowerCase()}` : ''}
            </Text>
          )}
        </View>
      </View>

      <Field label={t('Nome')} value={name} onChangeText={setName} autoFocus={!category} editable={!busy} maxLength={40}
        placeholder={t(kind === 'expense' ? 'Nuova categoria di spesa' : 'Nuova categoria di entrata')}
        onSubmitEditing={save} returnKeyType="done" />

      {!category && (
        <View style={styles.section}>
          <Text style={type.label}>{t('Tipo')}</Text>
          <Segmented value={kind} onChange={value => { if (!busy) setKind(value); }}
            options={[{ value: 'expense', label: t('Spesa') }, { value: 'income', label: t('Entrata') }]} />
        </View>
      )}

      <View style={styles.section}>
        <Text style={type.label}>{t('Icona')}</Text>
        <View style={styles.swatches}>
          {categoryIcons.map(item => {
            const selected = look.icon === item;
            return (
              <View key={item} style={[styles.slot, { width: iconSlot }]}>
                <Pressable accessibilityRole="radio" accessibilityLabel={t('Icona {0}', String(categoryIcons.indexOf(item) + 1))} accessibilityState={{ checked: selected }} hitSlop={4}
                  onPress={() => setIcon(item)}
                  style={({ hovered }) => [styles.iconChoice, !desktop && styles.iconChoiceSmall, hovered && !selected && styles.choiceHover, selected && { backgroundColor: look.color }]}>
                  <Icon name={item} size={18} tint={selected ? color.onSelected : color.textSecondary} />
                </Pressable>
              </View>
            );
          })}
        </View>
      </View>

      <View style={styles.section}>
        <Text style={type.label}>{t('Colore')}</Text>
        <View style={styles.swatches}>
          {categoryPalette.map((swatch, index) => {
            const selected = look.color === swatch;
            return (
              <View key={swatch} style={[styles.slot, styles.colorCell]}>
                <Pressable accessibilityRole="radio" accessibilityLabel={t('Colore {0}', String(index + 1))} accessibilityState={{ checked: selected }} hitSlop={5}
                  onPress={() => setTint(swatch)} style={[styles.colorRing, !desktop && styles.colorRingSmall, selected && { borderColor: swatch }]}>
                  <View style={[styles.colorChoice, !desktop && styles.colorChoiceSmall, { backgroundColor: swatch }]}>
                    {selected && <Icon name="check" size={14} tint={color.onSelected} />}
                  </View>
                </Pressable>
              </View>
            );
          })}
        </View>
      </View>

      {kind === 'income' && (
        <Pressable accessibilityRole="switch" accessibilityState={{ checked: interest }} aria-checked={interest} accessibilityLabel={t('Conta come rendimento')}
          onPress={() => setInterest(!interest)} style={({ hovered }) => [styles.toggleRow, hovered && styles.choiceHover]}>
          <IconBadge icon="chartUp" tint={color.positive} size={34} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={type.bodyStrong}>{t('Conta come rendimento')}</Text>
            <Text style={type.caption}>{t('Le entrate di questa categoria valgono come interessi e dividendi negli investimenti.')}</Text>
          </View>
          <View style={[styles.track, interest && styles.trackOn]}><View style={[styles.knob, interest && styles.knobOn]} /></View>
        </Pressable>
      )}

      {category && (
        <View style={styles.manage}>
          {!category.archived && active.length > 1 && (
            <View style={styles.section}>
              <Text style={type.label}>{t('Posizione {0} di {1}', String(position + 1), String(active.length))}</Text>
              <View style={styles.actions}>
                <Button label={t('Sposta prima')} icon="moveUp" variant="secondary" compact disabled={busy || position <= 0} style={styles.grow}
                  onPress={() => void perform(() => archive.moveCategory(category.id, -1), t('Non sono riuscito a spostare la categoria. Riprova.'), false)} />
                <Button label={t('Sposta dopo')} icon="moveDown" variant="secondary" compact disabled={busy || position >= active.length - 1} style={styles.grow}
                  onPress={() => void perform(() => archive.moveCategory(category.id, 1), t('Non sono riuscito a spostare la categoria. Riprova.'), false)} />
              </View>
            </View>
          )}
          <View style={styles.actions}>
            {targets.length > 0 && !category.archived && (
              <Button label={t('Unisci')} icon="transfer" variant="secondary" compact disabled={busy}
                onPress={() => { setView('merge'); setError(undefined); }} />
            )}
            <Button label={t(category.archived ? 'Riattiva' : 'Archivia')} icon="inbox" variant="secondary" compact disabled={busy}
              onPress={() => void perform(() => archive.setCategoryArchived(category.id, !category.archived), t('Impossibile aggiornare lo stato della categoria.'))} />
            {usage === 0 && (
              <Button label={t('Elimina')} icon="trash" variant="danger" compact disabled={busy} onPress={() => setConfirm('delete')} />
            )}
          </View>
        </View>
      )}

      {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      <View style={styles.footer}>
        <Button label={t('Annulla')} variant="ghost" compact onPress={onClose} />
        <View style={{ flex: 1 }} />
        <Button label={category ? t('Salva') : t('Crea categoria')} variant="light" compact disabled={busy || !name.trim()} onPress={save} />
      </View>
      {category && (
        <ConfirmDialog visible={confirm === 'delete'} busy={busy} onClose={() => setConfirm(undefined)}
          title={t('Eliminare {0}?', category.name)} body={t('La categoria non è usata da nessun movimento e sparirà dall’elenco.')}
          confirmLabel={t('Elimina')} onConfirm={() => {
            setConfirm(undefined);
            void perform(() => archive.deleteCategory(category.id), t('La categoria è in uso e non può essere eliminata.'));
          }} />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  preview: { flexDirection: 'row', alignItems: 'center', gap: space.lg, padding: space.md, borderRadius: radius.inset,
    backgroundColor: color.surfaceInset, borderWidth: 1, borderColor: color.border },
  previewTile: { width: 112, height: 84 },
  previewMeta: { flex: 1, gap: space.sm, alignItems: 'flex-start' },
  kindPill: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 28, paddingHorizontal: 10, borderRadius: radius.pill, borderWidth: 1,
    backgroundColor: color.surfaceRaised },
  kindText: { fontFamily: font.semibold, fontSize: 12.5, color: color.text },
  section: { gap: space.sm },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -3 },
  slot: { padding: 2.5 },
  iconChoice: { height: 44, borderRadius: radius.button, alignItems: 'center', justifyContent: 'center', backgroundColor: color.surfaceRaised },
  choiceHover: { backgroundColor: color.surfacePressed },
  colorCell: { width: '10%', alignItems: 'center' },
  iconChoiceSmall: { height: 40 },
  colorRingSmall: { width: 34, height: 34 },
  colorChoiceSmall: { width: 26, height: 26 },
  colorRing: { width: 40, height: 40, borderRadius: radius.round, borderWidth: 2, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  colorChoice: { width: 30, height: 30, borderRadius: radius.round, alignItems: 'center', justifyContent: 'center' },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.inset, backgroundColor: color.surfaceRaised },
  track: { width: 44, height: 26, borderRadius: radius.pill, backgroundColor: color.surfacePressed, padding: 3 },
  trackOn: { backgroundColor: color.positive },
  knob: { width: 20, height: 20, borderRadius: radius.round, backgroundColor: color.surface },
  knobOn: { transform: [{ translateX: 18 }] },
  manage: { gap: space.sm, paddingTop: space.md, borderTopWidth: 1, borderTopColor: color.border },
  grow: { flex: 1 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  list: { gap: 2 },
  error: { ...type.caption, color: color.negative },
  footer: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingTop: space.xs },
});
