import { bytesToHex } from '@noble/hashes/utils.js';
import { Redirect, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Platform, Text } from 'react-native';

import { useProfile } from '@/features/demo/profile';
import { getArchiveForProfile } from '@/features/local-ledger/database';
import { encodeRecoveryKey } from '@/features/local-ledger/sync-encryption';
import { runSyncOperation, syncRandomness } from '@/features/sync/automatic';
import { endpointOrigin, syncChannel, SyncHttpError } from '@/features/sync/channel';
import type { FamilyInvitation, FamilyMember } from '@/features/sync/channel';
import { connectArchive, prepareFamilyProvisioning } from '@/features/sync/client';
import { ArchiveMergeConflict } from '@/features/sync/merge';
import { readConnection, savedConnectionOrigin, saveConnection } from '@/features/sync/session';
import type { SyncConnection } from '@/features/sync/session';
import { useLanguage } from '@/i18n/use-language';
import { Button, Card, CardHeader, Columns, ConfirmDialog, Confirmed, Field, Inset, LoadingState, PageHeader, Screen } from '@/ui/components';
import { color, space, type as typography } from '@/ui/theme';

export default function FamilySyncScreen() {
  const profile = useProfile();
  return profile === 'demo' ? <Redirect href="/settings" /> : <PersonalFamilySync />;
}

function PersonalFamilySync() {
  const { t } = useLanguage();
  const router = useRouter();
  const [context, setContext] = useState<{ connection: SyncConnection | null; origin: string; needsUnlock: boolean }>();
  const [loadError, setLoadError] = useState(false);
  useFocusEffect(useCallback(() => {
    let active = true;
    void Promise.all([readConnection(), savedConnectionOrigin()]).then(([connection, savedOrigin]) => {
      if (!active) return;
      const browserOrigin = Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.origin : '';
      setContext({ connection, origin: savedOrigin ?? browserOrigin, needsUnlock: !connection && !!savedOrigin });
      setLoadError(false);
    }).catch(() => { if (active) setLoadError(true); });
    return () => { active = false; };
  }, []));
  const back = () => router.canGoBack() ? router.back() : router.replace('/sync');
  return (
    <Screen tabBar={false}>
      <PageHeader title={t('Sincronizzazione in famiglia')} back={back} />
      {loadError ? <Card><Text accessibilityRole="alert" style={typography.body}>{t('Impossibile leggere lo stato di sincronizzazione.')}</Text></Card>
        : !context ? <LoadingState summary={false} />
        : context.connection ? <FamilyAdmin key={context.connection.archiveId} connection={context.connection} />
        : context.needsUnlock ? <Card>
          <CardHeader icon="insurance" title={t('Sblocca la sincronizzazione')} />
          <Text style={typography.body}>{t('Sblocca il dispositivo con la chiave di recupero per gestire gli inviti familiari.')}</Text>
          <Button label={t('Torna alla sincronizzazione')} icon="sync" fit onPress={() => router.replace('/sync')} />
        </Card>
        : <FamilyJoin originHint={context.origin} />}
    </Screen>
  );
}

const memberStatus = {
  invited: 'Invito in attesa',
  active: 'Accesso attivo',
  expired: 'Invito scaduto',
  revoked: 'Revocato',
} as const;

