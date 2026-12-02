const assert = require('node:assert/strict');
const { once } = require('node:events');
const { readFile } = require('node:fs/promises');
const { createServer } = require('node:http');
const { extname, join, relative, resolve } = require('node:path');
const { chromium, webkit } = require(process.env.QUADRA_PLAYWRIGHT_PATH ?? 'playwright');

const workspace = resolve(__dirname, '../..');
const dist = join(workspace, 'frontend/dist');
const fixture = join(workspace, 'project-docs/personal-finance-manager/fixtures/1money-sample-it.csv');
const mimeTypes = {
  '.css': 'text/css',
  '.html': 'text/html',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript',
  '.png': 'image/png',
  '.wasm': 'application/wasm',
  '.webmanifest': 'application/manifest+json',
};

const server = createServer(async (request, response) => {
  try {
    const path = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
    const file = path === '/' ? '/index.html' : extname(path) ? path : path + '.html';
    const target = resolve(dist, '.' + file);
    if (relative(dist, target).startsWith('..')) {
      response.writeHead(404).end();
      return;
    }
    const body = await readFile(target);
    response.writeHead(200, { 'Content-Type': mimeTypes[extname(target)] ?? 'application/octet-stream' });
    response.end(body);
  } catch {
    response.writeHead(404).end();
  }
});

