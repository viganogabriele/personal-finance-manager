import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';

import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const dist = new URL('../dist/', import.meta.url);
const inDist = path => new URL(path.split('/').map(encodeURIComponent).join('/'), dist);
const manifestFile = 'quadra.webmanifest';
const registrationFile = 'quadra-register.js';
const workerFile = 'quadra-sw.js';
const iconSizes = [192, 512];

async function filesIn(relative = '') {
  const entries = await readdir(inDist(relative), { withFileTypes: true });
  const result = await Promise.all(entries.map(entry => {
    const path = relative ? `${relative}/${entry.name}` : entry.name;
    return entry.isDirectory() ? filesIn(path) : [path];
  }));
  return result.flat();
}

// Paints the page in the chosen theme before the app loads (same key and rule as src/ui/theme.ts).
const themeScript = `<script>(function(){var p='auto';try{p=localStorage.getItem('quadra.theme')||'auto'}catch(e){}`
  + `var l=p==='light'||(p==='auto'&&window.matchMedia&&matchMedia('(prefers-color-scheme: light)').matches);`
  + `var c=l?'#F4F4F6':'#0B0B0C';document.documentElement.style.background=c;document.documentElement.style.colorScheme=l?'light':'dark';`
  + `var m=document.querySelector('meta[name=theme-color]');if(m)m.setAttribute('content',c)})()</script>`;
const htmlTags = `<link rel="manifest" href="/${manifestFile}"><link rel="apple-touch-icon" href="/quadra-icon-192.png"><meta name="theme-color" content="#0B0B0C">${themeScript}<script defer src="/${registrationFile}"></script>`;
await Promise.all([
  ...iconSizes.map(size =>
    copyFile(new URL(`../assets/web/icon-${size}.png`, import.meta.url), inDist(`quadra-icon-${size}.png`))),
  copyFile(new URL('../assets/web/icon-maskable-512.png', import.meta.url), inDist('quadra-icon-maskable-512.png')),
]);
await writeFile(inDist(manifestFile), JSON.stringify({
  id: '/',
  name: 'Quadra',
  short_name: 'Quadra',
  lang: 'it',
  description: 'Gestore di finanze personali locale per iPhone, Android e Web.',
  categories: ['finance'],
  start_url: '/',
  scope: '/',
  display: 'standalone',
  background_color: '#0B0B0C',
  theme_color: '#0B0B0C',
  icons: [
    ...iconSizes.map(size => ({ src: `/quadra-icon-${size}.png`, sizes: `${size}x${size}`, type: 'image/png', purpose: 'any' })),
    { src: '/quadra-icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
  shortcuts: [
    { name: 'Nuova spesa', short_name: 'Spesa', url: '/movement?kind=expense', icons: [{ src: '/quadra-icon-192.png', sizes: '192x192', type: 'image/png' }] },
    { name: 'Nuova entrata', short_name: 'Entrata', url: '/movement?kind=income', icons: [{ src: '/quadra-icon-192.png', sizes: '192x192', type: 'image/png' }] },
    { name: 'Scontrino', short_name: 'Scontrino', url: '/receipt', icons: [{ src: '/quadra-icon-192.png', sizes: '192x192', type: 'image/png' }] },
  ],
}));
await writeFile(inDist(registrationFile), `if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/${workerFile}', { updateViaCache: 'none' }).catch(() => {});
}
`);

// The OCR worker and codecs are served from Quadra's own origin and fetched on demand.
const require = createRequire(import.meta.url);
const tesseract = require.resolve('tesseract.js/package.json');
const core = dirname(createRequire(tesseract).resolve('tesseract.js-core/package.json'));
const receiptAssets = [
  [join(dirname(tesseract), 'dist/worker.min.js'), 'worker.min.js'],
  [join(dirname(tesseract), 'LICENSE.md'), 'LICENSE-tesseract.txt'],
  [join(core, 'tesseract-core-lstm.wasm.js'), 'tesseract-core-lstm.wasm.js'],
  [join(core, 'LICENSE'), 'LICENSE-tesseract-core.txt'],
  [join(dirname(require.resolve('@tesseract.js-data/ita')), '4.0.0_best_int/ita.traineddata.gz'), 'ita.traineddata.gz'],
  [join(dirname(require.resolve('pdfjs-dist/package.json')), 'build/pdf.worker.mjs'), 'pdf.worker.mjs'],
];
await mkdir(inDist('receipt-assets'), { recursive: true });
await Promise.all(receiptAssets.map(([source, name]) => copyFile(source, inDist(`receipt-assets/${name}`))));

const paths = (await filesIn()).filter(path => path !== workerFile).sort();
const hash = createHash('sha256');
for (const path of paths) {
  let contents = await readFile(inDist(path));
  if (path.endsWith('.html')) {
    const html = contents.toString();
    const localized = html.replace('<html lang="en">', '<html lang="it">');
    const prepared = localized.includes(htmlTags) ? localized : localized.replace('</head>', `${htmlTags}</head>`);
    contents = Buffer.from(prepared);
    if (prepared !== html) await writeFile(inDist(path), contents);
  }
  hash.update(path);
  hash.update(createHash('sha256').update(contents).digest());
}

const urls = paths.map(path => inDist(path).pathname.slice(dist.pathname.length - 1));
const routes = Object.fromEntries(urls.filter(path => path.endsWith('.html')).map(path => [
  path === '/index.html' ? '/' : decodeURIComponent(path.slice(0, -5).replace(/\/index$/, '')),
  path,
]));
const cacheName = `quadra-web-${hash.digest('hex').slice(0, 20)}`;
await writeFile(inDist(workerFile), `const cacheName = ${JSON.stringify(cacheName)};
const urls = ${JSON.stringify(urls)};
const assets = new Map(urls.map(url => [decodeURIComponent(url), url]));
const routes = new Map(${JSON.stringify(Object.entries(routes))});

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(urls.filter(url => !url.startsWith('/receipt-assets/')).map(url => new Request(url, { cache: 'reload' })))));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('quadra-web-') && key !== cacheName) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  let decoded;
  try { decoded = decodeURIComponent(url.pathname); }
  catch { return; }
  const path = decoded.length > 1 && decoded.endsWith('/') ? decoded.slice(0, -1) : decoded;
  const match = request.mode === 'navigate' ? routes.get(path) : undefined;
  const asset = match ?? assets.get(decoded);
  if (!asset) return;
  event.respondWith(caches.open(cacheName).then(async cache => {
    const cached = await cache.match(asset);
    if (cached) return cached;
    const response = await fetch(request);
    if (response.ok && asset.startsWith('/receipt-assets/')) await cache.put(asset, response.clone()).catch(() => {});
    return response;
  }));
});
`);
console.log(`Quadra Web offline preparata con ${urls.length} file statici.`);
