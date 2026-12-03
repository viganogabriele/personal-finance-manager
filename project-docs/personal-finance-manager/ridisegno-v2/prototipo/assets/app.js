/* Guscio del prototipo: schede direzione, interruttori Mobile/Desktop e Scuro/Chiaro. */
(() => {
  const I = Q.icon;
  const ORDER = ['home', 'plus', 'add', 'movements', 'filters', 'accounts', 'account', 'analysis', 'investments', 'receiptCapture', 'receiptReview', 'states'];
  const DIRS = {
    a: { name: 'A · Notte', line: 'Sobria: nero a tre livelli, cifre grandi e sottili, un accento lavanda usato poco. La griglia di 1Money resta la prima pagina.' },
    b: { name: 'B · Vetri', line: 'Card KPI a gradiente "vetro" in cima, colore = tipo di numero. Home a cruscotto con le categorie sotto. Accento cobalto.' },
    c: { name: 'C · Studio', line: 'Densa e precisa, pensata per il desktop: tabelle, barre a tacche, cifre monospaziate, confronti ovunque. Accento ciano.' },
  };
  const st = { dir: 'a', fmt: 'm', theme: 'dark', only: null };
  const fixed = document.body.dataset.fixedDir;
  if (fixed) st.dir = fixed;
  const fromHash = () => { const [d, f, t, s] = location.hash.replace('#', '').split('/'); if (d in DIRS && !fixed) st.dir = d; if (f === 'm' || f === 'd') st.fmt = f; if (t === 'dark' || t === 'light') st.theme = t; st.only = ORDER.includes(s) ? s : null; };
  const toHash = () => { history.replaceState(null, '', `#${st.dir}/${st.fmt}/${st.theme}${st.only ? '/' + st.only : ''}`); };

  const mobile = (key) => {
    const r = Q.screens[key].m(st.dir);
    const tab = r.noTab ? '' : Q.tabbar(r.tab, { open: r.tabOpen });
    return `<div class="phone"><div class="island"></div><div class="q ${r.forceDarkSurface ? 'cam' : ''}" data-dir="${st.dir}" data-theme="${st.theme}">${r.glow ? '<div class="glow"></div>' : ''}${Q.sb()}<div class="m-content">${r.html}</div>${r.keepTab ? '' : tab}${r.overlay || ''}${r.keepTab ? tab.replace('class="tabbar"', 'class="tabbar" style="z-index:55"') : ''}<div class="home-ind"></div></div></div>`;
  };
  const desktop = (key) => {
    const r = Q.screens[key].d(st.dir);
    return `<div class="q desk" data-dir="${st.dir}" data-theme="${st.theme}">${Q.side(r.active, { open: r.sideOpen })}<main class="d-main">${r.glow ? '<div class="glow"></div>' : ''}${r.html}</main>${r.overlay || ''}</div>`;
  };

  const render = () => {
    document.documentElement.dataset.page = st.theme;
    document.querySelectorAll('[data-dir-tab]').forEach((b) => b.classList.toggle('on', b.dataset.dirTab === st.dir));
    document.querySelectorAll('[data-fmt]').forEach((b) => b.classList.toggle('on', b.dataset.fmt === st.fmt));
    document.querySelectorAll('[data-theme-btn]').forEach((b) => b.classList.toggle('on', b.dataset.themeBtn === st.theme));
    document.getElementById('dir-line').textContent = DIRS[st.dir].line;
    const keys = st.only ? [st.only] : ORDER;
    const out = keys.map((k, i) => {
      const title = `<div class="cap"><span class="n">${String(ORDER.indexOf(k) + 1).padStart(2, '0')}</span>${Q.screens[k].title}</div>`;
      return st.fmt === 'm' ? `<figure class="mf" data-key="${k}">${title}<div class="pz">${mobile(k)}</div></figure>` : `<figure class="df" data-key="${k}">${title}<div class="dz"><div class="dzi">${desktop(k)}</div></div></figure>`;
    }).join('');
    const stage = document.getElementById('stage');
    stage.className = st.fmt === 'm' ? 'stage-m' : 'stage-d';
    stage.innerHTML = out;
    fit(); toHash();
  };
  const fit = () => {
    document.querySelectorAll('.dz').forEach((z) => { const k = Math.min(1, (z.clientWidth) / 1280); const inner = z.firstElementChild; inner.style.transform = `scale(${k})`; z.style.height = `${820 * k}px`; });
  };
  window.addEventListener('resize', fit);
  window.addEventListener('hashchange', () => { fromHash(); render(); });
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-dir-tab],[data-fmt],[data-theme-btn],[data-only]');
    if (!t) return;
    if (t.dataset.dirTab) st.dir = t.dataset.dirTab;
    if (t.dataset.fmt) st.fmt = t.dataset.fmt;
    if (t.dataset.themeBtn) st.theme = t.dataset.themeBtn;
    render();
  });
  document.addEventListener('keydown', (e) => {
    if (e.target.closest('input,textarea')) return;
    if (e.key === '1' || e.key === '2' || e.key === '3') { if (!fixed) { st.dir = 'abc'[+e.key - 1]; render(); } }
    if (e.key === 'm') { st.fmt = st.fmt === 'm' ? 'd' : 'm'; render(); }
    if (e.key === 't') { st.theme = st.theme === 'dark' ? 'light' : 'dark'; render(); }
  });
  // Icone dei controlli
  document.querySelectorAll('[data-icon]').forEach((el) => { el.insertAdjacentHTML('afterbegin', I(el.dataset.icon, 16)); });
  if (fixed) document.querySelectorAll('[data-dir-tab]').forEach((b) => { if (b.dataset.dirTab !== fixed) b.remove(); });
  fromHash(); render();
  Q.__ORDER = ORDER;
})();
