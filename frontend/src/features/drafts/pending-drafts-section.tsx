import { Link, useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { LedgerArchive } from '@/features/local-ledger/archive';
import { DraftCard } from '@/features/local-ledger/draft-card';
import type { LedgerSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { useLanguage } from '@/i18n/use-language';
import { useLayout } from '@/ui/components';
import { Icon } from '@/ui/icon';
import { color, font, radius, space, type, withAlpha } from '@/ui/theme';

import { confirmDraftCard, discardDraft } from './draft-actions';
import { useDraftQueue } from './use-draft-queue';
import { useDraftRunner } from './use-draft-runner';

/**
 * "Da confermare (N)" at the top of Movimenti: the drafts waiting for review as quick cards, so a Wallet payment or a
 * saved draft becomes an expense with one tap where the movements are. Nothing is rendered when the queue is empty.
 */
export function PendingDraftsSection({ snapshot, archive, onChanged }: {
  snapshot: LedgerSnapshot;
  archive: LedgerArchive;
  onChanged: () => Promise<void> | void;
}) {
  const { t } = useLanguage();
  const router = useRouter();
  const { desktop } = useLayout();
  const { queue } = useDraftQueue();
  const { busy, error, run } = useDraftRunner(archive, onChanged);
  const pending = queue.drafts.filter(draft => draft.status === 'pending');
  if (pending.length === 0) return null;
  // One card at a time on the phone (the next one shows after a tap), two on desktop.
  const shown = pending.slice(0, desktop ? 2 : 1);
  const failure = t('Controlla importo, data, conto e categoria. La spesa da abbinare deve corrispondere alla bozza.');

  return (
    <View style={[styles.section, !desktop && styles.sectionPhone]} accessibilityRole="summary" aria-label={t('Da confermare')}>
      <View style={styles.header}>
        <View style={styles.dot} />
        <Text accessibilityRole="header" style={styles.title}>{t('Da confermare')}</Text>
        <View style={styles.count}><Text style={styles.countText}>{pending.length}</Text></View>
        <Text numberOfLines={1} style={[type.caption, styles.hint]}>{desktop ? t('non ancora nei saldi') : ''}</Text>
        <Link href="/drafts" asChild>
          <Pressable accessibilityRole="link" accessibilityLabel={t('Apri Da rivedere')} hitSlop={8} style={styles.all}>
            <Text style={styles.allText}>{pending.length > shown.length ? t('Tutte ({0})', pending.length) : t('Rivedi')}</Text>
            <Icon name="forward" size={12} tint={color.accent} />
          </Pressable>
        </Link>
      </View>
      {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      <View style={styles.grid}>
        {shown.map(draft => (
          <View key={draft.id} style={styles.cell}>
            <DraftCard draft={draft} snapshot={snapshot} rules={queue.rules} preferences={snapshot.preferences} busy={busy}
              onConfirm={choice => void run(async store => {
                const { refundFailed } = await confirmDraftCard(store, draft, choice);
                return refundFailed ? t('Spesa registrata, ma il rimborso no. Aggiungilo dal movimento.') : t('Spesa registrata.');
              }, failure)}
              onEdit={() => router.push({ pathname: '/drafts', params: { id: draft.id } })}
              onDiscard={() => void run(async store => {
                await discardDraft(store, draft.id);
                return t('Bozza scartata.');
              }, t('Impossibile scartare la bozza.'))} />
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: space.sm, padding: space.md, borderRadius: radius.card, borderWidth: 1, borderColor: withAlpha(color.warning, 0.35),
    backgroundColor: withAlpha(color.warning, 0.06) },
  /** On the phone the cards sit on the page: no tinted box around them, only the header marks the section. */
  sectionPhone: { padding: 0, borderWidth: 0, backgroundColor: 'transparent' },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: 4, minHeight: 28 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: color.warning },
  title: { fontFamily: font.semibold, fontSize: 15, color: color.text },
  count: { minWidth: 22, height: 20, borderRadius: 10, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center',
    backgroundColor: withAlpha(color.warning, 0.18) },
  countText: { fontFamily: font.bold, fontSize: 11.5, color: color.warning },
  hint: { flex: 1, minWidth: 0 },
  all: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 32 },
  allText: { fontFamily: font.semibold, fontSize: 13.5, color: color.accent },
  error: { fontFamily: font.medium, fontSize: 13, color: color.negative, paddingHorizontal: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  cell: { flexGrow: 1, flexBasis: 300, minWidth: 0 },
});
