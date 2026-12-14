import { parseSyncEnvelope } from '../../domain/ledger/sync-envelope.ts';
import type { SyncEnvelope } from '../../domain/ledger/sync-envelope.ts';
import type { SealedSnapshot, SealedWrite } from '../local-ledger/sync-encryption.ts';

export class SyncHttpError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export function endpointOrigin(value: string) {
  const url = new URL(value.trim());
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(loopback && url.protocol === 'http:'))
      || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new Error('Use an HTTPS origin, or HTTP on localhost');
  }
  return url.origin;
}

export type DeviceInfo = { id: string; createdAt: string; revoked: boolean; canManage: boolean };
export type FamilyMember = { id: string; label: string; status: 'invited' | 'active' | 'expired' | 'revoked'; expiresAt: string };
export type FamilyInvitation = { code: string; expiresAt: string };
export type SealedRotation = SealedWrite & { recovery: SyncEnvelope };

export function syncChannel(origin: string, token: string, request: typeof fetch = fetch) {
  const endpoint = endpointOrigin(origin);
  async function send<T>(path: string, body?: unknown, authenticated = true): Promise<T> {
    const headers: Record<string, string> = {};
    if (authenticated) {
      if (!/^[\w-]{43}$/.test(token)) throw new Error('Invalid device token');
      headers.Authorization = `Bearer ${token}`;
    }
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await request(endpoint + path, {
        method: body === undefined ? 'GET' : 'POST',
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'error',
        signal: controller.signal,
      });
      if (response.redirected || (response.url && new URL(response.url).origin !== endpoint)) throw new Error('Unexpected redirect');
      if (!response.ok) {
        const error = await response.json().catch(() => undefined) as { code?: string } | undefined;
        throw new SyncHttpError(response.status, error?.code ?? 'sync_unavailable');
      }
      return await response.json() as T;
    } finally {
      clearTimeout(timeout);
    }
  }

  return {
    async pull(): Promise<SealedSnapshot> {
      const result = await send<SealedSnapshot>('/sealed');
      if (typeof result.id !== 'string' || !Number.isSafeInteger(result.revision) || result.revision < 0) {
        throw new Error('Invalid server revision');
      }
      return { id: result.id, revision: result.revision, envelope: parseSyncEnvelope(result.envelope), recovery: parseSyncEnvelope(result.recovery) };
    },
    push: (write: SealedWrite) => send<{ revision: number }>('/sealed', write),
    rotate: (write: SealedRotation) => send<{ revision: number }>('/sealed/rotate', write),
    deleteCopy: (expected: number) => send<{ deleted: true }>('/sealed/delete', { expected }),
    devices: () => send<{ currentDeviceId: string; devices: DeviceInfo[] }>('/sealed/devices'),
    invitation: () => send<{ code: string; expiresAt: string }>('/sealed/devices/pairing', {}),
    claim: (code: string, clientToken: string) =>
      send<{ id: string; archiveId: string }>('/sealed/devices/claim', { code, token: clientToken }, false),
    revoke: (id: string) => send<{ id: string; revoked: true }>('/sealed/devices/revoke', { id }),
    family: () => send<{ members: FamilyMember[] }>('/sealed/family'),
    inviteFamily: (label: string) => send<FamilyInvitation>('/sealed/family/invite', { label }),
    claimFamily: (clientToken: string, provisioning: { id: string; envelope: SyncEnvelope; recovery: SyncEnvelope }) =>
      send<{ archiveId: string }>('/sealed/family/claim', { ...provisioning, token: clientToken }),
    revokeFamily: (id: string) => send<{ revoked: true }>('/sealed/family/revoke', { id }),
  };
}