function FamilyAdmin({ connection }: { connection: SyncConnection }) {
  const { t } = useLanguage();
  const router = useRouter();
  const [members, setMembers] = useState<FamilyMember[]>();
  const [label, setLabel] = useState('');
  const [invitation, setInvitation] = useState<FamilyInvitation>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const running = useRef(false);

  const work = useCallback(async (action: (channel: ReturnType<typeof syncChannel>) => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    try { await action(syncChannel(connection.origin, connection.token)); }
    catch (failure) {
      setError(failure instanceof SyncHttpError && failure.code === 'device_manager_required'
        ? t('Usa un dispositivo amministratore per gestire gli inviti familiari.')
        : t('Impossibile aggiornare gli inviti familiari. Controlla la connessione e riprova.'));
    } finally { running.current = false; setBusy(false); }
  }, [connection.origin, connection.token, t]);

  const read = useCallback(() => work(async channel => setMembers((await channel.family()).members)), [work]);
  useFocusEffect(useCallback(() => { void read(); }, [read]));

  return (
    <Columns>{[
      <Card key="invite">
        <CardHeader icon="people" title={t('Invita un familiare')} />
        <Text style={typography.body}>{t('Chi riceve l’invito crea un archivio cifrato personale e conserva la propria chiave di recupero.')}</Text>
        {!!error && <Text accessibilityRole="alert" style={[typography.caption, { color: color.negative }]}>{error}</Text>}
        <Field label={t('Nome per riconoscere l’invito')} value={label} onChangeText={setLabel} maxLength={60}
          placeholder={t('Per esempio, Fratello')} />
        <Button label={t('Crea invito familiare')} icon="plus" fit disabled={busy || !members || !label.trim()}
          onPress={() => void work(async channel => {
            setInvitation(await channel.inviteFamily(label));
            setLabel('');
            setMembers((await channel.family()).members);
          })} />
        {invitation && <Inset style={{ gap: space.sm }}>
          <Text style={typography.bodyStrong}>{t('Invia l’indirizzo e il codice al familiare')}</Text>
          <Text selectable style={typography.body}>{connection.origin}</Text>
          <Text selectable style={typography.bodyStrong}>{invitation.code}</Text>
          <Text style={typography.caption}>{t('Il codice vale 15 minuti. Il familiare lo inserisce in Sincronizzazione cifrata › Sincronizzazione in famiglia.')}</Text>
          <Button label={t('Nascondi invito')} variant="secondary" compact fit onPress={() => setInvitation(undefined)} />
        </Inset>}
        <Button label={t('Torna alla sincronizzazione')} variant="secondary" compact fit onPress={() => router.replace('/sync')} />
      </Card>,
      <Card key="members">
        <CardHeader icon="insurance" title={t('Accessi familiari')} action={t('Aggiorna elenco')} onAction={() => void read()} />
        {members?.length === 0 && <Text style={typography.caption}>{t('Qui compaiono gli inviti e gli accessi dei familiari.')}</Text>}
        {members?.map(member => (
          <Inset key={member.id} style={{ gap: space.sm }}>
            <Text style={typography.bodyStrong}>{member.label}</Text>
            <Text style={typography.caption}>{t(memberStatus[member.status])}</Text>
            {['active', 'invited'].includes(member.status) && <Confirmed
              title={t('Revocare l’accesso di {0}?', member.label)}
              body={t('Il familiare conserva l’archivio sul suo dispositivo. L’invito e tutti i suoi dispositivi perdono l’accesso al server.')}
              confirmLabel={t('Revoca accesso')}
              onConfirm={() => void work(async channel => {
                await channel.revokeFamily(member.id);
                setInvitation(undefined);
                setMembers((await channel.family()).members);
              })}>
              {ask => <Button label={t('Revoca accesso')} variant="secondary" compact fit disabled={busy} onPress={ask} />}
            </Confirmed>}
          </Inset>
        ))}
      </Card>,
    ]}</Columns>
  );
}

