/* Schermate 1/2: Categorie (Home), menu del +, aggiunta spesa, Movimenti, filtri. */
(() => {
  const I = Q.icon, D = Q.data, M = Q.money;
  Q.screens = Q.screens || {};
  const cats = D.expenseCats;
  const donutSegs = () => cats.map((c) => ({ v: c.spent, col: `var(--cat-${c.c})` }));
  const tasca = D.paid - D.refundTotal;
  const vsLast = ((D.spent - D.lastMonth) / D.lastMonth) * 100;

  /* Griglia categorie con ciambella al centro (parità 1Money). cols = 4 su mobile, 6 su desktop */
  const catGrid = (cols, o = {}) => {
    const cell = (c) => `<div class="catc">${Q.ico(c.icon, c.c, 22)}<div class="n">${c.name}</div><div class="v">${M(c.spent, { dec: false, cls: 'sm' })}</div></div>`;
    const list = cats.map(cell);
    list.push(`<div class="catc new"><span class="ico">${I('plus', 20)}</span><div class="n">Nuova</div><div class="v g" style="font-size:12px">&nbsp;</div></div>`);
    const center = `<div class="donut-cell" style="grid-column:${cols === 4 ? '2 / span 2' : '3 / span 2'}">${Q.donut(donutSegs(), o.size || 168, o.sw || 14)}<div class="center"><span class="lbl">Hai pagato</span>${M(D.paid, { cls: '', dec: true }).replace('class="num ', 'style="font-size:22px" class="num ')}<span class="lbl" style="font-size:11.5px">di tasca tua ${M(tasca, { cls: 'sm' })}</span><span class="pill" style="margin-top:6px">${I('swap', 12)}Entrate</span></div></div>`;
    // Inseriamo la ciambella nella seconda riga
    return `<div class="catgrid" style="grid-template-columns:repeat(${cols},1fr)">${list.slice(0, cols).join('')}${list[cols]}${center}${list.slice(cols + 1).join('')}</div>`;
  };
  const upcomingRows = (n = 3) => D.upcoming.slice(0, n).map((u) => `<div class="row">${Q.ico(u.icon, u.c, 19)}<div class="main"><div class="tt">${u.t}</div><div class="ss">${u.when} · Conto principale</div></div><div class="rt">${M(u.amt)}</div></div>`).join('');
  const peopleRows = (n = 3) => D.people.slice(0, n).map((p) => `<div class="row"><span class="avatar lg" style="--c:var(--cat-${p.c})">${p.name[0]}</span><div class="main"><div class="tt">${p.name}</div><div class="ss">${p.name === 'Mamma' ? '2 spese aperte' : '1 spesa aperta'}</div></div><div class="rt">${M(p.owes, { cls: 'pos' })}</div></div>`).join('');
  const kpiTile = (kind, o) => `<div class="kpi" style="background: var(--kpi-${kind}); ${o.style || ''}"><div class="k-h"><span class="k-i">${I(o.icon, 17)}</span>${o.label}</div><span class="go">${I('arrowUR', 16)}</span>${o.value}<span class="k-d">${o.delta}</span>${Q.tiles(o.cols || 14, o.rows || 4, o.tiles)}</div>`;
  const kpis = {
    balance: (st = '') => kpiTile('balance', { icon: 'wallet', label: 'Saldo', value: M(D.liquid), delta: `${I('arrowUR', 13)}+412,30 € questo mese`, tiles: 'rise', style: st }),
    spent: (st = '') => kpiTile('spent', { icon: 'cart', label: 'Uscite', value: M(D.spent), delta: `${Q.pct(vsLast)} vs ottobre`, tiles: 'wave', style: st }),
    budget: (st = '') => kpiTile('budget', { icon: 'target', label: 'Budget', value: M(D.budget - D.spent), delta: `ti restano su ${M(D.budget, { dec: false, cls: 'sm' })}`, tiles: 'fill', style: st }),
    invest: (st = '') => kpiTile('invest', { icon: 'trend', label: 'Investimenti', value: M(D.invest), delta: `${I('arrowUR', 13)}+9,8 % dall'inizio`, tiles: 'steps', style: st }),
  };
  Q.kpis = kpis;
  const periodHdr = (dir) => `<div class="hdr"><div><h1>Novembre ${I('chevDown', 22)}</h1>${dir === 'c' ? '' : `<div class="chips" style="margin-top:10px"><span class="chip">${I('wallet', 16)}Tutti i conti${I('chevDown', 14)}</span></div>`}</div>${Q.hdrActs()}</div>`;

  /* ===================== CATEGORIE (Home) ===================== */
  Q.screens.home = {
    title: 'Categorie (Home)',
    m(dir) {
      if (dir === 'a') return { tab: 'home', glow: true, html: `${periodHdr(dir)}
        <div style="padding:6px 2px 16px"><div class="lbl">Hai speso a novembre</div>
          <div class="display" style="margin-top:6px">${M(D.paid)}</div>
          <div style="margin-top:10px;font-size:14px;display:flex;gap:8px;align-items:center;flex-wrap:wrap"><span class="g">di tasca tua</span><span class="w">${M(tasca, { cls: 'sm' })}</span><span class="pill">${I('arrowUR', 12)}${Q.pct(vsLast)} vs ottobre</span></div></div>
        <div class="card" style="padding:16px 10px">${catGrid(4, { size: 160 })}</div>
        <div class="chips" style="margin-top:12px"><span class="chip">${I('users', 16)}Ti devono <b class="num sm" style="color:var(--pos)">${M(D.owed, { cls: 'sm pos', dec: false })}</b></span><span class="chip">${I('clock', 16)}3 in arrivo</span></div>` };
      if (dir === 'b') return { tab: 'home', glow: true, html: `${periodHdr(dir)}
        <div style="display:flex;gap:10px;margin:0 -16px;padding:0 16px;overflow:hidden">${kpis.spent('flex:0 0 228px')}${kpis.budget('flex:0 0 228px')}${kpis.balance('flex:0 0 228px')}</div>
        <div style="display:flex;justify-content:center;gap:6px;margin:10px 0 12px"><span style="width:18px;height:6px;border-radius:3px;background:var(--text)"></span><span style="width:6px;height:6px;border-radius:3px;background:var(--surface-3)"></span><span style="width:6px;height:6px;border-radius:3px;background:var(--surface-3)"></span></div>
        <div class="card"><div class="card-h"><span class="t">Tocca per aggiungere</span><span class="a">Tutte${I('chevRight', 16)}</span></div>
          <div class="catgrid">${cats.slice(0, 8).map((c) => `<div class="catc">${Q.ico(c.icon, c.c, 21)}<div class="n">${c.name}</div><div class="v">${M(c.spent, { dec: false, cls: 'sm' })}</div></div>`).join('')}</div></div>
        <div class="card"><div class="card-h"><span class="t">${I('clock', 17)}Prossimi pagamenti</span><span class="go">${I('arrowUR', 15)}</span></div>${upcomingRows(2)}</div>` };
      return { tab: 'home', html: `${periodHdr(dir)}
        <div class="chips" style="margin:-4px 0 14px"><span class="chip on">Mese</span><span class="chip">${I('wallet', 16)}Tutti i conti</span><span class="chip">Confronta: ottobre</span></div>
        <div class="card"><div class="lbl mono">Speso a novembre</div>
          <div class="display" style="margin-top:8px">${M(D.paid)}</div>
          <div style="display:flex;gap:14px;margin-top:10px;font-size:12.5px;flex-wrap:wrap"><span class="g">Budget <span class="num sm w">${M(D.budget, { dec: false, cls: 'sm' })}</span></span><span class="g">Restano <span class="num sm" style="color:var(--pos)">${M(D.budget - D.spent, { cls: 'sm' })}</span></span><span class="g">Previsto <span class="num sm" style="color:var(--warn)">${M(229000, { dec: false, cls: 'sm' })}</span></span></div>
          <div style="margin-top:12px">${Q.line(D.days, D.daysLast, { h: 96, today: 29, budget: D.budget / 100, area: true, id: 'hc' })}</div></div>
        <div class="card"><div class="card-h"><span class="t">Per categoria</span><span class="a">Budget${I('chevDown', 15)}</span></div>
          ${cats.slice(0, 5).map((c) => `<div class="row" style="min-height:58px">${Q.ico(c.icon, c.c, 18)}<div class="main"><div style="display:flex;justify-content:space-between;align-items:baseline"><span class="tt">${c.name}</span><span style="font-size:13px">${M(c.spent, { cls: 'sm' })}<span class="g" style="font-size:12px"> / ${Math.round(c.budget / 100)}</span></span></div><div style="margin-top:7px">${Q.notch(c.spent / c.budget, c.c, 16)}</div></div></div>`).join('')}</div>` };
    },
    d(dir) {
      const hdr = `<div class="d-hdr"><div><h1 style="display:flex;align-items:center;gap:6px">Novembre ${I('chevDown', 22)}</h1><div class="sub">Lunedì 30 novembre 2026 · ${D.expenseCats.length} categorie</div></div>${Q.dActs(`<span class="chip">${I('wallet', 16)}Tutti i conti${I('chevDown', 14)}</span><span class="chip">${I('users', 16)}Ti devono ${M(D.owed, { cls: 'sm pos', dec: false })}</span>`)}</div>`;
      if (dir === 'a') return { active: 'home', glow: true, html: `${hdr}
        <div class="cols" style="grid-template-columns: 1fr 340px">
          <div class="card" style="padding:22px">
            <div style="display:flex;justify-content:space-between;align-items:flex-end;margin-bottom:20px"><div><div class="lbl">Hai speso a novembre</div><div class="display" style="margin-top:6px">${M(D.paid)}</div></div>
            <div style="text-align:right;font-size:14px"><span class="g">di tasca tua</span> <span class="w">${M(tasca, { cls: 'sm' })}</span><div style="margin-top:6px"><span class="pill">${I('arrowUR', 12)}${Q.pct(vsLast)} vs ottobre</span></div></div></div>
            <div style="display:grid;grid-template-columns:250px 1fr;gap:20px;align-items:center"><div class="donut-cell" style="grid-column:auto;grid-row:auto">${Q.donut(donutSegs(), 230, 16)}<div class="center"><span class="lbl">Hai pagato</span><span style="font-size:24px">${M(D.paid)}</span><span class="pill" style="margin-top:8px">${I('swap', 12)}Entrate</span></div></div><div class="catgrid" style="gap:18px 6px">${cats.map((c) => `<div class="catc">${Q.ico(c.icon, c.c, 22)}<div class="n">${c.name}</div><div class="v">${M(c.spent, { dec: false, cls: 'sm' })}</div></div>`).join('')}<div class="catc new"><span class="ico">${I('plus', 20)}</span><div class="n">Nuova</div></div></div></div></div>
          <div class="stack">
            <div class="card"><div class="card-h"><span class="t">Saldo totale</span><span class="go">${I('arrowUR', 15)}</span></div><div class="num" style="font-size:32px">${M(D.liquid).replace(/^<span class="num ">|<\/span>$/g, '')}</div><div style="margin-top:12px">${Q.line(D.days.map((v) => 90 - v / 12), null, { h: 74, today: 29, id: 'sal' })}</div></div>
            <div class="card"><div class="card-h"><span class="t">Prossimi pagamenti</span><span class="go">${I('arrowUR', 15)}</span></div>${upcomingRows(3)}</div>
            <div class="card"><div class="card-h"><span class="t">Ti devono</span><span class="go">${I('arrowUR', 15)}</span></div>${peopleRows(2)}</div>
          </div></div>` };
      if (dir === 'b') return { active: 'home', glow: true, html: `${hdr}
        <div class="cols" style="grid-template-columns: repeat(4, 1fr); margin-bottom:16px">${kpis.spent()}${kpis.budget()}${kpis.balance()}${kpis.invest()}</div>
        <div class="cols" style="grid-template-columns: 1fr 360px">
          <div class="card"><div class="card-h"><span class="t">Categorie · tocca per aggiungere</span><span class="a">Ciambella${I('pie', 16)}</span></div>
            <div class="catgrid" style="grid-template-columns:repeat(6,1fr)">${cats.concat([]).slice(0, 11).map((c) => `<div class="catc">${Q.ico(c.icon, c.c, 21)}<div class="n">${c.name}</div><div class="v">${M(c.spent, { dec: false, cls: 'sm' })}</div></div>`).join('')}<div class="catc new"><span class="ico">${I('plus', 20)}</span><div class="n">Nuova</div></div></div></div>
          <div class="card"><div class="card-h"><span class="t">${I('sparkle', 17)}Cosa abbiamo notato</span></div>
            <div class="row" style="min-height:52px">${Q.ico('utensils', 3, 18)}<div class="main"><div class="tt" style="white-space:normal;font-size:14px">Ristoranti <b>+50 %</b> rispetto a ottobre</div></div></div>
            <div class="row" style="min-height:52px">${Q.ico('plane', 5, 18)}<div class="main"><div class="tt" style="white-space:normal;font-size:14px">Il volo da 310 € è già stato restituito</div></div></div>
            <div class="row" style="min-height:52px">${Q.ico('home', 9, 18)}<div class="main"><div class="tt" style="white-space:normal;font-size:14px">Domani l'affitto: 650 € dal conto principale</div></div></div></div>
        </div>
        <div class="cols" style="grid-template-columns: 1fr 360px; margin-top:16px">
          <div class="card"><div class="card-h"><span class="t">Uscite giorno per giorno</span><div class="seg" style="padding:3px"><span style="height:28px;font-size:12px">Settimana</span><span class="on" style="height:28px;font-size:12px">Mese</span><span style="height:28px;font-size:12px">Anno</span></div></div>${Q.bars(D.days, { w: 700, h: 150, sel: 29, pill: '157 €', labels: D.days.map((_, i) => (i % 5 === 0 ? i + 1 : '')) })}</div>
          <div class="card"><div class="card-h"><span class="t">${I('clock', 17)}Prossimi pagamenti</span><span class="go">${I('arrowUR', 15)}</span></div>${upcomingRows(3)}</div></div>` };
      return { active: 'home', html: `${hdr}
        <div class="card" style="display:grid;grid-template-columns:repeat(4,1fr);padding:0;margin-bottom:16px">${[
          ['Speso', M(D.paid), `<span class="pill">${Q.pct(vsLast)}</span>`, 'vs ottobre'],
          ['Di tasca tua', M(tasca), `<span class="pill pos">−649,60</span>`, 'restituiti o attesi'],
          ['Budget residuo', M(D.budget - D.spent), `<span class="pill warn">96 %</span>`, 'usato'],
          ['Saldo liquido', M(D.liquid), `<span class="pill pos">+412,30</span>`, 'nel mese'],
        ].map((k, i) => `<div style="padding:16px 18px;${i ? 'border-left:1px solid var(--divider)' : ''}"><div class="lbl mono">${k[0]}</div><div class="num" style="font-size:26px;margin:8px 0">${k[1].replace(/^<span class="num ">|<\/span>$/g, '')}</div><div style="display:flex;gap:6px;align-items:center;font-size:12px" class="g">${k[2]}${k[3]}</div></div>`).join('')}</div>
        <div class="cols" style="grid-template-columns: 1.35fr 1fr">
          <div class="card" style="padding:6px 6px 0"><table class="tbl"><thead><tr><th>Categoria</th><th style="width:38%">Budget</th><th class="r">Speso</th><th class="r">vs ott</th></tr></thead><tbody>
            ${cats.slice(0, 9).map((c) => { const d = c.last ? ((c.spent - c.last) / c.last) * 100 : null; return `<tr><td><div style="display:flex;gap:10px;align-items:center">${Q.ico(c.icon, c.c, 16).replace('class="ico ', 'style="width:28px;height:28px;border-radius:8px" class="ico ')}${c.name}</div></td><td>${Q.notch(c.spent / c.budget, c.c, 20)}</td><td class="r">${M(c.spent, { cls: 'sm' })}</td><td class="r">${d === null ? '<span class="pill">nuova</span>' : `<span class="pill ${d > 15 ? 'warn' : ''}">${Q.pct(d, { dp: 0 })}</span>`}</td></tr>`; }).join('')}</tbody></table></div>
          <div class="stack"><div class="card"><div class="card-h"><span class="t">Andamento del mese</span><span class="legend"><span><i style="background:var(--chart-hi)"></i>novembre</span><span><i class="dsh"></i>ottobre</span></span></div>${Q.line(D.days, D.daysLast, { h: 170, today: 29, budget: D.budget / 100, tip: ['30 nov · vs ottobre', '+119,12 €'], id: 'hd' })}</div>
          <div class="card"><div class="card-h"><span class="t">Prossimi pagamenti</span><span class="a">Impegni${I('chevRight', 15)}</span></div>${upcomingRows(3)}</div></div>
        </div>` };
    },
  };

  /* ===================== MENU DEL + ===================== */
  const sourceOpts = (compact) => {
    const groups = [['Scrivi tu', ['manual-expense', 'manual-income', 'transfer']], ['In automatico', ['receipt', 'import', 'wallet']], ['Pianifica', ['recurring']]];
    return groups.map(([g, ids]) => `<div class="sec-lbl">${g}</div>${ids.map((id) => { const s = D.sources.find((x) => x.id === id); return `<div class="opt ${s.disabled ? 'dis' : ''} ${s.primary ? 'on' : ''}"><span class="ico" style="--c:var(--accent);${compact ? 'width:34px;height:34px' : ''}">${I(s.icon, 19)}</span><div class="main" style="flex:1"><div style="font-weight:600;font-size:15px">${s.label}${s.badge ? ` <span class="pill ${s.disabled ? '' : 'acc'}" style="height:20px;margin-left:4px">${s.badge}</span>` : ''}</div><div class="g" style="font-size:12.5px">${s.hint}</div></div>${s.primary ? '<span class="kbd">N</span>' : I('chevRight', 16, 'g')}</div>`; }).join('')}`).join('');
  };
  Q.screens.plus = {
    title: 'Menu del + (pressione lunga)',
    m(dir) { const h = Q.screens.home.m(dir); return { ...h, tabOpen: true, overlay: `<div class="veil"></div><div class="sheet" style="padding-bottom:120px"><div class="handle"></div><div class="sheet-h"><span class="t">Come vuoi aggiungere?</span><span class="ib" style="width:36px;height:36px">${I('x', 18)}</span></div>${sourceOpts()}</div>`, keepTab: true }; },
    d(dir) { const h = Q.screens.home.d(dir); return { ...h, sideOpen: true, overlay: `<div class="pop" style="left:14px;top:118px;width:340px">${sourceOpts(true)}</div>` }; },
  };

  /* ===================== AGGIUNTA SPESA ===================== */
  const addBody = (desk) => `
    <div class="sheet-h"><div class="seg" style="flex:1;margin-right:10px"><span class="on">Spesa</span><span>Entrata</span><span>Trasferimento</span></div><span class="ib" style="width:40px;height:40px">${I('x', 18)}</span></div>
    <div class="tile2"><div class="pick">${Q.ico('card', 2, 18)}<div><div class="lbl">Dal conto</div><div class="v">Carta di credito</div></div></div><div class="pick">${Q.ico('utensils', 3, 18)}<div><div class="lbl">Categoria</div><div class="v">Ristoranti</div></div></div></div>
    <div style="text-align:center;padding:${desk ? '22px 0 18px' : '16px 0 12px'}"><div class="g" style="font-size:13px;font-family:var(--font-num)">18,40 + 6,00</div><div class="num" style="font-size:52px;line-height:1.1;margin-top:4px">24<span class="d">,40</span><span class="u">€</span></div></div>
    <div class="field">${I('pencil', 17)}Nota o #etichetta</div>
    <div class="chips" style="margin:10px 0 ${desk ? 16 : 12}px"><span class="chip">${I('calendar', 16)}Oggi, lun 30 nov</span><span class="chip">${I('users', 16)}Qualcuno ti rimborsa?</span></div>
    ${desk ? `<div class="g" style="display:flex;justify-content:space-between;font-size:12.5px;margin-bottom:12px"><span><span class="kbd">Invio</span> salva · <span class="kbd">Esc</span> chiude</span><span>Scrivi + − × ÷ per fare i conti</span></div>` : `<div class="keypad">${['7', '8', '9', '÷', '4', '5', '6', '×', '1', '2', '3', '−', ',', '0', I('backspace', 22), '+'].map((k, i) => `<span class="${[3, 7, 11, 15].includes(i) ? 'op' : ''}">${k}</span>`).join('')}</div>`}
    <button class="btn primary" style="margin-top:12px">Salva spesa</button>`;
  Q.screens.add = {
    title: 'Aggiunta spesa',
    m(dir) { const h = Q.screens.home.m(dir); return { ...h, overlay: `<div class="veil"></div><div class="sheet"><div class="handle"></div>${addBody(false)}</div>` }; },
    d(dir) { const h = Q.screens.home.d(dir); return { ...h, overlay: `<div class="veil"></div><div class="dialog">${addBody(true)}</div>` }; },
  };

  /* ===================== MOVIMENTI ===================== */
  const filterChips = (active) => `<div class="chips"><span class="chip on">${I('calendar', 16)}Novembre${I('chevDown', 14)}</span><span class="chip">Tipo${I('chevDown', 14)}</span><span class="chip">Conto${I('chevDown', 14)}</span><span class="chip ${active === 'cat' ? 'on' : ''}">Categoria${active === 'cat' ? ' <span class="cnt" style="color:inherit">· 3</span>' : ''}${I('chevDown', 14)}</span><span class="chip">Persona${I('chevDown', 14)}</span></div>`;
  const txList = (n = 99, o = {}) => { let left = n; return D.tx.map((g) => { if (left <= 0) return ''; const items = g.items.slice(0, left); left -= items.length; const tot = items.reduce((s, x) => s + (x.income || x.transfer ? 0 : x.amt), 0); return `<div class="day-h"><span>${g.day}</span><span class="num sm">${tot ? M(tot, { cls: 'sm' }) : ''}</span></div>${items.map((x, i) => Q.txRow(x, { sel: o.sel && g === D.tx[0] && i === 1 })).join('')}`; }).join(''); };
  const summary = (h = 64) => `<div class="card" style="padding:14px 16px"><div style="display:flex;gap:22px;align-items:flex-end"><div><div class="lbl">Uscite</div><div class="num" style="font-size:22px;margin-top:4px">${M(-D.spent).replace(/^<span class="num ">|<\/span>$/g, '')}</div></div><div><div class="lbl">Entrate</div><div class="num pos" style="font-size:22px;margin-top:4px">${M(310000, { sign: 'always' }).replace(/^<span class="num ">|<\/span>$/g, '')}</div></div><div style="margin-left:auto"><div class="lbl">Rimborsi</div><div class="num" style="font-size:15px;margin-top:6px;color:var(--pos)">+310<span class="u">€</span></div></div></div><div style="margin-top:10px">${Q.bars(D.days, { h, thin: true, sel: 29 })}</div></div>`;
  const detailPanel = (inline) => `<div ${inline ? 'class="card" style="height:100%"' : 'class="panel"'}>
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:18px"><span class="lbl">Dettaglio movimento</span><div style="display:flex;gap:6px"><span class="ib" style="width:36px;height:36px">${I('pencil', 16)}</span><span class="ib" style="width:36px;height:36px">${I('more', 18)}</span><span class="ib" style="width:36px;height:36px">${I('x', 16)}</span></div></div>
    <div style="display:flex;align-items:center;gap:12px">${Q.ico('utensils', 3, 22)}<div><div style="font-size:18px;font-weight:650">Trattoria da Rino</div><div class="g" style="font-size:13px">Oggi, lun 30 nov · 13:10</div></div></div>
    <div class="num" style="font-size:40px;margin:18px 0 6px">−64<span class="d">,00</span><span class="u">€</span></div>
    <div class="g" style="font-size:13.5px">di tasca tua <span class="w">32,00 €</span></div>
    <hr class="dash">
    ${[['Categoria', 'Ristoranti'], ['Conto', 'Conto principale'], ['Nota', 'Cena con Luca #lavoro'], ['Fonte', 'Inserita a mano']].map(([k, v]) => `<div style="display:flex;justify-content:space-between;padding:9px 0;font-size:14px"><span class="g">${k}</span><span style="font-weight:550">${v}</span></div>`).join('')}
    <hr class="dash"><div class="lbl" style="margin-bottom:10px">Rimborso</div>
    <div class="row" style="min-height:48px"><span class="avatar lg" style="--c:var(--cat-6)">L</span><div class="main"><div class="tt">Luca · metà</div><div class="ss">In attesa da oggi</div></div><div class="rt"><span class="pill warn">32,00 da ricevere</span></div></div>
    <div style="display:flex;gap:8px;margin-top:16px"><button class="btn secondary sm" style="flex:1">${I('repeat', 16)}Duplica</button><button class="btn secondary sm" style="flex:1">Ha pagato</button><button class="btn secondary sm" style="color:var(--neg)">Elimina</button></div></div>`;
  Q.screens.movements = {
    title: 'Movimenti',
    m(dir) {
      return { tab: 'movements', html: `<div class="hdr"><div><h1>Movimenti</h1></div>${Q.hdrActs({ search: true })}</div>${filterChips()}
        <div class="tabs-line" style="margin:12px 0"><span class="on">Tutti<span class="cnt">57</span></span><span>Da rivedere<span class="cnt">3</span></span><span>Rimborsi<span class="cnt">4</span></span></div>
        ${dir === 'c' ? '' : summary(dir === 'b' ? 54 : 60)}<div style="margin-top:${dir === 'c' ? 0 : 4}px">${txList(dir === 'c' ? 9 : 6)}</div>` };
    },
    d(dir, o = {}) {
      const hdr = `<div class="d-hdr"><div><h1>Movimenti</h1><div class="sub">57 movimenti a novembre · ultimo oggi alle 18:42</div></div>${Q.dActs(`<span class="chip">${I('upload', 16)}Esporta</span>`)}</div>`;
      const top = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px">${filterChips(o.filter ? 'cat' : '')}<div class="search" style="width:200px;height:40px;flex:none">${I('search', 17)}Cerca<span class="kbd" style="margin-left:auto">/</span></div></div>`;
      if (dir === 'c') return { active: 'movements', html: `${hdr}${top}
        <div class="cols" style="grid-template-columns: minmax(0,1fr) 340px"><div class="card" style="padding:4px 6px;overflow:hidden"><div class="tabs-line" style="padding:0 10px"><span class="on">Tutti<span class="cnt">57</span></span><span>Da rivedere<span class="cnt">3</span></span><span>Rimborsi<span class="cnt">4</span></span></div><table class="tbl"><thead><tr><th>Data</th><th>Descrizione</th><th>Categoria</th><th>Stato</th><th class="r">Importo</th></tr></thead><tbody>
        ${D.tx.flatMap((g) => g.items.map((x) => ({ ...x, day: g.day.split(' · ')[0] }))).slice(0, 10).map((x, i) => { const c = x.transfer ? { name: 'Trasferimento', icon: 'swap', c: 9 } : Q.cat(x.cat); return `<tr class="${i === 1 ? 'sel' : ''}"><td class="g" style="font-family:var(--font-num);font-size:12.5px">${x.day.replace('Ieri', 'Ieri').slice(0, 10)}</td><td style="font-weight:550">${x.t}</td><td><span style="display:inline-flex;gap:8px;align-items:center"><span class="ico" style="--c:var(--cat-${c.c});width:24px;height:24px;border-radius:7px">${I(c.icon, 14)}</span>${c.name}</span></td><td>${x.share ? `<span class="pill ${x.share.state === 'restituito' ? 'pos' : 'warn'}">${x.share.state}</span>` : x.tag ? `<span class="pill">${x.tag}</span>` : ''}</td><td class="r">${M(x.amt, { sign: x.income ? 'always' : 'auto', cls: x.income ? 'pos sm' : 'sm' })}</td></tr>`; }).join('')}</tbody></table></div>${detailPanel(true)}</div>` };
      return { active: 'movements', html: `${hdr}${top}
        <div class="cols" style="grid-template-columns: 1fr 400px"><div><div class="tabs-line" style="margin-bottom:12px"><span class="on">Tutti<span class="cnt">57</span></span><span>Da rivedere<span class="cnt">3</span></span><span>Rimborsi<span class="cnt">4</span></span></div>${summary(56)}<div class="card" style="margin-top:12px;padding:2px 18px 6px">${txList(7, { sel: true })}</div></div>${detailPanel(true)}</div>` };
    },
  };

  /* ===================== FILTRO APERTO (selettore unico) ===================== */
  const catOptions = (n) => `${cats.slice(0, n).map((c, i) => `<div class="opt ${[0, 2, 5].includes(i) ? 'on' : ''}">${Q.ico(c.icon, c.c, 18).replace('class="ico ', 'style="width:34px;height:34px" class="ico ')}<span style="font-weight:550">${c.name}</span><span class="g num sm" style="margin-left:auto;margin-right:10px;font-size:13px">${c.spent ? Math.round(c.spent / 100) + ' €' : ''}</span><span class="ck" style="margin-left:0">${I('check', 14)}</span></div>`).join('')}`;
  Q.screens.filters = {
    title: 'Selettore aperto (filtro Categoria)',
    m(dir) {
      const h = Q.screens.movements.m(dir);
      return { ...h, overlay: `<div class="veil"></div><div class="sheet" style="height:640px"><div class="handle"></div><div class="sheet-h"><span class="t">Categoria</span><span class="btn ghost sm" style="padding:0;height:36px;font-size:14px">Azzera</span></div>
        <div class="search focus">${I('search', 18)}<span style="color:var(--text)">ri</span><span style="width:1.5px;height:20px;background:var(--accent);margin-left:-6px"></span></div>
        <div class="sec-lbl" style="margin-top:6px">3 scelte</div><div style="height:356px;overflow:hidden">${catOptions(7)}</div>
        <button class="btn primary">Mostra 23 movimenti</button></div>` };
    },
    d(dir) {
      const h = Q.screens.movements.d(dir, { filter: true });
      return { ...h, overlay: `<div class="pop" style="left:${dir === 'c' ? 552 : 568}px;top:${dir === 'c' ? 134 : 140}px;width:320px"><div class="search focus" style="margin:4px 4px 6px">${I('search', 18)}<span style="color:var(--text)">Cerca categoria</span></div>${catOptions(6)}<div style="display:flex;gap:8px;padding:8px 4px 4px;border-top:1px solid var(--divider);margin-top:6px"><button class="btn ghost sm" style="flex:1">Azzera</button><button class="btn primary sm" style="flex:1">Applica · 23</button></div></div>` };
    },
  };
})();
