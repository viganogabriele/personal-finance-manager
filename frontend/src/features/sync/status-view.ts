import type { AutomaticSyncStatus } from './status.ts';

/** How a sync state reads on screen. Texts are the Italian source strings, translated by the caller with `t`. */
export type SyncView = {
  state: 'syncing' | 'synced' | 'pending' | 'offline' | 'conflict' | 'revoked' | 'linked';
  tone: 'accent' | 'positive' | 'warning' | 'negative';
  /** One or two words for the sidebar, the header and the settings row. */
  short: string;
  /** The headline of the sync page. */
  title: string;
  detail: string;
  /** Something only the person can fix (conflict, revoked device): shown in the header even on a phone. */
  needsAction: boolean;
};

const views: Record<SyncView['state'], SyncView> = {
  syncing: { state: 'syncing', tone: 'accent', short: 'In corso', title: 'Sincronizzazione in corso',
    detail: 'Quadra sta scambiando le modifiche cifrate con il server.', needsAction: false },
  synced: { state: 'synced', tone: 'positive', short: 'Sincronizzato', title: 'Tutto sincronizzato',
    detail: 'Questo dispositivo ha le stesse modifiche del server.', needsAction: false },
  pending: { state: 'pending', tone: 'warning', short: 'Da inviare', title: 'Modifiche da inviare',
    detail: 'Le ultime modifiche sono salvate qui e partiranno alla prossima sincronizzazione.', needsAction: false },
  offline: { state: 'offline', tone: 'warning', short: 'Offline', title: 'Server non raggiungibile',
    detail: 'Riprovo da solo tra poco. I dati restano su questo dispositivo.', needsAction: false },
  conflict: { state: 'conflict', tone: 'negative', short: 'In pausa', title: 'Copie in conflitto',
    detail: 'La sincronizzazione è in pausa e i dati sono intatti. Confronta le copie per sceglierne una.', needsAction: true },
  revoked: { state: 'revoked', tone: 'negative', short: 'Non autorizzato', title: 'Dispositivo non più autorizzato',
    detail: 'Collega di nuovo questo dispositivo con un codice di abbinamento o un token nuovo.', needsAction: true },
  linked: { state: 'linked', tone: 'accent', short: 'Collegato', title: 'Copia collegata',
    detail: 'Tocca Sincronizza ora per scambiare le ultime modifiche.', needsAction: false },
};

/** The automatic sync status as an indicator; nothing while no automatic sync is known (idle). */
export function describeSyncStatus(status: AutomaticSyncStatus): SyncView | undefined {
  switch (status.phase) {
    case 'idle': return undefined;
    case 'syncing': return views.syncing;
    case 'synced': return status.pending ? views.pending : views.synced;
    case 'error': return status.reason === 'unavailable' ? views.offline : views[status.reason];
  }
}

/**
 * The headline of the sync page for a connected device. What the page knows right now (an operation running, a
 * conflict or a revoked credential it has just seen, local changes not sent yet) wins over the automatic status;
 * the automatic status counts only for the same archive.
 */
export function describeConnectedSync({ archiveId, busy, conflict, revoked, pending, status }: {
  archiveId: string;
  busy: boolean;
  conflict: boolean;
  revoked: boolean;
  pending: boolean;
  status: AutomaticSyncStatus;
}): SyncView {
  if (busy) return views.syncing;
  if (conflict) return views.conflict;
  if (revoked) return views.revoked;
  const automatic = status.phase !== 'idle' && status.archiveId === archiveId ? describeSyncStatus(status) : undefined;
  if (automatic && automatic.state !== 'synced' && automatic.state !== 'pending') return automatic;
  if (pending) return views.pending;
  return automatic ?? views.linked;
}
