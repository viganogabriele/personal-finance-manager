import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';

import { SyncError } from '../../frontend/src/domain/ledger/sync-contract.ts';
import type { Command } from '../../frontend/src/domain/ledger/sync-contract.ts';
import type { SyncStore } from './sync-store.ts';

async function readObject(request: IncomingMessage, limit: number) {
  let total = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += bytes.length;
    if (total > limit) throw new SyncError(400, 'request_too_large');
    chunks.push(bytes);
  }
  let input: unknown;
  try {
    input = JSON.parse(Buffer.concat(chunks).toString());
  } catch {
    throw new SyncError(400, 'invalid_operation');
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new SyncError(400, 'invalid_operation');
  return input;
}

function reply(response: ServerResponse, status: number, value: unknown) {
  // A request refused before its body was read must not keep the connection open for the rest of that body.
  if (!response.req.complete) response.shouldKeepAlive = false;
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(value));
}

/** P8-01: the member credential of a shared space authorizes these routes; the store checks the role. */
async function serveSpace(store: SyncStore, token: string, request: IncomingMessage, response: ServerResponse) {
  const spaces = store.spaces;
  // A stranger cannot make the server read a large body.
  if (request.method === 'POST' && !(await spaces.isActiveMember(token))) throw new SyncError(401, 'invalid_device');
  if (request.method === 'GET' && request.url === '/sealed/space') {
    reply(response, 200, await spaces.pull(token));
  } else if (request.method === 'POST' && request.url === '/sealed/space') {
    reply(response, 200, await spaces.push(token, await readObject(request, 16 * 1024 * 1024 + 1024)));
  } else if (request.method === 'POST' && request.url === '/sealed/space/invite') {
    reply(response, 200, await spaces.invite(token, await readObject(request, 8192)));
  } else if (request.method === 'POST' && request.url === '/sealed/space/ack') {
    reply(response, 200, await spaces.acknowledge(token, await readObject(request, 1024)));
  } else if (request.method === 'POST' && request.url === '/sealed/space/transfer') {
    reply(response, 200, await spaces.transfer(token, await readObject(request, 256 * 1024)));
  } else if (request.method === 'POST' && request.url === '/sealed/space/role') {
    reply(response, 200, await spaces.setRole(token, await readObject(request, 1024)));
  } else if (request.method === 'POST' && request.url === '/sealed/space/rotate') {
    reply(response, 200, await spaces.rotate(token, await readObject(request, 16 * 1024 * 1024 + 256 * 1024)));
  } else if (request.method === 'POST' && request.url === '/sealed/space/grant') {
    reply(response, 200, await spaces.grant(token, await readObject(request, 8192)));
  } else {
    reply(response, 404, { code: 'not_found' });
  }
}

