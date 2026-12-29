import { randomUUID } from 'expo-crypto';
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { nextPersonColor, personColor } from '@/features/preferences/person-appearance';
import { useLanguage } from '@/i18n/use-language';
import { ArchiveStatus, Button, Card, EmptyState, Field, IconButton, ListRow, PageHeader, PersonAvatar, Screen, Sheet, useLayout } from '@/ui/components';
import { Icon } from '@/ui/icon';
import { categoryPalette, color, space, type } from '@/ui/theme';

type Draft = { id: string; name: string; color: string; isNew: boolean };

export default function PeopleScreen() {
  const { t } = useLanguage();
  const router = useRouter();
  const { state, setState, retry } = useLocalSnapshot();
  const [draft, setDraft] = useState<Draft>();
  const [error, setError] = useState<string>();
  const running = useRef(false);
  const people = state.status === 'ready' ? state.snapshot.reimbursements.people : [];
  const { desktop } = useLayout();
  const back = () => (router.canGoBack() ? router.back() : router.replace('/settings'));

  function add() {
    setError(undefined);
    setDraft({ id: randomUUID(), name: '', color: nextPersonColor(people), isNew: true });
  }

  const [busy, setBusy] = useState(false);
  async function save() {
    if (state.status !== 'ready' || !draft || running.current) return;
    const name = draft.name.trim();
    if (!name) return setError(t('Scrivi un nome.'));
    if (people.some(person => person.id !== draft.id && person.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
      return setError(t('Esiste già una persona con questo nome.'));
    }
    running.current = true;
    setBusy(true);
    try {
      await state.archive.savePerson({ id: draft.id, name, color: draft.color });
      setState({ status: 'ready', archive: state.archive, snapshot: await state.archive.snapshot() });
      setDraft(undefined);
    } catch {
      setError(t('Non sono riuscito a salvare. Riprova.'));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  return (
    <Screen tabBar={false} maxWidth={900}>
      <PageHeader title={t('Persone')} subtitle={t('Chi ti rimborsa o a chi presti dei soldi')} back={back}
        // With no people the empty state has the one "Aggiungi persona" button: no second white button (AUDIT PEO-01).
        actions={state.status !== 'ready' || people.length === 0 ? undefined : desktop
          ? <Button label={t('Nuova persona')} icon="plus" variant="light" compact onPress={add} />
          : <IconButton icon="plus" label={t('Nuova persona')} onPress={add} />} />
      {state.status !== 'ready' ? (
        <ArchiveStatus status={state.status} onRetry={retry} summary={false} />
      ) : people.length === 0 ? (
        <Card>
          <EmptyState icon="people" title={t('Non hai ancora aggiunto nessuna persona.')}
            body={t('Aggiungi chi di solito ti rimborsa: potrai sceglierlo con un tocco mentre registri una spesa.')}
            action={<Button label={t('Aggiungi persona')} icon="plus" variant="light" onPress={add} />} />
        </Card>
      ) : (
        <Card>
          <View style={{ gap: space.sm }}>
            {people.map(person => (
              <ListRow key={person.id} title={person.name} subtitle={t('Tocca per rinominare o cambiare colore')}
                right={<PersonAvatar name={person.name} tint={personColor(person)} size={30} />}
                onPress={() => { setError(undefined); setDraft({ id: person.id, name: person.name, color: personColor(person), isNew: false }); }} />
            ))}
          </View>
        </Card>
      )}

      <Sheet visible={!!draft} onClose={() => setDraft(undefined)} title={draft?.isNew ? t('Nuova persona') : t('Modifica persona')}>
        {draft && (
          <>
            <View style={{ alignItems: 'center' }}><PersonAvatar name={draft.name || '?'} tint={draft.color} size={64} /></View>
            <Field label={t('Nome')} value={draft.name} autoFocus onChangeText={name => setDraft({ ...draft, name })}
              placeholder={t('Per esempio un familiare o un amico')} onSubmitEditing={save} returnKeyType="done" />
            <Text style={type.label}>{t('Colore')}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
              {categoryPalette.map((swatch, index) => (
                <Pressable key={swatch} accessibilityRole="radio" accessibilityLabel={t('Colore {0}', String(index + 1))} accessibilityState={{ checked: swatch === draft.color }} hitSlop={4}
                  onPress={() => setDraft({ ...draft, color: swatch })}
                  style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: swatch, alignItems: 'center', justifyContent: 'center' }}>
                  {swatch === draft.color && <Icon name="check" size={18} tint={color.onSelected} />}
                </Pressable>
              ))}
            </View>
            {!!error && <Text accessibilityRole="alert" style={[type.caption, { color: color.negative }]}>{error}</Text>}
            <Button label={t('Salva')} icon="check" disabled={busy || !draft.name.trim()} onPress={save} />
          </>
        )}
      </Sheet>
    </Screen>
  );
}