function FamilyJoin({ originHint }: { originHint: string }) {
  const { t } = useLanguage();
  const router = useRouter();
  const [origin, setOrigin] = useState(originHint);
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState('');
  const [generated, setGenerated] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const pendingUpload = useRef<{ archiveId: string; backup: string }>(null);

  async function join() {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      await runSyncOperation(async () => {
        const archive = await getArchiveForProfile('personal');
        if (!archive) throw new Error('Local archive unavailable');
        const endpoint = endpointOrigin(origin);
        const invite = code.trim();
        const { backup, checkpoint } = await archive.syncSnapshot();
        const { provisioning, token } = prepareFamilyProvisioning(backup, endpoint, invite, recovery, syncRandomness.random);
        if (checkpoint && checkpoint.archiveId !== provisioning.id) {
          setError(t('Questo dispositivo è già collegato a un archivio. Gestisci il collegamento dalla sincronizzazione.'));
          return;
        }
        const remote = syncChannel(endpoint, token);
        const archiveId = provisioning.id;
        const claimedBackup = pendingUpload.current?.archiveId === archiveId ? pendingUpload.current.backup : undefined;
        const { key } = await connectArchive(archive, remote, recovery, { archiveId, claimedBackup }).catch(async failure => {
          if (!(failure instanceof SyncHttpError) || failure.status !== 401) throw failure;
          pendingUpload.current = { archiveId, backup };
          const claimed = await syncChannel(endpoint, invite).claimFamily(token, provisioning);
          if (claimed.archiveId !== archiveId) throw new Error('Unexpected family archive');
          return connectArchive(archive, remote, recovery, { archiveId, claimedBackup: backup });
        });
        try {
          await saveConnection({ origin: endpoint, token, archiveId, keyHex: bytesToHex(key), automatic: false }, recovery);
        } finally { key.fill(0); }
        setRecovery('');
        setGenerated('');
        pendingUpload.current = null;
        router.replace('/sync');
      });
    } catch (failure) {
      setError(failure instanceof ArchiveMergeConflict
        ? t('Le copie hanno modifiche in conflitto. I dati sono rimasti intatti. Esporta una copia da Conti e storico prima di risolvere il conflitto.')
        : failure instanceof SyncHttpError && failure.status === 401
        ? t('L’invito è scaduto, è stato revocato o è già stato usato.')
        : t('Impossibile collegare l’archivio familiare. Controlla l’indirizzo, il codice e la chiave e riprova.'));
    } finally { running.current = false; setBusy(false); }
  }

  return (
    <Columns>{[
      <Card key="instructions">
        <CardHeader icon="people" title={t('Hai ricevuto un invito?')} />
        <Text style={typography.body}>{t('Inserisci l’indirizzo del server e il codice ricevuti. Quadra sincronizza il registro di questo dispositivo nel tuo archivio personale.')}</Text>
        <Text style={typography.body}>{t('Genera e conserva la tua chiave di recupero. Tienila per te: serve per recuperare l’archivio e per riprovare con lo stesso invito.')}</Text>
        <Button label={t('Torna alla sincronizzazione')} variant="secondary" compact fit onPress={() => router.replace('/sync')} />
      </Card>,
      <Card key="join">
        <CardHeader icon="insurance" title={t('Accetta l’invito familiare')} />
        {!!error && <Text accessibilityRole="alert" style={[typography.caption, { color: color.negative }]}>{error}</Text>}
        <Field label={t('Indirizzo del server')} value={origin} onChangeText={setOrigin} autoCapitalize="none" inputMode="url" />
        <Field label={t('Codice dell’invito familiare')} value={code} onChangeText={setCode} autoCapitalize="none"
          autoComplete="off" secureTextEntry />
        <Field label={t('Chiave di recupero')} value={recovery} onChangeText={value => { setRecovery(value); setGenerated(''); }}
          autoCapitalize="none" autoComplete="off" secureTextEntry placeholder="quadra1-…" />
        {generated ? <Inset><Text selectable style={typography.bodyStrong}>{generated}</Text></Inset>
          : <Button label={t('Genera la mia chiave')} variant="secondary" compact fit disabled={busy || !!recovery} onPress={() => {
            const key = syncRandomness.random(32);
            try {
              const next = encodeRecoveryKey(key);
              setRecovery(next);
              setGenerated(next);
            } finally { key.fill(0); }
          }} />}
        <Button label={t('Collega archivio familiare')} icon="sync" fit disabled={busy || !origin || !code.trim() || !recovery}
          onPress={() => setConfirm(true)} />
        <ConfirmDialog title={t('Hai conservato la chiave di recupero?')} confirmLabel={t('Collega')}
          body={t('Ti servirà anche per riprovare se l’invito è stato accettato ma la connessione si è interrotta.')}
          icon="insurance" destructive={false} visible={confirm} onClose={() => setConfirm(false)}
          onConfirm={() => { setConfirm(false); void join(); }} />
      </Card>,
    ]}</Columns>
  );
}
