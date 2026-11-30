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
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(value));
}

export function createSyncServer(store: SyncStore) {
  return createServer(async (request, response) => {
    try {
      const token = /^Bearer ([a-z0-9_-]{43})$/i.exec(request.headers.authorization ?? '')?.[1];
      if (!token) throw new SyncError(401, 'invalid_device');
      if (request.method === 'GET' && request.url === '/snapshot') {
        reply(response, 200, await store.pull(token));
      } else if (request.method === 'POST' && request.url === '/operations') {
        const { id, command } = await readObject(request, 64 * 1024) as { id: string; command: Command };
        if (typeof command?.kind !== 'string') throw new SyncError(400, 'invalid_operation');
        reply(response, 200, await store.push(token, id, command));
      } else if (request.method === 'GET' && request.url === '/sealed') {
        reply(response, 200, await store.pullSealed(token));
      } else if (request.method === 'POST' && request.url === '/sealed') {
        const input = await readObject(request, 16 * 1024 * 1024 + 1024) as { id: string; expected: number; envelope: unknown };
        reply(response, 200, await store.pushSealed(token, input.id, input.expected, input.envelope));
      } else {
        reply(response, 404, { code: 'not_found' });
      }
    } catch (error) {
      if (error instanceof SyncError) reply(response, error.status, { code: error.code });
      else reply(response, 500, { code: 'sync_unavailable' });
    }
  });
}
