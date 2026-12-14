import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import { Redirect, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState, useSyncExternalStore } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';

import { useProfile } from '@/features/demo/profile';
import { getArchiveForProfile } from '@/features/local-ledger/database';
import { parseBackup } from '@/features/local-ledger/backup';
import { refreshReminders } from '@/features/local-ledger/calendar-reminders';
import { shareArchiveFile } from '@/features/local-ledger/share-backup';
import { automaticSyncProblem, clearAutomaticSyncProblem, onAutomaticSync, runSyncOperation,
  syncAutomatically, syncRandomness as randomness } from '@/features/sync/automatic';
import { endpointOrigin, syncChannel, SyncHttpError } from '@/features/sync/channel';
import type { DeviceInfo } from '@/features/sync/channel';
import { adoptRemoteCopy, cancelUnsentKeyRotation, connectArchive, finishKeyRotation, prepareArchiveProvisioning,
  prepareKeyRotation, reviewRemoteCopy, syncArchive } from '@/features/sync/client';
import type { SyncCheckpoint } from '@/features/sync/checkpoint';
import { encodeDeviceToken } from '@/features/sync/device-token';
import { ArchiveMergeConflict, backupsEqual } from '@/features/sync/merge';
import { getAutomaticSyncStatus, publishAutomaticSyncStatus, subscribeAutomaticSyncStatus } from '@/features/sync/status';
import { describeConnectedSync } from '@/features/sync/status-view';
import { readConnection, readPendingClaim, savedAutomaticSync, savedConnectionOrigin, saveConnection, savePendingClaim,
  stageRotationCredential, unlockSavedToken } from '@/features/sync/session';
import type { SyncConnection } from '@/features/sync/session';
import { useLanguage } from '@/i18n/use-language';
import { Button, Card, CardHeader, Columns, Field, IconBadge, Inset, ListRow, LoadingState, PageHeader, Screen, Segmented, syncTint, useLayout, Confirmed } from '@/ui/components';
import { Icon } from '@/ui/icon';
import { color, font, space, type as typography } from '@/ui/theme';

export default function SyncScreen() {
  const profile = useProfile();
  return profile === 'demo' ? <Redirect href="/settings" /> : <PersonalSyncScreen />;
}

