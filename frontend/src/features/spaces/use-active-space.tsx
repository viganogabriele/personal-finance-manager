import { useSyncExternalStore } from 'react';
import { ScrollView, StyleSheet } from 'react-native';

import type { Space } from '@/domain/ledger/spaces';
import { useLanguage } from '@/i18n/use-language';
import { Chip } from '@/ui/components';
import { space } from '@/ui/theme';

let currentSpaceId: string | null = null;
const listeners = new Set<() => void>();

export function getActiveSpaceId(): string | null {
  return currentSpaceId;
}

export function setActiveSpaceId(next: string | null) {
  if (currentSpaceId === next) return;
  currentSpaceId = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useActiveSpaceId(): string | null {
  return useSyncExternalStore(subscribe, getActiveSpaceId, getActiveSpaceId);
}

/**
 * Top space selector (Personale / Casa / ...). Hidden when no shared spaces exist so
 * personal-only users see zero extra chrome.
 */
export function SpaceSwitcher({ spaces }: { spaces: readonly Space[] }) {
  const { t } = useLanguage();
  const activeId = useActiveSpaceId();
  const visible = spaces.filter(item => !item.archived && item.kind === 'shared');
  if (visible.length === 0) return null;
  const resolved = visible.some(item => item.id === activeId) ? activeId : null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.strip} contentContainerStyle={styles.row}>
      <Chip icon="wallet" label={t('Personale')} selected={resolved === null} onPress={() => setActiveSpaceId(null)} />
      {visible.map(item => (
        <Chip key={item.id} icon="house" label={item.name} selected={resolved === item.id}
          onPress={() => setActiveSpaceId(item.id)} />
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  strip: { flexGrow: 0 },
  row: { flexDirection: 'row', gap: space.sm, paddingVertical: 2 },
});
