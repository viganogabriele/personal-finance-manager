const assert = require('node:assert/strict');
const { once } = require('node:events');
const { readFile } = require('node:fs/promises');
const { createServer } = require('node:http');
const { extname, join, relative, resolve } = require('node:path');
const { chromium, webkit } = require(process.env.QUADRA_PLAYWRIGHT_PATH ?? 'playwright');

const workspace = resolve(__dirname, '../..');
const dist = resolve(process.env.QUADRA_WEB_DIST ?? join(workspace, 'frontend/dist'));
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
  // Accessible name of last month's cell in the period panel ("Novembre 2026"), and whether it sits in last year's grid.
  const previousMonthLabel = () => {
    const names = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'];
    const now = new Date();
    const last = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    return `${names[last.getMonth()]} ${last.getFullYear()}`;
  };
  const previousMonthInLastYear = () => new Date().getMonth() === 0;
  const money = value => new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s'));
  // The quick entry screen uses an on-screen keypad on phones and a text field on desktop.
  const amountField = target => target.getByLabel('Importo', { exact: true }).filter({ visible: true });
  const entryReady = target => target.getByRole('button', { name: /^Salva (spesa|entrata|trasferimento|modifiche)$/ }).first().waitFor();
  const typeAmount = async (value, target = page) => {
    await entryReady(target);
    if (await amountField(target).count()) return amountField(target).fill(value);
    for (const key of value) await button(key === ',' ? 'Virgola' : key, target).click();
  };
  // The add card names its save button after what it saves ("Salva spesa", "Salva entrata").
  const saveEntry = target => target.getByRole('button', { name: /^Salva (spesa|entrata|trasferimento)$/ }).click();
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
  const manifestInfo = await page.evaluate(async () => {
    const manifest = await (await fetch(document.querySelector('link[rel=manifest]').href)).json();
    const iconSizes = await Promise.all(manifest.icons.map(async icon => {
      const image = new Image();
      image.src = icon.src;
      await image.decode();
      return [icon.sizes, `${image.naturalWidth}x${image.naturalHeight}`];
    }));
    return {
      iconSizes,
      hasMaskable: manifest.icons.some(icon => icon.purpose === 'maskable'),
      shortcutsCount: Array.isArray(manifest.shortcuts) ? manifest.shortcuts.length : 0,
    };
  });
  assert.deepEqual(manifestInfo.iconSizes, [['192x192', '192x192'], ['512x512', '512x512'], ['512x512', '512x512']]);
  assert.equal(manifestInfo.hasMaskable, true);
  assert.ok(manifestInfo.shortcutsCount >= 3);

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
  await page.goto(url);
  // At phone width the month must fit alongside the stepper and shortcuts.
  const monthFits = await button('Periodo').getByText(/^(gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre)$/i).evaluate(async label => {
    await document.fonts.ready;
    return label.clientWidth > 0 && label.scrollWidth <= label.clientWidth + 1
      && label.scrollHeight <= label.clientHeight + 1;
  });
  assert.ok(monthFits, 'The current month is clipped at 390 px');
  await link('Impegni').click();
  await page.waitForURL(target => target.pathname === '/commitments');
  await page.getByRole('heading', { name: 'Impegni', exact: true }).waitFor();
  // A short viewport must leave the top of the sheet reachable and let users scroll to Save.
  await page.setViewportSize({ width: 390, height: 480 });
  await page.goto(url + '/movement');
  await entryReady(page);
  const closeEntry = button('Chiudi');
  assert.ok(await closeEntry.evaluate(node => node.getBoundingClientRect().top >= 0));
  const save = button('Salva spesa');
  await save.scrollIntoViewIfNeeded();
  assert.ok(await save.evaluate(node => node.getBoundingClientRect().bottom <= window.innerHeight + 1));
  await closeEntry.click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url + '/receipt');
  await text('Scegli una foto o un PDF').waitFor();
  await page.goto(url + '/movements?period=all');
  await text('12 movimenti').waitFor();
  await button('Conto').click();
  await button('Revolut USD').click();
  await text('2 movimenti').waitFor();
  await text('Cambio valuta per viaggio').waitFor();
  await text('Pagamento in valuta estera').waitFor();
  await page.goto(url + '/movements?period=2026-99');
  await button('Periodo').click();
  await tab('Mese').waitFor();
  await page.goto(url + '/archive');
  await field('Cerca movimenti').fill('Revolut USD');
  await text('Movimenti visibili: 2').waitFor();
  await button('Seleziona movimenti').click();
  await button('Seleziona tutti i visibili').click();
  await button('Cambia tag').click();
  await field('Nuovo tag').fill('collaudo-conti');
  await button('Anteprima modifiche').click();
  await text('Movimenti da aggiornare: 2').waitFor();
  await button('Applica modifiche').click();
  await text('Movimenti aggiornati.').waitFor();
  await field('Cerca movimenti').fill('collaudo-conti');
  await text('Movimenti visibili: 2').waitFor();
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
  await tab('Previsione', freshTab).click();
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
  await settings.goto(url + '/settings');
  // The desktop sidebar appears after hydration, when the language tabs can handle clicks.
  await link('Impostazioni', settings).waitFor();
  await tab('English', settings).click();
  await settings.getByRole('heading', { name: 'Settings' }).waitFor();
  await settings.reload();
  await settings.getByRole('heading', { name: 'Settings' }).waitFor();
  assert.equal(await settings.locator('html').getAttribute('lang'), 'en');
  await link('Categories', settings).last().click();
  await text('Manage expense and income categories.', settings).waitFor();
  assert.deepEqual(languageErrors, []);
  await languageContext.close();

  const cleanContext = await browser.newContext({ locale: 'it-IT' });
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
  const cleanErrors = [];
  cleanContext.on('page', target => target.on('pageerror', error => cleanErrors.push(`${target.url()}: ${error.message}`)));
  cleanContext.setDefaultTimeout(20000);
  const clean = await cleanContext.newPage();
  await clean.goto(url);
  await text('Benvenuto in Quadra', clean).waitFor();
  await link('Crea conto', clean).click();
  await clean.waitForURL(target => target.pathname === '/accounts');
  await field('Nome conto', clean).fill('Conto sintetico');
  await button('Crea conto', clean).click();
  await button('Conto sintetico', clean).filter({ hasText: money('0,00 €') }).waitFor();
  await link('Categorie', clean).click();
  await link('Nuova spesa', clean).click();
  await tab('Entrata', clean).click();
  await typeAmount('25,40', clean);
  await field('Nota', clean).fill('Prima entrata sintetica');
  await saveEntry(clean);
  await clean.waitForURL(target => target.pathname === '/');
  await link('Prima entrata sintetica', clean).filter({ hasText: money('+25,40 €') }).waitFor();
  await button('Entrate', clean).click();
  await button('Spese', clean).filter({ hasText: money('25,40 €') }).waitFor();
  await button('Spese', clean).click();
  await link('Movimenti', clean).click();
  await clean.waitForURL(target => target.pathname === '/movements');
  await text('Prima entrata sintetica', clean).first().waitFor();
  assert.equal(await button('Apri backup JSON', clean).count(), 0);
  await link('Nuova spesa', clean).click();
  await typeAmount(await amountField(clean).count() ? '3.50' : '3,50', clean);
  await clean.getByRole('button', { name: /^Categoria: / }).click();
  await button('Nuova categoria', clean).click();
  await clean.getByPlaceholder('Nome della nuova categoria').fill('Spesa di prova');
  await button('Fine', clean).click();
  await field('Nota', clean).fill('Prima spesa sintetica');
  await saveEntry(clean);
  await clean.waitForURL(target => target.pathname === '/movements');
  await link('Categorie', clean).click();
  await button('Entrate', clean).filter({ hasText: money('3,50 €') }).waitFor();
  await link('Prima spesa sintetica', clean).filter({ hasText: money('−3,50 €') }).waitFor();
  await clean.waitForFunction(() => !!navigator.serviceWorker?.controller);
  await cleanContext.setOffline(true);
  await link('Nuova spesa', clean).click();
  await button('Categoria: Spesa di prova', clean).waitFor();
  await typeAmount('2', clean);
  await saveEntry(clean);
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
  await button('Categoria: Spesa di prova', clean).waitFor();
  await clearAmount(clean);
  await typeAmount('5', clean);
  await saveEntry(clean);
  await clean.waitForURL(target => target.pathname === '/' && !target.searchParams.has('duplicate'));
  const original = link('Spesa di prova', clean).filter({ hasText: money('−4,00 €') });
  await original.waitFor();
  await link('Spesa di prova', clean).filter({ hasText: money('−5,00 €') }).click();
  await button('Elimina', clean).click();
  await button('Elimina', clean.getByRole('alertdialog')).click();
  await clean.waitForURL(target => target.pathname === '/');
  await original.click();
  await button('Elimina', clean).click();
  await button('Elimina', clean.getByRole('alertdialog')).click();
  await clean.waitForURL(target => target.pathname === '/');
  await clean.reload();
  await button('Entrate', clean).filter({ hasText: money('3,50 €') }).waitFor();
  assert.equal(await original.count(), 0);
  await cleanContext.setOffline(false);
  // The period is chosen in the shared picker: the previous month, then back with "Questo mese".
  // Nothing changes until "Applica": a wrong tap in the panel is harmless.
  await button('Periodo', clean).click();
  if (previousMonthInLastYear()) await button('Anno precedente', clean).click();
  await button(previousMonthLabel(), clean).click();
  await button('Applica', clean).click();
  await button('Entrate', clean).filter({ hasText: money('0,00 €') }).waitFor();
  await button('Periodo', clean).click();
  await button('Questo mese', clean).click();
  await button('Applica', clean).click();
  await button('Entrate', clean).filter({ hasText: money('3,50 €') }).waitFor();
  await clean.goto(url + '/analysis');
  await button('Crea budget', clean).click();
  await field('Limite mensile in EUR', clean).fill('20');
  await button('Salva limite', clean).click();
  await clean.getByText(money('16,50 € rimasti')).first().waitFor();
  await clean.goto(url);
  await clean.getByLabel('Impegni', { exact: true }).click();
  await button('Aggiungi', clean).click();
  await link('Nuovo abbonamento', clean).click();
  await field('Nome abbonamento', clean).fill('Abbonamento sintetico');
  await field('Importo del rinnovo', clean).fill('4,90');
  await tab('Annuale', clean).click();
  await button('Salva abbonamento', clean).click();
  await text('Annuale, Conto sintetico', clean).waitFor();
  await button('Modifica', clean).click();
  await field('Importo del rinnovo', clean).fill('5,90');
  await button('Salva abbonamento', clean).click();
  await link('Prossimo rinnovo', clean).filter({ hasText: money('5,90 €') }).click();
  await button('Abbonamento sintetico', clean).filter({ hasText: money('−5,90 €') }).click();
  await button('Abbonamento sintetico', clean).filter({ hasText: money('−5,90 €') }).waitFor();
  await field('Importo di questa scadenza', clean).waitFor();
  await tab('Previsione', clean).click();
  await text('Saldo minimo previsto', clean).waitFor();
  await clean.getByRole('img', { name: 'Grafico del saldo previsto su 30 giorni' }).waitFor();
  await clean.getByLabel('+16,00 €', { exact: true }).last().waitFor();
  await button('Indietro', clean).click();
  await button('Concludi abbonamento', clean).click();
  await button('Concludi', clean.getByRole('alertdialog')).click();
  await text('Nessun abbonamento attivo.', clean).waitFor();
  await button('Indietro', clean).click();
  await text('Niente in sospeso', clean).waitFor();
  await link('Conti', clean).first().click();
  await clean.waitForURL(target => target.pathname === '/accounts');
  // Desktop: the account opens its own page (/account), left with "Indietro".
  await button('Conto sintetico', clean).filter({ hasText: money('21,90 €') }).click();
  await clean.waitForURL(target => target.pathname === '/account');
  await text('Saldo attuale', clean).waitFor();
  const secondAccountsTab = await cleanContext.newPage();
  await secondAccountsTab.goto(url + '/accounts');
  await button('Conto sintetico', secondAccountsTab).waitFor();
  await clean.bringToFront();
  await button('Modifica', clean).click();
  await field('Nome conto', clean).fill('Conto di test');
  await button('Salva modifiche', clean).click();
  await clean.getByRole('heading', { name: 'Conto di test' }).waitFor();
  await text('Prima spesa sintetica', clean).waitFor();
  await button('Indietro', clean).click();
  await clean.waitForURL(target => target.pathname === '/accounts');
  await button('Conto di test', clean).filter({ hasText: money('21,90 €') }).waitFor();
  await secondAccountsTab.bringToFront();
  await button('Conto di test', secondAccountsTab).waitFor();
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
  await text('Conti 7, movimenti 12, importazioni 1', clean).waitFor();
  await firstBalance.waitFor();
  await button('Sostituisci archivio', clean).click();
  await button('Sostituisci', clean.getByRole('alertdialog')).click();
  await text('Archivio ripristinato.', clean).waitFor();
  await clean.reload();
  await text('+83,51 USD', clean).waitFor();
  await button('Rivedi l’archivio precedente', clean).click();
  await text('Conti 1, movimenti 2, importazioni 0', clean).waitFor();

  await clean.goto(url + '/accounts?create=1');
  await field('Nome conto', clean).fill('Conto yen');
  await button('Valuta del conto', clean).click();
  await button('JPY', clean).click();
  await button('Crea conto', clean).click();
  await button('Conto yen', clean).filter({ hasText: money('0 ¥') }).waitFor();
  await clean.goto(url + '/debts');
  await button('Nuovo debito', clean).click();
  await field('Nome debito', clean).fill('Prestito di prova');
  await field('Creditore', clean).fill('Persona di prova');
  await button(/^Valuta: /, clean).click();
  await button('JPY', clean).click();
  await field('Importo in JPY', clean).fill('1000');
  await button(/^Conto di accredito del prestito: /, clean).click();
  await button('Conto yen', clean).click();
  await button('Salva', clean).click();
  await text(money('1.000 ¥'), clean).first().waitFor();
  await button('Registra pagamento', clean).click();
  await button(/^Conto di addebito: /, clean).click();
  await button('Conto yen', clean).click();
  await field('Importo in JPY', clean).fill('300');
  await button('Salva', clean).click();
  await text(money('700 ¥'), clean).first().waitFor();
  await clean.goto(url + '/accounts');
  await button('Conto yen', clean).filter({ hasText: money('700 ¥') }).click();
  await link('Aggiungi', clean).click();
  await tab('Entrata', clean).click();
  await typeAmount('1000', clean);
  await saveEntry(clean);
  await clean.waitForURL(target => target.pathname === '/account');
  await text(money('1.700 ¥'), clean).first().waitFor();
  await link('Vedi tutti', clean).click();
  await clean.waitForURL(target => target.pathname === '/movements' && target.searchParams.get('period') === 'all');
  await button('Periodo', clean).filter({ hasText: 'Tutto il periodo' }).waitFor();

  await clean.goto(url + '/accounts?create=1');
  await field('Nome conto', clean).fill('Conto dinari');
  await button('Valuta del conto', clean).click();
  await field('Cerca valuta', clean).fill('KWD');
  await button(/^KWD( ·|$)/, clean).click();
  await button('Crea conto', clean).click();
  await button('Conto dinari', clean).filter({ hasText: money('0,000') }).waitFor();
  await clean.goto(url + '/plan');
  await link(/BCE.*JPY/, clean).waitFor();
  await link(/Frankfurter.*KWD/, clean).waitFor();
  await text(/^Totale indicativo in euro/, clean).waitFor();
  await button(/^Mostra il totale in: /, clean).click();
  await button('JPY', clean).click();
  await text(/^Totale indicativo in JPY/, clean).waitFor();

  // P7-02: one 80 € receipt split into Shopping 60 € and Salute 20 € (the rest); a filter for Salute shows only 20 €.
  await clean.goto(url + '/movement');
  await clean.getByRole('button', { name: /^Conto: / }).click();
  await clean.getByRole('button', { name: /^Conto Corrente/ }).last().click();
  await typeAmount('80', clean);
  await field('Nota', clean).fill('Scontrino diviso');
  await button('Dividi per categoria', clean).click();
  await clean.getByRole('button', { name: /^Parte 1: / }).click();
  await button('Shopping', clean).last().click();
  await field('Importo della parte 1', clean).fill('90');
  await clean.getByRole('button', { name: /^Parte 2: / }).click();
  await button('Salute', clean).last().click();
  await text('Le parti superano il totale di 10,00 €', clean).first().waitFor();
  await field('Importo della parte 1', clean).fill('60');
  await clean.getByLabel('Il resto: 20,00 €', { exact: true }).waitFor();
  await button('Fatto', clean).click();
  await button('Categoria: 2 categorie', clean).waitFor();
  await saveEntry(clean);
  await clean.waitForURL(target => target.pathname !== '/movement');
  await clean.goto(url + '/movements?period=all');
  await button('Scontrino diviso', clean).filter({ hasText: '2 categorie, Conto Corrente' }).filter({ hasText: money('−80,00 €') }).click();
  await text('Divisa per categoria', clean).waitFor();
  await button('Categoria', clean).click();
  await button('Salute', clean).last().click();
  await button('Scontrino diviso', clean).filter({ hasText: money('−20,00 €') }).waitFor();

  // P7-03: #collaudo-conti (the 2 Revolut USD movements tagged above) merged into #casa, its page, and the "Etichetta"
  // filter in Movimenti.
  await clean.goto(url + '/tags');
  await button('Rinomina #collaudo-conti', clean).click();
  await field('Nuovo nome', clean).fill('Casa');
  await text('#collaudo-conti si unisce a #casa: 2 movimenti cambiano.', clean).waitFor();
  await button('Unisci', clean).click();
  await text('2 movimenti aggiornati', clean).waitFor();
  await button('#casa', clean).filter({ hasText: '3 movimenti' }).click();
  await clean.waitForURL(target => target.pathname === '/tag');
  await clean.getByRole('heading', { name: '#casa' }).waitFor();
  await text('Cambio valuta per viaggio', clean).waitFor();
  await clean.goto(url + '/movements?period=all');
  await button('Etichetta', clean).click();
  await button('#casa', clean).last().click();
  await text('3 movimenti', clean).waitFor();
  await text('Pagamento in valuta estera', clean).first().waitFor();

  // P7-06: a sentence fills the card (Salute from "farmacia", yesterday, the note); a corrected category is learnt.
  await clean.goto(url + '/movement');
  await field('Scrivi la spesa', clean).fill('farmacia 7.50 ieri #salute');
  await button('Categoria: Salute', clean).waitFor();
  await text('ieri', clean).first().waitFor();
  await saveEntry(clean);
  await clean.waitForURL(target => target.pathname !== '/movement');
  await clean.goto(url + '/movements?period=all');
  await text('farmacia', clean).first().waitFor();
  await clean.goto(url + '/movement');
  await field('Scrivi la spesa', clean).fill('edicola 2');
  await clean.getByRole('button', { name: /^Categoria: / }).click();
  await button('Shopping', clean).last().click();
  // Writing more keeps what was chosen by hand.
  await field('Scrivi la spesa', clean).fill('edicola 2 #giornali');
  await button('Categoria: Shopping', clean).waitFor();
  await saveEntry(clean);
  await clean.waitForURL(target => target.pathname !== '/movement');
  await clean.goto(url + '/movement');
  await field('Scrivi la spesa', clean).fill('edicola 3');
  await button('Categoria: Shopping', clean).waitFor();
  await button('Chiudi', clean).click();

  // P2-03: a named scenario with a big what-if, compared with the current forecast, and "Posso permettermelo?".
  await clean.goto(url + '/forecast');
  await tab('Previsione', clean).click();
  await text('Saldo minimo previsto', clean).waitFor();
  await tab('12 mesi', clean).click();
  await button('Nuovo scenario', clean).first().click();
  await field('Nome dello scenario', clean).fill('Spesa grande');
  await button('Aggiungi voce', clean).click();
  await clean.getByLabel(/^Importo in /).filter({ visible: true }).fill('100000');
  await button('Salva scenario', clean).click();
  await button('Modifica «Spesa grande»', clean).waitFor();
  await clean.getByRole('button', { name: /^Confronta con/ }).click();
  await button('Previsione attuale', clean).last().click();
  await text('Confronto', clean).waitFor();
  await field('Importo', clean).fill('1');
  await button('Verifica', clean).click();
  await text('No, il saldo va sotto zero.', clean).waitFor();

  // P3-02: a Wallet card linked to an account in "Pagamenti automatici" (the link stays after a reload).
  await clean.goto(url + '/settings');
  await link('Pagamenti automatici', clean).click();
  await clean.getByRole('heading', { name: 'Pagamenti automatici' }).waitFor();
  await field('Nome della carta in Wallet', clean).fill('Carta Oro 1234');
  await button('Aggiungi carta', clean).click();
  await clean.getByRole('button', { name: /^Carta oro 1234: / }).click();
  await button('Conto Corrente', clean).last().click();
  await clean.getByRole('button', { name: 'Carta oro 1234: Conto Corrente' }).waitFor();
  await clean.reload();
  await clean.getByRole('button', { name: 'Carta oro 1234: Conto Corrente' }).waitFor();

  // P3-03: the link "Aggiungi spesa" (Siri/Shortcuts) uses opens the card filled in, without saving it.
  await clean.goto(url + '/movement?amount=7.5&note=' + encodeURIComponent('Da Siri'));
  assert.equal(await amountField(clean).inputValue(), '7,50');
  assert.equal(await field('Nota', clean).inputValue(), 'Da Siri');
  await button('Chiudi', clean).click();
  // A link from outside cannot save by itself: only the Siri bridge holds the one-time token (ids read from the pages).
  await clean.goto(url + '/accounts');
  await clean.getByRole('button', { name: /^Conto Corrente/ }).first().click();
  await clean.waitForURL(target => target.pathname === '/account');
  const siriAccount = new URL(clean.url()).searchParams.get('id');
  await clean.goto(url + '/analysis');
  const salute = await clean.getByRole('link', { name: 'Salute', exact: true }).first().getAttribute('href');
  const siriCategory = new URL(salute, url).searchParams.get('category');
  await clean.goto(`${url}/movement?amount=3.2&categoryId=${siriCategory}&account=${siriAccount}&note=Siri&autosave=1`);
  await button('Categoria: Salute', clean).waitFor();
  await clean.waitForTimeout(1500);
  assert.equal(new URL(clean.url()).pathname, '/movement');
  await button('Chiudi', clean).click();
  await clean.goto(url + '/movements?period=all');
  await text('farmacia', clean).first().waitFor();
  assert.equal(await text('Siri', clean).count(), 0);

  // P7-05: "La tua settimana" on Home closes until next week; an alert type is switched off in Impostazioni.
  await clean.goto(url);
  await text('La tua settimana', clean).waitFor();
  await text('Speso negli ultimi 7 giorni', clean).waitFor();
  await button('Chiudi fino alla prossima settimana', clean).click();
  await clean.reload();
  await link('Movimenti', clean).first().waitFor();
  assert.equal(await text('La tua settimana', clean).count(), 0);
  await clean.goto(url + '/settings');
  // Case-sensitive: "Attivo" must not match "Disattivato".
  await clean.getByRole('button', { name: /^Spesa insolita/ }).filter({ hasText: /Attivo/ }).click();
  await clean.getByRole('button', { name: /^Spesa insolita/ }).filter({ hasText: 'Disattivato' }).waitFor();
  await clean.reload();
  await clean.getByRole('button', { name: /^Spesa insolita/ }).filter({ hasText: 'Disattivato' }).waitFor();

  // P7-01: with the lock on, a reload shows no amount until the code is typed.
  await clean.goto(url + '/settings');
  await button('Blocca Quadra', clean).click();
  await clean.getByRole('heading', { name: 'Scegli un codice di 6 cifre' }).waitFor();
  await clean.keyboard.type('246810');
  await clean.getByRole('heading', { name: 'Scrivi di nuovo il codice' }).waitFor();
  await clean.keyboard.type('246810');
  await button('Chiedi lo sblocco', clean).waitFor();
  await clean.goto(url + '/accounts');
  await clean.getByRole('heading', { name: 'Quadra è bloccata' }).waitFor();
  const lockedPage = await clean.content();
  assert.equal(lockedPage.includes('Conto yen') || lockedPage.includes('1.700'), false);
  await clean.keyboard.type('000000');
  await text('Codice sbagliato. Riprova.', clean).waitFor();
  await clean.keyboard.type('246810');
  await button('Conto yen', clean).filter({ hasText: money('1.700 ¥') }).waitFor();

  // Keep a connection to the synthetic archive open to exercise delayed deletion.
  await clean.reload();
  await clean.getByRole('heading', { name: 'Quadra è bloccata' }).waitFor();
  await clean.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('quadra');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      window.closeTestArchive = () => request.result.close();
      resolve();
    };
  }));
  await button('Hai dimenticato il codice?', clean).click();
  await button('Cancella', clean).click();
  await text('Chiudi le altre schede di Quadra per completare la cancellazione.', clean).waitFor();
  assert.ok(await clean.evaluate(() => localStorage.getItem('quadra-lock')));
  await clean.evaluate(() => window.closeTestArchive());
  await clean.waitForURL(target => target.pathname === '/');
  await clean.waitForFunction(() => localStorage.getItem('quadra-lock') === null);

  assert.deepEqual(cleanErrors, []);
  await cleanContext.close();
}

