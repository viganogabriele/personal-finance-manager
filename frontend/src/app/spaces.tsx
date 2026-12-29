import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';

import { memberSpendingBreakdown, spaceMemberRows, spendingByCurrency } from '@/domain/ledger/spaces';
import type { SpaceMember, SpaceRole } from '@/domain/ledger/spaces';
import { useProfile } from '@/features/demo/profile';
import { useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import {
  changeSpaceRole, createSharedSpace, forgetSpaceLink, inviteToSharedSpace, joinSharedSpace, moveAccountToSpace,
  revokeAndReinvite, revokeSpaceMember, SpaceReinviteFailedError, syncSharedSpace, SyncConnectionRequiredError, transferSpaceOwnership,
} from '@/features/spaces/space-service';
import { setActiveSpaceId, useActiveSpaceId } from '@/features/spaces/use-active-space';
import { SyncHttpError } from '@/features/sync/channel';
import { readConnection } from '@/features/sync/session';
import {
  MissingMemberKeyError, OwnerKeysMissingError, SpaceAlreadyJoinedError, SpaceAwaitingError, SpaceConflictError, SpaceRevokedError, SpaceRotationPendingError, UnverifiedSpaceKeyError,
} from '@/features/sync/shared-space';
import { useLanguage } from '@/i18n/use-language';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icon';
import {
  Amount, ArchiveStatus, Button, Card, CardHeader, Chip, Columns, ConfirmDialog, EmptyState, Field, Inset, ListRow, PageHeader,
  PersonAvatar, ProgressBar, Screen, Segmented, useLayout,
} from '@/ui/components';
import { color, space, type as typography } from '@/ui/theme';

/**
 * The invitation link carries the code in the #fragment, which browsers never send to the server (so it is not in
 * proxy or access logs). It is read once and removed from the address bar.
 */
function useInvitationFragment() {
  const [found] = useState<{ invito?: string; server?: string }>(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || !window.location.hash) return {};
    const values = new URLSearchParams(window.location.hash.slice(1));
    const result = { invito: values.get('invito') ?? undefined, server: values.get('server') ?? undefined };
    if (result.invito) window.history.replaceState(null, '', window.location.pathname + window.location.search);
    return result;
  });
  return found;
}

const roleLabels: Record<SpaceRole, string> = {
  owner: 'Proprietario',
  editor: 'Può modificare',
  viewer: 'Può vedere',
};
const memberTints = [color.accent, color.positive, color.warning, color.purple, color.blue, color.orange];

type Snapshot = NonNullable<ReturnType<typeof useLocalSnapshot>['state'] extends infer S ? S extends { status: 'ready'; snapshot: infer T } ? T : never : never>;
type Pending = { title: string; body: string; label: string; destructive: boolean; run: () => Promise<unknown> };

/**
 * P8-02 · Shared spaces: create a space on your own server, invite people with a one-time code, give or change
 * permissions, revoke (which rotates the space key), move accounts in and out, see who spent what.
 */
