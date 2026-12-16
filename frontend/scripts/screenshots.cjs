// Screenshots of the Web build at phone (390 px) and desktop (1280 px) width with synthetic data.
// Usage (from frontend/, after `pnpm build:web`):
//   QUADRA_PLAYWRIGHT_PATH=<dir>/node_modules/playwright node scripts/screenshots.cjs <out-dir> [routes]
// routes: comma separated, e.g. "/,/movements,/analysis". "@/accounts>Conto Corrente" opens /accounts and clicks
// the link "Conto Corrente"; prefix a step with # to click a button, ~ to click a tab, instead of a link.
// "!/tmp/scontrino.png" selects a local synthetic file. "%Label=text" fills the field with that label. "?Controlla lo scontrino" waits for a heading.
// "*Negozio=23.40" saves a payment draft (note + amount) through the new-expense form. "=246810" types on the keyboard.
// Env: THEME=light selects the light theme; EMPTY=1 starts with an empty archive; CSV=1 tests the CSV import instead of opening the demo profile.
// ONLY=mobile|desktop, MH / DH = viewport heights.
const { execFileSync } = require('node:child_process');
const { mkdirSync } = require('node:fs');
const { readFile } = require('node:fs/promises');
const { createServer } = require('node:http');
const { extname, join, relative, resolve } = require('node:path');
const { tmpdir } = require('node:os');
const { chromium } = require(process.env.QUADRA_PLAYWRIGHT_PATH ?? 'playwright');

const dist = resolve(__dirname, '../dist');
const out = resolve(process.argv[2] ?? join(tmpdir(), 'quadra-screenshots'));
const routes = (process.argv[3] ?? '/,/movements,/analysis,/accounts,/settings,/movement').split(',');
const csv = process.env.CSV && execFileSync(process.execPath, [join(__dirname, 'demo-data.mjs')]);
mkdirSync(out, { recursive: true });
const mime = { '.css': 'text/css', '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.png': 'image/png', '.wasm': 'application/wasm',
  '.ttf': 'font/ttf', '.webmanifest': 'application/manifest+json' };
const server = createServer(async (request, response) => {
  try {
    const path = decodeURIComponent(new URL(request.url, 'http://x').pathname);
    const file = path === '/' ? '/index.html' : extname(path) ? path : path + '.html';
    const target = resolve(dist, '.' + file);
    if (relative(dist, target).startsWith('..')) return response.writeHead(404).end();
    const body = await readFile(target);
    response.writeHead(200, { 'Content-Type': mime[extname(target)] ?? 'application/octet-stream' });
    response.end(body);
  } catch {
    response.writeHead(404).end();
  }
});

(async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const url = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  const sizes = [['mobile', { width: 390, height: Number(process.env.MH || 844) }], ['desktop', { width: 1280, height: Number(process.env.DH || 860) }]];
  for (const [name, viewport] of sizes) {
    if (process.env.ONLY && process.env.ONLY !== name) continue;
    const context = await browser.newContext({ viewport, colorScheme: process.env.THEME === 'light' ? 'light' : 'dark', locale: 'it-IT', deviceScaleFactor: name === 'mobile' ? 2 : 1 });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    if (!process.env.EMPTY && csv) {
      await page.goto(url + '/import');
      const chooser = page.waitForEvent('filechooser');
      await page.getByRole('button', { name: 'Scegli il CSV di 1Money', exact: true }).click();
      await (await chooser).setFiles({ name: 'quadra-demo.csv', mimeType: 'text/csv', buffer: csv });
      await page.getByRole('button', { name: 'Conferma importazione', exact: true }).click();
      await page.waitForTimeout(1500);
    } else if (!process.env.EMPTY) {
      await page.goto(url);
      await page.getByRole('button', { name: 'Prova con dati demo', exact: true }).click();
      await page.getByRole('link', { name: 'Profilo demo', exact: true }).filter({ visible: true }).waitFor();
    }
    for (const route of routes) {
      if (route.startsWith('@')) {
        const [path, ...steps] = route.slice(1).split('>');
        await page.goto(url + path);
        await page.waitForTimeout(1200);
        for (const step of steps) {
          if (step.startsWith('?')) {
            await page.getByRole('heading', { name: step.slice(1), exact: true }).waitFor({ timeout: 65000 });
            continue;
          }
          if (step.startsWith('=')) { // "=246810" types on the keyboard (the lock code pad listens to it)
            await page.keyboard.type(step.slice(1));
            await page.waitForTimeout(900);
            continue;
          }
          if (step.startsWith('%')) { // "%Scrivi la spesa=18,40 esselunga" fills a field by its label
            const [label, ...value] = step.slice(1).split('=');
            await page.getByLabel(label, { exact: true }).filter({ visible: true }).first().fill(value.join('='));
            await page.waitForTimeout(700);
            continue;
          }
          if (step.startsWith('!')) {
            await page.locator('input[type=file]').first().setInputFiles(step.slice(1));
            continue;
          }
          if (step.startsWith('+')) { // "+Categoria=100" adds a monthly budget (empty category = all expenses)
            const [category, limit] = step.slice(1).split('=');
            const open = page.getByRole('button', { name: /^(Crea budget|Nuovo budget)$/ }).filter({ visible: true }).first();
            await open.click();
            if (category) {
              // The category is a select field: open it, then pick the row.
              await page.getByRole('button', { name: /^Categoria: / }).filter({ visible: true }).first().click();
              await page.getByRole('button', { name: category, exact: true }).filter({ visible: true }).last().click();
            }
            await page.getByLabel('Limite mensile in EUR').fill(limit);
            await page.getByRole('button', { name: 'Salva limite', exact: true }).click();
            await page.waitForTimeout(600);
            continue;
          }
          if (step.startsWith('*')) { // "*Supermercato=23.40" saves a payment draft from the new-expense form
            const [note, value] = step.slice(1).split('=');
            await page.goto(url + '/movement');
            await page.waitForTimeout(900);
            for (const key of value) await page.getByRole('button', { name: key === '.' ? 'Virgola' : key, exact: true }).filter({ visible: true }).first().click();
            await page.getByLabel('Nota').filter({ visible: true }).first().fill(note);
            await page.getByRole('button', { name: 'Salva come bozza', exact: true }).filter({ visible: true }).first().click();
            await page.waitForTimeout(900);
            continue;
          }
          const role = step.startsWith('#') ? 'button' : step.startsWith('~') ? 'tab' : 'link';
          await page.getByRole(role, { name: step.replace(/^[#~]/, ''), exact: true }).filter({ visible: true }).first().click();
          await page.waitForTimeout(900);
        }
      } else {
        await page.goto(url + route);
        await page.waitForTimeout(1800);
      }
      const file = join(out, `${name}${process.env.THEME === 'light' ? '-light' : ''}${route.replace(/[/?=&@>#: ]/g, '_') || '_home'}.png`);
      await page.screenshot({ path: file });
      console.log(file);
    }
    if (errors.length) console.log('Page errors:', errors);
    await context.close();
  }
  await browser.close();
  server.close();
})().catch(error => {
  console.error(error);
  server.close();
  process.exitCode = 1;
});
