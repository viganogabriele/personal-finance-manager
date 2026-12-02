import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import { Link, useFocusEffect } from 'expo-router';
import { useState, useCallback, useRef } from 'react';
import { Platform, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useProfile } from '@/features/demo/profile';
import { Redirect } from 'expo-router';
import { getArchiveForProfile } from '@/features/local-ledger/database';
import { parseBackup } from '@/features/local-ledger/backup';
import { refreshReminders } from '@/features/local-ledger/calendar-reminders';
import { controls, LedgerAction, LedgerField } from '@/features/local-ledger/ledger-controls';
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
import { readConnection, readPendingClaim, savedAutomaticSync, savedConnectionOrigin, saveConnection, savePendingClaim,
  stageRotationCredential, unlockSavedToken } from '@/features/sync/session';
import type { SyncConnection } from '@/features/sync/session';
import { useLanguage } from '@/i18n/use-language';

export default function SyncScreen() {
  const profile = useProfile();
  return profile === 'demo' ? <Redirect href="/settings" /> : <PersonalSyncScreen />;
}

function PersonalSyncScreen() {
  const { t } = useLanguage();
  const [origin, setOrigin] = useState('');
  const [savedOrigin, setSavedOrigin] = useState<string | null>(null);
  const [credential, setCredential] = useState('');
  const [recovery, setRecovery] = useState('');
  const [connection, setConnection] = useState<SyncConnection | null>(null);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [conflict, setConflict] = useState(false);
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
        setMessage(t('Archivio sincronizzato.'));
      } else {
        setConflict(result.status === 'conflict');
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
      if (failure instanceof ArchiveMergeConflict) {
        setConflict(true);
        setError(t('Le copie hanno modifiche in conflitto. I dati sono rimasti intatti. Esporta una copia da Conti e storico prima di risolvere il conflitto.'));
      } else if (failure instanceof SyncHttpError && failure.status === 401) {
        setError(t('Credenziale o codice non valido, scaduto o revocato.'));
      } else {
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
      setSavedOrigin(await savedConnectionOrigin());
      await savePendingClaim(null);
      setRecovery('');
      setCredential('');
      setPrepared(null);
      const local = await archive.syncSnapshot();
      setRevision(local.checkpoint?.revision ?? null);
      setPending(!!local.checkpoint && (!!local.checkpoint.attempt || !backupsEqual(local.checkpoint.base, local.backup)));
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
      setRevision(await syncArchive(archive, syncChannel(saved.origin, saved.token), key, saved.archiveId, randomness));
      clearAutomaticSyncProblem();
      const local = await archive.syncSnapshot();
      setPending(!!local.checkpoint && (!!local.checkpoint.attempt || !backupsEqual(local.checkpoint.base, local.backup)));
      setDeleteRevision(undefined);
      setConflict(false);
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

  const reviewedLocal = review && parseBackup(review.expected.backup);
  const reviewedRemote = review && parseBackup(review.backup);

  return (
    <SafeAreaView style={controls.screen}>
      <ScrollView contentContainerStyle={controls.content} keyboardShouldPersistTaps="handled">
        <Link href="/settings" style={controls.link}>{t('‹ Impostazioni')}</Link>
        <Text accessibilityRole="header" style={controls.title}>{t('Sincronizzazione cifrata')}</Text>
        <Text style={controls.body}>{t('Il server conserva dati cifrati. Tieni la chiave di recupero in un posto sicuro.')}</Text>
        {message && <Text accessibilityLiveRegion="polite" style={controls.body}>{message}</Text>}
        {error && <Text accessibilityRole="alert" style={controls.warning}>{error}</Text>}
        {revision !== null && <Text style={controls.secondary}>{t('Revisione verificata {0}', revision)}</Text>}
        {pending && <Text style={controls.secondary}>{t('Modifiche locali in attesa di sincronizzazione.')}</Text>}
        {loading ? <Text style={controls.secondary}>{t('Caricamento sincronizzazione…')}</Text> : connection ? (
          <View style={controls.card}>
            <Text style={controls.secondary}>{connection.origin}</Text>
            <LedgerAction label={t('Sincronizza ora')} primary disabled={busy || !!rotation} onPress={() => void perform(() => synchronize(connection))} />
            <LedgerAction label={t('Sincronizzazione automatica')} selected={connection.automatic === true}
              disabled={busy || !!rotation} onPress={() => void (async () => {
                const next = { ...connection, automatic: !connection.automatic };
                await perform(async () => {
                  await saveConnection(next);
                  setConnection(next);
                  clearAutomaticSyncProblem();
                });
                if (next.automatic) void syncAutomatically().catch(() => undefined);
              })()} />
            {connection.automatic && <Text style={controls.secondary}>{t('Quadra sincronizza ogni minuto con l’app aperta.')}</Text>}
            {conflict && !rotation && (
              review && reviewedLocal && reviewedRemote ? <View style={controls.card}>
                <Text accessibilityRole="header" style={controls.heading}>{t('Confronto delle copie')}</Text>
                <Text style={controls.body}>{t('Copia locale · {0} conti · {1} movimenti', reviewedLocal.accounts.length, reviewedLocal.movements.length)}</Text>
                <Text style={controls.body}>{t('Copia del server · {0} conti · {1} movimenti', reviewedRemote.accounts.length, reviewedRemote.movements.length)}</Text>
                <Text style={controls.warning}>{t('Adottare la copia del server sostituisce le modifiche locali. Quadra conserva la copia precedente nel dispositivo.')}</Text>
                <LedgerAction label={t('Adotta la copia del server')} disabled={busy} onPress={() => void perform(() => replaceLocal(connection, review))} />
                <LedgerAction label={t('Chiudi confronto')} disabled={busy} onPress={() => setReview(undefined)} />
              </View> : <LedgerAction label={t('Confronta con la copia del server')} disabled={busy} onPress={() => void perform(() => inspectRemote(connection))} />
            )}
            <LedgerAction label={t('Mostra dispositivi')} disabled={busy} onPress={() => void perform(() => loadDevices(connection))} />
            {devices.find(device => device.id === currentDevice)?.canManage && !rotation && <>
              <LedgerAction label={t('Genera codice di abbinamento')} disabled={busy} onPress={() => void perform(async () => {
                setInvitation(await syncChannel(connection.origin, connection.token).invitation());
              })} />
              <LedgerAction label={t('Prepara rotazione della chiave')} disabled={busy} onPress={() => void perform(() => beginRotation(connection))} />
              {deleteRevision === undefined ? (
                <LedgerAction label={t('Prepara eliminazione della copia sul server')} disabled={busy}
                  onPress={() => void perform(() => reviewServerDeletion(connection))} />
              ) : <View style={controls.card}>
                <Text accessibilityRole="header" style={controls.heading}>{t('Elimina copia sincronizzata')}</Text>
                <Text style={controls.warning}>{t('Questa azione elimina la revisione {0} dal server e revoca i dispositivi. Potrai continuare con il registro locale.', deleteRevision)}</Text>
                <LedgerAction label={t('Conferma eliminazione dal server')} disabled={busy}
                  onPress={() => void perform(() => deleteServerCopy(connection, deleteRevision))} />
                <LedgerAction label={t('Annulla eliminazione')} disabled={busy} onPress={() => setDeleteRevision(undefined)} />
              </View>}
            </>}
            {rotation && <View style={controls.card}>
              <Text accessibilityRole="header" style={controls.heading}>{t('Rotazione della chiave')}</Text>
              <Text style={controls.body}>{t('Conserva la nuova chiave prima di confermare. Gli altri dispositivi e gli inviti saranno revocati.')}</Text>
              {showNewRecovery ? <Text style={controls.body} selectable>{newRecovery}</Text> : (
                <LedgerField label={t('Nuova chiave di recupero')} value={newRecovery} onChangeText={setNewRecovery} autoCapitalize="none" autoComplete="off" secureTextEntry />
              )}
              <LedgerAction label={t('Conferma rotazione e revoca')} disabled={busy || !newRecovery}
                onPress={() => void perform(() => confirmRotation(connection))} />
              {!rotation.started && <LedgerAction label={t('Annulla rotazione')} disabled={busy}
                onPress={() => void perform(() => cancelRotation(connection))} />}
            </View>}
            {invitation && <>
              <Text style={controls.body} selectable>{invitation.code}</Text>
              <Text style={controls.secondary}>{t('Il codice scade tra 15 minuti. Passa la chiave di recupero separatamente.')}</Text>
            </>}
            {devices.map(device => (
              <View key={device.id} style={controls.card}>
                <Text style={controls.body}>{device.id === currentDevice ? t('Questo dispositivo') : device.id}</Text>
                <Text style={controls.secondary}>{device.revoked ? t('Revocato') : device.canManage ? t('Amministratore') : t('Autorizzato')}</Text>
                {!device.revoked && !rotation && (confirmRevoke === device.id ? (
                  <LedgerAction label={t('Conferma revoca')} disabled={busy} onPress={() => void perform(async () => {
                    await syncChannel(connection.origin, connection.token).revoke(device.id);
                    setConfirmRevoke('');
                    if (device.id === currentDevice) await disconnect();
                    else await loadDevices(connection);
                  })} />
                ) : <LedgerAction label={t('Revoca dispositivo')} disabled={busy} onPress={() => setConfirmRevoke(device.id)} />)}
              </View>
            ))}
            <LedgerAction label={t('Scollega da questa copia')} disabled={busy || !!rotation?.started} onPress={() => void perform(disconnect)} />
          </View>
        ) : (
          <View style={controls.card}>
            <LedgerField label={t('Indirizzo del server')} value={origin} onChangeText={setOrigin} autoCapitalize="none" inputMode="url" />
            <View style={controls.row}>
              <LedgerAction label={t('Credenziale del dispositivo')} selected={!usePairing} onPress={() => { setUsePairing(false); setCredential(''); }} />
              <LedgerAction label={t('Abbinamento')} selected={usePairing} onPress={() => { setUsePairing(true); setCredential(''); }} />
            </View>
            <LedgerField label={usePairing ? t('Codice di abbinamento') : t('Token del dispositivo')}
              value={credential} onChangeText={setCredential} autoCapitalize="none" autoComplete="off" secureTextEntry />
            <LedgerField label={t('Chiave di recupero')} value={recovery} onChangeText={setRecovery} autoCapitalize="none" autoComplete="off" secureTextEntry />
            <LedgerAction label={t('Collega archivio')} primary
              disabled={busy || !origin || (!credential && (usePairing || origin.trim().replace(/\/$/, '') !== savedOrigin)) || !recovery}
              onPress={() => void perform(connect)} />
            {Platform.OS === 'web' && <Text style={controls.secondary}>{t('Sul Web puoi riaprire questo dispositivo con la chiave di recupero.')}</Text>}
            {revision !== null && <LedgerAction label={t('Scollega da questa copia')} disabled={busy} onPress={() => void perform(disconnect)} />}
          </View>
        )}
        {!loading && !connection && revision === null && (
          <View style={controls.card}>
            <Text accessibilityRole="header" style={controls.heading}>{t('Primo dispositivo')}</Text>
            {prepared ? (
              <>
                <Text style={controls.body}>{t('Conserva la chiave di recupero. Consegna al gestore del server solo il file cifrato.')}</Text>
                <Text style={controls.body} selectable>{prepared.recoveryCode}</Text>
                <LedgerAction label={t('Esporta file di configurazione cifrato')} disabled={busy} onPress={() => void perform(async () => {
                  await shareArchiveFile(JSON.stringify(prepared.provisioning), 'json');
                })} />
                <LedgerAction label={t('Nascondi chiave')} disabled={busy} onPress={() => setPrepared(null)} />
              </>
            ) : <LedgerAction label={t('Prepara questa copia per il sync')} disabled={busy} onPress={() => void perform(async () => {
              const archive = await localArchive();
              setPrepared(prepareArchiveProvisioning(await archive.exportBackup(), randomness));
            })} />}
          </View>
        )}
        <Link href="/archive" style={controls.link}>{t('Conti e storico')}</Link>
      </ScrollView>
    </SafeAreaView>
  );
}