async function verifyRelease(browser, url) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', locale: 'it-IT' });
  context.setDefaultTimeout(20000);
  const errors = [];
  context.on('page', page => page.on('pageerror', error => errors.push(`${page.url()}: ${error.message}`)));
  const page = await context.newPage();

  const button = (label, target = page) => target.getByRole('button', { name: label, exact: true });
  const link = (label, target = page) => target.getByRole('link', { name: label, exact: true });
  const field = (label, target = page) => target.getByLabel(label, { exact: true }).filter({ visible: true });
  const text = (label, target = page) => target.getByText(label, { exact: true }).filter({ visible: true });
  const tab = (label, target = page) => target.getByRole('tab', { name: label, exact: true });
  const money = value => new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s'));
  // The quick entry screen uses an on-screen keypad on phones and a text field on desktop.
  const amountField = target => target.getByLabel('Importo', { exact: true }).filter({ visible: true });
  const entryReady = target => target.getByRole('button', { name: /^Salva( modifiche)?$/ }).first().waitFor();
  const typeAmount = async (value, target = page) => {
    await entryReady(target);
    if (await amountField(target).count()) return amountField(target).fill(value);
    for (const key of value) await button(key === ',' ? 'Virgola' : key, target).click();
  };
  const clearAmount = async (target = page) => {
    await entryReady(target);
    if (await amountField(target).count()) return amountField(target).fill('');
    for (let index = 0; index < 8; index++) await button('Cancella', target).click();
  };
  const chooseFixture = async target => {
    const file = target.waitForEvent('filechooser');
    await button('Scegli il CSV di 1Money', target).click();
    await (await file).setFiles(fixture);
  };

  await page.goto(url);
  assert.equal(await page.locator('html').getAttribute('lang'), 'it');
  const iconSizes = await page.evaluate(async () => {
    const manifest = await (await fetch(document.querySelector('link[rel=manifest]').href)).json();
    return Promise.all(manifest.icons.map(async icon => {
      const image = new Image();
      image.src = icon.src;
      await image.decode();
      return [icon.sizes, `${image.naturalWidth}x${image.naturalHeight}`];
    }));
  });
  assert.deepEqual(iconSizes, [['192x192', '192x192'], ['512x512', '512x512']]);
  await link('Prova la demo').focus();
  await page.keyboard.press('Enter');
  await text('+110,00 EUR').waitFor();
  await page.setViewportSize({ width: 320, height: 640 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await button('Simula una spesa di 180 €').focus();
  await page.keyboard.press('Enter');
  await text('−70,00 EUR').waitFor();
  await button('Chiudi scenario demo').click();
  await text('+110,00 EUR').waitFor();
  await button('Indietro').click();
  await text('Benvenuto in Quadra').waitFor();

  await page.waitForFunction(() => !!navigator.serviceWorker?.controller);
  assert.ok(await page.evaluate(async () => (await caches.keys()).some(key => key.startsWith('quadra-web-'))));
  const concurrentTab = await context.newPage();
  await link('Importa da 1Money').click();
  await concurrentTab.goto(url + '/import');
  await chooseFixture(page);
  await chooseFixture(concurrentTab);
  const confirmations = [page, concurrentTab].map(target => button('Conferma importazione', target));
  await Promise.all(confirmations.map(action => action.waitFor()));
  await Promise.all(confirmations.map(action => action.click()));
  const imported = await Promise.all([page, concurrentTab].map(async target => {
    const outcome = text(/^(0|12) salvati$/, target);
    await outcome.waitFor();
    return outcome.textContent();
  }));
  assert.deepEqual(imported.sort(), ['0 salvati', '12 salvati']);
  await Promise.all([page, concurrentTab].map(async target => {
    await target.goto(url + '/archive');
    await text('+83,51 USD', target).waitFor();
    await text('−100,00 EUR', target).waitFor();
  }));
  await concurrentTab.close();
  await page.goto(url + '/movements?period=all');
  await text('12 movimenti').waitFor();
  await button('Filtri').click();
  await button('Revolut USD').click();
  await text('2 movimenti').waitFor();
  await text('Cambio valuta per viaggio').waitFor();
  await text('Pagamento in valuta estera').waitFor();
  await page.goto(url + '/archive');
  await field('Cerca movimenti').fill('Revolut USD');
  await text('Movimenti visibili · 2').waitFor();
  await button('Seleziona movimenti').click();
  await button('Seleziona tutti i visibili').click();
  await button('Cambia tag').click();
  await field('Nuovo tag').fill('collaudo-conti');
  await button('Anteprima modifiche').click();
  await text('Movimenti da aggiornare · 2').waitFor();
  await button('Applica modifiche').click();
  await text('Movimenti aggiornati.').waitFor();
  await field('Cerca movimenti').fill('collaudo-conti');
  await text('Movimenti visibili · 2').waitFor();
  await page.goto(url + '/archive');

  const password = 'quadra-test-sintetico';
  await button('Esporta backup cifrato').click();
  await field('Password del backup').fill(password);
  await field('Ripeti password').fill(password);
  const download = page.waitForEvent('download');
  await button('Cifra e scarica').click();
  const encrypted = await readFile(await (await download).path());
  assert.equal(JSON.parse(encrypted.toString('utf8')).format, 'quadra-encrypted-archive');
  assert.equal(encrypted.includes('Revolut'), false);

  const externalRequests = [];
  context.on('request', request => {
    const origin = new URL(request.url()).origin;
    if (origin !== url) externalRequests.push(origin);
  });
  await context.setOffline(true);
  await page.reload();
  await text('+83,51 USD').waitFor();

  const freshTab = await context.newPage();
  await freshTab.goto(url + '/import');
  await chooseFixture(freshTab);
  await button('Conferma importazione', freshTab).click();
  await text('0 salvati', freshTab).waitFor();
  await freshTab.goto(url + '/forecast?entry=offline');
  await button('Previsione a 30 giorni', freshTab).click();
  await text('Saldo minimo previsto', freshTab).waitFor();
  assert.deepEqual(externalRequests, []);
  assert.deepEqual(errors, []);
  await context.setOffline(false);
  await context.close();

  const languageContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const languageErrors = [];
  languageContext.on('page', target => target.on('pageerror', error => languageErrors.push(`${target.url()}: ${error.message}`)));
  languageContext.setDefaultTimeout(20000);
  const settings = await languageContext.newPage();
  await settings.goto(url + '/explore');
  // The desktop sidebar appears after hydration, when the language tabs can handle clicks.
  await link('Impostazioni', settings).waitFor();
  await tab('English', settings).click();
  await settings.getByRole('heading', { name: 'Settings' }).waitFor();
  await settings.reload();
  await settings.getByRole('heading', { name: 'Settings' }).waitFor();
  assert.equal(await settings.locator('html').getAttribute('lang'), 'en');
  await link('Try the demo', settings).click();
  await text('Quadra demo', settings).waitFor();
  assert.deepEqual(languageErrors, []);
  await languageContext.close();

  const cleanContext = await browser.newContext({ locale: 'it-IT' });
  const cleanErrors = [];
  cleanContext.on('page', target => target.on('pageerror', error => cleanErrors.push(`${target.url()}: ${error.message}`)));
  cleanContext.setDefaultTimeout(20000);
  const clean = await cleanContext.newPage();
  await clean.goto(url);
  await text('Benvenuto in Quadra', clean).waitFor();
  await link('Crea conto', clean).click();
  await clean.waitForURL(target => target.pathname === '/accounts');
  await field('Nome conto', clean).fill('Conto sintetico');
  await button('Salva conto', clean).click();
  await link('Conto sintetico', clean).filter({ hasText: money('0,00 €') }).waitFor();
  await link('Home', clean).click();
  await link('Nuovo movimento', clean).click();
  await tab('Entrata', clean).click();
  await typeAmount('25,40', clean);
  await field('Nota', clean).fill('Prima entrata sintetica');
  await button('Salva', clean).click();
  await clean.waitForURL(target => target.pathname === '/');
  await link('Prima entrata sintetica', clean).filter({ hasText: money('+25,40 €') }).waitFor();
  await link('Entrate', clean).click();
  await clean.waitForURL(target => target.pathname === '/movements' && target.searchParams.get('kind') === 'income');
  await text('Prima entrata sintetica', clean).waitFor();
  assert.equal(await button('Apri backup JSON', clean).count(), 0);
  await link('Nuovo movimento', clean).click();
  await typeAmount(await amountField(clean).count() ? '3.50' : '3,50', clean);
  await button('Nuova categoria', clean).click();
  await clean.getByPlaceholder('Nome della nuova categoria').fill('Spesa di prova');
  await field('Nota', clean).fill('Prima spesa sintetica');
  await button('Salva', clean).click();
  await clean.waitForURL(target => target.pathname === '/movements');
  await link('Home', clean).click();
  await link('Uscite', clean).filter({ hasText: money('3,50 €') }).waitFor();
  await link('Prima spesa sintetica', clean).filter({ hasText: money('−3,50 €') }).waitFor();
  await clean.waitForFunction(() => !!navigator.serviceWorker?.controller);
  await cleanContext.setOffline(true);
  await link('Nuovo movimento', clean).click();
  assert.equal(await button('Spesa di prova', clean).getAttribute('aria-selected'), 'true');
  await typeAmount('2', clean);
  await button('Salva', clean).click();
  await clean.waitForURL(target => target.pathname === '/');
  await link('Spesa di prova', clean).filter({ hasText: money('−2,00 €') }).click();
  await clearAmount(clean);
  await typeAmount('4', clean);
  await button('Salva modifiche', clean).click();
  await clean.waitForURL(target => target.pathname === '/');
  await link('Spesa di prova', clean).filter({ hasText: money('−4,00 €') }).click();
  await button('Duplica', clean).click();
  await clean.waitForURL(target => target.searchParams.get('duplicate') === '1');
  await clean.getByRole('heading', { name: 'Duplica movimento' }).waitFor();
  assert.equal(await button('Spesa di prova', clean).getAttribute('aria-selected'), 'true');
  await clearAmount(clean);
  await typeAmount('5', clean);
  await button('Salva', clean).click();
  await clean.waitForURL(target => target.pathname === '/' && !target.searchParams.has('duplicate'));
  const original = link('Spesa di prova', clean).filter({ hasText: money('−4,00 €') });
  await original.waitFor();
  await link('Spesa di prova', clean).filter({ hasText: money('−5,00 €') }).click();
  await button('Elimina', clean).click();
  await button('Conferma eliminazione', clean).click();
  await clean.waitForURL(target => target.pathname === '/');
  await original.click();
  await button('Elimina', clean).click();
  await button('Conferma eliminazione', clean).click();
  await clean.waitForURL(target => target.pathname === '/');
  await clean.reload();
  await link('Uscite', clean).filter({ hasText: money('3,50 €') }).waitFor();
  assert.equal(await original.count(), 0);
  await cleanContext.setOffline(false);
  const thisMonth = new Date().toISOString().slice(0, 7);
  const monthTab = offset => {
    const date = new Date(`${thisMonth}-01T00:00:00Z`);
    date.setUTCMonth(date.getUTCMonth() + offset);
    const label = new Intl.DateTimeFormat('it-IT', { month: 'long', timeZone: 'UTC' }).format(date);
    return tab(label.charAt(0).toLocaleUpperCase() + label.slice(1), clean);
  };
  await monthTab(-1).click();
  await link('Uscite', clean).filter({ hasText: money('0,00 €') }).waitFor();
  await monthTab(0).click();
  await link('Uscite', clean).filter({ hasText: money('3,50 €') }).waitFor();
  await clean.goto(url + '/analysis');
  await button('Crea budget', clean).click();
  await field('Limite mensile · EUR', clean).fill('20');
  await button('Salva limite', clean).click();
  await text('rimasti', clean).waitFor();
  await text(money('16,50 €'), clean).first().waitFor();
  await clean.goto(url);
  await link('Abbonamenti', clean).click();
  await button('Aggiungi abbonamento', clean).click();
  await field('Nome abbonamento', clean).fill('Abbonamento sintetico');
  await field('Importo del rinnovo', clean).fill('4,90');
  await tab('Annuale', clean).click();
  await button('Salva abbonamento', clean).click();
  await text('Annuale · Conto sintetico', clean).waitFor();
  await button('Modifica', clean).click();
  await field('Importo del rinnovo', clean).fill('5,90');
  await button('Salva abbonamento', clean).click();
  await link('Prossimo rinnovo', clean).filter({ hasText: money('5,90 €') }).waitFor();
  await button('Indietro', clean).click();
  await link('Abbonamento sintetico', clean).filter({ hasText: money('5,90 €') }).click();
  await button('Abbonamento sintetico', clean).filter({ hasText: money('−5,90 €') }).waitFor();
  await field('Importo di questa scadenza', clean).waitFor();
  await button('Previsione a 30 giorni', clean).click();
  await text('Saldo minimo previsto', clean).waitFor();
  await clean.getByRole('img', { name: 'Grafico del saldo previsto su 30 giorni' }).waitFor();
  await clean.getByLabel('+16,00 €', { exact: true }).last().waitFor();
  await button('Indietro', clean).click();
  await clean.waitForURL(target => target.pathname === '/');
  await link('Abbonamenti', clean).filter({ visible: true }).click();
  await button('Concludi abbonamento', clean).click();
  await button('Conferma conclusione', clean).click();
  await text('Nessun abbonamento attivo.', clean).waitFor();
  await button('Indietro', clean).click();
  await text('Nessun pagamento nei prossimi 30 giorni', clean).waitFor();
  await link('Conti', clean).first().click();
  await clean.waitForURL(target => target.pathname === '/accounts');
  await link('Conto sintetico', clean).filter({ hasText: money('21,90 €') }).click();
  await text('Saldo registrato', clean).waitFor();
  const secondAccountsTab = await cleanContext.newPage();
  await secondAccountsTab.goto(url + '/accounts');
  await link('Conto sintetico', secondAccountsTab).waitFor();
  await clean.bringToFront();
  await button('Rinomina conto', clean).click();
  await field('Nome conto', clean).fill('Conto di test');
  await button('Salva nome', clean).click();
  await clean.getByRole('heading', { name: 'Conto di test' }).waitFor();
  await text('Prima spesa sintetica', clean).waitFor();
  await button('Indietro', clean).click();
  await clean.waitForURL(target => target.pathname === '/accounts');
  await link('Conto di test', clean).filter({ hasText: money('21,90 €') }).waitFor();
  await secondAccountsTab.bringToFront();
  await link('Conto di test', secondAccountsTab).waitFor();
  await secondAccountsTab.close();
  await clean.bringToFront();
  await clean.goto(url + '/archive');
  const firstBalance = button('Conto di test +21,90 EUR', clean);
  await firstBalance.waitFor();

  const corruptFile = clean.waitForEvent('filechooser');
  await button('Apri backup JSON', clean).click();
  await (await corruptFile).setFiles({ name: 'quadra-danneggiato.json', mimeType: 'application/json', buffer: Buffer.from('{') });
  await text('Il backup non è leggibile o non è compatibile.', clean).waitFor();
  await firstBalance.waitFor();

  const backupFile = clean.waitForEvent('filechooser');
  await button('Apri backup JSON', clean).click();
  await (await backupFile).setFiles({ name: 'quadra-sintetico.json', mimeType: 'application/json', buffer: encrypted });
  await field('Password del backup', clean).fill('password-sintetica-errata');
  await button('Sblocca anteprima', clean).click();
  await text('Password errata oppure backup cifrato danneggiato.', clean).waitFor();
  await firstBalance.waitFor();
  await field('Password del backup', clean).fill(password);
  await button('Sblocca anteprima', clean).click();
  await text('Conti 7 · Movimenti 12 · Importazioni 1', clean).waitFor();
  await firstBalance.waitFor();
  await button('Sostituisci archivio', clean).click();
  await text('Archivio ripristinato.', clean).waitFor();
  await clean.reload();
  await text('+83,51 USD', clean).waitFor();
  await button('Rivedi l’archivio precedente', clean).click();
  await text('Conti 1 · Movimenti 2 · Importazioni 0', clean).waitFor();

  await clean.goto(url + '/accounts?create=1');
  await field('Nome conto', clean).fill('Conto yen');
  await button('JPY', clean).click();
  await button('Salva conto', clean).click();
  await link('Conto yen', clean).filter({ hasText: money('0 ¥') }).waitFor();
  await clean.goto(url + '/debts');
  await button('Nuovo debito', clean).click();
  await field('Nome debito', clean).fill('Prestito di prova');
  await field('Creditore', clean).fill('Persona di prova');
  await button('JPY', clean).click();
  await field('Importo · JPY', clean).fill('1000');
  await button('Conto yen', clean).click();
  await button('Salva', clean).click();
  await text(money('1.000 ¥'), clean).first().waitFor();
  await button('Registra pagamento', clean).click();
  await button('Conto yen', clean).click();
  await field('Importo · JPY', clean).fill('300');
  await button('Salva', clean).click();
  await text(money('700 ¥'), clean).first().waitFor();
  await clean.goto(url + '/accounts');
  await link('Conto yen', clean).filter({ hasText: money('700 ¥') }).click();
  await link('Aggiungi movimento', clean).click();
  await tab('Entrata', clean).click();
  await typeAmount('1000', clean);
  await button('Salva', clean).click();
  await clean.waitForURL(target => target.pathname === '/account');
  await text(money('1.700 ¥'), clean).first().waitFor();

  await clean.goto(url + '/accounts?create=1');
  await field('Nome conto', clean).fill('Conto dinari');
  await field('Cerca valuta', clean).fill('KWD');
  await button(/^KWD( ·|$)/, clean).click();
  await button('Salva conto', clean).click();
  await link('Conto dinari', clean).filter({ hasText: money('0,000') }).waitFor();
  const quoteDate = new Date().toISOString().slice(0, 10);
  const allowOrigin = { 'access-control-allow-origin': '*' };
  await cleanContext.route(url => url.hostname === 'data-api.ecb.europa.eu', route => route.fulfill({
    headers: allowOrigin,
    contentType: 'text/csv',
    body: `CURRENCY,TIME_PERIOD,OBS_VALUE\nJPY,${quoteDate},160\nUSD,${quoteDate},1.20`,
  }));
  await cleanContext.route(url => url.hostname === 'api.frankfurter.dev', route => route.fulfill({
    headers: allowOrigin,
    json: [{ date: quoteDate, base: 'EUR', quote: 'KWD', rate: 0.35 }],
  }));
  await clean.goto(url + '/plan');
  await link(/BCE.*JPY/, clean).waitFor();
  await link(/Frankfurter.*KWD/, clean).waitFor();
  await text(/^Totale indicativo in euro/, clean).waitFor();
  await button('JPY', clean).first().click();
  await text(/^Totale indicativo in JPY/, clean).waitFor();
  assert.deepEqual(cleanErrors, []);
  await cleanContext.close();
}

async function main() {
  const engine = process.argv[2] ?? 'chromium';
  const engines = { chromium, webkit };
  if (!Object.hasOwn(engines, engine)) throw new Error('Browser previsto: chromium oppure webkit');
  const executablePath = process.env.QUADRA_BROWSER_EXECUTABLE;
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const browser = await engines[engine].launch({ executablePath });
    try {
      await verifyRelease(browser, `http://127.0.0.1:${server.address().port}`);
    } finally {
      await browser.close();
    }
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
  console.log(`${engine}: Home, conti, prestiti, multivaluta, filtri e revisione, movimenti offline, abbonamenti, demo da tastiera, import concorrente, ricarica offline, reimport, ripristino cifrato e lingua persistente riusciti.`);
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
