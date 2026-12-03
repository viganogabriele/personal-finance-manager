/* Dati finti del prototipo. Oggi è lunedì 30 novembre 2026. Tutti gli importi in centesimi. */
window.Q = window.Q || {};
Q.data = (() => {
  const expenseCats = [
    { id: 'spesa', name: 'Spesa', icon: 'cart', c: 1, spent: 41230, budget: 45000, last: 38810 },
    { id: 'casa', name: 'Casa', icon: 'home', c: 9, spent: 65000, budget: 65000, last: 65000 },
    { id: 'ristoranti', name: 'Ristoranti', icon: 'utensils', c: 3, spent: 18640, budget: 15000, last: 12420 },
    { id: 'trasporti', name: 'Trasporti', icon: 'train', c: 6, spent: 9400, budget: 12000, last: 10150 },
    { id: 'bollette', name: 'Bollette', icon: 'bolt', c: 4, spent: 12875, budget: 14000, last: 11990 },
    { id: 'viaggi', name: 'Viaggi', icon: 'plane', c: 5, spent: 31000, budget: 35000, last: 0 },
    { id: 'svago', name: 'Svago', icon: 'film', c: 2, spent: 7650, budget: 10000, last: 9320 },
    { id: 'abbigl', name: 'Abbigliamento', icon: 'shirt', c: 8, spent: 11900, budget: 10000, last: 4500 },
    { id: 'salute', name: 'Salute', icon: 'heart', c: 7, spent: 4290, budget: 6000, last: 2800 },
    { id: 'abbon', name: 'Abbonamenti', icon: 'repeat', c: 10, spent: 3897, budget: 4000, last: 3897 },
    { id: 'regali', name: 'Regali', icon: 'gift', c: 3, spent: 6000, budget: 5000, last: 2500 },
  ];
  const incomeCats = [
    { id: 'stipendio', name: 'Stipendio', icon: 'briefcase', c: 1, spent: 248000 },
    { id: 'rimborso', name: 'Rimborsi', icon: 'undo', c: 5, spent: 31000 },
    { id: 'extra', name: 'Extra', icon: 'sparkle', c: 4, spent: 12000 },
  ];
  const spent = expenseCats.reduce((s, c) => s + c.spent, 0);
  const budget = expenseCats.reduce((s, c) => s + c.budget, 0);
  const lastMonth = 199870;
  const accounts = [
    { id: 'main', name: 'Conto principale', kind: 'Conto', icon: 'bank', c: 1, bal: 421855, fav: true, spark: [40, 44, 43, 47, 45, 41, 42] },
    { id: 'card', name: 'Carta di credito', kind: 'Carta', icon: 'card', c: 2, bal: -31240, fav: true, spark: [10, 14, 18, 16, 22, 26, 31] },
    { id: 'cash', name: 'Contanti', kind: 'Contanti', icon: 'cash', c: 4, bal: 8620, fav: true, spark: [12, 11, 11, 10, 9, 9, 8] },
    { id: 'save', name: 'Risparmi', kind: 'Risparmi', icon: 'target', c: 5, bal: 1250000, spark: [118, 119, 120, 121, 123, 124, 125] },
    { id: 'usd', name: 'Conto in dollari', kind: 'Conto', icon: 'globe', c: 6, bal: 84000, cur: 'USD', eur: 79380, spark: [8, 8, 9, 8, 8, 8, 8], out: true },
  ];
  const holdings = [
    { id: 'etf1', name: 'ETF Azionario Mondo', sub: 'ETF · 42 quote', icon: 'globe', c: 1, value: 842016, price: 20048, alloc: 58.6, ret: 12.4, day: 0.8 },
    { id: 'etf2', name: 'ETF Obbligazioni Euro', sub: 'ETF · 18 quote', icon: 'shield', c: 6, value: 215064, price: 11948, alloc: 15.0, ret: 2.1, day: -0.1 },
    { id: 'btc', name: 'Bitcoin', sub: 'Cripto · 0,021 BTC', icon: 'coin', c: 4, value: 161070, price: 7670000, alloc: 11.2, ret: 31.8, day: -2.4 },
    { id: 'fund', name: 'Fondo pensione', sub: 'Fondo · versamenti mensili', icon: 'umbrella', c: 2, value: 218500, price: null, alloc: 15.2, ret: 6.9, day: 0.0 },
  ];
  const invest = holdings.reduce((s, h) => s + h.value, 0);
  const liquid = accounts.reduce((s, a) => s + (a.eur ?? a.bal), 0);
  const tx = [
    { day: 'Oggi · lun 30 nov', items: [
      { t: 'Supermercato Lume', cat: 'spesa', acc: 'Carta di credito', amt: -4380, time: '18:42', tag: 'Più alto del solito' },
      { t: 'Trattoria da Rino', cat: 'ristoranti', acc: 'Conto principale', amt: -6400, time: '13:10', share: { who: 'Luca', amt: 3200, state: 'da ricevere' } },
      { t: 'Abbonamento treno', cat: 'trasporti', acc: 'Conto principale', amt: -4900, time: '08:02', tag: 'Ricorrente' },
    ] },
    { day: 'Ieri · dom 29 nov', items: [
      { t: 'Rimborso da Mamma', cat: 'rimborso', acc: 'Conto principale', amt: 31000, time: '20:15', income: true },
      { t: 'Cinema Odeon', cat: 'svago', acc: 'Contanti', amt: -1800, time: '21:30' },
      { t: 'Farmacia Centrale', cat: 'salute', acc: 'Carta di credito', amt: -1290, time: '10:45' },
    ] },
    { day: 'Sab 28 nov', items: [
      { t: 'Volo per Mamma', cat: 'viaggi', acc: 'Carta di credito', amt: -31000, time: '16:20', share: { who: 'Mamma', amt: 31000, state: 'restituito' } },
      { t: 'Mercato rionale', cat: 'spesa', acc: 'Contanti', amt: -2240, time: '09:30' },
      { t: 'Giroconto a Risparmi', cat: 'transfer', acc: 'Conto principale → Risparmi', amt: -30000, time: '08:00', transfer: true },
    ] },
    { day: 'Ven 27 nov', items: [
      { t: 'Stipendio novembre', cat: 'stipendio', acc: 'Conto principale', amt: 248000, time: '09:00', income: true },
      { t: 'Luce e gas', cat: 'bollette', acc: 'Conto principale', amt: -8775, time: '07:30', tag: 'Ricorrente' },
    ] },
  ];
  const upcoming = [
    { t: 'Affitto', when: 'Mar 1 dic', amt: -65000, icon: 'home', c: 9 },
    { t: 'Streaming video', when: 'Gio 3 dic', amt: -1399, icon: 'film', c: 2 },
    { t: 'Palestra', when: 'Lun 7 dic', amt: -4500, icon: 'heart', c: 7 },
  ];
  const people = [
    { name: 'Mamma', c: 3, owes: 21760 },
    { name: 'Luca', c: 6, owes: 3200 },
    { name: 'Giulia', c: 4, owes: 9000 },
  ];
  const owed = people.reduce((s, p) => s + p.owes, 0);
  // Spese per giorno (novembre, 30 giorni) e mese scorso
  const days = [62, 18, 0, 45, 112, 30, 8, 95, 22, 40, 0, 65, 130, 12, 650, 35, 48, 20, 70, 15, 88, 41, 26, 0, 58, 77, 96, 375, 31, 157];
  const daysLast = [40, 30, 22, 60, 80, 20, 15, 70, 40, 35, 10, 55, 90, 20, 650, 30, 40, 25, 60, 30, 70, 45, 30, 15, 50, 60, 80, 70, 40, 60];
  const months = [
    { m: 'Giu', v: 184200 }, { m: 'Lug', v: 231000 }, { m: 'Ago', v: 268400 },
    { m: 'Set', v: 176500 }, { m: 'Ott', v: lastMonth }, { m: 'Nov', v: spent },
  ];
  const sources = [
    { id: 'manual-expense', label: 'Spesa', hint: 'Tocco sul +', icon: 'minus', kind: 'manuale', primary: true },
    { id: 'manual-income', label: 'Entrata', hint: 'Stipendio, regali, vendite', icon: 'arrowDownLeft', kind: 'manuale' },
    { id: 'transfer', label: 'Trasferimento', hint: 'Tra i tuoi conti, anche in valuta', icon: 'swap', kind: 'manuale' },
    { id: 'receipt', label: 'Scontrino', hint: 'Foto, Quadra legge importo e negozio', icon: 'camera', kind: 'automatica', badge: 'Nuovo' },
    { id: 'recurring', label: 'Ricorrente', hint: 'Affitto, abbonamenti, rate', icon: 'repeat', kind: 'pianificata' },
    { id: 'import', label: 'Importa file', hint: 'CSV o export di 1Money', icon: 'upload', kind: 'automatica' },
    { id: 'wallet', label: 'Apple Pay', hint: 'Arriva in Da rivedere', icon: 'nfc', kind: 'automatica', badge: 'In arrivo', disabled: true },
  ];
  return { expenseCats, incomeCats, spent, budget, lastMonth, accounts, holdings, invest, liquid, tx, upcoming, people, owed, days, daysLast, months, sources,
    paid: spent, refundTotal: 64960, refunded: 31000, pending: 33960 };
})();