function PersonalSyncScreen() {
  const { t } = useLanguage();
  const router = useRouter();
  const { desktop } = useLayout();
  const [origin, setOrigin] = useState('');
  const [savedOrigin, setSavedOrigin] = useState<string | null>(null);
  const [credential, setCredential] = useState('');
  const [recovery, setRecovery] = useState('');
  const [connection, setConnection] = useState<SyncConnection | null>(null);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [revoked, setRevoked] = useState(false);
  const automaticStatus = useSyncExternalStore(subscribeAutomaticSyncStatus, getAutomaticSyncStatus, getAutomaticSyncStatus);
  const [review, setReview] = useState<Awaited<ReturnType<typeof reviewRemoteCopy>>>();
  const [usePairing, setUsePairing] = useState(false);
  const [revision, setRevision] = useState<number | null>(null);
  const [rotation, setRotation] = useState<SyncCheckpoint['rotation']>();
  const [newRecovery, setNewRecovery] = useState('');
  const [showNewRecovery, setShowNewRecovery] = useState(false);
  const [prepared, setPrepared] = useState<ReturnType<typeof prepareArchiveProvisioning> | null>(null);
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [currentDevice, setCurrentDevice] = useState('');
  const [invitation, setInvitation] = useState<{ code: string; expiresAt: string } | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState('');
  const [deleteRevision, setDeleteRevision] = useState<number>();
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const running = useRef(false);

  useFocusEffect(useCallback(() => {
    let active = true;
    Promise.all([readConnection(), getArchiveForProfile('personal').then(archive => archive?.syncSnapshot()), savedConnectionOrigin()])
      .then(([saved, local, hint]) => {
        if (!active) return;
        setConnection(saved && local?.checkpoint?.archiveId === saved.archiveId ? saved : null);
        setRevision(local?.checkpoint?.revision ?? null);
        setRotation(local?.checkpoint?.rotation);
        const problem = saved && automaticSyncProblem(saved.archiveId);
        if (problem === 'conflict') {
          setConflict(true);
          setError(t('Sincronizzazione automatica in pausa per conflitto.'));
        } else if (problem === 'revoked') {
          setRevoked(true);
          setError(t('Credenziale o codice non valido, scaduto o revocato.'));
        }
        setPending(!!local?.checkpoint && (!!local.checkpoint.attempt || !backupsEqual(local.checkpoint.base, local.backup)));
        setSavedOrigin(hint);
        setOrigin(current => current || saved?.origin || hint || '');
      })
      .catch(() => { if (active) setError(t('Impossibile leggere lo stato di sincronizzazione.')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [t]));

  useFocusEffect(useCallback(() => {
    if (!connection) return;
    return onAutomaticSync(result => {
      if (result.archiveId !== connection.archiveId || running.current) return;
      if (result.status === 'done') {
        setRevision(result.revision);
        setPending(result.pending);
        setDeleteRevision(undefined);
        setConflict(false);
        setRevoked(false);
        setMessage(t('Archivio sincronizzato.'));
      } else {
        setConflict(result.status === 'conflict');
        setRevoked(result.status === 'revoked');
        setError(t(result.status === 'conflict' ? 'Sincronizzazione automatica in pausa per conflitto.'
          : 'Credenziale o codice non valido, scaduto o revocato.'));
      }
    });
  }, [connection, t]));

  async function localArchive() {
    const archive = await getArchiveForProfile('personal');
    if (!archive) throw new Error('Local archive unavailable');
    return archive;
  }

  async function perform(work: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await runSyncOperation(work);
    } catch (failure) {
      const saved = await readConnection().catch(() => null);
      if (failure instanceof ArchiveMergeConflict) {
        setConflict(true);
        if (saved) publishAutomaticSyncStatus({ phase: 'error', archiveId: saved.archiveId, reason: 'conflict' });
        setError(t('Le copie hanno modifiche in conflitto. I dati sono rimasti intatti. Esporta una copia da Conti e storico prima di risolvere il conflitto.'));
      } else if (failure instanceof SyncHttpError && failure.code === 'family_members_active') {
        setDeleteRevision(undefined);
        setError(t('Revoca gli accessi familiari attivi prima di eliminare questa copia dal server.'));
      } else if (failure instanceof SyncHttpError && failure.status === 401) {
        setRevoked(true);
        if (saved) publishAutomaticSyncStatus({ phase: 'error', archiveId: saved.archiveId, reason: 'revoked' });
        setError(t('Credenziale o codice non valido, scaduto o revocato.'));
      } else {
        // The network failed (fetch throws a TypeError) or the server is down: the indicator says "Offline" (P4).
        const unreachable = failure instanceof TypeError || (failure instanceof SyncHttpError && failure.status >= 500);
        if (saved && unreachable) publishAutomaticSyncStatus({ phase: 'error', archiveId: saved.archiveId, reason: 'unavailable' });
        setError(t('Operazione non riuscita. Controlla indirizzo, connessione e credenziali e riprova.'));
      }
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  async function connect() {
    const archive = await localArchive();
    const endpoint = endpointOrigin(origin);
    let token = credential.trim();
    if (usePairing) {
      const code = token;
      const previous = await readPendingClaim();
      const claim = previous?.origin === endpoint && previous.code === code ? previous
        : { origin: endpoint, code, token: encodeDeviceToken(randomness.random(32)) };
      await savePendingClaim(claim);
      await syncChannel(endpoint, '').claim(code, claim.token);
      token = claim.token;
    } else if (!token && savedOrigin === endpoint) {
      token = await unlockSavedToken(endpoint, recovery) ?? '';
    }
    const result = await connectArchive(archive, syncChannel(endpoint, token), recovery);
    try {
      const stored = { origin: endpoint, token, archiveId: result.archiveId, keyHex: bytesToHex(result.key),
        automatic: await savedAutomaticSync(endpoint, result.archiveId) };
      await saveConnection(stored, recovery);
      setConnection(stored);
      clearAutomaticSyncProblem();
      setRevoked(false);
      setConflict(false);
      setSavedOrigin(await savedConnectionOrigin());
      await savePendingClaim(null);
      setRecovery('');
      setCredential('');
      setPrepared(null);
      const local = await archive.syncSnapshot();
      setRevision(local.checkpoint?.revision ?? null);
      const waiting = !!local.checkpoint && (!!local.checkpoint.attempt || !backupsEqual(local.checkpoint.base, local.backup));
      setPending(waiting);
      if (local.checkpoint) publishAutomaticSyncStatus({ phase: 'synced', archiveId: result.archiveId, revision: local.checkpoint.revision, pending: waiting });
    } finally {
      result.key.fill(0);
    }
    await reportArchiveUpdate(t('Dispositivo collegato.'));
  }

  async function reportArchiveUpdate(message: string) {
    setMessage(message);
    try {
      await refreshReminders();
    } catch {
      setError(t('Impossibile aggiornare i promemoria.'));
    }
  }

  async function synchronize(saved: SyncConnection) {
    const archive = await localArchive();
    const key = hexToBytes(saved.keyHex);
    try {
      const revision = await syncArchive(archive, syncChannel(saved.origin, saved.token), key, saved.archiveId, randomness);
      setRevision(revision);
      clearAutomaticSyncProblem();
      const local = await archive.syncSnapshot();
      const waiting = !!local.checkpoint && (!!local.checkpoint.attempt || !backupsEqual(local.checkpoint.base, local.backup));
      setPending(waiting);
      // A manual sync also updates the indicator in the sidebar, the header and the settings (P4).
      publishAutomaticSyncStatus({ phase: 'synced', archiveId: saved.archiveId, revision, pending: waiting });
      setDeleteRevision(undefined);
      setConflict(false);
      setRevoked(false);
      setReview(undefined);
    } finally {
      key.fill(0);
    }
    await reportArchiveUpdate(t('Archivio sincronizzato.'));
  }

  async function disconnect() {
    const archive = await localArchive();
    const local = await archive.syncSnapshot();
    if (local.checkpoint && !await archive.applySyncCheckpoint(local, null)) throw new Error('Archive changed');
    await saveConnection(null);
    clearAutomaticSyncProblem();
    await savePendingClaim(null);
    setConnection(null);
    setSavedOrigin(null);
    setRevision(null);
    setPending(false);
    setConflict(false);
    setReview(undefined);
    setDevices([]);
    setInvitation(null);
    setDeleteRevision(undefined);
    setMessage(t('Dispositivo scollegato da questa copia. I dati locali sono disponibili.'));
  }

  async function loadDevices(saved: SyncConnection) {
    const result = await syncChannel(saved.origin, saved.token).devices();
    setCurrentDevice(result.currentDeviceId);
    setDevices(result.devices);
  }

  async function reviewServerDeletion(saved: SyncConnection) {
    const snapshot = await syncChannel(saved.origin, saved.token).pull();
    if (snapshot.id !== saved.archiveId) throw new Error('Unexpected archive');
    setDeleteRevision(snapshot.revision);
  }

  async function deleteServerCopy(saved: SyncConnection, expected: number) {
    const { deleted } = await syncChannel(saved.origin, saved.token).deleteCopy(expected);
    if (deleted !== true) throw new Error('Invalid deletion receipt');
    await disconnect();
    setMessage(t('Copia sincronizzata eliminata. Puoi continuare con il registro locale.'));
  }

  async function inspectRemote(saved: SyncConnection) {
    const key = hexToBytes(saved.keyHex);
    try { setReview(await reviewRemoteCopy(await localArchive(), syncChannel(saved.origin, saved.token), key, saved.archiveId)); }
    finally { key.fill(0); }
  }

  async function replaceLocal(saved: SyncConnection, preview: NonNullable<typeof review>) {
    const key = hexToBytes(saved.keyHex);
    try {
      setRevision(await adoptRemoteCopy(await localArchive(), syncChannel(saved.origin, saved.token), key, preview));
      clearAutomaticSyncProblem();
      setPending(false);
      setConflict(false);
    } finally {
      setReview(undefined);
      key.fill(0);
    }
    await reportArchiveUpdate(t('Copia del server adottata. La copia precedente è disponibile da Conti e storico.'));
  }

  async function beginRotation(saved: SyncConnection) {
    const archive = await localArchive();
    const key = hexToBytes(saved.keyHex);
    try {
      const preparedRotation = await prepareKeyRotation(archive, syncChannel(saved.origin, saved.token), key, saved.archiveId, randomness);
      setNewRecovery(preparedRotation.recoveryCode);
      setShowNewRecovery(true);
      setRotation(preparedRotation.rotation);
      setInvitation(null);
    } finally { key.fill(0); }
  }

  async function confirmRotation(saved: SyncConnection) {
    const archive = await localArchive();
    try {
      await stageRotationCredential(saved, newRecovery);
      const revision = await finishKeyRotation(archive, syncChannel(saved.origin, saved.token).rotate, saved.archiveId, newRecovery,
        async key => {
          const next = { ...saved, keyHex: bytesToHex(key) };
          await saveConnection(next, newRecovery);
          setConnection(next);
        });
      setRevision(revision);
      setNewRecovery('');
      setShowNewRecovery(false);
      setDevices([]);
      setMessage(t('Chiave aggiornata. Abbina di nuovo gli altri dispositivi.'));
    } finally {
      setRotation((await archive.syncSnapshot()).checkpoint?.rotation);
    }
  }

  async function cancelRotation(saved: SyncConnection) {
    await cancelUnsentKeyRotation(await localArchive(), saved.archiveId);
    setRotation(undefined);
    setNewRecovery('');
    setShowNewRecovery(false);
  }

  const setupColumns = desktop && revision === null;
  const reviewedLocal = review && parseBackup(review.expected.backup);
  const reviewedRemote = review && parseBackup(review.backup);

  const view = connection ? describeConnectedSync({ archiveId: connection.archiveId, busy, conflict, revoked, pending, status: automaticStatus }) : undefined;
  return (
    <Screen tabBar={false} maxWidth={900}>
      <PageHeader title={t('Sincronizzazione cifrata')}
        subtitle={t('Il server conserva dati cifrati. Tieni la chiave di recupero in un posto sicuro.')}
        back={() => (router.canGoBack() ? router.back() : router.replace('/settings'))} />
      {!!message && <Text accessibilityLiveRegion="polite" style={typography.body}>{message}</Text>}
      {!!error && <Text accessibilityRole="alert" style={styles.warning}>{error}</Text>}
      {!connection && revision !== null && <Text style={typography.caption}>{t('Revisione verificata {0}', revision)}</Text>}
      {!connection && pending && <Text style={typography.caption}>{t('Modifiche locali in attesa di sincronizzazione.')}</Text>}
      {loading ? <LoadingState summary={false} rows={2} /> : connection && view ? (
        <Columns ratios={[1.1, 1]}>{[
        <Card key="status">
          {/* The state first, in words and colour (P4): what is happening and whether something is needed. */}
          <View style={styles.hero}>
            <IconBadge icon={view.state === 'synced' ? 'check' : 'sync'} tint={syncTint(view)} size={52} />
            <View style={styles.heroCopy}>
              <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={styles.heroTitle}>{t(view.title)}</Text>
              <Text style={typography.caption}>{t(view.detail)}</Text>
            </View>
          </View>
          <Inset style={styles.facts}>
            {revision !== null && <Text style={typography.body}>{t('Revisione verificata {0}', revision)}</Text>}
            {pending && <Text style={[typography.caption, { color: color.warning }]}>{t('Modifiche locali in attesa di sincronizzazione.')}</Text>}
            <Text style={typography.caption} numberOfLines={1}>{connection.origin}</Text>
          </Inset>
          <View style={styles.actions}>
            <Button label={t('Sincronizza ora')} icon="sync" fit disabled={busy || !!rotation} onPress={() => void perform(() => synchronize(connection))} />
            <Button label={t('Sincronizzazione automatica')} variant={connection.automatic === true ? 'light' : 'secondary'}
              icon={connection.automatic === true ? 'check' : undefined} fit
              disabled={busy || !!rotation} onPress={() => void (async () => {
                const next = { ...connection, automatic: !connection.automatic };
                await perform(async () => {
                  await saveConnection(next);
                  setConnection(next);
                  clearAutomaticSyncProblem();
                });
                if (next.automatic) void syncAutomatically().catch(() => undefined);
              })()} />
          </View>
          {connection.automatic && <Text style={typography.caption}>{t('Quadra sincronizza ogni minuto con l’app aperta.')}</Text>}
          {conflict && !rotation && (
            review && reviewedLocal && reviewedRemote ? <Inset style={styles.stack}>
              <Text accessibilityRole="header" style={typography.cardTitle}>{t('Confronto delle copie')}</Text>
              <Text style={typography.body}>{t('Copia locale: {0} conti, {1} movimenti', reviewedLocal.accounts.length, reviewedLocal.movements.length)}</Text>
              <Text style={typography.body}>{t('Copia del server: {0} conti, {1} movimenti', reviewedRemote.accounts.length, reviewedRemote.movements.length)}</Text>
              <Text style={styles.warning}>{t('Adottare la copia del server sostituisce le modifiche locali. Quadra conserva la copia precedente nel dispositivo.')}</Text>
              <View style={styles.actions}>
                <Button label={t('Adotta la copia del server')} variant="danger" compact fit disabled={busy} onPress={() => void perform(() => replaceLocal(connection, review))} />
                <Button label={t('Chiudi confronto')} variant="secondary" compact fit disabled={busy} onPress={() => setReview(undefined)} />
              </View>
            </Inset> : <Button label={t('Confronta con la copia del server')} variant="secondary" compact fit disabled={busy} onPress={() => void perform(() => inspectRemote(connection))} />
          )}
        </Card>,
        <Card key="devices">
          <CardHeader icon="people" title={t('Dispositivi e sicurezza')} />
          <Text style={typography.caption}>{t('Gli altri dispositivi si collegano con un codice di abbinamento e la chiave di recupero.')}</Text>
          <View style={styles.actions}>
            <Button label={t('Mostra dispositivi')} icon="people" variant="secondary" compact fit disabled={busy} onPress={() => void perform(() => loadDevices(connection))} />
            {devices.find(device => device.id === currentDevice)?.canManage && !rotation && <>
              <Button label={t('Genera codice di abbinamento')} variant="secondary" compact fit disabled={busy} onPress={() => void perform(async () => {
                setInvitation(await syncChannel(connection.origin, connection.token).invitation());
              })} />
              <Button label={t('Prepara rotazione della chiave')} variant="secondary" compact fit disabled={busy} onPress={() => void perform(() => beginRotation(connection))} />
              {deleteRevision === undefined && (
                <Button label={t('Prepara eliminazione della copia sul server')} variant="secondary" compact fit disabled={busy}
                  onPress={() => void perform(() => reviewServerDeletion(connection))} />
              )}
            </>}
          </View>
          {devices.find(device => device.id === currentDevice)?.canManage && !rotation && deleteRevision !== undefined && (
            <Inset style={styles.stack}>
              <Text accessibilityRole="header" style={typography.cardTitle}>{t('Elimina copia sincronizzata')}</Text>
              <Text style={styles.warning}>{t('Questa azione elimina la revisione {0} dal server e revoca i dispositivi. Potrai continuare con il registro locale.', deleteRevision)}</Text>
              <View style={styles.actions}>
                <Button label={t('Conferma eliminazione dal server')} variant="danger" compact fit disabled={busy}
                  onPress={() => void perform(() => deleteServerCopy(connection, deleteRevision))} />
                <Button label={t('Annulla eliminazione')} variant="secondary" compact fit disabled={busy} onPress={() => setDeleteRevision(undefined)} />
              </View>
            </Inset>
          )}
          {rotation && <Inset style={styles.stack}>
            <Text accessibilityRole="header" style={typography.cardTitle}>{t('Rotazione della chiave')}</Text>
            <Text style={typography.body}>{t('Conserva la nuova chiave prima di confermare. Gli altri dispositivi e gli inviti saranno revocati.')}</Text>
            {showNewRecovery ? <Text style={typography.body} selectable>{newRecovery}</Text> : (
              <Field label={t('Nuova chiave di recupero')} value={newRecovery} onChangeText={setNewRecovery} autoCapitalize="none" autoComplete="off" secureTextEntry
                placeholder="quadra1-…" />
            )}
            <View style={styles.actions}>
              <Button label={t('Conferma rotazione e revoca')} variant="danger" compact fit disabled={busy || !newRecovery}
                onPress={() => void perform(() => confirmRotation(connection))} />
              {!rotation.started && <Button label={t('Annulla rotazione')} variant="secondary" compact fit disabled={busy}
                onPress={() => void perform(() => cancelRotation(connection))} />}
            </View>
          </Inset>}
          {invitation && <Inset style={styles.stack}>
            <Text style={typography.body} selectable>{invitation.code}</Text>
            <Text style={typography.caption}>{t('Il codice scade tra 15 minuti. Passa la chiave di recupero separatamente.')}</Text>
          </Inset>}
          {devices.map(device => (
            <Inset key={device.id} style={styles.device}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={typography.bodyStrong} numberOfLines={1}>{device.id === currentDevice ? t('Questo dispositivo') : device.id}</Text>
                <Text style={typography.caption}>{device.revoked ? t('Revocato') : device.canManage ? t('Amministratore') : t('Autorizzato')}</Text>
              </View>
              {!device.revoked && !rotation && (confirmRevoke === device.id ? (
                <Button label={t('Conferma revoca')} variant="danger" compact disabled={busy} onPress={() => void perform(async () => {
                  await syncChannel(connection.origin, connection.token).revoke(device.id);
                  setConfirmRevoke('');
                  if (device.id === currentDevice) await disconnect();
                  else await loadDevices(connection);
                })} />
              ) : <Button label={t('Revoca dispositivo')} variant="secondary" compact disabled={busy} onPress={() => setConfirmRevoke(device.id)} />)}
            </Inset>
          ))}
          <Confirmed title={t('Scollegare questo dispositivo?')} confirmLabel={t('Scollega')}
            body={t('I dati restano qui, ma non si aggiornano più con gli altri dispositivi. Per ricollegarlo serve la chiave di recupero.')}
            onConfirm={() => void perform(disconnect)}>
            {ask => <Button label={t('Scollega da questa copia')} variant="danger" compact fit disabled={busy || !!rotation?.started} onPress={ask} />}
          </Confirmed>
        </Card>,
        ]}</Columns>
      ) : (
        <View style={setupColumns ? styles.setupColumns : styles.stack}>
          <Card style={setupColumns && styles.setupCard}>
            <CardHeader icon="sync" title={t('Collega questo dispositivo')} />
            <Text style={typography.caption}>{t('Usa questa opzione se hai già una copia sul server.')}</Text>
            <Field label={t('Indirizzo del server')} value={origin} onChangeText={setOrigin} autoCapitalize="none" inputMode="url"
              placeholder="https://sync.esempio.it" />
            {/* One segmented control instead of two stacked chips (AUDIT SYN-02). */}
            <View style={desktop && styles.segmented}>
              <Segmented value={usePairing ? 'pairing' : 'credential'} onChange={value => { setUsePairing(value === 'pairing'); setCredential(''); }}
                options={[{ value: 'credential', label: t('Token') }, { value: 'pairing', label: t('Abbinamento') }]} />
            </View>
            <Field label={usePairing ? t('Codice di abbinamento') : t('Token del dispositivo')}
              value={credential} onChangeText={setCredential} autoCapitalize="none" autoComplete="off" secureTextEntry
              placeholder={usePairing ? t('Il codice ricevuto dall’altro dispositivo') : t('Il token dato dal gestore del server')} />
            <Field label={t('Chiave di recupero')} value={recovery} onChangeText={setRecovery} autoCapitalize="none" autoComplete="off" secureTextEntry
              placeholder="quadra1-…" />
            <Button label={t('Collega archivio')} icon="sync" fit
              disabled={busy || !origin || (!credential && (usePairing || origin.trim().replace(/\/$/, '') !== savedOrigin)) || !recovery}
              onPress={() => void perform(connect)} />
            {Platform.OS === 'web' && <Text style={typography.caption}>{t('Sul Web puoi riaprire questo dispositivo con la chiave di recupero.')}</Text>}
            {revision !== null && <Button label={t('Scollega da questa copia')} variant="danger" compact fit disabled={busy} onPress={() => void perform(disconnect)} />}
          </Card>
          {revision === null && (
            <Card style={setupColumns && styles.setupCard}>
              <CardHeader icon="insurance" title={t('Primo dispositivo')} />
              {prepared ? (
                <>
                  <Text style={typography.body}>{t('Conserva la chiave di recupero. Consegna al gestore del server solo il file cifrato.')}</Text>
                  <Inset><Text style={typography.bodyStrong} selectable>{prepared.recoveryCode}</Text></Inset>
                  <View style={styles.actions}>
                    <Button label={t('Esporta file di configurazione cifrato')} icon="download" variant="secondary" compact fit disabled={busy} onPress={() => void perform(async () => {
                      await shareArchiveFile(JSON.stringify(prepared.provisioning), 'json');
                    })} />
                    <Button label={t('Nascondi chiave')} variant="secondary" compact fit disabled={busy} onPress={() => setPrepared(null)} />
                  </View>
                </>
              ) : <>
                <Text style={typography.caption}>{t('Prepara una copia cifrata di questo archivio per il server.')}</Text>
                <Button label={t('Prepara questa copia per il sync')} variant="secondary" compact fit disabled={busy} onPress={() => void perform(async () => {
                  const archive = await localArchive();
                  setPrepared(prepareArchiveProvisioning(await archive.exportBackup(), randomness));
                })} />
              </>}
            </Card>
          )}
        </View>
      )}
      <Card padded={false}>
        <ListRow flat icon="people" title={t('Sincronizzazione in famiglia')} href="/family-sync"
          right={<Icon name="forward" size={14} tint={color.textMuted} />} />
        <ListRow flat icon="list" title={t('Conti e storico')} subtitle={t('Saldi, movimenti e copie precedenti')} href="/archive"
          right={<Icon name="forward" size={14} tint={color.textMuted} />} />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  warning: { ...typography.body, color: color.negative },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  stack: { gap: space.md },
  setupColumns: { flexDirection: 'row', gap: space.lg, alignItems: 'flex-start' },
  setupCard: { flex: 1, minWidth: 0 },
  segmented: { width: 360, maxWidth: '100%' },
  device: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  hero: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  heroCopy: { flex: 1, minWidth: 0, gap: 4 },
  heroTitle: { fontFamily: font.bold, fontSize: 22, letterSpacing: -0.4, color: color.text },
  facts: { gap: 4 },
});
