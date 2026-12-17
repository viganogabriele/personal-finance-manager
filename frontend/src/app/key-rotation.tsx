import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import { Redirect, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useProfile } from '@/features/demo/profile';
import { getArchiveForProfile } from '@/features/local-ledger/database';
import { refreshReminders } from '@/features/local-ledger/calendar-reminders';
import { clearAutomaticSyncProblem, runSyncOperation, syncRandomness as randomness } from '@/features/sync/automatic';
import { syncChannel, SyncHttpError } from '@/features/sync/channel';
import type { SyncCheckpoint } from '@/features/sync/checkpoint';
import { cancelUnsentKeyRotation, finishKeyRotation, prepareKeyRotation, syncArchive } from '@/features/sync/client';
import { ArchiveMergeConflict } from '@/features/sync/merge';
import { resealOwnerVaults } from '@/features/spaces/space-service';
import { checkBeforeKeyRotation, verifyAfterKeyRotation } from '@/features/sync/rotation';
import type { PostRotationCheck, PreRotationCheck } from '@/features/sync/rotation';
import { readConnection, savedConnectionOrigin, saveConnection, stageRotationCredential } from '@/features/sync/session';
import type { SyncConnection } from '@/features/sync/session';
import { publishAutomaticSyncStatus } from '@/features/sync/status';
import { useLanguage } from '@/i18n/use-language';
import { Button, Card, CardHeader, Columns, Field, IconBadge, Inset, LoadingState, PageHeader, Screen } from '@/ui/components';
import type { IconName } from '@/ui/icon';
import { color, font, radius, space, type as typography } from '@/ui/theme';

export default function KeyRotationScreen() {
  const profile = useProfile();
  return profile === 'demo' ? <Redirect href="/settings" /> : <PersonalKeyRotationScreen />;
}

