/* Mattoni condivisi: cifre, grafici, righe, barra delle tab, barra laterale. */
(() => {
  const I = Q.icon;
  const D = Q.data;
  const grp = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

  /* Importo all'italiana con decimali attenuati. cents intero, opz: sign ('auto'|'always'|'none'), cur, dec, cls */
  Q.money = (cents, o = {}) => {
    const { sign = 'auto', cur = '€', dec = true, cls = '' } = o;
    const neg = cents < 0; const abs = Math.abs(cents);
    const int = grp(Math.floor(abs / 100)); const d = String(abs % 100).padStart(2, '0');
    let s = neg ? '−' : (sign === 'always' && cents > 0 ? '+' : '');
    if (sign === 'none') s = '';
    const curHtml = cur ? (cur === '€' ? `<span class="u">€</span>` : `<span class="u">${cur}</span>`) : '';
    return `<span class="num ${cls}">${s}${int}${dec ? `<span class="d">,${d}</span>` : ''}${curHtml}</span>`;
  };
  Q.pct = (v, o = {}) => {
    const s = v > 0 ? '+' : v < 0 ? '−' : '';
    const a = Math.abs(v).toFixed(o.dp ?? 1).replace('.', ',');
    return `${s}${a} %`;
  };
  Q.cat = (id) => D.expenseCats.find((c) => c.id === id) || D.incomeCats.find((c) => c.id === id) || { name: 'Trasferimento', icon: 'swap', c: 9 };
  Q.ico = (icon, c, size = 20, cls = '') => `<span class="ico ${cls}" style="--c: var(--cat-${c})">${I(icon, size)}</span>`;

  /* ---------- Grafici (SVG) ---------- */
  Q.donut = (segs, size = 150, sw = 16, gapDeg = 2.5) => {
    const r = (size - sw) / 2, C = 2 * Math.PI * r, tot = segs.reduce((s, x) => s + x.v, 0);
    let off = 0; const gap = (gapDeg / 360) * C;
    const arcs = segs.map((x) => {
      const len = Math.max(0, (x.v / tot) * C - gap);
      const el = `<circle r="${r}" cx="${size / 2}" cy="${size / 2}" fill="none" stroke="${x.col}" stroke-width="${sw}" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-off}" stroke-linecap="round"/>`;
      off += (x.v / tot) * C; return el;
    }).join('');
    return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" style="transform: rotate(-90deg)">${arcs}</svg>`;
  };

  /* Barre sottili stile "cifre e luce": il periodo scelto è acceso, gli altri spenti. */
  Q.bars = (vals, o = {}) => {
    const { w = 340, h = 150, sel = vals.length - 1, labels = [], pill = '', thin = false, color = 'var(--chart-hi)', avg = null } = o;
    const max = Math.max(...vals, avg || 0) * 1.1; const n = vals.length; const step = w / n; const bw = thin ? Math.max(2, step * 0.28) : Math.min(28, step * 0.56);
    let s = '';
    for (let k = 0; k < 4; k++) { const y = 8 + (h - 30) * (k / 3); s += `<line x1="0" x2="${w}" y1="${y}" y2="${y}" stroke="var(--chart-grid)" stroke-dasharray="3 4"/>`; }
    vals.forEach((v, i) => {
      const bh = Math.max(3, ((h - 30) * v) / max); const x = i * step + (step - bw) / 2; const y = h - 22 - bh;
      const on = i === sel;
      s += `<rect x="${x}" y="${y}" width="${bw}" height="${bh}" rx="${Math.min(bw / 2, 8)}" fill="${on ? color : 'var(--chart-muted)'}"/>`;
      if (labels[i]) s += `<text x="${x + bw / 2}" y="${h - 4}" text-anchor="middle" font-size="11" fill="${on ? 'var(--text)' : 'var(--text-3)'}" font-family="var(--font-ui)" font-weight="${on ? 600 : 500}">${labels[i]}</text>`;
      if (on && pill) { const px = Math.min(Math.max(x + bw / 2, 44), w - 44); s += `<g transform="translate(${px - 40} ${Math.max(2, y - 34)})"><rect width="80" height="26" rx="13" fill="var(--text)"/><text x="40" y="17.5" text-anchor="middle" font-size="12" font-weight="600" fill="var(--bg)" font-family="var(--font-num)">${pill}</text></g>`; }
    });
    if (avg) { const y = h - 22 - ((h - 30) * avg) / max; s += `<line x1="0" x2="${w}" y1="${y}" y2="${y}" stroke="var(--text-2)" stroke-dasharray="6 5" stroke-width="1.4"/>`; }
    return `<svg width="100%" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" style="display:block;height:${h}px">${s}</svg>`;
  };

  /* Linea cumulativa: mese in corso pieno, giorni futuri tratteggiati, mese scorso tratteggiato. */
  Q.line = (vals, last, o = {}) => {
    const { w = 340, h = 160, today = vals.length - 1, proj = null, budget = null, tip = null, area = true } = o;
    const cum = (a) => a.reduce((acc, v, i) => (acc.push((acc[i - 1] || 0) + v), acc), []);
    const c1 = cum(vals), c2 = last ? cum(last) : null;
    const max = Math.max(c1[c1.length - 1], c2 ? c2[c2.length - 1] : 0, proj || 0, budget || 0) * 1.08; const n = vals.length;
    const X = (i) => (i / (n - 1)) * w, Y = (v) => h - 20 - ((h - 30) * v) / max;
    let s = '';
    for (let k = 0; k < 4; k++) { const y = 10 + (h - 30) * (k / 3); s += `<line x1="0" x2="${w}" y1="${y}" y2="${y}" stroke="var(--chart-grid)" stroke-dasharray="3 4"/>`; }
    if (budget) s += `<line x1="0" x2="${w}" y1="${Y(budget)}" y2="${Y(budget)}" stroke="var(--warn)" stroke-dasharray="2 4" stroke-width="1.4"/><text x="${w}" y="${Y(budget) - 6}" text-anchor="end" font-size="10.5" fill="var(--warn)" font-family="var(--font-ui)" font-weight="600">Budget</text>`;
    if (c2) s += `<polyline fill="none" stroke="var(--text-3)" stroke-width="1.5" stroke-dasharray="5 5" points="${c2.map((v, i) => `${X(i)},${Y(v)}`).join(' ')}"/>`;
    const pts = c1.slice(0, today + 1).map((v, i) => `${X(i)},${Y(v)}`).join(' ');
    if (area) s += `<defs><linearGradient id="lg${o.id || ''}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="var(--chart-hi)" stop-opacity=".28"/><stop offset="1" stop-color="var(--chart-hi)" stop-opacity="0"/></linearGradient></defs><polygon fill="url(#lg${o.id || ''})" points="0,${h - 20} ${pts} ${X(today)},${h - 20}"/>`;
    s += `<polyline fill="none" stroke="var(--chart-hi)" stroke-width="2.2" stroke-linejoin="round" points="${pts}"/>`;
    if (proj && today < n - 1) s += `<line x1="${X(today)}" y1="${Y(c1[today])}" x2="${w}" y2="${Y(proj)}" stroke="var(--chart-hi)" stroke-width="2" stroke-dasharray="4 5"/>`;
    s += `<circle cx="${X(today)}" cy="${Y(c1[today])}" r="5" fill="var(--bg)" stroke="var(--chart-hi)" stroke-width="2.5"/>`;
    if (tip) { const tx = Math.min(X(today) - 60, w - 132); s += `<g transform="translate(${Math.max(0, tx)} 6)"><rect width="128" height="46" rx="10" fill="var(--surface-3)" stroke="var(--border-strong)"/><text x="10" y="18" font-size="11" fill="var(--text-2)" font-family="var(--font-ui)">${tip[0]}</text><text x="10" y="36" font-size="13" font-weight="600" fill="var(--text)" font-family="var(--font-num)">${tip[1]}</text></g>`; }
    return `<svg width="100%" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" style="display:block;height:${h}px">${s}</svg>`;
  };
  Q.spark = (vals, o = {}) => {
    const { w = 64, h = 24, col = 'var(--text-2)' } = o; const mx = Math.max(...vals), mn = Math.min(...vals);
    const pts = vals.map((v, i) => `${(i / (vals.length - 1)) * w},${h - 2 - ((h - 4) * (v - mn)) / (mx - mn || 1)}`).join(' ');
    return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><polyline fill="none" stroke="${col}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" points="${pts}"/></svg>`;
  };
  /* Barre a tacche: 12 tacche, colorate fino al consumo, rosse oltre il limite. */
  Q.notch = (ratio, c, n = 12) => {
    const f = Math.min(n, Math.round(ratio * n)); const over = ratio > 1;
    return `<div class="notch" style="--c:var(--cat-${c})">${Array.from({ length: n }, (_, i) => `<i class="${i < f ? (over && i >= n - 2 ? 'o' : 'f') : ''}"></i>`).join('')}</div>`;
  };
  /* Mini grafico a quadratini per le card KPI (un tipo diverso per ogni card). */
  Q.tiles = (cols, rows, kind) => {
    const cells = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      let op = 0.14;
      if (kind === 'rise') { const hgt = Math.round(((c + 1) / cols) * rows * (0.55 + 0.45 * Math.abs(Math.sin(c * 1.7)))); op = rows - r <= hgt ? 0.35 + 0.65 * (c / cols) : 0.12; }
      if (kind === 'fill') { const k = r * cols + c; op = k < cols * rows * 0.78 ? 0.85 : 0.14; if (c === cols - 1 && r < rows * .78) op = .55; }
      if (kind === 'wave') { const hgt = Math.round(rows * (0.35 + 0.35 * Math.sin(c / 1.6) + 0.2)); op = rows - r <= hgt ? 0.75 : 0.12; }
      if (kind === 'steps') { const hgt = Math.round(rows * ((c % 6) + 1) / 6); op = rows - r <= hgt ? 0.9 - 0.08 * (c % 6) : 0.12; }
      cells.push(`<i style="opacity:${op.toFixed(2)}"></i>`);
    }
    return `<div class="tiles" style="grid-template-columns: repeat(${cols}, minmax(0, 11px))">${cells.join('')}</div>`;
  };

  /* ---------- Pezzi di schermata ---------- */
  Q.sb = () => `<div class="sb"><span>9:41</span><span class="sbi"><svg width="18" height="12" viewBox="0 0 18 12" fill="currentColor"><rect x="0" y="8" width="3" height="4" rx="1"/><rect x="5" y="5.5" width="3" height="6.5" rx="1"/><rect x="10" y="3" width="3" height="9" rx="1"/><rect x="15" y="0" width="3" height="12" rx="1"/></svg><svg width="16" height="12" viewBox="0 0 16 12" fill="currentColor"><path d="M8 2.5c2.3 0 4.4.9 6 2.4l1.2-1.3A10.2 10.2 0 0 0 8 .7 10.2 10.2 0 0 0 .8 3.6L2 4.9a8.4 8.4 0 0 1 6-2.4zm0 3.6c1.4 0 2.6.5 3.5 1.4l1.3-1.3A6.6 6.6 0 0 0 8 4.3c-1.9 0-3.6.7-4.8 1.9l1.3 1.3c.9-.9 2.1-1.4 3.5-1.4zM8 9.6l2.1-2.1a3 3 0 0 0-4.2 0z"/></svg><span class="bat"></span></span></div>`;

  const TABS = [
    { id: 'home', label: 'Categorie', icon: 'grid' },
    { id: 'accounts', label: 'Conti', icon: 'wallet' },
    { id: 'movements', label: 'Movimenti', icon: 'list' },
    { id: 'analysis', label: 'Analisi', icon: 'chart' },
  ];
  Q.tabbar = (active, o = {}) => {
    const t = (x) => `<div class="tab ${x.id === active ? 'on' : ''}"><span class="tw">${I(x.icon, 21)}</span>${x.label}</div>`;
    return `<nav class="tabbar">${t(TABS[0])}${t(TABS[1])}<div><div class="plus ${o.open ? 'open' : ''}">${I('plus', 28)}${o.open ? '' : `<span class="caret">${I('chevDown', 11)}</span>`}</div></div>${t(TABS[2])}${t(TABS[3])}</nav>`;
  };
  /* Il registro delle sezioni: da qui derivano tab, barra laterale e Impostazioni (vedi ARCHITETTURA.md). */
  Q.sections = [
    { id: 'home', label: 'Categorie', icon: 'grid', mobile: 'tab-1', desktop: 'main' },
    { id: 'accounts', label: 'Conti', icon: 'wallet', mobile: 'tab-2', desktop: 'main' },
    { id: 'movements', label: 'Movimenti', icon: 'list', mobile: 'tab-3', desktop: 'main' },
    { id: 'analysis', label: 'Analisi', icon: 'chart', mobile: 'tab-4', desktop: 'main' },
    { id: 'commitments', label: 'Impegni', icon: 'clock', mobile: 'home-link', desktop: 'main' },
    { id: 'investments', label: 'Investimenti', icon: 'trend', mobile: 'accounts-segment', desktop: 'main', badge: 'Bozza' },
    { id: 'review', label: 'Da rivedere', icon: 'inbox', mobile: 'header', desktop: 'tools', count: 3 },
    { id: 'settings', label: 'Impostazioni', icon: 'gear', mobile: 'header', desktop: 'footer' },
  ];
  Q.side = (active, o = {}) => {
    const s = Q.sections;
    const nav = (x) => `<div class="nav ${x.id === active ? 'on' : ''}">${I(x.icon, 19)}${x.label}${x.count ? `<span class="cnt acc">${x.count}</span>` : ''}${x.badge ? `<span class="cnt">${x.badge}</span>` : ''}</div>`;
    return `<aside class="side"><div class="brand"><span class="mark"></span>Quadra</div>
      <div class="newbtn ${o.open ? 'press' : ''}"><span class="l">${I('plus', 18)}Nuova spesa<kbd>N</kbd></span><span class="r">${I('chevDown', 16)}</span></div>
      ${s.filter((x) => x.desktop === 'main').map(nav).join('')}
      <div class="nav-sep">STRUMENTI</div>${s.filter((x) => x.desktop === 'tools').map(nav).join('')}
      <div style="margin-top:auto">${s.filter((x) => x.desktop === 'footer').map(nav).join('')}</div></aside>`;
  };
  Q.hdrActs = (o = {}) => `<div class="acts">${o.search ? `<span class="ib">${I('search', 20)}</span>` : ''}<span class="ib">${I('inbox', 20)}<span class="badge">3</span></span><span class="ib">${I('gear', 20)}</span></div>`;
  Q.dActs = (extra = '') => `<div class="acts">${extra}<span class="ib">${I('search', 19)}</span><span class="ib">${I('bell', 19)}</span></div>`;

  Q.txRow = (x, o = {}) => {
    const c = x.transfer ? { icon: 'swap', c: 9, name: 'Trasferimento' } : Q.cat(x.cat);
    const pill = x.share ? `<span class="pill ${x.share.state === 'restituito' ? 'pos' : 'warn'}"><span class="avatar" style="--c:var(--cat-${x.share.who === 'Mamma' ? 3 : 6});width:16px;height:16px;font-size:9px">${x.share.who[0]}</span>${x.share.state === 'restituito' ? 'Restituito' : `${Q.money(x.share.amt, { cur: '', cls: 'sm' })} da ricevere`}</span>` : x.tag ? `<span class="pill ${x.tag === 'Più alto del solito' ? 'warn' : ''}">${x.tag === 'Ricorrente' ? I('repeat', 12) : ''}${x.tag}</span>` : '';
    return `<div class="row ${o.sel ? 'sel' : ''}">${Q.ico(c.icon, c.c, 20)}<div class="main"><div class="tt">${x.t}</div><div class="ss">${c.name} · ${x.acc}</div></div><div class="rt">${Q.money(x.amt, { sign: x.income ? 'always' : 'auto', cls: x.income ? 'pos' : '' })}${pill}</div></div>`;
  };
  Q.toast = (text, action = 'Annulla') => `<div class="toast">${I('check', 18)}${text}<b>${action}</b></div>`;
})();
