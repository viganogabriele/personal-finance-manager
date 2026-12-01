import { getRandomValues } from 'expo-crypto';

import type { SyncEnvelope } from '../../domain/ledger/sync-envelope';
import { decodeRecoveryKey, openSyncBytes, sealSyncBytes } from '../local-ledger/sync-encryption';
import type { PendingClaim, SyncConnection } from './session';

type SavedDevice = { origin: string; archiveId: string; envelope: SyncEnvelope };
type DeviceStore = { active?: SavedDevice; rotation?: SavedDevice; automatic?: boolean };
const key = 'quadra-sync-device-v1';
let connection: SyncConnection | null = null;
let pending: PendingClaim | null = null;

function loadDevices(): DeviceStore {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved as DeviceStore : {};
  } catch {
    return {};
  }
}

function persistDevices(value: DeviceStore | null) {
  try {
    if (value) localStorage.setItem(key, JSON.stringify(value));
    else localStorage.removeItem(key);
  } catch {
    // When storage is unavailable, the connection is usable in memory.
  }
}

function protectToken(value: SyncConnection, code: string): SavedDevice {
  const recovery = decodeRecoveryKey(code);
  const bytes = new TextEncoder().encode(JSON.stringify({ origin: value.origin, token: value.token }));
  try {
    const envelope = sealSyncBytes(bytes, recovery, getRandomValues(new Uint8Array(12)), value.archiveId, 'device');
    return { origin: value.origin, archiveId: value.archiveId, envelope };
  } finally {
    recovery.fill(0);
    bytes.fill(0);
  }
}

export async function readConnection() { return connection; }
export async function readPendingClaim() { return pending; }
export async function savePendingClaim(value: PendingClaim | null) { pending = value; }

export async function saveConnection(value: SyncConnection | null, recoveryCode?: string) {
  if (value && recoveryCode) persistDevices({ active: protectToken(value, recoveryCode), automatic: value.automatic });
  else if (value) {
    const saved = loadDevices();
    if (saved.active?.archiveId === value.archiveId && saved.active.origin === value.origin) {
      persistDevices({ ...saved, automatic: value.automatic });
    }
  } else {
    persistDevices(null);
  }
  connection = value;
}

export async function savedConnectionOrigin() {
  const { active, rotation } = loadDevices();
  return active?.origin ?? rotation?.origin ?? null;
}

export async function unlockSavedToken(origin: string, recoveryCode: string) {
  const { active, rotation } = loadDevices();
  const recovery = decodeRecoveryKey(recoveryCode);
  try {
    for (const candidate of [active, rotation]) {
      if (!candidate || candidate.origin !== origin) continue;
      try {
        const bytes = openSyncBytes(candidate.envelope, recovery, candidate.archiveId, 'device');
        try {
          const value = JSON.parse(new TextDecoder().decode(bytes)) as { origin?: string; token?: string };
          if (value.origin === origin && typeof value.token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value.token)) return value.token;
        } finally { bytes.fill(0); }
      } catch {
        // The same device can have one envelope for the old and one for the new recovery code during rotation.
      }
    }
    return null;
  } finally { recovery.fill(0); }
}

export async function stageRotationCredential(value: SyncConnection, recoveryCode: string) {
  persistDevices({ ...loadDevices(), rotation: protectToken(value, recoveryCode) });
}
export async function savedAutomaticSync(origin: string, archiveId: string) {
  const saved = loadDevices();
  return saved.active?.origin === origin && saved.active.archiveId === archiveId && saved.automatic === true;
}