export function createSyncServer(
  store: SyncStore,
  { allowPlaintext = true, publicRateLimit = 60, rateWindowMs = 60_000 } = {},
) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  const checkPublicRate = (request: IncomingMessage) => {
    if (publicRateLimit <= 0) return;
    const now = Date.now();
    if (hits.size > 1000) {
      for (const [key, entry] of hits) if (entry.resetAt <= now) hits.delete(key);
      if (hits.size > 10_000) hits.clear();
    }
    const key = request.socket.remoteAddress ?? 'unknown';
    const current = hits.get(key);
    if (!current || current.resetAt <= now) {
      hits.set(key, { count: 1, resetAt: now + rateWindowMs });
      return;
    }
    current.count += 1;
    if (current.count > publicRateLimit) throw new SyncError(429, 'rate_limited');
  };

  return createServer(async (request, response) => {
    try {
      if (request.method === 'POST' && request.url === '/sealed/devices/claim') {
        checkPublicRate(request);
        const input = await readObject(request, 1024) as { code?: unknown; token?: unknown };
        reply(response, 200, await store.claimDevicePairing(input.code, input.token));
        return;
      }
      if (request.method === 'POST' && request.url === '/sealed/spaces/claim') {
        checkPublicRate(request);
        reply(response, 200, await store.spaces.claim(await readObject(request, 1024)));
        return;
      }
      if (request.method === 'POST' && request.url === '/sealed/spaces/peek') {
        checkPublicRate(request);
        reply(response, 200, await store.spaces.peek(await readObject(request, 1024)));
        return;
      }
      const token = /^Bearer ([a-z0-9_-]{43})$/i.exec(request.headers.authorization ?? '')?.[1];
      if (!token) throw new SyncError(401, 'invalid_device');
      if (request.url === '/sealed/space' || request.url?.startsWith('/sealed/space/')) {
        await serveSpace(store, token, request, response);
        return;
      }
      if (request.method === 'POST' && request.url === '/sealed/family/claim') {
        checkPublicRate(request);
        if (!(await store.isActiveFamilyInvite(token))) throw new SyncError(401, 'invalid_family_invite');
        const input = await readObject(request, 32 * 1024 * 1024 + 4096) as {
          token?: unknown; id?: unknown; envelope: unknown; recovery: unknown;
        };
        reply(response, 200, await store.claimFamily(token, input.token, input.id, input));
        return;
      }
      // Without a valid token the body is never read: a stranger cannot make the server buffer and parse 16 MB.
      if (request.method === 'POST' && !(await store.isActiveDevice(token))) throw new SyncError(401, 'invalid_device');
      if (allowPlaintext && request.method === 'GET' && request.url === '/snapshot') {
        reply(response, 200, await store.pull(token));
      } else if (allowPlaintext && request.method === 'POST' && request.url === '/operations') {
        const { id, command } = await readObject(request, 64 * 1024) as { id: string; command: Command };
        if (typeof command?.kind !== 'string') throw new SyncError(400, 'invalid_operation');
        reply(response, 200, await store.push(token, id, command));
      } else if (request.method === 'GET' && request.url === '/sealed') {
        reply(response, 200, await store.pullSealed(token));
      } else if (request.method === 'POST' && request.url === '/sealed') {
        const input = await readObject(request, 16 * 1024 * 1024 + 1024) as { id: string; expected: number; envelope: unknown };
        reply(response, 200, await store.pushSealed(token, input.id, input.expected, input.envelope));
      } else if (request.method === 'POST' && request.url === '/sealed/rotate') {
        const input = await readObject(request, 16 * 1024 * 1024 + 4096) as {
          id: string; expected: number; envelope: unknown; recovery: unknown;
        };
        reply(response, 200, await store.rotateSealed(token, input.id, input.expected, input.envelope, input.recovery));
      } else if (request.method === 'POST' && request.url === '/sealed/delete') {
        const input = await readObject(request, 1024) as { expected?: unknown };
        if (Object.keys(input).some(key => key !== 'expected')) throw new SyncError(400, 'invalid_operation');
        reply(response, 200, await store.deleteSealedArchive(token, input.expected));
      } else if (request.method === 'GET' && request.url === '/sealed/devices') {
        reply(response, 200, await store.listSealedDevices(token));
      } else if (request.method === 'POST' && request.url === '/sealed/devices/pairing') {
        reply(response, 200, await store.createDevicePairing(token));
      } else if (request.method === 'POST' && request.url === '/sealed/devices/revoke') {
        const input = await readObject(request, 1024) as { id?: unknown };
        reply(response, 200, await store.revokeSealedDevice(token, input.id));
      } else if (request.method === 'GET' && request.url === '/sealed/family') {
        reply(response, 200, await store.listFamily(token));
      } else if (request.method === 'POST' && request.url === '/sealed/family/invite') {
        const { label } = await readObject(request, 1024) as { label?: unknown };
        reply(response, 200, await store.inviteFamily(token, label));
      } else if (request.method === 'POST' && request.url === '/sealed/spaces/create') {
        reply(response, 200, await store.spaces.create(token, await readObject(request, 16 * 1024 * 1024 + 256 * 1024)));
      } else if (request.method === 'GET' && request.url === '/sealed/spaces/owned') {
        reply(response, 200, await store.spaces.owned(token));
      } else if (request.method === 'POST' && request.url === '/sealed/spaces/owner-link') {
        reply(response, 200, await store.spaces.linkOwnerDevice(token, await readObject(request, 1024)));
      } else if (request.method === 'POST' && request.url === '/sealed/spaces/vault') {
        reply(response, 200, await store.spaces.saveOwnerVault(token, await readObject(request, 256 * 1024)));
      } else if (request.method === 'POST' && request.url === '/sealed/spaces/anchor') {
        reply(response, 200, await store.spaces.anchor(token, await readObject(request, 256 * 1024)));
      } else if (request.method === 'POST' && request.url === '/sealed/family/revoke') {
        const { id } = await readObject(request, 1024) as { id?: unknown };
        reply(response, 200, await store.revokeFamily(token, id));
      } else {
        reply(response, 404, { code: 'not_found' });
      }
    } catch (error) {
      if (error instanceof SyncError) reply(response, error.status, { code: error.code });
      else reply(response, 500, { code: 'sync_unavailable' });
    }
  });
}
