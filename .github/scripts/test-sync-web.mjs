import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createSyncServer } from '../../backend/src/sync-http.ts';
import { SyncStore } from '../../backend/src/sync-store.ts';

const workspace = fileURLToPath(new URL('../..', import.meta.url));
const require = createRequire(new URL('../../backend/package.json', import.meta.url));
const { Pool } = require('pg');
const { chromium, webkit } = require(process.env.QUADRA_PLAYWRIGHT_PATH ?? 'playwright');
const dist = resolve(workspace, 'frontend/dist');
const fixture = resolve(workspace, 'project-docs/personal-finance-manager/fixtures/1money-sample-it.csv');
const type = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.wasm': 'application/wasm' };
const connectionString = process.env.QUADRA_TEST_DATABASE_URL;
if (!connectionString) throw new Error('QUADRA_TEST_DATABASE_URL is required for this synthetic test');

const pool = new Pool({ connectionString });
const store = new SyncStore(pool);
const server = createSyncServer(store, { allowPlaintext: false });
const sync = server.listeners('request')[0];
server.removeListener('request', sync);
server.on('request', async (request, response) => {
  if (request.url === '/sealed' || request.url?.startsWith('/sealed/')) {
    sync(request, response);
    return;
  }
  try {
    const path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    const file = path === '/' ? '/index.html' : extname(path) ? path : path + '.html';
    const target = resolve(dist, '.' + file);
    if (relative(dist, target).startsWith('..')) throw new Error('Invalid asset path');
    const body = await readFile(target);
    response.writeHead(200, { 'Content-Type': type[extname(target)] ?? 'application/octet-stream' });
    response.end(body);
  } catch {
    response.writeHead(404).end();
  }
});

const engine = process.argv[2] ?? 'chromium';
const browser = await (engine === 'webkit' ? webkit : chromium).launch(
  process.env.QUADRA_CHROMIUM_PATH && engine === 'chromium' ? { executablePath: process.env.QUADRA_CHROMIUM_PATH } : {},
);
try {
  await store.initialize();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  const errors = [];
  const open = async () => {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    page.setDefaultTimeout(20000);
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin + '/sync');
    return page;
  };
  const button = (p, label) => p.getByRole('button', { name: label, exact: true }).filter({ visible: true });
  const field = (p, label) => p.getByLabel(label, { exact: true }).filter({ visible: true });
  const text = (p, label) => p.getByText(label, { exact: true }).filter({ visible: true });
  const link = (p, label) => p.getByRole('link', { name: label, exact: true }).filter({ visible: true });

  const a = await open();
  await button(a, 'Prepara questa copia per il sync').click();
  const recovery = await a.getByText(/^quadra1-/).textContent();
  const file = a.waitForEvent('download');
  await button(a, 'Esporta file di configurazione cifrato').click();
  const provisioning = JSON.parse(await readFile(await (await file).path(), 'utf8'));
  const { token } = await store.provisionSealedArchive(provisioning.id, provisioning);
  await field(a, 'Indirizzo del server').fill(origin);
  await field(a, 'Token del dispositivo').fill(token);
  await field(a, 'Chiave di recupero').fill(recovery);
  await button(a, 'Collega archivio').click();
  await text(a, 'Dispositivo collegato.').waitFor();
  await button(a, 'Mostra dispositivi').click();
  await button(a, 'Genera codice di abbinamento').click();
  const pairing = await a.getByText(/^[A-Za-z0-9_-]{43}$/).textContent();

  const b = await open();
  await button(b, 'Abbinamento').click();
  await field(b, 'Indirizzo del server').fill(origin);
  await field(b, 'Codice di abbinamento').fill(pairing);
  await field(b, 'Chiave di recupero').fill(recovery);
  await button(b, 'Collega archivio').click();
  await text(b, 'Dispositivo collegato.').waitFor();

  await link(a, '‹ Oggi').click();
  await link(a, 'Importa storico da 1Money').click();
  const chosen = a.waitForEvent('filechooser');
  await button(a, 'Scegli il CSV di 1Money').click();
  await (await chosen).setFiles(fixture);
  await button(a, 'Conferma importazione').click();
  await text(a, '12 salvati').waitFor();
  await a.goto(origin + '/sync');
  // Full Web reload forgets the key while retaining the previously verified checkpoint.
  await field(a, 'Indirizzo del server').fill(origin);
  await field(a, 'Token del dispositivo').fill(token);
  await field(a, 'Chiave di recupero').fill(recovery);
  await button(a, 'Collega archivio').click();
  await text(a, 'Dispositivo collegato.').waitFor();
  await button(a, 'Sincronizza ora').click();
  await text(a, 'Revisione verificata 1').waitFor();

  await button(b, 'Sincronizza ora').click();
  await text(b, 'Revisione verificata 1').waitFor();
  await link(b, 'Conti e storico').click();
  await text(b, '+83,51 USD').waitFor();

  await button(a, 'Mostra dispositivi').click();
  const revocable = a.getByRole('button', { name: 'Revoca dispositivo', exact: true }).filter({ visible: true });
  await revocable.last().click();
  await button(a, 'Conferma revoca').click();
  await text(a, 'Revocato').waitFor();
  await b.goBack();
  await button(b, 'Sincronizza ora').click();
  await text(b, 'Credenziale o codice non valido, scaduto o revocato.').waitFor();

  const persisted = await pool.query('SELECT state::text FROM quadra_sync_archives WHERE id = $1', [provisioning.id]);
  assert.equal(persisted.rows[0].state.includes('Revolut'), false);
  assert.deepEqual(errors, []);
  console.log(`${engine}: provisioning, abbinamento, import cifrato, saldo remoto e revoca verificati.`);
} finally {
  await browser.close();
  if (server.listening) await new Promise(resolve => server.close(resolve));
  await pool.end();
}