// P8-04: securities with six decimals, manual price, dividend and a broker CSV imported twice without duplicates.
async function verifySecurities(browser, url) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', locale: 'it-IT' });
  context.setDefaultTimeout(20000);
  const errors = [];
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  const button = label => page.getByRole('button', { name: label, exact: true }).filter({ visible: true });
  const field = label => page.getByLabel(label, { exact: true }).filter({ visible: true });
  const text = label => page.getByText(label, { exact: true }).filter({ visible: true });
  const amount = label => page.getByLabel(label, { exact: true }).filter({ visible: true }).first();
  const brokerCsv = Buffer.from([
    'Data operazione;Data valuta;ISIN;Titolo;Operazione;Quantità;Prezzo;Importo;Valuta',
    '10/11/2026;12/11/2026;IE00B4L5Y983;ETF Globale di prova;Acquisto;2,655;91,00;241,61;EUR',
    '10/11/2026;12/11/2026;IE00B4L5Y983;ETF Globale di prova;Commissioni;;;-2,95;EUR',
    '01/12/2026;01/12/2026;IE00B3F81R35;ETF Obbligazioni di prova;Acquisto;4;120,00;480,00;EUR',
    '05/12/2026;05/12/2026;IE00B3F81R35;ETF Obbligazioni di prova;Dividendo;;;6,40;EUR',
    '05/12/2026;05/12/2026;IE00B3F81R35;ETF Obbligazioni di prova;Ritenuta su dividendo;;;-1,66;EUR',
  ].join('\n'));
  // English export: a line before the header, comma delimiter, dot decimals and a date that could be either order.
  const englishCsv = Buffer.from([
    'Broker statement (synthetic)',
    'Trade Date,ISIN,Name,Type,Quantity,Price,Amount,Currency',
    '12/03/2026,IE00B3F81R35,ETF Obbligazioni di prova,Buy,1,99.875,99.88,EUR',
  ].join('\n'));
  const chooseBrokerCsv = async (buffer = brokerCsv, name = 'broker-sintetico.csv') => {
    const chooser = page.waitForEvent('filechooser');
    await button('Scegli il CSV del broker').click();
    await (await chooser).setFiles({ name, mimeType: 'text/csv', buffer });
  };

  await page.goto(url);
  await text('Benvenuto in Quadra').waitFor();
  await page.goto(url + '/accounts?create=1');
  await field('Nome conto').fill('Conto titoli di prova');
  await button('Investimenti').click();
  await button('Crea conto').click();
  await page.waitForURL(target => target.pathname === '/accounts' && !target.searchParams.has('create'));

  await page.goto(url + '/securities');
  await page.getByRole('heading', { name: 'Titoli e dividendi' }).waitFor();
  await text('Valore titoli lordo · Conto titoli di prova').waitFor();
  await text('Prima serve un titolo').waitFor();
  await button('Aggiungi titolo').first().click();
  await field('ISIN').fill('IE00B4L5Y983');
  await field('Nome del titolo').fill('ETF Globale di prova');
  await field('Quantità').fill('12,345');
  await field('Prezzo unitario a mano (facoltativo)').fill('82,1234');
  await button('Salva titolo').click();
  await text('12,345 quote × 82,1234 €').waitFor();
  // 12,345 × 82,1234 = 1.013,808373 → 1.013,81
  await amount('1.013,81 €').waitFor();

  await button('Modifica prezzo di ETF Globale di prova').click();
  await field('Prezzo unitario (EUR)').fill('90,5');
  await button('Salva prezzo').click();
  await text('12,345 quote × 90,50 €').waitFor();
  await amount('1.117,22 €').waitFor();

  // The price sheet closes with an animation that gives focus back: fill the dividend only once it is gone.
  await page.getByRole('dialog', { name: 'Prezzo di ETF Globale di prova' }).waitFor({ state: 'hidden' });
  await field('Importo lordo (EUR)').fill('12,50');
  await page.waitForFunction(() => [...document.querySelectorAll('input')].some(input => input.value === '12,50'));
  await button('Registra dividendo').click();
  await text('Dividendo registrato e sommato agli Interessi.').waitFor();

  await chooseBrokerCsv();
  await text('broker-sintetico.csv').waitFor();
  // The withholding is subtracted from the dividend (6,40 − 1,66 = 4,74), the fee is an expense of the account.
  await amount('4,74 €').waitFor();
  await amount('−1,66 €').waitFor();
  await amount('−2,95 €').waitFor();
  await button('Importa 5 righe').click();
  await text('Importate 5 righe dal CSV del broker.').waitFor();
  // The older trade price (10 Nov) does not replace the price written today.
  await text('15 quote × 90,50 €').waitFor();
  await text('4 quote × 120,00 €').waitFor();
  await amount('1.837,50 €').waitFor();

  // The same file again: nothing new to import, quantities unchanged.
  await chooseBrokerCsv();
  await text('Tutte le righe di questo file sono già state importate.').waitFor();
  assert.equal(await button('Importa 0 righe').isDisabled() || await button('Importa 0 righe').getAttribute('aria-disabled') === 'true', true);
  await button('Annulla').click();
  await page.reload();
  await text('15 quote × 90,50 €').waitFor();
  await text('4 quote × 120,00 €').waitFor();
  await amount('1.837,50 €').waitFor();

  await chooseBrokerCsv(englishCsv, 'broker-english.csv');
  await text('Numeri letti con il punto per i decimali (1,234.56).').waitFor();
  await text('Come sono scritte le date?').waitFor();
  assert.equal(await button('Importa 0 righe').count(), 1);
  await page.getByRole('tab', { name: 'Mese/giorno', exact: true }).click();
  await button('Importa 1 riga').click();
  await text('Importata 1 riga dal CSV del broker.').waitFor();
  // 99.875 is read as a decimal (a newer trade price): 5 × 99,875 = 499,375 → 499,38.
  await text('5 quote × 99,875 €').waitFor();
  await amount('1.856,88 €').waitFor();

  assert.deepEqual(errors, []);
  await context.close();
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
      await verifySecurities(browser, `http://127.0.0.1:${server.address().port}`);
    } finally {
      await browser.close();
    }
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
  console.log(`${engine}: Home, conti, prestiti, multivaluta, filtri e revisione, movimenti offline, abbonamenti, import concorrente, ricarica offline, reimport, ripristino cifrato, lingua persistente, spesa divisa per categoria, etichette, la tua settimana, spesa scritta a parole, scenari della previsione, Apple Pay, Comandi Rapidi, blocco con codice, titoli e import dal broker riusciti.`);
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
