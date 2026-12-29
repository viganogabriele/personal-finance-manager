import { useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { categoryAppearance } from '@/features/categories/appearance';
import { defaultStarterKeys, starterCategories } from '@/features/categories/starter';
import type { LedgerArchive } from '@/features/local-ledger/archive';
import { useLanguage } from '@/i18n/use-language';
import { Button, Card, CardHeader, Chip } from '@/ui/components';
import { color, space, type } from '@/ui/theme';

/**
 * First categories for someone who starts from zero (P6-01). Common ones are ticked; one tap creates them with
 * icon and colour, in the app language. Shown on Home while the archive has accounts but no category.
 */
export function StarterCategoriesCard({ archive, onDone }: { archive: LedgerArchive; onDone: () => Promise<void> }) {
  const { t, language } = useLanguage();
  const [chosen, setChosen] = useState(defaultStarterKeys);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const toggle = (key: string) => setChosen(current => {
    const next = new Set(current);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });

  const running = useRef(false);
  async function create() {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(false);
    try {
      const ids = { expense: [] as string[], income: [] as string[] };
      for (const item of starterCategories) {
        if (chosen.has(item.key)) ids[item.type].push(await archive.createCategory(item.names[language], item.type));
      }
      // The tiles follow the list (the everyday ones first), not the alphabet.
      await archive.saveCategoryOrder(ids.expense);
      await archive.saveCategoryOrder(ids.income);
      await onDone();
    } catch {
      setError(true);
      // Some categories may already exist: reload, so a second tap cannot create them twice.
      await onDone().catch(() => undefined);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  const group = (kind: 'expense' | 'income') => (
    <View style={styles.group}>
      <Text style={type.label}>{t(kind === 'expense' ? 'Spese' : 'Entrate')}</Text>
      <View style={styles.chips}>
        {starterCategories.filter(item => item.type === kind).map(item => {
          const look = categoryAppearance(item.names[language], kind);
          return <Chip key={item.key} label={item.names[language]} icon={look.icon} tint={look.color}
            selected={chosen.has(item.key)} onPress={() => { if (!busy) toggle(item.key); }} />;
        })}
      </View>
    </View>
  );

  return (
    <Card>
      <CardHeader icon="grid" title={t('Scegli le categorie per iniziare')} />
      <Text style={type.caption}>
        {t('Le categorie dicono dove vanno i soldi. Tocca per scegliere: potrai rinominarle, cambiare icona e colore o aggiungerne altre quando vuoi.')}
      </Text>
      {group('expense')}
      {group('income')}
      {error && <Text accessibilityRole="alert" style={styles.error}>{t('Impossibile creare le categorie. Riprova.')}</Text>}
      <View style={styles.actions}>
        <Button icon="check" fit disabled={busy || chosen.size === 0} onPress={() => void create()}
          label={chosen.size === 1 ? t('Crea 1 categoria') : t('Crea {0} categorie', String(chosen.size))} />
        <Button variant="ghost" fit disabled={busy} href="/categories" label={t('Crea le mie categorie')} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  group: { gap: space.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
  error: { ...type.caption, color: color.negative },
});
