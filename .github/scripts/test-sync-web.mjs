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
const proxyUrl = process.env.QUADRA_TEST_SYNC_ORIGIN ? new URL(process.env.QUADRA_TEST_SYNC_ORIGIN) : null;
if (proxyUrl && (proxyUrl.protocol !== 'https:' || !['localhost', '127.0.0.1', '[::1]'].includes(proxyUrl.hostname)
    || proxyUrl.origin !== proxyUrl.href.slice(0, -1))) {
  throw new Error('QUADRA_TEST_SYNC_ORIGIN must be an HTTPS loopback origin');
}
const engine = process.argv[2] ?? 'chromium';
const tlsPin = process.env.QUADRA_TEST_SYNC_SPKI;
if (tlsPin && (!proxyUrl || engine !== 'chromium' || !/^[A-Za-z0-9+/]{43}=$/.test(tlsPin))) {
  throw new Error('QUADRA_TEST_SYNC_SPKI must be a SHA-256 pin for the Chromium HTTPS test');
}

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

const browser = await (engine === 'webkit' ? webkit : chromium).launch({
  executablePath: engine === 'chromium' ? process.env.QUADRA_CHROMIUM_PATH : undefined,
  args: tlsPin ? [`--ignore-certificate-errors-spki-list=${tlsPin}`] : [],
});
try {
  await store.initialize();
  if (!proxyUrl) {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
  }
  const origin = proxyUrl?.origin ?? `http://127.0.0.1:${server.address().port}`;
  const errors = [];
  const syncResponses = [];
  const open = async () => {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    page.setDefaultTimeout(20000);
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => {
      const path = new URL(response.url()).pathname;
      if (path === '/sealed') syncResponses.push(`${response.request().method()} ${response.status()}`);
    });
    await page.goto(origin + '/sync');
    return page;
  };
  const button = (p, label) => p.getByRole('button', { name: label, exact: true }).filter({ visible: true });
  const field = (p, label) => p.getByLabel(label, { exact: true }).filter({ visible: true });
  const text = (p, label) => p.getByText(label, { exact: true }).filter({ visible: true });
  const link = (p, label) => p.getByRole('link', { name: label, exact: true }).filter({ visible: true });
  const tab = (p, label) => p.getByRole('tab', { name: label, exact: true }).filter({ visible: true });
  const pending = p => text(p, 'Modifiche locali in attesa di sincronizzazione.').waitFor();

  const a = await open();
  await text(a, 'Usa questa opzione se hai già una copia sul server.').waitFor();
  await text(a, 'Primo dispositivo').waitFor();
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
  await tab(b, 'Abbinamento').click();
  await field(b, 'Indirizzo del server').fill(origin);
  await field(b, 'Codice di abbinamento').fill(pairing);
  await field(b, 'Chiave di recupero').fill(recovery);
  await button(b, 'Collega archivio').click();
  await text(b, 'Dispositivo collegato.').waitFor();
  await b.reload();
  await field(b, 'Chiave di recupero').fill(recovery);
  await button(b, 'Collega archivio').click();
  await text(b, 'Dispositivo collegato.').waitFor();

  const browserCredential = await a.evaluate(() => localStorage.getItem('quadra-sync-device-v1'));
  assert.ok(browserCredential);
  assert.equal(browserCredential.includes(token) || browserCredential.includes(recovery), false);

  await a.goto(origin + '/import');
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
  await button(a, 'Sincronizzazione automatica').click();
  await text(a, 'Revisione verificata 1').waitFor();

  await button(b, 'Sincronizzazione automatica').click();
  await text(b, 'Revisione verificata 1').waitFor();
  await Promise.all([a, b].map(target => button(target, 'Sincronizzazione automatica').click()));
  // The fixture debits 100 EUR and credits 108.50 USD, then spends 24.99 USD.
  await Promise.all([a, b].map(async target => {
    await link(target, 'Conti e storico').click();
    await text(target, '−100,00 EUR').waitFor();
    await text(target, '+83,51 USD').waitFor();
  }));

  const resume = async target => {
    await target.goto(origin + '/sync');
    await field(target, 'Chiave di recupero').fill(recovery);
    await button(target, 'Collega archivio').click();
    await text(target, 'Dispositivo collegato.').waitFor();
  };
  await a.goto(origin + '/movement');
  await button(a, 'Salva come bozza').waitFor();
  const selectedAccount = a.getByRole('button', { name: /^Conto: / }).filter({ visible: true }).first();
  if (await selectedAccount.getAttribute('aria-label') !== 'Conto: Conto Corrente') {
    await selectedAccount.click();
    await button(a, 'Conto Corrente').click();
  }
  // Phones enter the amount on the on-screen keypad.
  for (const key of '8,40') await button(a, key === ',' ? 'Virgola' : key).click();
  await field(a, 'Nota').fill('Bozza offline sintetica');
  await button(a, 'Salva come bozza').click();
  // The same note is still visible in the movement form during navigation.
  // Wait for the saved draft, then reopen the list without a preselected draft.
  await a.waitForURL(url => url.pathname === '/drafts');
  await button(a, 'Conferma').waitFor();
  await a.goto(origin + '/drafts');
  await text(a, 'Bozza offline sintetica').waitFor();
  await button(a, 'Conferma').waitFor();
  await Promise.all([resume(a), resume(b)]);
  await pending(a);
  await button(a, 'Sincronizza ora').click();
  await text(a, 'Revisione verificata 2').waitFor().catch(async error => {
    const alert = await a.getByRole('alert').allTextContents();
    const status = await a.getByText(/^Revisione verificata |^Archivio sincronizzato\.$/).allTextContents();
    throw new Error(`The offline draft did not sync. HTTP ${syncResponses.join(', ')}. UI ${[...status, ...alert].join(' ')}.`, { cause: error });
  });
  await button(b, 'Sincronizza ora').click();
  await text(b, 'Revisione verificata 2').waitFor();
  await Promise.all([a, b].map(async target => {
    await target.waitForFunction(() => !!navigator.serviceWorker?.controller);
    await target.context().setOffline(true);
    await target.goto(origin + '/drafts');
    await text(target, 'Bozza offline sintetica').waitFor();
    await button(target, 'Conferma').click();
    await text(target, 'Spesa registrata.').waitFor();
  }));
  // Each replica creates a different draft while disconnected, in addition to
  // confirming the same existing draft. Neither edit can be supplied by the other.
  for (const [target, note] of [[a, 'Draft indipendente A'], [b, 'Draft indipendente B']]) {
    await target.goto(origin + '/movement');
    await button(target, 'Salva come bozza').waitFor();
    for (const key of '1,20') await button(target, key === ',' ? 'Virgola' : key).click();
    await field(target, 'Nota').fill(note);
    await button(target, 'Salva come bozza').click();
    await target.waitForURL(url => url.pathname === '/drafts');
    await target.goto(origin + '/drafts');
    await text(target, note).waitFor();
  }
  await Promise.all([a, b].map(target => target.context().setOffline(false)));
  await Promise.all([resume(a), resume(b)]);
  await Promise.all([pending(a), pending(b)]);
  await button(a, 'Sincronizza ora').click();
  await text(a, 'Revisione verificata 3').waitFor();
  await button(b, 'Sincronizza ora').click();
  await text(b, 'Revisione verificata 4').waitFor();
  await button(a, 'Sincronizza ora').click();
  await text(a, 'Revisione verificata 4').waitFor();
  for (const target of [a, b]) {
    await target.goto(origin + '/drafts');
    await text(target, 'Draft indipendente A').waitFor();
    await text(target, 'Draft indipendente B').waitFor();
    await resume(target);
  }
  await link(b, 'Conti e storico').click();
  const matchingExpense = b.getByRole('button', { name: /Bozza offline sintetica/ }).filter({ visible: true });
  await matchingExpense.waitFor();
  assert.equal(await matchingExpense.count(), 1);

  await button(a, 'Mostra dispositivi').click();
  const revocable = a.getByRole('button', { name: 'Revoca dispositivo', exact: true }).filter({ visible: true });
  await revocable.last().click();
  await button(a, 'Conferma revoca').click();
  await text(a, 'Revocato').waitFor();
  await b.goBack();
  await button(b, 'Sincronizza ora').click();
  await text(b, 'Credenziale o codice non valido, scaduto o revocato.').waitFor();

  await button(a, 'Genera codice di abbinamento').click();
  const thirdInvite = await a.getByText(/^[A-Za-z0-9_-]{43}$/).textContent();
  const c = await open();
  await tab(c, 'Abbinamento').click();
  await field(c, 'Indirizzo del server').fill(origin);
  await field(c, 'Codice di abbinamento').fill(thirdInvite);
  await field(c, 'Chiave di recupero').fill(recovery);
  await button(c, 'Collega archivio').click();
  await text(c, 'Dispositivo collegato.').waitFor();

  // Device c represents a phone that is later lost; a runs the guided rotation and recovers onto a new device.
  await link(a, 'Rotazione chiave e recupero').click();
  await text(a, 'Controllo prima della rotazione').waitFor();
  await text(a, 'Questo dispositivo è amministratore').waitFor();
  await text(a, 'Revisione verificata 4').waitFor();
  await text(a, '1 altro dispositivo sarà revocato').waitFor();
  await button(a, 'Prepara rotazione della chiave').click();
  const nextRecovery = await a.getByText(/^quadra1-/).textContent();
  assert.notEqual(nextRecovery, recovery);
  await button(a, 'Conferma rotazione e revoca').click();
  await text(a, 'Chiave aggiornata. Abbina di nuovo gli altri dispositivi.').waitFor();
  await text(a, 'Controllo dopo la rotazione').waitFor();
  await text(a, 'Nuova chiave verificata sul server').waitFor();
  await text(a, 'Revisione verificata 5').waitFor();
  await text(a, 'Nessun altro dispositivo attivo').waitFor();

  // The lost device (c) can no longer sync with the old token and key.
  await button(c, 'Sincronizza ora').click();
  await text(c, 'Credenziale o codice non valido, scaduto o revocato.').waitFor();

  // Recover the archive onto a brand-new replacement device using a fresh pairing code and the new recovery key.
  await button(a, 'Genera codice di abbinamento').click();
  const recoveryInvite = await a.getByText(/^[A-Za-z0-9_-]{43}$/).filter({ visible: true }).textContent();
  assert.notEqual(recoveryInvite, thirdInvite);
  const recovered = await open();
  await tab(recovered, 'Abbinamento').click();
  await field(recovered, 'Indirizzo del server').fill(origin);
  await field(recovered, 'Codice di abbinamento').fill(recoveryInvite);
  await field(recovered, 'Chiave di recupero').fill(nextRecovery);
  await button(recovered, 'Collega archivio').click();
  await text(recovered, 'Dispositivo collegato.').waitFor();
  await text(recovered, 'Revisione verificata 5').waitFor();
  await link(recovered, 'Conti e storico').click();
  await text(recovered, '+83,51 USD').waitFor();
  await recovered.getByRole('button', { name: /Bozza offline sintetica/ }).filter({ visible: true }).waitFor();
  await recovered.close();

  // The admin device returns to sync, reloads, rejects the old key, and unlocks with the new key.
  await button(a, 'Torna alla sincronizzazione').click();
  await a.waitForURL(url => url.pathname === '/sync');
  await a.reload();
  await field(a, 'Indirizzo del server').fill(origin);
  await field(a, 'Token del dispositivo').fill(token);
  await field(a, 'Chiave di recupero').fill(recovery);
  await button(a, 'Collega archivio').click();
  await text(a, 'Operazione non riuscita. Controlla indirizzo, connessione e credenziali e riprova.').waitFor();
  await field(a, 'Chiave di recupero').fill(nextRecovery);
  await button(a, 'Collega archivio').click();
  await text(a, 'Dispositivo collegato.').waitFor();
  await link(a, 'Conti e storico').click();
  await text(a, '+83,51 USD').waitFor();

  const d = await open();
  const { token: secondToken } = await store.issueDevice(provisioning.id);
  const reconnect = async (target, deviceToken) => {
    await field(target, 'Indirizzo del server').fill(origin);
    await field(target, 'Token del dispositivo').fill(deviceToken);
    await field(target, 'Chiave di recupero').fill(nextRecovery);
    await button(target, 'Collega archivio').click();
    await text(target, 'Dispositivo collegato.').waitFor();
  };
  await reconnect(d, secondToken);
  await link(d, 'Conti e storico').click();
  const edit = async (target, amount) => {
    const movement = target.getByRole('button', { name: /Ordine online/ }).filter({ visible: true });
    await movement.click();
    // Phones edit the amount on the on-screen keypad: clear it, then type the new value.
    await button(target, 'Salva modifiche').waitFor();
    for (let index = 0; index < 8; index++) await button(target, 'Cancella').click();
    for (const key of amount) await button(target, key === ',' ? 'Virgola' : key).click();
    await button(target, 'Salva modifiche').click();
    // Wait for the committed amount before the full reload drops the in-memory connection.
    await movement.filter({ hasText: amount }).waitFor();
    await target.goto(origin + '/sync');
  };
  await edit(a, '91,25');
  await edit(d, '92,50');
  await Promise.all([reconnect(a, token), reconnect(d, secondToken)]);
  await button(a, 'Sincronizza ora').click();
  await text(a, 'Revisione verificata 6').waitFor();
  await button(d, 'Sincronizza ora').click();
  await button(d, 'Confronta con la copia del server').click();
  await text(d, 'Copia del server: 7 conti, 13 movimenti').waitFor();
  await button(d, 'Adotta la copia del server').click();
  await text(d, 'Copia del server adottata. La copia precedente è disponibile da Conti e storico.').waitFor();
  await link(d, 'Conti e storico').click();
  await d.getByRole('button', { name: /Ordine online.*91,25|91,25.*Ordine online/ }).waitFor();
  await button(d, 'Rivedi l’archivio precedente').waitFor();

  const persisted = await pool.query('SELECT state::text FROM quadra_sync_archives WHERE id = $1', [provisioning.id]);
  assert.equal(persisted.rows[0].state.includes('Revolut'), false);

  await link(a, 'Sincronizzazione in famiglia').click();
  await field(a, 'Nome per riconoscere l’invito').fill('Familiare demo');
  await button(a, 'Crea invito familiare').click();
  const familyCode = await a.getByText(/^[A-Za-z0-9_-]{43}$/).textContent();
  const family = await open();
  await link(family, 'Sincronizzazione in famiglia').click();
  await field(family, 'Indirizzo del server').fill(origin);
  await field(family, 'Codice dell’invito familiare').fill(familyCode);
  await button(family, 'Genera la mia chiave').click();
  const familyRecovery = await family.getByText(/^quadra1-/).textContent();
  assert.notEqual(familyRecovery, nextRecovery);
  await button(family, 'Collega archivio familiare').click();
  await family.getByRole('alertdialog').getByRole('button', { name: 'Collega archivio familiare', exact: true }).click();
  await button(family, 'Sincronizza ora').waitFor();
  await text(family, 'Revisione verificata 0').waitFor();
  await button(a, 'Aggiorna elenco').click();
  await text(a, 'Accesso attivo').waitFor();
  await button(a, 'Revoca accesso').click();
  await a.getByRole('alertdialog').getByRole('button', { name: 'Revoca accesso', exact: true }).click();
  await text(a, 'Revocato').waitFor();
  await button(family, 'Sincronizza ora').click();
  await text(family, 'Credenziale o codice non valido, scaduto o revocato.').waitFor();
  await button(a, 'Torna alla sincronizzazione').click();
  await text(a, 'Revisione verificata 6').waitFor();
  await a.goto(origin + '/family-sync');
  await text(a, 'Sblocca la sincronizzazione').waitFor();
  await button(a, 'Torna alla sincronizzazione').click();
  await reconnect(a, token);

  // P8-01/P8-02: a shared space between two people on the same server. The owner creates it from a connected device,
  // shares Conto Corrente and invites a second person who has no account on the server.
  await link(a, 'Spazi condivisi').click();
  await field(a, 'Nome dello spazio').fill('Casa sintetica');
  await field(a, 'Il tuo nome nello spazio').fill('Proprietario sintetico');
  await button(a, 'Crea spazio').click();
  await text(a, 'Spazio creato. Ora sposta un conto e invita chi vuoi.').waitFor();
  // The backend tests may have left other spaces in the same database: every check below names this one.
  const e2eSpace = (await pool.query('SELECT id FROM quadra_spaces ORDER BY created_at DESC LIMIT 1')).rows[0].id;
  // Optional pictures of states the demo cannot show (a linked space): QUADRA_SPACE_SHOTS=<folder>.
  const shot = async (target, name) => {
    if (!process.env.QUADRA_SPACE_SHOTS) return;
    await target.evaluate(() => { for (const element of document.querySelectorAll('*')) if (element.scrollTop) element.scrollTop = 0; });
    await target.screenshot({ path: `${process.env.QUADRA_SPACE_SHOTS}/${name}.png` });
  };
  await button(a, 'Conto Corrente').click();
  await a.getByRole('alertdialog').getByRole('button', { name: 'Sposta nello spazio', exact: true }).click();
  await text(a, 'Condiviso con lo spazio').waitFor();
  await field(a, 'Nome della persona').fill('Seconda persona');
  await button(a, 'Crea invito').click();
  const spaceCode = await a.getByText(/^[A-Za-z0-9_-]{43}$/).filter({ visible: true }).textContent();

  const syncSpaceOn = async target => {
    await target.goto(origin + '/spaces');
    await button(target, 'Sincronizza spazio').click();
    await text(target, 'Spazio sincronizzato.').waitFor();
  };
  const partner = await open();
  let partnerToken;
  partner.on('request', request => {
    const credential = /^Bearer (.+)$/.exec(request.headers().authorization ?? '')?.[1];
    if (new URL(request.url()).pathname === '/sealed/space' && credential) partnerToken = credential;
  });
  await link(partner, 'Spazi condivisi').click();
  await field(partner, 'Indirizzo del server').fill(origin);
  await field(partner, 'Codice dell’invito').fill(spaceCode);
  await button(partner, 'Entra nello spazio').click();
  await text(partner, 'Invito accettato. Lo spazio si apre appena il proprietario conferma il tuo ingresso.').waitFor({ timeout: 60000 }).catch(async error => {
    throw new Error(`The partner did not join: ${(await partner.getByRole('alert').allTextContents()).join(' ')}`, { cause: error });
  });
  await shot(partner, 'mobile_spaces-awaiting');
  // The partner's own key pair is registered; the owner's app checks it and gives the space key at its next sync.
  await syncSpaceOn(a);
  await button(partner, 'Controlla di nuovo').click();
  await button(partner, 'Conto Corrente').waitFor();
  await text(partner, 'Il tuo ruolo: Può modificare').waitFor();
  // A transfer from Conto Corrente to the private Risparmi reaches the partner without its note or the other account.
  await partner.goto(origin + '/archive');
  await partner.getByRole('button', { name: /Supermercato con nota semplice/ }).filter({ visible: true }).waitFor();
  const partnerPage = await partner.content();
  for (const secret of ['Accantonamento mensile', 'Risparmi', 'Revolut EUR', 'Carta Credito', 'Ordine online']) {
    assert.equal(partnerPage.includes(secret), false, secret);
  }

  // Both write to the shared account.
  const addShared = async (target, amount, note) => {
    await target.goto(origin + '/movement');
    await target.getByRole('button', { name: /^Salva (spesa|entrata|trasferimento)$/ }).first().waitFor();
    const chosen = target.getByRole('button', { name: /^Conto: / }).filter({ visible: true }).first();
    if (await chosen.getAttribute('aria-label') !== 'Conto: Conto Corrente') {
      await chosen.click();
      await button(target, 'Conto Corrente').click();
    }
    for (const key of amount) await button(target, key === ',' ? 'Virgola' : key).click();
    await field(target, 'Nota').fill(note);
    await target.getByRole('button', { name: 'Salva spesa', exact: true }).filter({ visible: true }).click();
    await target.waitForURL(url => url.pathname !== '/movement');
  };
  await addShared(partner, '3,30', 'Spesa della seconda persona');
  await addShared(a, '4,40', 'Spesa del proprietario');
  await syncSpaceOn(partner);
  await syncSpaceOn(a);
  await syncSpaceOn(partner);
  for (const [target, note] of [[a, 'Spesa della seconda persona'], [partner, 'Spesa del proprietario']]) {
    await target.goto(origin + '/archive');
    await target.getByRole('button', { name: new RegExp(note) }).filter({ visible: true }).waitFor();
  }
  await syncSpaceOn(a);
  await text(a, 'Seconda persona').first().waitFor();

  // Both change the same expense before syncing: the space sync stops on a conflict and the owner keeps its version.
  const editShared = async (target, note, amount) => {
    await target.goto(origin + '/archive');
    await target.getByRole('button', { name: new RegExp(note) }).filter({ visible: true }).first().click();
    await button(target, 'Salva modifiche').waitFor();
    for (let index = 0; index < 8; index++) await button(target, 'Cancella').click();
    for (const key of amount) await button(target, key === ',' ? 'Virgola' : key).click();
    await button(target, 'Salva modifiche').click();
    await target.waitForURL(url => url.pathname !== '/movement');
  };
  await editShared(partner, 'Spesa del proprietario', '5,50');
  await editShared(a, 'Spesa del proprietario', '6,60');
  await syncSpaceOn(partner);
  await a.goto(origin + '/spaces');
  await text(a, 'Modifiche in conflitto').waitFor();
  await shot(a, 'mobile_spaces-conflict');
  await button(a, 'Tieni la mia versione').click();
  await text(a, 'Conflitto risolto: gli altri riceveranno la tua versione.').waitFor();
  await syncSpaceOn(partner);
  await partner.goto(origin + '/archive');
  await partner.getByRole('button', { name: /Spesa del proprietario/ }).filter({ visible: true }).filter({ hasText: '6,60' }).first().waitFor();

  // The owner's device adopts the personal server copy (written by another of its devices, without the space): the
  // space adopts its own server copy instead of sending the missing rows as deletions.
  const spaceRevision = async () => (await pool.query('SELECT revision FROM quadra_spaces WHERE id = $1', [e2eSpace])).rows[0].revision;
  await d.goto(origin + '/sync');
  await reconnect(d, secondToken);
  await link(d, 'Conti e storico').click();
  await edit(d, '93,75');
  await reconnect(d, secondToken);
  await button(d, 'Sincronizza ora').click();
  await text(d, 'Revisione verificata 7').waitFor();
  await a.goto(origin + '/sync');
  await reconnect(a, token);
  await link(a, 'Conti e storico').click();
  await edit(a, '94,00');
  await reconnect(a, token);
  const beforeAdopt = await spaceRevision();
  await button(a, 'Sincronizza ora').click();
  await button(a, 'Confronta con la copia del server').click();
  await button(a, 'Adotta la copia del server').click();
  await text(a, 'Copia del server adottata. La copia precedente è disponibile da Conti e storico.').waitFor();
  await a.goto(origin + '/spaces');
  await text(a, 'Seconda persona').first().waitFor();
  await a.goto(origin + '/archive');
  await a.getByRole('button', { name: /Spesa della seconda persona/ }).filter({ visible: true }).waitFor();
  await a.getByRole('button', { name: /Spesa del proprietario/ }).filter({ visible: true }).waitFor();
  // Adopting the personal copy sent nothing to the space: the missing rows were not taken as deletions.
  assert.equal(await spaceRevision(), beforeAdopt);
  await syncSpaceOn(partner);
  await partner.goto(origin + '/archive');
  await partner.getByRole('button', { name: /Spesa della seconda persona/ }).filter({ visible: true }).waitFor();
  await partner.getByRole('button', { name: /Spesa del proprietario/ }).filter({ visible: true }).waitFor();
  await syncSpaceOn(a);

  // The owner makes the partner a viewer: the server refuses a write even from a client that ignores the role.
  await Promise.all([
    a.waitForResponse(response => new URL(response.url()).pathname === '/sealed/space/role' && response.status() === 200),
    a.getByRole('tab', { name: 'Può vedere', exact: true }).filter({ visible: true }).first().click(),
  ]);
  await syncSpaceOn(partner);
  await text(partner, 'Il tuo ruolo: Può vedere').waitFor();
  assert.ok(partnerToken);
  const space = await (await fetch(origin + '/sealed/space', { headers: { authorization: `Bearer ${partnerToken}` } })).json();
  const refusedWrite = await fetch(origin + '/sealed/space', { method: 'POST', headers: { authorization: `Bearer ${partnerToken}`, 'content-type': 'application/json' },
    body: JSON.stringify({ id: 'tentativo-in-sola-lettura', expected: space.revision, envelope: space.envelope }) });
  assert.equal(refusedWrite.status, 403);
  assert.equal((await refusedWrite.json()).code, 'space_read_only');

  // Back to editor, one pending invitation, then the owner hands the space over to the partner.
  await syncSpaceOn(a);
  await Promise.all([
    a.waitForResponse(response => new URL(response.url()).pathname === '/sealed/space/role' && response.status() === 200),
    a.getByRole('tab', { name: 'Può modificare', exact: true }).filter({ visible: true }).first().click(),
  ]);
  await field(a, 'Nome della persona').fill('Terza persona');
  await button(a, 'Crea invito').click();
  await a.getByText(/^[A-Za-z0-9_-]{43}$/).filter({ visible: true }).waitFor();
  await shot(a, 'mobile_spaces-owner');
  await button(a, 'Rendi proprietario').first().click();
  await a.getByRole('alertdialog').getByRole('button', { name: 'Trasferisci la proprietà', exact: true }).click();
  await text(a, 'Il tuo ruolo: Può modificare').waitFor();
  await syncSpaceOn(partner);
  await text(partner, 'Il tuo ruolo: Proprietario').waitFor();
  // The new owner revokes the previous one. The new key also reaches the pending invitation: that needs the member keys
  // the previous owner handed over, sealed for the partner.
  await button(partner, 'Revoca').first().click();
  await partner.getByRole('alertdialog').getByRole('button', { name: 'Revoca accesso', exact: true }).click();
  await text(partner, 'Accesso revocato').waitFor();
  await a.goto(origin + '/spaces');
  await text(a, 'Il proprietario ha revocato il tuo accesso. Restano i dati ricevuti fino alla revoca.').waitFor();
  const rotated = await pool.query('SELECT key_version, envelope::text, owner_archive FROM quadra_spaces WHERE id = $1', [e2eSpace]);
  const stale = await pool.query(`SELECT 1 FROM quadra_space_member_keys AS key JOIN quadra_space_members AS member ON member.id = key.member_id
    WHERE member.space_id = $1 AND member.status = 'revoked' AND key.version = $2`, [e2eSpace, rotated.rows[0].key_version]);
  assert.equal(stale.rowCount, 0);
  // One rotation when the partner took over, one when it revoked the previous owner.
  assert.equal(rotated.rows[0].key_version, 3);
  assert.equal(rotated.rows[0].owner_archive, null);
  assert.equal(rotated.rows[0].envelope.includes('Casa sintetica'), false);
  await partner.close();
  await a.goto(origin + '/sync');
  await reconnect(a, token);

  await button(a, 'Mostra dispositivi').click();
  await button(a, 'Prepara eliminazione della copia sul server').click();
  await text(a, 'Elimina copia sincronizzata').waitFor();
  await button(a, 'Conferma eliminazione dal server').click();
  await text(a, 'Copia sincronizzata eliminata. Puoi continuare con il registro locale.').waitFor();
  await link(a, 'Conti e storico').click();
  await text(a, '+83,51 USD').waitFor();
  // d is still on the sync page, connected since the adoption step above.
  await button(d, 'Sincronizza ora').click();
  await text(d, 'Credenziale o codice non valido, scaduto o revocato.').waitFor();
  const removed = await pool.query('SELECT 1 FROM quadra_sync_archives WHERE id = $1', [provisioning.id]);
  assert.equal(removed.rowCount, 0);

  assert.deepEqual(errors, []);
  console.log(`${engine}: abbinamento con riapertura, doppia conferma offline, import, rotazione guidata con recupero di dispositivo perso, conflitto, invito familiare, spazio condiviso tra due persone con conflitto risolto, adozione della copia senza perdite, ruoli, passaggio di proprietà e revoca, revoca ed eliminazione verificati.`);
} finally {
  await browser.close();
  if (server.listening) await new Promise(resolve => server.close(resolve));
  await pool.end();
}