function PersonalKeyRotationScreen() {
  const { t } = useLanguage();
  const router = useRouter();
  const [connection, setConnection] = useState<SyncConnection | null>(null);
  const [needsUnlock, setNeedsUnlock] = useState(false);
  const [loading, setLoading] = useState(true);
  const [rotation, setRotation] = useState<SyncCheckpoint['rotation']>();
  const [preCheck, setPreCheck] = useState<PreRotationCheck>();
  const [postCheck, setPostCheck] = useState<PostRotationCheck>();
  // P8-01: owner vaults of shared spaces still sealed with the previous key, with what is needed to retry.
  const [vaults, setVaults] = useState<{ failed: string[]; previous: SyncConnection; nextKey: Uint8Array }>();
  const [newRecovery, setNewRecovery] = useState('');
  const [showNewRecovery, setShowNewRecovery] = useState(false);
  const [invitation, setInvitation] = useState<{ code: string; expiresAt: string } | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const running = useRef(false);

  async function localArchive() {
    const archive = await getArchiveForProfile('personal');
    if (!archive) throw new Error('Local archive unavailable');
    return archive;
  }

  const runPreCheck = useCallback(async (saved: SyncConnection) => {
    const archive = await localArchive();
    const key = hexToBytes(saved.keyHex);
    try {
      const check = await checkBeforeKeyRotation(archive, syncChannel(saved.origin, saved.token), key, saved.archiveId);
      setPreCheck(check);
    } finally {
      key.fill(0);
    }
  }, []);

  const perform = useCallback(async (work: () => Promise<void>) => {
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
        if (saved) publishAutomaticSyncStatus({ phase: 'error', archiveId: saved.archiveId, reason: 'conflict' });
        setError(t('Le copie hanno modifiche in conflitto. I dati sono rimasti intatti. Esporta una copia da Conti e storico prima di risolvere il conflitto.'));
      } else if (failure instanceof SyncHttpError && failure.status === 401) {
        if (saved) publishAutomaticSyncStatus({ phase: 'error', archiveId: saved.archiveId, reason: 'revoked' });
        setError(t('Credenziale o codice non valido, scaduto o revocato.'));
      } else {
        setError(t('Operazione non riuscita. Controlla indirizzo, connessione e credenziali e riprova.'));
      }
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, [t]);

  useFocusEffect(useCallback(() => {
    let active = true;
    Promise.all([readConnection(), getArchiveForProfile('personal').then(archive => archive?.syncSnapshot()), savedConnectionOrigin()])
      .then(async ([saved, local, hint]) => {
        if (!active) return;
        const activeConnection = saved && local?.checkpoint?.archiveId === saved.archiveId ? saved : null;
        setConnection(activeConnection);
        setNeedsUnlock(!activeConnection && !!hint);
        setRotation(local?.checkpoint?.rotation);
        if (activeConnection && !local?.checkpoint?.rotation) {
          try {
            const archive = await localArchive();
            const key = hexToBytes(activeConnection.keyHex);
            try {
              const check = await checkBeforeKeyRotation(archive, syncChannel(activeConnection.origin, activeConnection.token), key, activeConnection.archiveId);
              if (active) setPreCheck(check);
            } finally {
              key.fill(0);
            }
          } catch {
            if (active) setError(t('Impossibile completare il controllo iniziale. Controlla la connessione e riprova.'));
          }
        }
      })
      .catch(() => { if (active) setError(t('Impossibile leggere lo stato di sincronizzazione.')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [t]));

  async function synchronizeAndRecheck(saved: SyncConnection) {
    const archive = await localArchive();
    const key = hexToBytes(saved.keyHex);
    try {
      const revision = await syncArchive(archive, syncChannel(saved.origin, saved.token), key, saved.archiveId, randomness);
      clearAutomaticSyncProblem();
      publishAutomaticSyncStatus({ phase: 'synced', archiveId: saved.archiveId, revision, pending: false });
      const check = await checkBeforeKeyRotation(archive, syncChannel(saved.origin, saved.token), key, saved.archiveId);
      setPreCheck(check);
    } finally {
      key.fill(0);
    }
    try { await refreshReminders(); } catch { /* Reminder refresh is optional here. */ }
    setMessage(t('Archivio sincronizzato. Controllo aggiornato.'));
  }

  async function beginRotation(saved: SyncConnection) {
    const archive = await localArchive();
    const key = hexToBytes(saved.keyHex);
    try {
      const prepared = await prepareKeyRotation(archive, syncChannel(saved.origin, saved.token), key, saved.archiveId, randomness);
      setNewRecovery(prepared.recoveryCode);
      setShowNewRecovery(true);
      setRotation(prepared.rotation);
      setPostCheck(undefined);
      setInvitation(null);
    } finally {
      key.fill(0);
    }
  }

  async function confirmRotation(saved: SyncConnection) {
    const archive = await localArchive();
    const usedRecovery = newRecovery;
    let activeConnection = saved;
    try {
      await stageRotationCredential(saved, usedRecovery);
      const revision = await finishKeyRotation(archive, syncChannel(saved.origin, saved.token).rotate, saved.archiveId, usedRecovery,
        async key => {
          const next = { ...saved, keyHex: bytesToHex(key) };
          // P8-01: the owner vaults of shared spaces follow the new archive key. Failures are shown after the check.
          const resealed = await resealOwnerVaults(saved, key).catch(() => ({ failed: ['all'] }));
          setVaults({ failed: resealed.failed, previous: saved, nextKey: key.slice() });
          await saveConnection(next, usedRecovery);
          activeConnection = next;
          setConnection(next);
        });
      publishAutomaticSyncStatus({ phase: 'synced', archiveId: saved.archiveId, revision, pending: false });
      const verified = await verifyAfterKeyRotation(archive, syncChannel(activeConnection.origin, activeConnection.token), usedRecovery, activeConnection.archiveId, revision);
      setPostCheck(verified);
      setNewRecovery('');
      setShowNewRecovery(false);
      setPreCheck(undefined);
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
    await runPreCheck(saved);
  }

  const back = () => (router.canGoBack() ? router.back() : router.replace('/sync'));

  const recoveryGuide = (
    <Card key="recovery-guide">
      <CardHeader icon="phone" title={t('Recupero di un dispositivo perso')} />
      <Steps items={[
        t('Da un altro dispositivo amministratore, esegui la rotazione guidata qui accanto: cambia la chiave e revoca subito il dispositivo perso e tutti gli inviti.'),
        t('Genera un codice di abbinamento e ricollega i dispositivi fidati o il dispositivo sostitutivo con la nuova chiave di recupero.'),
        t('Se anche il dispositivo che esegue la rotazione è compromesso, autorizza prima un nuovo amministratore dal server o riparti da un backup cifrato.'),
      ]} />
      <Inset style={styles.note}>
        <IconBadge icon="help" tint={color.warning} size={32} />
        <Text style={[typography.caption, { flex: 1 }]}>
          {t('Se hai perso l’unico dispositivo collegato, puoi recuperare i dati su un dispositivo nuovo con la chiave di recupero e un token dal server, oppure ripristinando un backup cifrato.')}
        </Text>
      </Inset>
      <View style={styles.actions}>
        <Button label={t('Come proteggere i tuoi dati')} variant="secondary" compact fit href="/backup-guide" />
      </View>
    </Card>
  );

  let workflowCard;
  if (loading) {
    workflowCard = <LoadingState key="loading" summary={false} rows={3} />;
  } else if (!connection) {
    workflowCard = (
      <Card key="unlock">
        <CardHeader icon="insurance" title={needsUnlock ? t('Sblocca la sincronizzazione') : t('Collega un dispositivo amministratore')} />
        <Text style={typography.body}>
          {needsUnlock
            ? t('Sblocca il dispositivo con la chiave di recupero nella pagina di sincronizzazione per avviare la rotazione guidata.')
            : t('Per ruotare le chiavi collega prima un dispositivo amministratore nella pagina di sincronizzazione.')}
        </Text>
        <Button label={t('Torna alla sincronizzazione')} icon="sync" fit onPress={() => router.replace('/sync')} />
      </Card>
    );
  } else if (postCheck) {
    workflowCard = (
      <Card key="post-check">
        <CardHeader icon="check" title={t('Controllo dopo la rotazione')} />
        <CheckRow
          ok={postCheck.keyVerified}
          title={postCheck.keyVerified ? t('Nuova chiave verificata sul server') : t('Verifica della nuova chiave non riuscita')}
          detail={t('Revisione verificata {0}', postCheck.revision)}
        />
        <CheckRow
          ok={postCheck.otherActiveDevices === 0}
          title={postCheck.otherActiveDevices === 0
            ? t('Nessun altro dispositivo attivo')
            : t('{0} altri dispositivi ancora attivi', postCheck.otherActiveDevices)}
          detail={postCheck.revokedDevices > 0
            ? t('Gli altri dispositivi e gli inviti sono stati revocati.')
            : t('Solo questo dispositivo ha accesso all’archivio.')}
        />
        {vaults && (
          <CheckRow
            ok={vaults.failed.length === 0}
            title={vaults.failed.length === 0 ? t('Chiavi degli spazi condivisi aggiornate') : t('Chiavi degli spazi condivisi da aggiornare')}
            detail={vaults.failed.length === 0
              ? t('Gli spazi di cui sei proprietario restano apribili dagli altri tuoi dispositivi.')
              : t('Alcuni spazi di cui sei proprietario usano ancora la chiave precedente. Riprova prima di chiudere questa pagina.')}
          />
        )}
        {!!vaults?.failed.length && (
          <Button label={t('Riprova ad aggiornare gli spazi')} icon="sync" variant="secondary" compact fit disabled={busy}
            onPress={() => void perform(async () => {
              const resealed = await resealOwnerVaults(vaults.previous, vaults.nextKey);
              setVaults({ ...vaults, failed: resealed.failed });
            })} />
        )}
        <Inset style={styles.stack}>
          <Text style={typography.bodyStrong}>{t('Riabbina gli altri dispositivi')}</Text>
          <Text style={typography.caption}>{t('Genera un codice monouso e usa la nuova chiave di recupero sul dispositivo da collegare.')}</Text>
          <View style={styles.actions}>
            <Button label={t('Genera codice di abbinamento')} icon="people" fit disabled={busy}
              onPress={() => void perform(async () => {
                setInvitation(await syncChannel(connection.origin, connection.token).invitation());
              })} />
            <Button label={t('Torna alla sincronizzazione')} variant="secondary" compact fit onPress={() => router.replace('/sync')} />
          </View>
          {invitation && (
            <Inset style={styles.stack}>
              <Text style={typography.bodyStrong} selectable>{invitation.code}</Text>
              <Text style={typography.caption}>{t('Il codice scade tra 15 minuti. Passa la chiave di recupero separatamente.')}</Text>
            </Inset>
          )}
        </Inset>
      </Card>
    );
  } else if (rotation) {
    workflowCard = (
      <Card key="confirm-rotation">
        <CardHeader icon="key" title={t('Conferma la rotazione della chiave')} />
        <Text style={typography.body}>{t('Conserva la nuova chiave prima di confermare. Gli altri dispositivi e gli inviti saranno revocati.')}</Text>
        {showNewRecovery ? (
          <Inset><Text style={typography.bodyStrong} selectable>{newRecovery}</Text></Inset>
        ) : (
          <Field label={t('Nuova chiave di recupero')} value={newRecovery} onChangeText={setNewRecovery}
            autoCapitalize="none" autoComplete="off" secureTextEntry placeholder="quadra1-…" />
        )}
        <View style={styles.actions}>
          <Button label={t('Conferma rotazione e revoca')} variant="danger" fit disabled={busy || !newRecovery}
            onPress={() => void perform(() => confirmRotation(connection))} />
          {!rotation.started && (
            <Button label={t('Annulla rotazione')} variant="secondary" compact fit disabled={busy}
              onPress={() => void perform(() => cancelRotation(connection))} />
          )}
        </View>
      </Card>
    );
  } else {
    workflowCard = (
      <Card key="pre-check">
        <CardHeader icon="insurance" title={t('Controllo prima della rotazione')}
          action={t('Aggiorna controllo')} onAction={() => void perform(() => runPreCheck(connection))} />
        {preCheck ? (
          <>
            <CheckRow
              ok={preCheck.isManager}
              title={preCheck.isManager ? t('Questo dispositivo è amministratore') : t('Serve un dispositivo amministratore')}
              detail={preCheck.isManager
                ? t('Può ruotare le chiavi e revocare gli altri dispositivi.')
                : t('Apri questa pagina da un dispositivo amministratore per ruotare le chiavi.')}
            />
            <CheckRow
              ok={!preCheck.hasPendingLocalChanges && !preCheck.serverAhead}
              tone={!preCheck.hasPendingLocalChanges && !preCheck.serverAhead ? 'positive' : 'warning'}
              title={!preCheck.hasPendingLocalChanges && !preCheck.serverAhead
                ? t('Revisione verificata {0}', preCheck.revision)
                : t('Sincronizza prima di ruotare le chiavi')}
              detail={!preCheck.hasPendingLocalChanges && !preCheck.serverAhead
                ? t('Nessuna modifica in attesa.')
                : t('Allinea questo dispositivo con il server prima di procedere.')}
            />
            <CheckRow
              ok={preCheck.otherActiveDevices === 0}
              tone={preCheck.otherActiveDevices === 0 ? 'positive' : 'warning'}
              icon="people"
              title={preCheck.otherActiveDevices === 0
                ? t('Nessun altro dispositivo attivo')
                : preCheck.otherActiveDevices === 1
                ? t('1 altro dispositivo sarà revocato')
                : t('{0} altri dispositivi saranno revocati', preCheck.otherActiveDevices)}
              detail={preCheck.otherActiveDevices === 0
                ? t('Solo questo dispositivo rimarrà collegato.')
                : t('Dovrai riabbinarli con la nuova chiave di recupero.')}
            />
            <View style={styles.actions}>
              {(preCheck.hasPendingLocalChanges || preCheck.serverAhead) && (
                <Button label={t('Sincronizza ora')} icon="sync" fit disabled={busy}
                  onPress={() => void perform(() => synchronizeAndRecheck(connection))} />
              )}
              <Button label={t('Prepara rotazione della chiave')} icon="key" fit disabled={busy || !preCheck.ready}
                onPress={() => void perform(() => beginRotation(connection))} />
            </View>
          </>
        ) : (
          <View style={styles.actions}>
            <Button label={t('Ripeti controllo')} variant="secondary" compact fit disabled={busy}
              onPress={() => void perform(() => runPreCheck(connection))} />
          </View>
        )}
      </Card>
    );
  }

  return (
    <Screen tabBar={false}>
      <PageHeader title={t('Chiavi e recupero')}
        subtitle={t('Cambia la chiave di recupero, revoca i dispositivi e verifica lo stato prima e dopo.')}
        back={back} />
      {!!message && <Text accessibilityLiveRegion="polite" style={typography.body}>{message}</Text>}
      {!!error && <Text accessibilityRole="alert" style={styles.warning}>{error}</Text>}
      <Columns ratios={[1.15, 1]}>{[workflowCard, recoveryGuide]}</Columns>
    </Screen>
  );
}

function CheckRow({ ok, tone, icon, title, detail }: {
  ok: boolean;
  tone?: 'positive' | 'warning' | 'negative';
  icon?: IconName;
  title: string;
  detail: string;
}) {
  const resolvedTone = tone ?? (ok ? 'positive' : 'negative');
  const tint = resolvedTone === 'positive' ? color.positive : resolvedTone === 'warning' ? color.warning : color.negative;
  const symbol: IconName = icon ?? (ok ? 'check' : 'help');
  return (
    <Inset style={styles.checkRow}>
      <IconBadge icon={symbol} tint={tint} size={34} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text style={typography.bodyStrong}>{title}</Text>
        <Text style={typography.caption}>{detail}</Text>
      </View>
    </Inset>
  );
}

function Steps({ items }: { items: string[] }) {
  return (
    <View style={styles.steps}>
      {items.map((item, index) => (
        <View key={item} style={styles.step}>
          <View style={styles.number}><Text style={styles.numberText}>{index + 1}</Text></View>
          <Text style={[typography.body, { flex: 1 }]}>{item}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  warning: { ...typography.body, color: color.negative },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  stack: { gap: space.md },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  steps: { gap: space.md },
  step: { flexDirection: 'row', gap: space.md, alignItems: 'flex-start' },
  number: {
    width: 24, height: 24, borderRadius: radius.pill, backgroundColor: color.surfaceRaised,
    alignItems: 'center', justifyContent: 'center', marginTop: -1,
  },
  numberText: { fontFamily: font.semibold, fontSize: 12.5, color: color.text },
  note: { flexDirection: 'row', gap: space.md, alignItems: 'center' },
});
