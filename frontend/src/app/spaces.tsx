import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { accountsInSpace, memberSpendingBreakdown } from '@/domain/ledger/spaces';
import type { SpaceRole } from '@/domain/ledger/spaces';
import { getLocalArchive } from '@/features/local-ledger/database';
import { useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { setActiveSpaceId, useActiveSpaceId } from '@/features/spaces/use-active-space';
import { useLanguage } from '@/i18n/use-language';
import {
  Amount, Button, Card, CardHeader, Chip, Columns, EmptyState, Field, Inset, LoadingState, PageHeader, ProgressBar, Screen, Segmented,
} from '@/ui/components';
import { color, space, type as typography } from '@/ui/theme';

const roleLabels: Record<SpaceRole, string> = {
  owner: 'Proprietario',
  editor: 'Può modificare',
  viewer: 'Può vedere',
};

/** P8-02 · Shared spaces management: create spaces, assign accounts, invite members with permissions, and see "chi ha speso cosa". */
export default function SpacesScreen() {
  const { t } = useLanguage();
  const router = useRouter();
  const { state, refresh } = useLocalSnapshot();
  const activeSpaceId = useActiveSpaceId();
  const [selectedId, setSelectedId] = useState<string | null>(activeSpaceId);
  const [newName, setNewName] = useState('');
  const [memberLabel, setMemberLabel] = useState('');
  const [memberRole, setMemberRole] = useState<'editor' | 'viewer'>('editor');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const snapshot = state.status === 'ready' ? state.snapshot : undefined;
  const spaces = (snapshot?.spaces ?? []).filter(item => !item.archived && item.kind === 'shared');
  const selected = spaces.find(item => item.id === selectedId) ?? spaces[0] ?? null;

  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await work();
      await refresh();
    } catch {
      setError(t('Non sono riuscito a salvare. Riprova.'));
    } finally {
      setBusy(false);
    }
  }

  async function createSpace() {
    const name = newName.trim();
    if (!name) return;
    await run(async () => {
      const archive = await getLocalArchive();
      if (!archive) throw new Error('Archive unavailable');
      const id = `space-${Date.now()}`;
      await archive.saveSpace({ id, name, kind: 'shared' });
      await archive.saveSpaceMember({ spaceId: id, memberId: 'owner', label: t('Tu'), role: 'owner', status: 'active' });
      setNewName('');
      setSelectedId(id);
      setActiveSpaceId(id);
    });
  }

  async function inviteMember() {
    const label = memberLabel.trim();
    if (!selected || !label) return;
    await run(async () => {
      const archive = await getLocalArchive();
      if (!archive) throw new Error('Archive unavailable');
      const memberId = `member-${Date.now()}`;
      await archive.saveSpaceMember({ spaceId: selected.id, memberId, label, role: memberRole, status: 'active' });
      setMemberLabel('');
    });
  }

  async function toggleRole(memberId: string, label: string, current: SpaceRole) {
    if (!selected || current === 'owner') return;
    const next: SpaceRole = current === 'editor' ? 'viewer' : 'editor';
    await run(async () => {
      const archive = await getLocalArchive();
      if (!archive) throw new Error('Archive unavailable');
      await archive.saveSpaceMember({ spaceId: selected.id, memberId, label, role: next, status: 'active' });
    });
  }

  async function revokeMember(memberId: string, label: string, role: SpaceRole) {
    if (!selected || role === 'owner') return;
    await run(async () => {
      const archive = await getLocalArchive();
      if (!archive) throw new Error('Archive unavailable');
      await archive.saveSpaceMember({ spaceId: selected.id, memberId, label, role, status: 'revoked' });
    });
  }

  async function toggleAccountInSpace(accountId: string, inSpace: boolean) {
    if (!selected) return;
    await run(async () => {
      const archive = await getLocalArchive();
      if (!archive) throw new Error('Archive unavailable');
      await archive.assignAccountSpace(accountId, inSpace ? null : selected.id);
    });
  }

  const members = selected ? (snapshot?.spaceMembers ?? []).filter(m => m.spaceId === selected.id) : [];
  const breakdown = selected && snapshot
    ? memberSpendingBreakdown(snapshot.entries.map(e => e.movement), snapshot.accounts, snapshot.spaceMembers, selected.id)
    : [];
  const totalSpent = breakdown.reduce((sum, row) => sum + row.spentMinor, 0);
  const openAccounts = (snapshot?.accounts ?? []).filter(a => !a.archived);

  return (
    <Screen tabBar={false}>
      <PageHeader title={t('Spazi condivisi')}
        subtitle={t('Conti condivisi con chi scegli tu; i conti personali restano privati.')}
        back={() => (router.canGoBack() ? router.back() : router.replace('/settings'))} />
      {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      {!snapshot ? <LoadingState summary={false} rows={3} /> : (
        <Columns ratios={[1.05, 1]}>{[
          <View key="left" style={styles.stack}>
            <Card>
              <CardHeader icon="house" title={t('Nuovo spazio condiviso')} />
              <Field label={t('Nome dello spazio')} value={newName} onChangeText={setNewName} placeholder={t('Per esempio, Casa')} />
              <Button label={t('Crea spazio')} icon="plus" fit disabled={busy || !newName.trim()} onPress={() => void createSpace()} />
            </Card>
            <Card>
              <CardHeader icon="people" title={t('I tuoi spazi')} />
              {spaces.length === 0 ? (
                <EmptyState icon="house" title={t('Nessuno spazio condiviso')}
                  body={t('Crea uno spazio come Casa per condividere conti e spese con i familiari mantenendo privati i conti personali.')} />
              ) : (
                <View style={styles.chips}>
                  <Chip icon="wallet" label={t('Personale')} selected={activeSpaceId === null} onPress={() => setActiveSpaceId(null)} />
                  {spaces.map(item => (
                    <Chip key={item.id} icon="house" label={item.name} selected={selected?.id === item.id}
                      onPress={() => { setSelectedId(item.id); setActiveSpaceId(item.id); }} />
                  ))}
                </View>
              )}
              {selected && (
                <View style={styles.stack}>
                  <Text style={typography.label}>{t('Conti in {0}', selected.name)}</Text>
                  <Text style={typography.caption}>{t('Scegli quali conti condividere. Gli altri restano nel tuo spazio Personale.')}</Text>
                  <View style={styles.chips}>
                    {openAccounts.map(account => {
                      const inSpace = account.spaceId === selected.id;
                      return (
                        <Chip key={account.id} icon={inSpace ? 'check' : 'wallet'} label={account.name}
                          selected={inSpace} onPress={() => void toggleAccountInSpace(account.id, inSpace)} />
                      );
                    })}
                  </View>
                  <Text style={typography.caption}>
                    {t('{0} conti condivisi in questo spazio', accountsInSpace(openAccounts, selected.id).length)}
                  </Text>
                </View>
              )}
            </Card>
          </View>,
          <View key="right" style={styles.stack}>
            {selected ? (
              <>
                <Card>
                  <CardHeader icon="people" title={t('Membri e permessi')} />
                  {members.map(member => (
                    <Inset key={member.memberId} style={styles.memberRow}>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={typography.bodyStrong}>{member.label}</Text>
                        <Text style={typography.caption}>
                          {member.status === 'revoked' ? t('Revocato') : t(roleLabels[member.role])}
                        </Text>
                      </View>
                      {member.role !== 'owner' && member.status !== 'revoked' && (
                        <View style={styles.actions}>
                          <Button label={member.role === 'editor' ? t('Solo lettura') : t('Può modificare')}
                            variant="secondary" compact disabled={busy}
                            onPress={() => void toggleRole(member.memberId, member.label, member.role)} />
                          <Button label={t('Revoca')} variant="danger" compact disabled={busy}
                            onPress={() => void revokeMember(member.memberId, member.label, member.role)} />
                        </View>
                      )}
                    </Inset>
                  ))}
                  <Field label={t('Invita una persona nello spazio')} value={memberLabel} onChangeText={setMemberLabel}
                    placeholder={t('Per esempio, Marta')} />
                  <Segmented value={memberRole} onChange={value => setMemberRole(value as 'editor' | 'viewer')}
                    options={[{ value: 'editor', label: t('Può modificare') }, { value: 'viewer', label: t('Può vedere') }]} />
                  <Button label={t('Aggiungi membro')} icon="plus" variant="secondary" fit disabled={busy || !memberLabel.trim()}
                    onPress={() => void inviteMember()} />
                </Card>
                <Card>
                  <CardHeader icon="chart" title={t('Chi ha speso cosa')} />
                  {breakdown.length === 0 ? (
                    <Text style={typography.caption}>{t('Nessuna spesa registrata nei conti di questo spazio.')}</Text>
                  ) : breakdown.map(row => (
                    <Inset key={`${row.memberId}-${row.currency}`} style={styles.stack}>
                      <View style={styles.memberRow}>
                        <Text style={typography.bodyStrong}>{row.label}</Text>
                        <Amount value={{ currency: row.currency, minorUnits: row.spentMinor }} />
                      </View>
                      <ProgressBar ratio={totalSpent > 0 ? row.spentMinor / totalSpent : 0} tint={color.accent} />
                      <Text style={typography.caption}>{t('{0} movimenti', row.count)}</Text>
                    </Inset>
                  ))}
                </Card>
              </>
            ) : (
              <Card>
                <CardHeader icon="insurance" title={t('Privacy degli spazi')} />
                <Text style={typography.body}>{t('Ogni spazio condiviso ha una propria chiave di cifratura condivisa solo con i suoi membri. I conti personali non lasciano mai il tuo archivio privato.')}</Text>
              </Card>
            )}
          </View>,
        ]}</Columns>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  memberRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  actions: { flexDirection: 'row', gap: space.xs },
  error: { ...typography.body, color: color.negative },
});