export default function SpacesScreen() {
  const { t } = useLanguage();
  const router = useRouter();
  const profile = useProfile();
  const params = useInvitationFragment();
  const { state, refresh, retry } = useLocalSnapshot();
  const activeSpaceId = useActiveSpaceId();
  const [selectedId, setSelectedId] = useState<string | null>(activeSpaceId);
  const [connected, setConnected] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState<Pending>();
  const running = useRef(false);

  useFocusEffect(useCallback(() => {
    let active = true;
    void readConnection().then(connection => { if (active) setConnected(!!connection); }).catch(() => { if (active) setConnected(false); });
    return () => { active = false; };
  }, []));

  const snapshot = state.status === 'ready' ? state.snapshot : undefined;
  const spaces = (snapshot?.spaces ?? []).filter(item => !item.archived && item.kind === 'shared');
  const selected = spaces.find(item => item.id === selectedId) ?? spaces[0] ?? null;
  const identity = selected ? snapshot?.spaceIdentities.find(item => item.spaceId === selected.id) : undefined;

  const explain = useCallback((failure: unknown) => {
    if (failure instanceof SyncConnectionRequiredError) return t('Collega prima la sincronizzazione cifrata: lo spazio vive sullo stesso server.');
    if (failure instanceof SpaceReinviteFailedError) return t('Il membro è stato revocato e la chiave è stata cambiata, ma il nuovo invito non è partito. Invitalo di nuovo dalla scheda Membri.');
    if (failure instanceof SpaceRevokedError) return t('Il proprietario ha revocato il tuo accesso a questo spazio.');
    if (failure instanceof MissingMemberKeyError) return t('Su questo dispositivo manca la chiave di un membro: guarda la scheda dello spazio per come risolvere.');
    if (failure instanceof OwnerKeysMissingError) return t('Questo dispositivo non ha le chiavi del proprietario: apri lo spazio sul dispositivo che ha ricevuto il passaggio di proprietà, oppure apri la sincronizzazione cifrata per riceverle dai tuoi altri dispositivi.');
    if (failure instanceof SpaceConflictError) return t('Tu e un altro membro avete cambiato gli stessi dati: scegli quale versione tenere.');
    if (failure instanceof SpaceAwaitingError) return t('Il proprietario non ha ancora confermato il tuo ingresso.');
    if (failure instanceof SpaceRotationPendingError) return t('Il proprietario deve cambiare la chiave dello spazio: le tue modifiche restano qui e partono dopo.');
    if (failure instanceof UnverifiedSpaceKeyError) return t('Il server ha mandato una chiave non firmata dal proprietario: la sincronizzazione è ferma per sicurezza.');
    if (failure instanceof SpaceAlreadyJoinedError) return t('Questo dispositivo è già in questo spazio: l’invito non è stato usato.');
    if (failure instanceof SyncHttpError && failure.code === 'invalid_space_invite') return t('L’invito è scaduto, è stato revocato o è già stato usato.');
    if (failure instanceof SyncHttpError && failure.status === 403) return t('Il tuo ruolo in questo spazio non permette questa operazione.');
    if (failure instanceof SyncHttpError && failure.status === 409) return t('Lo spazio è cambiato nel frattempo. Riprova.');
    return t('Operazione non riuscita. Controlla la connessione e riprova.');
  }, [t]);

  // `quiet`: the background sync when the screen opens; it leaves messages alone (the status line shows its outcome).
  const run = useCallback(async (work: () => Promise<unknown>, done?: string, quiet = false) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    if (!quiet) {
      setError('');
      setNotice('');
    }
    try {
      await work();
      if (done) setNotice(done);
    } catch (failure) {
      if (!quiet) setError(explain(failure));
    } finally {
      running.current = false;
      setBusy(false);
      await refresh();
    }
  }, [explain, refresh]);

  // Opening the screen brings the selected space up to date.
  const linked = !!identity?.linked && identity.problem !== 'revoked';
  const selectedSpaceId = selected?.id;
  useFocusEffect(useCallback(() => {
    if (selectedSpaceId && linked) void run(() => syncSharedSpace(selectedSpaceId), undefined, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSpaceId, linked]));

  const select = (id: string) => {
    setSelectedId(id);
    setActiveSpaceId(id);
  };
  const back = () => (router.canGoBack() ? router.back() : router.replace('/settings'));

  return (
    <Screen tabBar={false}>
      <PageHeader title={t('Spazi condivisi')}
        subtitle={t('Conti in comune con chi scegli tu, sul tuo server. I conti che non sposti restano solo tuoi.')} back={back} />
      {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      {!!notice && <Text accessibilityLiveRegion="polite" style={styles.notice}>{notice}</Text>}
      {snapshot?.spaceIdentities.filter(item => item.awaiting && !spaces.some(space => space.id === item.spaceId)).map(item => (
        <Card key={item.spaceId}>
          <CardHeader icon="people" title={t('Invito accettato')} />
          <Text style={typography.body}>{t('Lo spazio compare qui appena il proprietario apre Quadra e conferma il tuo ingresso.')}</Text>
          <Button label={t('Controlla di nuovo')} icon="sync" variant="secondary" compact fit disabled={busy}
            onPress={() => void run(() => syncSharedSpace(item.spaceId).then(() => select(item.spaceId)))} />
        </Card>
      ))}
      {state.status !== 'ready' || !snapshot ? <ArchiveStatus status={state.status === 'error' ? 'error' : 'loading'} onRetry={retry} summary={false} /> : selected ? (
        <SpaceDetail key={selected.id} snapshot={snapshot} spaceId={selected.id} spaces={spaces} select={select}
          busy={busy} run={run} ask={setPending} demo={profile === 'demo'} connected={!!connected} params={params} />
      ) : (
        <Columns ratios={[1, 1]}>{[
          <View key="left" style={styles.stack}>
            <CreateSpaceCard busy={busy} demo={profile === 'demo'} connected={connected} run={run} onCreated={select} />
            <JoinSpaceCard busy={busy} demo={profile === 'demo'} run={run} onJoined={select} params={params} />
          </View>,
          <View key="right" style={styles.stack}><PrivacyCard /></View>,
        ]}</Columns>
      )}
      <ConfirmDialog visible={!!pending} title={pending?.title ?? ''} body={pending?.body} confirmLabel={pending?.label ?? ''}
        icon={pending?.destructive ? 'trash' : 'people'} destructive={pending?.destructive ?? false} busy={busy}
        onClose={() => setPending(undefined)}
        onConfirm={() => { const next = pending; setPending(undefined); if (next) void run(next.run); }} />
    </Screen>
  );
}

function SpaceDetail({ snapshot, spaceId, spaces, select, busy, run, ask, demo, connected, params }: {
  snapshot: Snapshot;
  spaceId: string;
  spaces: readonly { id: string; name: string }[];
  select: (id: string) => void;
  busy: boolean;
  run: (work: () => Promise<unknown>, done?: string) => Promise<void>;
  ask: (pending: Pending) => void;
  demo: boolean;
  connected: boolean;
  params: { invito?: string; server?: string };
}) {
  const { t } = useLanguage();
  const { desktop } = useLayout();
  const space_ = spaces.find(item => item.id === spaceId)!;
  const identity = snapshot.spaceIdentities.find(item => item.spaceId === spaceId);
  const members = spaceMemberRows(snapshot.spaceMembers, spaceId);
  const me = members.find(member => member.memberId === identity?.memberId);
  const revoked = identity?.problem === 'revoked';
  const role: SpaceRole | undefined = revoked ? undefined : me?.role;
  const canEdit = role === 'owner' || role === 'editor';
  const isOwner = role === 'owner';
  const linked = !!identity?.linked && !revoked;
  const openAccounts = snapshot.accounts.filter(account => !account.archived);
  const inSpace = openAccounts.filter(account => account.spaceId === spaceId);
  const personal = openAccounts.filter(account => account.spaceId == null);
  const breakdown = spendingByCurrency(memberSpendingBreakdown(snapshot.entries.map(entry => entry.movement), snapshot.accounts, snapshot.spaceMembers, spaceId));
  const tintOf = (memberId: string | null) => {
    const index = members.findIndex(member => member.memberId === memberId);
    return index < 0 ? color.textMuted : memberTints[index % memberTints.length]!;
  };

  const conflict = linked ? identity?.conflict ?? null : null;
  const [reinvite, setReinvite] = useState<{ code: string; origin: string; label: string }>();
  const missingId = identity?.lastError?.startsWith('missing_key:') ? identity.lastError.slice('missing_key:'.length) : null;
  const missingMember = missingId ? members.find(member => member.memberId === missingId) ?? null : null;
  const isOwnerRole = me?.role === 'owner';
  const status: { icon: IconName; tint: string; text: string } = revoked
    ? { icon: 'close', tint: color.negative, text: t('Il proprietario ha revocato il tuo accesso. Restano i dati ricevuti fino alla revoca.') }
    : conflict !== null ? { icon: 'help', tint: color.warning, text: t('Sincronizzazione ferma: modifiche in conflitto.') }
    : linked && identity?.lastError === 'owner_keys_missing' ? { icon: 'key', tint: color.warning, text: t('Questo dispositivo non ha le chiavi del proprietario: apri lo spazio sul dispositivo che ha ricevuto il passaggio di proprietà, oppure apri la sincronizzazione cifrata per riceverle dai tuoi altri dispositivi.') }
    : linked && identity?.lastError === 'vault_unsaved' ? { icon: 'sync', tint: color.warning, text: t('Le chiavi del proprietario non sono ancora salvate per i tuoi altri dispositivi: riprovo alla prossima sincronizzazione.') }
    : linked && identity?.lastError === 'unverified_key' ? { icon: 'close', tint: color.negative, text: t('Il server ha mandato una chiave non firmata dal proprietario: la sincronizzazione è ferma per sicurezza.') }
    : linked && identity?.rotationPending && !isOwnerRole ? { icon: 'key', tint: color.warning, text: t('Rotazione della chiave in attesa: le tue modifiche restano su questo dispositivo finché il proprietario cambia la chiave.') }
    : linked && identity?.rotationRequired === 'device' ? { icon: 'key', tint: color.warning, text: t('Un dispositivo del proprietario è stato revocato: apri qui la sincronizzazione cifrata per cambiare la chiave dello spazio.') }
    : linked && identity?.lastError ? { icon: 'close', tint: color.warning, text: t('L’ultima sincronizzazione automatica non è riuscita. Riprova con Sincronizza spazio.') }
    : !identity ? { icon: 'sync', tint: color.textSecondary, text: t('Questo dispositivo non è collegato allo spazio: le modifiche arrivano dai tuoi altri dispositivi con la sincronizzazione personale.') }
    : !identity.linked ? { icon: 'note', tint: color.textSecondary, text: demo ? t('Spazio di esempio: vive solo su questo dispositivo.') : t('Spazio solo su questo dispositivo.') }
    : identity.pending ? { icon: 'sync', tint: color.warning, text: t('Modifiche in attesa di invio al server.') }
    : { icon: 'check', tint: color.positive, text: t('Sincronizzato con il server, revisione {0}', identity.revision) };

  const overview = (
    <Card key="overview">
      <CardHeader icon="house" title={space_.name} />
      {spaces.length > 1 && (
        <View style={styles.chips}>
          {spaces.map(item => <Chip key={item.id} icon="house" label={item.name} selected={item.id === spaceId} onPress={() => select(item.id)} />)}
        </View>
      )}
      <View style={styles.statusRow}>
        <Icon name={status.icon} size={16} tint={status.tint} />
        <Text style={[typography.caption, styles.flex]}>{status.text}</Text>
      </View>
      {role && <Text style={typography.body}>{t('Il tuo ruolo: {0}', t(roleLabels[role]))}</Text>}
      {missingMember && isOwner && (
        <Inset style={styles.stackSmall}>
          <Text style={typography.bodyStrong}>{t('Manca la chiave di {0}', missingMember.label)}</Text>
          <Text style={typography.caption}>{t('Su questo dispositivo non c’è la chiave pubblica di {0}: senza, la chiave dello spazio non si può cambiare e gli altri membri restano in attesa. Revocalo e invitalo di nuovo: riceverà un nuovo codice.', missingMember.label)}</Text>
          <Button label={t('Revoca e reinvita')} icon="people" compact fit disabled={busy} onPress={() => void run(async () => {
            const created = await revokeAndReinvite(spaceId, missingMember.memberId, missingMember.label, missingMember.role === 'viewer' ? 'viewer' : 'editor');
            setReinvite({ ...created, label: missingMember.label });
          })} />
        </Inset>
      )}
      {reinvite && (
        <Inset style={styles.stackSmall}>
          <Text style={typography.bodyStrong}>{t('Manda a {0} l’indirizzo e il codice', reinvite.label)}</Text>
          <Text selectable style={typography.body}>{reinvite.origin}</Text>
          <Text selectable style={typography.bodyStrong}>{reinvite.code}</Text>
        </Inset>
      )}
      {conflict !== null && isOwner && identity?.rotationRequired === 'device' && (
        <Text style={[typography.caption, { color: color.warning }]}>{t('Dopo aver scelto, la chiave dello spazio verrà cambiata: un dispositivo del proprietario è stato revocato.')}</Text>
      )}
      {isOwner && linked && identity?.anchored === false && (
        <Text style={typography.caption}>{t('Le chiavi del proprietario sono solo su questo dispositivo. Apri qui la sincronizzazione cifrata per conservarle cifrate anche per i tuoi altri dispositivi.')}</Text>
      )}
      {conflict !== null && (
        <Inset style={styles.stackSmall}>
          <Text style={typography.bodyStrong}>{t('Modifiche in conflitto')}</Text>
          <Text style={typography.caption}>{conflict === 1
            ? t('Tu e un altro membro avete cambiato lo stesso dato. Finché non scegli, la tua versione resta su questo dispositivo e non viene inviata.')
            : t('Tu e un altro membro avete cambiato gli stessi {0} dati. Finché non scegli, la tua versione resta su questo dispositivo e non viene inviata.', conflict)}</Text>
          <View style={styles.actions}>
            {canEdit && <Button label={t('Tieni la mia versione')} icon="check" compact fit disabled={busy}
              onPress={() => void run(() => syncSharedSpace(spaceId, { resolve: 'mine' }), t('Conflitto risolto: gli altri riceveranno la tua versione.'))} />}
            <Button label={t('Tieni la copia del server')} variant="secondary" compact fit disabled={busy}
              onPress={() => void run(() => syncSharedSpace(spaceId, { resolve: 'server' }), t('Conflitto risolto: hai ripreso la versione degli altri.'))} />
          </View>
        </Inset>
      )}
      <View style={styles.actions}>
        {linked && <Button label={t('Sincronizza spazio')} icon="sync" variant="secondary" compact fit disabled={busy}
          onPress={() => void run(() => syncSharedSpace(spaceId), t('Spazio sincronizzato.'))} />}
        {revoked && <Button label={t('Scollega questo dispositivo')} variant="secondary" compact fit disabled={busy}
          onPress={() => void run(() => forgetSpaceLink(spaceId))} />}
      </View>
    </Card>
  );

  const accounts = (
    <Card key="accounts">
      <CardHeader icon="wallet" title={t('Conti nello spazio')} />
      {inSpace.length === 0 ? (
        <Text style={typography.caption}>{t('Nessun conto condiviso. Sposta qui un tuo conto per tenerlo in comune.')}</Text>
      ) : inSpace.map(account => (
        <ListRow key={account.id} icon={(account.icon as IconName | null) ?? 'wallet'} tint={account.color ?? undefined} title={account.name}
          subtitle={t('Condiviso con lo spazio')}
          right={snapshot.balances.get(account.id) ? <Amount value={snapshot.balances.get(account.id)!} /> : undefined}
          onPress={canEdit ? () => ask({
            title: t('Togliere {0} da {1}?', account.name, space_.name),
            body: t('Il conto torna nel tuo spazio Personale con tutto lo storico. Gli altri membri ne tengono una copia privata ferma a oggi e non ricevono più le modifiche.'),
            label: t('Togli dallo spazio'), destructive: true,
            run: () => moveAccountToSpace(account.id, null, spaceId),
          }) : undefined} />
      ))}
      {canEdit && personal.length > 0 && (
        <View style={styles.stack}>
          <Text style={typography.label}>{t('Sposta un tuo conto nello spazio')}</Text>
          <View style={styles.chips}>
            {personal.map(account => (
              <Chip key={account.id} icon="plus" label={account.name} onPress={() => ask({
                title: t('Spostare {0} in {1}?', account.name, space_.name),
                body: t('Chi è nello spazio vedrà il conto e tutto il suo storico. I trasferimenti con i tuoi conti personali appaiono agli altri come entrate o uscite, senza nota e senza il conto personale.'),
                label: t('Sposta nello spazio'), destructive: false,
                run: () => moveAccountToSpace(account.id, spaceId, null),
              })} />
            ))}
          </View>
        </View>
      )}
      {canEdit && inSpace.length > 0 && <Text style={typography.caption}>{t('Tocca un conto condiviso per toglierlo dallo spazio.')}</Text>}
    </Card>
  );

  const membersCard = (
    <Card key="members">
      <CardHeader icon="people" title={t('Membri e permessi')} />
      {members.map((member, index) => (
        <MemberRow key={member.memberId} member={member} me={member.memberId === identity?.memberId} tint={memberTints[index % memberTints.length]!}
          manage={isOwner && linked && member.role !== 'owner' && member.status !== 'revoked'} busy={busy}
          onRole={next => void run(() => changeSpaceRole(spaceId, member.memberId, next))}
          onTransfer={() => ask({
            title: t('Rendere {0} proprietario di {1}?', member.label, space_.name),
            body: t('Riceve le chiavi pubbliche dei membri che hai verificato e cambia la chiave dello spazio. Gli inviti in attesa vengono annullati. Tu resti nello spazio e puoi modificare, ma non gestisci più i membri.'),
            label: t('Trasferisci la proprietà'), destructive: false,
            run: () => transferSpaceOwnership(spaceId, member.memberId),
          })}
          onRevoke={() => ask({
            title: t('Revocare l’accesso di {0}?', member.label),
            body: t('Il server non accetterà più le sue richieste e lo spazio passa a una nuova chiave, consegnata solo a chi resta. Sul suo dispositivo restano i dati ricevuti fino a oggi.'),
            label: t('Revoca accesso'), destructive: true,
            run: () => revokeSpaceMember(spaceId, member.memberId),
          })} />
      ))}
      {isOwner && linked && <InviteForm spaceId={spaceId} busy={busy} run={run} />}
      {isOwner && !linked && !revoked && <Text style={typography.caption}>{t('Gli inviti si creano da un dispositivo collegato allo spazio sul server.')}</Text>}
    </Card>
  );

  const spending = (
    <Card key="spending">
      <CardHeader icon="chart" title={t('Chi ha speso cosa')} />
      {breakdown.length === 0 ? (
        <Text style={typography.caption}>{t('Nessuna spesa registrata nei conti di questo spazio.')}</Text>
      ) : breakdown.map(group => (
        <View key={group.currency} style={styles.stack}>
          {breakdown.length > 1 && <Text style={typography.label}>{group.currency}</Text>}
          {group.rows.map(row => (
            <View key={`${row.memberId}-${row.currency}`} style={styles.spendRow}>
              <View style={styles.memberLine}>
                <PersonAvatar name={row.label ?? '?'} tint={tintOf(row.memberId)} size={28} />
                <Text style={[typography.bodyStrong, styles.flex]} numberOfLines={1}>{row.label ?? t('Non assegnato')}</Text>
                <Amount value={{ currency: row.currency, minorUnits: row.spentMinor }} />
              </View>
              <ProgressBar value={group.totalMinor > 0 ? row.spentMinor / group.totalMinor : 0} tint={tintOf(row.memberId)} />
              <Text style={typography.caption}>{row.count === 1 ? t('1 spesa') : t('{0} spese', row.count)}</Text>
            </View>
          ))}
        </View>
      ))}
    </Card>
  );

  const create = <CreateSpaceCard key="create" busy={busy} demo={demo} connected={connected} run={run} onCreated={select} compact />;
  const join = <JoinSpaceCard key="join" busy={busy} demo={demo} run={run} onJoined={select} params={params} compact />;

  return desktop ? (
    <Columns ratios={[1, 1]}>{[
      <View key="left" style={styles.stack}>{overview}{accounts}{spending}</View>,
      <View key="right" style={styles.stack}>{membersCard}<PrivacyCard />{create}{join}</View>,
    ]}</Columns>
  ) : (
    <View style={styles.stack}>{overview}{membersCard}{accounts}{spending}<PrivacyCard />{create}{join}</View>
  );
}

function MemberRow({ member, me, tint, manage, busy, onRole, onRevoke, onTransfer }: {
  member: SpaceMember; me: boolean; tint: string; manage: boolean; busy: boolean;
  onRole: (role: 'editor' | 'viewer') => void; onRevoke: () => void; onTransfer: () => void;
}) {
  const { t } = useLanguage();
  const state = member.status === 'revoked' ? t('Accesso revocato') : member.status === 'invited' ? t('Invito in attesa') : t(roleLabels[member.role]);
  return (
    <Inset style={styles.stackSmall}>
      <View style={styles.memberLine}>
        <PersonAvatar name={member.label} tint={member.status === 'revoked' ? color.textMuted : tint} size={36} />
        <View style={styles.flex}>
          <Text style={typography.bodyStrong} numberOfLines={1}>{me ? t('{0} (tu)', member.label) : member.label}</Text>
          <Text style={typography.caption}>{state}</Text>
        </View>
      </View>
      {manage && (
        <>
          <Segmented value={member.role === 'viewer' ? 'viewer' : 'editor'} onChange={value => { if (!busy && value !== member.role) onRole(value); }}
            options={[{ value: 'editor', label: t('Può modificare') }, { value: 'viewer', label: t('Può vedere') }]} />
          <View style={styles.actions}>
            {member.status === 'active' && <Button label={t('Rendi proprietario')} icon="key" variant="secondary" compact fit disabled={busy} onPress={onTransfer} />}
            <Button label={t('Revoca')} variant="danger" compact fit disabled={busy} onPress={onRevoke} />
          </View>
        </>
      )}
    </Inset>
  );
}

function InviteForm({ spaceId, busy, run }: { spaceId: string; busy: boolean; run: (work: () => Promise<unknown>) => Promise<void> }) {
  const { t } = useLanguage();
  const [label, setLabel] = useState('');
  const [role, setRole] = useState<'editor' | 'viewer'>('editor');
  const [invitation, setInvitation] = useState<{ code: string; origin: string; expiresAt: string; label: string }>();
  const link = invitation && Platform.OS === 'web' && typeof window !== 'undefined'
    ? `${window.location.origin}/spaces#invito=${invitation.code}&server=${encodeURIComponent(invitation.origin)}` : undefined;
  return (
    <View style={styles.stack}>
      <Text style={typography.label}>{t('Invita una persona')}</Text>
      <Field label={t('Nome della persona')} value={label} onChangeText={setLabel} maxLength={60} placeholder={t('Per esempio, Marta')} />
      <Segmented value={role} onChange={setRole}
        options={[{ value: 'editor', label: t('Può modificare') }, { value: 'viewer', label: t('Può vedere') }]} />
      <Button label={t('Crea invito')} icon="plus" fit disabled={busy || !label.trim()} onPress={() => void run(async () => {
        const name = label.trim();
        const created = await inviteToSharedSpace(spaceId, name, role);
        setInvitation({ ...created, label: name });
        setLabel('');
      })} />
      {invitation && (
        <Inset style={styles.stackSmall}>
          <Text style={typography.bodyStrong}>{t('Manda a {0} l’indirizzo e il codice', invitation.label)}</Text>
          <Text style={typography.caption}>{t('Indirizzo del server')}</Text>
          <Text selectable style={typography.body}>{invitation.origin}</Text>
          <Text style={typography.caption}>{t('Codice dell’invito')}</Text>
          <Text selectable style={typography.bodyStrong}>{invitation.code}</Text>
          {link && <>
            <Text style={typography.caption}>{t('Oppure il link')}</Text>
            <Text selectable style={typography.caption}>{link}</Text>
          </>}
          <Text style={typography.caption}>{t('Il codice vale 24 ore e si usa una volta. Non contiene chiavi: serve a confermare la persona, poi la tua app le dà la chiave dello spazio. Mandalo solo a lei.')}</Text>
          <Button label={t('Nascondi invito')} variant="secondary" compact fit onPress={() => setInvitation(undefined)} />
        </Inset>
      )}
    </View>
  );
}

function CreateSpaceCard({ busy, demo, connected, run, onCreated, compact }: {
  busy: boolean; demo: boolean; connected?: boolean; compact?: boolean;
  run: (work: () => Promise<unknown>, done?: string) => Promise<void>; onCreated: (id: string) => void;
}) {
  const { t } = useLanguage();
  const [name, setName] = useState('');
  const [label, setLabel] = useState('');
  const disabled = demo || connected === false;
  return (
    <Card>
      <CardHeader icon="house" title={compact ? t('Crea un altro spazio') : t('Crea uno spazio condiviso')} />
      {!compact && <Text style={typography.body}>{t('Uno spazio, per esempio Casa, raccoglie i conti in comune. Vive sul server della tua sincronizzazione cifrata e ogni membro lo vede dal proprio dispositivo.')}</Text>}
      {demo ? <Text style={typography.caption}>{t('Nel profilo demo gli spazi non si collegano a un server.')}</Text>
        : connected === false && <Text style={typography.caption}>{t('Per creare uno spazio collega prima la sincronizzazione cifrata (sul Web sbloccala con la chiave di recupero).')}</Text>}
      <Field label={t('Nome dello spazio')} value={name} onChangeText={setName} maxLength={40} placeholder={t('Per esempio, Casa')} editable={!disabled} />
      <Field label={t('Il tuo nome nello spazio')} value={label} onChangeText={setLabel} maxLength={60} placeholder={t('Per esempio, Luca')} editable={!disabled} />
      <View style={styles.actions}>
        <Button label={t('Crea spazio')} icon="plus" fit disabled={busy || disabled || !name.trim() || !label.trim()} onPress={() => void run(async () => {
          const id = await createSharedSpace(name.trim(), label.trim());
          setName('');
          setLabel('');
          onCreated(id);
        }, t('Spazio creato. Ora sposta un conto e invita chi vuoi.'))} />
        {connected === false && !demo && <Button label={t('Vai alla sincronizzazione')} icon="sync" variant="secondary" fit href="/sync" />}
      </View>
    </Card>
  );
}

function JoinSpaceCard({ busy, demo, run, onJoined, params, compact }: {
  busy: boolean; demo: boolean; compact?: boolean; params: { invito?: string; server?: string };
  run: (work: () => Promise<unknown>, done?: string) => Promise<void>; onJoined: (id: string) => void;
}) {
  const { t } = useLanguage();
  const browserOrigin = Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.origin : '';
  const [origin, setOrigin] = useState(params.server ?? browserOrigin);
  const [code, setCode] = useState(params.invito ?? '');
  useEffect(() => {
    if (params.invito) setCode(params.invito);
    if (params.server) setOrigin(params.server);
  }, [params.invito, params.server]);
  return (
    <Card>
      <CardHeader icon="people" title={t('Hai ricevuto un invito?')} />
      {!compact && <Text style={typography.body}>{t('Inserisci l’indirizzo del server e il codice ricevuti. Lo spazio arriva su questo dispositivo accanto ai tuoi conti, che restano privati.')}</Text>}
      {demo && <Text style={typography.caption}>{t('Nel profilo demo gli spazi non si collegano a un server.')}</Text>}
      <Field label={t('Indirizzo del server')} value={origin} onChangeText={setOrigin} autoCapitalize="none" inputMode="url" editable={!demo} />
      <Field label={t('Codice dell’invito')} value={code} onChangeText={setCode} autoCapitalize="none" autoComplete="off" secureTextEntry editable={!demo} />
      <Button label={t('Entra nello spazio')} icon="check" fit disabled={busy || demo || !origin.trim() || !code.trim()} onPress={() => void run(async () => {
        const id = await joinSharedSpace(origin, code);
        setCode('');
        onJoined(id);
      }, t('Invito accettato. Lo spazio si apre appena il proprietario conferma il tuo ingresso.'))} />
    </Card>
  );
}

function PrivacyCard() {
  const { t } = useLanguage();
  const lines = [
    t('Il server vede solo dati cifrati: la chiave dello spazio è nota solo ai membri, e ogni membro la riceve cifrata con una chiave che solo il suo dispositivo conosce.'),
    t('Gli altri vedono solo i conti che sposti nello spazio, con i loro movimenti e chi li ha inseriti.'),
    t('Un trasferimento tra un tuo conto personale e lo spazio appare agli altri come entrata o uscita, senza nota e senza il conto personale.'),
    t('Il proprietario decide chi può modificare e chi può solo vedere; il server applica i permessi.'),
    t('Revocare un membro, passare la proprietà o perdere un dispositivo del proprietario cambia la chiave dello spazio: chi è uscito non può leggere i dati nuovi.'),
    t('Ogni nuova chiave è firmata dal proprietario: i membri rifiutano chiavi che il server o un ex membro provano a inventare.'),
  ];
  const risk = t('Se perdi un dispositivo con cui gestisci uno spazio, revocalo e fai subito la rotazione delle chiavi in Sincronizzazione cifrata. Fino ad allora chi ha quel dispositivo, d’accordo con chi controlla il server, potrebbe ancora firmare una chiave falsa.');
  return (
    <Card>
      <CardHeader icon="insurance" title={t('Cosa resta privato')} />
      {lines.map(line => (
        <View key={line} style={styles.bullet}>
          <Icon name="check" size={15} tint={color.positive} />
          <Text style={[typography.body, styles.flex]}>{line}</Text>
        </View>
      ))}
      <View style={styles.bullet}>
        <Icon name="help" size={15} tint={color.warning} />
        <Text style={[typography.body, styles.flex]}>{risk}</Text>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space.md },
  stackSmall: { gap: space.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
  statusRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  memberLine: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  spendRow: { gap: 6 },
  bullet: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  flex: { flex: 1, minWidth: 0 },
  error: { ...typography.body, color: color.negative },
  notice: { ...typography.body, color: color.positive },
});
