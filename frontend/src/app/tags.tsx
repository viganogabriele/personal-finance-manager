import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { Text, View } from 'react-native';

import { tagKey, tagRenameCount, tagSummary, validTagName } from '@/features/insights/tags';
import type { TagTotals } from '@/features/insights/tags';
import { useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { useLanguage } from '@/i18n/use-language';
import { ArchiveStatus, Button, Card, EmptyState, Field, IconButton, ListRow, PageHeader, Screen, Sheet } from '@/ui/components';
import { color, space, type } from '@/ui/theme';
import { showToast } from '@/ui/toast';

/**
 * P7-03 · Impostazioni › Organizza › Etichette: every #tag with how many movements use it. A tag can be renamed; a new
 * name that is already a tag merges the two (#vacanze into #vacanza), with the number of movements that change shown
 * before confirming.
 */
export default function TagsScreen() {
  const { t } = useLanguage();
  const router = useRouter();
  const { key: rawKey } = useLocalSearchParams<{ key?: string }>();
  const openKey = rawKey ? tagKey(rawKey) : undefined;
  const { state, setState, retry } = useLocalSnapshot();
  const [editing, setEditing] = useState<{ key: string; label: string; name: string }>();
  const [opened, setOpened] = useState<string>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/settings'));

  const snapshot = state.status === 'ready' ? state.snapshot : undefined;
  const tags: TagTotals[] = useMemo(() => (snapshot ? tagSummary(snapshot.entries, snapshot.reimbursements, null)
    .sort((a, b) => a.label.localeCompare(b.label)) : []), [snapshot]);

  // A link from a tag's page ("Rinomina") opens its sheet once.
  if (openKey && opened !== openKey && state.status === 'ready') {
    setOpened(openKey);
    const tag = tags.find(item => item.key === openKey);
    if (tag) setEditing({ key: tag.key, label: tag.label, name: tag.label });
  }

  const name = editing?.name.trim().replace(/^#+/, '') ?? '';
  const valid = validTagName(name);
  const target = editing && tags.find(item => item.key === tagKey(name) && item.key !== editing.key);
  // Merging writes the spelling shown for the target; otherwise the name as typed.
  const newName = target ? target.label : name;
  const changes = useMemo(() => (editing && valid && snapshot ? tagRenameCount(snapshot.entries, editing.key, newName) : 0),
    [editing, valid, snapshot, newName]);
  // Nothing to do only when no movement would change: renaming "vacanza" to "vacanza" still unifies a "Vacanza".
  const unchanged = editing && valid && changes === 0;

  async function apply() {
    if (state.status !== 'ready' || !editing || !valid || unchanged || running.current) return;
    running.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const changed = await state.archive.renameTag(editing.key, newName, state.snapshot.generation);
      setState({ status: 'ready', archive: state.archive, snapshot: await state.archive.snapshot() });
      setEditing(undefined);
      showToast(t(changed === 1 ? '1 movimento aggiornato' : '{0} movimenti aggiornati', String(changed)));
      // Opened from the tag's page: go back to the page of its new name.
      if (openKey === editing.key) router.replace({ pathname: '/tag', params: { key: tagKey(newName) } });
    } catch {
      setError(t('Non sono riuscito a rinominare l’etichetta. Riprova.'));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  return (
    <Screen tabBar={false} maxWidth={900}>
      <PageHeader title={t('Etichette')} subtitle={t('Le #parole che scrivi nella nota')} back={back} />
      {state.status !== 'ready' ? (
        <ArchiveStatus status={state.status} onRetry={retry} summary={false} />
      ) : tags.length === 0 ? (
        <Card>
          <EmptyState icon="tag" title={t('Non usi ancora nessuna etichetta.')}
            body={t('Scrivi #vacanza nella nota di una spesa: in Analisi vedrai quanto è costato tutto ciò che ha quell’etichetta.')} />
        </Card>
      ) : (
        <Card>
          <View style={{ gap: space.sm }}>
            {tags.map(tag => (
              <View key={tag.key} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <ListRow icon="tag" tint={color.accent} title={`#${tag.label}`}
                    subtitle={t(tag.count === 1 ? '1 movimento' : '{0} movimenti', String(tag.count))}
                    onPress={() => router.push({ pathname: '/tag', params: { key: tag.key } })} />
                </View>
                <IconButton icon="edit" label={t('Rinomina #{0}', tag.label)}
                  onPress={() => { setError(undefined); setEditing({ key: tag.key, label: tag.label, name: tag.label }); }} />
              </View>
            ))}
          </View>
        </Card>
      )}

      <Sheet visible={!!editing} onClose={() => setEditing(undefined)} title={t('Rinomina #{0}', editing?.label ?? '')}>
        {editing && (
          <>
            <Field label={t('Nuovo nome')} value={editing.name} autoFocus onChangeText={value => setEditing({ ...editing, name: value })}
              onSubmitEditing={() => void apply()} />
            <Text accessibilityLiveRegion="polite" style={[type.caption, !valid && !!name && { color: color.negative }]}>
              {!name ? t('Scrivi il nuovo nome, senza spazi.')
                : !valid ? t('Una sola parola, senza spazi, virgole o #.')
                : unchanged ? t('È già il nome attuale.')
                : target ? t(changes === 1 ? '#{0} si unisce a #{1}: 1 movimento cambia.' : '#{0} si unisce a #{1}: {2} movimenti cambiano.',
                  editing.label, target.label, String(changes))
                : t(changes === 1 ? '1 movimento cambia.' : '{0} movimenti cambiano.', String(changes))}
            </Text>
            {!!error && <Text accessibilityRole="alert" style={[type.caption, { color: color.negative }]}>{error}</Text>}
            <Button label={target ? t('Unisci') : t('Rinomina')} icon="check" variant="light" disabled={busy || !valid || !!unchanged} onPress={() => void apply()} />
          </>
        )}
      </Sheet>
    </Screen>
  );
}
